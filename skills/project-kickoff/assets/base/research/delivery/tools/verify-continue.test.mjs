// What comes after a run that was red, stopped or killed: --after-fix, --resume and --steps.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { alive } from './lib/spawn.mjs'
import { argsOf, names, sampleProject, TOGETHER } from './lib/testing-sample.mjs'
import { until } from './lib/testing.mjs'

describe('after a red run', TOGETHER, () => {
  it('stops before the long steps when a cheap check is red; the fix then runs what is owed', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.fake('types', { red: true, say: 'team.ts(1,2): error TS1005: expected' })
    const r = await p.verify('--check')
    assert.equal(r.code, 4)
    assert.deepEqual(r.last.stopped, { by: 'checks', steps: ['types'] })
    assert.deepEqual(r.lines.find((l) => l.step === 'types').failures, ['team.ts(1,2): error TS1005: expected'])
    assert.deepEqual(names(p.repo.calls()).sort(), ['guards', 'lint', 'types'])
    p.repo.fake('types', {})
    p.repo.write('web/src/features/team/team.ts', 'export const team = 20\n')
    const again = await p.verify('--after-fix')
    assert.equal(again.code, 0, again.out)
    assert.equal(again.last.final, true)
    assert.deepEqual(names(p.repo.calls()).sort(), ['build', 'e2e', 'guards', 'lint', 'types', 'unit'])
  })

  it('says what has not run yet when it stops early, and not that no step reads those files', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.write('api/app.py', 'x = 2\n')
    p.repo.fake('types', { red: true })
    const why = (await p.verify('--check')).last.notFinal.join('\n')
    assert.match(why, /not run yet: .*api/)
    assert.doesNotMatch(why, /no step reads/)
  })

  it('goes on past a red cheap check with --resume, to collect the other failures', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.fake('lint', { red: true })
    assert.equal((await p.verify('--check')).code, 4)
    p.repo.calls()
    const r = await p.verify('--resume')
    assert.equal(r.code, 1)
    assert.deepEqual(r.last.red, ['lint'])
    assert.deepEqual(names(p.repo.calls()).sort(), ['build', 'e2e', 'unit'])
  })

  it('runs only the failed test files and what the fix reaches, and keeps the rest', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/src/features/habits/list.ts', 'export const list = 2\n')
    p.repo.write('api/app.py', 'x = 2\n')
    p.repo.fake('e2e', { fail: ['e2e/habits.spec.ts'] })
    const r = await p.verify('--check')
    assert.equal(r.code, 1)
    assert.deepEqual(r.lines.find((l) => l.step === 'e2e').failures, ['web/e2e/habits.spec.ts › it works: boom in e2e/habits.spec.ts'])
    p.repo.calls()
    p.repo.fake('e2e', {})
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    const again = await p.verify('--after-fix')
    assert.equal(again.last.final, true, again.out)
    const calls = p.repo.calls()
    assert.deepEqual(argsOf(calls, 'e2e')[0].slice(0, 2), ['e2e/habits.spec.ts', 'e2e/team.spec.ts'])
    assert.deepEqual(argsOf(calls, 'unit')[0].slice(0, 2), ['related', 'src/features/team/team.ts'])
    assert.equal(names(calls).includes('api'), false, 'the fix did not touch the API')
    assert.equal(p.summary('check').steps.e2e.attempts, 2)
  })

  it('runs a step whole again that stopped at its limit of failures: what comes after them, nobody has seen', async (t) => {
    const p = sampleProject(t, (_, { e2e }) => {
      e2e.stopAfter = 2
      for (const form of ['command', 'scoped']) e2e[form].push('--max={stopAfter}')
    })
    for (const area of ['habits', 'team']) p.repo.write(`web/src/features/${area}/new.ts`, 'export const x = 1\n')
    const all = ['e2e/habits.spec.ts', 'e2e/habits-edit.spec.ts', 'e2e/team.spec.ts']
    p.repo.fake('e2e', { fail: ['e2e/habits.spec.ts', 'e2e/team.spec.ts'] })
    assert.equal((await p.verify('--check')).code, 1)
    const [first] = argsOf(p.repo.calls(), 'e2e')
    assert.ok(first.includes('--max=2'), first.join(' '))
    assert.deepEqual(first.filter((a) => all.includes(a)).sort(), [...all].sort())
    p.repo.write('web/src/features/team/new.ts', 'export const x = 2\n')
    p.repo.fake('e2e', { fail: ['e2e/team.spec.ts'] })
    await p.verify('--after-fix')
    assert.deepEqual(argsOf(p.repo.calls(), 'e2e')[0].filter((a) => all.includes(a)).sort(), [...all].sort(), 'also the test that never had its turn')
    p.repo.write('web/src/features/team/new.ts', 'export const x = 3\n')
    await p.verify('--after-fix')
    assert.deepEqual(argsOf(p.repo.calls(), 'e2e')[0].filter((a) => all.includes(a)), ['e2e/team.spec.ts'], 'below the limit only what failed')
  })

  it('chooses tests by imports for a runner that cannot, and says for what none is known', async (t) => {
    const p = sampleProject(t)
    p.repo.write('api/app.py', 'x = 2\n')
    assert.equal((await p.verify('--check')).code, 0)
    p.repo.calls()
    p.repo.write('api/app.py', 'x = 21\n')
    await p.verify('--after-fix')
    assert.equal(argsOf(p.repo.calls(), 'api')[0][0], 'tests/test_app.py')
    p.repo.write('api/lonely.py', 'x = 21\n')
    const r = await p.verify('--after-fix')
    assert.deepEqual(argsOf(p.repo.calls(), 'api'), [], 'a repair brings no whole suite')
    assert.deepEqual(r.last.noTestKnownFor, ['api/lonely.py'])
  })

  it('runs one red step again at most twice on the same tree, and never takes chance for a pass', async (t) => {
    const p = sampleProject(t)
    p.repo.write('api/app.py', 'x = 2\n')
    p.repo.fake('api', { fail: ['tests/test_app.py'], always: true })
    assert.equal((await p.verify('--check')).code, 1)
    assert.equal((await p.verify('--steps', 'api')).code, 1)
    p.repo.fake('api', {})
    const lucky = await p.verify('--steps', 'api')
    assert.equal(lucky.code, 0)
    assert.deepEqual(lucky.last.unstable, ['api'])
    assert.equal(argsOf(p.repo.calls(), 'api').at(-1)[0], 'tests/test_app.py')
    p.repo.fake('api', { red: true })
    await p.verify('--steps', 'api')
    const no = await p.verify('--steps', 'api')
    assert.equal(no.code, 2)
    assert.match(no.err, /running it again proves nothing/)
  })
})

