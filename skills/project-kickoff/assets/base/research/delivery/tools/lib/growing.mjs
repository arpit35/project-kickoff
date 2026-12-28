// The records that every slice may add a line to, and the folder of the design of record, because its list of screens is
// one of them. The plan's scripts and the lanes both ask here, so that they say the same.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const DESIGN = 'docs/design'
/** A project may do without one of them, and a brief that names it would send its agent to write it. */
const USUAL = ['CHANGELOG.md', 'docs/whats-new.md', 'docs/data-map.md']

const isFilled = (value) => typeof value === 'string' && value.trim() !== '' && !value.includes('[[FILL:')

/**
 * The folder of the design of record, such as docs/design/harbour, or null while there is none: from
 * `design.record` in delivery.config.json, else from the line "Design of record" on the index page of docs/design/,
 * else the only folder there that holds a screens.json.
 */
export function designRecord(root, config = {}) {
  const given = config.design?.record
  if (isFilled(given)) return given.replace(/^\.\//, '').replace(/\/+$/, '')
  const folder = join(root, DESIGN)
  if (!existsSync(folder)) return null
  const page = existsSync(join(folder, 'README.md')) ? readFileSync(join(folder, 'README.md'), 'utf8') : ''
  const line = /^\*{0,2}Design of record:?\*{0,2}:?(.*)$/im.exec(page)?.[1] ?? ''
  const named = /(?:docs\/design\/|\.\/)?([\w.-]+)\/(?:README\.md)?/.exec(line)?.[1]
  if (named) return `${DESIGN}/${named}`
  const folders = readdirSync(folder).filter((name) => existsSync(join(folder, name, 'screens.json')))
  return folders.length === 1 ? `${DESIGN}/${folders[0]}` : null
}

/**
 * `plan.appendOnly` of the settings, or the usual records that are there; and always the list of the drawn screens,
 * where each slice that draws changes the entries of its own screens.
 */
export function appendOnlyOf(root, config = {}) {
  const record = designRecord(root, config)
  const screens = record && existsSync(join(root, record, 'screens.json')) ? [`${record}/screens.json`] : []
  return [...new Set([...(config.plan?.appendOnly ?? USUAL.filter((file) => existsSync(join(root, file)))), ...screens])]
}
