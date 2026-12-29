import assert from 'node:assert/strict'
import { join } from 'node:path'
import { after, before, beforeEach, describe, it } from 'node:test'

import { startInTerminal } from './lib/testing-terminal.mjs'
import { makeRepo, until } from './lib/testing.mjs'

const FILES = { 'web/src/api/client.ts': 'one\r\ntwo\r\n', 'web/src/api/old.ts': 'gone\n', 'web/src/app.ts': 'app\n', 'web/src/api/by-hand.ts': 'mine\n' }
/** Writes the files that .fake/writes.json names, null for one to delete, then waits or fails when told to. */
const GENERATOR = `import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
const { files, fail, hold } = JSON.parse(readFileSync(new URL('.fake/writes.json', import.meta.url), 'utf8'))
for (const [path, text] of Object.entries(files)) {
  const file = new URL(path, import.meta.url)
  if (text === null) rmSync(file)
  else writeFileSync(file, text)
}
if (hold) { writeFileSync(new URL('.fake/holds', import.meta.url), ''); setTimeout(() => {}, 600000) }
process.exitCode = fail ?? 0
`
let repo
before(() => (repo = makeRepo({ files: { ...FILES, 'gen.mjs': GENERATOR }, config: {} })))
after(() => repo.remove())
beforeEach(() => repo.git('checkout', '-q', '--', '.'))
const ARGS = ['--writes', 'web/src/api/*.ts', '--writes', '!web/src/api/by-hand.ts', '--keep', '.fake/new', '--', 'node', 'gen.mjs']
const check = (files, more) => {
  repo.write('.fake/writes.json', { files, ...more })
  return repo.run('generated', ARGS)
}
const unchanged = () => {
  assert.equal(repo.git('status', '--porcelain'), '')
  for (const [path, text] of Object.entries(FILES)) assert.equal(repo.read(path), text, path)
}
const SAME = { 'web/src/api/client.ts': 'one\ntwo\n' }

describe('generated files', () => {
  it('are fine when the generator writes the same text, whatever its line endings, and stay as they were', async () => {
    const r = await check(SAME)
    assert.equal(r.code, 0, r.out + r.err)
    assert.match(r.out, /2 file\(s\) are what the generator writes/)
    unchanged()
  })

  it('are named when they are stale, missing or left over; the new text is kept beside, and the tree is as before', async () => {
    const r = await check({ 'web/src/api/client.ts': 'one\nthree\n', 'web/src/api/new.ts': 'new\n', 'web/src/api/old.ts': null })
    assert.equal(r.code, 1)
    assert.match(r.out, /client\.ts is stale[\s\S]*old\.ts is no longer generated: delete it[\s\S]*new\.ts is missing[\s\S]*run node gen\.mjs in the root and read the difference; the new text is in \.fake\/new/)
    assert.equal(repo.read('.fake/new/web/src/api/client.ts'), 'one\nthree\n')
    unchanged()
    assert.equal(repo.has('web/src/api/new.ts'), false)
  })

  it('keep what the slice has not committed yet', async () => {
    repo.write('web/src/api/client.ts', 'one\ntwo\nnot committed\n')
    const r = await check({ 'web/src/api/client.ts': 'one\ntwo\nnot committed\n' })
    assert.equal(r.code, 0, r.out)
    assert.equal((await check(SAME)).code, 1)
    assert.equal(repo.read('web/src/api/client.ts'), 'one\ntwo\nnot committed\n')
  })

  it('are not all when the generator also changes a file that nobody named', async () => {
    const r = await check({ ...SAME, 'web/src/app.ts': 'changed\n' })
    assert.equal(r.code, 1)
    assert.match(r.out, /it also changed web\/src\/app\.ts, which no --writes names/)
  })

  it('come back when the generator fails', async () => {
    const failed = await check({ 'web/src/api/client.ts': 'half\n' }, { fail: 3 })
    assert.equal(failed.code, 1)
    assert.match(failed.out, /the generator failed \(3\): node gen\.mjs/)
    unchanged()
  })

  it('come back after Ctrl+C, which ends the generator in the same moment', async () => {
    repo.write('.fake/writes.json', { files: { 'web/src/api/client.ts': 'half\n' }, hold: true })
    const check = startInTerminal(join(repo.root, 'research/delivery/tools/generated.mjs'), ARGS, { cwd: repo.root })
    await until(() => repo.has('.fake/holds'), 'the generator')
    check.press()
    check.end()
    assert.equal((await check.ended).code, 4)
    unchanged()
  })

  it('are never fine because nobody looked', async () => {
    repo.write('.fake/writes.json', { files: {} })
    const none = await repo.run('generated', ['--writes', 'web/api/*.ts', '--', 'node', 'gen.mjs'])
    assert.equal(none.code, 2)
    assert.match(none.err, /no file matches web\/api\/\*\.ts, and the generator wrote none/)
    for (const args of [['--writes', 'web/**'], ['--', 'node', 'gen.mjs'], ['--write', 'x', '--', 'node']]) assert.equal((await repo.run('generated', args)).code, 2, args.join(' '))
  })
})
