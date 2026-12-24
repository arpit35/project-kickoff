import assert from 'node:assert/strict'
import { it } from 'node:test'

import { makeRepo } from './lib/testing.mjs'

it('finds what a merge left behind, in new files too, and takes no heading for it', async () => {
  const half = `a\n${'<'.repeat(7)} HEAD\nb\n${'='.repeat(7)}\nc\n${'>'.repeat(7)} other\n`
  const repo = makeRepo({ files: { 'old.txt': half, 'src/a.txt': 'a\n' }, config: {} })
  try {
    const check = (base = 'HEAD') => repo.run('conflict-markers', ['--base', base])
    repo.write('docs/title.md', `Title\n${'='.repeat(7)}\n`)
    assert.equal((await check()).code, 0, 'what was there before is not of this slice')
    repo.write('src/a.txt', half)
    repo.write('new.txt', half)
    const r = await check()
    assert.equal(r.code, 1)
    assert.deepEqual(r.out.trim().split('\n').slice(0, 2), ['error: new.txt:2 and new.txt:6 have the marks of an unfinished merge', 'error: src/a.txt:2 and src/a.txt:6 have the marks of an unfinished merge'])
    assert.match((await check(repo.git('hash-object', '-t', 'tree', '--stdin'))).out, /old\.txt:2/)
    assert.match((await check('nope')).err, /git diff failed/)
    assert.equal((await repo.run('conflict-markers', [])).code, 2)
  } finally {
    repo.remove()
  }
})
