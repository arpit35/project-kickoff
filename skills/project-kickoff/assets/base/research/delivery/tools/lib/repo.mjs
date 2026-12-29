// The repository as git sees it: its root, the folder all its worktrees share, what a slice changed, and a
// fingerprint of the working tree. Everything here only reads.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { matcher } from './globs.mjs'

/** A mistake in how a tool was called or set up: one line, exit code 2. */
export class UsageError extends Error {}

/**
 * A path as the file system spells it. A Windows shell may start in `c:\…` while links resolve to `C:\…`;
 * a bundler that meets both spellings can load one package twice, so every tool uses the real one.
 */
export function trueCase(path) {
  try {
    return realpathSync.native(resolve(path))
  } catch {
    return resolve(path)
  }
}

/** The root of the tree these tools lie in: the main tree, or the worktree an agent works in. */
export const ROOT = trueCase(fileURLToPath(new URL('../../../../', import.meta.url)))
export const TOOLS = 'research/delivery/tools'
/** Worktrees live inside the repository, so nothing that walks the main tree may read them as its files. */
export const WORKTREES = '.claude/worktrees'

export const slashes = (path) => path.replaceAll('\\', '/')

/**
 * Why these tools cannot work here, or null. In a folder of a bigger repository git gives every path from the top of
 * that one: no pattern would match, and a check of nothing would call itself green.
 */
export function insideBigger(root = ROOT) {
  const top = git(['rev-parse', '--show-toplevel'], { cwd: root, ok: true })?.trim()
  if (!top || trueCase(top) === trueCase(root)) return null
  return `this project lies inside a bigger git repository (${slashes(trueCase(top))}), which is not supported: give it a repository of its own`
}

/** Runs git and returns its output. `ok: true` returns null instead of throwing when git refuses. */
export function git(args, { cwd = ROOT, input, ok = false } = {}) {
  try {
    return execFileSync('git', args, {
      cwd,
      input,
      encoding: 'utf8',
      maxBuffer: 256 << 20,
      windowsHide: true,
      stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' }, // reading must never make a commit wait
    })
  } catch (e) {
    if (ok) return null
    const said = String(e.stderr || e.message).trim().split('\n')[0]
    throw new UsageError(`git ${args[0]} failed: ${said}`)
  }
}

const common = new Map()
/** The git folder that the main tree and every worktree of this repository share. It never moves, so git is asked once. */
export function commonDir(cwd = ROOT) {
  if (!common.has(cwd)) common.set(cwd, trueCase(resolve(cwd, git(['rev-parse', '--git-common-dir'], { cwd }).trim())))
  return common.get(cwd)
}

/** Whether a tree is a worktree beside the main one. */
export const isWorktree = (cwd = ROOT) =>
  trueCase(resolve(cwd, git(['rev-parse', '--git-dir'], { cwd }).trim())) !== commonDir(cwd)

/** Every working tree of the repository, the main one first: `[{ path, branch, head }]`. */
export function listTrees(cwd = ROOT) {
  return git(['worktree', 'list', '--porcelain'], { cwd })
    .split(/\r?\n\r?\n/)
    .filter((block) => block.trim())
    .map((block) => {
      const value = (key) => new RegExp(`^${key} (.+)$`, 'm').exec(block)?.[1].trim()
      return {
        path: trueCase(value('worktree')),
        branch: value('branch')?.replace('refs/heads/', '') ?? null,
        head: value('HEAD') ?? null,
      }
    })
}

/** Git's empty tree: against it, everything counts as changed. */
export const emptyTree = (cwd = ROOT) => git(['hash-object', '-t', 'tree', '--stdin'], { cwd, input: '' }).trim()

export const commitOf = (ref, cwd = ROOT) =>
  git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], { cwd, ok: true })?.trim() || null

/**
 * The texts behind git's names, `<commit>:<path>` or the id of a content: `Map(name → text)`, null for what git does not have.
 * One call for all of them: a new process for each file is slow on Windows.
 */
