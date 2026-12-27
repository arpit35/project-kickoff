import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'

import { visionBullets } from './lib/plan.mjs'
import { file, make, projectWith, script, writeProject } from './lib/testing.mjs'

const strict = (t, change) => script('build-roadmap.mjs', projectWith(t, change), '--strict')
const read = (root, name) => readFileSync(join(root, 'research', 'plan', name), 'utf8')
const slices = (docs) => file(docs, 'slices.json').slices
const features = (docs) => file(docs, 'features/ONE.json').features

test('a sound plan passes and is written as roadmap.json and readable pages', (t) => {
  const root = projectWith(t)
  const { status, stdout, stderr } = script('build-roadmap.mjs', root, '--strict')
  assert.equal(stderr, '')
  assert.equal(status, 0)
  assert.match(stdout, /2 features, 3 slices \(0 validated\), 2 milestones, 0 decisions open, 0 to do; 8 files written/)
  const roadmap = JSON.parse(read(root, 'roadmap.json'))
  assert.equal(roadmap.project.name, 'Sample')
  assert.deepEqual(roadmap.features.map((f) => [f.id, f.area, f.sliceIds]), [
    ['ONE-01', 'ONE', ['S-002']],
    ['ONE-02', 'ONE', ['S-003']],
  ])
  assert.match(read(root, 'features/ONE.md'), /ONE-02 Feature ONE-02/)
  for (const page of ['feature-catalogue', 'decisions', 'slices', 'milestones', 'flow-and-examples', 'traceability'])
    assert.ok(existsSync(join(root, 'research', 'plan', `${page}.md`)), page)
})

test('a second run writes no file, so that it never stops a running check', (t) => {
  const root = projectWith(t)
  script('build-roadmap.mjs', root)
  const path = join(root, 'research', 'plan', 'roadmap.json')
  const before = statSync(path).mtimeMs
  assert.match(script('build-roadmap.mjs', root).stdout, /; 0 files written/)
  assert.equal(statSync(path).mtimeMs, before)
})

test('--check writes nothing and says which pages are out of date', (t) => {
  const root = projectWith(t)
  const never = script('build-roadmap.mjs', root, '--check')
  assert.equal(never.status, 1)
  assert.match(never.stderr, /roadmap\.json is missing/)
  assert.ok(!existsSync(join(root, 'research', 'plan', 'roadmap.json')))

  script('build-roadmap.mjs', root)
  assert.equal(script('build-roadmap.mjs', root, '--check', '--strict').status, 0)
  const before = read(root, 'milestones.md')
  const milestones = join(root, 'research', 'plan', 'milestones.json')
  writeFileSync(milestones, readFileSync(milestones, 'utf8').replace('"title": "Milestone M1"', '"title": "Another name"'))
  const stale = script('build-roadmap.mjs', root, '--check')
  assert.equal(stale.status, 1)
  assert.match(stale.stderr, /milestones\.md is out of date/)
  assert.match(stale.stderr, /run node research\/plan\/build-roadmap\.mjs/)
  assert.equal(read(root, 'milestones.md'), before)
})

test('an empty plan is sound, but not finished', (t) => {
  const root = writeProject(t, {
    'research/plan/areas.json': { areas: [], visionDeferred: [] },
    'research/plan/decisions.json': { decisions: [] },
    'research/plan/slices.json': { slices: [], featureSplits: [] },
    'research/plan/milestones.json': { releases: [], milestones: [] },
    'research/plan/examples.json': { examples: [] },
    'research/plan/recommended-flow.json': { flow: [], first5Minutes: [] },
  })
  assert.equal(script('build-roadmap.mjs', root).status, 0)
  const { status, stderr } = script('build-roadmap.mjs', root, '--strict')
  assert.equal(status, 1)
  assert.match(stderr, /the plan has no areas yet/)
})

