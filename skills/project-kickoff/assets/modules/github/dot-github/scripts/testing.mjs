// Helpers for the tests in this folder. Fixtures are written to a temporary folder and never committed: a committed
// workflow or Dockerfile with an unpinned image would fail the very check it tests.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after } from 'node:test'
import { pathToFileURL } from 'node:url'

import { joinParts } from './ci-config.mjs'
import { ROOT } from './shared.mjs'

/** A made-up digest and commit SHA, in the right form. */
export const DIGEST = `sha256:${'0123456789abcdef'.repeat(4)}`
export const SHA = '0123456789abcdef0123456789abcdef01234567'

const made = []
after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

/** A temporary folder holding `{ path: text }`; it is removed when the test file ends. */
export function tempRepo(files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ci-scripts-'))
  made.push(root)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

/** The same as a git repository. Nothing is committed: git lists new files too, unless .gitignore leaves them out. */
export function gitRepo(files) {
  const root = tempRepo(files)
  const { status, stderr } = spawnSync('git', ['init', '--quiet', root], { encoding: 'utf8', windowsHide: true })
  if (status !== 0) throw new Error(`git init failed: ${stderr}`)
  return root
}

/** Runs `fn` with the console held back: `{ code, out, err }`. */
export async function capture(fn) {
  const { log, error } = console
  const lines = { out: [], err: [] }
  console.log = (...args) => lines.out.push(args.join(' '))
  console.error = (...args) => lines.err.push(args.join(' '))
  try {
    const code = await fn()
    return { code, out: lines.out.join('\n'), err: lines.err.join('\n') }
  } finally {
    Object.assign(console, { log, error })
  }
}

/**
 * This repository's own `.github` files. In the template they were made from, that folder is `dot-github` and its files
 * end in `.tmpl` and hold placeholders. The same tests run in both places, so a broken template is found at its source.
 */
const FOLDER = join(ROOT, existsSync(join(ROOT, '.github')) ? '.github' : 'dot-github')
/** A template's text with something in its placeholders, and without the marks around what only some projects get. */
const filled = (text, by) =>
  text.replace(/(?<!\$)\{\{[A-Z][A-Z0-9_]*\}\}/g, by).replace(/^\s*<!-- (only: .*|\/only) -->\r?\n/gm, '')
const readOwn = (path) => filled(readFileSync(path, 'utf8'), 'filled-in')

/** The workflows: `{ 'ci.yml': text }`. */
export function ownWorkflows() {
  const dir = join(FOLDER, 'workflows')
  const names = readdirSync(dir).filter((name) => /\.ya?ml(\.tmpl)?$/.test(name))
  return Object.fromEntries(names.map((name) => [name.replace(/\.tmpl$/, ''), readOwn(join(dir, name))]))
}

/** The text of ci.config.json. */
export function ownConfig() {
  const file = join(FOLDER, 'ci.config.json')
  return readOwn(existsSync(file) ? file : `${file}.tmpl`)
}

/** Where delivery.config.json and its tools are. At the templates' source they are in the base, and each module holds its own part. */
const BASE = existsSync(join(ROOT, 'research', 'delivery', 'tools')) ? ROOT : join(ROOT, '..', '..', 'base')
const roots = BASE === ROOT ? [ROOT] : readdirSync(join(ROOT, '..')).map((name) => join(ROOT, '..', name))

/** The files of every `research/delivery/steps/` whose name matches: `{ path: its JSON }`, without `.tmpl`, in name order. */
function stepFiles(isOne) {
  const found = roots.flatMap((root) => {
    const dir = join(root, 'research', 'delivery', 'steps')
    const names = existsSync(dir) ? readdirSync(dir) : []
    return names.map((name) => [name.replace(/\.tmpl$/, ''), join(dir, name)]).filter(([name]) => isOne(name))
  })
  return Object.fromEntries(
    found
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([name, file]) => {
        return [`research/delivery/steps/${name}`, JSON.parse(filled(readFileSync(file, 'utf8'), 'filled-in'))]
      }),
  )
}

/** The settings that CI shares with verify.mjs: `{ delivery, steps }`, steps being `{ file: its JSON }`. */
export function ownDelivery() {
  const file = join(BASE, 'research', 'delivery', 'delivery.config.json')
  const text = readFileSync(existsSync(file) ? file : `${file}.tmpl`, 'utf8')
  return {
    delivery: JSON.parse(filled(text, '1')),
    steps: stepFiles((name) => name.endsWith('.json') && !name.endsWith('.ci.json')),
  }
}

/** A module of the delivery tools, for comparing what CI reads with what they read. */
export const deliveryTool = (name) => import(pathToFileURL(join(BASE, 'research', 'delivery', 'tools', name)).href)

/** All settings of this repository, joined. */
export function ownSettings() {
  const { delivery, steps } = ownDelivery()
  return joinParts(
    JSON.parse(ownConfig()),
    stepFiles((name) => name.endsWith('.ci.json')),
    delivery,
    steps,
  )
}
