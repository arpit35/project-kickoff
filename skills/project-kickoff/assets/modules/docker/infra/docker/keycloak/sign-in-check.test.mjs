import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { Refusal } from '../common.mjs'
import { formOf, main } from './sign-in-check.mjs'

const PASSWORD = 'the seeded person signs in'
const HERE = fileURLToPath(new URL('.', import.meta.url))
const root = mkdtempSync(join(tmpdir(), 'sign-in-'))
after(() => rmSync(root, { recursive: true, force: true }))
mkdirSync(join(root, 'infra/docker/keycloak'), { recursive: true })
for (const name of ['app-realm.json', 'app-users-0.json']) {
  const file = [join(HERE, name), join(HERE, `${name}.tmpl`)].find(existsSync)
  writeFileSync(join(root, 'infra/docker/keycloak', name), readFileSync(file, 'utf8'))
}

const mine = generateKeyPairSync('rsa', { modulusLength: 2048 })
const other = generateKeyPairSync('rsa', { modulusLength: 2048 })

/** A server that signs in as Keycloak does. `faults` switches one promise off at a time. */
async function keycloak(faults, run) {
  const codes = new Map()
  const refresh = new Set()
  const sessions = new Set()
  let errors = faults.errors ?? 0
  const server = createServer(async (request, response) => {
    const issuer = `http://localhost:${server.address().port}/realms/app`
    const { pathname, searchParams: query } = new URL(request.url, issuer)
    const parts = []
    for await (const part of request) parts.push(part)
    const body = new URLSearchParams(Buffer.concat(parts).toString())
    const send = (status, text = '', headers = {}) => response.writeHead(status, headers).end(text)
    const page = (asked) =>
      send(
        200,
        `<form class="search" action="/x"></form><form id="kc-form-login" onsubmit="return true;" action="${issuer}/login?${asked.toString().replaceAll('&', '&amp;')}" method="post">`,
        {
          'set-cookie': [`AUTH_SESSION=${[...sessions].at(-1)}; Path=/realms/app/; HttpOnly`, 'KC_RESTART=x=y; Path=/'],
        },
      )
    const back = (asked, values) =>
      send(302, '', {
        location: `${asked.get('redirect_uri')}?${new URLSearchParams({ state: asked.get('state'), ...values })}`,
      })
    const path = pathname.replace('/realms/app', '').replace('/protocol/openid-connect', '')

    if (path === '/auth') {
      if (errors-- > 0) return send(500, 'the database is away')
      const isListed = ['http://localhost:8080/auth/callback'].some((one) =>
        faults.star ? query.get('redirect_uri').startsWith(one) : query.get('redirect_uri') === one,
      )
      if (!isListed && !faults.open) return send(400, 'Invalid parameter: redirect_uri')
      if (!query.get('code_challenge') && !faults.noPkce) return back(query, { error: 'invalid_request' })
      sessions.add(randomUUID())
      return faults.noForm ? send(200, 'We are sorry') : page(query)
    }
    if (path === '/login') {
      const session = /AUTH_SESSION=([^;]*)/.exec(request.headers.cookie)?.[1]
      if (!sessions.has(session)) return send(400, 'Cookie not found')
      const isRight =
        body.get('username') === 'dev@example.test' && body.get('password') === (faults.password ?? PASSWORD)
      if (!isRight && !faults.anyPassword) return page(query)
      codes.set('the-code', query)
      return back(query, { code: 'the-code', ...(faults.state && { state: 'other' }) })
    }
    if (path === '/token' && body.get('grant_type') === 'authorization_code') {
      const asked = codes.get(body.get('code'))
      codes.clear()
      const isProof =
        createHash('sha256').update(body.get('code_verifier')).digest('base64url') === asked?.get('code_challenge')
      if (!isProof || asked.get('redirect_uri') !== body.get('redirect_uri'))
        return send(400, '{"error":"invalid_grant"}')
      const token = (content) => {
        const text = [
          { alg: 'RS256', kid: 'one' },
          { iss: issuer, email: 'dev@example.test', ...content },
        ]
          .map((part) => Buffer.from(JSON.stringify(part)).toString('base64url'))
          .join('.')
        return `${text}.${sign('RSA-SHA256', Buffer.from(text), (faults.forged ? other : mine).privateKey).toString('base64url')}`
      }
      refresh.add('the-refresh-token')
      return send(
        200,
        JSON.stringify({
          id_token: token({ aud: 'web', nonce: asked.get('nonce') }),
          access_token: token({ azp: 'web', aud: faults.audience ?? 'api' }),
          refresh_token: 'the-refresh-token',
        }),
      )
    }
    if (path === '/certs')
      return send(
        200,
        JSON.stringify({ keys: [{ ...mine.publicKey.export({ format: 'jwk' }), kid: 'one', alg: 'RS256' }] }),
      )
    if (path === '/logout') {
      if (!faults.staysIn) refresh.clear()
      return send(204)
    }
    if (path === '/token')
      return refresh.has(body.get('refresh_token')) ? send(200, '{}') : send(400, '{"error":"invalid_grant"}')
    return send(404)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  try {
    return await run(String(server.address().port))
  } finally {
    server.closeAllConnections()
    await new Promise((resolve) => server.close(resolve))
  }
}

async function check(faults = {}, argv = []) {
  const lines = []
  let clock = 0
  const code = await keycloak(faults, (port) =>
    main(argv, {
      root,
      env: { SEED_USER_PASSWORD: PASSWORD, KEYCLOAK_HOST_PORT: port, WEB_HOST_PORT: '8080' },
      now: () => clock,
      wait: async (ms) => void (clock += ms),
      log: (line) => lines.push(line),
    }).catch((error) => {
      if (!(error instanceof Refusal)) throw error
      lines.push(error.message)
      return error.code
    }),
  )
  return { code, said: lines.join('\n') }
}

describe('a sign-in that works', () => {
  it('signs the seeded person in and out, and refuses the rest', async () => {
    const { code, said } = await check()
    assert.equal(code, 0, said)
    assert.deepEqual(
      said.split('\n').map((line) => line.replace('sign-in-check: ', '')),
      [
        'a wrong password is refused',
        'dev@example.test signs in, and the access token is for api',
        'signing out ends the session',
        'a request without PKCE is refused',
        'a foreign return address is refused',
      ],
    )
  })

  it('may need some seconds after its database was away', async () => {
    assert.equal((await check({ errors: 5 })).code, 0)
  })
})

describe('a sign-in that does not', () => {
  for (const [what, faults, words, argv] of [
    [
      'still answers with an error after the time that --wait gives',
      { errors: 50 },
      /still answers the sign-in page with 500 after 3 s/,
      ['--wait', '3'],
    ],
    ['shows no form', { noForm: true }, /no sign-in form for client web and http:\/\/localhost:8080\/auth\/callback/],
    ['lets a wrong password in', { anyPassword: true }, /a wrong password was answered with 302 and sent on/],
    ['does not know the seeded password', { password: 'an older one' }, /cannot sign in with SEED_USER_PASSWORD/],
    ['mixes up the state', { state: true }, /does not carry the state/],
    ['gives tokens that another key signed', { forged: true }, /signature of the ID token is wrong/],
    [
      'gives tokens for somebody else',
      { audience: 'account' },
      /the access token: aud is "account" and has to be "api"/,
    ],
    [
      'stays signed in after signing out',
      { staysIn: true },
      /after signing out \(204\) the refresh token has to be refused/,
    ],
    [
      'takes a request without PKCE',
      { noPkce: true },
      /a request without PKCE was answered with 200 and has to be refused/,
    ],
    ['sends people to any address', { open: true }, /https:\/\/elsewhere\.example\/auth\/callback was accepted/],
    [
      'sends people to an address that only starts like the right one',
      { star: true },
      /callback\/elsewhere was accepted \(200\)/,
    ],
  ]) {
    it(`${what} is found, without a word of the password`, async () => {
      const { code, said } = await check(faults, argv)
      assert.equal(code, 1, said)
      assert.match(said, words)
      assert.doesNotMatch(said, new RegExp(PASSWORD))
    })
  }

  it('is not running is said at once, with the command that starts it', async () => {
    const env = { SEED_USER_PASSWORD: PASSWORD, KEYCLOAK_HOST_PORT: await keycloak({}, async (port) => port) }
    await assert.rejects(
      main([], { root, env, log: () => {} }),
      /nothing listens at http:\/\/localhost:\d+: docker compose --profile auth up/,
    )
  })

  it('without the seeded password starts nothing', async () => {
    await assert.rejects(main([], { root, env: {}, ask: assert.fail }), /SEED_USER_PASSWORD is missing/)
  })
})

it('finds the form among others, and gives its address as a browser would', () => {
  assert.equal(
    formOf('<form id="other" action="/no"><form method="post" action="/yes?a=1&amp;b=2" id="kc-form-login">'),
    '/yes?a=1&b=2',
  )
  assert.equal(formOf('<p>We are sorry</p>'), undefined)
})
