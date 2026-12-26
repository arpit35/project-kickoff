import assert from 'node:assert/strict'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { loadPlan } from './lib/plan.mjs'
import { commitAll, file, ledger, make, projectWith, script, writeDocs } from './lib/testing.mjs'
import { renderBrief } from './make-brief.mjs'

const slices = (docs) => file(docs, 'slices.json').slices
const features = (docs) => file(docs, 'features/ONE.json').features
const implementer = (root, ...args) => script('make-brief.mjs', root, ...args)
const validator = (root, ...args) => script('make-validator-brief.mjs', root, ...args)
const milestone = (root, ...args) => script('make-milestone-brief.mjs', root, ...args)
const text = (root, path) => readFileSync(join(root, 'research', 'delivery', ...path.split('/')), 'utf8')

test('the implementer gets the features, their criteria, the decisions, the write set and the rules', (t) => {
  const root = projectWith(t)
  const { status, stdout } = implementer(root, 'S-002')
  assert.equal(status, 0)
  assert.equal(stdout.trim(), 'research/delivery/briefs/S-002.md')
  const brief = text(root, 'briefs/S-002.md')
  for (const part of [
    '# Brief: S-002 Slice S-002',
    '### 1. ONE-01 Feature ONE-01',
    '- **ONE-01 #2** Given four, when five, then six.',
    '**D01 Where data lives.** Where does the data live? Apply: A file.',
    '- `src/s-002/**`',
    'verify.mjs --slice S-002 --own --tests <files>',
    'check-records.mjs --implementation S-002',
    '### Rules\n\nNo git command that changes state.',
  ])
    assert.ok(brief.includes(part), part)
  assert.ok(!brief.includes('For the renderer'), 'the comment of the digest stays out')
})

test('no brief carries a figure of size or time: an agent that sees one works to fill it', (t) => {
  const root = projectWith(t)
  implementer(root, 'S-002')
  commitAll(root)
  validator(root, 'S-002', '--base', 'HEAD')
  milestone(root, 'M1')
  for (const path of ['briefs/S-002.md', 'briefs/S-002-validator.md', 'milestones/M1/brief.md'])
    assert.doesNotMatch(text(root, path), /\btokens?\b|\bhours?\b|linesWritten|\b400\b/i, path)
})

test('an answer such as "yes, do that" does not hide what was decided', (t) => {
  const brief = (status, ownerAnswer) =>
    implementer(
      projectWith(t, (docs) => Object.assign(file(docs, 'decisions.json').decisions[0], { status, ownerAnswer, date: '2030-01-31' })),
      'S-002',
      '--stdout',
    ).stdout
  assert.match(brief('approved', 'Yes, do that.'), /Apply: A file\. The owner agreed: "Yes, do that\."/)
  assert.match(brief('overridden', 'A database.'), /Apply: A database\.\n/)
})

