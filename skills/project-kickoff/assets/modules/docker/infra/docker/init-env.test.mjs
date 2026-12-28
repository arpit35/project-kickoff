import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, describe, it } from 'node:test'

import { examplesOf, merge, valuesOf } from './common.mjs'
import { main } from './init-env.mjs'

const made = []
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })))
function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'init-env-'))
  made.push(root)
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}
/** Runs main with the console held back: `[exit code, everything it printed]`. */
function quiet(root) {
  const { log, error } = console
  const lines = []
  console.log = console.error = (line) => lines.push(line)
  try {
    return [main(root), lines.join('\n')]
  } finally {
    Object.assign(console, { log, error })
  }
}

const EXAMPLE = '# A header.\n\n# For the database.\nDB_PASSWORD=CHANGE_ME\n# DB_PORT=5432\n\nREGION=here\n'

describe('the new .env', () => {
  it('has a different random value for every secret, and the other defaults as they are', () => {
    const { text, secrets } = merge('', [`${EXAMPLE}CACHE_PASSWORD=CHANGE_ME\n`])
    const [, db] = /^DB_PASSWORD=([0-9a-f]{64})$/m.exec(text)
    const [, cache] = /^CACHE_PASSWORD=([0-9a-f]{64})$/m.exec(text)
    assert.notEqual(db, cache)
    assert.match(text, /^# For the database\.\nDB_PASSWORD=/m)
    assert.match(text, /^REGION=here$/m)
    assert.deepEqual(secrets, ['DB_PASSWORD', 'CACHE_PASSWORD'])
  })

  it('keeps every value and every line that is there, and adds only what is missing', () => {
    const mine = '# mine\nREGION=there\nDB_PASSWORD=chosen\nOTHER=1\n'
    const { text, added } = merge(mine, [EXAMPLE, 'NEW=2\nREGION=elsewhere\n'])
    assert.equal(text, `${mine}NEW=2\n`)
    assert.deepEqual(added, ['NEW'])
  })

  it('replaces a placeholder that was copied by hand', () => {
    assert.equal(merge('DB_PASSWORD=CHANGE_ME\n', [EXAMPLE], () => 'r').text, 'DB_PASSWORD=r\nREGION=here\n')
  })
})

describe('the command', () => {
  it('reads the root and the parts that are not merged into it yet', () => {
    const root = repo({
      '.env.example': '',
      'infra/b/env.example': '',
      'infra/a/env.example': '',
      'infra/a/x.env.example': '',
    })
    assert.deepEqual(examplesOf(root), [
      join(root, '.env.example'),
      join(root, 'infra', 'a', 'env.example'),
      join(root, 'infra', 'b', 'env.example'),
    ])
  })

  it('writes the file, never prints a secret, and changes nothing the second time', () => {
    const root = repo({ '.env.example': EXAMPLE })
    const [code, said] = quiet(root)
    assert.equal(code, 0)
    const text = readFileSync(join(root, '.env'), 'utf8')
    assert.ok(!said.includes(/DB_PASSWORD=(.*)/.exec(text)[1]))
    assert.deepEqual(quiet(root), [0, 'init-env: .env has every variable already'])
    assert.equal(readFileSync(join(root, '.env'), 'utf8'), text)
  })

  it('replaces the file as a whole, and lets only this user read it, also when it was there before', () => {
    const root = repo({ '.env.example': EXAMPLE, '.env': 'REGION=there\n' })
    assert.equal(quiet(root)[0], 0)
    assert.deepEqual(readdirSync(root).sort(), ['.env', '.env.example'])
    if (process.platform !== 'win32') assert.equal(statSync(join(root, '.env')).mode & 0o777, 0o600)
  })

  it('refuses a link, whose target may be the settings of somebody else', (t) => {
    const root = repo({ '.env.example': EXAMPLE, 'elsewhere/.env': 'REGION=there\n' })
    try {
      symlinkSync(join(root, 'elsewhere', '.env'), join(root, '.env'))
    } catch {
      t.skip('this user may not make links')
      return
    }
    assert.equal(quiet(root)[0], 2)
    assert.equal(readFileSync(join(root, 'elsewhere', '.env'), 'utf8'), 'REGION=there\n')
  })

  it('works when the project is reached through a link', () => {
    const root = repo({ 'project/.env.example': EXAMPLE, 'project/infra/docker/x': '' })
    const script = join('infra', 'docker', 'init-env.mjs')
    for (const name of ['common.mjs', 'init-env.mjs'])
      copyFileSync(fileURLToPath(new URL(name, import.meta.url)), join(root, 'project', 'infra', 'docker', name))
    symlinkSync(join(root, 'project'), join(root, 'link'), 'junction')
    const { status, stdout } = spawnSync(process.execPath, [join(root, 'link', script)], { encoding: 'utf8' })
    assert.equal(status, 0)
    assert.match(stdout, /2 variables added/)
    assert.ok(existsSync(join(root, 'project', '.env')))
  })

  it('refuses while git would commit the file', () => {
    const root = repo({ '.env.example': EXAMPLE })
    spawnSync('git', ['init', '--quiet', root])
    assert.equal(quiet(root)[0], 2)
    writeFileSync(join(root, '.gitignore'), '.env\n')
    assert.equal(quiet(root)[0], 0)
  })
})

it('reads values as Compose does: without quotes, and without a comment behind them', () => {
  const text = [
    'A=one',
    'B="two # words"',
    "C='three'",
    'D=four # a comment',
    'E=',
    '# F=off',
    'G=a#b',
    'H = five',
  ].join('\r\n')
  assert.deepEqual(valuesOf(text), { A: 'one', B: 'two # words', C: 'three', D: 'four', E: '', G: 'a#b', H: 'five' })
})
