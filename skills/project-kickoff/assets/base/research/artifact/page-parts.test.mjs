// The parts of the page that a plan may or may not have: screens with their pictures, what comes later, the owner's
// own order, the parts of the system, a forecast. page.test.mjs holds what every sheet has in common.
// Run with: node --test research/artifact/
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { scriptJson, standalone } from './lib/page.mjs'
import { screensForPage } from './lib/pictures.mjs'
import { forPage } from './lib/plan-data.mjs'
import { termsOf } from './lib/process.mjs'
import { PROGRESS, badTag, load, openPage, page, samplePlan, withSettings } from './lib/testing.mjs'

// ------------------------------------------------------------------ the screens
const size = (file, w, h) => ({ width: w, file, w, h })
/** The two screens of the sample: one drawn in two states and built by a slice, one that a slice has to draw. */
const withPictures = () => {
  const [kelder, ulmo] = screensForPage(samplePlan().areas)
  Object.assign(kelder, {
    drawn: true,
    shots: [
      { state: null, shows: 'Three entries.', sizes: [size('screens/k-1440.webp', 1440, 900), size('screens/k-390.webp', 390, 844)] },
      { state: 'still empty', shows: 'No entry yet.', sizes: [size('screens/k-empty-1440.webp', 1440, 700)] },
    ],
    built: [{ slice: 'S-001', shots: [{ state: null, shows: '', sizes: [size('screens/s-001-k-1440.webp', 1440, 910)] }] }],
  })
  Object.assign(ulmo, { drawn: false, by: 'S-002', why: 'It is <one> sentence.' })
  return { screens: [kelder, ulmo] }
}

test('a screen is drawn from the places the plan gives, whatever its parts are called', () => {
  const p = load(samplePlan(), null)
  p.open('#screen-aaa-kelder')
  const html = p.text('area-body')
  assert.match(html, /class="pl-bar"><i><\/i><i><\/i><i><\/i><span>\/kelder</)
  assert.match(html, /<div class="pl-col pl-left"><div class="pl-box"[^>]*><button[^>]*data-act="part"[^>]*><b>Zorv<\/b><span class="k">1 feature</)
  assert.match(html, /<div class="pl-col pl-drawer">[\s\S]*<b>Mip<\/b>[\s\S]*<a class="small" href="#screen-aaa-ulmo">Opens Ulmo<\/a>/)
  assert.ok(html.indexOf('>Zorv ') < html.indexOf('id="feature-aaa-01"') && html.indexOf('id="feature-aaa-01"') < html.indexOf('id="feature-aaa-02"'), 'the features stand under their part')
  assert.doesNotMatch(html, /Not drawn yet/, 'nothing is missing before there is a list of drawings')
  p.open('#screen-aaa-ulmo')
  assert.doesNotMatch(p.text('area-body'), /<i><\/i>/, 'a screen without an address is no browser window')
})

test('pressing a part shows only its features, and pressing it again shows all', () => {
  const p = load(samplePlan(), null)
  p.open('#screen-aaa-kelder')
  const press = (i) => p.evaluate(`ACTIONS.part({ dataset: { id: 'AAA/kelder', i: '${i}' } })`)
  press(1)
  assert.match(p.text('area-body'), /data-i="1" aria-pressed="true"/)
  assert.ok(!p.text('area-body').includes('id="feature-aaa-01"') && p.text('area-body').includes('id="feature-aaa-02"'))
  assert.match(p.text('area-body'), /Only what belongs to “Mip”/)
  press(1)
  assert.ok(p.text('area-body').includes('id="feature-aaa-01"'))
  press(1)
  p.open('#feature-aaa-01')
  assert.ok(p.text('area-body').includes('id="feature-aaa-01"'), 'a link to a feature finds it')
})

