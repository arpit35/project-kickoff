// From a step's command in the configuration to the exact words a program gets. An argument that contains {file},
// {source}, {browser}, {rule} or one of the forms of a test file is repeated once for each value; {base}, {logs} and the
// like stand for one.
import { posix } from 'node:path'

import { EACH, ONE, TEST_WORDS } from './config.mjs'
import { escapeRegExp } from './globs.mjs'

/** A repository path as seen from a step's folder, never read as an option. */
export function fromFolder(path, cwd) {
  const rel = posix.relative(posix.normalize(cwd), path) || '.'
  return rel.startsWith('-') ? `./${rel}` : rel
}

export const usesPlaceholder = (argv, name) => Boolean(argv?.some((a) => a.includes(`{${name}}`)))
/** Whether a command takes the test files we choose. */
export const takesTests = (argv) => TEST_WORDS.some((name) => usesPlaceholder(argv, name))

const each = (name, values, cwd) => {
  if (name === 'browser' || name === 'rule') return values
  const paths = values.map((p) => fromFolder(p, cwd))
  if (name === 'testPattern') return paths.map(escapeRegExp)
  if (name === 'testDir') return [...new Set(paths.map((p) => `./${posix.dirname(p)}`.replace(/^\.\/\.(?=\/|$)/, '.')))]
  if (name === 'testName') return paths.map((p) => posix.basename(p).replace(/\..*$/, ''))
  return paths
}

/** A command with every placeholder filled in. `lists` holds files, sources, tests, browsers, rules; `values` the rest. */
export function expand(argv, { cwd = '.', lists = {}, values = {} }) {
  const of = { file: lists.files, source: lists.sources, browser: lists.browsers, rule: lists.rules, ...Object.fromEntries(TEST_WORDS.map((w) => [w, lists.tests])) }
  const fill = (text) =>
    ONE.reduce((t, name) => (name in values ? t.replaceAll(`{${name}}`, () => String(values[name])) : t), text)
  return argv.flatMap((argument) => {
    const name = EACH.find((n) => argument.includes(`{${n}}`))
    if (!name) return [fill(argument)]
    return each(name, of[name] ?? [], cwd).map((v) => fill(argument).replaceAll(`{${name}}`, () => v))
  })
}

/**
 * What the nth command of a step (from 0) is called in its report and its output folder, `{report}` and `{step}`. Each has
 * its own: a browser runner empties its folder when it starts, and with it the traces of the command before.
 */
export const partName = (id, nth) => (nth ? `${id}-part-${nth + 1}` : id)

/** The longest command line that is safe: a .cmd shim on Windows takes about 8,000 characters. */
export const lineLimit = (platform = process.platform) => (platform === 'win32' ? 7_000 : 100_000)
export const lineLength = (argv) => argv.reduce((sum, a) => sum + a.length + 3, 0)

/** The same command for parts of a long list, each short enough. `name` is the list that is cut, `later` the form of every part but the first. */
export function inBatches(argv, context, name, { limit = lineLimit(), later = argv } = {}) {
  const whole = expand(argv, context)
  const values = context.lists[name] ?? []
  if (lineLength(whole) <= limit || values.length < 2) return [whole]
  const half = Math.ceil(values.length / 2)
  const part = (list) => ({ ...context, lists: { ...context.lists, [name]: list } })
  return [
    ...inBatches(argv, part(values.slice(0, half)), name, { limit, later }),
    ...inBatches(later, part(values.slice(half)), name, { limit, later }),
  ]
}
