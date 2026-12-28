import assert from 'node:assert/strict'
import { test } from 'node:test'

import { designRecord } from '../../delivery/tools/lib/growing.mjs'
import { drawingsFor } from './check-screens.mjs'
import { checkPlan } from './check.mjs'
import { loadConfig, loadPlan } from './plan.mjs'
import { file, projectWith, script } from './testing.mjs'
import { conflict } from './write-sets.mjs'

const RECORD = 'docs/design/harbour'
const PRICE = { id: 'price', name: 'Kelder', route: '/one/:id', states: ['waits'], regions: [{ name: 'Zorv', at: 'top', featureIds: ['ONE-01'] }, { name: 'Mip', at: 'drawer', featureIds: ['ONE-02'], opens: 'done' }] }
const DONE = { id: 'done', name: 'Ulmo', route: null, regions: [{ name: 'Brask', at: 'full', featureIds: [] }] }

/** The sample plan with two screens: one is drawn, in its normal state and in another, and one is not. */
function screened(docs) {
  Object.assign(file(docs, 'areas.json').areas[0], { route: undefined, regions: undefined, screens: structuredClone([PRICE, DONE]) })
  const slices = file(docs, 'slices.json').slices
  Object.assign(slices[1], { uiTooling: 'app', drawings: ['ONE/price'] })
  Object.assign(slices[2], { uiTooling: 'app', drawings: ['ONE/price', 'ONE/done'], writeSet: ['src/three/**', `${RECORD}/**`] })
  docs['docs/design/README.md'] = '# Design\n\n**Design of record:** [Harbour](harbour/README.md)\n'
  docs[`${RECORD}/screens.json`] = {
    screens: [
      { screen: 'ONE/price', shows: 'The price with one job.', pictures: { 1440: 'screens/price-1440.webp', 390: 'screens/price-390.webp' }, source: 'drafts/price.html?state=ready', keep: 'The price is the largest text.' },
      { screen: 'ONE/price', state: 'waits', shows: 'The price while it is worked out.', pictures: { 1440: 'screens/price-waits-1440.webp' } },
      { screen: 'ONE/done', drawn: false, why: 'It has one sentence and one button.' },
    ],
  }
  for (const name of ['price-1440', 'price-390', 'price-waits-1440']) docs[`${RECORD}/screens/${name}.webp`] = 'picture'
  docs[`${RECORD}/drafts/price.html`] = '<p>A draft</p>'
}
const drawings = (docs) => docs[`${RECORD}/screens.json`].screens
const screens = (docs) => file(docs, 'areas.json').areas[0].screens
const plan = (t, change = () => {}) =>
  loadPlan(
    projectWith(t, (docs) => {
      screened(docs)
      change(docs)
    }),
  )

test('a plan whose screens are drawn, or say who draws them, is sound', (t) => {
  const { errors, gaps, notes } = checkPlan(plan(t))
  assert.deepEqual([errors, gaps], [[], []])
  assert.doesNotMatch(notes.join('\n'), /screens/)
})