describe('a run that is disturbed', TOGETHER, () => {
  it('stops when a file changes under it, and finishes on the old tree', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    const old = p.repo.read('web/src/features/habits/list.ts')
    p.repo.fake('build', { write: 'web/src/features/habits/list.ts' })
    const r = await p.verify('--check')
    assert.equal(r.code, 4)
    assert.deepEqual(r.last.stopped, { by: 'files', files: ['web/src/features/habits/list.ts'], during: 'build' })
    const no = await p.verify('--resume')
    assert.equal(no.code, 2)
    assert.match(no.err, /habits\/list\.ts/)
    p.repo.write('web/src/features/habits/list.ts', old)
    p.repo.fake('build', {})
    p.repo.calls()
    const done = await p.verify('--resume')
    assert.equal(done.last.final, true, done.out + done.err)
    assert.deepEqual(names(p.repo.calls()).sort(), ['build', 'e2e', 'unit'])
  })

  it('leaves nothing running when it is killed, says so, and is finished with --resume', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.fake('build', { hold: true, child: true })
    const { child, done } = p.repo.startTool('verify', ['--slice', p.slice, '--check'])
    const grandchild = Number(await until(() => p.repo.has('.fake/child') && p.repo.read('.fake/child'), 'the build'))
    await until(() => p.repo.noted(child, 'build') && p.summary('check').run.todo.includes('build'), 'the note')
    child.kill('SIGKILL') // nothing can be tidied up: as in a crash or a restart
    await done
    const left = await p.repo.run('machine-lock', ['leftovers'])
    assert.equal(left.code, 1, left.out + left.err)
    assert.equal(left.lines[0].step, 'build')
    p.repo.fake('build', {})
    const r = await p.verify('--resume')
    assert.equal(r.last.final, true, r.out + r.err)
    assert.equal(r.lines.some((l) => l.endedLeftovers), true)
    await until(() => !alive(grandchild), 'the end of the left process')
  })

  it('keeps what every part of it has found when it is cut off twice', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.write('api/app.py', 'x = 2\n')
    p.repo.fake('unit', { fail: ['tests/team.test.ts'], always: true })
    const cutAt = async (step, args) => {
      p.repo.fake(step, { hold: true })
      const { child, done } = p.repo.startTool('verify', ['--slice', p.slice, ...args])
      t.after(() => child.kill('SIGKILL'))
      // Looked at, not taken: calls() empties the list, and the step may write its line in that very moment.
      await until(() => p.repo.has('.fake/calls') && p.repo.read('.fake/calls').includes(`{"name":"${step}"`), step)
      await until(() => p.repo.noted(child, step), 'the note')
      child.kill('SIGKILL')
      await done
      p.repo.calls()
      p.repo.fake(step, {})
    }
    await cutAt('api', ['--check'])
    await cutAt('e2e', ['--resume'])
    const r = await p.verify('--resume')
    assert.deepEqual(names(p.repo.calls()), ['e2e'], 'what had ended does not run again')
    assert.deepEqual([r.last.red, r.last.final, r.last.green], [['unit'], false, 6], r.out)
    assert.deepEqual(p.summary('check').steps.unit.failedFiles, ['web/tests/team.test.ts'])
  })

  it('refuses a second run of the same check while one is going', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.fake('build', { hold: true })
    const first = p.repo.startTool('verify', ['--slice', p.slice, '--check'])
    await until(() => p.repo.has(`research/delivery/logs/${p.slice}/summary-check.json`), 'the first run')
    const second = await p.verify('--check')
    assert.equal(second.code, 2)
    assert.match(second.err, /is going on/)
    p.repo.write('.fake/go', '')
    assert.equal((await first.done).code, 0)
  })
})
