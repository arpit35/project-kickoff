import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PassThrough, Readable } from 'node:stream'
import { after, describe, it } from 'node:test'

import { Refusal } from './common.mjs'
import { ROOT } from './init-env.mjs'
import { main } from './stack-smoke.mjs'

const made = []
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })))
const APP = {
  service: 'api',
  exists: 'backend/pyproject.toml',
  port: 8000,
  alive: '/livez',
  ready: '/readyz',
  needs: ['postgres'],
  degradedWithout: ['valkey'],
}
function repo(smoke, { withApp = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'stack-smoke-'))
  made.push(root)
  const files = {
    'research/delivery/steps/docker.ci.json': JSON.stringify({ stack: { smoke } }),
    ...(withApp && { [APP.exists]: '' }),
  }
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

/** What an app says that keeps every promise: `away` maps a dependency that is gone to the milliseconds since then,
 *  `back` is the time since the last return, and `lost` holds every name that was away at some time. */
const GOOD = ({ away, back }) => {
  if ('postgres' in away) return { ready: [away.postgres > 1000 ? 503 : 200, 'unready'] }
  if ('valkey' in away) return { ready: [200, away.valkey > 1000 ? 'degraded' : 'ready'] }
  return { ready: back < 2000 ? [503, 'unready'] : [200, 'ready'] }
}
/** Runs the script against a stack that is played, on a clock that only moves when somebody waits. */
async function smoke(app, { smoke: settings = [APP], exitCode = 0, restarts = false, ...options } = {}) {
  let clock = 0
  const stopped = {}
  const lost = new Set()
  let backAt = -10_000
  let starts = 0
  const lines = []
  const calls = []
  const said = (text = '', status = 0) => ({
    stdin: new PassThrough().resume(),
    stdout: Readable.from([Buffer.from(text)]),
    ended: Promise.resolve({ status, stderr: '' }),
  })
  const start = (_, args) => {
    calls.push(args.join(' '))
    const name = args.at(-1)
    if (args.includes('port')) return said('127.0.0.1:8123\n')
    if (args.includes('ps'))
      return said(
        JSON.stringify({
          ID: `id-${name}`,
          Health: name in stopped ? '' : 'healthy',
          ExitCode: name in stopped ? exitCode : 0,
        }),
      )
    if (args[0] === 'inspect') return said(`${name} since ${restarts ? calls.length : starts}`)
    if (args.includes('stop')) {
      stopped[name] = clock
      lost.add(name)
    }
    if (args[0] === 'start' && name.slice(3) in stopped) {
      delete stopped[name.slice(3)]
      backAt = clock
    }
    return said()
  }
  const ask = async (url) => {
    const { port, pathname } = new URL(url)
    assert.equal(port, '8123')
    if ('api' in stopped || (lost.has('api') && clock - backAt < 5_000)) throw new Error('refused')
    const away = Object.fromEntries(Object.entries(stopped).map(([name, at]) => [name, clock - at]))
    const { ready, alive = 200 } = app({ away, lost, back: clock - backAt })
    if (pathname === '/livez') return new Response('', { status: alive })
    return new Response(JSON.stringify({ status: ready[1] }), { status: ready[0] })
  }
  let code
  try {
    code = await main([], {
      root: repo(settings, options),
      start,
      ask,
      now: () => clock,
      wait: async (ms) => void (clock += ms),
      log: (line) => lines.push(line),
    })
  } catch (error) {
    if (!(error instanceof Refusal)) throw error
    lines.push(error.message)
    code = error.code
  }
  return { code, said: lines.join('\n'), calls, stopped }
}

describe('an app that keeps its promises', () => {
  it('is unready without its database, degraded without its cache, and ends cleanly', async () => {
    const { code, said, stopped } = await smoke(GOOD)
    assert.equal(code, 0, said)
    assert.match(said, /api without postgres: not ready after 1\.\d s, ready again 2\.\d s after it was back/)
    assert.match(said, /api without valkey: degraded after 1\.\d s, ready again/)
    assert.match(said, /api ends cleanly/)
    assert.deepEqual(stopped, {})
  })

  it('may end by the stop signal itself', async () => {
    assert.equal((await smoke(GOOD, { exitCode: 143 })).code, 0)
  })
})

describe('an app that does not', () => {
  const without = (name, change) => (state) => (name in state.away ? { ...GOOD(state), ...change(state) } : GOOD(state))
  for (const [what, app, words, options] of [
    [
      'says that it is ready without its database',
      without('postgres', () => ({ ready: [200, 'ready'] })),
      /without postgres it has to say 503 within 10 s; \/readyz says 200 "ready"/,
    ],
    [
      'takes itself out of service because its cache is away',
      without('valkey', ({ away }) => ({ ready: away.valkey > 1000 ? [503, 'unready'] : [200, 'ready'] })),
      /without valkey it has to stay ready and say "degraded", and it said 503/,
    ],
    [
      'says nothing about its missing cache',
      without('valkey', () => ({ ready: [200, 'ready'] })),
      /without valkey it has to stay ready and say "degraded" within 10 s/,
    ],
    [
      'calls itself dead when its database is away',
      without('postgres', () => ({ alive: 500 })),
      /\/livez said 500 while a dependency was away/,
    ],
    [
      'never finds its database again',
      ({ lost, ...state }) => (lost.has('postgres') ? { ready: [503, 'unready'] } : GOOD(state)),
      /with postgres back it has to be ready within 30 s; \/readyz says 503/,
    ],
    ['was started again on the way', GOOD, /was started again on the way/, { restarts: true }],
    ['has to be killed', GOOD, /ended with 137 after the stop signal: Docker had to kill it/, { exitCode: 137 }],
  ]) {
    it(`${what} is found, and the stack is left running`, async () => {
      const { code, said, stopped } = await smoke(app, options)
      assert.equal(code, 1, said)
      assert.match(said, words)
      assert.deepEqual(stopped, {})
    })
  }
})

describe('the settings', () => {
  it('leave out an app that is not there yet, with a word, and start nothing', async () => {
    const { code, said, calls } = await smoke(GOOD, { withApp: false })
    assert.deepEqual([code, calls], [0, []])
    assert.match(said, /api is skipped, because backend\/pyproject\.toml is not there yet/)
  })

  it('without any app are a mistake, and not a success', async () => {
    assert.match((await smoke(GOOD, { smoke: [] })).said, /names no app under stack\.smoke/)
  })

  it('that are shipped name services of compose.yaml', () => {
    const { stack } = JSON.parse(readFileSync(join(ROOT, 'research/delivery/steps/docker.ci.json'), 'utf8'))
    for (const app of stack.smoke)
      for (const name of [app.service, ...app.needs, ...app.degradedWithout]) assert.match(name, /^[a-z][a-z0-9-]*$/)
  })
})
