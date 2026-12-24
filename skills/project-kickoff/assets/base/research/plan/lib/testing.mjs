// A small sound plan for the tests of research/plan: one area, two features, three slices in two
// milestones, one decision. A test changes one thing in it and looks at what the scripts say.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { contextTokens } from '../context-budget.mjs'
import { loadPlan } from './plan.mjs'

const here = resolve(dirname(fileURLToPath(import.meta.url)), '..')

export const make = {
  feature: (id, more = {}) => ({
    id,
    title: `Feature ${id}`,
    oneLiner: 'One line.',
    origin: 'owner',
    priority: 'must',
    release: 'R1',
    dependsOn: [],
    what: 'What it does.',
    why: 'Why it is there.',
    simple: 'In plain words.',
    example: 'An example.',
    behaviour: ['It behaves.'],
    states: ['Empty: says so.'],
    acceptance: ['Given one, when two, then three.', 'Given four, when five, then six.'],
    observability: 'Counts its use.',
    security: 'Checks who asks.',
    risks: [],
    openQuestions: [],
    visionRefs: ['§1.1'],
    researchRefs: [],
    gapRefs: [],
    ...more,
  }),
  slice: (id, milestone, more = {}) => ({
    id,
    title: `Slice ${id}`,
    milestone,
    featureIds: [],
    kind: 'backend',
    validationTier: 'full',
    summary: 'What it delivers.',
    scope: { in: ['This.'], out: ['That.'] },
    dependsOn: [],
    acceptance: [],
    tests: { unit: ['It works.'] },
    observability: [],
    security: [],
    uiTooling: false,
    decisionRefs: [],
    writeSet: [`src/${id.toLowerCase()}/**`],
    estimate: { linesWritten: 400 },
    risks: [],
    sharedCode: false,
    status: 'planned',
    ...more,
  }),
  milestone: (id, sliceIds, more = {}) => ({
    id,
    title: `Milestone ${id}`,
    release: 'R1',
    goal: 'A user can do something new.',
    sliceIds,
    e2eScenarios: [{ id: `${id}-1`, title: 'It runs', steps: ['Start it.'], expected: ['It answers.'] }],
    matrix: { browsers: [], os: ['linux'], viewports: [], policy: 'Every scenario once.' },
    releaseGate: ['Everything is validated.'],
    status: 'planned',
    goNoGo: null,
    ...more,
  }),
}

