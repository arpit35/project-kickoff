// A program that a step starts and this machine does not have: what a slice does, what a milestone does, and the ways out.
import assert from 'node:assert/strict'
import { chmodSync } from 'node:fs'
import { delimiter, join } from 'node:path'
import { describe, it } from 'node:test'

import { fake, names, sampleProject, TOGETHER } from './lib/testing-sample.mjs'

const SCANNER = 'no-such-scanner-here'
const WAITS = `${SCANNER} (secrets)`
/** A sample whose every file is read by a step or excused, so that a milestone's run can be final. */
const sample = (t, change = () => {}) =>
  sampleProject(t, (verify, steps) => {
    verify.notChecked = [{ files: ['.gitignore', 'fake.mjs'], why: 'they belong to the test' }]
    change(verify, steps)
  })
const full = (p, ...args) => p.repo.run('verify', ['--slice', 'M1', '--full', ...args])

/** Puts a program with this name on the PATH of what comes next, as an installation would. */
function install(p, name) {
  const isWindows = process.platform === 'win32'
  p.repo.write(`.fake/bin/${name}${isWindows ? '.cmd' : ''}`, isWindows ? '@exit /b 0\r\n' : '#!/bin/sh\nexit 0\n')
  if (!isWindows) chmodSync(join(p.repo.root, `.fake/bin/${name}`), 0o755)
  const key = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH')
  return { more: { [key]: `${join(p.repo.root, '.fake/bin')}${delimiter}${process.env[key]}` } }
}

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
