// The project's own lint rules, tried on bad samples with the real settings: a selector with a mistake in it finds
// nothing, and the lint stays green.
import { resolve } from 'node:path'

import { ESLint } from 'eslint'
import { beforeAll, describe, expect, it } from 'vitest'

// Only these rules run. The others are the packages' own, tested there, and cost seconds for each sample.
const RULES = ['no-restricted-syntax', 'no-restricted-imports', 'no-restricted-globals']
const eslint = new ESLint({
  cwd: resolve(import.meta.dirname, '../..'),
  ruleFilter: ({ ruleId }) => RULES.includes(ruleId),
})

/** The rules that refuse a line of code, as if it stood in `file`. */
async function refused(code: string, file = 'src/features/sample/Sample.tsx'): Promise<string[]> {
  const [result] = await eslint.lintText(`${code}\n`, { filePath: file })
  const messages = result?.messages ?? []
  expect(
    messages.filter(({ fatal }) => fatal),
    'the sample itself is wrong',
  ).toEqual([])
  return messages.map(({ ruleId }) => ruleId ?? '')
}

// The first call loads the settings and the TypeScript parser. On a full computer that has taken more than a minute, so
// the limit is there for a real hang only.
beforeAll(() => refused('export {}').then(() => undefined), 300_000)

describe('a raw colour is refused', () => {
  it.each([
    ['a hex value in a class', `export const a = <div className="bg-[#191307]" />`],
    ['a colour function in a style', `export const a = <div style={{ color: 'oklch(0.7 0.1 20)' }} />`],
    ['a colour of Tailwind', `export const a = 'text-red-500'`],
    ['one behind a variant, in a template', 'export const a = (b: string) => `${b} hover:bg-white`'],
    ['one with an opacity', `export const a = 'border-x-slate-800/50'`],
    ['a name in a class', `export const a = <div className="bg-[tomato]" />`],
    ['a name in a style', `export const a = <p style={{ backgroundColor: 'black' }} />`],
    ['a name in a drawing', `export const a = <path fill="navy" stroke={'red'} />`],
  ])('%s', async (_, code) => {
    expect(new Set(await refused(code))).toEqual(new Set(['no-restricted-syntax']))
  })

  it.each([
    ['a token', `export const a = 'bg-card text-muted-foreground border-input ring-ring/50 hover:bg-primary/90'`],
    ['no colour, and the colour of the text', `export const a = <path fill="none" stroke="currentColor" />`],
    ['the same words in a sentence', `export const a = <p title="A white line">Red means danger, see #12</p>`],
  ])('but not %s', async (_, code) => {
    expect(await refused(code)).toEqual([])
  })

  it('but not in a test, where it is a sample', async () => {
    expect(await refused(`export const a = '#ffffff'`, 'tests/unit/sample.test.ts')).toEqual([])
  })
})

describe('what has one place is refused elsewhere', () => {
  it.each([
    ['text as HTML', `export const a = <p dangerouslySetInnerHTML={{ __html: '' }} />`, 'no-restricted-syntax'],
    ['text as HTML by hand', `document.body.innerHTML = 'x'`, 'no-restricted-syntax'],
    ['a setting that is built in', `export const a = import.meta.env.VITE_NAME`, 'no-restricted-syntax'],
    ['a request by hand', `export const a = () => fetch('/api/items')`, 'no-restricted-globals'],
    ['a second client for requests', `import axios from 'axios'\nexport { axios }`, 'no-restricted-imports'],
    ['a path two steps up', `import a from '../../docs/a.json'\nexport { a }`, 'no-restricted-imports'],
  ])('%s', async (_, code, rule) => {
    expect(await refused(code)).toEqual([rule])
  })

  it('and allowed there', async () => {
    expect(await refused(`export const a = import.meta.env.VITE_NAME`, 'src/lib/env.ts')).toEqual([])
    expect(await refused(`export const a = () => fetch('/config/runtime.json')`, 'src/lib/runtime-config.ts')).toEqual(
      [],
    )
    expect(await refused(`import client from 'openapi-fetch'\nexport { client }`, 'src/lib/api/client.ts')).toEqual([])
  })
})
