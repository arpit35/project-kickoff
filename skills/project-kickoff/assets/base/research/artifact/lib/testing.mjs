// For the tests only: a small made-up project in a temporary folder, and a stand-in for the browser
// that runs the page's scripts and hands back the HTML they draw.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

import { buildPage, scriptJson, standalone } from './page.mjs'
import { forPage } from './plan-data.mjs'

const feature = (id, area, more = {}) => ({
  id, area, title: `Feature ${id}`, oneLiner: `What ${id} does`, origin: 'owner', priority: 'must', release: 'MVP',
  dependsOn: [], what: 'What it is', why: 'Why it matters', simple: 'In plain words', example: 'Ana uses it.',
  behaviour: ['It answers at once'], states: ['Empty'], acceptance: ['Given a list, when it is opened, then it shows'],
  observability: 'One trace', security: 'Members only', risks: [], openQuestions: [], visionRefs: ['§2.1'],
  researchRefs: ['research/research_notes/one.md'], gapRefs: [], sliceIds: [], ...more,
})
const slice = (id, milestone, more = {}) => ({
  id, title: `Slice ${id}`, milestone, featureIds: [], kind: 'fullstack', validationTier: 'full', summary: `Builds ${id}`,
  scope: { in: ['This'], out: ['That'] }, dependsOn: [], acceptance: ['It works'], tests: { unit: ['One'], e2e: [] },
  observability: [], security: [], uiTooling: 'app', decisionRefs: [], writeSet: ['src/**'],
  estimate: { linesWritten: 100, contextTokens: 200000 }, risks: [], sharedCode: false, status: 'planned', ...more,
})

/** The head of a PNG file, which is all the page's build reads of a picture. */
export function png(w, h) {
  const data = Buffer.alloc(33)
  data.write('\x89PNG\r\n\x1a\n\0\0\0\rIHDR', 'latin1')
  data.writeUInt32BE(w, 16)
  data.writeUInt32BE(h, 20)
  return data
}

