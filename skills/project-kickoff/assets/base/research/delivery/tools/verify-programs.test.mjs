// A program that a step starts and this machine does not have, or has in a wrong version: what a slice does, what a
// milestone does, and the ways out.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { fake, names, sampleProject, TOGETHER } from './lib/testing-sample.mjs'
import { fits, pinOf, wrongVersions } from './lib/versions.mjs'

const SCANNER = 'no-such-scanner-here'
const WAITS = `${SCANNER} (secrets)`
/** A sample whose every file is read by a step or excused, so that a milestone's run can be final. */
const sample = (t, change = () => {}) =>
  sampleProject(t, (verify, steps) => {
    verify.notChecked = [{ files: ['.gitignore', 'fake.mjs'], why: 'they belong to the test' }]
    change(verify, steps)
  })
const full = (p, ...args) => p.repo.run('verify', ['--slice', 'M1', '--full', ...args])

/** A program that is on the PATH of what comes next, and says `says` whatever it is asked. */
const install = (p, name, says = name) => p.repo.program(name, `console.log(${JSON.stringify(says)})\n`)

describe('a program that is not here', TOGETHER, () => {
  it('lets a slice go on without a scanner, and says what the milestone will do and what to do now', async (t) => {
    const p = sample(t)
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    const { last } = await p.verify('--check')
    assert.deepEqual([last.final, last.notInstalled], [true, [SCANNER]])
    assert.match(last.hints.join(), /no-such-scanner-here \(secrets\): a milestone's run does not start without it\. Ask the owner once.*install it.*"off"/)
  })

  it('stops a slice before its first step when no slice can do without it', async (t) => {
    const p = sample(t, (_, steps) => (steps.lint.command = steps.lint.scoped = ['no-such-linter']))
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    const r = await p.verify('--check')
    assert.deepEqual([r.code, r.last.stopped], [4, { by: 'programs', missing: ['no-such-linter (lint)'] }])
    assert.deepEqual(p.repo.calls(), [])
  })

  it('stops a milestone before its first step, and goes on without it only when asked', async (t) => {
    const p = sample(t)
    const listed = await full(p, '--list-steps')
    assert.deepEqual(listed.last.notInstalled, ['secrets'])
    const first = await full(p)
    assert.deepEqual([first.code, first.last.stopped], [4, { by: 'programs', missing: [WAITS] }])
    assert.deepEqual(p.repo.calls(), [])
    assert.match(first.last.next.first, /Ask the owner once/)
    assert.match(first.last.next.thenAnew, /--slice M1 --full$/)

    const { code, last } = await full(p, '--resume')
    assert.deepEqual([code, last.ok, last.final, last.red], [1, false, false, []])
    assert.deepEqual(last.notFinal, [`not run yet: secrets (${SCANNER} is not installed)`])
    assert.match(last.next, /Ask the owner once.*--steps secrets/)
    assert.equal(names(p.repo.calls()).includes('e2e'), true)
  })

  it('needs only the waiting step once the program is there, and the run is then a complete one', async (t) => {
    const p = sample(t)
    await full(p)
    await full(p, '--resume')
    p.repo.calls()
    const { last, out } = await p.repo.run('verify', ['--slice', 'M1', '--steps', 'secrets'], install(p, SCANNER))
    assert.deepEqual([last.final, last.complete, last.unstable], [true, true, undefined], out)
    assert.deepEqual(p.repo.calls(), [])
  })

  it('stops at a red cheap check after the program was installed, as any run does', async (t) => {
    const p = sample(t)
    await full(p)
    p.repo.fake('types', { red: true })
    const { last } = await p.repo.run('verify', ['--slice', 'M1', '--resume'], install(p, SCANNER))
    assert.deepEqual(last.stopped, { by: 'checks', steps: ['types'] })
  })
})

describe('a step that was taken out', TOGETHER, () => {
  const DECISIONS = 'research/plan/decisions.json'
  it('needs an answer of the owner, and then stands in the last line of every run', async (t) => {
    const p = sample(t, (_, steps) => (steps.secrets.off = 'D04'))
    const refused = async (words) => {
      const r = await full(p)
      assert.equal(r.code, 2, r.out)
      assert.match(r.err, words)
    }
    await refused(/secrets is off by D04, which is not in research\/plan\/decisions\.json/)
    p.repo.write(DECISIONS, { decisions: [{ id: 'D04', status: 'default' }] })
    await refused(/secrets is off by D04, which the owner has not answered: its status is "default"/)
    p.repo.write(DECISIONS, { decisions: [{ id: 'D04', status: 'approved' }] })
    const { last, out } = await full(p)
    assert.deepEqual([last.final, last.complete, last.takenOut, last.notInstalled], [true, true, ['secrets (D04)'], undefined], out)
  })

  it('does not make a run good in which it was red', async (t) => {
    const p = sample(t, (verify, steps) => {
      verify.records = ['research/delivery/logs/**'] // the settings are no record: a change in them is a change
      verify.notChecked[0].files.push('research/**')
      steps.secrets.command = fake('secrets')
    })
    p.repo.write(DECISIONS, { decisions: [{ id: 'D04', status: 'approved' }] })
    p.repo.fake('secrets', { red: true })
    assert.deepEqual((await full(p)).last.red, ['secrets'])
    const file = 'research/delivery/delivery.config.json'
    const config = JSON.parse(p.repo.read(file))
    config.verify.steps.find((s) => s.id === 'secrets').off = 'D04'
    p.repo.write(file, config)
    assert.deepEqual((await full(p, '--after-fix')).last.red, ['secrets'])
  })
})

describe('the versions that the project pins', TOGETHER, () => {
  const versions = [{ program: 'uv', pinnedIn: 'api/pyproject.toml', field: 'tool.uv.required-version' }]
  const TOML = (pin) => `[tool.uv]\nrequired-version = "${pin}"\n`
  const sampleWith = (t, pin) => {
    const p = sampleProject(t, (verify) => {
      verify.versions = [{ program: 'node', pinnedIn: 'web/.nvmrc' }]
      verify.steps = verify.steps.filter((s) => s.id !== 'api')
    })
    // A part of its own, so that its pin counts only when one of its steps runs.
    p.repo.write('research/delivery/steps/api.json', { versions, steps: [{ id: 'api', kind: 'unit', cwd: 'api', command: fake('api'), inputs: ['api/**'] }] })
    if (pin) p.repo.write('api/pyproject.toml', TOML(pin))
    p.repo.commit('the part')
    p.repo.write('api/app.py', 'x = 2\n')
    return p
  }
  const check = (p, says = 'uv 0.13.1 (0f3a 2030-01-01)') => p.repo.run('verify', ['--slice', p.slice, '--check'], install(p, 'uv', says))

  it('stop a run before it starts, and name what is here, what is wanted and where that stands', async (t) => {
    const p = sampleWith(t, '==0.14.0')
    const r = await check(p)
    assert.equal(r.code, 2, r.out)
    assert.match(r.err, /nothing was started: uv is 0\.13\.1, and api\/pyproject\.toml \(tool\.uv\.required-version\) wants ==0\.14\.0\..*Prerequisites/)
    assert.deepEqual(p.repo.calls(), [])
    assert.equal(p.repo.has('research/delivery/logs/S-001/summary-check.json'), false, 'no run is left to be finished')
    p.repo.write('api/pyproject.toml', TOML('>=0.13, <0.14'))
    assert.equal((await check(p)).last.final, true)
    p.repo.write('web/.nvmrc', '1\n')
    assert.match((await check(p)).err, /node is \d+\.\d+\.\d+, and web\/\.nvmrc wants 1\./)
  })

  it('do not count while the file is not there, or while no step of their part runs', async (t) => {
    const p = sampleWith(t)
    assert.equal((await check(p)).last.final, true)
    p.repo.write('api/pyproject.toml', TOML('==0.14.0'))
    p.repo.commit('pinned')
    p.repo.write('web/src/features/team/team.ts', 'export const team = 2\n')
    assert.equal((await check(p)).last.final, true, 'only the web app changed')
  })

  it('are asked of a program that the project installs itself, and only once it is there', async (t) => {
    const p = sampleWith(t)
    p.repo.write('.nvmrc', '26.15.1\n')
    const versions = [{ program: '.fake/bin/runtime', pinnedIn: '.nvmrc', file: 'x.json' }]
    const wrong = () => wrongVersions({ versions, steps: [{ file: 'x.json' }] }, { root: p.repo.root })
    assert.deepEqual(wrong(), [])
    install(p, 'runtime', 'v26.14.0')
    assert.deepEqual(wrong(), ['.fake/bin/runtime is 26.14.0, and .nvmrc wants 26.15.1'])
    install(p, 'runtime', 'v26.15.1')
    assert.deepEqual(wrong(), [])
  })

  it('are never taken for right when nobody can read them', async (t) => {
    const p = sampleWith(t, 'newest')
    assert.match((await check(p)).err, /pins no version of uv, it says "newest": write it there, or take the entry out of "versions" in research\/delivery\/steps\/api\.json/)
    p.repo.write('api/pyproject.toml', TOML('0.13'))
    assert.match((await check(p, 'hello')).err, /uv is here and names no version/)
  })

  it('are read from the files that package managers use', () => {
    const toml = `[project]\nrequires-python = ">=3.14" # why\n${TOML('==0.13.1')}[tool.other]\nrequired-version = '9'\n`
    for (const [text, pin, wanted] of [
      [toml, { pinnedIn: 'a.toml', field: 'tool.uv.required-version' }, '==0.13.1'], [toml, { pinnedIn: 'a.toml', field: 'project.requires-python' }, '>=3.14'],
      [toml, { pinnedIn: 'a.toml', field: 'tool.gone.version' }, null], ['# why\nv26\n', { pinnedIn: '.nvmrc' }, 'v26'],
      ['nodejs 26.1.0\nuv 0.13\n', { pinnedIn: '.tool-versions', field: 'uv' }, '0.13'], ['module x\n\ngo 1.25\n', { pinnedIn: 'go.mod', field: 'go' }, '1.25'],
      ['{"engines":{"node":">=26 <27"}}', { pinnedIn: 'package.json', field: 'engines.node' }, '>=26 <27'],
    ])
      assert.equal(pinOf(text, pin), wanted)
    const right = [['26.12.0', '26'], ['26.12.0', 'v26.12'], ['26.1.0', '>=26 <27'], ['0.13.9', '^0.13.1'], ['1.9.0', '^1.2'], ['1.2.9', '~1.2.3'], ['0.99.0', '~=0.13'], ['22.1.0', '22 || 26'], ['3.14.1', '3.14.*'], ['10.1.0', 'pnpm@10.1.0+sha512.ab']]
    const wrong = [['25.1.0', '26'], ['0.13.2', '==0.13.1'], ['27.0.0', '>= 26, < 27'], ['0.14.0', '^0.13.1'], ['2.0.0', '^1.2'], ['1.3.0', '~1.2.3'], ['24.1.0', '22 || 26']]
    for (const [found, pin] of right) assert.equal(fits(found, pin), true, `${found} fits ${pin}`)
    for (const [found, pin] of wrong) assert.equal(fits(found, pin), false, `${found} does not fit ${pin}`)
    assert.equal(fits('26.1.0', 'lts/*'), null)
  })
})
