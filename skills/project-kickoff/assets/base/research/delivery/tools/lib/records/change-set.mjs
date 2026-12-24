// A set of edits to record files that is shown or written as a whole. Nothing is written until every edit has
// worked, so a command that refuses halfway leaves the records as they were.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { writeWhole } from '../processes.mjs'
import { UsageError } from '../repo.mjs'

const WIDTH = 150
/** The part of a long line around the place where it differs from the other one. */
function around(line, other) {
  const flat = line.replace(/\r$/, '')
  if (flat.length <= WIDTH) return flat
  let at = 0
  while (at < flat.length && flat[at] === other?.[at]) at++
  const from = Math.max(0, Math.min(at - 40, flat.length - WIDTH))
  return `${from ? '…' : ''}${flat.slice(from, from + WIDTH)}${from + WIDTH < flat.length ? '…' : ''}`
}

/** The groups of lines in which two texts differ: `[{ line, old: [], now: [] }]`. */
function hunksOf(before, after) {
  const [a, b] = [before.split('\n'), after.split('\n')]
  let top = 0
  while (top < a.length && top < b.length && a[top] === b[top]) top++
  let end = 0
  while (end < a.length - top && end < b.length - top && a.at(-1 - end) === b.at(-1 - end)) end++
  const [old, now] = [a.slice(top, a.length - end), b.slice(top, b.length - end)]
  if (old.length * now.length > 4_000_000) return [{ line: top + 1, old, now }]
  // The longest common part of what lies between, counted from the end.
  const common = Array.from({ length: old.length + 1 }, () => new Uint32Array(now.length + 1))
  for (let i = old.length - 1; i >= 0; i--)
    for (let j = now.length - 1; j >= 0; j--)
      common[i][j] = old[i] === now[j] ? common[i + 1][j + 1] + 1 : Math.max(common[i + 1][j], common[i][j + 1])
  const hunks = []
  let open = null
  for (let i = 0, j = 0; i < old.length || j < now.length; ) {
    if (i < old.length && j < now.length && old[i] === now[j]) {
      open = null
      i++
      j++
      continue
    }
    if (!open) hunks.push((open = { line: top + j + 1, old: [], now: [] }))
    if (i < old.length && (j >= now.length || common[i + 1][j] >= common[i][j + 1])) open.old.push(old[i++])
    else open.now.push(now[j++])
  }
  return hunks
}

/** The lines that differ, as a small diff. */
export function shortDiff(before, after, limit = 8) {
  const show = (sign, lines, others) => {
    const shown = lines.slice(0, limit).map((l, i) => `${sign} ${around(l, others[i])}`)
    return lines.length > limit ? [...shown, `${sign} … ${lines.length - limit} more lines`] : shown
  }
  return hunksOf(before, after).flatMap(({ line, old, now }) => [`@@ line ${line}`, ...show('-', old, now), ...show('+', now, old)])
}

export class ChangeSet {
  #files = new Map()

  constructor(root) {
    this.root = root
  }

  /** The text of a file, with the edits so far. */
  read(path) {
    if (!this.#files.has(path)) {
      if (!existsSync(join(this.root, path))) throw new UsageError(`${path} is missing`)
      const text = readFileSync(join(this.root, path), 'utf8')
      this.#files.set(path, { before: text, now: text })
    }
    return this.#files.get(path).now
  }

  json(path) {
    const text = this.read(path)
    try {
      return JSON.parse(text)
    } catch (e) {
      throw new UsageError(`${path} is not valid JSON: ${e.message}`)
    }
  }

  /** Replaces a file's text by what `edit` makes of it. */
  edit(path, edit) {
    const before = this.read(path)
    const now = edit(before)
    if (path.endsWith('.json')) JSON.parse(now) // an edit that breaks the file is a defect of this tool
    this.#files.get(path).now = now
  }

  get changed() {
    return [...this.#files].filter(([, f]) => f.now !== f.before).map(([path]) => path)
  }

  diff() {
    return this.changed.flatMap((path) => {
      const { before, now } = this.#files.get(path)
      return [path, ...shortDiff(before, now).map((line) => `  ${line}`)]
    })
  }

  /** Writes what changed, unless someone else wrote one of these files in the meantime. */
  commit() {
    const paths = this.changed
    for (const path of paths)
      if (readFileSync(join(this.root, path), 'utf8') !== this.#files.get(path).before)
        throw new UsageError(`${path} was changed by someone else just now; nothing was written, run the command again`)
    for (const path of paths) writeWhole(join(this.root, path), this.#files.get(path).now)
    return paths
  }
}
