// The page draws every sheet from the data, whether the plan is full, empty or without progress.
// Run with: node --test research/artifact/
import assert from 'node:assert/strict'
import { dirname } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { buildPage, scriptJson, standalone } from './lib/page.mjs'
import { forPage } from './lib/plan-data.mjs'
import { splitSections } from './lib/process.mjs'
import { badTag, emptyPlan, largePlan, openPage, samplePlan } from './lib/testing.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const page = buildPage(here, { name: 'Sample & Co', summary: 'A sample.' })
const PROCESS = `# How we work

A **slice** is one step.
It is small.

- A list with \`code\`
  that goes on
  1. and a step below it
- The last

## 1. Roles

| Role | Does |
| --- | --- |
| Builder | Builds \\| tests AAA-01 |

## 2. Commands

### Every day

\`\`\`bash
## not a heading
run <all>
\`\`\`
`
const TIME = { roles: { implement: 60, validate: 35 }, totalMin: 95 }
const PROGRESS = {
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
const load = (plan, progress, options) => {
  const line = (name, value) => (value ? `window.${name} = ${scriptJson(value)}\n` : '\n')
  return openPage(standalone(options?.page ?? page, { data: line('ROADMAP', plan && forPage(plan, options?.sources)), progress: line('PROGRESS', progress) }), options)
}
const SHEETS = ['#overview', '#research', '#product', '#product-all', '#examples', '#flow', '#decisions', '#decisions-log', '#roadmap', '#process']

for (const [name, plan, progress] of [
  ['a full plan', samplePlan(), PROGRESS],
  ['a plan without progress', samplePlan(), null],
  ['an empty plan', emptyPlan(), null],
  ['a large plan with words of its own', largePlan(), PROGRESS],
])
  test(`${name}: every sheet is drawn, well formed and without holes`, () => {
    const p = load(plan, progress)
    for (const hash of SHEETS) {
      assert.ok(p.open(hash).length > 200, `${hash} is empty`)
      const all = p.all()
      for (const word of ['undefined', 'NaN', '[object Object]']) assert.ok(!all.includes(word), `${hash} shows "${word}"`)
      for (const id of ['view', 'area-body', 'dlist', 'sl-table', 'hh-table']) assert.equal(badTag(p.text(id)), null, `${hash}, #${id}`)
    }
  })

test('the process is told in the words of the project’s own file, with its settings', () => {
  const plan = { ...samplePlan(), process: { file: 'process.md', config: 'config.json', settings: [['maxAgents', 7], ['ownSetting', 'yes']], ...splitSections(PROCESS) } }
  const html = load(plan, PROGRESS).open('#process')
  assert.equal(badTag(html), null)
  assert.match(html, /<p>A <strong>slice<\/strong> is one step. It is small.<\/p>/)
  assert.match(html, /<li>A list with <code>code<\/code> that goes on<div class="md"><ol start="1"><li>and a step below it<\/li><\/ol><\/div><\/li><li>The last<\/li>/)
  assert.match(html, /<summary>1\. Roles<\/summary>/)
  assert.match(html, /<td>Builds \| tests <a href="#feature-aaa-01"/)
  assert.match(html, /<code>## not a heading\nrun &lt;all&gt;<\/code>/)
  assert.match(html, /Agents at once, at most<\/dt><dd>7</)
  assert.match(html, /<dt>ownSetting<\/dt><dd>yes</)
})

test('words the page does not know are shown as the project wrote them', () => {
  const p = load(largePlan(), PROGRESS)
  p.open('#product-all')
  assert.match(p.text('area-body'), />Nice to have</)
  assert.match(p.text('fgroups'), /data-v="support"[^>]*>Support /)
  p.open('#roadmap')
  assert.match(p.text('sl-table'), /data-s="on_hold"><i><\/i>On hold/)
  assert.match(p.open('#research'), />Needs more proof</)
  assert.match(p.open('#overview'), /Area 1, Area 2, Area 3, Area 4 and 26 more/)
})

test('a slice that was dropped or rejected neither counts nor holds anything up', () => {
  const plan = samplePlan()
  const [one, two] = plan.slices
  one.status = 'validated'
  plan.slices.push(
    { ...two, id: 'S-003', status: 'dropped', featureIds: ['AAA-01'], dependsOn: [] },
    { ...two, id: 'S-004', status: 'rejected', featureIds: ['AAA-01'], dependsOn: [] },
    { ...two, id: 'S-005', kind: 'fix', status: 'planned', featureIds: ['AAA-01'], dependsOn: ['S-004'] },
  )
  const next = { milestone: 'M0', ready: ['S-005'], gates: [] }
  const p = load(plan, { ...PROGRESS, status: {}, next })
  assert.equal(p.evaluate('builtState("AAA-01")'), 'built', 'other slices took over; a fix does not take back what is built')
  const html = p.open('#roadmap')
  assert.match(html, /<span class="v">1<small>of 3<\/small>/)
  assert.match(html, /1 rejected · 1 dropped/)
  assert.match(html, /<span class="v">1<\/span><span class="s"><a href="#slice-s-005"/)
  plan.slices = [one]
  assert.match(load(plan, { ...PROGRESS, status: {}, next: { milestone: 'M0', ready: [], gates: [] } }).open('#roadmap'), /Every slice is built/)
})

test('nothing can start while a gate is shut, and the page says which one', () => {
  const p = load(samplePlan(), { ...PROGRESS, status: {} })
  assert.match(p.open('#roadmap'), /Can start now<\/span><span class="v">0<\/span><span class="s">Waits for your yes: Plan: the owner approves it</)
  assert.match(p.open('#overview'), /Waiting for you<\/span>\s*<p>[^\n]*Your yes needed[^\n]*Plan: the owner approves it/, 'the gate is the first thing that waits for the owner')
  assert.match(load(samplePlan(), null).open('#roadmap'), /Can start now<\/span><span class="v">—</, 'without progress the page does not guess')
})

test('what the owner has to do now comes first; what can wait is folded and counted', () => {
  const action = (name, when, now) => ({ action: name, unblocks: 'It', raised: '2030-01-10', done: '', when, now })
  const later = [action('Buy the name', 'Before people use it', false), action('Take a photo', 'Later', false), action('Count calls', 'Later', false)]
  const html = load(samplePlan(), { ...PROGRESS, ownerActions: [action('Try the shop', 'Now', true), ...later] }).open('#overview')
  assert.match(html, /<b>1 thing only you can do now<\/b>/)
  assert.match(html, /Can wait: 3/)
  assert.match(html, /Your to-do <span class="count">1<\/span>/)
  assert.match(html, /Try the shop[\s\S]*<summary>Before people use it <span class="k">1<\/span><\/summary>[\s\S]*Buy the name[\s\S]*<summary>Later <span class="k">2</)
  const quiet = load(samplePlan(), { ...PROGRESS, ledger: [], ownerActions: later }).open('#overview')
  assert.match(quiet, /Nothing to do now/)
  assert.ok(!quiet.includes('only you can do'), 'nothing is asked for before its time')
})

test('a gap and a decision say it in plain words first, when the plan has them', () => {
  const plan = samplePlan()
  plan.gaps[0].simple = 'Nobody sells this yet, so we make it.'
  plan.decisions.push({ ...plan.decisions[0], id: 'D02', title: 'Where it runs', simple: 'You pay nothing until it is used.' })
  plan.decisions[0].status = 'default'
  const p = load(plan, PROGRESS)
  assert.match(p.open('#research'), /<h3 class="h3">Nobody does this<\/h3>\s*<p class="plain">Nobody sells this yet, so we make it\.<\/p>/)
  p.open('#decisions')
  assert.match(p.text('dlist'), /<h2 class="h3">Where it runs<\/h2><p class="plain">You pay nothing until it is used\.<\/p><p class="prose">Where is it kept\?/)
  assert.ok(p.text('dlist').indexOf('id="decision-d02"') < p.text('dlist').indexOf('id="decision-d01"'), 'what needs the owner’s answer is on top')
})

test('one setting takes the words of the trade out of the page', () => {
  const plan = samplePlan()
  const other = (x, title) => Object.assign(x, { title, summary: 'Builds it' })
  plan.slices.forEach((s, i) => other(s, `Work ${i}`))
  plan.gaps[0].critic.verdict = 'narrowed'
  const progress = { ...PROGRESS, next: { milestone: 'M0', ready: ['S-002'], gates: [] }, ledger: [{ id: 'S-002 implement', step: 'The list', status: 'in_progress', dependsOn: '', output: '', section: 'Building' }] }
  const words = (html) => [html.replace(/<[^>]*>/g, ' '), ...[...html.matchAll(/(?:aria-label|placeholder|title)="([^"]*)"/g)].map((m) => m[1])].join('\n')
  const trade = /\b(slices?|milestones?|validat\w*|critic|end-to-end)\b/gi
  const plain = load(plan, progress, { page: page.replace('data-words="project"', 'data-words="plain"') })
  for (const hash of [...SHEETS, '#slice-s-001', '#milestone-m0', '#feature-aaa-01']) {
    plain.open(hash)
    assert.deepEqual(words(plain.all()).match(trade), null, hash)
  }
  assert.match(plain.open('#overview'), /Now: The list\./, 'no id of a task')
  assert.match(plain.open('#roadmap'), /Steps checked/)
  assert.match(load(plan, progress).open('#roadmap'), /Slices validated/)
})

test('a release that has no milestones yet is on the roadmap', () => {
  const plan = samplePlan()
  plan.releases.push({ id: 'V1', title: 'Second version', goal: 'Teams can use it' })
  const html = load(plan, PROGRESS).open('#roadmap')
  assert.match(html, /<b>V1<\/b><span class="muted small">Teams can use it<\/span>/)
  assert.match(html, /No milestones yet/)
})

test('a slice shows every criterion it proves, in words', () => {
  const plan = samplePlan()
  plan.features[1].acceptance = ['Given one', 'Given two']
  plan.slices[1].acceptance = ['AAA-02 #2', 'It is fast']
  plan.slices.push({ ...plan.slices[1], id: 'S-003', acceptance: ['AAA-02 #1'] })
  const p = load(plan, null)
  p.open('#slice-s-002')
  const text = p.text('sl-table')
  assert.match(text, /AAA-02<\/a> #2: Given two/)
  assert.match(text, /It is fast/)
  assert.ok(!text.includes('Given one'), 'the other slice’s share')
  p.open('#slice-s-001')
  assert.match(p.text('sl-table'), /AAA-01<\/a> #1: Given a list, when it is opened, then it shows/)
})

test('what the brief asked for and the plan leaves out is on the Overview', () => {
  const sources = { visionDeferred: [{ ref: '§3.3', why: 'Later, when teams ask' }], vision: [{ ref: '§3.3', text: 'Talks to the chat' }, { ref: '§2.1', text: 'Keeps a list' }] }
  const p = load(samplePlan(), PROGRESS, { sources })
  assert.match(p.open('#overview'), /Left for later[\s\S]*Talks to the chat[\s\S]*Later, when teams ask/)
  p.open('#feature-aaa-01')
  assert.match(p.text('area-body'), /your brief §2\.1: Keeps a list/)
  assert.ok(!load(samplePlan(), PROGRESS).open('#overview').includes('Left for later'))
})

test('an area without a screen is a list of parts, not a browser window', () => {
  const plan = samplePlan()
  plan.areas[1].regions = ['the list command', 'the --all option']
  const p = load(plan, null)
  p.open('#area-aaa')
  assert.match(p.text('area-body'), /wire-frame/)
  p.open('#area-bbb')
  assert.ok(!p.text('area-body').includes('wire-frame'))
  assert.match(p.text('area-body'), /<li>the list command<\/li>/)
})

test('an item of the wrong form is still words, never "[object Object]"', () => {
  const plan = samplePlan()
  plan.gaps[0].alternatives = [{ idea: 'Wait', why: 'It costs a year' }]
  plan.features[0].what = { short: 'A list' }
  plan.areas[0].name = { en: 'First' }
  const p = load(plan, PROGRESS)
  assert.match(p.open('#research'), /Wait: It costs a year/)
  p.open('#feature-aaa-01')
  assert.ok(!p.all().includes('[object'))
})

test('dates and numbers follow the language of the page', () => {
  assert.equal(load(samplePlan(), PROGRESS).evaluate('day("2030-01-05")'), 'Jan 5, 2030')
  const german = load(samplePlan(), PROGRESS, { page: page.replace('lang="en"', 'lang="de"') })
  assert.equal(german.evaluate('day("2030-01-05") + " " + fmt(12345)'), '5. Jan. 2030 12.345')
})

test('an empty section says what will come', () => {
  const p = load(emptyPlan(), null)
  assert.match(p.open('#roadmap'), /No roadmap yet/)
  assert.match(p.open('#research'), /No gaps recorded yet/)
  assert.match(p.open('#product'), /No features yet/)
})

test('text from the plan is shown as text, never as markup', () => {
  const plan = samplePlan()
  plan.features[0].title = '<img src=x onerror=alert(1)>'
  plan.features[0].oneLiner = 'See [here](javascript:alert(1)) and "quotes"'
  const p = load(plan, PROGRESS)
  p.open('#area-aaa')
  const html = p.text('area-body')
  assert.ok(!html.includes('<img'))
  assert.ok(html.includes('&lt;img src=x'))
  assert.ok(!html.includes('href="javascript'))
  assert.equal(p.document.title, 'Sample & Co Blueprint')
})

test('ids in the plan’s text become links when the plan has them', () => {
  const p = load(samplePlan(), PROGRESS)
  const link = (text) => p.evaluate(`inl(${JSON.stringify(text)})`)
  assert.match(link('needs AAA-01'), /<a href="#feature-aaa-01"/)
  assert.match(link('in milestone M0'), /<a href="#milestone-m0"/)
  assert.equal(link('an M0 screw and ZZZ-99'), 'an M0 screw and ZZZ-99')
  assert.match(link('at https://example.com/x.'), /href="https:\/\/example\.com\/x"[^>]*>example\.com\/x<\/a>\./)
  assert.equal(link('at http://example.com'), 'at http://example.com')
})

test('an item’s address opens the sheet with the item on it', () => {
  const p = load(samplePlan(), PROGRESS)
  p.open('#feature-aaa-02')
  assert.match(p.text('area-body'), /id="feature-aaa-02"/)
  assert.match(p.text('area-body'), /Why it matters/)
  assert.match(p.open('#milestone-m0'), /id="milestone-m0"/)
  assert.match(p.text('view'), />Go<\/span><span class="tag tag-inverse">Waits for your signature<\/span><span class="small">3 gate items passed</)
  p.open('#slice-s-001')
  assert.match(p.text('sl-table'), /1 h 35 m: building 1 h, validating 35 m/)
  assert.match(p.open('#no-such-thing'), /the whole plan on one page/)
})

test('our column in the head to head follows the slices', () => {
  const p = load(samplePlan(), PROGRESS)
  p.open('#research')
  assert.match(p.text('hh-table'), /Sample &amp; Co, A list: Built/)
  assert.match(p.text('hh-table'), /Sample &amp; Co, Sharing: Not planned/)
  assert.equal(load(samplePlan(), null).evaluate('ourStatus("list")'), 'planned')
})

test('the search finds things of every kind, the exact id first', () => {
  const p = load(samplePlan(), PROGRESS)
  const search = (words) => {
    p.document.getElementById('gq').value = words
    p.evaluate('renderSearch()')
    return p.text('gres')
  }
  assert.match(search('s-001'), /^<span class="label">Slices · 1/)
  assert.match(search('nobody'), /href="#gap-g01"/)
  assert.match(search('<b>'), /Nothing matches “&lt;b&gt;”/)
})

test('a cell of the head to head opens its note and its source', () => {
  const p = load(samplePlan(), PROGRESS)
  p.open('#research')
  const cells = [...p.text('hh-table').matchAll(/data-act="hh-cell"[^>]*/g)].map(([x]) => Object.fromEntries([...x.matchAll(/data-(\w+)="([^"]*)"/g)].map(([, k, v]) => [k, v])))
  assert.ok(cells.length >= 4)
  for (const { r, c } of cells) {
    const detail = p.evaluate(`cellDetail(${JSON.stringify(r)}, ${JSON.stringify(c)})`)
    assert.equal(badTag(detail), null)
    assert.ok(detail.length > 40 && !/undefined|NaN/.test(detail), `${r}, ${c}: ${detail}`)
  }
})

test('filters narrow the features, and a link to a hidden one clears them', () => {
  const p = load(samplePlan(), PROGRESS)
  p.open('#product-all')
  p.evaluate('PV.on.origin.add("gap"); renderProduct()')
  assert.ok(!p.text('area-body').includes('feature-aaa-01"'))
  p.open('#feature-aaa-01')
  assert.match(p.text('area-body'), /id="feature-aaa-01"/)
  assert.equal(p.evaluate('filterCount()'), 0)
})

test('the review is kept in the browser and handed over as text', () => {
  const storage = {}
  const p = load(samplePlan(), PROGRESS, { storage })
  assert.equal(p.evaluate('RV.mode'), 'local')
  p.evaluate(`saveReview('feature', 'AAA-02', { verdict: 'change' }); saveReview('feature', 'AAA-02', { note: 'Make it\\nsmaller' })
    saveReview('decision', 'D01', { verdict: 'override', option: 'A file' })`)
  const again = load(samplePlan(), PROGRESS, { storage })
  const text = again.evaluate('reviewText()')
  assert.match(text, /- AAA-02 Feature AAA-02: change\. Note: Make it smaller/)
  assert.match(text, /- D01 Which store: override with "A file"\./)
  assert.match(text, /as planned: 1 feature, 0 decisions/)
  again.evaluate(`saveReview('feature', 'AAA-02', { verdict: null, note: '' })`)
  assert.equal(again.evaluate('RV.feature.size'), 0)
})

test('a note that is still being typed is saved when the page is left', () => {
  for (const [type, words] of [['pagehide', 'Closed the tab'], ['visibilitychange', 'Went to another app']]) {
    const storage = {}
    const p = load(samplePlan(), PROGRESS, { storage })
    p.evaluate(`noteTyped('feature', 'AAA-01', ${JSON.stringify(words)}); document.visibilityState = 'hidden'`)
    p.fire(type)
    assert.equal(load(samplePlan(), PROGRESS, { storage }).evaluate("RV.feature.get('AAA-01')?.note"), words)
  }
})

test('on claude.ai the review goes to the artifact’s database', async () => {
  const written = []
  const collection = (name) => ({
    limit: () => ({ onSnapshot: (next) => next({ docs: [] }) }),
    doc: (id) => ({ set: async (body) => written.push([name, id, body.verdict]), delete: async () => written.push([name, id, null]) }),
  })
  const parts = { db: { collection }, user: { id: async () => 'u1', can: async () => true }, comments: null }
  const p = load(samplePlan(), PROGRESS, { claude: { use: async (name) => parts[name] } })
  await new Promise((done) => setTimeout(done, 20))
  assert.equal(p.evaluate('RV.mode'), 'live')
  p.evaluate(`saveReview('feature', 'AAA-01', { verdict: 'keep' }); saveReview('feature', 'AAA-01', { verdict: null })`)
  await new Promise((done) => setTimeout(done, 20))
  assert.deepEqual(written, [['featureReviews', 'AAA-01', 'keep'], ['featureReviews', 'AAA-01', null]])
})

test('every link inside the page leads somewhere', () => {
  const p = load(samplePlan(), PROGRESS)
  const hashes = new Set()
  for (const hash of SHEETS) {
    p.open(hash)
    for (const [, to] of p.all().matchAll(/href="(#[^"]+)"/g)) hashes.add(to)
  }
  const sheets = new Set(SHEETS)
  for (const hash of hashes) {
    if (sheets.has(hash)) continue
    p.open(hash)
    // An area fills the sheet, so its mark is the chosen line of the list and not an element's id.
    const there = hash.startsWith('#area-') ? `href="${hash}" aria-current="page"` : `id="${hash.slice(1)}"`
    assert.ok(p.all().includes(there), `${hash} leads nowhere`)
  }
})
