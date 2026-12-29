#!/usr/bin/env node
// How much a visitor downloads before the page can start: the scripts and styles that the built index.html names, and
// those of the page itself when pages are loaded lazily, packed as a server sends them. A first load grows by a little in
// every slice, and nobody notices until it is slow.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { gzipSync } from 'node:zlib'

import { runAsProgram } from './lib/cli.mjs'
import { modulesIn, whyItGrew } from './lib/first-load.mjs'
import { ROOT, UsageError, slashes } from './lib/repo.mjs'

export const HELP = `usage: node research/delivery/tools/bundle-size.mjs --html <built index.html> [--max-js <kB>] [--max-css <kB>]
         [--manifest <dist/.vite/manifest.json> --pages <src/pages/>] [--modules <file> --record <file> [--keep]]

Adds up the scripts, the modulepreload links and the style sheets of a built page, packed with gzip, and fails over a
limit. Without a limit it only tells the size: what is right for a page of text is wrong for a map or an editor, so set
them after the first real build. Paths are from the repository's root.

--manifest is for an app that loads its pages lazily: index.html does not name them, so without it the first page can
grow unseen. Vite writes the file with "build.manifest": true. Then each page under --pages (as the manifest names it)
counts with everything it imports at once, each file once, and the largest one is held to the limits.

--modules is what the build wrote about its modules (the web module's plugin does it), --record a
committed file with those of the first load. Over the limit it then says which import made it grow. --keep writes the
record: with a new limit, and at a milestone. Exit: 0 within, 1 over, 2 wrong use or nothing built.`

