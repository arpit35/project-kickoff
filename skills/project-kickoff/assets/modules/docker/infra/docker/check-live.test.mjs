// The network is played by a table of answers here. That real servers answer in this way is seen on the local stack and
// after the first release: node infra/docker/check-live.mjs --url http://localhost:8080
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { checkLive, main, mayCall } from './check-live.mjs'

const APP = 'https://app.shop.test'
const AUTH = 'https://auth.shop.test/realms/app'
const DAY = 86_400_000
const HEADERS = {
  'content-type': 'text/html',
  'content-security-policy': "default-src 'none'; connect-src 'self' https://auth.shop.test",
  'strict-transport-security': 'max-age=31536000',
  'x-content-type-options': 'nosniff',
}
const PAGE =
  '<!doctype html><script type="module" src="/assets/app-1a2b.js"></script><script src="https://cdn.test/x.js"></script>'
const settings = (more) =>
  JSON.stringify({ environment: 'production', apiUrl: '/api', authUrl: AUTH, telemetryUrl: '', ...more })

/** Every address of a product that is well, with `changes` on top: address → [status, body, headers]. */
const site = (changes = {}) => ({
  [APP]: [200, PAGE, HEADERS],
  [`${APP}/assets/app-1a2b.js`]: [200, 'x', { 'content-type': 'text/javascript' }],
  [`${APP}/config/runtime.json`]: [200, settings()],
  [`${APP}/api/readyz`]: [200, 'ok'],
  [`${AUTH}/.well-known/openid-configuration`]: [200, JSON.stringify({ issuer: AUTH })],
  'http://app.shop.test/': [308, null, { location: `${APP}/` }],
  ...changes,
})

/** The names of what is wrong with a site, with the words for each. */
async function wrongIn(answers, { options = { url: APP }, days = 60 } = {}) {
  const asked = []
  const get = async (address) => {
    asked.push(address)
    const [status, body, headers] = answers[address] ?? [404, '']
    if (status === 0) throw Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } })
    return new Response(body, { status, headers })
  }
  const certificate = async (host) => (typeof days === 'function' ? days(host) : days) * DAY
  const results = await checkLive(options, { get, certificate, now: () => 0 })
  return {
    asked,
    results,
    wrong: Object.fromEntries(results.filter(({ ok }) => ok === false).map(({ name, what }) => [name, what])),
  }
}

describe('a product that is well', () => {
  it('passes every check, and only its own scripts are asked for', async () => {
    const { results, wrong, asked } = await wrongIn(site())
    assert.deepEqual(wrong, {})
    assert.deepEqual(
      [...new Set(results.map(({ name }) => name))],
      ['page', 'settings', 'headers', 'https', 'api', 'sign-in', 'certificate'],
    )
    assert.ok(!asked.some((address) => address.includes('cdn.test')))
  })

  it('needs no https and may name localhost when it runs on the local stack', async () => {
    const url = 'http://localhost:8080'
    const { 'strict-transport-security': _, ...headers } = HEADERS
    const issuer = 'http://localhost:8180/realms/app'
    const { results, wrong } = await wrongIn(
      {
        [url]: [200, '<p>', { ...headers, 'content-security-policy': "connect-src 'self' http://localhost:8180" }],
        [`${url}/config/runtime.json`]: [200, settings({ environment: 'local', authUrl: issuer })],
        [`${url}/api/readyz`]: [200, 'ok'],
        [`${issuer}/.well-known/openid-configuration`]: [200, JSON.stringify({ issuer })],
      },
      { options: { url } },
    )
    assert.deepEqual(wrong, {})
    assert.ok(!results.some(({ name }) => ['https', 'certificate'].includes(name)))
  })

  it('may have no page at all', async () => {
    const { results, wrong } = await wrongIn(
      {
        ...site(),
        'https://api.shop.test/readyz': [200, 'ok'],
        'http://api.shop.test/': [301, null, { location: 'https://api.shop.test/' }],
      },
      { options: { api: 'https://api.shop.test' } },
    )
    assert.deepEqual(
      [wrong, results.map(({ name, ok }) => `${name} ${ok}`)],
      [{}, ['https true', 'api true', 'sign-in null', 'certificate true']],
    )
  })
})

