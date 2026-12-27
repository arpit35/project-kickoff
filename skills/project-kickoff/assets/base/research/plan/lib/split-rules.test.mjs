import assert from 'node:assert/strict'
import { test } from 'node:test'

import { checkPlan } from './check.mjs'
import { loadPlan } from './plan.mjs'
import { rulesInWords, shareOf } from './split-rules.mjs'
import { file, make, projectWith } from './testing.mjs'

const features = (docs) => file(docs, 'features/ONE.json').features
const slices = (docs) => file(docs, 'slices.json').slices
const texts = (lines) => lines.map((l) => l.text)

/** ONE-01 with three rules and two states, built by S-002 and S-003. */
const split = (rules, change = () => {}) => (docs) => {
  Object.assign(features(docs)[0], { behaviour: ['It opens.', 'It saves.', 'It shares.'], states: ['Empty: says so.', 'Shared: shows with whom.'] })
  slices(docs)[1].acceptance = ['ONE-01 #1']
  Object.assign(slices(docs)[2], { featureIds: ['ONE-01', 'ONE-02'], acceptance: ['ONE-01 #2'] })
  file(docs, 'slices.json').featureSplits = [{ featureId: 'ONE-01', sliceIds: ['S-002', 'S-003'], reason: 'Too much at once.', ...(rules && { rules }) }]
  change(docs)
}
const WHOLE = { 'S-002': { behaviour: [1, 2], states: [1] }, 'S-003': { behaviour: [2, 3], states: [2] } }
/** The end of ONE-01 moved to a feature of the next release. */
const cut = (restOf, change = () => {}) => (docs) => {
  Object.assign(features(docs)[0], { behaviour: ['It opens.', 'It saves.', 'It shares.'], states: ['Empty: says so.'] })
  file(docs, 'milestones.json').releases.push({ id: 'R2', title: 'Second', goal: 'More.' })
  features(docs).push(make.feature('ONE-03', { release: 'R2', dependsOn: ['ONE-01'], ...(restOf && { restOf }) }))
  change(docs)
}
const load = (t, change) => loadPlan(projectWith(t, change))
const check = (t, change) => checkPlan(load(t, change))
const about = (found, id) => found.filter((line) => line.includes(id))

