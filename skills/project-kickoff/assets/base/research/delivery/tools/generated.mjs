#!/usr/bin/env node
// Whether a committed file that a program writes is still what that program would write: an API client, types from a
// schema, a list. CI asks with "git diff" after the generator; a slice cannot, because its own work is not committed
// yet, and a check that changes files would stop the whole run. So this one puts everything back as it was.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import { onSignal, runAsProgram, short } from './lib/cli.mjs'
import { matcher } from './lib/globs.mjs'
import { ROOT, UsageError, mapChanges, slashes, treeMap, trueCase } from './lib/repo.mjs'
import { endTree, start } from './lib/spawn.mjs'

export const HELP = `usage: node research/delivery/tools/generated.mjs --writes <pattern> [--keep <folder>] -- <generator…>

Runs the generator in the current folder, compares what it wrote with what was there, and puts the old files back.

  --writes <pattern>  the files it writes, from the repository's root; repeatable. "!pattern" leaves some out
  --keep <folder>     where the new text of a stale file is left, to be looked at

Line endings do not count. A generator that changes a file no --writes names is an error, because nobody would check that
one. For a generator that can compare by itself (a --check of its own) use that instead.
Exit: 0 all as generated, 1 a file is stale or the generator failed, 2 wrong use, or no file matches.`

export function parseArgs(argv) {
  const args = { writes: [] }
  const end = argv.indexOf('--')
  const words = end < 0 ? argv : argv.slice(0, end)
  for (let i = 0; i < words.length; i += 2) {
    if (!['--writes', '--keep'].includes(words[i]) || words[i + 1] === undefined) throw new UsageError(`unknown or empty argument ${words[i]}; --help lists them`)
    if (words[i] === '--keep') args.keep = words[i + 1]
    else args.writes.push(words[i + 1])
  }
  args.command = end < 0 ? [] : argv.slice(end + 1)
  if (!args.writes.length || !args.command.length) throw new UsageError('--writes <pattern> and, after --, the generator are needed')
  return args
}

const at = (path) => join(ROOT, ...path.split('/'))
const bytesOf = (path) => (existsSync(at(path)) ? readFileSync(at(path)) : null)
const sameText = (a, b) => a !== null && b !== null && (a.equals(b) || a.toString('latin1').replaceAll('\r\n', '\n') === b.toString('latin1').replaceAll('\r\n', '\n'))
const put = (file, bytes) => {
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, bytes)
}

export async function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(HELP)
    return 0
  }
  const { writes, keep, command } = parseArgs(argv)
  const isWritten = matcher(writes)
  const before = treeMap()
  const old = new Map(Object.keys(before).filter(isWritten).map((path) => [path, bytesOf(path)]))
  /** Every named file that is not as it was: `[{ path, was, now }]`; and the old bytes back in their place. */
  const putBack = (after) => {
    const paths = new Set([...old.keys(), ...Object.keys(after).filter(isWritten)])
    return [...paths].map((path) => ({ path, was: old.get(path) ?? null, now: bytesOf(path) })).filter(({ path, was, now }) => {
      if (was && now?.equals(was)) return false
      if (was) put(at(path), was)
      else rmSync(at(path), { force: true })
      return Boolean(was || now)
    })
  }

  const cwd = trueCase(process.cwd())
  const child = start(command, { cwd })
  onSignal(() => {
    endTree(child.pid)
    putBack(treeMap())
    process.exit(4)
  })
  const code = await new Promise((done) => {
    child.on('error', (e) => done(e.code === 'ENOENT' ? 'there is no such program' : e.message))
    child.on('close', (c) => done(c ?? 1))
  })
  const after = treeMap()
  const changed = putBack(after)
  if (code !== 0) {
    console.log(`error: the generator failed (${code}): ${command.join(' ')}`)
    return 1
  }
  const others = mapChanges(before, after).map((c) => c.path).filter((path) => !isWritten(path))
  if (!old.size && !changed.length)
    throw new UsageError(`no file matches ${writes.join(' ')}, and the generator wrote none: look at the pattern. What git ignores is made anew each time and needs no check`)
  const stale = changed.filter(({ was, now }) => !sameText(was, now))
  for (const { path, was, now } of stale) {
    console.log(`error: ${path} ${!was ? 'is missing' : !now ? 'is no longer generated: delete it' : 'is stale'}`)
    if (keep && now) put(join(resolve(keep), ...path.split('/')), now)
  }
  if (stale.length) console.log(`error: run ${command.join(' ')} in ${slashes(cwd) === slashes(ROOT) ? 'the root' : slashes(cwd).slice(slashes(ROOT).length + 1)} and read the difference${keep ? `; the new text is in ${slashes(keep)}` : ''}`)
  for (const path of short(others)) console.log(`error: it also changed ${path}, which no --writes names: name it, and put it back from git`)
  if (!stale.length && !others.length) console.log(`generated: ${old.size} file(s) are what the generator writes`)
  return stale.length || others.length ? 1 : 0
}

runAsProgram(import.meta.url, 'generated', main)
