// Signs the person of app-users-0.json in, the way a browser does it, and tries what has to be refused. A healthy
// Keycloak only says that it runs: a mistake in app-realm.json shows when somebody signs in, and one that lets too much
// through shows to nobody. Four things are proved:
//
//   a wrong password gives no code, and the right one then gives tokens that name this client, this person and the API,
//     with a signature that the published keys confirm
//   a request without PKCE comes back with an error and no code
//   nobody is sent to an address that app-realm.json does not list, not even to one that only starts like it
//   signing out ends it
//
// It runs after stack-smoke.mjs has taken the database away and brought it back, so it also shows that sign-in recovers
// from that. No password and no token is printed.
import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'

import { optionsOf, Refusal, runMain, settingsOf } from '../common.mjs'
import { ROOT } from '../init-env.mjs'

const HELP = `
node infra/docker/keycloak/sign-in-check.mjs [--wait <seconds>]    tries the sign-in of the local stack

  --wait    how long Keycloak may answer with errors before it counts (default 60), for example after its database
            was away

Keycloak has to run (docker compose --profile auth up -d --wait). Exit 0 when the sign-in works and refuses what it has
to refuse, 1 when not, 2 for a wrong use.
`

const FOLDER = 'infra/docker/keycloak'
const random = () => randomBytes(32).toString('base64url')

/** What app-realm.json and app-users-0.json promise, with the values that Compose fills in. */
export function promised({ root = ROOT, env = process.env } = {}) {
  const { get, secret } = settingsOf({ root, env })
  const read = (name) => JSON.parse(readFileSync(join(root, FOLDER, name), 'utf8'))
  const realm = read('app-realm.json')
  const client = realm.clients.find(({ publicClient, standardFlowEnabled }) => publicClient && standardFlowEnabled)
  const [person] = read('app-users-0.json').users
  const password = secret('SEED_USER_PASSWORD')
  if (!password) throw new Refusal('SEED_USER_PASSWORD is missing: run node infra/docker/init-env.mjs')
  return {
    issuer: `http://localhost:${get('KEYCLOAK_HOST_PORT', '8180')}/realms/${realm.realm}`,
    clientId: client.clientId,
    returnTo: client.redirectUris[0].replace('${WEB_ORIGIN}', `http://localhost:${get('WEB_HOST_PORT', '8080')}`),
    audience: client.protocolMappers.map(({ config }) => config['included.custom.audience']).find(Boolean),
    username: person.username,
    email: person.email,
    password,
  }
}

/** A browser as far as sign-in needs one: it keeps cookies and shows each answer instead of following it. */
function browser(ask) {
  const jar = new Map()
  return async (url, form) => {
    const headers = jar.size ? { cookie: [...jar].map((pair) => pair.join('=')).join('; ') } : {}
    const response = await ask(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
      headers,
      ...(form && { method: 'POST', body: new URLSearchParams(form) }),
    })
    for (const line of response.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line) ?? []
      if (name) jar.set(name, value)
    }
    return { status: response.status, location: response.headers.get('location') ?? '', text: await response.text() }
  }
}

/** The address the sign-in form is sent to, or nothing when the page has no such form. */
export function formOf(html) {
  const form = (html.match(/<form\b[^>]*>/g) ?? []).find((tag) => /\bid="kc-form-login"/.test(tag))
  return form && /\baction="([^"]+)"/.exec(form)?.[1].replaceAll('&amp;', '&')
}
const parametersOf = (location) => (URL.canParse(location) ? new URL(location).searchParams : new URLSearchParams())

/** The content of a token whose signature fits one of `keys`. */
export function contentOf(token, keys, name) {
  const [head, body, signature] = String(token).split('.')
  const read = (part) => JSON.parse(Buffer.from(part, 'base64url'))
  let kid, alg, content
  try {
    ;({ kid, alg } = read(head))
    content = read(body)
  } catch {
    throw new Refusal(`the ${name} is not a signed token`)
  }
  const key = keys.find((one) => one.kid === kid)
  if (alg !== 'RS256' || !key)
    throw new Refusal(
      `the ${name} is signed with ${alg}, by a key that Keycloak does not publish or this script does not know`,
    )
  const isReal = verify(
    'RSA-SHA256',
    Buffer.from(`${head}.${body}`),
    createPublicKey({ key, format: 'jwk' }),
    Buffer.from(signature ?? '', 'base64url'),
  )
  if (!isReal) throw new Refusal(`the signature of the ${name} is wrong`)
  return content
}