test('the pictures of a screen: as drawn and as built, in each state, wide and on a phone', () => {
  const p = load(samplePlan(), PROGRESS, { sources: withPictures() })
  p.open('#screen-aaa-kelder')
  const html = p.text('area-body')
  assert.equal(badTag(html), null)
  assert.match(html, /As drawn[\s\S]*src="screens\/k-1440\.webp" alt="Three entries\."[\s\S]*src="screens\/k-390\.webp"[\s\S]*As built by <a href="#slice-s-001">S-001<\/a>[\s\S]*src="screens\/s-001-k-1440\.webp"/)
  assert.ok(!html.includes('k-empty'), 'one state at a time')
  p.evaluate("ACTIONS.shot({ dataset: { k: 'AAA/kelder', i: '1' } })")
  assert.match(p.text('area-body'), /src="screens\/k-empty-1440\.webp" alt="No entry yet\."/)

  p.evaluate("openZoom('AAA/kelder', 'screens/k-1440.webp')")
  assert.match(p.text('zoom'), /1 of 4[\s\S]*data-by="-1" disabled[\s\S]*src="screens\/k-1440\.webp"/)
  p.evaluate('drawZoom(1); drawZoom(1); drawZoom(1); drawZoom(1)')
  assert.match(p.text('zoom'), /As built by S-001[\s\S]*4 of 4[\s\S]*data-by="1" disabled/)
  assert.equal(badTag(p.text('zoom')), null)
})

