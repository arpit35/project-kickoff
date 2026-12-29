// The masks of ../alloy/pipeline.alloy and ../alloy/browser.alloy, held to the list in cases.mjs. alloy.mjs reads them out
// of the files, so a mask that is changed there is a mask that is tested here.
import { equal, deepEqual, match, ok, throws } from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { exportsOf, parseAlloy, parseFile, regexOf, runStages, runStatements, statementsOf } from './alloy.mjs'
import { ADDRESSES, DELETED, FIELDS_KEPT, KEPT, MASKED } from './cases.mjs'

const pipeline = parseFile(new URL('../alloy/pipeline.alloy', import.meta.url))
const statements = statementsOf(pipeline)
const BROWSER = new URL('../alloy/browser.alloy', import.meta.url)
const browser = existsSync(BROWSER) ? parseFile(BROWSER) : undefined // a project without a web app deletes it

const through = (what, record) =>
  runStatements(statements[what], { attributes: {}, resource: { attributes: {} }, ...record })
const inAttribute = (what) => (text) => through(what, { attributes: { note: text } }).attributes.note

/** The text as one field among others, with its quotation marks escaped. What it became has to be readable JSON still. */
function inJson(text, clean) {
  const { event, level } = JSON.parse(clean(JSON.stringify({ event: text, level: 'info' })))
  equal(level, 'info', 'a mask went beyond its field')
  return event
}

/** Every place where a text can reach a store, and what the collector makes of it there. */
const PLACES = {
  'an attribute of the service': inAttribute('trace resource'),
  'an attribute of a span': inAttribute('trace span'),
  'the name of a span': (text) => through('trace span', { name: text }).name,
  'an attribute of an event of a span': inAttribute('trace spanevent'),
  'an attribute of a log line': inAttribute('log log'),
  'an attribute of the service that logs': inAttribute('log resource'),
  'a log line': (text) => through('log log', { body: text }).body,
  'a log line in JSON': (text) => inJson(text, (line) => through('log log', { body: line }).body),
  'a log line that is a group of fields': (text) =>
    JSON.parse(through('log log', { body: { event: text } }).body).event,
  'an attribute of the service that measures': inAttribute('metric resource'),
  ...(browser && {
    'a line from a browser': (text) => runStages(browser, 'browser', text),
    'a field of a line from a browser': (text) => inJson(text, (line) => runStages(browser, 'browser', line)),
  }),
}

for (const [place, clean] of Object.entries(PLACES)) {
  test(`secrets are masked in ${place}`, () => {
    for (const [what, text, secrets] of MASKED) {
      const left = clean(text)
      for (const secret of [secrets].flat()) ok(!left.includes(secret), `${what} came through: ${left}`)
      match(left, /\[REDACTED\]/, what)
    }
  })

  test(`a secret of an address is masked in ${place}, however the address is escaped`, () => {
    // All in one text, because each text goes through every mask of the file.
    const left = clean(ADDRESSES.map(([text]) => text).join(' and ')).split(' and ')
    deepEqual(
      left.filter((text, n) => text.includes(ADDRESSES[n][1]) || !text.endsWith('[REDACTED] took 12 ms')),
      [],
    )
  })

  test(`ordinary texts are left alone in ${place}`, () => {
    for (const text of KEPT) equal(clean(text), text)
  })
}

test('a filter in another language gets the same list', () => {
  const said = execFileSync(process.execPath, [fileURLToPath(new URL('cases.mjs', import.meta.url))], {
    encoding: 'utf8',
  })
  const { masked, addresses, kept, repeated } = JSON.parse(said)
  deepEqual([masked, addresses, kept], [MASKED, ADDRESSES, KEPT])
  ok(repeated.length > 10 && repeated.every((part) => part.length > 0))
})

test('what stands around a secret stays, so the line can still be read', () => {
  const line = PLACES['a log line']
  equal(
    line('sign-in failed with password=abc123 for the user'),
    'sign-in failed with password=[REDACTED] for the user',
  )
  equal(
    line('cannot reach postgresql://app:abc123@postgres:5432/app'),
    'cannot reach postgresql://[REDACTED]@postgres:5432/app',
  )
  equal(line('{"password": "a b c", "user": 7}'), '{"password": "[REDACTED]", "user": 7}')
  equal(
    line('GET /callback?state=1&code=abc123&next=2 took 12 ms'),
    'GET /callback?state=1&code=[REDACTED]&next=2 took 12 ms',
  )
})