/** The local files a page loads at once: `{ js: [paths], css: [paths] }`. */
export function firstLoad(html) {
  const js = new Set()
  const css = new Set()
  for (const [tag] of html.matchAll(/<(?:script|link)\b[^>]*>/gi)) {
    const value = (name) => new RegExp(`\\b${name}\\s*=\\s*["']?([^"'\\s>]+)`, 'i').exec(tag)?.[1]
    const isScript = /^<script/i.test(tag)
    const target = (isScript ? value('src') : value('href'))?.replace(/[?#].*$/, '')
    if (!target || /^(?:[a-z]+:)?\/\//i.test(target)) continue
    if (isScript || value('rel') === 'modulepreload') js.add(target)
    else if (value('rel') === 'stylesheet') css.add(target)
  }
  return { js: [...js], css: [...css] }
}

/** The chunks that a chunk of Vite's manifest needs before it can run, itself included. */
function neededBy(manifest, key, found = new Set()) {
  if (found.has(key) || !manifest[key]) return found
  found.add(key)
  for (const next of manifest[key].imports ?? []) neededBy(manifest, next, found)
  return found
}

/** What each page loads at once besides the entry: `[{ page, js, css }]`, from the keys of Vite's manifest. */
export function pageLoads(manifest, pages) {
  const entries = Object.keys(manifest).filter((key) => manifest[key].isEntry)
  return Object.keys(manifest).filter((key) => key.startsWith(pages) && !manifest[key].isEntry && /\.[cm]?js$/.test(manifest[key].file)).map((page) => {
    const chunks = [...new Set([...entries, page].flatMap((key) => [...neededBy(manifest, key)]))].map((key) => manifest[key])
    return { page, js: chunks.map((c) => c.file).filter((name) => /\.[cm]?js$/.test(name)), css: chunks.flatMap((c) => c.css ?? []) }
  })
}

const FLAGS = { '--html': 'html', '--max-js': 'js', '--max-css': 'css', '--manifest': 'manifest', '--pages': 'pages', '--modules': 'modules', '--record': 'record' }
/** How many reasons are shown. */
const REASONS = 5
export function parseArgs(given) {
  const argv = given.filter((word) => word !== '--keep')
  const args = argv.length < given.length ? { keep: true } : {}
  for (let i = 0; i < argv.length; i += 2) {
    const name = FLAGS[argv[i]]
    if (!name || argv[i + 1] === undefined) throw new UsageError(`unknown or empty argument ${argv[i]}`)
    args[name] = ['js', 'css'].includes(name) ? Number(argv[i + 1]) : argv[i + 1]
  }
  if (!args.html) throw new UsageError('--html <built index.html> is needed')
  if (!args.manifest !== !args.pages) throw new UsageError('--manifest and --pages go together')
  if (!args.modules !== !args.record) throw new UsageError('--modules and --record go together')
  if (args.keep && !args.modules) throw new UsageError('--keep needs --modules and --record')
  for (const kind of ['js', 'css'])
    if (args[kind] !== undefined && !(args[kind] > 0)) throw new UsageError(`--max-${kind} takes a number over 0`)
  return args
}

/** The pages of the manifest, each with what index.html names, which is loaded in any case. */
function pagesOf({ html, manifest, pages }, first) {
  if (!manifest) return []
  const file = join(ROOT, manifest)
  if (!existsSync(file)) throw new UsageError(`${manifest} is not there: set "build.manifest": true in Vite's settings, and build ${html} again`)
  return pageLoads(JSON.parse(readFileSync(file, 'utf8')), pages).map((load) => ({ page: load.page, js: [...first.js, ...load.js], css: [...first.css, ...load.css] }))
}

/** With the record: why the scripts are over their limit, or the record written anew. */
function besideRecord({ modules, record, keep }, files, { isOver }) {
  if (!isOver && !keep) return []
  if (!existsSync(join(ROOT, modules))) {
    const missing = `${modules} is not there, so nothing says why: the build has to write it (the web module's plugin builtModules() in vite.config.ts does)`
    if (isOver) return [`error:   ${missing}`]
    throw new UsageError(missing)
  }
  const built = JSON.parse(readFileSync(join(ROOT, modules), 'utf8'))
  const now = modulesIn(built, files)
  const file = join(ROOT, record)
  if (!isOver) {
    writeFileSync(file, `${JSON.stringify({ modules: now }, null, 2)}\n`)
    return [`${record} is written: ${Object.keys(now).length} module(s)`]
  }
  if (!existsSync(file)) return [`error:   there is no record yet of what the first load holds: --keep writes ${record}, once it is within its limit`]
  const why = whyItGrew(built, now, JSON.parse(readFileSync(file, 'utf8')).modules)
  if (!why.length) return [`error:   no module is new or larger since ${record}: the build divides its files in another way`]
  return [`error:   before packing, since ${record}:`, ...why.slice(0, REASONS).map((line) => `error:     ${line}`), ...(why.length > REASONS ? [`error:     and ${why.length - REASONS} more`] : [])]
}

export function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(HELP)
    return 0
  }
  const args = parseArgs(argv)
  const page = join(ROOT, args.html)
  if (!existsSync(page)) throw new UsageError(`${args.html} is not there: build first`)
  const found = firstLoad(readFileSync(page, 'utf8'))
  if (!found.js.length) throw new UsageError(`${args.html} loads no script: is it the built page?`)
  const loads = [{ page: null, ...found }, ...pagesOf(args, found)]
  if (args.pages && loads.length === 1) console.log(`no page of ${args.pages} is loaded lazily, so all of them are in what index.html names`)
  const sizes = new Map()
  const sized = (name) => {
    const file = join(dirname(page), name)
    if (!sizes.has(file)) {
      if (!existsSync(file)) throw new UsageError(`${args.html} loads ${name}, which is not in its folder`)
      sizes.set(file, { name, at: slashes(relative(dirname(page), file)), kB: gzipSync(readFileSync(file)).length / 1000 })
    }
    return sizes.get(file)
  }
  let over = false
  const proposal = []
  for (const kind of ['js', 'css']) {
    const each = loads.map((load) => ({ page: load.page, files: [...new Set(load[kind].map(sized))] }))
      .map((load) => ({ ...load, total: load.files.reduce((sum, f) => sum + f.kB, 0) }))
    const { page: largest, files, total } = each.reduce((most, load) => (load.total > most.total ? load : most))
    const isOver = total > (args[kind] ?? Infinity)
    over ||= isOver
    if (!args[kind] && files.length) proposal.push(`--max-${kind} ${Math.ceil(total * 1.1)}`)
    console.log(`${isOver ? 'error: ' : ''}first load, ${kind}: ${total.toFixed(1)} kB in ${files.length} file(s)${largest ? `, the largest of ${loads.length - 1} page(s) is ${largest}` : ''}${args[kind] ? `, limit ${args[kind]} kB` : ''}`)
    if (isOver) for (const f of files.sort((a, b) => b.kB - a.kB).slice(0, 5)) console.log(`error:   ${f.kB.toFixed(1)} kB ${f.name}`)
    if (args.modules && kind === 'js') for (const line of besideRecord(args, files.map((f) => f.at), { isOver })) console.log(line)
  }
  if (proposal.length) console.log(`no limit is set yet: a little above these sizes, ${proposal.join(' ')}`)
  if (over) console.log('error: load what the first screen does not need later; raise the limit only with the reason in the report')
  return over ? 1 : 0
}

runAsProgram(import.meta.url, 'bundle-size', main)
