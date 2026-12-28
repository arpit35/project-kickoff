import assert from 'node:assert/strict'
import { join } from 'node:path'
import { after, before, beforeEach, describe, it } from 'node:test'

import { changedLines, judge, readLcov } from './changed-coverage.mjs'
import { measuredEnv } from './lib/measured.mjs'
import { makeRepo } from './lib/testing.mjs'

const numbered = (n, change = {}) => Array.from({ length: n }, (_, i) => change[i + 1] ?? `line ${i + 1}`).join('\n') + '\n'
/** A report as Vitest and coverage.py write it: `missed` are the lines without a test, of the first `n`. */
const record = (file, n, missed, more = '') =>
  `SF:${file}\n${more}${Array.from({ length: n }, (_, i) => `DA:${i + 1},${missed.includes(i + 1) ? 0 : 1}`).join('\n')}\nend_of_record\n`

/** The stand-in for the tests: writes the report it was given, or none, and ends with a code. */
const TESTS = `import { existsSync, readFileSync, writeFileSync } from 'node:fs'
const { lcov, code } = JSON.parse(readFileSync(new URL('.fake/tests.json', import.meta.url), 'utf8'))
if (lcov) writeFileSync(process.argv[2].replace('--lcov=', ''), lcov)
process.exitCode = code ?? 0
`
let repo
before(() => (repo = makeRepo({ files: { 'web/src/old.ts': numbered(40), 'web/src/other.ts': numbered(9), 'tests.mjs': TESTS }, config: {} })))
after(() => repo.remove())
beforeEach(() => {
  repo.git('checkout', '-q', '--', '.')
  repo.git('clean', '-fdq', 'web')
})
const run = (tests, { base = 'HEAD', args = [], words = ['--lcov=../.fake/lcov.info'], more } = {}) => {
  repo.write('.fake/tests.json', tests)
  return repo.run('changed-coverage', ['--base', base, '--lcov', '../.fake/lcov.info', '--limit', '90', ...args, '--', 'node', '../tests.mjs', ...words], { from: 'web', more })
}