/** Its names are made up, so that nothing can be drawn from the meaning of a word. */
export function samplePlan() {
  return {
    generated: '2030-01-10T08:00:00.000Z',
    project: { name: 'Sample & Co', slug: 'sample', tagline: 'A sample <b>project</b>' },
    releases: [{ id: 'MVP', title: 'First version', goal: 'One person can use it' }],
    areas: [
      { id: 'AAA', name: 'First area', order: 1, purpose: 'Shows the list', whoUsesIt: 'Everyone', screens: [
        { id: 'kelder', name: 'Kelder', route: '/kelder', access: 'members', states: ['still empty'], regions: [{ name: 'Zorv', at: 'left', featureIds: ['AAA-01'] }, { name: 'Mip', at: 'drawer', featureIds: ['AAA-02'], opens: 'ulmo' }] },
        { id: 'ulmo', name: 'Ulmo', route: null, regions: [{ name: 'Brask', at: 'center', featureIds: ['AAA-02'] }] },
      ] },
      { id: 'BBB', name: 'Second area', order: 2, purpose: 'Settings', whoUsesIt: 'The owner', route: null, regions: [] },
    ],
    features: [feature('AAA-01', 'AAA', { sliceIds: ['S-001'] }), feature('AAA-02', 'AAA', { origin: 'gap', gapRefs: ['G01'], dependsOn: ['AAA-01'], sliceIds: ['S-002'] })],
    decisions: [
      { id: 'D01', title: 'Which store', question: 'Where is it kept?', context: 'Background', options: [{ name: 'A file', pros: 'Simple', cons: 'One user' }, { name: 'A database', pros: ['Many users'], cons: ['More work'] }], recommendation: 'A database', why: 'More than one user', impact: ['AAA-01'], sources: ['https://example.com/a'], status: 'open', ownerAnswer: null, date: null, needsOwner: true },
    ],
    gaps: [
      { id: 'G01', title: 'Nobody does this', kind: 'market', evidence: [{ claim: 'People ask for it', source: 'https://example.com/b', confidence: 'verified' }], whoFeelsIt: 'Teams', whoServesItToday: 'Nobody', size: 'large', confidence: 'medium', recommendation: 'Do it', alternatives: ['Wait'], costOfIgnoring: 'Others do it', critic: { verdict: 'upheld', note: 'It holds' }, becomes: { featureIds: ['AAA-02'], decisionIds: [] } },
    ],
    slices: [slice('S-001', 'M0', { featureIds: ['AAA-01'], decisionRefs: ['D01'] }), slice('S-002', 'M0', { featureIds: ['AAA-02'], dependsOn: ['S-001'] })],
    milestones: [{ id: 'M0', title: 'Foundations', release: 'MVP', goal: 'Something runs', sliceIds: ['S-001', 'S-002'], e2eScenarios: [{ id: 'M0-1', title: 'Open it', steps: ['Open'], expected: ['It shows'] }], matrix: { browsers: ['chromium'], os: ['linux'], viewports: [{ name: 'phone', width: 390, height: 844 }], policy: 'Everything' }, releaseGate: ['No open defect'], status: 'planned', goNoGo: null }],
    examples: [{ id: 'A', title: 'Ana starts', persona: { who: 'Ana', goal: 'A list', experience: 'None' }, steps: [{ n: 1, title: 'She opens it', what: 'She sees AAA-01', featureIds: ['AAA-01'] }] }],
    flow: [{ n: 1, title: 'Open', area: 'AAA', what: 'Opens the list', why: 'It is the first thing', featureIds: ['AAA-01'] }],
    first5Minutes: [{ time: '0:00', what: 'Opens the page' }],
    digest: {
      headline: { whiteSpace: 'Room', positioning: 'The simple one', simple: 'It keeps a list.', topChanges: [{ area: 'List', ownerPlan: 'Big', recommended: 'Small', why: 'Faster' }] },
      topics: [{ id: 'tech', title: 'Technology', notesFile: 'research/research_notes/one.md', verdict: 'feasible', simple: 'It can be done', summary: 'More detail', recommendation: 'Do it', keyFindings: [{ finding: 'It works', confidence: 'verified', source: 'https://example.com/c' }], risks: ['Cost'], openQuestions: [] }],
      competitors: [{ id: 'one', name: 'One', category: 'Direct', status: 'active', whatItDoes: 'A list', pricing: 'Free', strengths: ['Fast'], weaknesses: ['Old'], lesson: 'Be fast', url: 'https://example.com/one' }],
    },
    matrix: {
      asOf: '2030-01-05', method: 'Public pages', levels: [{ id: 'full', name: 'Full', meaning: 'All of it' }, { id: 'none', name: 'None', meaning: 'Nothing' }],
      groups: [{ id: 'g', name: 'Basics' }], capabilities: [{ id: 'list', name: 'A list', group: 'g', definition: 'Keeps a list' }, { id: 'share', name: 'Sharing', group: 'g', definition: 'Shares it' }],
      competitors: [{ id: 'one', ratings: { list: { level: 'full', note: 'Yes', source: 'https://example.com/one' }, share: { level: 'none', note: 'No', source: '' } } }],
      ours: { list: { featureIds: ['AAA-01'], note: 'The first area' } },
    },
    stats: {},
  }
}
/** A plan with many of everything, and with words the page does not know. */
export function largePlan() {
  const plan = samplePlan()
  const many = (n, make) => Array.from({ length: n }, (_, i) => make(i + 1))
  const letters = (i) => String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26), 90)
  plan.releases = many(9, (i) => ({ id: `Release ${i}`, title: `Part ${i}`, goal: 'One thing more' }))
  plan.areas = many(30, (i) => ({ id: letters(i), name: `Area ${i}`, order: i, purpose: 'One part', whoUsesIt: 'Someone', route: null, regions: [] }))
  plan.features = plan.areas.flatMap((a, i) => many(4, (n) => feature(`${a.id}-0${n}`, a.id, { release: `Release ${(i % 9) + 1}`, priority: n === 4 ? 'nice_to_have' : 'must', origin: n === 3 ? 'support' : 'owner' })))
  plan.slices = plan.features.map((f, i) => slice(`S-${String(i + 1).padStart(3, '0')}`, `M${i % 24}`, { featureIds: [f.id], kind: 'firmware', status: i % 5 ? 'planned' : 'on_hold', validationTier: 'extra-careful' }))
  plan.milestones = many(24, (i) => ({ id: `M${i - 1}`, title: `Step ${i}`, release: `Release ${(i % 9) + 1}`, goal: 'Goes on', sliceIds: [], e2eScenarios: [], matrix: { browsers: [], os: [], viewports: ['a terminal'], policy: '' }, releaseGate: [], status: 'planned', goNoGo: null }))
  plan.examples = many(14, (i) => ({ ...plan.examples[0], id: `E${i}` }))
  plan.digest.competitors = many(25, (i) => ({ ...plan.digest.competitors[0], id: `c${i}`, name: `Product ${i}` }))
  plan.matrix.competitors = many(25, (i) => ({ id: `c${i}`, ratings: { list: { level: 'full', note: '', source: '' } } }))
  plan.matrix.ours = {}
  plan.gaps[0].becomes = { featureIds: [], decisionIds: [] }
  plan.gaps[0].critic.verdict = 'needs_more_proof'
  plan.decisions[0].impact = []
  plan.flow = []
  return plan
}
/** The same shape with nothing planned yet. */
export function emptyPlan() {
  const lists = ['releases', 'areas', 'features', 'decisions', 'gaps', 'slices', 'milestones', 'examples', 'flow', 'first5Minutes']
  return { generated: null, project: { name: 'Empty', slug: 'empty', tagline: '' }, ...Object.fromEntries(lists.map((k) => [k, []])), digest: {}, matrix: {}, stats: {} }
}

