// Changes one value inside a JSON file and leaves the rest as it is written, whatever formatted it. Writing the
// whole file again instead would turn a one-word change into a diff of thousands of lines.
import { UsageError } from '../repo.mjs'

/** The place after the closing quote of the string that starts at `at`. */
function stringEnd(text, at) {
  let i = at + 1
  while (text[i] !== '"') i += text[i] === '\\' ? 2 : 1
  return i + 1
}

/** Walks the value at `at`, calls `visit(key, start, end)` for each of its members, returns the value's end. */
function walk(text, at, visit) {
  const skip = (from) => {
    let i = from
    while (/\s/.test(text[i] ?? '')) i++
    return i
  }
  const start = skip(at)
  const open = text[start]
  if (open === '"') return stringEnd(text, start)
  if (open !== '{' && open !== '[') {
    let i = start
    while (i < text.length && !/[\s,\]}]/.test(text[i])) i++
    return i
  }
  const close = open === '{' ? '}' : ']'
  let i = skip(start + 1)
  for (let index = 0; text[i] !== close; index++) {
    let key = index
    if (open === '{') {
      const end = stringEnd(text, i)
      key = JSON.parse(text.slice(i, end))
      i = skip(skip(end) + 1) // over the colon
    }
    const end = walk(text, i)
    visit?.(key, i, end)
    i = skip(end)
    if (text[i] === ',') i = skip(i + 1)
  }
  return i + 1
}

/** The place of the value at `path`: `{ start, end }`. The text has to be valid JSON. */
function locate(text, path) {
  let place = { start: 0, end: text.length }
  for (const key of path) {
    let found
    walk(text, place.start, (name, start, end) => {
      if (name === key) found = { start, end }
    })
    if (!found) throw new UsageError(`the file has no "${path.join('.')}"`)
    place = found
  }
  return place
}

const lineEnd = (text) => (text.includes('\r\n') ? '\r\n' : '\n')
/** The spaces that begin the line on which `at` lies. */
const indentAt = (text, at) => /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', at - 1) + 1))[0]
const print = (value, indent, eol) => JSON.stringify(value, null, 2).split('\n').join(`${eol}${indent}`)

/** The text with the value at `path` replaced. The key has to be there. */
export function setValue(text, path, value) {
  const { start, end } = locate(text, path)
  return text.slice(0, start) + print(value, indentAt(text, start), lineEnd(text)) + text.slice(end)
}

/** The text with `value` added to the list at `path`: before the item `index`, or at the end. */
export function insertValue(text, path, value, index = Infinity) {
  const list = locate(text, path)
  const eol = lineEnd(text)
  const items = []
  walk(text, list.start, (_, start, end) => items.push({ start, end }))
  if (!items.length) {
    const outer = indentAt(text, list.start)
    const inner = `${outer}  `
    return `${text.slice(0, list.start)}[${eol}${inner}${print(value, inner, eol)}${eol}${outer}]${text.slice(list.end)}`
  }
  // A list that is written on one line stays on one line.
  const isInline = !text.slice(list.start, items[0].start).includes('\n')
  const indent = indentAt(text, items[0].start)
  const written = isInline ? JSON.stringify(value) : print(value, indent, eol)
  const gap = isInline ? ', ' : `,${eol}${indent}`
  const before = items[index]
  if (before) return text.slice(0, before.start) + written + gap + text.slice(before.start)
  const at = items.at(-1).end
  return text.slice(0, at) + gap + written + text.slice(at)
}
