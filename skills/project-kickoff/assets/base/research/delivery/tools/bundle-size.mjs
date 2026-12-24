#!/usr/bin/env node
// How much a visitor downloads before the page can start: the scripts and styles that the built index.html names, packed
// as a server sends them. A first load grows by a little in every slice, and nobody notices until it is slow.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'

import { runAsProgram } from './lib/cli.mjs'
import { ROOT, UsageError } from './lib/repo.mjs'

export const HELP = `usage: node research/delivery/tools/bundle-size.mjs --html <built index.html> [--max-js <kB>] [--max-css <kB>]

Adds up the scripts, the modulepreload links and the style sheets of a built page, packed with gzip, and fails over a
limit. Without a limit it only tells the size: what is right for a page of text is wrong for a map or an editor, so set
them after the first real build. The path is from the repository's root. Exit: 0 within, 1 over, 2 wrong use or nothing built.`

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

const FLAGS = { '--html': 'html', '--max-js': 'js', '--max-css': 'css' }
export function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i += 2) {
    const name = FLAGS[argv[i]]
    if (!name || argv[i + 1] === undefined) throw new UsageError(`unknown or empty argument ${argv[i]}`)
    args[name] = name === 'html' ? argv[i + 1] : Number(argv[i + 1])
  }
  if (!args.html) throw new UsageError('--html <built index.html> is needed')
  for (const kind of ['js', 'css'])
    if (args[kind] !== undefined && !(args[kind] > 0)) throw new UsageError(`--max-${kind} takes a number over 0`)
  return args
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
  let over = false
  const proposal = []
  for (const kind of ['js', 'css']) {
    const files = found[kind].map((name) => {
      const file = join(dirname(page), name)
      if (!existsSync(file)) throw new UsageError(`${args.html} loads ${name}, which is not in its folder`)
      return { name, kB: gzipSync(readFileSync(file)).length / 1000 }
    })
    const total = files.reduce((sum, f) => sum + f.kB, 0)
    const isOver = total > (args[kind] ?? Infinity)
    over ||= isOver
    if (!args[kind] && files.length) proposal.push(`--max-${kind} ${Math.ceil(total * 1.1)}`)
    console.log(`${isOver ? 'error: ' : ''}first load, ${kind}: ${total.toFixed(1)} kB in ${files.length} file(s)${args[kind] ? `, limit ${args[kind]} kB` : ''}`)
    if (isOver) for (const f of files.sort((a, b) => b.kB - a.kB).slice(0, 5)) console.log(`error:   ${f.kB.toFixed(1)} kB ${f.name}`)
  }
  if (proposal.length) console.log(`no limit is set yet: a little above these sizes, ${proposal.join(' ')}`)
  if (over) console.log('error: load what the first screen does not need later; raise the limit only with the reason in the report')
  return over ? 1 : 0
}

runAsProgram(import.meta.url, 'bundle-size', main)