test('a feature that several slices build says which of them builds which rule', (t) => {
  const sound = check(t, split(WHOLE))
  assert.deepEqual([sound.errors, sound.gaps], [[], []])
  const none = check(t, split(null))
  assert.match(none.gaps.join('\n'), /featureSplits ONE-01: "rules" gives no slice behaviour 1, 2, 3 and states 1, 2\. Say which half.*"rules": \{ "S-002": \{ "behaviour": \[…\]/)
  const lost = check(t, split({ ...WHOLE, 'S-003': { behaviour: [2], states: [] } }))
  assert.match(lost.gaps.join('\n'), /featureSplits ONE-01: "rules" gives no slice behaviour 3 and states 2$/m)
})

test('a share that names something that is not there contradicts the plan', (t) => {
  for (const [rules, expected] of [
    [{ ...WHOLE, 'S-001': { behaviour: [1] } }, /"rules" names S-001, which does not build it/],
    [{ ...WHOLE, 'S-002': { behaviour: [4] } }, /ONE-01 has no behaviour 4/],
    [{ ...WHOLE, 'S-002': { states: ['1'] } }, /ONE-01 has no states "1"/],
    [{ ...WHOLE, 'S-002': { rules: [1] } }, /"rules" is no list of rules; there are behaviour and states/],
    [{ ...WHOLE, 'S-002': { behaviour: 1 } }, /"behaviour" must be a list of numbers/],
    [[1, 2], /"rules" must give each slice its lines/],
  ])
    assert.match(check(t, split(rules)).errors.join('\n'), expected)
})

test('a plan whose building has begun gets a note instead, and none for what is built', (t) => {
  const begun = (status) => split(null, (docs) => {
    slices(docs)[0].status = 'validated'
    for (const s of slices(docs).slice(1)) s.status = status
  })
  const open = check(t, begun('planned'))
  assert.deepEqual(open.gaps, [])
  assert.equal(about(open.notes, '"rules" gives no slice').length, 1)
  assert.deepEqual(about(check(t, begun('implemented')).notes, '"rules"'), [])
})

test('a slice sees its own rules, those built before it and those that come later', (t) => {
  const plan = load(t, split(WHOLE))
  const of = (id) => shareOf(plan.slices.find((s) => s.id === id), plan.features[0], plan)
  const [first, second] = [of('S-002'), of('S-003')]
  assert.deepEqual(texts(first.own), ['It opens.', 'It saves.', 'Empty: says so.'])
  assert.deepEqual(texts(first.later), ['It shares.', 'Shared: shows with whom.'])
  assert.deepEqual(first.later[0].by, ['S-003'])
  assert.deepEqual([texts(second.before), texts(second.later)], [['It opens.', 'Empty: says so.'], []])
  const fix = shareOf({ id: 'S-004', kind: 'fix', featureIds: ['ONE-01'] }, plan.features[0], plan)
  assert.equal(fix.own.length, 5, 'a repair may touch every rule')
  assert.equal(rulesInWords(plan.featureSplits[0]), 'S-002: behaviour 1, 2 and states 1; S-003: behaviour 2, 3 and states 2')
})

test('a rule that waits for a later release is named by the feature that takes it over', (t) => {
  const rest = [{ featureId: 'ONE-01', behaviour: [3] }]
  const sound = check(t, cut(rest))
  assert.deepEqual([sound.errors, sound.gaps], [[], []])
  const plan = load(t, cut(rest))
  const share = shareOf(plan.slices[1], plan.features[0], plan)
  assert.deepEqual([texts(share.own), texts(share.later), share.later[0].by], [['It opens.', 'It saves.', 'Empty: says so.'], ['It shares.'], ['ONE-03']])

  for (const [restOf, kind, expected] of [
    ['ONE-01', 'errors', /"restOf" must be a list/],
    [[{ featureId: 'ONE-09', behaviour: [1] }], 'errors', /"restOf" names feature ONE-09, which does not exist/],
    [[{ featureId: 'ONE-03', behaviour: [1] }], 'errors', /"restOf" names feature ONE-03, which is this one/],
    [[{ featureId: 'ONE-01', behaviour: [9] }], 'errors', /ONE-01 has no behaviour 9/],
    [[{ featureId: 'ONE-01' }], 'gaps', /"restOf" ONE-01 names no line of it/],
    [[{ featureId: 'ONE-02', behaviour: [1] }], 'gaps', /takes over rules of ONE-02: add it to "dependsOn"/],
  ])
    assert.match(check(t, cut(restOf))[kind].join('\n'), expected)
  const early = check(t, (docs) => (features(docs)[0].restOf = [{ featureId: 'ONE-03', behaviour: [1] }], cut(null)(docs)))
  assert.match(early.gaps.join('\n'), /ONE-01: takes over rules of ONE-03, which comes in a later release/)
})

test('a rule that waits is not built by a slice of the first half as well', (t) => {
  const both = split(WHOLE, (docs) => {
    file(docs, 'milestones.json').releases.push({ id: 'R2', title: 'Second', goal: 'More.' })
    features(docs).push(make.feature('ONE-03', { release: 'R2', dependsOn: ['ONE-01'], restOf: [{ featureId: 'ONE-01', behaviour: [3] }] }))
  })
  assert.match(check(t, both).gaps.join('\n'), /featureSplits ONE-01: behaviour 3 waits for ONE-03, and S-003 builds it: keep one of the two/)
})

test('a text that only points at the other half is found', (t) => {
  const says = (behaviour, more = {}) =>
    cut(null, (docs) => {
      features(docs).at(-1).behaviour = behaviour
      Object.assign(docs['research/delivery/delivery.config.json'], more)
    })
  for (const text of ['The criteria come from ONE-01. Its rules hold here as they stand there.', 'A rule that no criterion asks for is built later.', 'The rest comes with ONE-01.'])
    assert.match(check(t, says([text])).gaps.join('\n'), /ONE-03: says ".*", and no brief can hold a rule that is not named/, text)
  assert.deepEqual(check(t, says(['It shares what ONE-01 saved.', 'The rest is in the archive.'])).gaps, [])
  const german = check(t, says(['Die Regeln von ONE-01 gelten hier.'], { plan: { language: 'de' } }))
  assert.match(german.notes.join('\n'), /ONE-03: names ONE-01 of an earlier release: if rules of it wait/)
})
