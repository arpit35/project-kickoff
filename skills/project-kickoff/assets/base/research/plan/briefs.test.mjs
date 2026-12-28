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
    'verify.mjs --slice S-002 --own`',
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

test('a file of the set-up that waited for this slice is in its brief, and the coordinator is told to bring it', (t) => {
  const later = { 'docs/guide.md': 'S-002', 'docs/live.md': 'M1', 'docs/other.md': 'S-003' }
  const root = projectWith(t, (docs) => (docs['research/kickoff.json'] = { later }))
  const { status, stdout, stderr } = implementer(root, 'S-002', '--stdout')
  assert.equal(status, 0)
  assert.match(stdout, /- `docs\/guide\.md` \(added: it waited for this slice/)
  assert.doesNotMatch(stdout, /docs\/(live|other)\.md/)
  assert.match(stderr, /note: docs\/guide\.md waits for S-002: take it out of "later"/)
  assert.match(stderr, /note: docs\/live\.md waits for M1/)
  assert.doesNotMatch(stderr, /docs\/other\.md/)
  writeDocs(root, { 'docs/guide.md': 'x\n' })
  const again = implementer(root, 'S-002', '--stdout', '--also', 'docs/guide.md: the second part')
  assert.doesNotMatch(again.stderr, /docs\/guide\.md waits/, 'it has come')
  assert.equal(again.stdout.match(/- `docs\/guide\.md`/g).length, 1, 'named once')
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
    docs['research/delivery/delivery.config.json'].verify = { sliceTests: 'reached' }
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
    file(docs, 'slices.json').featureSplits = [{ featureId: 'ONE-01', sliceIds: ['S-002', 'S-003'], reason: 'Late half.', rules: { 'S-002': { behaviour: [1], states: [1] } } }]
  })
  const { stdout } = implementer(root, 'S-002', '--stdout')
  assert.match(stdout, /Proven elsewhere, do not build these here: ONE-01 #2 \(S-003\)/)
  assert.doesNotMatch(stdout, /\*\*ONE-01 #2\*\*/)
})

/** ONE-01 built by S-002 and S-003, and its last rule by ONE-03 of the next release, in S-004. */
const inHalves = (rules, change = () => {}) => (docs) => {
  Object.assign(features(docs)[0], { behaviour: ['It opens.', 'It saves.', 'It shares.', 'It forgets.'], states: ['Empty: says so.'] })
  features(docs).push(make.feature('ONE-03', { release: 'R2', dependsOn: ['ONE-01'], behaviour: ['It asks first.'], restOf: [{ featureId: 'ONE-01', behaviour: [4] }] }))
  file(docs, 'milestones.json').releases.push({ id: 'R2', title: 'Second', goal: 'More.' })
  file(docs, 'milestones.json').milestones.push(make.milestone('M2', ['S-004'], { release: 'R2' }))
  slices(docs)[1].acceptance = ['ONE-01 #1']
  Object.assign(slices(docs)[2], { featureIds: ['ONE-01', 'ONE-02'], acceptance: ['ONE-01 #2'] })
  slices(docs).push(make.slice('S-004', 'M2', { featureIds: ['ONE-03'], dependsOn: ['S-003'] }))
  file(docs, 'slices.json').featureSplits = [{ featureId: 'ONE-01', sliceIds: ['S-002', 'S-003'], reason: 'Too much.', ...(rules && { rules }) }]
  change(docs)
}

test('each half of a cut feature gets its own rules in full, and hears of the others', (t) => {
  const root = projectWith(t, inHalves({ 'S-002': { behaviour: [1, 2], states: [1] }, 'S-003': { behaviour: [2, 3] } }))
  const [first, second, last] = ['S-002', 'S-003', 'S-004'].map((id) => implementer(root, id, '--stdout').stdout)
  assert.match(first, /\*\*Behaviour\*\*\n\n- It opens\.\n- It saves\.\n\n\*\*States\*\*\n\n- Empty: says so\.\n\n/)
  assert.match(first, /\*\*Built later, not here\*\*\n\n- It forgets\. \(ONE-03\)\n- It shares\. \(S-003\)\n/)
  assert.match(second, /\*\*Behaviour\*\*\n\n- It saves\.\n- It shares\.\n\n\*\*States\*\*\n\n- none of its own in this slice\n/)
  assert.match(second, /\*\*Built before, and still true\*\*\n\n- It opens\. \(S-002\)\n- Empty: says so\. \(S-002\)\n/)
  assert.match(last, /\*\*Rules that ONE-01 left to this feature, to build here\*\*\n\n- It forgets\.\n/)
  assert.match(last, /Its observability: Counts its use\. Its security: Checks who asks\./)
})

test('no brief is written for a half whose rules nobody named, and a repair needs no such list', (t) => {
  const refused = implementer(projectWith(t, inHalves(null)), 'S-002')
  assert.equal(refused.status, 2)
  assert.match(refused.stderr, /S-002 would lose rules.*\n.*featureSplits ONE-01: "rules" gives no slice behaviour 1, 2, 3 and states 1\. Say which half/)
  const pointing = projectWith(t, (docs) => (features(docs)[1].behaviour = ['The rules hold here as they stand there.']))
  assert.match(implementer(pointing, 'S-003').stderr, /ONE-02 says "rules hold here", and no brief can hold a rule that is not named/)
  const fixing = projectWith(t, inHalves(null, (docs) => {
    slices(docs).push(make.slice('S-005', 'M1', { kind: 'fix', featureIds: ['ONE-01'], dependsOn: ['S-003'], acceptance: ['ONE-01 #2'] }))
    file(docs, 'milestones.json').milestones[1].sliceIds.push('S-005')
  }))
  assert.match(implementer(fixing, 'S-005', '--stdout').stdout, /- It opens\.\n- It saves\.\n- It shares\.\n- It forgets\.\n/)
})

test('a path that is added to a write set later stands there with its reason, and reaches the validator', (t) => {
  const root = projectWith(t)
  commitAll(root)
  assert.equal(implementer(root, 'S-002', '--also', 'lib/names.ts: `Name` is exported there', '--also', 'docs/one.md: its table').status, 0)
  assert.match(text(root, 'briefs/S-002.md'), /- `lib\/names\.ts` \(added: Name is exported there\)\n- `docs\/one\.md` \(added: its table\)\n/)
  writeDocs(root, { 'lib/names.ts': 'x\n', 'docs/one.md': 'x\n' })
  const brief = validator(root, 'S-002', '--stdout').stdout
  assert.match(brief, /added: its table/)
  assert.match(brief, /Changed outside it: none\./)
  for (const [args, expected] of [
    [['--also', 'lib/names.ts'], /--also takes "<path>: <why>"/],
    [['--also', '../x.ts: near'], /--also, \.\.\/x\.ts: leaves the repository/],
    [['--no-touch', 'everything outside src/'], /--no-touch, everything outside src\/: a path has no spaces/],
    [['--hot', '**'], /--hot, \*\*: names the whole repository/],
    [['--write', 'src/{a,b}.ts'], /--write, .*only \* and \*\* are patterns/],
    [['--notes', 'Added to your write set: `lib/names.ts`.'], /--notes speaks of the write set.*--also "<path>: <why>"/],
  ]) {
    const { status, stderr } = implementer(root, 'S-002', '--stdout', ...args)
    assert.equal(status, 2, args.join(' '))
    assert.match(stderr, expected)
  }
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

test('a slice that starts from one whose validation is pending knows what may still change under it', (t) => {
  const root = projectWith(t, (docs) => {
    Object.assign(slices(docs)[1], { status: 'implemented', writeSet: ['src/one/**', 'docs/one.md'] })
    slices(docs)[2].writeSet = ['src/one/list.ts', 'src/two/**']
    docs['research/delivery/delivery.config.json'].lanes = 'paired'
  })
  const plan = loadPlan(root)
  const lane = { lane: 1, path: join(root, '.claude', 'worktrees', 'S-003'), branch: 'slice/s-003', baseCommit: 'abc1234', ports: {} }
  const brief = renderBrief(plan.slices[2], plan, {}, lane)
  assert.match(brief, /## S-002 is still being validated\n/)
  assert.match(brief, /Your folder starts at its commit, marked "validation pending"/)
  assert.match(brief, /you both write: `src\/one\/list\.ts`/)
  assert.match(brief, /never repair it/)
  assert.doesNotMatch(renderBrief(plan.slices[2], plan), /still being validated/, 'in the shared tree nothing starts before the validator is done')
  assert.match(implementer(root, 'S-003', '--stdout').stderr, /note: S-002 is implemented; start the agent when it is validated, or in a worktree \(--worktree\)/)
  plan.config.lanes = 'parallel'
  assert.doesNotMatch(renderBrief(plan.slices[2], plan, {}, lane), /still being validated/)
})

test('a builder runs its own tests only; the validator also those its change reaches, when the settings ask for them', (t) => {
  const briefs = (verify) => {
    const root = projectWith(t, (docs) => {
      Object.assign(docs['research/delivery/delivery.config.json'], { verify })
      slices(docs)[1].sharedCode = true
    })
    commitAll(root)
    implementer(root, 'S-002')
    return [text(root, 'briefs/S-002.md'), validator(root, 'S-002', '--stdout').stdout]
  }
  for (const brief of briefs({})) {
    assert.doesNotMatch(brief, /--tests|--specs|main flows/)
    assert.match(brief, /search the older tests for each name, text and state/)
  }
  const [builder, checker] = briefs({ sliceTests: 'reached' })
  assert.match(builder, /\*\*Your own check, once\*\*[^\n]*--own`\. It finds your new and changed tests itself and runs no others/)
  assert.match(checker, /--check --list-steps` shows .*`runsWhole`.*`--specs <files>` adds one/)
  assert.match(checker, /--check`, once[^]*no main flows are named yet/)
  assert.match(checker, /then `[^`]*--after-fix`/, 'the tool finds the tests of the repaired code itself')
})

test('both agents get the drawings of their screens, and the one that has to draw first is told so', (t) => {
  const root = projectWith(t, (docs) => {
    const region = { name: 'All of it', at: 'center', featureIds: ['ONE-01', 'ONE-02'] }
    const screen = (id, name) => ({ id, name, route: `/${id}`, states: ['empty'], regions: [region] })
    Object.assign(file(docs, 'areas.json').areas[0], { screens: [screen('list', 'The list'), screen('one', 'One of them')] })
    Object.assign(slices(docs)[1], { uiTooling: 'app', drawings: ['ONE/list', 'ONE/one'] })
    docs['research/delivery/delivery.config.json'].design = { record: 'docs/design/calm' }
    docs['docs/design/calm/screens.json'] = {
      screens: [
        { screen: 'ONE/list', shows: 'Three rows.', pictures: { 1440: 'screens/list-1440.png', 390: 'screens/list-390.png' }, source: 'drafts/list.html', keep: 'The total stays in view.' },
        { screen: 'ONE/one', drawn: false, why: 'It follows the list.' },
      ],
    }
    docs['docs/design/calm/drafts/list.html'] = '<p>x</p>'
    for (const width of [390, 1440]) docs[`docs/design/calm/screens/list-${width}.png`] = 'x'
  })
  commitAll(root)
  implementer(root, 'S-002')
  const [builder, checker] = [text(root, 'briefs/S-002.md'), validator(root, 'S-002', '--stdout').stdout]
  for (const brief of [builder, checker]) {
    assert.match(brief, /- \*\*ONE\/list\*\* The list, `\/list`\. States: empty\. Drawn: .*`docs\/design\/calm\/screens\/list-1440\.png` \(1440 wide\)/)
    assert.match(brief, /Draft: `docs\/design\/calm\/drafts\/list\.html`\. Keep: The total stays in view\./)
  }
  assert.match(builder, /\*\*ONE\/one\*\*.*Not drawn yet \(It follows the list\.\): draw it first.* \(draft and pictures: `docs\/design\/calm\/drafts\/one-one\.html`, `docs\/design\/calm\/screens\/one-one\/\*\*`\), name the pictures in/)
  assert.match(builder, /`research\/delivery\/reports\/S-002-<AREA>-<screen>\[-<state>\]-<width>\.png`/)
  assert.match(checker, /You did not build these screens, so you judge them/)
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
  assert.match(checker, /## User interface\n\n[^]*From the design record.*\n\nLook at the phone\.\n\n## /)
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
