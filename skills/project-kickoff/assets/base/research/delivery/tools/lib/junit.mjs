// Reads a JUnit XML report, the one format that almost every test runner writes (Playwright, Vitest, Jest, pytest,
// node --test, Gradle, Maven, gotestsum): how many tests ran, and which ones failed in which file.
import { posix } from 'node:path'

import { slashes } from './repo.mjs'

const NAMED = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' }
const once = (text) =>
  text.replace(/&(?:#x([\da-f]+)|#(\d+)|(\w+));/gi, (all, hex, dec, name) => {
    if (hex || dec) return String.fromCodePoint(parseInt(hex ?? dec, hex ? 16 : 10))
    return NAMED[name] ?? all
  })
/** Twice, because the reporter of `node --test` escapes a failure's text twice. */
const unescape = (text) => once(once(text))
const attributes = (text) =>
  Object.fromEntries(
    [...text.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((m) => [m[1], unescape(m[2] ?? m[3])]),
  )

const TAG =
  /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)(testsuite|testcase|failure|error|skipped|flakyFailure|flakyError)\b((?:"[^"]*"|'[^']*'|[^"'>])*?)(\/?)>|[^<]+|</g

/**
 * Every test of a report: `[{ suite, host, at, classname, name, file, state, flaky, message, text }]`; passed, failed or
 * skipped. `host` is where Playwright puts its project. `flaky` is a pass on a second try, where the runner says so.
 */
export function readJunit(xml) {
  const tests = []
  const suites = []
  let test = null
  let inside = false
  for (const [text, cdata, closing, tag, inner, selfClosed] of xml.matchAll(TAG)) {
    if (!tag) {
      if (test && inside) test.text += cdata ?? unescape(text)
    } else if (tag === 'testsuite') {
      if (closing) suites.pop()
      else if (!selfClosed) suites.push(attributes(inner))
    } else if (tag === 'testcase') {
      if (!closing) {
        const { classname = '', name = '', file } = attributes(inner)
        const suite = suites.at(-1) ?? {}
        const from = { suite: suite.name ?? '', host: suite.hostname ?? '', at: suite.timestamp ?? '' }
        test = { ...from, classname, name, file: file ?? suite.file ?? '', state: 'passed', flaky: false, message: '', text: '' }
        tests.push(test)
      }
      if (closing || selfClosed) test = null
      inside = false
    } else if (test && closing) inside = false
    else if (test && tag.startsWith('flaky')) test.flaky = true
    else if (test) {
      const bad = tag !== 'skipped'
      if (bad) {
        test.state = 'failed'
        test.message ||= attributes(inner).message ?? ''
      } else if (test.state !== 'failed') test.state = 'skipped'
      inside = bad && !selfClosed
    }
  }
  return tests
}

/**
 * The repository file a test lives in, or null. Runners say it in different places: a `file` attribute, the suite's or
 * class's name as a path, a dotted Python name, or only the stack trace.
 */
export function fileOf(test, { paths, cwd, isTest = () => true }) {
  const inTree = (name) => {
    const plain = slashes(name)
    const direct = posix.normalize(posix.join(cwd, plain))
    if (paths.has(direct)) return direct
    const ending = [...paths].filter((p) => isTest(p) && (plain.endsWith(`/${p}`) || p.endsWith(`/${plain}`)))
    return ending.length === 1 ? ending[0] : null
  }
  for (const name of [test.file, test.classname, test.suite]) {
    const found = /[./\\]/.test(name) ? inTree(name) : null
    if (found) return found
  }
  const words = test.classname.split('.')
  for (let n = words.length; n > 0; n--) {
    const found = inTree(`${words.slice(0, n).join('/')}.py`)
    if (found) return found
  }
  const said = slashes(test.text)
  return [...paths].filter(isTest).find((p) => said.includes(`/${p}:`)) ?? null
}

/** `node --test` reports a file in which it found no test as one test that passed, named like the file. */
const isFileItself = (test, { paths, cwd }) => {
  if (test.state !== 'passed' || !/\.\w+$/.test(test.name)) return false
  const name = slashes(test.name)
  return paths.has(posix.normalize(posix.join(cwd, name))) || [...paths].some((p) => name.endsWith(`/${p}`))
}

/**
 * A report in short: `{ ran, skipped, files, idle, unplaced, failed: [{ file, title, host, message }] }`. `files` are the test
 * files of which a test ran, `idle` those of which all were skipped; `unplaced` counts the tests that ran and that the
 * report puts in no file.
 */
export function summarise(tests, where) {
  const real = tests.filter((t) => !isFileItself(t, where))
  const ran = real.filter((t) => t.state !== 'skipped')
  const places = new Map() // one look for each class and file, not for each of a thousand tests
  const placeOf = (t) => {
    const key = `${t.file}|${t.classname}|${t.suite}`
    if (!places.has(key)) places.set(key, fileOf(t, where))
    return places.get(key)
  }
  const files = ran.map(placeOf)
  return {
    ran: ran.length,
    skipped: real.length - ran.length,
    files: [...new Set(files.filter(Boolean))],
    idle: [...new Set(real.filter((t) => t.state === 'skipped').map(placeOf))].filter((f) => f && !files.includes(f)),
    unplaced: files.filter((f) => !f).length,
    failed: real
      .filter((t) => t.state === 'failed')
      .map((t) => ({
        file: fileOf(t, where),
        title: t.name,
        ...(t.host ? { host: t.host } : {}),
        message: (t.message || t.text).trim().split('\n')[0].slice(0, 200),
      })),
  }
}