const wrong = {
  'a part at a place that is none': [(docs) => (screens(docs)[0].regions[0].at = 'middle'), 'errors', /ONE\/price: "Zorv" stands at "middle"; it must be one of top, left, center/],
  'parts written as texts on a screen': [(docs) => (screens(docs)[0].regions = ['Header']), 'errors', /ONE\/price: "regions" must be a list of objects/],
  'an address that does not start at the root': [(docs) => (screens(docs)[0].route = 'one'), 'errors', /ONE\/price: "route" is "one"; it must be an address that starts with "\/"/],
  'two screens with one id': [(docs) => (screens(docs)[1].id = 'price'), 'errors', /the screen price stands there twice/],
  'a feature that is on no screen': [(docs) => (screens(docs)[0].regions[1].featureIds = []), 'gaps', /areas\.json ONE: no screen shows ONE-02/],
  'a part that opens a screen nobody planned': [(docs) => (screens(docs)[0].regions[1].opens = 'thanks'), 'errors', /ONE\/price "Mip": names the screen thanks/],
  'a step of an example on a screen nobody planned': [(docs) => (file(docs, 'examples.json').examples[0].steps[0].screen = 'ONE/gone'), 'errors', /examples\.json A step 1: names the screen ONE\/gone/],
  'a slice that names a screen nobody planned': [(docs) => file(docs, 'slices.json').slices[1].drawings.push('ONE/gone'), 'errors', /S-002 "drawings": names the screen ONE\/gone/],
  'a slice with an interface that names no screen': [(docs) => delete file(docs, 'slices.json').slices[1].drawings, 'gaps', /S-002: has an interface and no "drawings"/],
  'a chosen design without the list of drawings': [(docs) => delete docs[`${RECORD}/screens.json`], 'gaps', /harbour\/screens\.json: is missing/],
  'a screen the list does not name': [(docs) => drawings(docs).pop(), 'gaps', /ONE\/done: is not in it: name its pictures, or write "drawn": false and why/],
  'a screen without a drawing and without a reason': [(docs) => delete drawings(docs)[2].why, 'gaps', /ONE\/done: is not drawn, and "why" is empty/],
  'a screen without a drawing that no slice builds': [
    (docs) => {
      file(docs, 'slices.json').slices[2].drawings = ['ONE/price']
      screens(docs)[1].regions[0].featureIds = ['ONE-02']
    },
    'gaps',
    /ONE\/done: is not drawn, and no slice names it in "drawings"/,
  ],
  'a slice that has to draw and may not write there': [(docs) => file(docs, 'slices.json').slices[2].writeSet.pop(), 'gaps', /S-003: is the first to build ONE\/done, which is not drawn: it draws it, so its write set needs docs\/design\/harbour\/drafts\/one-done\.html and docs\/design\/harbour\/screens\/one-done\/\*\*$/m],
  'a screen that was built and has no picture': [(docs) => (file(docs, 'slices.json').slices[2].status = 'validated'), 'gaps', /ONE\/done: was built by S-003 and has no picture/],
  'a picture that is not there': [(docs) => delete docs[`${RECORD}/screens/price-390.webp`], 'errors', /ONE\/price: names the picture docs\/design\/harbour\/screens\/price-390\.webp, which is not there/],
  'a picture that nothing names': [(docs) => (docs[`${RECORD}/screens/old/price.png`] = 'picture'), 'errors', /screens\/old\/price\.png: is a picture that no screen in screens\.json names/],
  'a drawing of a screen that left the plan': [(docs) => (drawings(docs)[2].screen = 'ONE/thanks'), 'errors', /ONE\/thanks: is drawn, and areas\.json has no such screen/],
  'a drawing of a state that the plan does not know': [(docs) => (drawings(docs)[1].state = 'broken'), 'gaps', /ONE\/price "broken": is a state that areas\.json does not name/],
  'a picture that says nothing in words': [(docs) => (drawings(docs)[0].shows = ''), 'gaps', /ONE\/price: "shows" is empty/],
  'a width that is a word': [(docs) => (drawings(docs)[1].pictures = { wide: 'screens/price-waits-1440.webp' }), 'errors', /"wide" must be the width of the window in pixels/],
  'a picture from outside the record': [(docs) => (drawings(docs)[1].pictures[390] = '../other/a.png'), 'errors', /lies outside the design of record/],
  'a draft that is not there': [(docs) => delete docs[`${RECORD}/drafts/price.html`], 'errors', /names the draft docs\/design\/harbour\/drafts\/price\.html\?state=ready, which is not there/],
  'a list of drawings that is broken': [(docs) => (docs[`${RECORD}/screens.json`] = '{'), 'errors', /harbour\/screens\.json: is not valid JSON/],
}
for (const [name, [change, kind, message]] of Object.entries(wrong))
  test(`finds ${name}`, (t) => assert.match(checkPlan(plan(t, change))[kind].join('\n'), message))