test('a contradiction fails also without --strict, and nothing is written', (t) => {
  const root = projectWith(t, (docs) => (slices(docs)[1].dependsOn = ['S-009']))
  const { status, stderr } = script('build-roadmap.mjs', root)
  assert.equal(status, 1)
  assert.match(stderr, /S-002: names slice S-009, which does not exist/)
  assert.match(stderr, /nothing was written/)
  assert.ok(!existsSync(join(root, 'research', 'plan', 'roadmap.json')))
})

const refused = {
  'a circle of slices': [
    (docs) => (slices(docs)[1].dependsOn = ['S-001', 'S-003']),
    /form a circle: S-002 → S-003 → S-002/,
  ],
  'a slice before one it depends on': [
    (docs) => (file(docs, 'milestones.json').milestones[1].sliceIds = ['S-003', 'S-002']),
    /lists S-003 before S-002, which it depends on/,
  ],
  'a slice that depends on a later milestone': [
    (docs) => (slices(docs)[0].dependsOn = ['S-002']),
    /depends on S-002, which is in a later milestone/,
  ],
  'a feature that needs one its slice does not wait for': [
    (docs) => (slices(docs)[2].dependsOn = ['S-001']),
    /builds ONE-02, which needs ONE-01 from S-002: add it to "dependsOn"/,
  ],
  'a must feature in no slice': [
    (docs) => features(docs).push(make.feature('ONE-03')),
    /ONE-03: is a must, but no slice builds it/,
  ],
  'a slice in no milestone': [
    (docs) => slices(docs).push(make.slice('S-004', 'M1', { acceptance: ['Given a, when b, then c.'] })),
    /S-004: is in no milestone/,
  ],
  'a slice that is too large': [
    (docs) => (slices(docs)[1].estimate.linesWritten = 5000),
    /S-002: is too large for one session: 5000 planned lines \(at most 1500\)/,
  ],
  'a context figure nobody updated': [
    (docs) => (slices(docs)[1].estimate.contextTokens = 1),
    /S-002: its context figure is out of date/,
  ],
  'a time estimate': [
    (docs) => (slices(docs)[1].estimate.hours = 4),
    /estimate\.hours: the plan holds no time estimates/,
  ],
  'a vision bullet nobody took up': [
    (docs) => (features(docs)[1].visionRefs = ['§1.1']),
    /§1\.2 "It does it well\." is named by no feature, decision, slice or milestone, and is not in areas\.json visionDeferred/,
  ],
  'a reference to a vision bullet that is not there': [
    (docs) => features(docs)[0].visionRefs.push('§9.9'),
    /ONE-01: §9\.9 is not in the vision brief/,
  ],
  'a list with something in it that is not a text': [
    (docs) => (features(docs)[0].states = [{ empty: 'Says so.' }]),
    /ONE-01: "states" has an entry that is not a text/,
  ],
  'a criterion its only slice does not name, though it names another': [
    (docs) => (slices(docs)[1].acceptance = ['ONE-01 #1']),
    /ONE-01: criterion ONE-01 #2 is owned by no slice/,
  ],
  'an area with an address and no parts': [
    (docs) => Object.assign(file(docs, 'areas.json').areas[0], { route: '/one', regions: [] }),
    /areas\.json ONE: "regions" is empty/,
  ],
  'a marker nobody filled in': [
    (docs) => (features(docs)[0].why = '[[FILL: why]]'),
    /ONE-01: "why" is empty/,
  ],
  'a write set outside the repository': [
    (docs) => (slices(docs)[1].writeSet = ['../other/**']),
    /S-002: write set, \.\.\/other\/\*\*: leaves the repository/,
  ],
  'a write set over the whole repository': [
    (docs) => (slices(docs)[1].writeSet = ['**']),
    /names the whole repository/,
  ],
  'an open decision that does not need the owner': [
    (docs) => (file(docs, 'decisions.json').decisions[0].status = 'open'),
    /D01: does not need the owner: take the recommendation/,
  ],
  'a milestone that is done with an open slice': [
    (docs) =>
      Object.assign(file(docs, 'milestones.json').milestones[0], {
        status: 'done',
        goNoGo: { verdict: 'go', record: 'research/delivery/milestones/M0/gonogo.json' },
      }),
    /M0: is done, but S-001 is planned/,
  ],
  'a gap that became nothing': [
    (docs) =>
      (docs['research/plan/gaps.json'] = {
        gaps: [{ id: 'G01', title: 'A gap', critic: { verdict: 'upheld', note: '' }, becomes: { featureIds: [], decisionIds: [] } }],
      }),
    /G01: becomes nothing/,
  ],
  'a gap whose feature does not know it': [
    (docs) =>
      (docs['research/plan/gaps.json'] = {
        gaps: [{ id: 'G01', title: 'A gap', critic: { verdict: 'upheld', note: '' }, becomes: { featureIds: ['ONE-01'], decisionIds: [] } }],
      }),
    /becomes ONE-01, but ONE-01 does not name G01 in "gapRefs"/,
  ],
  'a capability we neither build nor leave out': [
    (docs) => (docs['research/plan/competitor-matrix.json'] = { ours: { export: { featureIds: [], note: '' } } }),
    /ours\.export: names no feature, and no note says why/,
  ],
}
for (const [name, [change, message]] of Object.entries(refused))
  test(`--strict refuses ${name}`, (t) => {
    const { status, stderr } = strict(t, change)
    assert.equal(status, 1)
    assert.match(stderr, message)
  })

