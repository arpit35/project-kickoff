// The settings of the app are in several files, each for a reason of its own. This holds them together: a value that
// one of them does not know is `undefined` in front of a user, and nothing says so before.
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

const frontend = resolve(import.meta.dirname, '../..')
const read = (file: string) => {
  const path = resolve(frontend, file)
  return existsSync(path) ? readFileSync(path, 'utf8') : ''
}
const namesIn = (text: string, pattern: RegExp) =>
  [...new Set([...text.matchAll(pattern)].map(([, name = '']) => name))].sort()

describe('the settings that are built in, VITE_*', () => {
  const declared = namesIn(read('src/vite-env.d.ts'), /\b(VITE_[A-Z0-9_]+)\??:/g)

  it('are declared, read in one place, and documented', () => {
    expect(namesIn(read('src/lib/env.ts'), /import\.meta\.env\.(VITE_[A-Z0-9_]+)/g), 'src/lib/env.ts').toEqual(declared)
    expect(namesIn(read('.env.example'), /^#?\s*(VITE_[A-Z0-9_]+)=/gm), '.env.example').toEqual(declared)
    const readme = read('../README.md')
    expect(
      declared.filter((name) => !readme.includes(name)),
      'missing in README.md',
    ).toEqual([])
  })

  it('hold no secret, because everybody can read them in the built files', () => {
    expect(declared.filter((name) => /SECRET|PASSWORD|TOKEN|PRIVATE|_KEY$/.test(name))).toEqual([])
  })
})

describe('the settings that the server gives, /config/runtime.json', () => {
  const template = read('../infra/docker/web/templates/runtime.json.template')

  // Each of the two may come first: the image with the foundation, the reader with the first slice that needs it.
  it.skipIf(!template || !read('src/lib/runtime-config.ts'))('are all read by src/lib/runtime-config.ts', () => {
    const reader = read('src/lib/runtime-config.ts')
    const given = namesIn(template, /"(\w+)"\s*:/g)
    expect(given.length).toBeGreaterThan(0)
    expect(given.filter((name) => !new RegExp(`\\b${name}\\b`).test(reader))).toEqual([])
  })
})