test('a state without a picture is a note: the drawing of its screen is there', (t) => {
  const { gaps, notes } = checkPlan(plan(t, (docs) => screens(docs)[0].states.push('went wrong')))
  assert.deepEqual(gaps, [])
  assert.match(notes.join('\n'), /ONE\/price: no picture shows it in the state "went wrong"/)
})

test('a plan from before there were screens stays sound, and is told once what it misses', (t) => {
  const old = (docs) => Object.assign(file(docs, 'areas.json').areas[0], { route: 'one', regions: ['Zorv'] })
  const { errors, gaps, notes } = checkPlan(loadPlan(projectWith(t, old)))
  assert.deepEqual([errors, gaps], [[], []])
  assert.match(notes.join('\n'), /areas\.json: ONE has no "screens"/)
  const withSettings = (status) =>
    checkPlan(
      loadPlan(
        projectWith(t, (docs) => {
          old(docs)
          docs['research/delivery/delivery.config.json'].design = { record: null }
          for (const slice of file(docs, 'slices.json').slices) slice.status = status
        }),
      ),
    )
  assert.match(withSettings('planned').gaps.join('\n'), /areas\.json ONE: has an address and no "screens"/, 'a new plan is asked for them')
  // An upgrade brings the settings of the new version into a plan that slices were built from.
  const built = withSettings('validated')
  assert.deepEqual([built.errors, built.gaps], [[], []])
  assert.match(built.notes.join('\n'), /areas\.json: ONE has no "screens"/)
})

