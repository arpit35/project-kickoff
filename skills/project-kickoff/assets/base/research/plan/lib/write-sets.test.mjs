import assert from 'node:assert/strict'
import { test } from 'node:test'

import { conflict, pathProblem, pathsMeet, sharedPath, withoutCovered } from './write-sets.mjs'

const settings = { appendOnly: ['CHANGELOG.md'], migrationFolders: ['migrations'] }
const slice = (id, writeSet, more) => ({ id, writeSet, sharedCode: false, ...more })

test('pathsMeet: two paths meet when one file could match both', () => {
  for (const [a, b, meet] of [
    ['src/team/**', 'src/team/list.ts', true],
    ['src/team', 'src/team/list.ts', true],
    ['src/team/**', 'src/teams/list.ts', false],
    ['src/**/list.ts', 'src/a/b/list.ts', true],
    ['src/*.ts', 'src/a.ts', true],
    ['src/*.ts', 'src/a.css', false],
    ['src/*.ts', 'src/deep/a.ts', false],
    ['src/**', 'tests/**', false],
    ['README.md', 'readme.md', true],
    ['./src/a.ts', 'src/a.ts', true],
    ['a.b', 'axb', false],
  ]) {
    assert.equal(pathsMeet(a, b), meet, `${a} and ${b}`)
    assert.equal(pathsMeet(b, a), meet, `${b} and ${a}`)
  }
})

test('sharedPath names the pair, and leaves out records that only grow', () => {
  assert.deepEqual(sharedPath(['CHANGELOG.md', 'src/a/**'], ['CHANGELOG.md', 'src/a/x.ts'], settings), { a: 'src/a/**', b: 'src/a/x.ts' })
  assert.equal(sharedPath(['CHANGELOG.md'], ['CHANGELOG.md'], settings), null)
})

test('withoutCovered leaves out what another path stands for already', () => {
  assert.deepEqual(withoutCovered(['src/one/a.ts', 'src/**', 'src/one/**', 'docs', 'docs/**', 'srcs/b.ts', 'src/**']), ['src/**', 'docs', 'srcs/b.ts'])
  assert.deepEqual(withoutCovered(['src/*/a.ts', 'src/one/a.ts']), ['src/*/a.ts', 'src/one/a.ts'])
})

test('conflict says why two slices cannot run together', () => {
  const one = slice('S-001', ['src/one/**'])
  assert.equal(conflict(one, slice('S-002', ['src/two/**']), settings), null)
  assert.match(conflict(one, slice('S-002', ['src/one/x.ts']), settings), /writes src\/one\/\*\*, which S-002 writes too/)
  assert.match(conflict(one, slice('S-002', ['src/two/**'], { sharedCode: true }), settings), /S-002 changes code most of the product uses/)
  assert.match(conflict(one, slice('S-002', []), settings), /the write set of S-002 is empty/)
  assert.match(
    conflict(slice('S-001', ['db/migrations/a.sql']), slice('S-002', ['db/migrations/b.sql']), settings),
    /adds a database migration, and so does S-002/,
  )
})

test('pathProblem refuses paths that leave the repository or name all of it', () => {
  for (const path of ['', 'src\\a', '/etc', 'C:/x', '~/x', 'src/../../x', '**', '*', '.', '!src/a', 'src/{a,b}.ts']) assert.ok(pathProblem(path), path)
  for (const path of ['src/**', './src/a.ts', 'README.md', '.github/**', 'src/[id]/(group)/page.tsx']) assert.equal(pathProblem(path), null, path)
})
