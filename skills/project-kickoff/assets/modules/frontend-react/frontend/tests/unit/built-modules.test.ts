import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { build } from 'vite'
import { afterAll, expect, it } from 'vitest'

import { onDisk } from '../../scripts/lib/app-root'
import { builtModules, moduleName, type BuiltModules } from '../../scripts/lib/built-modules'

const app = onDisk(mkdtempSync(join(tmpdir(), 'built-modules-')))
afterAll(() => {
  rmSync(app, { recursive: true, force: true })
})

it('names an own module by its path and a package by its name', () => {
  const names = [
    'src/a.css?used',
    'node_modules/@x/y/a.js',
    'node_modules/.pnpm/y@1.0.0/node_modules/z/i.js',
    '../shared/one.ts',
  ]
  expect(names.map((name) => moduleName(join(app, name), app))).toEqual(['src/a.css', '@x/y', 'z', '../shared/one.ts'])
})

it('writes which modules each built file holds, and who imports them', async () => {
  const files = {
    'index.html': '<script type="module" src="/src/main.ts"></script>',
    'src/main.ts': "import { one } from './one'\nconsole.log(one)\nvoid import('./late')\n",
    'src/one.ts': 'export const one = String(Date.now())\n',
    'src/late.ts': "import { pack } from 'pack'\nconsole.log(pack())\n",
    'node_modules/pack/package.json': '{ "name": "pack", "version": "1.0.0", "main": "index.js" }',
    'node_modules/pack/index.js': "import { inner } from './inner.js'\nexport const pack = () => inner()\n",
    'node_modules/pack/inner.js': 'export const inner = () => Date.now()\n',
  }
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(join(app, name, '..'), { recursive: true })
    writeFileSync(join(app, name), text)
  }
  await build({ root: app, configFile: false, logLevel: 'silent', plugins: [builtModules()] })
  const built = JSON.parse(readFileSync(join(app, 'node_modules/.vite/built-modules.json'), 'utf8')) as BuiltModules
  const heldBy = (name: string) => {
    const [, held = {}] = Object.entries(built.files).find(([file]) => file.startsWith(`assets/${name}-`)) ?? []
    return Object.keys(held).sort()
  }
  expect([heldBy('index'), heldBy('late')]).toEqual([
    ['src/main.ts', 'src/one.ts'],
    ['pack', 'src/late.ts'],
  ])
  expect([built.importers['src/one.ts'], built.importers.pack]).toEqual([['src/main.ts'], ['src/late.ts']])
  expect(Object.values(built.files).flatMap(Object.values)).not.toContain(0)
})