export function textsAt(names, cwd = ROOT) {
  const texts = new Map(names.map((name) => [name, null]))
  const asked = names.filter((name) => !name.includes('\n'))
  if (!asked.length) return texts
  const out = execFileSync('git', ['cat-file', '--batch'], { cwd, input: `${asked.join('\n')}\n`, maxBuffer: 1 << 30, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
  let at = 0
  for (const name of asked) {
    const end = out.indexOf(10, at)
    const size = / blob (\d+)$/.exec(out.toString('utf8', at, end))?.[1]
    const other = size ?? / \w+ (\d+)$/.exec(out.toString('utf8', at, end))?.[1]
    at = end + 1
    if (other === undefined) continue // "missing"
    if (size !== undefined) texts.set(name, out.toString('utf8', at, at + Number(size)))
    at += Number(other) + 1
  }
  return texts
}

const isFile = (path) => existsSync(path) && statSync(path).isFile()
const nulls = (text) => text.split('\0').filter(Boolean)
/** Not a file of another working tree, nor a folder git shows as a repository of its own. */
const ownFile = (path) => !path.startsWith(`${WORKTREES}/`) && !path.endsWith('/')

/** Marks a submodule or a link to a folder with `noFile`: it changed, but no command can read it as a file. */
export const marked = (changes, cwd = ROOT) =>
  changes.map((c) => (c.deleted || isFile(join(cwd, c.path)) ? c : { ...c, noFile: true }))

/** What changed between a commit and the files on disk, new files too: `[{ path, deleted }]`, sorted and marked. */
export function changedSince(base, cwd = ROOT) {
  const parts = nulls(git(['diff', '--name-status', '--no-renames', '-z', base, '--'], { cwd }))
  const found = new Map()
  for (let i = 0; i + 1 < parts.length; i += 2) found.set(parts[i + 1], parts[i] === 'D')
  for (const path of nulls(git(['ls-files', '--others', '--exclude-standard', '-z'], { cwd }))) found.set(path, false)
  const own = [...found].filter(([path]) => ownFile(path)).map(([path, deleted]) => ({ path, deleted }))
  return marked(own.sort((a, b) => (a.path < b.path ? -1 : 1)), cwd)
}

/**
 * The files on disk with the id of their content, `{ path: id }`: every tracked and every new file that is not
 * ignored, without the delivery records, which agents write while a check runs. A submodule has its commit's id.
 */
export function treeMap({ cwd = ROOT, records = [] } = {}) {
  const isRecord = matcher(records)
  const map = {}
  const modules = new Set()
  for (const line of nulls(git(['ls-files', '-s', '-z'], { cwd }))) {
    const [, mode, id, , path] = /^(\d+) (\w+) (\d)\t([\s\S]*)$/.exec(line)
    if (mode === '160000') modules.add(path)
    if (ownFile(path) && !isRecord(path)) map[path] = id
  }
  const touched = nulls(git(['ls-files', '-m', '-o', '--exclude-standard', '-z'], { cwd }))
  const again = [...new Set(touched)].filter((p) => ownFile(p) && !isRecord(p))
  for (const p of again) delete map[p]
  for (const p of again) if (modules.has(p) && existsSync(join(cwd, p, '.git'))) map[p] = commitOf('HEAD', join(cwd, p))
  const onDisk = again.filter((p) => !p.includes('\n') && isFile(join(cwd, p)))
  if (onDisk.length) {
    const ids = git(['hash-object', '--stdin-paths'], { cwd, input: `${onDisk.join('\n')}\n` })
    ids.trim().split(/\r?\n/).forEach((id, i) => (map[onDisk[i]] = id))
  }
  return map
}

/** One short id for a whole map. */
export function fingerprint(map) {
  const hash = createHash('sha256')
  for (const path of Object.keys(map).sort()) hash.update(`${path}\0${map[path]}\n`)
  return hash.digest('hex').slice(0, 16)
}

/** The paths whose content differs between two maps: `[{ path, deleted, id }]`, sorted; `id` is the content before, or null. */
export function mapChanges(before, now) {
  return [...new Set([...Object.keys(before), ...Object.keys(now)])]
    .filter((p) => before[p] !== now[p])
    .sort()
    .map((path) => ({ path, deleted: !(path in now), id: before[path] ?? null }))
}

const BASE_LINE = /\bbase(?: commit)?\b[*_:`\s]+([0-9a-f]{7,40})\b/i

/**
 * The commit a slice began at, and how it was found. In order: `--base`; the line `Base: <commit>` of its
 * validator's or its own brief; in a linked worktree, where its branch left the default branch; HEAD (the work is not
 * committed). In the shared tree a branch of its own holds the slices before this one too, so its fork says nothing.
 * A brief that names a commit git does not have is an error: another base would check another change.
 */
export function findBase({ given, slice, defaultBranch, cwd = ROOT }) {
  if (given) {
    const commit = commitOf(given, cwd)
    if (!commit) throw new UsageError(`--base ${given}: git knows no such commit`)
    return { base: commit, from: '--base' }
  }
  for (const name of [`${slice}-validator.md`, `${slice}.md`]) {
    const file = join(cwd, 'research/delivery/briefs', name)
    const named = existsSync(file) ? BASE_LINE.exec(readFileSync(file, 'utf8'))?.[1] : null
    if (!named) continue
    const commit = commitOf(named, cwd)
    if (!commit)
      throw new UsageError(`briefs/${name} names base ${named}, which this clone does not have: correct it, or fetch it (git fetch --unshallow)`)
    return { base: commit, from: `briefs/${name}` }
  }
  const branch = isWorktree(cwd) && git(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd, ok: true })?.trim()
  if (branch && branch !== defaultBranch && commitOf(defaultBranch, cwd)) {
    const fork = git(['merge-base', 'HEAD', defaultBranch], { cwd, ok: true })?.trim()
    if (fork) return { base: fork, from: `where ${branch} left ${defaultBranch}` }
  }
  const head = commitOf('HEAD', cwd)
  return head
    ? { base: head, from: 'HEAD (the work is not committed yet)' }
    : { base: emptyTree(cwd), from: 'the empty repository' }
}