/** The plan's files by path. `file(name)` gives the part of one JSON file to change. */
export function samplePlan() {
  const plan = (name) => `research/plan/${name}`
  return {
    [plan('areas.json')]: {
      areas: [{ id: 'ONE', name: 'One', order: 1, purpose: 'Does one thing.', whoUsesIt: 'Everybody.', route: null, regions: ['All of it'] }],
      visionDeferred: [],
    },
    [plan('features/ONE.json')]: {
      area: 'ONE',
      changeLog: [],
      features: [make.feature('ONE-01'), make.feature('ONE-02', { dependsOn: ['ONE-01'], visionRefs: ['§1.2'] })],
    },
    [plan('decisions.json')]: {
      decisions: [
        {
          id: 'D01',
          title: 'Where data lives',
          question: 'Where does the data live?',
          context: 'It has to live somewhere.',
          options: [
            { name: 'A file', pros: 'Simple.', cons: 'One machine.' },
            { name: 'A database', pros: 'Many machines.', cons: 'More to run.' },
          ],
          recommendation: 'A file.',
          why: 'One machine is enough.',
          impact: ['ONE-01', 'S-002'],
          sources: [],
          status: 'default',
          ownerAnswer: null,
          date: null,
          needsOwner: false,
        },
      ],
    },
    [plan('slices.json')]: {
      slices: [
        make.slice('S-001', 'M0', { kind: 'infra', acceptance: ['Given a clean checkout, when the check runs, then it is green.'], sharedCode: true }),
        make.slice('S-002', 'M1', { featureIds: ['ONE-01'], dependsOn: ['S-001'], decisionRefs: ['D01'] }),
        make.slice('S-003', 'M1', { featureIds: ['ONE-02'], dependsOn: ['S-002'] }),
      ],
      featureSplits: [],
    },
    [plan('milestones.json')]: {
      releases: [{ id: 'R1', title: 'First', goal: 'It is of use.' }],
      milestones: [make.milestone('M0', ['S-001']), make.milestone('M1', ['S-002', 'S-003'])],
    },
    [plan('examples.json')]: {
      examples: [
        {
          id: 'A',
          title: 'A first use',
          persona: { who: 'Mira', goal: 'To get one thing done', experience: 'None' },
          steps: [{ n: 1, title: 'Do it', what: 'Mira does it.', featureIds: ['ONE-01', 'ONE-02'] }],
        },
      ],
    },
    [plan('recommended-flow.json')]: {
      flow: [{ n: 1, title: 'Start', area: 'ONE', what: 'Start here.', why: 'It is the first thing.', featureIds: ['ONE-01'] }],
      first5Minutes: [],
    },
    'research/00-vision-brief.md': '# Vision\n\n## 1. The idea\n\n- **1.1** It does one thing.\n- **1.2** It does it well.\n- ~~**1.3** It does everything.~~\n',
    'research/delivery/delivery.config.json': { project: { name: 'Sample', slug: 'sample', tagline: 'One thing.' } },
    'research/delivery/followups.md': '# Follow-ups\n\n| Item | Raised by | Lands in |\n| --- | --- | --- |\n',
    'research/delivery/templates/standing-rules-digest.md': '# Digest\n\n<!-- For the renderer. -->\n\n## Rules\n\nNo git command that changes state.\n',
  }
}

/** The part of a file of `docs` a test wants to change: file(docs, 'slices.json').slices[1]. */
export const file = (docs, name) => docs[`research/plan/${name}`]

/** Writes the files into a temporary project that is removed after the test. Returns its folder. */
export function writeProject(t, docs) {
  const root = mkdtempSync(join(tmpdir(), 'plan-test-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeDocs(root, docs)
  return root
}

export function writeDocs(root, docs) {
  for (const [name, content] of Object.entries(docs)) {
    const path = join(root, ...name.split('/'))
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`)
  }
}

/** A project whose slices carry the context figure the scripts would store. Returns its folder. */
export function projectWith(t, change = () => {}) {
  const docs = samplePlan()
  change(docs)
  const root = writeProject(t, docs)
  const plan = loadPlan(root)
  const slices = file(docs, 'slices.json')
  for (const slice of slices.slices)
    if (slice.status === 'planned' && slice.estimate && !('contextTokens' in slice.estimate))
      slice.estimate.contextTokens = contextTokens(slice, plan)
  writeDocs(root, { 'research/plan/slices.json': slices })
  return root
}

/** Makes the project a git repository with one commit, and returns that commit. */
export function commitAll(root) {
  const git = (...args) => {
    const { status, stdout, stderr } = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' })
    if (status !== 0) throw new Error(`git ${args[0]}: ${stderr}`)
    return stdout.trim()
  }
  git('init', '--quiet')
  git('add', '--all')
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.com', '-c', 'commit.gpgsign=false', 'commit', '--quiet', '-m', 'One')
  return git('rev-parse', 'HEAD')
}

/** A ledger with the two gates of the kickoff in these states. */
export const ledger = (direction, plan) =>
  '# Ledger\n\n## Kickoff\n\n| ID | Step | Status | Depends on | Agent ID | Output |\n| --- | --- | --- | --- | --- | --- |\n' +
  `| GATE | Direction | ${direction} | — | owner | — |\n| GATE | Plan | ${plan} | — | owner | — |\n\n## Building\n`

/** Runs one of the scripts on a project folder. */
export function script(name, root, ...args) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [join(here, name), ...args, '--root', root], { encoding: 'utf8' })
  return { status, stdout, stderr }
}
