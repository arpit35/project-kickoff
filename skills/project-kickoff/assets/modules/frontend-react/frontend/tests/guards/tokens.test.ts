// The design of record and the app's stylesheet say the same, and each pair of colours that has to be told apart can be.
// The record is docs/design/<name>/tokens.md, in the form of docs/design/tokens-template.md.
import { existsSync, globSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import { contrast, parseColour } from '../helpers/colour'
import { rawColours, tokenProblems } from '../helpers/tokens'

const frontend = resolve(import.meta.dirname, '../..')
const read = (file: string) => readFileSync(resolve(frontend, file), 'utf8')

/** Drawings that keep their own colours, such as the logo of another company: { file: 'why' }. */
const OWN_COLOURS: Record<string, string> = {}

describe('the design tokens', () => {
  const records = globSync('../docs/design/*/tokens.md', { cwd: frontend })

  it('stand in one record, the one of the chosen design', () => {
    expect(records, 'move docs/design/tokens-template.md to docs/design/<name>/tokens.md and fill it in').toHaveLength(
      1,
    )
  })

  it('are the same in the record and in src/index.css, and every pair reaches its contrast', () => {
    expect(records.flatMap((file) => tokenProblems(read('src/index.css'), read(file)))).toEqual([])
  })

  it('are used by the other stylesheets and by the drawings too, which ESLint does not read', () => {
    const files = globSync('src/**/*.{css,svg}', { cwd: frontend }).map((file) => file.replaceAll('\\', '/'))
    const found = files.flatMap((file) =>
      file === 'src/index.css' || file in OWN_COLOURS ? [] : rawColours(read(file)).map((raw) => `${file}: ${raw}`),
    )
    expect(found, 'take var(--…) or currentColor').toEqual([])
    expect(Object.keys(OWN_COLOURS).filter((file) => !existsSync(resolve(frontend, file)))).toEqual([])
  })
})

// A guard that finds nothing is green for ever, so it is tried on mistakes too.
describe('what holds the tokens', () => {
  const css = `
    @theme inline { --color-background: var(--background); }
    @layer base { :root { --background: #ffffff; --foreground: oklch(0.2 0 0); --ring: #767676; --radius: 0.5rem } }
    .dark { --background: #000000; --foreground: oklch(1 0 0 / 80%); /* --ring: red */ }`
  const record = `
## Tokens

| Token | \`:root\` | \`.dark\` | Used for |
| --- | --- | --- | --- |
| \`--background\` | \`#ffffff\` | \`#000000\` | the page |
| \`--foreground\` | \`oklch(0.2 0 0)\` | \`oklch(1 0 0 / 80%)\` | text |
| \`--ring\` | \`#767676\` | | focus |
| \`--radius\` | \`0.5rem\` | | corners |

## Pairs

| Front | Back | Used for | At least | \`:root\` | \`.dark\` |
| --- | --- | --- | --- | --- | --- |
| \`--foreground\` | \`--background\` | text | 4.5 | 18.1 | 13.1 |
| \`--ring\` | \`--background\` | focus | 3 | 4.5 | 4.6 |
`

  it('knows the contrast of known pairs', () => {
    const colour = (text: string) => parseColour(text) ?? expect.fail(`${text} was not understood`)
    const on = (front: string, back: string) => contrast(colour(front), colour(back))
    expect(on('#000000', '#ffffff')).toBeCloseTo(21, 1)
    expect(on('#767676', '#ffffff')).toBeCloseTo(4.54, 2)
    expect(on('oklch(1 0 0)', 'oklch(0 0 0)')).toBeCloseTo(21, 1)
    expect(on('#ffffff80', '#000000')).toBeCloseTo(on('#808080', '#000000'), 1)
  })

  it('accepts a record that is right', () => {
    expect(tokenProblems(css, record)).toEqual([])
  })

  it.each([
    ['a value that changed', css.replace('0.5rem', '1rem'), record, /--radius in :root/],
    ['a token without a record', css.replace('--radius', '--gap: 1rem; --radius'), record, /--gap in :root/],
    ['a token that is gone', css.replace('--ring: #767676;', ''), record, /--ring in :root/],
    ['text too pale', css.replace('0.2 0 0', '0.8 0 0'), record.replace('0.2 0 0', '0.8 0 0'), /needs 4\.5/],
    ['a contrast nobody measured', css, record.replace('18.1', '12'), /says 12, measured 18/],
    [
      'a text colour in no pair',
      css,
      record.replace(/^\| `--foreground` \| `--b.*\n/m, ''),
      /--foreground is in no pair/,
    ],
    ['a limit that is none', css, record.replace('| 4.5 |', '| 1 |'), /At least/],
    ['a theme nobody recorded', `${css} .blue { --background: #0000ff }`, record, /\.blue writes a colour out/],
    ['a colour in a rule', `${css} .badge { color: white }`, record, /\.badge writes a colour out/],
    ['a colour no screen has', css.replace('#767676', 'oklch(0.6 0.4 150)'), record, /cannot show it/],
    ['no tables at all', css, '# Tokens', /no table/],
  ])('finds %s', (_, sheet, text, problem) => {
    expect(tokenProblems(sheet, text).join('\n')).toMatch(problem)
  })

  it('finds a raw colour in a drawing, and leaves words and tokens alone', () => {
    expect(rawColours('<path fill="#fff"/><path stroke="black"/>')).toEqual(['#fff', 'black'])
    expect(rawColours('<path fill="currentColor"/><title>A white house</title> .a { color: var(--white) }')).toEqual([])
  })
})
