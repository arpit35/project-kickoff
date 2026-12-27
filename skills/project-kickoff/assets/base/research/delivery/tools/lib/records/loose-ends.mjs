// What a finished step leaves open: a question to the owner that stands only in a report nobody opens again, and a
// follow-up that landed in the step and was never settled. Both are easy to open and closed by nobody, so the end of a
// step asks for them, while the one who knows the answer is still there.
import { tableRows } from '../../../../plan/lib/table.mjs'
import { read } from '../slice-reports.mjs'
import { MILESTONES, SLICES, ledgerRows } from './ledger.mjs'
import { hasHeadings } from './lists.mjs'
import { FOLLOWUPS, LISTS, LOG, OWNER, endOf, landings, waysOut } from './small-lists.mjs'

const formsOf = (label) => ({
  line: new RegExp(`^(\\s*(?:>\\s*)?(?:[-*]\\s+)?)(?:\\*\\*)?(?:${label})(?:\\*\\*)?\\s*:(?:\\*\\*)?\\s*(.*)$`, 'i'),
  row: new RegExp(`^\\s*\\|\\s*(?:\\*\\*)?(?:${label}):?(?:\\*\\*)?:?\\s*\\|(.*?)\\|?\\s*$`, 'i'),
  heading: new RegExp(`^#{2,6}\\s+(?:\\d+\\.\\s+)?(?:${label})\\s*:?\\s*$`, 'i'),
})
/** The lines of a report that somebody else has to answer, by the words they begin with in the templates. */
const FOR_OWNER = formsOf('For the owner|Blocked by (?:the )?owner|Waits? for the owner')
const FOR_OTHERS = formsOf('For another (?:slice|step)')
const BULLET = /^(\s*)[-*]\s+(.*)$/
const NOTHING = /^(?:nothing\b|n\/a\b|none\b(?! of)|no\W*$|\W*$)/i

/** What a report says under a label, one text for each thing: labelled lines, their bullets, and a section of that name. */
function linesUnder(text, { line: LINE, row: ROW, heading: HEADING }) {
  const found = []
  let open = null // what belongs to a label or a heading: `from`, how far in its bullets begin, and `isSection`
  let fenced = false
  for (const line of (text ?? '').replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced
    if (fenced) continue
    if (/^#{1,6}\s/.test(line)) {
      open = HEADING.test(line) ? { from: 0, isSection: true } : null
      continue
    }
    const said = LINE.exec(line)
    if (said) {
      found.push(said[2])
      // Below a label that is a bullet itself, its own bullets stand further in.
      if (!open?.isSection) open = said[2].trim() ? null : { from: /[-*]/.test(said[1]) ? said[1].search(/[-*]/) + 1 : 0 }
      continue
    }
    const row = ROW.exec(line)
    if (row) found.push(row[1])
    const bullet = open && BULLET.exec(line)
    if (bullet && bullet[1].length >= open.from) found.push(bullet[2])
    // Without bullets a section of that name holds sentences.
    else if (open?.isSection && line.trim() && !line.trim().startsWith('|')) found.push(line)
    else if (!open?.isSection && line.trim()) open = null
  }
  return found.map((words) => words.replace(/\*\*/g, '').trim()).filter((words) => !NOTHING.test(words) && !words.includes('[[FILL:'))
}

const criteriaIn = (text) => text.match(/\b[A-Z]+-\d+ #\d+/g) ?? []
const wordsOf = (text) => new Set(text.toLowerCase().match(/\p{L}{4,}/gu) ?? [])
const shared = (a, b) => [...a].filter((word) => b.has(word)).length

/** Does this row speak of the same thing? Nobody copies a sentence word for word, so most words of the shorter one are enough. */
function isSame(line, row) {
  if (row.toLowerCase().includes(line.toLowerCase())) return true
  const ids = criteriaIn(line)
  if (ids.length && ids.every((id) => row.includes(id))) return true
  const [a, b] = [wordsOf(line), wordsOf(row)]
  const least = Math.min(a.size, b.size)
  return least > 0 && shared(a, b) >= Math.max(Math.min(2, least), least * 0.6)
}

const quotable = (text) => text.replace(/[`$\\!%]/g, '').replaceAll('"', "'")

/** The rows of one of the lists; none when the project has no such file. */
function rowsOf(ctx, file) {
  const text = read(ctx.set.root, file)
  return text === null ? [] : tableRows(text, LISTS[file], file).map((row) => row.cells)
}

/** The things a report asks of the owner that stand in none of the lists, each with the command that puts it there. */
export function askedOnly(ctx, id, path) {
  const asked = path ? linesUnder(read(ctx.set.root, path), FOR_OWNER) : []
  const record = path?.endsWith('-validation.md') && read(ctx.set.root, path.replace(/\.md$/, '-r1.json'))
  if (record) asked.push(...(JSON.parse(record).blockedByOwner ?? []).filter((x) => typeof x === 'string'))
  const open = heldByNone(ctx, asked)
  const when = open.length && hasHeadings(ctx) ? ' --when "<heading>"' : ''
  return open.map((line) => {
    const ids = criteriaIn(line)
    const action = ids.length ? '<what they have to do>' : quotable(line)
    return `"${line}": record.mjs owner-action "${action}" --unblocks "${ids.join(', ') || id}"${when}`
  })
}

function heldByNone(ctx, lines) {
  if (!lines.length) return []
  const rows = Object.keys(LISTS).flatMap((file) => rowsOf(ctx, file).map((cells) => cells.join(' ')))
  return [...new Set(lines)].filter((line) => !rows.some((row) => isSame(line, row)))
}

/** What a report leaves to another slice, and no list has yet. */
export const leftToOthers = (ctx, path) => (path ? heldByNone(ctx, linesUnder(read(ctx.set.root, path), FOR_OTHERS)) : [])

const followups = (ctx) => rowsOf(ctx, FOLLOWUPS).map(([item, by, lands]) => ({ item, by, lands }))

/** The follow-ups that nobody would open again once `id` is finished: every step they land in is over then. */
export function wouldBeLost(ctx, id) {
  const here = followups(ctx).filter(({ lands }) => landings(lands).includes(id))
  if (!here.length) return []
  const now = { slices: ctx.set.json(SLICES).slices, milestones: ctx.set.json(MILESTONES).milestones, rows: ledgerRows(ctx.set) }
  return here
    .filter(({ lands }) => landings(lands).every((step) => step === id || endOf(step, now)))
    .map(({ item }) => `"${item}": ${waysOut(item)}`)
}

/**
 * Follow-ups of other steps that this one may have settled by the way: a line of its report has nearly all their words,
 * or it names a file that they name. Only a hint, because a report can say just as well that the thing is still open.
 */
export function maybeSettled(ctx, id, path) {
  const text = (path && read(ctx.set.root, path)) || ''
  const lines = text.split('\n').map(wordsOf)
  const says = (item) => {
    const files = (item.match(/[\w@.-]+(?:\/[\w@.[\]-]+)+/g) ?? []).filter((file) => text.includes(file))
    const words = wordsOf(item.replace(/`[^`]*`/g, ' '))
    return files.length > 0 || (words.size > 1 && lines.some((line) => shared(words, line) >= Math.max(2, words.size * 0.75)))
  }
  return followups(ctx)
    .filter(({ item, by, lands }) => !landings(by).includes(id) && !landings(lands).includes(id) && says(item))
    .map(({ item, lands }) => `"${item}" (lands in ${lands})`)
}

/** The three lists together, for the words of a message. */
export const NAMES = [OWNER, FOLLOWUPS, LOG].map((file) => file.split('/').at(-1)).join(', ')
