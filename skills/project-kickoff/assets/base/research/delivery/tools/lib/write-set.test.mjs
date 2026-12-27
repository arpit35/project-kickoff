import assert from 'node:assert/strict'
import { test } from 'node:test'

import { outsideWriteSet, writeSetIn } from './write-set.mjs'

test('the write set is what the brief allows, with the paths that were added to it, and not what it calls another slice’s', () => {
  const brief = '# Brief\n\n## Write set\n\nYou may write:\n\n- `src/a/**`\n- `lib/b.ts` (added: its type is there)\n\nNot yours, another running slice owns them: `src/c.ts`.\n\n## Tests\n\n`src/d.ts`\n'
  assert.deepEqual(writeSetIn(brief), ['src/a/**', 'lib/b.ts'])
})

test('a report names a file by its path, its folder or a pattern', () => {
  const changed = ['src/a/one.ts', 'docs/guide/start.md', 'docs/guide/more/end.md', 'web/en.json', 'web/de.json', 'web/fr.json', 'package.json']
  const left = (report) => outsideWriteSet(changed, { writeSet: ['src/a/**'], report }).unexplained
  assert.equal(left('').length, 6)
  assert.deepEqual(left('Outside: `docs/guide/` (the new page), `web/{en,de}.json` and package.json.'), ['web/fr.json'])
  assert.deepEqual(left('`docs/**`, `web/*.json`, `package.json`'), [])
  assert.deepEqual(left('`docs/guide/*`').includes('docs/guide/more/end.md'), true, 'one star is one level')
})

test('a word or a pattern that means everything names nothing', () => {
  const report = 'Run `docs`, then `**`, `*`, `{ "a": 1 }`, `{broken/`, `**/*.md` and docs/ in the `web` folder.'
  assert.deepEqual(outsideWriteSet(['docs/a.md', 'web/b.ts'], { writeSet: ['src/**'], report }).unexplained, ['docs/a.md', 'web/b.ts'])
})