test('two slices that draw can run side by side when each names the places of its own screens', (t) => {
  const drawing = (writeSet) =>
    plan(t, (docs) => {
      screens(docs)[1].regions[0].featureIds = ['ONE-02']
      const [, second, third] = file(docs, 'slices.json').slices
      drawings(docs).splice(0, 2, { screen: 'ONE/price', drawn: false, why: 'It waits.' })
      for (const name of Object.keys(docs)) if (/harbour\/(screens|drafts)\//.test(name)) delete docs[name]
      second.writeSet.push(...writeSet('one-price'))
      Object.assign(third, { drawings: ['ONE/done'], writeSet: ['src/three/**', ...writeSet('one-done')] })
    })
  const narrow = drawing((name) => [`${RECORD}/drafts/${name}.html`, `${RECORD}/screens/${name}/**`, `${RECORD}/screens.json`])
  const found = checkPlan(narrow)
  assert.deepEqual([found.errors, found.gaps], [[], []])
  assert.doesNotMatch(found.notes.join('\n'), /side by side/)
  assert.equal(conflict(narrow.slices[1], narrow.slices[2], narrow.config.plan), null, 'the list of screens is a record that both add to')
  const wide = drawing(() => [`${RECORD}/**`])
  assert.match(checkPlan(wide).notes.join('\n'), /slices\.json: 2 slices may write all of docs\/design\/harbour \(S-002, S-003\), so no two of them can run side by side: name the paths of their screens instead, such as docs\/design\/harbour\/drafts\/one-price\.html and /)
  assert.match(conflict(wide.slices[1], wide.slices[2], wide.config.plan), /writes docs\/design\/harbour\/\*\*/)
})

test('the records that every slice adds to: the usual ones that are there, or those of the settings, and always the list of screens', (t) => {
  const records = (change) => loadConfig(projectWith(t, change)).plan.appendOnly
  assert.deepEqual(records((docs) => (docs['CHANGELOG.md'] = '# Changes\n')), ['CHANGELOG.md'])
  assert.deepEqual(records((docs) => (screened(docs), (docs['CHANGELOG.md'] = '# Changes\n'))), ['CHANGELOG.md', `${RECORD}/screens.json`])
  assert.deepEqual(records((docs) => (screened(docs), (docs['research/delivery/delivery.config.json'].plan = { appendOnly: ['NEWS.md'] }))), ['NEWS.md', `${RECORD}/screens.json`])
})

test('before a design is chosen, the plan is not asked for drawings', (t) => {
  const { errors, gaps } = checkPlan(
    plan(t, (docs) => {
      for (const name of Object.keys(docs)) if (name.startsWith('docs/')) delete docs[name]
      docs['docs/design/README.md'] = '# Design\n\n**Design of record:** none chosen yet.\n'
    }),
  )
  assert.deepEqual([errors, gaps], [[], []])
})

test('the design of record is found by the setting, by the page that names it, or by its list of drawings', (t) => {
  const root = projectWith(t, screened)
  assert.equal(designRecord(root, { design: { record: './docs/design/other/' } }), 'docs/design/other')
  assert.equal(designRecord(root, {}), RECORD)
  assert.equal(designRecord(projectWith(t, (docs) => ((docs['docs/design/README.md'] = '**Design of record:** `docs/design/quay/`, chosen by the owner.\n'), {}))), 'docs/design/quay')
  assert.equal(designRecord(projectWith(t, (docs) => (docs['docs/design/pier/screens.json'] = { screens: [] }))), 'docs/design/pier')
  assert.equal(designRecord(projectWith(t)), null)
})

test('a brief learns the pictures of its screens, and which screen its slice has to draw first', (t) => {
  const given = plan(t)
  const [price, done] = drawingsFor(given.slices[2], given)
  assert.deepEqual([price.screen, price.route, price.drawn, price.draws, price.by], ['ONE/price', '/one/:id', true, false, null])
  assert.deepEqual(
    price.pictures.map(({ state, width, file: path }) => [state, width, path]),
    [
      [null, '390', `${RECORD}/screens/price-390.webp`],
      [null, '1440', `${RECORD}/screens/price-1440.webp`],
      ['waits', '1440', `${RECORD}/screens/price-waits-1440.webp`],
    ],
  )
  assert.deepEqual([price.sources, price.keep], [[`${RECORD}/drafts/price.html?state=ready`], ['The price is the largest text.']])
  assert.deepEqual([done.screen, done.drawn, done.draws, done.by, done.why], ['ONE/done', false, true, 'S-003', 'It has one sentence and one button.'])
  assert.deepEqual(drawingsFor(given.slices[0], given), [])
})

test('what is not built now stands in the plan with its reason, and counts nowhere', (t) => {
  const park = (more) => (docs) => (file(docs, 'features/ONE.json').parked = [{ id: 'ONE-03', title: 'A second thing', why: 'Nobody asked for it yet.', ...more }])
  const sound = projectWith(t, park())
  const { status, stdout } = script('build-roadmap.mjs', sound, '--strict')
  assert.equal(status, 0)
  assert.match(stdout, /2 features/)
  assert.match(checkPlan(loadPlan(projectWith(t, park({ why: '' })))).gaps.join('\n'), /ONE\.json ONE-03: "why" is empty/)
  assert.match(checkPlan(loadPlan(projectWith(t, park({ id: 'ONE-02' })))).errors.join('\n'), /ONE-02: stands under "features" and under "parked"/)
  assert.deepEqual(checkPlan(loadPlan(projectWith(t, park({ asPlanned: { id: 'ONE-03', title: 'A second thing' } })))).errors, [])
  assert.match(checkPlan(loadPlan(projectWith(t, park({ asPlanned: 'see the old file' })))).errors.join('\n'), /ONE\.json ONE-03: "asPlanned" must be the feature as it stood/)
  const only = loadPlan(
    projectWith(t, (docs) => {
      file(docs, 'areas.json').areas.push({ id: 'TWO', name: 'Two', order: 2, purpose: 'Later.', whoUsesIt: 'Nobody yet.', route: null, regions: [] })
      docs['research/plan/features/TWO.json'] = { area: 'TWO', features: [], parked: [{ id: 'TWO-01', title: 'A third thing', why: 'It is another product.' }] }
    }),
  )
  assert.doesNotMatch(checkPlan(only).gaps.join('\n'), /TWO: has no features/)
})
