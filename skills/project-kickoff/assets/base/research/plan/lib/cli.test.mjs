import assert from 'node:assert/strict'
import { linkSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { writeText } from './cli.mjs'

test('writeText puts a finished file in place of the old one, so a crash never leaves half a file', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'cli-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, 'deep', 'slices.json')
  assert.equal(writeText(path, 'one\n'), true)
  assert.equal(writeText(path, 'one\n'), false)
  // A second name for the old file: it changes when the old file is written into, and stays when it is replaced.
  linkSync(path, join(dir, 'old.json'))
  assert.equal(writeText(path, 'two\n'), true)
  assert.equal(readFileSync(path, 'utf8'), 'two\n')
  assert.equal(readFileSync(join(dir, 'old.json'), 'utf8'), 'one\n')
  assert.deepEqual(readdirSync(join(dir, 'deep')), ['slices.json'])
})
