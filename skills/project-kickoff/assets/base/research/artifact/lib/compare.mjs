// Holds the page that lies in dist/ against the one a build would write now, for `build-data.mjs --check`.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { readText } from '../../plan/lib/cli.mjs'

/** The names in dist/screens/ that an earlier build wrote and this one does not. */
export function leftOver(out, files) {
  const folder = join(out, 'screens')
  const names = existsSync(folder) ? readdirSync(folder) : []
  return names.filter((name) => /^[a-z0-9-]+-\d+\.(webp|png|jpe?g)$/.test(name) && !files[`screens/${name}`]).map((name) => `screens/${name}`)
}

/** What a script of dist/ holds, without the time it was made at; null when it is not there or not one of ours. */
function valueIn(text, name) {
  try {
    const { generatedAt, ...value } = JSON.parse(new RegExp(`window\\.${name} = (.*);\\n`).exec(text)[1])
    return value
  } catch {
    return null
  }
}

/** What the page that is there shows otherwise than a page built now: a list of sentences, empty when nothing. */
function outOfDate(out, files) {
  const there = (name) => readText(join(out, name))
  if (there('index.html') === null || there('data.js') === null) return ['it is not built yet']
  const found = []
  for (const [name, file, what] of [['ROADMAP', 'data.js', 'the plan'], ['PROGRESS', 'progress.js', 'the progress']]) {
    const [old, now] = [there(file), files[file]].map((text) => valueIn(text ?? '', name) ?? {})
    const keys = [...new Set([...Object.keys(old), ...Object.keys(now)])].filter((key) => JSON.stringify(old[key]) !== JSON.stringify(now[key]))
    if (keys.length) found.push(`${what} says something else now: ${keys.join(', ')}`)
  }
  if (there('index.html') !== files['index.html']) found.push('the page itself changed (index.html, src/)')
  const alone = there('index.standalone.html') ?? ''
  if (JSON.stringify(valueIn(alone, 'PROGRESS')) !== JSON.stringify(valueIn(there('progress.js') ?? '', 'PROGRESS'))) found.push('index.standalone.html holds older progress than progress.js')
  for (const [name, picture] of Object.entries(files))
    if (Buffer.isBuffer(picture) && !(existsSync(join(out, name)) && picture.equals(readFileSync(join(out, name))))) found.push(`${name} is ${existsSync(join(out, name)) ? 'another picture now' : 'new'}`)
  for (const name of leftOver(out, files)) found.push(`${name} belongs to no screen any more`)
  return found
}

/** Says whether the page is up to date, and what is not. Returns the exit code. */
export function compare(out, files) {
  const found = outOfDate(out, files)
  const when = /"generatedAt":"([^"]+)"/.exec(readText(join(out, 'progress.js')) ?? '')?.[1]
  const built = when ? `, built ${when.slice(0, 10)} ${when.slice(11, 16)} UTC,` : ''
  if (!found.length) return console.log(`build-data: the page${built} is up to date`), 0
  console.error(`build-data: the page${built} is out of date:`)
  for (const line of found) console.error(`  ${line}`)
  console.error('build-data: run node research/artifact/build-data.mjs')
  return 1
}