describe('what it finds', () => {
  it('a script that is not there, although the server answers 200 with the page', async () => {
    const { wrong } = await wrongIn(site({ [`${APP}/assets/app-1a2b.js`]: [200, PAGE, HEADERS] }))
    assert.match(wrong.page, /app-1a2b\.js is text\/html and no script/)
  })

  it('an address that leads somewhere else', async () => {
    const { wrong } = await wrongIn(site({ [APP]: [301, null, { location: 'https://www.shop.test/' }] }))
    assert.match(wrong.page, /answers 301 and leads to https:\/\/www\.shop\.test/)
  })

  it('settings of another environment, or with an address of a developer’s machine', async () => {
    const other = await wrongIn(site({ [`${APP}/config/runtime.json`]: [200, settings({ environment: 'staging' })] }))
    assert.match(other.wrong.settings, /those of staging, not of production/)
    const forgotten = await wrongIn(
      site({ [`${APP}/config/runtime.json`]: [200, settings({ telemetryUrl: 'http://localhost:12347/collect' })] }),
    )
    assert.match(forgotten.wrong.settings, /telemetryUrl leads to a developer's machine/)
  })

  it('headers that are missing, too open, or closed for the product’s own API', async () => {
    const none = await wrongIn(site({ [APP]: [200, PAGE, { 'content-type': 'text/html' }] }))
    assert.equal(
      none.wrong.headers,
      'no content-security-policy; no strict-transport-security; no x-content-type-options: nosniff',
    )
    const policy = "script-src 'self' 'unsafe-eval'; connect-src 'self'"
    const { wrong } = await wrongIn(site({ [APP]: [200, PAGE, { ...HEADERS, 'content-security-policy': policy }] }))
    assert.equal(
      wrong.headers,
      "the content policy allows 'unsafe-eval'; the content policy does not let the page call https://auth.shop.test",
    )
  })

  it('an API that is not ready, and one that does not answer', async () => {
    assert.match((await wrongIn(site({ [`${APP}/api/readyz`]: [503, ''] }))).wrong.api, /readyz answers 503/)
    assert.equal((await wrongIn(site({ [`${APP}/api/readyz`]: [0] }))).wrong.api, 'ECONNREFUSED')
  })

  it('an API that nothing leads to, although the web server answers 200 with the page', async () => {
    const { wrong } = await wrongIn(site({ [`${APP}/api/readyz`]: [200, PAGE, HEADERS] }))
    assert.match(wrong.api, /answers with a page: the address leads to the web app/)
  })

  it('a sign-in that calls itself something else', async () => {
    const issuer = 'http://keycloak:8080/realms/app'
    const { wrong } = await wrongIn(
      site({ [`${AUTH}/.well-known/openid-configuration`]: [200, JSON.stringify({ issuer })] }),
    )
    assert.match(wrong['sign-in'], /calls itself http:\/\/keycloak:8080/)
  })

  it('no address of the API, and says so instead of passing it in silence', async () => {
    const { results } = await wrongIn(site({ [`${APP}/config/runtime.json`]: [404, ''] }))
    assert.match(results.find(({ name }) => name === 'api').what, /left out, because neither/)
  })

  it('a page that also answers without https', async () => {
    const { wrong } = await wrongIn(site({ 'http://app.shop.test/': [200, PAGE, HEADERS] }))
    assert.match(wrong.https, /answers 200 and does not lead to https/)
  })

  it('a certificate that ends soon, on any of the hosts, or that is no good', async () => {
    const soon = await wrongIn(site(), { days: (host) => (host === 'auth.shop.test' ? 13 : 14) })
    assert.match(soon.wrong.certificate, /^auth\.shop\.test: it ends in 13 days/)
    const bad = await wrongIn(site(), {
      days: () => {
        throw Object.assign(new Error('x'), { code: 'CERT_HAS_EXPIRED' })
      },
    })
    assert.equal(bad.wrong.certificate, 'auth.shop.test: x')
  })
})

it('reads a content policy as a browser does', () => {
  const may = (policy, address) => mayCall(policy, address, APP)
  assert.ok(may('connect-src https://api.shop.test', 'https://api.shop.test/v1'))
  assert.ok(
    may('connect-src https://*.shop.test', 'https://api.shop.test') &&
      may('connect-src https:', 'https://api.shop.test'),
  )
  assert.ok(
    !may('connect-src https://*.shop.test', 'https://shop.test') &&
      !may('connect-src https://*.shop.test', 'https://evilshop.test'),
  )
  assert.ok(
    !may("connect-src 'none'; default-src *", 'https://api.shop.test') &&
      !may("default-src 'self'", 'https://api.shop.test'),
  )
  assert.ok(may("script-src 'self'", 'https://api.shop.test'), 'without either directive nothing is closed')
})

describe('the command', () => {
  /** Runs main with the console held back: `[exit code, everything it printed]`. */
  async function quiet(argv, tools) {
    const { log, error } = console
    const lines = []
    console.log = console.error = (line) => lines.push(line)
    try {
      return [await main(argv, tools), lines.join('\n')]
    } finally {
      Object.assign(console, { log, error })
    }
  }
  const get = async (address) =>
    new Response(...(([status, body, headers]) => [body, { status, headers }])(site()[address] ?? [404, '']))
  const certificate = async () => Date.now() + 60 * DAY

  it('ends with 0 when all is well, 1 when something is not, and says what was left out', async () => {
    assert.equal((await quiet(['--url', APP], { get, certificate }))[0], 0)
    const [code, said] = await quiet(['--url', APP, '--environment', 'staging'], { get, certificate })
    assert.equal(code, 1)
    assert.match(said, /^BAD {2}settings: /m)
    const [skipped, words] = await quiet(['--url', APP, '--environment', 'staging', '--skip', 'settings'], {
      get,
      certificate,
    })
    assert.equal(skipped, 0)
    assert.match(words, /^-- {3}settings: left out$/m)
  })

  it('refuses what it does not understand', async () => {
    for (const argv of [
      [],
      ['--url', 'app.shop.test'],
      ['--url'],
      ['--page', APP],
      ['--url', APP, '--skip', 'all'],
      ['--url', APP, '--days', 'many'],
    ]) {
      assert.equal((await quiet(argv))[0], 2, argv.join(' '))
    }
  })
})
