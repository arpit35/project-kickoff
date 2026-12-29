import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import { argsOf, fake, names, sampleProject, TOGETHER } from './lib/testing-sample.mjs'
import { makeRepo } from './lib/testing.mjs'

/** Every file of the sample is read by a step or excused, so a run can be final. */
const everythingRead = (verify) => (verify.notChecked = [{ files: ['.gitignore', 'fake.mjs'], why: 'they belong to the test' }])

describe('the builder’s own check', TOGETHER, () => {
  it('repeats its own tests, checks only what it changed, and leaves the rest to others', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/src/lib/day.ts', 'export const day = 2\n')
    p.repo.write('web/tests/new.test.ts', 'x\n')
    p.repo.write('web/e2e/team.spec.ts', 'y\n')
    const r = await p.verify('--own', '--tests', 'web/tests/day.test.ts')
    assert.equal(r.code, 0, r.out + r.err)
    const calls = p.repo.calls()
    assert.deepEqual(argsOf(calls, 'own-unit').map((a) => a.slice(0, 2)), Array(3).fill(['tests/day.test.ts', 'tests/new.test.ts']))
    assert.deepEqual(argsOf(calls, 'own-e2e'), [['e2e/team\\.spec\\.ts', '--project=one', '--repeat=3']])
    assert.deepEqual(argsOf(calls, 'lint'), [['e2e/team.spec.ts', 'src/lib/day.ts', 'tests/new.test.ts']])
    assert.deepEqual(names(calls).filter((n) => ['unit', 'e2e', 'api', 'site'].includes(n)), [])
    assert.equal(names(calls).includes('guards'), true, 'guard tests run in every slice')
    assert.equal(r.last.final, true)
    const skipped = r.lines.find((l) => l.skipped).skipped
    assert.match(skipped.site, /not set up yet/)
    assert.match(skipped.secrets, /no-such-scanner-here is not installed/)
  })

  it('runs every one of them as often as the least at any price, and more often while there is time', async (t) => {
    for (const [minutes, often] of [[10, 3], [0.0001, 2]]) {
      const p = sampleProject(t, (verify) => (verify.repeats = { least: 2, most: 3, minutes }))
      p.repo.write('web/tests/new.test.ts', 'x\n')
      p.repo.write('web/e2e/team.spec.ts', 'y\n')
      const r = await p.verify('--own')
      assert.equal(r.last.final, true, r.out + r.err)
      const calls = p.repo.calls()
      assert.equal(argsOf(calls, 'own-unit').length, often)
      const more = Array(often - 2).fill('--repeat=1')
      assert.deepEqual(argsOf(calls, 'own-e2e').map((a) => a.at(-1)), ['--repeat=2', ...more], 'a runner that repeats by itself has the least in one go')
      for (const step of ['own-unit', 'own-e2e']) {
        const line = r.lines.find((l) => l.step === step)
        assert.equal(line.repeats, often, step)
        assert.equal(line.notMore, often === 3 ? undefined : 'run 3 would not have ended within the 0.0001 minutes of verify.repeats')
      }
    }
  })

  it('takes a test that fails in a later repeat as a defect', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/tests/new.test.ts', '2\n')
    p.repo.fake('own-unit', { codes: [0, 1] })
    const r = await p.verify('--own')
    assert.equal(r.code, 1)
    assert.match(r.lines.find((l) => l.step === 'own-unit').unstable, /passed 1 time\(s\) and then failed/)
  })
})

