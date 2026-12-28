// The pass of a milestone: everything runs once, in one record, whatever number of commands it takes.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { argsOf, names, sampleProject, TOGETHER } from './lib/testing-sample.mjs'

const plan = (more = {}) => ({ milestones: [{ id: 'M1', status: 'testing', release: 'R1', ...more }, { id: 'M2', status: 'planned', release: 'R1', releaseGate: ['x'] }] })
function pass(t, milestones = plan()) {
  const p = sampleProject(t, (verify) => {
    verify.steps = verify.steps.filter((s) => s.id !== 'secrets')
    verify.notChecked = [{ files: ['.gitignore', 'fake.mjs'], why: 'they belong to the test' }]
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