test('a rule about what the product must not become is covered by a decision, or deferred with a reason', (t) => {
  const byDecision = strict(t, (docs) => {
    features(docs)[1].visionRefs = ['§1.1']
    file(docs, 'decisions.json').decisions[0].sources = ['§1.2']
  })
  assert.equal(byDecision.status, 0, byDecision.stderr)
  const deferred = strict(t, (docs) => {
    features(docs)[1].visionRefs = ['§1.1']
    file(docs, 'areas.json').visionDeferred = [{ ref: '§1.2', why: 'After the first release.' }]
  })
  assert.equal(deferred.status, 0, deferred.stderr)
})

test('an area without a user interface needs no parts', (t) => {
  const { status, stderr } = strict(t, (docs) => (file(docs, 'areas.json').areas[0].regions = []))
  assert.equal(status, 0, stderr)
  const seen = strict(t, (docs) => {
    file(docs, 'areas.json').areas[0].regions = []
    slices(docs)[1].uiTooling = 'app'
  })
  assert.match(seen.stderr, /areas\.json ONE: "regions" is empty/)
})

test('a point of the vision that says nothing needs no home, one that is undecided does', (t) => {
  const vision = (...texts) => (docs) => {
    docs['research/00-vision-brief.md'] += texts.map((text, i) => `- **2.${i + 1}** ${text}\n`).join('')
  }
  const empty = ['None known.', 'Rules of the trade: none known. (assumed)', 'none', 'None: the research recommends it.', '—', '"None known". (changed 2030-01-31)']
  const said = strict(t, vision(...empty))
  assert.equal(said.status, 0, said.stderr)
  const { stderr } = strict(
    t,
    vision('None: the research recommends it. The owner can follow instructions.', 'Look and feel: undecided.', 'None known.\n  A lawyer is asked in March.', 'What it may cost: nothing.', '[[FILL: the country]]'),
  )
  assert.match(stderr, /§2\.1 "None: the research recommends it\. The owner can follow/)
  assert.match(stderr, /§2\.2 is still open \("Look and feel: undecided\."\): name it in the decision that settles it, or say in areas\.json visionDeferred why nothing depends on it/)
  assert.match(stderr, /§2\.3 "None known\. A lawyer is asked in March\."/)
  assert.match(stderr, /§2\.4 "What it may cost: nothing\."/)
  assert.match(stderr, /00-vision-brief\.md: not written yet: §2\.5\./)
})

test('a decision may name slices and features before there are any', (t) => {
  const early = strict(t, (docs) => {
    file(docs, 'slices.json').slices = []
    for (const m of file(docs, 'milestones.json').milestones) m.sliceIds = []
  })
  assert.doesNotMatch(early.stderr, /S-002 in "impact"/)
  assert.match(early.stderr, /the plan has no slices yet/)
  const root = projectWith(t, (docs) => {
    file(docs, 'decisions.json').decisions[0].impact = ['TWO-01', 'S-002']
    file(docs, 'areas.json').areas.push({ id: 'TWO', name: 'Two', order: 2, purpose: 'Does more.', whoUsesIt: 'Everybody.', route: null, regions: [] })
  })
  const { status, stdout } = script('build-roadmap.mjs', root)
  assert.equal(status, 0)
  assert.match(stdout, /note   decisions\.json D01: names TWO-01 in "impact", which is not planned yet/)
  const first = projectWith(t, (docs) => {
    file(docs, 'decisions.json').decisions[0].impact = ['ONE', 'ONE-01']
    for (const name of ['areas', 'slices', 'milestones', 'examples']) file(docs, `${name}.json`)[name] = []
    file(docs, 'milestones.json').releases = []
    file(docs, 'recommended-flow.json').flow = []
    delete docs['research/plan/features/ONE.json']
  })
  const k4 = script('build-roadmap.mjs', first)
  assert.equal(k4.status, 0, k4.stderr)
  assert.doesNotMatch(k4.stderr, /impact/, 'decisions come before the areas')
  assert.match(strict(t, (docs) => (file(docs, 'decisions.json').decisions[0].impact = ['S-009'])).stderr, /D01: names S-009 in "impact", which does not exist/)
})

test('a question to the owner without plain words is a note, any other decision needs none', (t) => {
  const notes = (more) => {
    const root = projectWith(t, (docs) => Object.assign(file(docs, 'decisions.json').decisions[0], more))
    const { status, stdout, stderr } = script('build-roadmap.mjs', root, '--strict')
    assert.equal(status, 0, stderr)
    return { stdout, page: read(root, 'decisions.md') }
  }
  const missing = /note   decisions\.json D01: the owner has to answer it, and "simple" does not say it in plain words/
  assert.match(notes({ status: 'open', needsOwner: true }).stdout, missing)
  assert.doesNotMatch(notes({}).stdout, missing)
  const said = notes({ status: 'open', needsOwner: true, simple: 'We keep it on your computer.' })
  assert.doesNotMatch(said.stdout, missing)
  assert.match(said.page, /\*\*In plain words\.\*\* We keep it on your computer\./)
})

test('a result stands beside a step only when it names the step', (t) => {
  const scenario = (steps, expected) => (docs) => Object.assign(file(docs, 'milestones.json').milestones[0].e2eScenarios[0], { steps, expected })
  const page = (change) => {
    const root = projectWith(t, change)
    const { status, stderr } = script('build-roadmap.mjs', root)
    return { status, stderr, text: status === 0 ? read(root, 'milestones.md') : '' }
  }
  // Two lists of the same length need not be pairs: here the first step brings no result of its own.
  const plain = page(scenario(['Type a name.', 'Press the button.'], ['It is refused.', '8.40 is to pay.'])).text
  assert.match(plain, /1\. Type a name\.\n2\. Press the button\.\n\nExpect:\n\n- It is refused\.\n- 8\.40 is to pay\./)
  const paired = page(scenario(['Type a name.', 'Press it.', 'Look.'], ['2: It is refused.', '2: Nothing is stored.', '3: 8.40 is to pay.', 'No mail went out.'])).text
  assert.match(paired, /\| 1 \| Type a name\. \|  \|\n\| 2 \| Press it\. \| It is refused\. Nothing is stored\. \|\n\| 3 \| Look\. \| 8\.40 is to pay\. \|\n\nAt the end:\n\n- No mail went out\./)
  const wrong = page(scenario(['Look.'], ['2: It is there.']))
  assert.equal(wrong.status, 1)
  assert.match(wrong.stderr, /M0 M0-1: a result names step 2, and there is only 1 step/)
})

test('a slice whose screens are proven in a browser only hears that a smaller test would do for a part of it', (t) => {
  const said = (tests, extra = {}) =>
    script('build-roadmap.mjs', projectWith(t, (docs) => Object.assign(slices(docs)[1], { uiTooling: 'app', tests, ...extra }))).stdout
  const note = /note   slices\.json S-002: proves its screens in a browser only/
  assert.match(said({ e2e: ['Opens it.'], a11y: ['No finding.'] }), note)
  assert.doesNotMatch(said({ e2e: ['Opens it.'], component: ['An empty list says so.'] }), note)
  assert.doesNotMatch(said({ e2e: ['Opens it.'] }, { uiTooling: false }), note)
})

test('a slice that a decision concerns is told when its brief will not hold it', (t) => {
  const note = (change) => script('build-roadmap.mjs', projectWith(t, change)).stdout
  const missing = /note   slices\.json S-002: D01 concerns it \("impact"\) and is not in its "decisionRefs", so its brief will not hold it/
  assert.doesNotMatch(note(() => {}), missing)
  assert.match(note((docs) => (slices(docs)[1].decisionRefs = [])), missing)
  assert.match(
    note((docs) => {
      slices(docs)[1].decisionRefs = []
      file(docs, 'decisions.json').decisions[0].impact = ['ONE-01']
    }),
    missing,
  )
})

test('one slice never mixes the app and the site, whatever their folders are called', (t) => {
  const mixed = (folders) => (docs) => {
    Object.assign(slices(docs)[1], { uiTooling: 'app', writeSet: ['web/src/**', 'landing/index.html'] })
    docs['research/delivery/delivery.config.json'].plan = { folders }
  }
  assert.equal(strict(t, mixed(undefined)).status, 0)
  assert.match(
    strict(t, mixed({ app: 'web', site: 'landing' })).stderr,
    /uiTooling "app" but writes landing\/index\.html: a slice with UI in web\/ and landing\/ is split/,
  )
})

test('the parts with a user interface are the ones the settings name, and one may be the whole repository', (t) => {
  const plan = (uiTooling, writeSet, folders) =>
    strict(t, (docs) => {
      Object.assign(slices(docs)[1], { uiTooling, writeSet })
      docs['research/delivery/delivery.config.json'].plan = { folders }
    })
  const parts = { web: 'web', phone: 'web/phone' }
  assert.equal(plan('phone', ['web/phone/**', 'docs/phone.md'], parts).status, 0)
  assert.match(plan('web', ['web/src/**', 'web/phone/**'], parts).stderr, /but writes web\/phone\/\*\*/)
  assert.match(plan('app', ['web/**'], parts).stderr, /uiTooling is "app"; it must be one of false, web, phone/)
  const root = { app: '.', site: 'site' }
  assert.equal(plan('app', ['src/**', 'README.md'], root).status, 0)
  assert.equal(plan('site', ['site/**', 'README.md'], root).status, 0, 'the whole repository is no other part')
  assert.match(plan('app', ['src/**', 'site/**'], root).stderr, /but writes site\/\*\*/)
})

test('the kinds of slices and the language of the plan are settings', (t) => {
  const kind = (name, settings) =>
    strict(t, (docs) => {
      slices(docs)[1].kind = name
      docs['research/delivery/delivery.config.json'].plan = settings
    })
  assert.equal(kind('product').status, 0)
  assert.match(kind('game').stderr, /kind is "game"/)
  assert.equal(kind('game', { kinds: ['infra', 'backend', 'game'] }).status, 0)

  const german = (language) => {
    const root = projectWith(t, (docs) => {
      for (const f of features(docs)) f.acceptance = ['Gegeben eins, wenn zwei, dann drei.']
      docs['research/delivery/delivery.config.json'].plan = { language }
    })
    return script('build-roadmap.mjs', root).stdout
  }
  assert.match(german(undefined), /Given … when … then/)
  assert.doesNotMatch(german('de'), /Given … when … then/)
})

test('a split feature names the owner of each criterion', (t) => {
  const split = (own, entry) => (docs) => {
    Object.assign(slices(docs)[1], { acceptance: own[0] })
    Object.assign(slices(docs)[2], { featureIds: ['ONE-01', 'ONE-02'], acceptance: own[1] })
    file(docs, 'slices.json').featureSplits = entry
  }
  const rules = { 'S-002': { behaviour: [1] }, 'S-003': { states: [1] } }
  const entry = [{ featureId: 'ONE-01', sliceIds: ['S-002', 'S-003'], reason: 'Its second half needs ONE-02.', rules }]
  const sound = strict(t, split([['ONE-01 #1'], ['ONE-01 #2 the late half']], entry))
  assert.equal(sound.status, 0, sound.stderr)
  assert.match(strict(t, split([['ONE-01 #1'], ['ONE-01 #2']], [])).stderr, /is built by S-002 and S-003: say why it is split/)
  assert.match(strict(t, split([['ONE-01 #1'], []], entry)).stderr, /ONE-01 #2 is owned by no slice/)
  assert.match(strict(t, split([['ONE-01 #1', 'ONE-01 #2'], ['ONE-01 #2']], entry)).stderr, /ONE-01 #2 is owned by S-002 and S-003/)
})

test('a fix slice repairs a feature without counting as a second builder', (t) => {
  const { status, stderr } = strict(t, (docs) => {
    slices(docs).push(make.slice('S-004', 'M1', { kind: 'fix', featureIds: ['ONE-01'], dependsOn: ['S-002'], acceptance: ['ONE-01 #2'] }))
    file(docs, 'milestones.json').milestones[1].sliceIds.push('S-004')
  })
  assert.equal(status, 0, stderr)
})

test('a dropped slice leaves the plan sound when nothing needs it', (t) => {
  const { status, stderr } = strict(t, (docs) => {
    features(docs)[1].priority = 'should'
    Object.assign(slices(docs)[2], { status: 'dropped', estimate: {} })
  })
  assert.equal(status, 0, stderr)
})

/** S-002 is rejected; `more` are the slices that come after it. */
const rejected = (t, more = [], change = () => {}) =>
  strict(t, (docs) => {
    Object.assign(slices(docs)[1], { status: 'rejected', acceptance: ['Given a, when b, then c.'] })
    slices(docs)[2].dependsOn = ['S-001', ...more.map((s) => s.id)]
    slices(docs).push(...more)
    file(docs, 'milestones.json').milestones[1].sliceIds = ['S-002', ...more.map((s) => s.id), 'S-003']
    change(docs)
  })

test('a rejected slice is settled when others prove all it left', (t) => {
  assert.match(rejected(t).stderr, /S-002: was rejected, and no slice takes over ONE-01 #1, ONE-01 #2, S-002 #1/)
  const heir = (id, acceptance) => make.slice(id, 'M1', { featureIds: ['ONE-01'], dependsOn: ['S-001'], acceptance })
  const one = rejected(t, [heir('S-004', ['Given a, when b, then c.'])])
  assert.equal(one.status, 0, one.stderr)

  const halves = [heir('S-004', ['ONE-01 #1']), heir('S-005', ['ONE-01 #2', 'Given a, when b, then d. (S-002 #1, narrower)'])]
  const split = (docs) => (file(docs, 'slices.json').featureSplits = [{ featureId: 'ONE-01', sliceIds: ['S-004', 'S-005'], reason: 'Too much at once.' }])
  const two = rejected(t, halves, split)
  assert.equal(two.status, 0, two.stderr)
  assert.match(rejected(t, [halves[0]]).stderr, /S-002: was rejected, and no slice takes over ONE-01 #2, S-002 #1/)

  const decided = rejected(t, [heir('S-004', [])], (docs) => (file(docs, 'decisions.json').decisions[0].ownerAnswer = 'Leave out S-002 #1.'))
  assert.equal(decided.status, 0, decided.stderr)
})

test('a rejected fix needs another fix, though the feature has its builder', (t) => {
  const fix = (id, more) => make.slice(id, 'M1', { kind: 'fix', featureIds: ['ONE-01'], dependsOn: ['S-002'], acceptance: ['ONE-01 #2'], ...more })
  const withFixes = (...fixes) =>
    strict(t, (docs) => {
      slices(docs).push(...fixes)
      file(docs, 'milestones.json').milestones[1].sliceIds.push(...fixes.map((s) => s.id))
    })
  const first = fix('S-004', { status: 'rejected' })
  assert.match(withFixes(first).stderr, /S-004: was rejected, and no slice takes over ONE-01 #2/)
  const second = withFixes(first, fix('S-005'))
  assert.equal(second.status, 0, second.stderr)
})

test('nothing waits for a rejected slice, and its milestone can be done', (t) => {
  const waits = strict(t, (docs) => (slices(docs)[0].status = 'rejected'))
  assert.match(waits.stderr, /S-002: depends on S-001, which was rejected: name the slice that replaced it/)
  const { stderr } = rejected(t, [], (docs) => {
    for (const s of slices(docs)) if (s.id !== 'S-002') s.status = 'validated'
    for (const m of file(docs, 'milestones.json').milestones) Object.assign(m, { status: 'done', goNoGo: { verdict: 'go', record: 'x.json' } })
  })
  assert.doesNotMatch(stderr, /is done, but/)
})

test('a later release may wait at the level of features, the first one may not', (t) => {
  const second = (docs) => {
    file(docs, 'milestones.json').releases.push({ id: 'R2', title: 'Second', goal: 'More.' })
    features(docs).push(make.feature('ONE-03', { release: 'R2' }))
  }
  const root = projectWith(t, second)
  const { status, stdout, stderr } = script('build-roadmap.mjs', root, '--strict')
  assert.equal(status, 0, stderr)
  assert.match(stdout, /R2: is not cut into milestones yet; waiting for it: ONE-03/)
  const early = strict(t, (docs) => {
    second(docs)
    for (const m of file(docs, 'milestones.json').milestones) m.release = 'R2'
  })
  assert.match(early.stderr, /ONE-01: is promised for R1, but S-002 comes later/)
})

test('a broken file is named, with every other problem', (t) => {
  const root = projectWith(t, (docs) => (slices(docs)[1].kind = 'magic'))
  writeFileSync(join(root, 'research', 'plan', 'examples.json'), '{')
  const { status, stderr } = script('build-roadmap.mjs', root)
  assert.equal(status, 1)
  assert.match(stderr, /examples\.json: is not valid JSON/)
  assert.match(stderr, /S-002: kind is "magic"/)
})

test('wrong use ends with exit code 2, --help with 0', (t) => {
  const root = projectWith(t)
  assert.equal(script('build-roadmap.mjs', root, '--what').status, 2)
  assert.equal(script('build-roadmap.mjs', root, 'S-001').status, 2)
  assert.equal(script('build-roadmap.mjs', join(root, 'nowhere')).status, 2)
  const help = script('build-roadmap.mjs', root, '--help')
  assert.equal(help.status, 0)
  assert.match(help.stdout, /^Usage: node research\/plan\/build-roadmap\.mjs/)
})

test('visionBullets reads numbered bullets, marks dropped ones and skips what is not written yet', () => {
  const text = '# V\n\n## 1. The idea\n\n- **1.1** First,\n  and more.\n\nNot this.\n- ~~**1.2** Gone.~~\n- **1.3** [[FILL: later]]\n- **N.1** Not this.\n- no number\n\n## 2. Limits\n\n* **§2.1** Second.\n'
  assert.deepEqual(visionBullets(text), [
    { ref: '§1.1', section: 'The idea', text: 'First, and more.', dropped: false },
    { ref: '§1.2', section: 'The idea', text: 'Gone.', dropped: true },
    { ref: '§2.1', section: 'Limits', text: 'Second.', dropped: false },
  ])
})