describe('the validator’s check', TOGETHER, () => {
  it('runs related tests with coverage over the sources, and the browser tests of the code’s users in one browser', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/src/lib/day.ts', 'export const day = 2\n')
    const r = await p.verify('--check', '--specs', 'e2e/team.spec.ts')
    assert.equal(r.code, 0, r.out + r.err)
    const calls = p.repo.calls()
    assert.deepEqual(argsOf(calls, 'unit')[0].filter((a) => !a.startsWith('--report')), ['related', 'src/lib/day.ts', '--cover=src/lib/day.ts', '--limit=90'])
    // list.ts of the habits area imports day.ts itself; team is named; the main flows are for shared code.
    assert.deepEqual(argsOf(calls, 'e2e')[0].slice(0, 4), ['e2e/habits-edit.spec.ts', 'e2e/habits.spec.ts', 'e2e/team.spec.ts', '--project=one'])
    assert.equal(names(calls).includes('api'), false)
  })

  it('adds the main flows for shared code, and says what to do when several of them fail', async (t) => {
    for (const [every, words] of [[0, /2 main flows failed.*read them together, repair the common cause in this slice, then .*--after-fix, and tell the coordinator/], [5, /2 main flows failed.*--checkpoint once/]]) {
      const p = sampleProject(t, (verify) => (verify.checkpointEvery = every))
      p.repo.write('web/src/app/shell.ts', '// 2\n')
      p.repo.write('web/e2e/main.spec.ts', 'z\n')
      p.repo.fake('e2e', { fail: ['e2e/main.spec.ts', 'e2e/main.spec.ts'] })
      const r = await p.verify('--check')
      assert.equal(r.code, 1)
      assert.deepEqual(argsOf(p.repo.calls(), 'e2e')[0][0], 'e2e/main.spec.ts')
      assert.match(r.last.next, words)
      if (!every) assert.doesNotMatch(r.last.next, /--checkpoint/)
    }
  })

  it('runs the main flows when the dependencies changed, and no whole suite', async (t) => {
    const p = sampleProject(t, everythingRead)
    p.repo.write('web/package.json', '{"v":2}\n')
    const r = await p.verify('--check')
    assert.equal(r.last.final, true, r.out + r.err)
    const calls = p.repo.calls()
    assert.deepEqual(argsOf(calls, 'e2e').map((a) => a.slice(0, 2)), [['e2e/main.spec.ts', '--project=one']])
    assert.deepEqual(argsOf(calls, 'unit'), [], 'the runner is not even asked: it might take this file for everything')
    assert.deepEqual(r.last.noTestKnownFor, ['web/package.json'])
  })

  it('keeps the variables of Python out of a run, but for those that the settings name', async (t) => {
    const p = sampleProject(t, (verify) => (verify.env = { PYTHONUTF8: '1' }))
    p.repo.write('api/app.py', 'x = 2\n')
    const r = await p.verifyWith({ PYTHONOPTIMIZE: '2', PYTHONUTF8: '0' }, '--check')
    assert.equal(r.code, 0, r.out + r.err)
    const [call] = p.repo.calls().filter((c) => c.name === 'api')
    assert.deepEqual([call.python, call.utf8], [undefined, '1'], 'with PYTHONOPTIMIZE no assert would have run')
  })

  it('ignores the short waits of a test by hand, and says so in one line', async (t) => {
    const p = sampleProject(t)
    p.repo.write('api/app.py', 'x = 2\n')
    const r = await p.verifyWith({ SHORT_WAITS: '1' }, '--check')
    assert.equal(r.code, 0, r.out + r.err)
    assert.match(r.lines[0].note, /^SHORT_WAITS is set and ignored/)
    assert.deepEqual(p.repo.calls().filter((c) => c.shortWaits), [])
    assert.equal(r.lines.filter((l) => /SHORT_WAITS/.test(l.note ?? '')).length, 1)
  })

  it('says when it knows no test for a changed file', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/src/other.ts', '2\n')
    const r = await p.verify('--check')
    assert.deepEqual(r.last.noTestKnownFor, ['web/src/other.ts'])
  })
})

describe('the milestone', TOGETHER, () => {
  it('runs everything in every browser, and only a complete run says so', async (t) => {
    const p = sampleProject(t, (verify) => (verify.steps = verify.steps.filter((s) => s.id !== 'secrets')))
    const r = await p.repo.run('verify', ['--slice', 'M1', '--full'])
    assert.deepEqual([r.last.red, r.last.complete], [[], true])
    const calls = p.repo.calls()
    assert.deepEqual(argsOf(calls, 'e2e')[0].slice(0, 2), ['--project=one', '--project=two'])
    assert.equal(argsOf(calls, 'unit')[0][0], '--all')
    assert.equal(names(calls).includes('own-unit'), false)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    const late = await p.repo.run('verify', ['--slice', 'M1', '--after-fix'])
    assert.equal(late.last.complete, false)
    assert.deepEqual(argsOf(p.repo.calls(), 'e2e')[0].slice(0, 3), ['e2e/team.spec.ts', '--project=one', '--project=two'])
  })

  it('is final after its fix slices without running everything again', async (t) => {
    const p = sampleProject(t, (verify) => {
      verify.steps = verify.steps.filter((s) => s.id !== 'secrets')
      verify.notChecked = [{ files: ['.gitignore', 'fake.mjs'], why: 'they belong to the test' }]
    })
    p.repo.fake('e2e', { fail: ['e2e/team.spec.ts'], always: true })
    const run = (...args) => p.repo.run('verify', ['--slice', 'M1', '--full', ...args])
    assert.deepEqual((await run()).last.red, ['e2e'])
    p.repo.calls()
    p.repo.fake('e2e', {})
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    p.repo.commit()
    const { last, out } = await run('--after-fix')
    assert.deepEqual([last.ok, last.final, last.complete], [true, true, false], out)
    const calls = p.repo.calls()
    assert.equal(names(calls).includes('api'), false)
    assert.deepEqual(argsOf(calls, 'e2e')[0].slice(0, 2), ['e2e/team.spec.ts', '--project=one'])
  })
})

