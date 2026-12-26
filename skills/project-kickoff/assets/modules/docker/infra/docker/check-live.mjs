// Looks at the running product from outside, as a visitor's browser would, and finds what a health check inside cannot:
// a page whose script is missing, settings of another environment, an API that the page may not call, a sign-in that
// names another address, a certificate that is about to end.
//
//   page          answers with HTML, and each script it names really is one (a server that answers every address with
//                 the page gives 200 for a missing script too)
//   settings      /config/runtime.json is that of this environment and leads to no address of a developer's machine
//   headers       a content policy without 'unsafe-eval' that lets the page reach the API and sign-in; HSTS; nosniff
//   https         the address without the "s" leads to the one with it
//   api           /readyz says 200
//   sign-in       its discovery document answers and names the same issuer, letter for letter
//   certificate   of each of these hosts: valid, and with some days left
//
// release.mjs asks it before and after a switch. Any timer can run it too, best on another machine than the product's:
// all other telemetry falls silent together with the product. It only reads, and needs no key.
import { connect } from 'node:tls'

import { Refusal } from './common.mjs'
import { isMain } from './init-env.mjs'

const HELP = `
node infra/docker/check-live.mjs --url https://app.example.com
node infra/docker/check-live.mjs --api https://api.example.com        a product without a page

  --url <address>         the page. Where the API and sign-in are, its settings file says
  --api <address>         the API, instead of what the settings say
  --auth <address>        sign-in's issuer, instead of what the settings say
  --environment <name>    what the settings must say (production; for localhost: local)
  --days <number>         how long the certificates must still hold (14)
  --skip <name>           leave this check out, for example settings when the app has no such file; may be given again

For an address on localhost the checks about https are left out. Exit 0 when all is well, 1 when something is not, 2 for
wrong use.
`

const CHECKS = ['page', 'settings', 'headers', 'https', 'api', 'sign-in', 'certificate']
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])$/
const isLocal = (address) => LOCAL.test(new URL(address).hostname)

/** When the certificate of a host ends, in milliseconds. A certificate that a browser would refuse is an error. */
const certificateEnd = (host, port) =>
  new Promise((done, fail) => {
    const socket = connect({ host, port, servername: host, timeout: 10_000 }, () => {
      done(Date.parse(socket.getPeerCertificate().valid_to))
      socket.end()
    })
    socket.once('timeout', () => socket.destroy(new Error('no answer within 10 s')))
    socket.once('error', fail)
  })

/** Whether a content policy lets the page call an address. */
export function mayCall(policy, address, page) {
  const directives = new Map(
    policy
      .split(';')
      .map((part) => part.trim().split(/\s+/))
      .map(([name, ...sources]) => [name.toLowerCase(), sources]),
  )
  const { origin, protocol, hostname } = new URL(address)
  return (directives.get('connect-src') ?? directives.get('default-src') ?? ['*']).some((source) => {
    if (source === "'self'") return origin === new URL(page).origin
    if (source === '*' || source === protocol) return true
    const [, scheme, base] = /^(?:(https?:)\/\/)?\*(\.[^/:]+)/.exec(source) ?? []
    if (base) return hostname.endsWith(base) && (!scheme || scheme === protocol)
    return URL.canParse(source) && new URL(source).origin === origin
  })
}

const NO_DEVELOPERS_PLACE = /\/\/(localhost|127\.0\.0\.1|[\w.-]*example\.(com|org|test))\b/

/**
 * Looks at everything: `[{ name, what, ok }]`, `ok` null for what was left out. `get` is fetch, and `certificate(host,
 * port)` says when that one ends; the tests hand in their own.
 */
