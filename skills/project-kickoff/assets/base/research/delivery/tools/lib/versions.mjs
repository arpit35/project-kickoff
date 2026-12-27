// The versions that the project pins, and the ones this machine would use. A run on another Node or package manager
// fails in nearly every step, or passes what CI refuses, and it has waited for the machine before anybody sees that.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

import { escapeRegExp } from './globs.mjs'
import { ROOT, UsageError } from './repo.mjs'
import { findProgram, startPlan } from './spawn.mjs'

/** What a file says about a version, as text: a field of JSON or TOML, the word after a name, or the first line. */
export function pinOf(text, { pinnedIn, field }) {
  if (/\.json$/.test(pinnedIn)) {
    const value = (field ?? '').split('.').reduce((at, key) => at?.[key], JSON.parse(text))
    return typeof value === 'string' ? value : null
  }
  const lines = text.split(/\r?\n/).map((line) => line.replace(/(^|\s)#.*$/, '').trim()).filter(Boolean)
  if (!field) return lines[0] ?? null
  const [key, ...tables] = field.split('.').reverse()
  const from = tables.length ? lines.indexOf(`[${tables.reverse().join('.')}]`) + 1 : 0
  if (tables.length && !from) return null
  const own = lines.slice(from)
  const end = tables.length ? own.findIndex((line) => line.startsWith('[')) : -1
  const named = new RegExp(`^"?${escapeRegExp(key)}"?\\s*[=:\\s]\\s*(?:"([^"]*)"|'([^']*)'|(.+))`)
  const [, ...said] = own.slice(0, end < 0 ? undefined : end).map((l) => named.exec(l)).find(Boolean) ?? []
  return said.find((value) => value !== undefined) ?? null
}

const numbers = (text) => text.split('.').map(Number)
const compare = (a, b) => [0, 1, 2].map((i) => Math.sign((a[i] ?? 0) - (b[i] ?? 0))).find((sign) => sign !== 0) ?? 0
const startsLike = (found, wanted) => wanted.every((n, i) => found[i] === n)

/** One condition such as `>=0.13.1`. A bare version counts as far as it goes: 26 takes every 26. */
function holds(found, condition) {
  const [, sign, version] = /^(\^|~=|~>?|[<>=]=?=?|v)?v?(\d+(?:\.\d+){0,2})/.exec(condition) ?? []
  if (!version) return null
  const wanted = numbers(version)
  const order = compare(found, wanted)
  if (sign === '>=') return order >= 0
  if (sign === '>') return order > 0
  if (sign === '<=') return order <= 0
  if (sign === '<') return order < 0
  if (sign === '^') return order >= 0 && startsLike(found, wanted.slice(0, wanted.findIndex((n) => n > 0) + 1 || 1))
  if (sign === '~=') return order >= 0 && startsLike(found, wanted.slice(0, -1))
  if (sign?.startsWith('~')) return order >= 0 && startsLike(found, wanted.slice(0, 2))
  return startsLike(found, wanted)
}

/** Whether a version fits what is pinned: `26`, `^26.1`, `>=0.13,<0.14`, `22 || 26`; null when the pin names no number. */
export function fits(found, pin) {
  const choices = pin.replace(/^[a-z]+@/i, '').replace(/([<>=^~])\s+(?=v?\d)/g, '$1').split('||')
  const results = choices.map((choice) => choice.split(/[\s,]+/).filter(Boolean).map((one) => holds(numbers(found), one)))
  if (results.some((all) => !all.length || all.includes(null))) return null
  return results.some((all) => all.every(Boolean))
}

/** The version a program names when it is asked, or null. Each asks as the steps would start it: from the PATH. */
function versionOf({ program, args = ['--version'] }, cwd) {
  const { file, args: words, options } = startPlan([program === 'node' ? findProgram('node') ?? 'node' : program, ...args], { cwd })
  const said = spawnSync(file, words, { cwd, encoding: 'utf8', windowsHide: true, timeout: 120_000, ...options })
  return /\d+(?:\.\d+){1,2}/.exec(`${said.stdout ?? ''}\n${said.stderr ?? ''}`)?.[0] ?? null
}

/**
 * What is wrong with the versions, one line each. Only those count whose part has a step in this run. A pin whose file is
 * not there is not set up yet; a program that is not here is another tool's word (programs.mjs). A program that the
 * project installs itself is a path from the folder of its pin, such as `node_modules/.bin/tsc`.
 */
export function wrongVersions({ versions, steps }, { root = ROOT, ask = versionOf, isHere = (name, cwd) => findProgram(name, { cwd }) !== null } = {}) {
  const parts = new Set(steps.map((s) => s.file))
  return versions.flatMap((entry) => {
    const { program, pinnedIn, field, file } = entry
    const path = join(root, pinnedIn)
    if (!parts.has(file) || !existsSync(path) || !isHere(program, dirname(path))) return []
    const place = `${pinnedIn}${field ? ` (${field})` : ''}`
    const pin = pinOf(readFileSync(path, 'utf8'), entry)
    if (!pin || fits('0.0.0', pin) === null)
      return `${place} pins no version of ${program}${pin ? `, it says "${pin}"` : ''}: write it there, or take the entry out of "versions" in ${file}`
    const found = ask(entry, dirname(path))
    return found && fits(found, pin) ? [] : `${program} is ${found ?? 'here and names no version'}, and ${place} wants ${pin}`
  })
}

/** Refuses a run on the wrong versions, in one line that says what to do. */
export function checkVersions(run) {
  const wrong = wrongVersions(run)
  if (wrong.length)
    throw new UsageError(`nothing was started: ${wrong.join('; ')}. Install again, or put the right version first on the PATH, and start again ("Prerequisites" in README.md)`)
}