test('a log line that is a group of fields is masked too', () => {
  const { body } = through('log log', { body: { event: 'sign-in', password: 'abc 123' } })
  equal(body, '{"event":"sign-in","password":"[REDACTED]"}')
})

test('fields with a telling name go, the fields that explain a fault stay', () => {
  for (const what of [
    'trace resource',
    'trace span',
    'trace spanevent',
    'log resource',
    'log log',
    'metric resource',
  ]) {
    const fields = { ...Object.fromEntries(DELETED.map((name) => [name, 'something'])), ...FIELDS_KEPT }
    const { attributes } = through(what, { attributes: fields })
    delete attributes['deployment.environment.name'] // the statements add this one
    deepEqual(attributes, FIELDS_KEPT, what)
  }
})

test('the message of an exception goes, its type and the lines of code stay', () => {
  const stack =
    'Traceback (most recent call last):\n  File "/app/a.py", line 4, in create\nValueError: Ada is not a number'
  for (const what of ['trace spanevent', 'log log']) {
    const { attributes } = through(what, { attributes: { 'exception.message': 'Ada', 'exception.stacktrace': stack } })
    equal('exception.message' in attributes, false)
    equal(attributes['exception.stacktrace'], '\n  File "/app/a.py", line 4, in create\n')
  }
})

test('what follows an escaped ? or # in an address goes as well', () => {
  for (const [sent, kept] of [
    ['/back%3Fnote%3Dada', '/back'],
    ['/share%2523eyJhIjoxfQ', '/share'],
    ['/a%20b/c?x=1', '/a%20b/c'],
    ['/files/50%25.txt', '/files/50%25.txt'],
  ]) {
    const names = ['url.path', 'url.full', 'http.url', 'http.target']
    const { attributes } = through('trace span', {
      kind: 'client',
      attributes: Object.fromEntries(names.map((name) => [name, sent])),
    })
    deepEqual(attributes, Object.fromEntries(names.map((name) => [name, kept])))
    if (browser) {
      const line = runStages(browser, 'browser', `kind=event page_url=https://example.com${sent} view_name=x`)
      const rest = sent === kept ? '' : /[?#]|%(25)*(3F|23)/.exec(sent)[0] + '[REDACTED]'
      equal(line, `kind=event page_url=https://example.com${kept}${rest} view_name=x`)
    }
  }
})

test('a request keeps the template of its address and loses the address', () => {
  const { attributes } = through('trace span', {
    kind: 'server',
    attributes: { 'http.route': '/orders/{id}', 'url.path': '/orders/42', 'url.full': 'http://api/orders/42?x=1' },
  })
  deepEqual(attributes, { 'http.route': '/orders/{id}' })
  const call = through('trace span', { kind: 'client', attributes: { 'url.full': 'http://mail/send?to=ada' } })
  equal(call.attributes['url.full'], 'http://mail/send')
})

test('a metric keeps only the labels of its list', () => {
  const { attributes } = through('metric datapoint', {
    attributes: { 'http.route': '/orders/{id}', 'user.id': '42' },
    resource: { attributes: { 'service.name': 'api', 'deployment.environment.name': 'local' } },
  })
  deepEqual(attributes, { 'http.route': '/orders/{id}', 'service.name': 'api', 'deployment.environment.name': 'local' })
})

test('what a browser adds to its lines is masked', { skip: !browser && 'the project has no browser part' }, () => {
  equal(
    runStages(
      browser,
      'browser',
      'kind=event page_url="https://example.com/orders?q=ada#x" user_username="ada" user_email=ada view_name=orders',
    ),
    'kind=event page_url="https://example.com/orders?[REDACTED]" user_username=[REDACTED] user_email=[REDACTED] view_name=orders',
  )
})

test('the reader stops at what it does not know, so nothing is skipped without a word', () => {
  throws(() => regexOf('(?!a)b'), /not the same/)
  throws(() => regexOf('(a)\\1'), /not the same/)
  throws(() => regexOf('[[:alpha:]]'), /not the same/)
  throws(() => runStatements(['truncate_all(attributes, 10)'], { attributes: {} }), /does not know the function/)
  throws(() => runStatements(['set(name, "x") where name != nil'], { attributes: {} }), /does not know the condition/)
  throws(() => parseAlloy('a "b" { c = | }'), /cannot read/)
  throws(() => runStages(parseAlloy('loki.process "browser" { stage.drop { } }'), 'browser', 'x'), /does not know/)
  throws(() => exportsOf(parseAlloy('declare "a" { argument "on" { } }\na "b" { }')), /does not say on/)
})