describe('the plan and wrong use', TOGETHER, () => {
  it('lists what would run and what is left to the validator, and runs nothing', async (t) => {
    const p = sampleProject(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    const r = await p.verify('--own', '--list-steps')
    assert.equal(r.code, 0)
    assert.deepEqual([r.last.leftToValidator, r.last.leftToMilestone], [['unit', 'api', 'e2e'], []])
    assert.deepEqual(r.last.notSetUp, ['site'])
    assert.equal(r.lines.find((l) => l.step === 'build').run, true)
    assert.deepEqual(p.repo.calls(), [])
    assert.equal(existsSync(join(p.repo.root, `research/delivery/logs/${p.slice}`)), false)
  })

  it('answers wrong use with one line and exit code 2', async (t) => {
    const p = sampleProject(t)
    const wrong = [
      [['--slice', '../x', '--check'], /--slice needs an id/],
      [['--slice', 'S-001'], /say what to run/],
      [['--slice', 'S-001', '--own', '--check'], /do not go together/],
      [['--slice', 'S-900', '--after-fix'], /has no run to go on with/],
      [['--slice', 'S-900', '--check', '--specs', 'web/e2e/gone.spec.ts'], /there is no file web\/e2e\/gone\.spec\.ts/],
      [['--slice', 'S-900', '--check', '--specs', 'web/src/lib/day.ts'], /no step of --check runs/],
      [['--slice', 'S-900', '--steps', 'nothing'], /there is no step nothing/],
      [['--slice', 'S-900', '--check', '--base', 'nope'], /git knows no such commit/],
      [['--frob'], /unknown argument/],
    ]
    await Promise.all(wrong.map(async ([args, words]) => {
      const r = await p.repo.run('verify', args)
      assert.equal(r.code, 2, args.join(' '))
      assert.match(r.err, words)
      assert.equal(r.err.trim().split('\n').length, 1)
    }))
  })
})

describe('a project of another kind', TOGETHER, () => {
  it('works with other folders, another language, and no browser, web app or lockfile', async () => {
    const other = makeRepo({
      files: { 'cmd/tide/main.go': 'package main\n', 'internal/store/store.go': 'package store\n', 'internal/store/store_test.go': 'package store\n', 'internal/clock/clock.go': 'package clock\n', 'Doku/README.md': 'x\n' },
      config: {
        project: { name: 'Tide', slug: 'tide' }, maxAgents: 1, lanes: 'single', defaultBranch: 'main',
        verify: {
          repeats: 2, records: ['research/**'],
          notChecked: [{ files: ['Doku/**'], why: 'documents' }, { files: ['fake.mjs', '.gitignore'], why: 'belongs to this test' }],
          areas: [{ code: 'internal/{package}/**', tests: ['internal/{package}/*_test.go'] }],
          steps: [
            { id: 'vet', kind: 'static', command: fake('vet', './...'), inputs: ['**/*.go'] },
            { id: 'fmt', kind: 'static', command: fake('fmt', '-l', '.'), scoped: fake('fmt', '-l', '{file}'), files: ['**/*.go'], inputs: ['**/*.go'] },
            { id: 'own', kind: 'own-tests', repeats: true, scoped: fake('test', '-count={repeats}', '{testDir}'), tests: ['**/*_test.go'] },
            { id: 'tests', kind: 'related-unit', command: fake('test', './...'), scoped: fake('test', '{testDir}'), tests: ['**/*_test.go'], inputs: ['**/*.go', 'go.mod'], wholeWhen: ['go.mod'] },
          ],
        },
      },
    })
    try {
      other.write('internal/store/store.go', 'package store // new\n')
      other.write('internal/store/store_test.go', 'package store // new\n')
      other.write('internal/store/more_test.go', 'package store\n')
      const own = await other.run('verify', ['--slice', 'S-001', '--own'])
      assert.equal(own.last.final, true, own.out + own.err)
      assert.deepEqual(other.calls().map((c) => [c.name, ...c.args]).sort(), [
        ['fmt', '-l', 'internal/store/more_test.go', 'internal/store/store.go', 'internal/store/store_test.go'], ['test', '-count=2', './internal/store'], ['vet', './...'],
      ])
      const check = await other.run('verify', ['--slice', 'S-001', '--check'])
      assert.equal(check.last.final, true, check.out + check.err)
      assert.deepEqual(argsOf(other.calls(), 'test'), [['./internal/store']], 'its own tests and the older ones of the same folder, once')
      const full = await other.run('verify', ['--slice', 'M0', '--full'])
      assert.equal(full.last.final, true, full.out)
      assert.deepEqual(argsOf(other.calls(), 'test'), [['./...']])
      // A change that no step reads proves nothing.
      other.commit()
      writeFileSync(join(other.root, 'Doku/README.md'), 'y\n')
      const nothing = await other.run('verify', ['--slice', 'S-002', '--check'])
      assert.equal(nothing.last.final, false)
      assert.match(nothing.last.notFinal[0], /no step ran/)
      assert.match(readFileSync(join(other.root, 'research/delivery/logs/.gitignore'), 'utf8'), /^\*/)
    } finally {
      other.remove()
    }
  })
})
