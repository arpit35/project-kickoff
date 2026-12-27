import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import { file, make, projectWith, script } from './testing.mjs'

const features = (docs) => file(docs, 'features/ONE.json').features
const outline = (t, change) => {
  const root = projectWith(t, change)
  return { root, ...script('build-roadmap.mjs', root, '--outline') }
}

test('the outline tells an owner stage by stage what they get, without an id, and writes nothing', (t) => {
  const { root, status, stdout, stderr } = outline(t, (docs) => {
    features(docs)[0].simple = 'New bread? You take a photo (D01, §1.2) with its hash (SHA-256). Then you type its name.'
    file(docs, 'slices.json').slices[0].summary = 'The page stands, as ONE-02 needs it. The rest is for builders.'
    file(docs, 'milestones.json').milestones[1].goal = 'Mira finds today’s bread'
  })
  assert.equal(status, 0, stderr)
  assert.match(stdout, /^# Sample: the plan in short\n/)
  assert.match(stdout, /2 stages with 3 steps/)
  assert.match(stdout, /## 2\. Milestone M1\n\nMira finds today’s bread\.\n\n- \*\*Slice S-002\.\*\* New bread\? You take a photo with its hash \(SHA-256\)\.\n/)
  assert.match(stdout, /- \*\*Slice S-001\.\*\* The page stands, as "Feature ONE-02" needs it\.\n/)
  assert.doesNotMatch(stdout, /for builders|type its name|D01|§/)
  assert.equal(existsSync(join(root, 'research/plan/roadmap.json')), false)
})

test('it says what is not in the plan, and why', (t) => {
  const { stdout } = outline(t, (docs) => {
    docs['research/00-vision-brief.md'] += '- **5.1** Charts: a picture for each month. (assumed)\n- **5.2** It works offline.\n- **3.1** It runs on phones.\n'
    file(docs, 'areas.json').visionDeferred = [
      { ref: '§5.1', why: 'Nobody asked for one (G03). Looked at again in summer.' },
      { ref: '§5.2', why: 'There since the first version.' },
      { ref: '§3.1', why: 'Nothing to build for it.' },
    ]
    file(docs, 'slices.json').slices[1].scope.out = ['The second shop (S-003)', 'A map, a newsletter: left out (D08)']
    features(docs).push(make.feature('ONE-03', { title: 'A dark theme', priority: 'could' }), make.feature('ONE-04', { title: 'Invoices', release: 'R2' }))
    file(docs, 'milestones.json').releases.push({ id: 'R2', title: 'Later', goal: 'Shops send bills.' })
  })
  const left = stdout.slice(stdout.indexOf('## Not in it'))
  assert.match(left, /- Charts: a picture for each month\. Nobody asked for one\. Looked at again in summer\.\n/)
  assert.match(left, /- A map, a newsletter\n/)
  assert.match(left, /- A dark theme\n/)
  assert.match(left, /- \*\*Later\.\*\* Shops send bills\. So far: Invoices\.\n/)
  assert.doesNotMatch(left, /offline|phones|second shop/)
})

test('it names what is parked with its reason, and what the first users do until a later feature comes', (t) => {
  const { stdout } = outline(t, (docs) => {
    file(docs, 'features/ONE.json').parked = [
      { id: 'ONE-08', title: 'A voice assistant', simple: 'You talk.', why: 'Nobody asked for one (G03). Looked at again in summer.' },
      ...Array.from({ length: 30 }, (_, i) => ({ id: `ONE-${i + 10}`, title: `${'more and '.repeat(5)}thing ${i}`, why: 'Later.' })),
    ]
    features(docs).push(make.feature('ONE-04', { title: 'Invoices', release: 'R2', until: 'They write bills in their own program (D01).' }))
    file(docs, 'milestones.json').releases.push({ id: 'R2', title: 'Later', goal: 'Shops send bills.' })
  })
  const left = stdout.slice(stdout.indexOf('## Not in it'))
  assert.match(left, /- A voice assistant: nobody plans it now\. Nobody asked for one\. Looked at again in summer\.\n/)
  assert.match(left, /- and \d\d more that nobody plans now, under "Parked" in research\/plan\/features\/\n/)
  assert.match(left, /So far: Invoices \(until then: They write bills in their own program\)\.\n/)
  assert.ok(left.split(/\s+/).length < 160)
})

test('it stays short: a step tells its first feature and names the others, and small things left out are counted', (t) => {
  const { stdout } = outline(t, (docs) => {
    for (const n of [3, 4]) features(docs).push(make.feature(`ONE-0${n}`, { title: `Number ${n}`, simple: `Text ${n}.` }))
    file(docs, 'slices.json').slices[2].featureIds = ['ONE-04', 'ONE-02', 'ONE-03']
    file(docs, 'slices.json').slices[2].scope.out = Array.from({ length: 30 }, (_, i) => `${'more and '.repeat(10)}thing ${i}`)
  })
  assert.match(stdout, /- \*\*Slice S-003\.\*\* Text 4\. Also: Feature ONE-02; Number 3\.\n/)
  assert.match(stdout, /thing 0\n/)
  assert.match(stdout, /- and \d\d more, under "Out" in research\/plan\/slices\.md\n/)
  assert.ok(stdout.split(/\s+/).length < 400)
})

test('a release that is not cut yet names some of its features and counts the others', (t) => {
  const { stdout } = outline(t, (docs) => {
    for (let n = 10; n < 60; n++) features(docs).push(make.feature(`ONE-${n}`, { title: `Now, and later ${n}`, release: 'R2' }))
    file(docs, 'milestones.json').releases.push({ id: 'R2', title: 'Later', goal: 'More.' })
  })
  assert.match(stdout, /- \*\*Later\.\*\* More\. So far: Now, and later 10; Now, and later 11; .*; and \d\d more\.\n/)
  assert.ok(stdout.split(/\s+/).length < 200)
})

test('it asks what only the owner can answer, and says what happens without an answer', (t) => {
  const { stdout } = outline(t, (docs) => Object.assign(file(docs, 'decisions.json').decisions[0], { status: 'open', needsOwner: true }))
  assert.match(stdout, /## Questions for you\n\n- Where does the data live\? Until you answer, the plan says: A file\.\n/)
  const plain = outline(t, (docs) =>
    Object.assign(file(docs, 'decisions.json').decisions[0], { status: 'open', needsOwner: true, simple: 'We keep it on your computer (D01). Online would cost money' }),
  )
  assert.match(plain.stdout, /- Where does the data live\? We keep it on your computer\. Online would cost money\. Until you answer, the plan follows this recommendation\.\n/)
})

test('a large plan shows its first stages whole and the others in one line each', (t) => {
  const { stdout } = outline(t, (docs) => {
    const plan = file(docs, 'slices.json')
    for (let i = 10; i < 40; i++) {
      plan.slices.push(make.slice(`S-0${i}`, `M${i}`, { summary: `${'word '.repeat(60)}end.` }))
      file(docs, 'milestones.json').milestones.push(make.milestone(`M${i}`, [`S-0${i}`]))
    }
  })
  assert.match(stdout, /## 1\. Milestone M0\n/)
  assert.match(stdout, /\n## After that\n\n(- \*\*Milestone M\d+\.\*\* A user can do something new\.\n)+/)
  assert.match(stdout, /Milestone M39/)
  assert.ok(stdout.slice(0, stdout.indexOf('## After that')).split(/\s+/).length < 550, 'two minutes of reading')
})

test('what is built is only named', (t) => {
  const { stdout } = outline(t, (docs) => {
    Object.assign(file(docs, 'milestones.json').milestones[0], { status: 'done', goNoGo: { verdict: 'go', record: 'x.json' } })
    for (const [i, status] of [[0, 'validated'], [1, 'validated'], [2, 'planned']]) file(docs, 'slices.json').slices[i].status = status
  })
  assert.match(stdout, /Built already: Milestone M0\./)
  assert.match(stdout, /## 1\. Milestone M1\n/)
  assert.match(stdout, /- \*\*Slice S-002\*\* \(built\)\. In plain words\./)
})

test('a plan that contradicts itself has no outline', (t) => {
  const { status, stdout, stderr } = outline(t, (docs) => (file(docs, 'slices.json').slices[1].dependsOn = ['S-099']))
  assert.equal(status, 1)
  assert.equal(stdout, '')
  assert.match(stderr, /S-099, which does not exist/)
})