test('every screen is in the gallery, and what is not drawn says why and who draws it', () => {
  const p = load(samplePlan(), PROGRESS, { sources: withPictures() })
  const html = p.open('#screens')
  assert.match(html, /1 of 2 screens drawn/)
  assert.match(html, /Not drawn yet<\/h2>[\s\S]*href="#screen-aaa-ulmo"><b>Ulmo<\/b>[\s\S]*It is &lt;one&gt; sentence\.[\s\S]*Slice <a href="#slice-s-002">S-002<\/a> draws it/)
  assert.match(html, /class="thumb"><img src="screens\/k-1440\.webp"/)
  assert.match(html, /thumb-plan" aria-hidden="true"/, 'the other one is a plan')
  assert.match(html, /<span class="tag">Slice S-002 draws it<\/span>/, 'it does not read as if it were drawn')
  assert.match(p.open('#overview'), /Screens<\/span><span class="v">2<\/span><span class="s">1 drawn, in 2 areas/)
  p.open('#screen-aaa-ulmo')
  assert.match(p.text('area-body'), /Not drawn yet\.[\s\S]*Slice <a href="#slice-s-002">/)
  const { screens } = withPictures()
  screens[1].by = null
  assert.match(load(samplePlan(), PROGRESS, { sources: { screens } }).open('#screens'), /No slice draws it yet/)
})

test('the pictures come before the list of what is missing, and a line on top leads down to it', () => {
  const p = load(samplePlan(), PROGRESS, { sources: withPictures() })
  const html = p.open('#screens')
  assert.match(html, /1 of 2 screens drawn\. <a href="#screens-undrawn">1 not drawn yet<\/a>/)
  assert.ok(html.indexOf('<img') < html.indexOf('id="screens-undrawn"'), 'an owner who opens the sheet sees screens, not a list')
  assert.match(p.open('#screens-undrawn'), /id="screens-undrawn"/, 'the link opens the same sheet')
  const { screens } = withPictures()
  screens.pop()
  const all = load(samplePlan(), PROGRESS, { sources: { screens } }).open('#screens')
  assert.match(all, /1 of 1 screen drawn\.</)
  assert.doesNotMatch(all, /screens-undrawn/)
})

test('a card shows a picture by the window it was taken in, not by how long the page is', () => {
  const { screens } = withPictures()
  screens[0].shots[0].sizes = [size('screens/k-1440.webp', 1440, 4200)]
  Object.assign(screens[1], { drawn: true, by: null, shots: [{ state: null, shows: '', sizes: [size('screens/u-390.webp', 390, 300)] }] })
  const html = load(samplePlan(), null, { sources: { screens } }).open('#screens')
  assert.match(html, /class="thumb"><img src="screens\/k-1440\.webp"/)
  assert.match(html, /class="thumb thumb-s"><img src="screens\/u-390\.webp"/)
})

test('the Overview shows every drawn screen, up to ten; four when fewer are drawn', () => {
  const cards = (all, drawn) => {
    const [one] = withPictures().screens
    const screens = Array.from({ length: all }, (_, i) => ({ ...one, id: `AAA/n${i}`, ...(i >= drawn && { drawn: false, shots: [] }) }))
    return load(samplePlan(), null, { sources: { screens } }).open('#overview').match(/class="sheetbox scr-card"/g).length
  }
  assert.deepEqual([cards(12, 7), cards(12, 12), cards(12, 1), cards(2, 1)], [7, 10, 4, 2])
})

test('a plan with nothing in its middle says so, and its last part takes the room', () => {
  const plan = samplePlan()
  plan.areas[0].screens[1].regions = [{ name: 'Brask', at: 'top', featureIds: ['AAA-02'] }, { name: 'Tuv', at: 'bottom', featureIds: [] }]
  const p = load(plan, null)
  p.open('#screen-aaa-ulmo')
  assert.match(p.text('area-body'), /<div class="pl-body pl-open"><div class="pl-row pl-top">/)
  p.open('#screen-aaa-kelder')
  assert.match(p.text('area-body'), /<div class="pl-body">/)
})

test('a group of screens says how many cards it holds, so that small groups can share a row, in the order of the plan', () => {
  const plan = samplePlan()
  plan.areas[1].screens = [{ id: 'mip', name: 'Mip', route: '/mip', regions: [{ name: 'Brask', at: 'top', featureIds: [] }] }]
  const html = load(plan, null).open('#screens')
  assert.deepEqual([...html.matchAll(/<section class="scr-set" id="(screens-\w+)"[^>]*style="--n: (\d+)"/g)].map((m) => m.slice(1)), [['screens-aaa', '2'], ['screens-bbb', '1']])
  assert.equal(badTag(html), null)
})

test('the page of one file shows the pictures it holds, and says which it does not', () => {
  const inside = standalone(page, { data: `window.ROADMAP = ${scriptJson(forPage(samplePlan(), withPictures()))}\n`, progress: '\n', pictures: { 'screens/k-1440.webp': 'data:image/webp;base64,AAAA' } })
  const p = openPage(inside)
  p.open('#screen-aaa-kelder')
  assert.match(p.text('area-body'), /src="data:image\/webp;base64,AAAA"/)
  assert.match(p.text('area-body'), /This picture is not in this one file/)
  p.evaluate("openZoom('AAA/kelder', 'screens/k-1440.webp')")
  assert.match(p.text('zoom'), /1 of 1/)
})

test('an area shows its screens, and each feature once', () => {
  const p = load(samplePlan(), PROGRESS, { sources: withPictures() })
  p.open('#area-aaa')
  const html = p.text('area-body')
  assert.equal(html.match(/class="sheetbox scr-card"/g).length, 2)
  assert.equal(html.match(/id="feature-aaa-02"/g).length, 1)
  assert.match(html, /Ulmo<\/a><\/h3><div class="row small muted"><span>Also here:<\/span><div class="chips"><a class="chip" href="#feature-aaa-02"/)
  assert.match(p.text('rail'), /class="rail-sub" href="#screen-aaa-kelder"/)
  const plan = samplePlan()
  plan.areas[0].screens.pop()
  delete plan.areas[0].screens[0].regions[1].opens
  const one = load(plan, null)
  one.open('#area-aaa')
  assert.match(one.text('area-body'), /class="plan"[\s\S]*id="feature-aaa-02"/, 'an area with one screen is that screen')
})

test('a step of an example and of the flow shows its screen', () => {
  const plan = samplePlan()
  plan.examples[0].steps[0].screen = 'AAA/kelder'
  plan.flow[0].screen = 'ulmo'
  const p = load(plan, null)
  assert.match(p.open('#examples'), /class="step-shot" href="#screen-aaa-kelder"/)
  assert.match(p.open('#flow'), /class="step-shot" href="#screen-aaa-ulmo"/)
})

// ------------------------------------------------------------------ what is not built now, the flow, the words
test('what is parked, the owner’s own order and the project’s words are on the page, outside every count', () => {
  const own = {
    parked: [{ id: 'AAA-09', title: 'A third thing', why: 'Nobody asked for it.', area: 'AAA' }],
    ownerFlow: [{ n: 1, title: 'Pay first', what: 'People pay before they see it.' }],
    changes: [{ from: 'Pay first', to: 'Try first', why: 'People leave at a wall.' }],
  }
  const plan = { ...samplePlan(), words: [{ word: 'Kelder', meaning: 'Where things lie', not: 'cellar' }, { word: 'Ulmo', meaning: 'A tree' }] }
  const p = load(plan, null, { sources: { own } })
  assert.match(p.open('#product'), /Words we use[\s\S]*<dt>Kelder<\/dt><dd>Where things lie <span class="muted small">Not: cellar<\/span><\/dd><dt>Ulmo<\/dt><dd>A tree<\/dd>/)
  p.open('#area-aaa')
  assert.match(p.text('area-body'), /<summary>Not part of this build <span class="k">1<\/span>[\s\S]*A third thing[\s\S]*Why not: Nobody asked for it\./)
  assert.match(p.text('area-body'), />2 features</)
  p.open('#area-bbb')
  assert.doesNotMatch(p.text('area-body'), /Not part of this build/)
  assert.match(p.text('area-body'), /No features in this area yet/)
  assert.match(p.open('#flow'), /You had:<\/span> Pay first[\s\S]*<b>Try first<\/b>[\s\S]*People leave at a wall\.[\s\S]*The order you had in mind/)
})

test('an area of which nothing is built says so and opens what was thought of', () => {
  const own = { parked: [{ id: 'BBB-09', title: 'A third thing', why: 'It is another product.', area: 'BBB' }] }
  const p = load(samplePlan(), null, { sources: { own } })
  p.open('#area-bbb')
  assert.match(p.text('area-body'), /Nothing of this area is part of this build\.[\s\S]*<details class="xp" open><summary>Not part of this build[\s\S]*A third thing/)
  assert.doesNotMatch(p.text('area-body'), /They arrive with the plan/)
})

/** The sample with a second version: one feature with what is done until then, and one that nobody builds yet. */
function later() {
  const plan = samplePlan()
  const more = (id, area, extra) => ({ ...plan.features[0], id, area, title: `Feature ${id}`, release: 'V1', dependsOn: [], ...extra })
  plan.releases.push({ id: 'V1', title: 'Second version', goal: 'Teams can use it' })
  plan.features.push(more('AAA-03', 'AAA', { until: 'The team sends the list by email.' }), more('BBB-01', 'BBB'))
  plan.slices.push({ ...plan.slices[1], id: 'S-003', title: 'Slice S-003', milestone: 'M1', featureIds: ['AAA-03'] })
  plan.milestones.push({ ...plan.milestones[0], id: 'M1', title: 'Sharing', release: 'V1', sliceIds: ['S-003'] })
  return plan
}

test('the decisions that wait for the owner are on the Overview, the one that is needed first on top', () => {
  const plan = later()
  const ask = (id, title, holdsUp) => ({ ...plan.decisions[0], id, title, holdsUp })
  plan.decisions = [ask('D01', 'Which voice', { what: 'Nothing waits.' }), ask('D02', 'Which bank', { milestone: 'M1', what: 'Paying by card.' }), ask('D03', 'Which name', { milestone: 'M0' }), { ...ask('D04', 'Settled'), status: 'default' }]
  const p = load(plan, PROGRESS)
  const overview = p.open('#overview')
  assert.doesNotMatch(load(plan, { ...PROGRESS, ownerActions: [] }).open('#overview'), /Nothing waits for you|Nothing to do now/, 'three answers do wait')
  assert.match(load(plan, { ...PROGRESS, ownerActions: [] }).open('#overview'), /No account, key, payment or approval is waiting\./)
  const part = overview.slice(overview.indexOf('id="overview-choices"'), overview.indexOf('id="overview-releases"'))
  assert.deepEqual([...part.matchAll(/href="#decision-(d\d+)"/g)].map((m) => m[1]), ['d03', 'd02', 'd01'])
  assert.match(part, /Needed for milestone <a href="#milestone-m1">M1, Sharing<\/a>\. Paying by card\./)
  p.open('#decision-d02')
  assert.match(p.text('dlist'), /What waits for it[\s\S]*<details class="xp" open><summary>Options/)
  assert.doesNotMatch(p.text('dlist'), /id="decision-d04"/, 'a link to one of them keeps the short list')
  p.open('#decision-d04')
  assert.match(p.text('dlist'), /id="decision-d04"/)
})

test('what comes later says what is done until then, and when it comes', () => {
  const p = load(later(), PROGRESS)
  const overview = p.open('#overview')
  assert.match(overview, /<h3 class="h3">First version<\/h3><span class="muted small">2 slices in 1 milestone · 2 features<\/span>/)
  assert.match(overview, /href="#roadmap-later">What comes later, and what is done until then <span class="k">1<\/span>/)
  const roadmap = p.open('#roadmap-later')
  assert.match(roadmap, /Feature AAA-03<\/b><\/a><\/span><span>Until then: The team sends the list by email\.<\/span><span class="small muted">Comes with <a href="#slice-s-003">S-003<\/a>, milestone <a href="#milestone-m1">M1, Sharing/)
  assert.doesNotMatch(roadmap, /Feature BBB-01/, 'what no slice builds is not promised')
  assert.doesNotMatch(load(samplePlan(), PROGRESS).open('#roadmap'), /roadmap-later/)
})

test('what people do in another way until it comes stands apart from what is only added later', () => {
  const plan = later()
  plan.slices[2].featureIds.push('BBB-01')
  const html = load(plan, PROGRESS).open('#roadmap-later')
  assert.equal(badTag(html), null)
  const [, missed, others] = html.slice(html.indexOf('id="roadmap-later"')).split('sheetbox pad stack')
  assert.match(missed, /Done in another way until then <span class="k">1<[\s\S]*Feature AAA-03<\/b>/)
  assert.match(others, /Comes on top later <span class="k">1<[\s\S]*Feature BBB-01<\/b>/)
  assert.doesNotMatch(others.split('</section>')[0], /Until then/)
  assert.doesNotMatch(load(later(), PROGRESS).open('#roadmap-later'), /Comes on top later/, 'one kind needs no heading')
})

test('every slice stands under the name of its milestone', () => {
  const p = load(later(), PROGRESS)
  p.open('#roadmap')
  const rows = [...p.text('sl-table').matchAll(/<tr class="tr-g"><th colspan="7" scope="rowgroup"><span>([^<]*)|id="slice-(s-\d+)"/g)].map((m) => m[1]?.trim() || m[2])
  assert.deepEqual(rows, ['M0 · Foundations', 's-001', 's-002', 'M1 · Sharing', 's-003'])
})

test('the terms are explained in the words of the process file', () => {
  const terms = termsOf('- A **slice** is a set of features\n  for one session. It is small.\n- An **epoch** is long.\n')
  assert.deepEqual(terms, { slice: 'A slice is a set of features for one session.', epoch: 'An epoch is long.' })
  const plan = { ...samplePlan(), process: { terms } }
  assert.match(load(plan, null).open('#roadmap'), /A slice is a set of features for one session\./)
})

test('there is a forecast only when the owner asked for one, and only from what was measured', () => {
  const progress = { ...PROGRESS, status: { slices: { 'S-001': 'validated' } }, actuals: { ...PROGRESS.actuals, bySlice: { 'S-001': { roles: {}, totalMin: 90 } } } }
  assert.doesNotMatch(load(later(), progress).open('#roadmap'), /Forecast/)
  const asked = (n, plan = later()) => load(plan, progress, { page: withSettings(`data-words="project" data-forecast="${n}"`) }).open('#roadmap')
  assert.match(asked(2), /Not enough is measured yet[\s\S]*A forecast needs 2 finished slices with their time; there is 1\./)
  const html = asked(1)
  assert.match(html, /From 1 measured slice, as of Jan 11, 2030[\s\S]*First version<\/dt><dd>1 slice left: about 2 to 2 hours of the agents’ work/)
  const plan = later()
  plan.milestones.pop()
  plan.slices.pop()
  assert.match(asked(1, plan), /Second version<\/dt><dd>Not cut into slices yet, so nothing can be said/)
})

test('the parts of the system are drawn and told in words, also when they ask each other in a circle', () => {
  const part = (id, ...to) => ({ id, name: `Part ${id}`, kind: 'service', what: 'Does one thing', calls: to.map((x) => ({ to: x, what: `Asks ${x}` })) })
  const own = { system: [part('web', 'api'), part('api', 'store', 'mail'), part('store', 'api'), part('mail')] }
  const html = load(samplePlan(), PROGRESS, { sources: { own } }).open('#process')
  assert.equal(badTag(html), null)
  assert.equal(html.match(/<foreignObject/g).length, 4)
  assert.match(html, /<b>Part api<\/b>: Does one thing<\/span><span class="small">asks <b>Part store<\/b>: Asks store/)
  assert.match(html, /The way of a slice[\s\S]*data-s="implemented"[\s\S]*<span class="v">1<\/span>/)
  assert.doesNotMatch(load(samplePlan(), PROGRESS).open('#process'), /What the product is made of/)
})

test('the competitor that has most of what we plan comes first, and notes open in place', () => {
  const plan = samplePlan()
  const [one] = plan.digest.competitors
  plan.digest.competitors.push({ ...one, id: 'two', name: 'Two', notesFile: 'research/research_notes/one.md' })
  plan.matrix.competitors = [{ id: 'one', ratings: { list: { level: 'none' } } }, { id: 'two', ratings: { list: { level: 'full' } } }]
  const p = load({ ...plan, notes: { 'research/research_notes/one.md': '# Title\n\nWords with AAA-01.' } }, null)
  const html = p.open('#research')
  assert.ok(html.indexOf('id="competitor-two"') < html.indexOf('id="competitor-one"'))
  assert.match(html, /<details class="xp" data-notes="research\/research_notes\/one\.md"><summary>The full notes/)
  assert.match(p.evaluate("md(R.notes['research/research_notes/one.md'])"), /<h3 class="h3">Title<\/h3><p>Words with <a href="#feature-aaa-01"/)
  assert.match(load(plan, null).open('#research'), /Full notes: <code>research\/research_notes\/one\.md/, 'without its text the file is named')
})

test('a button that is being pressed is not drawn anew under the finger', () => {
  const p = load(samplePlan(), PROGRESS)
  p.open('#overview')
  const reviewed = () => /(\d+) features? of/.exec(p.text('review-status'))[1]
  p.fire('mousedown')
  p.evaluate("noteTyped('feature', 'AAA-01', 'Smaller'); noteTyped('feature', 'AAA-01', 'Smaller', true)")
  assert.deepEqual([p.evaluate("RV.feature.get('AAA-01').note"), reviewed()], ['Smaller', '0'], 'the note is saved, the buttons wait')
  p.evaluate('RV.pressed = false; refreshReview()')
  assert.equal(reviewed(), '1')
})

