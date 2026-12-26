#!/usr/bin/env node
// Holds the committed OpenAPI document to its two promises. It is the one that the app makes, because the clients are
// generated from it and a stale one describes an API that is not there. And it breaks no client that was written against
// the document of an earlier commit: a page that somebody opened before the release still sends the old requests.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, posix } from 'node:path'

import { runAsProgram } from './lib/cli.mjs'
import { breaksBetween } from './lib/openapi-breaks.mjs'
import { ROOT, UsageError, commitOf, emptyTree, git } from './lib/repo.mjs'
import { startPlan } from './lib/spawn.mjs'

export const HELP = `usage: node research/delivery/tools/openapi-check.mjs --document <openapi.json> [--base <commit>] [--write] [-- <command…>]

  --document <path>  the committed document, from the repository's root
  -- <command…>      prints the document that the app makes, as JSON on standard output. The committed one has to say the same
  --write            replaces the document with what the command prints, instead of comparing
  --base <commit>    compares with the document of that commit. "none" when there is no earlier one, which only CI knows on
                     its first push. Git's empty tree, which verify.mjs --full gives, stands for HEAD: each slice was compared
                     when it was built, so only what is not committed yet can still break something

While "info.version" of the earlier document begins with "0." nothing is promised yet: breaking changes are listed and let
through. Set it to 1.0.0 in the slice after which somebody uses the API who does not get a new version together with it, at the
latest for the first release. From then on add beside what is there: a new field, or a new version of the path, and mark
what it replaces as deprecated before it goes.
Exit: 0 in order, 1 stale or breaking, 2 wrong use, no such commit, or the command printed no document.`

export function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    const word = argv[i]
    if (word === '--') {
      args.command = argv.slice(i + 1)
      break
    }
    if (word === '--write') args.write = true
    else if (['--document', '--base'].includes(word) && argv[i + 1]) args[word.slice(2)] = argv[++i]
    else throw new UsageError(`unknown or empty argument ${word}; --help lists them`)
  }
  if (!args.document) throw new UsageError('--document is missing')
  if (args.write && !args.command?.length) throw new UsageError('--write needs the command that prints the document, after --')
  if (!args.base && !args.command?.length) throw new UsageError('nothing to compare with: give --base, or the command that prints the document after --')
  return args
}

function parse(text, whose) {
  let document
  try {
    document = JSON.parse(text.replace(/^\uFEFF/, ''))
  } catch (error) {
    throw new UsageError(`${whose} is not JSON: ${error.message}`)
  }
  if (typeof document?.openapi !== 'string') throw new UsageError(`${whose} is no OpenAPI document: it has no "openapi" at its top`)
  return document
}

/** What the app says its document is. */
function printed(command) {
  const { file, args, options } = startPlan(command, { cwd: ROOT })
  const run = spawnSync(file, args, { cwd: ROOT, encoding: 'utf8', windowsHide: true, maxBuffer: 256 << 20, ...options })
  if (run.error || run.status !== 0 || !run.stdout.trim()) {
    // The last line of a Python traceback is the one that names the fault.
    const said = String(run.error?.message ?? run.stderr).trim().split('\n').at(-1)
    throw new UsageError(`${command.join(' ')} printed no document: ${said || `it ended with ${run.status}`}`)
  }
  return run.stdout
}

const isMap = (x) => typeof x === 'object' && x !== null
/** Where two JSON values differ, as paths. The order of the keys says nothing. */
export function differences(a, b, at = '') {
  if (!isMap(a) || !isMap(b) || Array.isArray(a) !== Array.isArray(b)) return Object.is(a, b) ? [] : [at || 'the whole document']
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].flatMap((key) => {
    const here = at ? `${at} › ${key}` : key
    return key in a && key in b ? differences(a[key], b[key], here) : [here]
  })
}

/** The document of an earlier commit: `{ text, from }`, or null when there was none. A document that moved is found by its name. */
function documentAt(commit, path) {
  const all = git(['ls-tree', '-r', '--name-only', '-z', commit]).split('\0')
  const isIt = (file) => posix.basename(file) === posix.basename(path) && !existsSync(join(ROOT, file))
  const from = all.includes(path) ? path : all.find(isIt)
  return from ? { text: git(['show', `${commit}:${from}`]), from } : null
}

/** The commit to compare with, or null when there is none and that is in order. */
function earlier(base) {
  if (base === 'none') return null
  if (base === emptyTree()) return commitOf('HEAD')
  const commit = commitOf(base)
  // A comparison with nothing finds nothing, and would be green for ever.
  if (!commit) throw new UsageError(`--base ${base}: this clone does not have that commit, so nothing was compared. A shallow clone has to fetch it first`)
  return commit
}

/** Whether a document promises to stay as it is. Below 1.0.0 everything may change: that is what the number says. */
const isPromised = (document) => !/^v?0\./.test(String(document.info?.version ?? ''))

const short = (list, most = 20) => (list.length > most ? [...list.slice(0, most), `… and ${list.length - most} more`] : list)

export function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(HELP)
    return 0
  }
  const { document: path, base, write, command } = parseArgs(argv)
  const file = join(ROOT, path)
  const made = command?.length ? printed(command) : null
  const theirs = made && parse(made, 'what the command printed')
  const again = command?.length ? `node research/delivery/tools/openapi-check.mjs --document ${path} --write -- ${command.join(' ')}` : ''
  if (write) {
    // Windows ends the lines of a printed text in its own way, and git keeps what is written here.
    writeFileSync(file, `${made.trim().replaceAll('\r\n', '\n')}\n`)
    console.log(`${path} is written: generate the clients from it, and commit both`)
    return 0
  }
  if (!existsSync(file)) {
    console.log(`error: ${path} is not there. Write and commit it${again ? `: ${again}` : ''}`)
    return 1
  }
  const now = parse(readFileSync(file, 'utf8'), path)
  let isGood = true
  if (theirs) {
    const stale = differences(now, theirs)
    for (const at of short(stale, 5)) console.log(`error: the app says something else than ${path} at ${at}`)
    console.log(stale.length ? `error: it is stale. Write it again, then the clients: ${again}` : `${path} is what the app makes`)
    isGood = !stale.length
  }
  if (!base) return isGood ? 0 : 1

  const commit = earlier(base)
  const before = commit && documentAt(commit, path)
  if (!before) {
    console.log(commit ? `the first document: ${commit.slice(0, 12)} has none, so it can break nobody` : 'there is no earlier commit, so nothing was compared with one')
    return isGood ? 0 : 1
  }
  const old = parse(before.text, `${before.from} at ${commit.slice(0, 12)}`)
  const breaks = breaksBetween(old, now)
  const counts = isPromised(old)
  if (counts && !isPromised(now)) breaks.push(`the version went back from ${old.info?.version} to ${now.info.version}: a promise is not taken back`)
  for (const line of short(breaks)) console.log(`${counts ? 'error: ' : 'not refused yet: '}${line}`)
  if (!breaks.length) console.log(`it breaks no client of ${commit.slice(0, 12)}`)
  else if (counts) console.log(`error: ${breaks.length} change(s) break a client of ${commit.slice(0, 12)}. Keep what is there and add beside it; --help says how`)
  else console.log(`${breaks.length} breaking change(s), let through because version ${old.info.version} promises nothing. The first release sets 1.0.0`)
  return isGood && !(counts && breaks.length) ? 0 : 1
}

runAsProgram(import.meta.url, 'openapi-check', main)
