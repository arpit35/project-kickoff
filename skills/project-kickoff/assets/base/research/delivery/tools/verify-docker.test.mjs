// A step that starts containers needs memory in Docker's machine. A stand-in answers for Docker, so nothing here needs it.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { dockerRoom } from './lib/containers.mjs'
import { fake, names, sampleProject, TOGETHER } from './lib/testing-sample.mjs'
import { until } from './lib/testing.mjs'

const GiB = 1024 ** 3
/** Docker's answers for these containers: `[{ name, project, image, use, cap }]`, `use` as Docker writes it, `cap` in GB. */
const answers = (containers, total = 8) => ([what, ...rest]) => ({
  out: what === 'info' ? `${total * GiB}\n`
    : what === 'stats' ? containers.map((c) => JSON.stringify({ Name: c.name, MemUsage: `${c.use} / 8GiB` })).join('\n')
      : containers.filter((c) => rest.includes(c.name)).map((c) => `"/${c.name}" ${(c.cap ?? 0) * GiB} ${JSON.stringify(c.image ?? 'x')} ${JSON.stringify(c.project ? { 'com.docker.compose.project': c.project } : {})}`).join('\n'),
})
const room = (needGB, containers, total) => dockerRoom('tidepool', needGB, { ask: answers(containers, total) })

describe('room in Docker’s machine', () => {
  it('is what the running containers leave, and what one started by hand may still take of its limit counts too', () => {
    const ours = { name: 'tidepool-db-1', project: 'tidepool', use: '1.5GiB' }
    const theirs = { name: 'other-db-1', project: 'other', use: '2048MiB' }
    assert.equal(room(6, [ours]).fits, true)
    assert.deepEqual(room(6, []), { fits: true, needGB: 6, totalGB: 8, usedGB: 0, othersHoldIt: false, holders: [] })
    const taken = room(6, [ours, theirs])
    assert.deepEqual([taken.fits, taken.usedGB, taken.othersHoldIt], [false, 3.5, true], 'without theirs there would be room')
    assert.deepEqual(taken.holders, [
      { name: 'other', gb: 2, isOurs: false, end: 'docker compose -p other down' }, { name: 'tidepool', gb: 1.5, isOurs: true, end: 'docker compose -p tidepool down' },
    ], 'by project, the largest first')
    const byHand = { name: 'scan', image: 'registry.example/scan:1', use: '100MiB', cap: 4 }
    const held = room(5, [byHand])
    assert.deepEqual([held.fits, held.holders[0].gb, held.holders[0].end], [false, 4, 'docker stop scan'])
  })

  it('is not waited for when our own containers take it: by project, name or image', () => {
    for (const own of [{ name: 'a', project: 'tidepool-s-002' }, { name: 'tidepool-playwright' }, { name: 'brave_wing', image: 'tidepool-playwright' }]) {
      const r = room(6, [{ ...own, use: '3GiB' }, { name: 'x', project: 'other', use: '1GiB' }])
      assert.deepEqual([r.fits, r.othersHoldIt], [false, false], own.name)
    }
    assert.equal(room(9, [{ name: 'x', project: 'other', use: '1GiB' }]).othersHoldIt, false, 'a machine too small has room for nobody')
  })

  it('is not asked for when Docker does not answer: the step itself says so then', () => {
    assert.deepEqual(dockerRoom('tidepool', 6, { ask: () => ({ note: 'off' }) }), { fits: true, note: 'off' })
  })
})

/** Answers from a file, so that a test can take the containers down while a run waits. */
const DOCKER = `import { readFileSync } from 'node:fs'
const containers = JSON.parse(readFileSync(new URL('../docker.json', import.meta.url), 'utf8'))
const [what, ...rest] = process.argv.slice(2)
if (what === 'info') console.log(${8 * GiB})
for (const c of containers)
  if (what === 'stats') console.log(JSON.stringify({ Name: c.name, MemUsage: c.use + ' / 8GiB' }))
  else if (what === 'inspect' && rest.includes(c.name)) console.log('"/' + c.name + '" 0 "x" ' + JSON.stringify({ 'com.docker.compose.project': c.project }))
`

describe('a step that starts containers', TOGETHER, () => {
  const sample = (t, containers) => {
    const p = sampleProject(t, (verify) => {
      verify.steps = verify.steps.filter((s) => s.id !== 'secrets')
      verify.steps.push({ id: 'pictures', kind: 'docker', command: fake('pictures'), dockerMemoryGB: 6, inputs: ['web/**'] })
      verify.notChecked = [{ files: ['.gitignore', 'fake.mjs', '*.mjs'], why: 'they belong to the test' }]
    })
    const holds = (list) => p.repo.write('.fake/docker.json', list)
    holds(containers)
    const onPath = p.repo.program('docker', DOCKER)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    return { ...p, holds, onPath, args: (...more) => ['--slice', p.slice, '--check', ...more] }
  }

  it('waits for the containers of another project without the lock, says so, and goes on by itself', async (t) => {
    const p = sample(t, [{ name: 'x', project: 'other', use: '4GiB' }])
    const { child, done } = p.repo.startTool('verify', p.args(), p.onPath)
    let said = ''
    child.stdout.on('data', (text) => (said += text))
    await until(() => said.includes('"waiting":"room in Docker'), 'the line that says it waits')
    assert.match(said, /"waiting":"room in Docker[^\n]*pictures[^\n]*needs 6 GB[^\n]*other 4 GB/)
    assert.equal(JSON.parse((await p.repo.run('machine-lock', ['status'])).out).lock, 'free')
    assert.equal(names(p.repo.calls()).includes('pictures'), false)
    p.holds([])
    const r = await done
    assert.equal(r.last.final, true, r.out + r.err)
    assert.ok(names(p.repo.calls()).includes('pictures'))
  })

  it('stops for our own, names them with the command that ends them, and goes on when it is told to', async (t) => {
    const p = sample(t, [{ name: 'db', project: 'tidepool', use: '4GiB' }])
    const r = await p.repo.run('verify', p.args(), p.onPath)
    assert.deepEqual([r.code, r.last.stopped.by, r.last.stopped.steps], [4, 'containers', ['pictures']], r.out + r.err)
    assert.match(r.last.next.first, /tidepool 4 GB.*docker compose -p tidepool down.*--resume/)
    const still = await p.repo.run('verify', p.args('--resume'), p.onPath)
    assert.equal(still.last.final, true, 'who resumes has decided it')
  })
})