export async function check(want, { ask, now, wait, log, patience = 60 }) {
  const { issuer, clientId, returnTo, audience, username, email, password } = want
  const verifier = random()
  const nonce = random()
  const state = random()
  const request = (changes = {}) => {
    const values = {
      client_id: clientId,
      response_type: 'code',
      scope: 'openid email',
      redirect_uri: returnTo,
      state,
      nonce,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      ...changes,
    }
    return `${issuer}/protocol/openid-connect/auth?${new URLSearchParams(Object.entries(values).filter(([, value]) => value))}`
  }

  /** The first page, once Keycloak answers without an error of its own. */
  async function firstPage(visit) {
    const end = now() + patience * 1000
    for (;;) {
      let said
      try {
        const page = await visit(request())
        if (page.status < 500) return page
        said = page.status
      } catch (error) {
        if (error.cause?.code === 'ECONNREFUSED')
          throw new Refusal(`nothing listens at ${new URL(issuer).origin}: docker compose --profile auth up -d --wait`)
        said = 'nothing'
      }
      if (now() >= end) throw new Refusal(`Keycloak still answers the sign-in page with ${said} after ${patience} s`)
      await wait(1_000)
    }
  }

  const visit = browser(ask)
  const page = await firstPage(visit)
  const form = formOf(page.text)
  if (!form)
    throw new Refusal(
      `no sign-in form for client ${clientId} and ${returnTo}: Keycloak says ${page.status}, and its log says why`,
    )

  // The wrong one first: the right one then sets Keycloak's count of failures back to zero.
  const wrong = await visit(form, { username, password: random(), credentialId: '' })
  if (wrong.location || wrong.status >= 500)
    throw new Refusal(
      `a wrong password was answered with ${wrong.status}${wrong.location && ' and sent on'}, and not with the form again`,
    )
  const again = formOf(wrong.text)
  if (!again) throw new Refusal('after a wrong password there is no form to try again')
  log('a wrong password is refused')

  const right = await visit(again, { username, password, credentialId: '' })
  const back = parametersOf(right.location)
  if (!right.location.startsWith(`${returnTo}?`) || !back.get('code')) {
    throw new Refusal(
      `${username} cannot sign in with SEED_USER_PASSWORD (${right.status}). Keycloak took its users when its database was new; a later password needs its console`,
    )
  }
  if (back.get('state') !== state) throw new Refusal('the answer to the app does not carry the state that it sent')

  const swap = await visit(`${issuer}/protocol/openid-connect/token`, {
    grant_type: 'authorization_code',
    client_id: clientId,
    redirect_uri: returnTo,
    code: back.get('code'),
    code_verifier: verifier,
  })
  if (swap.status !== 200) throw new Refusal(`the code could not be swapped for tokens (${swap.status})`)
  const tokens = JSON.parse(swap.text)
  const { keys } = JSON.parse((await visit(`${issuer}/protocol/openid-connect/certs`)).text)
  const id = contentOf(tokens.id_token, keys, 'ID token')
  const access = contentOf(tokens.access_token, keys, 'access token')
  for (const [name, value, expected] of [
    ['the ID token: iss', id.iss, issuer],
    ['the ID token: aud', id.aud, clientId],
    ['the ID token: nonce', id.nonce, nonce],
    ['the ID token: email', id.email, email],
    ['the access token: iss', access.iss, issuer],
    ['the access token: azp', access.azp, clientId],
    ['the access token: aud', [access.aud].flat().find((one) => one === audience) ?? access.aud, audience],
  ]) {
    if (value !== expected)
      throw new Refusal(
        `${name} is ${name.endsWith('nonce') ? 'not the one that was sent' : `${JSON.stringify(value)} and has to be ${JSON.stringify(expected)}`}`,
      )
  }
  log(`${username} signs in, and the access token is for ${audience}`)

  const out = await visit(`${issuer}/protocol/openid-connect/logout`, {
    client_id: clientId,
    refresh_token: tokens.refresh_token,
  })
  const later = await visit(`${issuer}/protocol/openid-connect/token`, {
    grant_type: 'refresh_token',
    client_id: clientId,
    refresh_token: tokens.refresh_token,
  })
  if (out.status >= 400 || later.status !== 400)
    throw new Refusal(
      `after signing out (${out.status}) the refresh token has to be refused, and was answered with ${later.status}`,
    )
  log('signing out ends the session')

  const open = await browser(ask)(request({ code_challenge: '', code_challenge_method: '' }))
  if (formOf(open.text) || parametersOf(open.location).get('error') !== 'invalid_request') {
    throw new Refusal(
      `a request without PKCE was answered with ${open.status} and has to be refused: pkce.code.challenge.method of ${clientId} is not S256`,
    )
  }
  log('a request without PKCE is refused')

  for (const address of ['https://elsewhere.example/auth/callback', `${returnTo}/elsewhere`]) {
    const foreign = await browser(ask)(request({ redirect_uri: address }))
    if (foreign.location || formOf(foreign.text) || foreign.status !== 400) {
      throw new Refusal(
        `the return address ${address} was accepted (${foreign.status}): redirectUris of ${clientId} may hold whole addresses only, without a star`,
      )
    }
  }
  log('a foreign return address is refused')
}

export async function main(
  argv,
  { root = ROOT, env = process.env, ask = fetch, now = Date.now, wait = pause, log = console.log } = {},
) {
  const { wait: patience } = optionsOf(argv, { wait: { type: 'string', default: '60' } })
  if (!/^\d+$/.test(patience)) throw new Refusal('--wait takes whole seconds; see --help', 2)
  try {
    await check(promised({ root, env }), {
      ask,
      now,
      wait,
      patience: Number(patience),
      log: (line) => log(`sign-in-check: ${line}`),
    })
  } catch (error) {
    if (error instanceof Refusal) error.message = `sign-in-check: ${error.message}`
    throw error
  }
  return 0
}

await runMain(import.meta.url, HELP, main)
