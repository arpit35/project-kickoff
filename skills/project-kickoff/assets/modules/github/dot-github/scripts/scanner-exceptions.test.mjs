import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { main, problemsOf } from './scanner-exceptions.mjs'
import { capture, ownConfig, tempRepo } from './testing.mjs'
import { parseYaml } from './workflow-yaml.mjs'

const now = new Date('2030-01-10T12:00:00Z')
const entry = ({
  id = 'CVE-2030-0001',
  statement = 'Not reachable: we never parse XML. Agreed with the owner.',
  until = '2030-02-01',
} = {}) =>
  [
    'vulnerabilities:',
    `  - id: ${id}`,
    statement && `    statement: '${statement}'`,
    until && `    expired_at: ${until}`,
  ]
    .filter(Boolean)
    .join('\n')
const problems = (text) => problemsOf(parseYaml(text), now)

describe('an accepted finding', () => {
  it('passes with an id, a reason and a date within ninety days', () => {
    assert.deepEqual(problems(entry()), [])
  })

  it('fails without a reason or without an end', () => {
    assert.match(problems(entry({ statement: '' }))[0], /needs a statement/)
    assert.match(problems(entry({ statement: 'ok' }))[0], /needs a statement/)
    assert.match(problems(entry({ until: '' }))[0], /needs expired_at/)
  })

  it('fails once it has expired, and when its end is too far away', () => {
    assert.match(problems(entry({ until: '2030-01-09' }))[0], /expired on 2030-01-09/)
    assert.match(problems(entry({ until: '2031-01-09' }))[0], /more than 90 days/)
  })

  it('fails when the kind holds no list, because then no entry was looked at', () => {
    assert.deepEqual(problems('vulnerabilities:\n  id: CVE-2030-0001\n'), ['vulnerabilities: is not a list of entries'])
  })

  it('fails under a kind that the scanner does not read, because it would accept nothing', () => {
    assert.match(problems(entry().replace('vulnerabilities', 'vulns'))[0], /vulns: is not one of/)
  })
})

describe('the command', () => {
  const file = '.github/scanners/trivyignore.yaml'

  it('passes an empty list, a file with comments only, and a repository without the file', async () => {
    for (const files of [{ [file]: 'vulnerabilities: []\n' }, { [file]: '# none\n' }, {}]) {
      assert.equal((await capture(() => main([], { root: tempRepo(files), now }))).code, 0)
    }
  })

  it('takes the longest time from the settings', async () => {
    const config = { ...JSON.parse(ownConfig()), security: { exceptionDays: 10 } }
    const root = tempRepo({ [file]: entry(), '.github/ci.config.json': JSON.stringify(config) })
    const { code, err } = await capture(() => main([], { root, now }))
    assert.equal(code, 1)
    assert.match(err, /more than 10 days/)
  })

  it('exits 1 on a bad entry and on a file it cannot read', async () => {
    for (const text of [entry({ until: '' }), 'vulnerabilities: &x []\n']) {
      const { code, err } = await capture(() => main([], { root: tempRepo({ [file]: text }), now }))
      assert.equal(code, 1)
      assert.match(err, /^\.github\/scanners\/trivyignore\.yaml: /)
    }
  })
})
