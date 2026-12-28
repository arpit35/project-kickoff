// The briefs of those who check what others built: the validator of a slice and the tester of a milestone.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { loadPlan } from './lib/plan.mjs'
import { commitAll, file, projectWith, script, writeDocs } from './lib/testing.mjs'
import { renderBrief } from './make-brief.mjs'

const slices = (docs) => file(docs, 'slices.json').slices
const implementer = (root, ...args) => script('make-brief.mjs', root, ...args)
const validator = (root, ...args) => script('make-validator-brief.mjs', root, ...args)
const milestone = (root, ...args) => script('make-milestone-brief.mjs', root, ...args)
const text = (root, path) => readFileSync(join(root, 'research', 'delivery', ...path.split('/')), 'utf8')

test('the validator works from the write set the implementer was given', (t) => {
  const root = projectWith(t)
  const base = commitAll(root)
  assert.match(validator(root, 'S-002', '--base', base).stderr, /render the implementer's brief first/)
  implementer(root, 'S-002', '--write', 'lib/one/**; docs/one.md', '--hot', 'package.json', '--no-touch', 'src/other.ts')
  assert.equal(validator(root, 'S-002', '--base', 'HEAD', '--notes', 'Look at the merge.').status, 0)
  const brief = text(root, 'briefs/S-002-validator.md')
  for (const part of [
    '- `lib/one/**`\n- `docs/one.md`',
    'Hot files you may change: `package.json`',
    'Not yours, another running slice owns them: `src/other.ts`',
    `Base commit: \`${base}\``,
    `git status --porcelain -uall\` and \`git diff --stat ${base}\``,
    '--slice S-002 --check`, once',
    'check-records.mjs --validation S-002',
    'Look at the merge.',
  ])
    assert.ok(brief.includes(part), part)
  assert.ok(!brief.includes('src/s-002'))
  assert.ok(!brief.includes('main flows'))
})

test('the validator is told what lies outside the write set, and what of it the report does not name', (t) => {
  const root = projectWith(t)
  commitAll(root)
  implementer(root, 'S-002', '--no-touch', 'src/other.ts')
  const line = () => /^Changed outside it.*$/m.exec(validator(root, 'S-002', '--stdout').stdout)?.[0]
  writeDocs(root, { 'src/s-002/a.ts': 'mine\n', 'research/PROGRESS.md': 'the coordinator writes here\n', 'research/delivery/briefs/S-003.md': 'and here\n', 'research/delivery/reports/S-002-implementation.md': 'Status: implemented\n' })
  assert.equal(line(), 'Changed outside it: none.')
  writeDocs(root, { 'src/other.ts': 'x\n', 'package.json': '{}\n' })
  assert.match(line(), /^Changed outside it: `package\.json`, `src\/other\.ts`\. Not named in the report: all of these\./)
  writeDocs(root, { 'research/delivery/reports/S-002-implementation.md': 'Status: implemented\n\n`package.json`: a new script.\n' })
  assert.match(line(), /Not named in the report: `src\/other\.ts`\./)
})

test('without --base the validator starts where the implementer did', (t) => {
  const root = projectWith(t)
  const base = commitAll(root)
  implementer(root, 'S-002')
  writeDocs(root, { 'src/team.ts': 'the work\n' })
  commitAll(root)
  const from = (...args) => /Base commit: `(\w+)`/.exec(validator(root, 'S-002', '--stdout', ...args).stdout)?.[1]
  assert.equal(from(), base)
  assert.notEqual(from('--base', 'HEAD'), base, 'a base that is named counts')
  // In a lane the slice begins at its merge, not where its branch began: other slices lie between the two.
  const plan = loadPlan(root)
  const lane = { lane: 1, path: join(root, '.claude', 'worktrees', 'S-002'), branch: 'slice/s-002', baseCommit: base, ports: {} }
  writeDocs(root, { 'research/delivery/briefs/S-002.md': renderBrief(plan.slices[1], plan, {}, lane) })
  assert.match(validator(root, 'S-002').stderr, /briefs\/S-002\.md does not name the commit.*add --base.*git rev-parse HEAD\^1/)
})

test('a base that git does not know is refused, because the validator would then see no change at all', (t) => {
  const root = projectWith(t)
  implementer(root, 'S-002')
  assert.match(validator(root, 'S-002', '--base', 'abc1234').stderr, /git knows no commit "abc1234"/)
  commitAll(root)
  for (const base of ['abc1234', '--all', 'no-such-branch']) {
    const { status, stderr } = validator(root, 'S-002', `--base=${base}`)
    assert.equal(status, 2)
    assert.match(stderr, /git knows no commit/)
  }
  assert.equal(validator(root, 'S-002').status, 2)
  assert.ok(!existsSync(join(root, 'research', 'delivery', 'briefs', 'S-002-validator.md')))
})

test('the validator is not asked about files that a commit of somebody else changed', (t) => {
  const root = projectWith(t)
  const base = commitAll(root)
  implementer(root, 'S-002')
  const git = (...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: root, stdio: 'pipe' })
  const commit = (path, message) => {
    writeDocs(root, { [path]: `${message}\n` })
    git('add', path)
    git('commit', '-q', '-m', message)
  }
  commit('docs/adr/0002.md', 'docs: another choice')
  commit('lib/a.ts', 'feat(lib): S-002 the slice; validation pending')
  commit('lib/b.ts', 'chore: a rename')
  writeDocs(root, { 'lib/b.ts': 'changed again and not committed\n' })
  const line = /^Changed outside it.*$/m.exec(validator(root, 'S-002', '--base', base, '--stdout').stdout)[0]
  assert.match(line, /^Changed outside it: `lib\/a\.ts`, `lib\/b\.ts`\. .*Not this slice's, by their commits: `docs\/adr\/0002\.md`\.$/)
})

test('the validator of a slice from a lane hears which files both sides changed', (t) => {
  const root = projectWith(t)
  const start = commitAll(root)
  const git = (...args) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim()
  const commit = (files, message) => {
    writeDocs(root, files)
    git('add', ...Object.keys(files))
    git('commit', '-q', '-m', message)
    return git('rev-parse', 'HEAD')
  }
  const base = commit({ 'src/s-002/a.ts': 'validated\n', 'src/s-001/b.ts': 'validated\n' }, 'feat: S-001 validated')
  commit({ 'src/s-002/a.ts': 'both\n', 'src/s-002/c.ts': 'mine\n' }, 'feat: S-002; validation pending')
  const plan = loadPlan(root)
  const lane = { lane: 1, path: join(root, '.claude', 'worktrees', 'S-002'), branch: 'slice/s-002', baseCommit: start, ports: {} }
  writeDocs(root, { 'research/delivery/briefs/S-002.md': renderBrief(plan.slices[1], plan, {}, lane) })
  const { stdout } = validator(root, 'S-002', '--base', base, '--stdout')
  assert.match(stdout, /Changed on both sides while this slice was built: `src\/s-002\/a\.ts`\. See that the merge lost nothing of either\./)
})

test('the milestone brief holds its scenarios, and the wide browser run only where there are browsers', (t) => {
  const plain = milestone(projectWith(t), 'M1', '--stdout')
  assert.equal(plain.status, 0)
  assert.match(plain.stdout, /### M1-1 It runs/)
  assert.match(plain.stdout, /verify\.mjs --slice M1 --full`/)
  assert.match(plain.stdout, /its last milestone/)
  assert.doesNotMatch(plain.stdout, /browser/i)
  assert.match(plain.stderr, /not validated yet: S-002 \(planned\), S-003 \(planned\)/)

  assert.match(plain.stdout, /tests against a running local stack/, 'nobody has said that there is no server')
  const tool = projectWith(t, (docs) => (docs['research/kickoff.json'] = { parts: [] }))
  assert.doesNotMatch(milestone(tool, 'M1', '--stdout').stdout, /local stack/)

  const web = projectWith(t, (docs) => (file(docs, 'milestones.json').milestones[1].matrix.browsers = ['chromium', 'webkit']))
  assert.match(milestone(web, 'M1', '--stdout').stdout, /4\. \*\*The wide run\*\*: every browser test in the browsers of the matrix that the full run left out/)
})

test('the milestone brief says what ran before it, and proves all repaired tests together at the end', (t) => {
  const brief = (verify) =>
    milestone(projectWith(t, (docs) => (docs['research/delivery/delivery.config.json'] = { ...docs['research/delivery/delivery.config.json'], verify })), 'M1', '--stdout').stdout
  const plain = brief({})
  assert.match(plain, /No slice ran a whole suite, only the tests known to use what it changed: a break in an unexpected place is found here\. So expect red tests/)
  assert.doesNotMatch(plain, /checkpoint/, 'a project has none until it turns them on')
  assert.match(brief({ sliceTests: 'own', checkpointEvery: 5 }), /The slices ran their own tests only, and since the last checkpoint nobody ran the others: a break/)
  assert.match(brief({ proofRuns: 7 }), /\*\*After a fix\*\*[^\n]*\n\d+\. \*\*Proofs, once, when the last repair is in\*\*: .*7 runs each: `node research\/delivery\/tools\/prove\.mjs --slice M1 --waiting /)
})

test('the milestone brief says what its matrix leaves out, and why', (t) => {
  const root = projectWith(t, (docs) => (file(docs, 'milestones.json').milestones[1].matrix.leftOut = [{ what: 'macos', why: 'it runs on a till' }]))
  assert.match(milestone(root, 'M1', '--stdout').stdout, /- Left out: macos, because it runs on a till/)
})

test('the milestone brief leaves out slices that were rejected or dropped, and paths another path covers', (t) => {
  const root = projectWith(t, (docs) => {
    Object.assign(slices(docs)[1], { status: 'validated', writeSet: ['src/**', 'src/one/a.ts', 'docs/a.md'] })
    slices(docs)[2].status = 'rejected'
  })
  const { stdout, stderr } = milestone(root, 'M1', '--stdout')
  assert.equal(stderr, '')
  assert.match(stdout, /Not part of it: S-003 \(rejected\)/)
  assert.doesNotMatch(stdout, /\| S-003 \|/)
  assert.match(stdout, /- `src\/\*\*`\n- `docs\/a\.md`/)
  assert.doesNotMatch(stdout, /src\/one/)
})