describe('the coverage of what a slice wrote', () => {
  it('counts an older file only where it changed, and a new one whole', async () => {
    repo.write('web/src/old.ts', numbered(40, { 5: 'changed', 6: 'changed' }))
    const old = record('src/old.ts', 40, [...Array(30).keys()].map((i) => i + 11)) + record('src/other.ts', 9, [1, 2, 3])
    const fine = await run({ lcov: old })
    assert.equal(fine.code, 0, fine.out + fine.err)
    assert.match(fine.out, /lines 100\.0 % \(2 of 2\)/, 'thirty lines without a test were like that before')
    repo.write('web/src/new.ts', numbered(10))
    const low = await run({ lcov: old + record('src/new.ts', 10, [3, 4, 5]) })
    assert.equal(low.code, 1)
    assert.match(low.out, /error: web\/src\/new\.ts has no test for lines 3-5/)
    assert.match(low.out, /error: coverage of what changed: lines 75\.0 % \(9 of 12\), below 90 %/)
  })

  it('lets a few open places pass in an older file, never in a new one', async () => {
    repo.write('web/src/old.ts', numbered(40, { 5: 'a', 6: 'b', 7: 'c' }))
    const lcov = record('src/old.ts', 40, [6])
    const spared = await run({ lcov })
    assert.equal(spared.code, 0, spared.out)
    assert.match(spared.out, /note: web\/src\/old\.ts \(changed lines\) has no test for lines 6[\s\S]*lines 66\.7 % \(2 of 3\), let pass/)
    assert.equal((await run({ lcov }, { args: ['--spare', '0'] })).code, 1)
    repo.write('web/src/new.ts', numbered(3))
    assert.equal((await run({ lcov: record('src/new.ts', 3, [2]) })).code, 1)
  })

  it('is judged with the last part when the tests are too many for one command, for what all parts have shown', async () => {
    repo.write('web/src/new.ts', numbered(10))
    const step = { id: 'unit', inParts: true, commands: [[], []] }
    const part = (n, missed) => run({ lcov: record('src/new.ts', 10, missed) }, { more: measuredEnv(join(repo.root, '.fake'), step, n) })
    const first = await part(0, [6, 7, 8, 9, 10])
    assert.equal(first.code, 0, first.out + first.err)
    assert.match(first.out, /kept, and judged with the last part/)
    const last = await part(1, [1, 2, 3, 4, 5])
    assert.match(last.out, /lines 100\.0 % \(10 of 10\)/)
    await part(0, [6, 7, 8, 9, 10])
    assert.equal((await part(1, [6, 7, 8, 9, 10])).code, 1, 'half of it has no test in any part')
  })

  it('takes every file for new against the empty tree, as a milestone gives it', async () => {
    const empty = repo.git('hash-object', '-t', 'tree', '--stdin')
    const r = await run({ lcov: record('src/other.ts', 9, [1, 2, 3]) }, { base: empty })
    assert.equal(r.code, 1)
    assert.match(r.out, /lines 66\.7 % \(6 of 9\)/)
  })

  it('is never fine without a report, on red tests, or with one of an earlier run', async () => {
    repo.write('web/src/new.ts', numbered(3))
    assert.equal((await run({ lcov: record('src/new.ts', 3, []) })).code, 0)
    const none = await run({})
    assert.equal(none.code, 2)
    assert.match(none.err, /the tests wrote no \.\.\/\.fake\/lcov\.info/)
    const elsewhere = await run({ lcov: record('new.ts', 3, [1, 2, 3]) })
    assert.equal(elsewhere.code, 2, 'paths of another folder would judge nothing')
    assert.match(elsewhere.err, /names files that are not there, such as new\.ts/)
    assert.equal((await run({ lcov: record('src/new.ts', 3, []), code: 1 })).code, 1)
    assert.match((await run({}, { words: [] })).out, /coverage: not asked for/)
    assert.equal((await repo.run('changed-coverage', ['--base', 'HEAD', '--lcov', 'x', '--limit', '101', '--', 'node'])).code, 2)
  })

  it('reads branches and functions in the forms that runners write', () => {
    const [file] = readLcov('TN:\r\nSF:a.ts\r\nFN:3,go\r\nFN:9,12,stop\r\nFNDA:2,go\r\nFNDA:0,stop\r\nBRDA:4,0,0,1\r\nBRDA:4,0,1,-\r\nDA:4,1\r\nDA:5,0,md5\r\nend_of_record\r\n')
    assert.deepEqual(file, { file: 'a.ts', lines: [{ line: 4, hit: true }, { line: 5, hit: false }], branches: [{ line: 4, hit: true }, { line: 4, hit: false }], functions: [{ line: 3, hit: true }, { line: 9, hit: false }] })
    assert.deepEqual(readLcov('SF:b\nFNL:0,7,9\nFNA:0,0,go\n')[0].functions, [{ line: 7, hit: false }])
    assert.deepEqual(readLcov('SF:b\nDA:1,0\nend_of_record\nSF:b\nDA:1,3\n')[0].lines, [{ line: 1, hit: true }], 'one test is enough')
    const branches = judge([{ isNew: true, lines: [], functions: [], branches: file.branches }], { limit: 90, spare: 5 })
    assert.deepEqual(branches.map((r) => r.ok), [true, false, true])
  })

  it('knows the changed lines from the diff', () => {
    const diff = 'diff --git a/x y.ts b/x y.ts\n--- a/x y.ts\t\n+++ b/x y.ts\t\n@@ -3 +3,2 @@ f\n-a\n+b\n+c\n@@ -9,2 +9,0 @@\n-a\n-b\n+++ /dev/null\n'
    assert.deepEqual([...changedLines(diff)].map(([file, lines]) => [file, [...lines]]), [['x y.ts', [3, 4]]])
  })
})