export async function checkLive(options, { get = fetch, certificate = certificateEnd, now = Date.now } = {}) {
  const { url, days = 14, skip = [] } = options
  const first = url ?? options.api
  const local = isLocal(first)
  const environment = options.environment ?? (local ? 'local' : 'production')
  const results = []
  const add = (name, problem, good) => results.push({ name, ok: !problem, what: problem || good })
  /** Runs one check. What it throws is its result: this script reports, it does not end in the middle. */
  const check = async (name, look) => {
    if (skip.includes(name)) results.push({ name, ok: null, what: 'left out' })
    else {
      try {
        await look()
      } catch (error) {
        add(name, String(error.cause?.code ?? error.message))
      }
    }
  }
  const ask = async (address) => {
    const answer = await get(address, { redirect: 'manual', signal: AbortSignal.timeout(10_000) })
    const to = answer.headers.get('location')
    if (answer.status !== 200) throw new Error(`${address} answers ${answer.status}${to ? ` and leads to ${to}` : ''}`)
    return answer
  }

  let api = options.api ?? null
  let auth = options.auth ?? null
  let policy = ''
  if (url) {
    let page = null
    await check('page', async () => {
      page = await ask(url)
      const html = await page.text()
      if (!/^text\/html\b/i.test(page.headers.get('content-type') ?? '')) throw new Error(`${url} is no page`)
      const named = [...html.matchAll(/<script\b[^>]*\bsrc=["']([^"']+)["']/gi)].map(([, src]) => new URL(src, url))
      const own = named.filter(({ origin }) => origin === new URL(url).origin)
      for (const script of own) {
        const type = (await ask(script.href)).headers.get('content-type') ?? 'nothing'
        if (!/javascript/i.test(type))
          throw new Error(`${script.pathname} is ${type} and no script: the page names a file that is not there`)
      }
      add('page', '', `answers, with ${own.length} scripts of its own`)
    })
    await check('settings', async () => {
      const text = await (await ask(new URL('/config/runtime.json', url).href)).text()
      let settings
      try {
        settings = JSON.parse(text)
      } catch {
        throw new Error('/config/runtime.json is not JSON')
      }
      const absolute = (address) => (address ? new URL(address, url).href.replace(/\/$/, '') : null)
      api ??= absolute(settings.apiUrl)
      auth ??= settings.authUrl || null
      const wrong = Object.entries(settings)
        .filter(([, value]) => !local && NO_DEVELOPERS_PLACE.test(value))
        .map(([key]) => key)
      if (settings.environment !== environment)
        add('settings', `they are those of ${settings.environment || 'no environment'}, not of ${environment}`)
      else
        add(
          'settings',
          wrong.length && `${wrong.join(', ')} leads to a developer's machine or an example`,
          `are those of ${environment}`,
        )
    })
    await check('headers', async () => {
      const { headers } = page ?? (await ask(url))
      policy = headers.get('content-security-policy') ?? ''
      const age = Number(/max-age=(\d+)/.exec(headers.get('strict-transport-security') ?? '')?.[1] ?? 0)
      const closed = policy ? [api, auth].filter((address) => address && !mayCall(policy, address, url)) : []
      const problems = [
        !policy && 'no content-security-policy',
        /'unsafe-eval'/.test(policy) && "the content policy allows 'unsafe-eval'",
        ...closed.map((address) => `the content policy does not let the page call ${new URL(address).origin}`),
        !local && !age && 'no strict-transport-security',
        headers.get('x-content-type-options') !== 'nosniff' && 'no x-content-type-options: nosniff',
      ].filter(Boolean)
      add('headers', problems.join('; '), 'are there')
    })
  }
  if (!local) {
    await check('https', async () => {
      const plain = new URL(first)
      plain.protocol = 'http:'
      const answer = await get(plain.href, { redirect: 'manual', signal: AbortSignal.timeout(10_000) })
      const to = answer.headers.get('location') ?? ''
      add(
        'https',
        !(answer.status >= 300 && answer.status < 400 && to.startsWith('https:')) &&
          `${plain.href} answers ${answer.status} and does not lead to https`,
        'the plain address leads to it',
      )
    })
  }
  const leaveOut = (name) =>
    results.push({
      name,
      ok: null,
      what: `left out, because neither the settings nor --${name === 'api' ? 'api' : 'auth'} says where it is`,
    })
  if (!api) leaveOut('api')
  else {
    await check('api', async () => {
      const ready = `${api.replace(/\/$/, '')}/readyz`
      // The web server answers every address it does not know with the page, and with 200.
      const isPage = /^text\/html\b/i.test((await ask(ready)).headers.get('content-type') ?? '')
      add(
        'api',
        isPage && `${ready} answers with a page: the address leads to the web app and not to the API`,
        'is ready',
      )
    })
  }
  if (!auth) leaveOut('sign-in')
  else {
    await check('sign-in', async () => {
      const { issuer } = await (await ask(`${auth.replace(/\/$/, '')}/.well-known/openid-configuration`)).json()
      add(
        'sign-in',
        issuer !== auth && `it calls itself ${issuer}, but the app knows it as ${auth}: every token would be refused`,
        'answers under the address the app knows',
      )
    })
  }
  if (!local) {
    const hosts = new Map(
      [first, api, auth]
        .filter(Boolean)
        .map((address) => new URL(address))
        .filter(({ protocol }) => protocol === 'https:')
        .map((at) => [at.host, at]),
    )
    for (const { hostname, port } of hosts.values()) {
      await check('certificate', async () => {
        const end = await certificate(hostname, Number(port) || 443).catch((error) => {
          throw new Error(`${hostname}: ${error.message}`)
        })
        const left = Math.floor((end - now()) / 86_400_000)
        add(
          'certificate',
          !(left >= days) && `${hostname}: it ends in ${left} days, and nobody has renewed it`,
          `${hostname}: holds for ${left} days`,
        )
      })
    }
  }
  return results
}

const wrongUse = (message) => new Refusal(message, 2)

export function readArgs(argv) {
  const options = { skip: [] }
  for (let i = 0; i < argv.length; i += 2) {
    const [, name] = /^--(url|api|auth|environment|days|skip)$/.exec(argv[i]) ?? []
    const value = argv[i + 1]
    if (!name) throw wrongUse(`there is no option ${argv[i]}; see --help`)
    if (!value || value.startsWith('--')) throw wrongUse(`--${name} needs a value`)
    if (['url', 'api', 'auth'].includes(name) && !/^https?:$/.test(URL.canParse(value) && new URL(value).protocol))
      throw wrongUse(`--${name} needs a whole address, with https://`)
    if (name === 'skip' && !CHECKS.includes(value)) throw wrongUse(`--skip knows ${CHECKS.join(', ')}`)
    if (name === 'skip') options.skip.push(value)
    else options[name] = name === 'days' ? Number(value) : value
  }
  if (!options.url && !options.api) throw wrongUse('it needs --url or --api; see --help')
  if (options.days !== undefined && !(options.days >= 0)) throw wrongUse('--days needs a number')
  return options
}

export async function main(argv, tools = {}) {
  let options
  try {
    options = readArgs(argv)
  } catch (error) {
    if (!(error instanceof Refusal)) throw error
    console.error(`check-live: ${error.message}`)
    return error.code
  }
  const results = await checkLive(options, tools)
  for (const { name, ok, what } of results)
    console.log(`${ok === null ? '--  ' : ok ? 'ok  ' : 'BAD '} ${name}: ${what}`)
  return results.some(({ ok }) => ok === false) ? 1 : 0
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2)
  if (args.includes('--help') || args.includes('-h')) console.log(HELP.trim())
  else process.exitCode = await main(args)
}
