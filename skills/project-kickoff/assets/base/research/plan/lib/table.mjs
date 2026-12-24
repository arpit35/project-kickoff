// Edits one row of a Markdown table and leaves every other character of the file alone.
import { UsageError } from './cli.mjs'

/** The raw cells of one table row, without the outer pipes; null for another line. A `\|` belongs to its cell. */
export function splitRow(line) {
  const body = line.trim()
  if (!body.startsWith('|')) return null
  const cells = body.slice(1).split(/(?<!\\)\|/)
  if (!cells.at(-1).trim()) cells.pop()
  return cells
}

/** Text that is safe inside a cell: one line, with its pipes escaped. */
export const cellText = (value) =>
  String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(?<!\\)\|/g, '\\|')

/** The words of a cell as a reader sees them. */
export const plainText = (cell) => cell.trim().replaceAll('\\|', '|')

const isRule = (cells) => cells?.length > 0 && cells.every((cell) => /^:?-+:?$/.test(cell.trim()))
const isHead = (cells, columns) =>
  cells?.length === columns.length && cells.every((c, i) => plainText(c).toLowerCase() === columns[i].toLowerCase())

/** Every table with exactly these columns: `{ head, first, end }`, as line numbers from 0. */
export function findTables(lines, columns, file) {
  const tables = []
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!isHead(splitRow(lines[i]), columns) || !isRule(splitRow(lines[i + 1]))) continue
    let end = i + 2
    while (end < lines.length && splitRow(lines[end])) end++
    tables.push({ head: i, first: i + 2, end })
    i = end - 1
  }
  if (!tables.length) throw new UsageError(`${file} has no table with the columns ${columns.join(' | ')}`)
  return tables
}

/** The rows of all these tables: `{ line, cells }`, with the cells as plain words. */
export function tableRows(text, columns, file) {
  const lines = text.split('\n')
  return findTables(lines, columns, file).flatMap(({ first, end }) =>
    lines.slice(first, end).map((row, i) => {
      const cells = splitRow(row)
      if (cells.length !== columns.length)
        throw new UsageError(
          `${file}:${first + i + 1} has ${cells.length} cells, not ${columns.length}: inside a cell a "|" is written "\\|"`,
        )
      return { line: first + i, cells: cells.map(plainText) }
    }),
  )
}

const lineEnd = (line) => (line.endsWith('\r') ? '\r' : '')
const padded = (words) => (words ? ` ${words} ` : ' ')

/** The width of each column a formatter lined up, null for the others, in the table that `line` belongs to. */
function columnWidths(lines, line) {
  let head = line
  while (head > 0 && splitRow(lines[head - 1])) head--
  const rule = splitRow(lines[head + 1])
  return splitRow(lines[head]).map((cell, i) => (cell.length === rule[i]?.length ? cell.length : null))
}

/** Sets cells of one row by column number. In a column that a formatter lined up, a cell keeps its width if it can. */
export function setCells(text, line, changes) {
  const lines = text.split('\n')
  const cells = splitRow(lines[line])
  const widths = columnWidths(lines, line)
  for (const [column, value] of Object.entries(changes)) {
    const isAligned = cells[column].length === widths[column]
    cells[column] = isAligned ? padded(cellText(value)).padEnd(widths[column]) : padded(cellText(value))
  }
  lines[line] = `|${cells.join('|')}|${lineEnd(lines[line])}`
  return lines.join('\n')
}

/** Adds a row below the line `after`, or at the end of the last of these tables. */
export function insertRow(text, columns, values, { after, file } = {}) {
  const lines = text.split('\n')
  const table = findTables(lines, columns, file).at(-1)
  const at = after === undefined ? table.end : after + 1
  const end = lineEnd(lines[table.head])
  const row = `|${values.map((v) => padded(cellText(v))).join('|')}|`
  if (at === lines.length) {
    // The table's last row is the end of the file, without a line end of its own.
    lines[at - 1] += end
    lines.push(row)
  } else lines.splice(at, 0, row + end)
  return lines.join('\n')
}

export function removeRow(text, line) {
  const lines = text.split('\n')
  lines.splice(line, 1)
  return lines.join('\n')
}
