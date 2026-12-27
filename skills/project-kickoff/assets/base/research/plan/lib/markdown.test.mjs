// What the readable copies of the plan hold.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { file, projectWith, script } from './testing.mjs'

test('the readable copies hold the screens of an area, what is parked, and what serves until a feature comes', (t) => {
  const root = projectWith(t, (docs) => {
    const area = file(docs, 'areas.json').areas[0]
    delete area.regions
    delete area.route
    area.screens = [{ id: 'board', name: 'The board', route: '/', access: 'everybody', states: ['empty'], regions: [{ name: 'List', at: 'center', featureIds: ['ONE-01', 'ONE-02'] }] }]
    const doc = file(docs, 'features/ONE.json')
    doc.parked = [{ id: 'ONE-09', title: 'A map', simple: 'Where it is.', why: 'Nobody asked.' }]
    doc.features[1].until = 'They ask on the phone.'
  })
  script('build-roadmap.mjs', root)
  const copy = readFileSync(join(root, 'research/plan/features/ONE.md'), 'utf8')
  assert.match(copy, /\| ONE\/board \| The board \| \/ \| everybody \| empty \| List: ONE-01, ONE-02 \|/)
  assert.match(copy, /\*\*Until it is there\.\*\* They ask on the phone\./)
  assert.match(copy, /## Parked: not planned now, and not forgotten\n[^]*\| ONE-09 \| A map \| Nobody asked\. \|/)
})
