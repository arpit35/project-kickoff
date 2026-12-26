// Reads the design tokens where they stand, in src/index.css and in the design of record, and says where the two differ
// or a pair of colours cannot be read. tests/guards/tokens.test.ts holds the project to it.
import { contrast, isShowable, parseColour } from './colour'

type Declaration = { name: string; value: string }
type Block = { selector: string; declarations: Declaration[] }

const tidy = (text: string) => text.replace(/\s+/g, ' ').trim()

/** Every block of a stylesheet that declares something, named by where it stands: `:root`, `@media (…) :root`. */
export function blocksOf(css: string): Block[] {
  const blocks: Block[] = []
  const open: Block[] = []
  let text = ''
  const declare = () => {
    const [, name, value] = /^([\w-]+)\s*:([\s\S]+)$/.exec(text.trim()) ?? []
    if (name && value) open.at(-1)?.declarations.push({ name, value: tidy(value) })
    text = ''
  }
  for (const sign of css.replace(/\/\*[\s\S]*?\*\//g, '')) {
    if (sign === '{') {
      const above = open.at(-1)?.selector ?? ''
      // A layer changes who wins, not where the block applies.
      const own = tidy(text).startsWith('@layer') ? '' : tidy(text)
      open.push({ selector: tidy(`${above} ${own}`), declarations: [] })
      text = ''
    } else if (sign === '}') {
      declare()
      const block = open.pop()
      if (block && block.declarations.length > 0) blocks.push(block)
    } else if (sign === ';') declare()
    else text += sign
  }
  return blocks
}

type Table = { columns: string[]; rows: Map<string, string>[] }

/** The first table below a heading, each row by the title of its column, without the backticks around code. */
export function tableUnder(markdown: string, heading: string): Table {
  const part = markdown.split(/^## /m).find((one) => one.split('\n')[0]?.trim() === heading) ?? ''
  const lines = part.split('\n').filter((line) => line.trim().startsWith('|'))
  const cells = (line = '') =>
    line
      .trim()
      .slice(1, -1)
      .split('|')
      .map((cell) => tidy(cell.replaceAll('`', '')))
  const columns = cells(lines[0])
  const rows = lines.slice(2).map((line) => new Map(cells(line).map((cell, i) => [columns[i] ?? '', cell])))
  return { columns: lines.length > 0 ? columns : [], rows }
}

const RAW = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/gi

/** Colours written out instead of taken from a token. A name such as `white` counts where a drawing or a style says it. */
export function rawColours(text: string): string[] {
  const named =
    /(?:color|fill|stroke|background|border)\s*[:=]\s*["']?[^;"']*?(?<![\w-])(white|black|red|blue|green|gr[ae]y)(?![\w-])/gi
  return [...(text.match(RAW) ?? []), ...[...text.matchAll(named)].map(([, name = '']) => name)]
}

/** What is wrong between a stylesheet and its record (docs/design/<name>/tokens.md); an empty list when all is right. */
export function tokenProblems(css: string, record: string): string[] {
  const problems: string[] = []
  const tokens = tableUnder(record, 'Tokens')
  const pairs = tableUnder(record, 'Pairs')
  // Each column between the first and the last is a theme, titled with the selector that carries it.
  const themes = tokens.columns.slice(1, -1)
  if (themes.length === 0 || tokens.rows.length === 0) problems.push('the record has no table under "## Tokens"')
  if (pairs.rows.length === 0) problems.push('the record has no table under "## Pairs"')

  const blocks = blocksOf(css).filter(({ selector }) => !selector.startsWith('@theme'))
  const inSheet = new Map(themes.map((theme) => [theme, new Map<string, string>()]))
  for (const { selector, declarations } of blocks)
    for (const { name, value } of declarations) {
      const theme = inSheet.get(selector)
      if (theme && name.startsWith('--')) theme.set(name, value)
      else if (rawColours(`${name}: ${value}`).length > 0)
        problems.push(`${selector} writes a colour out, and only ${themes.join(' and ')} may: ${name}: ${value}`)
    }

  for (const [theme, sheet] of inSheet) {
    const recorded = new Map(tokens.rows.map((row) => [row.get('Token') ?? '', row.get(theme) ?? '']))
    for (const name of new Set([...recorded.keys(), ...sheet.keys()])) {
      const [there, here] = [recorded.get(name) || 'nothing', sheet.get(name) ?? 'nothing']
      if (there !== here) problems.push(`${name} in ${theme}: the record says ${there}, the stylesheet ${here}`)
    }
    // What a theme does not set again, it has from the first one.
    const valueOf = (name: string, seen: string[] = []): string => {
      const value = sheet.get(name) ?? inSheet.get(themes[0] ?? '')?.get(name) ?? ''
      const [, other] = /^var\((--[\w-]+)\)$/.exec(value) ?? []
      return other && !seen.includes(other) ? valueOf(other, [...seen, name]) : value
    }
    for (const row of pairs.rows) {
      const [front = '', back = ''] = [row.get('Front'), row.get('Back')]
      const where = `${front} on ${back} in ${theme}`
      const [first, second] = [parseColour(valueOf(front)), parseColour(valueOf(back))]
      const least = Number(row.get('At least'))
      if (!first || !second) problems.push(`${where}: no token, or not written as oklch(…) or #rrggbb`)
      else if (![first, second].every(isShowable))
        problems.push(`${where}: a screen cannot show it, so a browser changes it`)
      else if (second.alpha < 1)
        problems.push(`${where}: what lies behind ${back} shows through, so nobody can measure it`)
      else if (!(least >= 3)) problems.push(`${where}: "At least" is 4.5 for text, 3 for large text and boundaries`)
      else {
        const measured = contrast(first, second)
        const said = row.get(theme) ?? ''
        if (measured < least) problems.push(`${where}: ${measured.toFixed(2)}, and it needs ${least}`)
        // Half of the last digit that the record gives, and a little for the way of counting.
        if (!(Math.abs(Number(said || NaN) - measured) <= 0.1))
          problems.push(`${where}: the record says ${said || 'nothing'}, measured ${measured.toFixed(1)}`)
      }
    }
  }

  // What carries text or shows where a control is cannot be left out of the pairs.
  const fronts = new Set(pairs.rows.map((row) => row.get('Front')))
  for (const row of tokens.rows) {
    const name = row.get('Token') ?? ''
    if (/foreground$|^--(ring|input)$/.test(name) && !fronts.has(name)) problems.push(`${name} is in no pair`)
  }
  return problems
}
