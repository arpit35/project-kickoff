// What a build gets, by .dockerignore's word. A report or a cache that goes into it makes the image again after every run
// of the tests, and a local setting or a key has no business there at all.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { it } from 'node:test'

import { ignoredBy } from '../../research/delivery/tools/image-imports.mjs'

const read = (name) => readFileSync(join(import.meta.dirname, '../..', name), 'utf8')

it('lets nothing in that git ignores, whichever folder of the project it is in', () => {
  const isIgnored = ignoredBy(read('.dockerignore'))
  const lines = read('.gitignore')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !/^[#!]/.test(line))
  const paths = lines.flatMap((line) => {
    const name = line
      .replace(/^\/|\/$/g, '')
      .replaceAll('**', 'x')
      .replaceAll('*', 'x')
    // A line with a slash inside, or in front, is about one place; any other about every folder.
    return /\/./.test(line) || line.startsWith('/')
      ? [name]
      : ['frontend', 'backend/apps/api', 'shared/x'].map((folder) => `${folder}/${name}`)
  })
  assert.ok(paths.length > 10)
  assert.deepEqual(
    paths.filter((path) => !isIgnored(path)),
    [],
    'add these to .dockerignore, or name the one place of each in .gitignore',
  )
})
