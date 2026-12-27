import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { decide, expected, JOBS, main } from './ci-gate.mjs'
import { UsageError } from './shared.mjs'
import { capture, ownSettings, ownWorkflows } from './testing.mjs'
import { parseYaml } from './workflow-yaml.mjs'

const none = { checks: 'false', stack: 'false', images: 'false', publish: 'false', unread: '""' }

/** The needs context of a run: `outputs` of changes, and the result of each job that is not the expected one. */
function needs(outputs, results = {}) {
  const entries = Object.entries(JOBS).map(([name, job]) => [
    name,
    { result: results[name] ?? (expected(job, outputs) ? 'success' : 'skipped'), outputs: {} },
  ])
  const context = Object.fromEntries(entries)
  context.changes.outputs = outputs
  return context
}

describe('the gate', () => {
  it('is green when jobs with nothing to do were skipped and the others passed', () => {
    assert.deepEqual(decide(needs(none)).problems, [])
    assert.deepEqual(decide(needs({ ...none, checks: 'true', images: 'true' })).problems, [])
  })

  it('is red when a job had to run and was skipped', () => {
    const { problems } = decide(needs({ ...none, checks: 'true' }, { checks: 'skipped' }))
    assert.deepEqual(problems, ['checks: was skipped, but it had to run'])
  })

  it('is red when a job failed or was cancelled, also one that nobody expected to run', () => {
    const { problems } = decide(needs(none, { security: 'failure', images: 'cancelled' }))
    assert.deepEqual(problems, ['security: failure', 'images: cancelled'])
  })

  it('wants the images checked or published, never neither', () => {
    const outputs = { ...none, images: 'true', publish: 'true' }
    assert.deepEqual(decide(needs(outputs)).problems, [])
    assert.deepEqual(decide(needs(outputs, { 'images-publish': 'skipped' })).problems, [
      'images-publish: was skipped, but it had to run',
    ])
    assert.deepEqual(decide(needs({ ...outputs, publish: 'false' }, { images: 'skipped' })).problems, [
      'images: was skipped, but it had to run',
    ])
  })

  it('is red when nobody knows what changed, because then every job had to run', () => {
    const { problems } = decide(needs(none, { changes: 'failure' }))
    assert.ok(problems.includes('changes: failure'))
    assert.ok(problems.includes('checks: was skipped, but it had to run'))
  })

  it('is red when a changed file is read by no check, and says it in the words of ci-changes.mjs', () => {
    assert.deepEqual(decide(needs({ ...none, unread: '"No check reads src/main.rs."' })).problems, [
      'No check reads src/main.rs.',
    ])
    assert.deepEqual(decide(needs({ ...none, unread: '""' })).problems, [])
  })

  it('is red when an output did not arrive, because GitHub leaves one out in which it sees a secret', () => {
    const { checks, unread, ...rest } = none
    assert.deepEqual(decide(needs(rest)).problems, [
      'changes: did not say checks, unread, so nobody knows whether something was left out',
    ])
    assert.deepEqual(decide(needs({ ...rest, checks, unread: '' })).problems.length, 1)
  })

  it('is red for a job that is not in its table, and for one that had to run and is not in ci.yml', () => {
    const without = (outputs) => {
      const { 'compose-smoke': _, ...context } = needs(outputs)
      return context
    }
    const extra = { ...needs(none), extra: { result: 'success', outputs: {} } }
    assert.deepEqual(decide(extra).problems, ['extra: is not in ci-gate.mjs (JOBS)'])
    assert.deepEqual(decide(without({ ...none, stack: 'true' })).problems, [
      'compose-smoke: had to run, but ci-gate does not need it in ci.yml',
    ])
    // A project without a local stack has no such job, and nothing ever asks for it.
    assert.deepEqual(decide(without(none)).problems, [])
  })
})

describe('the command', () => {
  it('writes the reason, and exits 1 when the gate is red', async () => {
    const env = { NEEDS: JSON.stringify(needs(none, { security: 'failure' })) }
    const { code, out, err } = await capture(() => main([], { env }))
    assert.equal(code, 1)
    assert.match(out, /ci-gate: red[\s\S]*\| security \| yes \| failure \| failure \|/)
    assert.equal(err, '::error title=ci-gate::security: failure')
    assert.throws(() => main([], { env: {} }), UsageError)
  })
})

describe('ci.yml', () => {
  const { jobs, on } = parseYaml(ownWorkflows()['ci.yml'])
  const { 'ci-gate': gate, ...others } = jobs

  it("checks a pull request into any branch: one that builds on another waits on that one's branch, not on the default one", () => {
    assert.ok('pull_request' in on)
    assert.equal(on.pull_request?.branches, undefined)
    assert.equal(
      on.push.branches.length,
      1,
      'a push is checked on the default branch alone, or a request would run twice',
    )
  })

  it('has no job that the table does not know, and the gate waits for all of them', () => {
    assert.deepEqual(
      Object.keys(others).filter((name) => !JOBS[name]),
      [],
    )
    assert.deepEqual([...gate.needs].sort(), Object.keys(others).sort())
    assert.equal(gate.if, 'always()')
  })

  it('has every job that the settings of this repository can ask for', () => {
    const { config } = ownSettings()
    const asked = [
      'changes',
      'security',
      ...(config.checks.length ? ['checks'] : []),
      ...(config.stack ? ['compose-smoke'] : []),
    ]
    if (config.images?.list.length) asked.push('images')
    assert.deepEqual(
      asked.filter((name) => !others[name]),
      [],
    )
    // Publishing can be asked for only where its job is.
    const hands = JSON.stringify(jobs.changes).includes('vars.PUBLISH_IMAGES')
    assert.equal(hands, Boolean(others['images-publish']))
  })

  it('runs each job on the outputs that the table names', () => {
    for (const [name, { always, on = [], off = [] }] of Object.entries(JOBS).filter(([name]) => others[name])) {
      const condition = others[name].if
      if (always) assert.equal(condition, undefined, name)
      for (const output of on)
        assert.ok(condition.includes(`needs.changes.outputs.${output} == 'true'`), `${name}, ${output}`)
      for (const output of off)
        assert.ok(condition.includes(`needs.changes.outputs.${output} != 'true'`), `${name}, ${output}`)
    }
  })

  it('hands on every output it uses', () => {
    const used = `${JSON.stringify(others)} needs.changes.outputs.unread`.matchAll(/needs\.changes\.outputs\.(\w+)/g)
    const { outputs } = jobs.changes
    for (const [, name] of used) assert.equal(outputs[name], `\${{ steps.plan.outputs.${name} }}`, name)
  })
})