/** Writes a project to a temporary folder. `files` adds or replaces files; null leaves one out. */
export function makeProject(t, plan = samplePlan(), files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'review-page-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const all = {
    'research/plan/roadmap.json': JSON.stringify(plan),
    'research/plan/slices.json': JSON.stringify({ slices: plan.slices }),
    'research/plan/milestones.json': JSON.stringify({ releases: plan.releases, milestones: plan.milestones }),
    ...files,
  }
  for (const [name, text] of Object.entries(all)) {
    if (text === null) continue
    mkdirSync(dirname(join(root, name)), { recursive: true })
    writeFileSync(join(root, name), text)
  }
  return root
}

/**
 * Runs the scripts of a built page. Elements exist as soon as their id is in some drawn HTML, which is
 * enough for scripts that draw with innerHTML. `open('#name')` goes there and returns the sheet's HTML.
 */
export function openPage(html, { storage = {}, claude } = {}) {
  const elements = new Map()
  const listeners = {}
  const fire = (type) => (listeners[type] ?? []).forEach((fn) => fn({ target: {} }))
  const holds = (text, id) => text.includes(`id="${id}"`)
  const node = (id) => {
    let drawn = ''
    const classes = new Set()
    const attributes = new Map()
    const own = {
      id, textContent: '', value: '', hidden: false, dataset: {}, tabIndex: 0, scrollLeft: 0, scrollTop: 0,
      offsetHeight: 100, offsetWidth: 100, offsetLeft: 0, clientWidth: 1000, tagName: 'DIV',
      style: { setProperty() {} },
      classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c), toggle: (c, on = !classes.has(c)) => (on ? classes.add(c) : classes.delete(c), on) },
      setAttribute: (k, v) => attributes.set(k, v), getAttribute: (k) => attributes.get(k) ?? null, removeAttribute: (k) => attributes.delete(k),
      addEventListener() {}, focus() {}, select() {}, scrollIntoView() {}, contains: () => true, matches: () => false, closest: () => null,
      querySelector: () => null, querySelectorAll: () => [], getBoundingClientRect: () => ({ top: 0, left: 0, right: 0, bottom: 0 }),
      get innerHTML() {
        return drawn
      },
      // New HTML takes the place of the elements that were in the old one.
      set innerHTML(text) {
        for (const [key, e] of [...elements]) if (key !== id && holds(drawn, key) && elements.delete(key)) e.innerHTML = ''
        drawn = String(text)
      },
    }
    return own
  }
  const body = html.slice(html.indexOf('<body')).replace(/<script>[\s\S]*?<\/script>/g, '')
  const known = (id) => holds(body, id) || [...elements.values()].some((e) => holds(e.innerHTML, id))
  const byId = (id) => {
    if (!elements.has(id) && known(id)) elements.set(id, node(id))
    return known(id) ? (elements.get(id) ?? null) : null
  }
  const current = node('current')
  const document = {
    title: /<title>([^<]*)/.exec(html)?.[1].replaceAll('&amp;', '&') ?? '', activeElement: null,
    documentElement: Object.assign(node('root'), { lang: /<html lang="([^"]*)"/.exec(html)?.[1] ?? '', dataset: Object.fromEntries([...(/<html [^>]*>/.exec(html)?.[0] ?? '').matchAll(/data-(\w+)="([^"]*)"/g)].map(([, name, value]) => [name, value])) }), body: node('body'),
    getElementById: byId,
    querySelector: (sel) => (/^#[\w-]+$/.test(sel) ? byId(sel.slice(1)) : sel === '#sheets [aria-current]' ? current : null),
    querySelectorAll: () => [],
    addEventListener: (type, fn) => (listeners[type] ??= []).push(fn),
  }
  const location = { hash: '' }
  const window = {
    document, location, claude, scrollY: 0, scrollTo() {}, addEventListener: (type, fn) => (listeners[type] ??= []).push(fn),
  }
  const context = vm.createContext({
    window, document, location, navigator: {}, setTimeout: () => 0, clearTimeout() {}, console,
    history: { replaceState: (_, __, hash) => (location.hash = hash) },
    localStorage: { getItem: (k) => storage[k] ?? null, setItem: (k, v) => (storage[k] = v) },
    requestAnimationFrame: (fn) => fn(), getComputedStyle: () => ({ left: 'auto' }),
  })
  for (const [, code] of html.matchAll(/<script>\n([\s\S]*?)<\/script>/g)) vm.runInContext(code, context)
  // Read the page's own names, such as RV or saveReview, in the scope its scripts share.
  const evaluate = (code) => vm.runInContext(code, context)
  return {
    fire,
    document, storage, evaluate,
    text: (id) => byId(id)?.innerHTML ?? '',
    open(hash) {
      location.hash = hash
      fire('hashchange')
      return byId('view').innerHTML
    },
    /** Everything on the sheet, with the parts that are drawn into it later. */
    all: () => [...elements.values()].map((e) => e.innerHTML).join('\n'),
  }
}

