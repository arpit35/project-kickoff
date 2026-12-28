// Sends the list of cases.mjs through the running collector and looks at what the stores kept: the proof that Alloy reads
// its files as redaction.test.mjs does. CI runs it after each change of this folder; run it by hand after a new image.
//
//   docker compose --profile observability up -d --wait
//   node infra/observability/tests/probe.mjs
//
// Exit code: 0 the stores hold no secret and every ordinary text, 1 not so, 2 the stack does not answer.
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'

import { KEPT, MASKED } from './cases.mjs'

if (existsSync('.env')) process.loadEnvFile('.env') // another stack beside the first one has other ports
const at = (name, port) => `http://127.0.0.1:${process.env[name] || port}`
const OTLP = at('ALLOY_HTTP_HOST_PORT', 4318)
const BROWSER = at('ALLOY_BROWSER_HOST_PORT', 12347)
const WEB = existsSync(new URL('../alloy/browser.alloy', import.meta.url)) // a project without a web app deletes it
const ORIGIN = `http://localhost:${process.env.WEB_HOST_PORT || 8080}`

const TEXTS = [...MASKED.map(([, text]) => text), ...KEPT]
const run = randomBytes(8).toString('hex')
const traceId = randomBytes(16).toString('hex')
const now = `${Date.now()}000000`

const text = (value) => ({ stringValue: value })
const fields = (prefix) => TEXTS.map((value, n) => ({ key: `${prefix}${n}`, value: text(value) }))
const inParts = (list, size) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, n) => list.slice(n * size, (n + 1) * size))
const service = { attributes: [{ key: 'service.name', value: text(`probe-${run}`) }] }
const span = (name, more) => ({
  traceId,
  spanId: randomBytes(8).toString('hex'),
  kind: 1,
  startTimeUnixNano: now,
  endTimeUnixNano: now,
  name,
  ...more,
})

const SENT = {
  traces: {
    resourceSpans: [
      {
        resource: { attributes: [...service.attributes, ...fields('service')] },
        scopeSpans: [
          {
            spans: [
              span('fields', {
                attributes: fields('span'),
                events: [{ timeUnixNano: now, name: 'event', attributes: fields('event') }],
              }),
              ...TEXTS.map((name) => span(name)),
            ],
          },
        ],
      },
    ],
  },
  logs: {
    resourceLogs: [
      {
        resource: service,
        scopeLogs: [
          {
            logRecords: [
              ...TEXTS.map((value) => ({ timeUnixNano: now, body: text(value) })),
              // The store takes at most 128 fields for a line.
              ...inParts(fields('log'), 50).map((attributes) => ({
                timeUnixNano: now,
                body: text('fields'),
                attributes,
              })),
              { timeUnixNano: now, body: { kvlistValue: { values: fields('body') } } },
            ],
          },
        ],
      },
    ],
  },
  metrics: {
    resourceMetrics: [
      {
        resource: { attributes: [...service.attributes, ...fields('service')] },
        scopeMetrics: [
          { metrics: [{ name: 'probe_ratio', gauge: { dataPoints: [{ timeUnixNano: now, asDouble: 1 }] } }] },
        ],
      },
    ],
  },
}

async function call(url, body, headers = {}) {
  const options = body && {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  }
  const answer = await fetch(url, { ...options, signal: AbortSignal.timeout(10_000) }).catch((error) => {
    console.error(
      `${url} does not answer (${error.cause?.code ?? error.name}). Start it: docker compose --profile observability up -d --wait`,
    )
    process.exit(2)
  })
  if (body && !answer.ok) {
    console.error(`${url} answered ${answer.status}: ${await answer.text()}`)
    process.exit(2)
  }
  return answer.ok ? answer.json().catch(() => undefined) : undefined
}

const lines = (answer) =>
  (answer?.data?.result ?? []).flatMap(({ stream, values }) => [stream, ...values.map(([, line]) => line)])
const query = (stream) =>
  `${at('LOKI_HOST_PORT', 3110)}/loki/api/v1/query_range?since=1h&limit=2000&query=${encodeURIComponent(stream)}`

/** What each store holds: how it is read, and how many times it has to have every text. */
const STORES = {
  'Tempo (traces)': { read: () => call(`${at('TEMPO_HOST_PORT', 3200)}/api/v2/traces/${traceId}`), times: 4 },
  'Loki (logs)': { read: async () => lines(await call(query(`{service_name="probe-${run}"}`))), times: 3 },
  'Prometheus (metrics)': {
    read: async () =>
      (await call(`${at('PROMETHEUS_HOST_PORT', 9090)}/api/v1/query?query=target_info{job="probe-${run}"}`))?.data
        ?.result,
    times: 1,
  },
  ...(WEB && {
    'Loki (browser)': { read: async () => lines(await call(query(`{service_name="web"} |= "${run}"`))), times: 1 },
  }),
}

/** Every text inside an answer, however deep. A field that is JSON itself is opened too. */
function textsOf(value) {
  if (value === null || typeof value !== 'object') {
    const inside = typeof value === 'string' && /^[{"]/.test(value) ? parsed(value) : undefined
    return inside === undefined ? [String(value)] : [value, ...textsOf(inside)]
  }
  return Object.values(value).flatMap(textsOf)
}

function parsed(value) {
  try {
    return JSON.parse(value)
  } catch {
    return undefined
  }
}

const SECRETS = [...new Set(MASKED.flatMap(([, , secrets]) => secrets))]
/** Where a secret is still to be read, with what stands before it: the same one is in several texts of the list. */
const placesOf = (found, secret) =>
  found
    .filter((each) => each.includes(secret))
    .map((each) => each.slice(Math.max(0, each.indexOf(secret) - 50), each.indexOf(secret) + secret.length))

for (const [signal, body] of Object.entries(SENT)) await call(`${OTLP}/v1/${signal}`, body)
if (WEB) {
  // In one request, as Faro sends them too: the collector takes only so many requests in a second.
  const timestamp = new Date().toISOString()
  const logs = TEXTS.map((message) => ({ message, level: 'info', timestamp, context: { run } }))
  await call(`${BROWSER}/collect`, { meta: { app: { name: 'web' } }, logs }, { origin: ORIGIN })
}

let failed = false
for (const [store, { read, times }] of Object.entries(STORES)) {
  let found = []
  const count = (wanted) =>
    found.filter((each) => each.includes(wanted) || each.includes(JSON.stringify(wanted).slice(1, -1))).length
  let missing = KEPT
  for (let tries = 0; tries < 60 && missing.length > 0; tries += 1) {
    found = textsOf((await read()) ?? [])
    missing = KEPT.filter((each) => count(each) < times)
    if (missing.length > 0) await new Promise((done) => setTimeout(done, 1000))
  }
  const leaked = new Set(SECRETS.flatMap((secret) => placesOf(found, secret)))
  for (const place of leaked) console.error(`${store}: came through: ${JSON.stringify(place)}`)
  for (const each of missing) console.error(`${store}: changed or lost: ${each}`)
  failed ||= leaked.size > 0 || missing.length > 0
  console.log(`${store}: ${found.length} texts read, ${leaked.size} secrets, ${missing.length} ordinary texts missing`)
}
process.exitCode = failed ? 1 : 0
