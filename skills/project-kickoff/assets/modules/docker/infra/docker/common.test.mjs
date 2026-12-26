import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, describe, it } from 'node:test'

import { complaint, finish, optionsOf, settingsOf, startProgram } from './common.mjs'

const root = mkdtempSync(join(tmpdir(), 'stack-common-'))
after(() => rmSync(root, { recursive: true, force: true }))
writeFileSync(join(root, 'secret'), 'from the file\n')
writeFileSync(join(root, '.env'), 'WRITTEN=from .env\nBOTH=from .env\n')

describe('settings', () => {
  const file = join(root, 'secret')

  it('come from the environment, then a mounted file, then .env, then the default', () => {
    const { get } = settingsOf({
      root,
      env: { BOTH: 'from the environment', BOTH_FILE: file, WRITTEN_FILE: file, EMPTY: '' },
    })
    assert.deepEqual(
      [get('BOTH'), get('WRITTEN'), get('EMPTY', 'default'), get('NONE')],
      ['from the environment', 'from the file', 'default', ''],
    )
    assert.equal(settingsOf({ root, env: {} }).get('WRITTEN'), 'from .env')
  })

  it('refuse a file that cannot be read, instead of going on without the secret', () => {
    assert.throws(
      () => settingsOf({ root, env: { KEY_FILE: join(root, 'none') } }).get('KEY', 'default'),
      /KEY_FILE names a file that cannot be read \(ENOENT\)/,
    )
  })

  it('take a secret out of a text wherever it stands', () => {
    const { get, secret, hide } = settingsOf({ root, env: { KEY: 'abc123', NAME: 'app' } })
    assert.equal(secret('KEY') + get('NAME'), 'abc123app')
    assert.equal(hide('app: abc123 was refused, abc123'), 'app: *** was refused, ***')
  })
})

describe('a program', () => {
  it('gets its input, and gives its words and its status', async () => {
    const code =
      "process.stdin.on('data', (text) => { console.log(`${text} ${process.env.MORE}`); console.error('a word'); process.exitCode = 3 })"
    const end = await finish(
      startProgram(process.execPath, ['-e', code], { env: { MORE: 'more' }, cwd: root }),
      'input',
    )
    assert.deepEqual([end.status, end.stdout], [3, 'input more'])
    assert.equal(complaint(end), 'a word (exit 3)')
  })

  it('that is not installed is a result and no crash', async () => {
    const end = await finish(startProgram('no-such-program-here', [], { cwd: root }), 'input')
    assert.equal(end.status, null)
    assert.match(complaint(end), /no-such-program-here is not installed/)
  })
})

it('refuses an option it does not know as a wrong use', () => {
  assert.throws(
    () => optionsOf(['--tset'], { test: { type: 'boolean' } }),
    (error) => error.code === 2 && /'--tset'.*see --help/.test(error.message),
  )
})
