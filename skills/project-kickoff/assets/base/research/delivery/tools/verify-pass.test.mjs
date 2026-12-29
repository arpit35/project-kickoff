// The pass of a milestone: everything runs once, in one record, whatever number of commands it takes.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { SYSTEMS } from './lib/config.mjs'
import { argsOf, fake, names, sampleProject, TOGETHER } from './lib/testing-sample.mjs'

const plan = (more = {}) => ({ milestones: [{ id: 'M1', status: 'testing', release: 'R1', ...more }, { id: 'M2', status: 'planned', release: 'R1', releaseGate: ['x'] }] })
function pass(t, milestones = plan(), change = () => {}) {
  const p = sampleProject(t, (verify) => {
    verify.steps = verify.steps.filter((s) => s.id !== 'secrets')
    verify.notChecked = [{ files: ['.gitignore', 'fake.mjs'], why: 'they belong to the test' }]
    change(verify)
  })
  p.repo.write('research/plan/milestones.json', milestones)
  p.of = (id) => (...args) => p.repo.run('verify', ['--slice', id, ...args])
  p.names = () => names(p.repo.calls()).sort()
  return p
}

describe('the pass of a milestone', TOGETHER, () => {
  it('has one record: what a part of it has shown on these files does not run a second time', async (t) => {
    const p = pass(t)
    const run = p.of('M1')
    p.repo.fake('api', { fail: ['tests/test_app.py'], always: true })
    const part = await run('--full', '--steps', 'e2e,api')
    assert.match(String(part.last.notFinal), /red: api.*not run yet: .*unit/, part.out + part.err)
    assert.deepEqual(p.names(), ['api', 'e2e'])
    const whole = await run('--full')
    assert.deepEqual(p.names(), ['build', 'guards', 'lint', 'types', 'unit'])
    assert.deepEqual([whole.last.red, whole.lines.find((l) => l.kept).kept], [['api'], ['api', 'e2e']], whole.out + whole.err)
    p.repo.fake('api', {})
    p.repo.write('api/tests/test_app.py', 'import app # repaired\n')
    const last = await run('--full', '--after-fix')
    assert.equal(last.last.final, true, last.out + last.err)
    assert.deepEqual(argsOf(p.repo.calls(), 'api')[0][0], 'tests/test_app.py')
  })

  it('refuses a second whole run, and a suite that ran whole; who has a reason leaves it in the record', async (t) => {
    const p = pass(t)
    const run = p.of('M1')
    p.repo.fake('e2e', { fail: ['e2e/team.spec.ts'], always: true })
    await run('--full')
    p.names()
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    for (const args of [['--full'], ['--full', '--steps', 'unit']]) {
      const no = await run(...args)
      assert.equal(no.code, 2, no.out)
      assert.match(no.err, /M1 .*--full --after-fix.*--again "<why>"/s)
    }
    assert.deepEqual(p.names(), [])
    const again = await run('--full', '--again', 'the database was another version')
    assert.deepEqual(again.last.again, ['the database was another version'], again.out + again.err)
    assert.deepEqual(p.names(), ['api', 'build', 'e2e', 'guards', 'lint', 'types', 'unit'])
    const green = await run('--full', '--steps', 'unit')
    assert.equal(green.code, 2)
    assert.match(green.err, /unit is green on these files already/)
    assert.equal((await run('--full', '--again')).code, 2)
  })

  it('may begin again when it had only come to its cheap checks', async (t) => {
    const p = pass(t)
    const run = p.of('M1')
    p.repo.fake('types', { red: true })
    assert.equal((await run('--full')).code, 4)
    p.repo.fake('types', {})
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    assert.equal((await run('--full')).last.complete, true)
  })

  it('ends with one complete run before a release, once the repairs are in or a no-go was mended', async (t) => {
    const p = pass(t)
    const run = p.of('M2')
    await run('--full')
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    assert.equal((await run('--full')).code, 2, 'the repairs come first')
    assert.deepEqual((({ final, complete }) => [final, complete])((await run('--full', '--after-fix')).last), [true, false])
    assert.deepEqual((({ final, complete }) => [final, complete])((await run('--full')).last), [true, true])
    assert.equal((await run('--full')).code, 2, 'and that one is the last')
    p.repo.write('research/plan/milestones.json', { milestones: [{ ...plan().milestones[1], goNoGo: { verdict: 'no-go' } }] })
    assert.equal((await run('--full')).code, 0)
  })

  it('has a step that only some systems need: elsewhere it is no part of the run, and says why', async (t) => {
    const here = SYSTEMS[process.platform] ?? process.platform
    const others = Object.values(SYSTEMS).filter((s) => s !== here)
    const p = pass(t, plan(), (verify) => {
      const step = { kind: 'e2e', modes: ['full'], cwd: 'web', tests: ['web/e2e/*.spec.ts'], browsers: { slice: [], full: ['linux'] } }
      verify.steps.push({ ...step, id: 'ci-here', systems: [here, others[0]], command: fake('ci-here'), scoped: fake('ci-here', '{test}') })
      verify.steps.push({ ...step, id: 'ci-there', systems: others, command: fake('ci-there'), scoped: fake('ci-there', '{test}') })
    })
    const run = p.of('M1')
    // It can be asked for by name, before the rest or after it, and is a part of the one record.
    await run('--full', '--steps', 'ci-here')
    assert.deepEqual(p.names(), ['ci-here'])
    const r = await run('--full')
    assert.deepEqual([r.last.final, r.last.complete], [true, true], r.out + r.err)
    assert.ok(!p.names().some((name) => name.startsWith('ci-')))
    const { steps } = JSON.parse(p.repo.read('research/delivery/logs/M1/summary-full.json'))
    assert.equal(steps['ci-here'].ok, true)
    assert.match(steps['ci-there'].skipped, new RegExp(`only for ${others.join(' and ')}, and this is ${here}`))
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    const list = await run('--full', '--after-fix', '--list-steps')
    assert.deepEqual(list.last.notRunAgain.filter((line) => line.startsWith('ci-')), ['ci-here: 3 of its 4 test files'])
    p.repo.write('web/src/lib/day.ts', 'export const day = 2\n')
    const inSlice = await p.repo.run('verify', ['--slice', 'S-001', '--check', '--list-steps'])
    assert.ok(!inSlice.last.leftToMilestone.includes('ci-there'))
    assert.ok(inSlice.last.leftToMilestone.includes('ci-here'))
  })

  it('is another one at each checkpoint, but not while the last is red or nothing has changed', async (t) => {
    const p = pass(t)
    const run = p.of('M1')
    assert.equal((await run('--checkpoint')).last.final, true)
    const same = await run('--checkpoint')
    assert.equal(same.code, 2)
    assert.match(same.err, /nothing has changed/)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.fake('e2e', { fail: ['e2e/team.spec.ts'], always: true })
    assert.deepEqual((await run('--checkpoint')).last.red, ['e2e'])
    p.repo.write('web/src/features/team/team.ts', 'export const team = 3\n')
    assert.match((await run('--checkpoint')).err, /--checkpoint --after-fix/)
  })
})