test('a question nobody answered holds the brief back', (t) => {
  const asks = (question) => projectWith(t, (docs) => (features(docs)[0].openQuestions = [question]))
  const root = asks('How long may a name be?')
  const refused = implementer(root, 'S-002')
  assert.equal(refused.status, 2)
  assert.match(refused.stderr, /ONE-01 #1: How long may a name be\?/)
  assert.ok(!existsSync(join(root, 'research', 'delivery', 'briefs', 'S-002.md')))

  assert.match(implementer(root, 'S-002', '--open', 'ONE-01 #1: 80 letters', '--stdout').stdout, /How long may a name be\? Answered: 80 letters/)
  assert.equal(implementer(root, 'S-002', '--open', '80 letters').status, 2)
  assert.match(implementer(root, 'S-002', '--open', 'ONE-01 #2: 80').stderr, /this slice has no such question/)
  assert.equal(implementer(asks('How long may a name be? Answered: 80 letters.'), 'S-002').status, 0)
})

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
    '--check --specs <files>',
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
  writeDocs(root, { 'src/s-002/a.ts': 'mine\n', 'research/PROGRESS.md': 'the coordinator writes here\n', 'research/delivery/reports/S-002-implementation.md': 'Status: implemented\n' })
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

test('a brief somebody changed by hand is not written over without --force', (t) => {
  const root = projectWith(t)
  implementer(root, 'S-002')
  assert.equal(implementer(root, 'S-002', '--notes', 'Again.').status, 0)
  const path = join(root, 'research', 'delivery', 'briefs', 'S-002.md')
  writeFileSync(path, readFileSync(path, 'utf8').replaceAll('\n- ', '\n*   '))
  assert.equal(implementer(root, 'S-002').status, 0, 'what a formatter does is no change')
  appendFileSync(path, '\nMind the old export.\n')
  const refused = implementer(root, 'S-002')
  assert.equal(refused.status, 2)
  assert.match(refused.stderr, /briefs\/S-002\.md was changed by hand.*--force/)
  assert.match(text(root, 'briefs/S-002.md'), /Mind the old export/)
  assert.equal(implementer(root, 'S-002', '--stdout').status, 0)
  assert.equal(implementer(root, 'S-002', '--force').status, 0)
  assert.doesNotMatch(text(root, 'briefs/S-002.md'), /Mind the old export/)
})

test('no brief is written before the owner has opened the gates of the kickoff', (t) => {
  const root = projectWith(t, (docs) => (docs['research/PROGRESS.md'] = ledger('done', 'GATE')))
  const refused = implementer(root, 'S-002')
  assert.equal(refused.status, 2)
  assert.match(refused.stderr, /GATE "Plan" in research\/PROGRESS\.md is not open/)
  const preview = implementer(root, 'S-002', '--stdout')
  assert.equal(preview.status, 0)
  assert.match(preview.stderr, /GATE "Plan"/)
  writeDocs(root, { 'research/PROGRESS.md': ledger('done', 'done') })
  assert.equal(implementer(root, 'S-002').status, 0)
})

test('no brief of a later release is written before the gate of the last one is open', (t) => {
  const HEAD = '| ID | Step | Status | Depends on | Agent ID | Output |\n| --- | --- | --- | --- | --- | --- |\n'
  const root = projectWith(t, (docs) => (docs['research/PROGRESS.md'] = `${ledger('done', 'done')}\n${HEAD}| GATE | Release | GATE | M0 e2e | owner | — |\n`))
  assert.match(implementer(root, 'S-002').stderr, /GATE "Release" in research\/PROGRESS\.md is not open/)
  assert.equal(implementer(root, 'S-001').status, 0, 'a fix in the same release')
})

test('words in angle brackets are shown as written, and not taken for HTML', (t) => {
  const root = projectWith(t, (docs) => (features(docs)[0].what = 'Run <tool> or `<tool> --all` with a < b.'))
  assert.match(implementer(root, 'S-002', '--stdout').stdout, /Run \\<tool> or `<tool> --all` with a < b\./)
})

test('a slice that changes shared code is checked with the main flows, once there are some', (t) => {
  const root = projectWith(t, (docs) => {
    docs['research/delivery/steps/web.json'] = { mainFlows: ['e2e/main.spec.ts'] }
    docs['research/delivery/steps/web.ci.json'] = { checks: [] }
  })
  implementer(root, 'S-001')
  commitAll(root)
  const brief = () => validator(root, 'S-001', '--base', 'HEAD', '--stdout').stdout
  assert.match(brief(), /the check adds the \*\*main flows\*\*/)
  writeDocs(root, { 'research/delivery/steps/web.json': { mainFlows: [] } })
  assert.doesNotMatch(brief(), /adds the \*\*main flows/, 'the brief promises nothing that will not happen')
  assert.match(brief(), /no main flows are named yet.*--specs/)
})

test('a brief names only those records that every slice adds to which are there', (t) => {
  const root = projectWith(t)
  const brief = () => implementer(root, 'S-002', '--stdout').stdout
  assert.doesNotMatch(brief(), /Records every slice adds to|CHANGELOG/)
  writeDocs(root, { 'CHANGELOG.md': '# Changelog\n' })
  assert.match(brief(), /Records every slice adds to where they apply: `CHANGELOG\.md`\.\n/)
})

test('a follow-up reaches the slice or the milestone it lands in', (t) => {
  const root = projectWith(t, (docs) => {
    docs['research/delivery/followups.md'] += '| The label is cut off | S-001 validate | S-002 |\n| Old exports open again | M0 e2e | M1 |\n'
  })
  assert.match(implementer(root, 'S-002').status === 0 ? text(root, 'briefs/S-002.md') : '', /The label is cut off/)
  commitAll(root)
  assert.match(validator(root, 'S-002', '--base', 'HEAD', '--stdout').stdout, /The label is cut off/)
  assert.match(milestone(root, 'M1', '--stdout').stdout, /Old exports open again/)
})

test('criteria proven by another slice are named, so that nobody builds them twice', (t) => {
  const root = projectWith(t, (docs) => {
    slices(docs)[1].acceptance = ['ONE-01 #1']
    Object.assign(slices(docs)[2], { featureIds: ['ONE-01', 'ONE-02'], acceptance: ['ONE-01 #2'] })
    file(docs, 'slices.json').featureSplits = [{ featureId: 'ONE-01', sliceIds: ['S-002', 'S-003'], reason: 'Late half.' }]
  })
  const { stdout } = implementer(root, 'S-002', '--stdout')
  assert.match(stdout, /Proven elsewhere, do not build these here: ONE-01 #2 \(S-003\)/)
  assert.doesNotMatch(stdout, /\*\*ONE-01 #2\*\*/)
})

test('an agent in a worktree learns its folder, its branch and its ports, and leaves the ledger alone', (t) => {
  const plan = loadPlan(projectWith(t))
  const lane = {
    id: 'S-002',
    lane: 1,
    branch: 'slice/s-002',
    path: join(plan.root, '.claude', 'worktrees', 'S-002'),
    baseCommit: 'abc1234',
    ports: { WEB_PORT: 5273 },
    composeProject: 'sample-s-002',
  }
  const brief = renderBrief(plan.slices[1], plan, {}, lane)
  for (const part of [
    'Folder: `.claude/worktrees/S-002`',
    'Worktree: .claude/worktrees/S-002\n',
    'Branch: `slice/s-002`',
    'WEB_PORT=5273 COMPOSE_PROJECT_NAME=sample-s-002',
    'Status: implemented | blocked: <reason>',
    'Leave the ledger alone',
  ])
    assert.ok(brief.includes(part), part)
  const without = () => renderBrief(plan.slices[1], plan, {}, { ...lane, ports: {} })
  assert.doesNotMatch(without(), /COMPOSE_PROJECT_NAME|container/, 'a project without a server has no such settings')
  writeDocs(plan.root, { 'compose.yaml': 'services: {}\n' })
  assert.match(without(), /`COMPOSE_PROJECT_NAME=sample-s-002`/)
  assert.ok(!brief.includes(plan.root.replaceAll('\\', '/')), 'briefs are committed, so they hold no path of this machine')
  assert.ok(!renderBrief(plan.slices[1], plan).includes('worktree'))
})

test('a user interface sends its agent to the rules of its own part', (t) => {
  const root = projectWith(t, (docs) => {
    Object.assign(slices(docs)[1], { uiTooling: 'site', writeSet: ['landing/**'] })
    Object.assign(docs['research/delivery/delivery.config.json'], {
      plan: { folders: { app: 'web', site: 'landing', phone: 'mobile' } },
      uiSkills: { site: 'a-page-skill' },
    })
  })
  const { stdout } = implementer(root, 'S-002', '--stdout')
  assert.match(stdout, /UI in `landing\/`\. Its design skill is `a-page-skill`; `landing\/CLAUDE\.md` names/)
  assert.match(stdout, /`web\/` and `mobile\/` have rules of their own/)

  const single = projectWith(t, (docs) => {
    slices(docs)[1].uiTooling = 'app'
    docs['research/delivery/delivery.config.json'].plan = { folders: { app: '.' } }
  })
  const alone = implementer(single, 'S-002', '--stdout').stdout
  assert.match(alone, /This slice has UI\. `CLAUDE\.md` names/)
  assert.doesNotMatch(alone, /rules of their own/)
})

test('the design record of a part speaks to whoever builds or validates there, and only when it is filled in', (t) => {
  const record = (builder, checker) =>
    `# Design\n\n## Notes for a brief\n\nFor every slice.\n\n**For the one who builds:** ${builder}\n\n**For the validator:** ${checker}\n\n## Never\n\nStock photos.\n`
  const root = projectWith(t, (docs) => {
    slices(docs)[1].uiTooling = 'site'
    slices(docs)[2].uiTooling = 'app'
    docs['docs/design/site.md'] = record('The words stand.\n\n**For phones:** one column.', 'Look at the phone.')
  })
  implementer(root, 'S-002')
  commitAll(root)
  const [builder, checker] = [text(root, 'briefs/S-002.md'), validator(root, 'S-002', '--base', 'HEAD', '--stdout').stdout]
  assert.match(builder, /From the design record, `docs\/design\/site\.md`:\n\nThe words stand\.\n\n\*\*For phones:\*\* one column\.\n\n## /)
  assert.match(checker, /## User interface\n\nFrom the design record.*\n\nLook at the phone\.\n\n## /)
  assert.doesNotMatch(builder, /Look at the phone|Stock photos|For every slice/)
  assert.doesNotMatch(implementer(root, 'S-003', '--stdout').stdout, /design record/, 'a part without a record')
  for (const [notes, missing] of [
    [['[[FILL: the note]]', 'Look.'], 'the one who builds'],
    [['The words stand.', ''], 'the validator'],
  ]) {
    writeDocs(root, { 'docs/design/site.md': record(...notes) })
    const { status, stderr } = implementer(root, 'S-002', '--stdout')
    assert.equal(status, 2)
    assert.match(stderr, new RegExp(`docs/design/site\\.md, "Notes for a brief": "\\*\\*For ${missing}:\\*\\*" is not filled in`))
  }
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

test('a slice that is finished, unknown or without a write set gets no brief', (t) => {
  const root = projectWith(t, (docs) => {
    slices(docs)[0].status = 'validated'
    slices(docs)[1].writeSet = []
    slices(docs).push(make.slice('S-004', 'M1'))
  })
  assert.match(implementer(root, 'S-001').stderr, /S-001 is validated/)
  assert.match(implementer(root, 'S-002').stderr, /S-002 has no write set/)
  assert.match(implementer(root, 'S-099').stderr, /there is no slice S-099/)
  assert.match(implementer(root).stderr, /expected one id such as S-001/)
  assert.match(milestone(root, 'M9').stderr, /there is no milestone M9/)
  for (const result of [implementer(root, 'S-001'), implementer(root, 'S-099'), implementer(root), milestone(root, 'M9')])
    assert.equal(result.status, 2)
})

test('every brief names the commit its slice begins at, so that the builder is not held for the slices before', (t) => {
  const root = projectWith(t)
  assert.ok(!implementer(root, 'S-002', '--stdout').stdout.includes('Base commit'), 'there is no repository yet')
  const base = commitAll(root)
  const clean = implementer(root, 'S-002')
  assert.ok(text(root, 'briefs/S-002.md').includes(`Base commit: \`${base}\``))
  assert.doesNotMatch(clean.stderr, /not committed/, 'records under research/ are nobody else’s work')
  const plan = loadPlan(root)
  const lane = { lane: 1, path: join(root, '.claude', 'worktrees', 'S-002'), branch: 'slice/s-002', baseCommit: 'abc1234', ports: {} }
  assert.equal(renderBrief(plan.slices[1], plan, {}, lane).match(/Base commit/g).length, 1, 'a lane has its own')
  writeDocs(root, { 'src/s-001/a.txt': 'the slice before\n' })
  assert.match(implementer(root, 'S-002').stderr, /not committed yet: src\/s-001\/a\.txt.*Commit it first and render again/)
})