const VOID = new Set(['input', 'br', 'hr', 'img', 'meta', 'link', 'path', 'circle'])
/** The first tag that is not closed or closes the wrong element; null when the HTML is well formed. */
export function badTag(html) {
  const open = []
  for (const [all, close, name] of html.matchAll(/<(\/?)([a-z][a-z0-9]*)\b(?:"[^"]*"|[^">])*>/g)) {
    if (close) {
      if (open.pop() !== name) return all
    } else if (!VOID.has(name) && !all.endsWith('/>')) open.push(name)
  }
  return open.length ? `<${open.at(-1)}> is not closed` : null
}

/** How far the sample is: one slice validated, one built. */
const TIME = { roles: { implement: 60, validate: 35 }, totalMin: 95 }
export const PROGRESS = {
  generatedAt: '2030-01-11T09:00:00.000Z',
  status: { slices: { 'S-001': 'validated', 'S-002': 'implemented' }, milestones: { M0: 'in_progress' }, goNoGo: { M0: { verdict: 'go', record: 'gonogo.json', passed: 3, failed: ['Backups'], signature: { signedAt: null } } } },
  ledger: [{ id: 'GATE', step: 'Plan: the owner approves it', status: 'gate', dependsOn: 'K7', output: '', section: 'Kickoff' }],
  next: { milestone: 'M0', ready: [], gates: ['Plan: the owner approves it'] },
  ownerActions: [{ action: 'Choose the domain', unblocks: 'Go-live', raised: '2030-01-10', done: '', when: '', now: true }],
  decisionsLog: [{ decision: 'D01', date: '2030-01-10', text: 'Taken at its recommendation.' }],
  followups: [{ item: 'A small thing', raisedBy: 'S-001', landsIn: 'S-002', target: { id: 'S-002' } }],
  whatsNew: [{ title: 'Next version', items: ['You can open the list'] }],
  actuals: { overall: { ...TIME, runs: 2 }, bySlice: { 'S-001': TIME }, byMilestone: { M0: TIME } },
  quality: { overall: { found: 2, fixed: 1, deferred: 1 }, bySlice: { 'S-001': { found: 2, fixed: 1, deferred: 1, verdict: 'PASS' } }, byMilestone: {} },
}

/**
 * The page with the settings that this project gave it on <html>, the same with others, and the one the tests read: what
 * they expect in words may not depend on what a project chose.
 */
export const own = buildPage(join(dirname(fileURLToPath(import.meta.url)), '..'), { name: 'Sample & Co', summary: 'A sample.' })
export const withSettings = (settings) => own.replace(/<html [^>]*>/, `<html lang="en" ${settings}>`)
export const page = withSettings('data-words="project"')

/** The page of one file with a plan and its progress, opened. */
export function load(plan, progress, options) {
  const line = (name, value) => (value ? `window.${name} = ${scriptJson(value)}\n` : '\n')
  return openPage(standalone(options?.page ?? page, { data: line('ROADMAP', plan && forPage(plan, options?.sources)), progress: line('PROGRESS', progress) }), options)
}
