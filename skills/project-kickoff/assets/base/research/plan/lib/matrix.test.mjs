import assert from 'node:assert/strict'
import { test } from 'node:test'

import { file, projectWith, script } from './testing.mjs'

const strict = (t, change) => script('build-roadmap.mjs', projectWith(t, change), '--strict')
const slices = (docs) => file(docs, 'slices.json').slices

const testMatrix = {
  systems: ['windows', 'linux', 'macos'],
  browsers: ['chromium', 'firefox', 'webkit'],
  viewports: [{ name: 'phone', width: 360, height: 740 }, { name: 'desktop', width: 1920, height: 1080 }],
}
/** The sample plan with the setting, and with what `change` makes of its two matrices. */
const tested = (t, change = () => {}) =>
  strict(t, (docs) => {
    docs['research/delivery/delivery.config.json'] = { plan: { testMatrix } }
    const all = file(docs, 'milestones.json').milestones
    for (const m of all) m.matrix = { os: [...testMatrix.systems], browsers: [...testMatrix.browsers], viewports: [...testMatrix.viewports], policy: 'All of it.' }
    change(all, docs)
  })

test('every milestone is tested on all systems, browsers and sizes of the setting, or says why not', (t) => {
  assert.equal(tested(t).status, 0)

  const less = tested(t, ([m]) => Object.assign(m.matrix, { os: ['Windows 11'], browsers: ['chromium'], viewports: [testMatrix.viewports[1]] }))
  assert.equal(less.status, 1)
  assert.match(less.stderr, /M0: its matrix lacks linux, macos, firefox, webkit, phone: add them, or give the reason/)

  const leftOut = [{ what: 'macos', why: 'The till runs on Windows only.' }, { what: 'linux', why: 'The same.' }]
  assert.equal(tested(t, ([m]) => Object.assign(m.matrix, { os: ['windows (till, version 11)'], leftOut })).status, 0)
  assert.match(tested(t, ([m]) => Object.assign(m.matrix, { os: ['windows'], leftOut: [leftOut[0], { what: 'linux' }] })).stderr, /leaves out linux without a reason/)
  assert.match(tested(t, ([m]) => (m.matrix.leftOut = [{ what: 'opera', why: 'Nobody has it.' }])).stderr, /leaves out "opera", which plan\.testMatrix does not name/)
})

test('one browser is left out on one system, with its reason, and only a browser of the setting on a system of it', (t) => {
  const leave = (one) => tested(t, ([m]) => (m.matrix.leftOut = [{ what: 'webkit', on: 'windows', why: 'Nobody uses it there.', ...one }]))
  assert.equal(leave({}).status, 0, 'the browser itself stays in the matrix, for the other systems')
  assert.match(leave({ why: '' }).stderr, /leaves out webkit on windows without a reason/)
  for (const wrong of [{ on: 'beos' }, { what: 'macos' }, { what: 'phone' }, { on: '' }])
    assert.match(leave(wrong).stderr, /leaves out .* on .*: that takes a browser and a system of plan\.testMatrix/, JSON.stringify(wrong))
  const twice = tested(t, ([m]) => Object.assign(m.matrix, { browsers: ['chromium', 'firefox'], leftOut: [{ what: 'webkit', on: 'windows', why: 'Nobody.' }] }))
  assert.match(twice.stderr, /its matrix lacks webkit/, 'left out on one system is not left out everywhere')
})

test('a matrix without browsers fits a product without screens, and nothing else', (t) => {
  const bare = ([m]) => Object.assign(m.matrix, { browsers: [], viewports: [] })
  assert.equal(tested(t, bare).status, 0)
  const screens = tested(t, (all, docs) => {
    bare(all)
    slices(docs)[0].uiTooling = 'app'
    slices(docs)[0].writeSet = ['frontend/**']
  })
  assert.match(screens.stderr, /M0: has slices with a user interface, but its matrix names no browser and no screen size/)
})

test('a milestone that is done keeps the matrix it was tested with', (t) => {
  const { stderr } = tested(t, ([m]) => Object.assign(m, { status: 'done', matrix: { ...m.matrix, os: ['linux'] } }))
  assert.doesNotMatch(stderr, /its matrix lacks/)
})
