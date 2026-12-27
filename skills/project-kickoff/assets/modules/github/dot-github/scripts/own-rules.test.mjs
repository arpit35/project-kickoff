// What the owner decided about CI, held against the workflows and settings as they are: what may cost money by itself, and
// what may leave the repository. `ownRules` in .github/ci.config.json holds the decisions. A red test here is one that
// was passed over: change the workflow back, or ask the owner and then change `ownRules`.
//
// A project adds its own here, for example that no command of CI puts anything online, or that a Mac runs only in the
// milestones that the owner named (cellsOf() in e2e-cells.mjs gives the jobs of one).
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import { jobsOf } from './ci-config.mjs'
import { costOf } from './minutes.mjs'
import { ROOT } from './shared.mjs'
import { ownDelivery, ownSettings, ownWorkflows } from './testing.mjs'
import { parseYaml } from './workflow-yaml.mjs'

const { config } = ownSettings()
const { ownRules } = config
const workflows = Object.entries(ownWorkflows()).map(([file, text]) => ({ ...parseYaml(text), file, text }))
const triggers = ({ on }) => (typeof on === 'string' ? [on] : Array.isArray(on) ? on : Object.keys(on))
const code = (text) => text.replace(/^\s*#.*$/gm, '')

/** The system that a runner's minutes are paid for: linux, windows, macos, self-hosted, or its own name. */
const systemOf = (runner) => {
  const labels = Array.isArray(runner) ? runner : [runner]
  return costOf(
    { labels, started_at: '2026-01-01T00:00:00Z', completed_at: '2026-01-01T00:00:01Z' },
    { perMinute: {}, ...config.prices },
  ).system
}

/** What `runs-on` can be. The settings name the runners, and a workflow gets them from there or names one itself. */
function runnersOf(job) {
  const text = [job['runs-on']].flat().join(' ')
  if (text.includes('matrix.runner'))
    return config.checks.flatMap((check) => jobsOf(check, config, () => true)).map(({ runner }) => runner)
  if (text.includes('inputs.settings')) return [config.runner]
  const fallback = /\|\| '([^']+)'/.exec(text)?.[1]
  return [fallback ?? job['runs-on']]
}

/** The files of the workflows that run on `events`, with every workflow that they call. */
function startedBy(events) {
  const found = new Set(
    workflows.filter((each) => triggers(each).some((name) => events.includes(name))).map(({ file }) => file),
  )
  for (const name of found) {
    const jobs = Object.values(workflows.find(({ file }) => file === name)?.jobs ?? {})
    for (const { uses } of jobs) if (uses?.startsWith('./')) found.add(uses.split('/').at(-1))
  }
  return found
}

describe('what the owner decided about CI', { skip: !ownRules && 'ci.config.json has no ownRules' }, () => {
  it('names what may start it: anything else, such as a clock, would spend minutes that nobody asked for', () => {
    for (const each of workflows) {
      const others = triggers(each).filter((name) => !ownRules.startedBy.includes(name))
      assert.deepEqual(others, [], each.file)
    }
  })

  it('names the systems whose minutes a push may cost; one on a Mac costs ten times one on Linux', () => {
    const pushed = startedBy(['push', 'pull_request', 'pull_request_target', 'schedule'])
    assert.ok(pushed.has('ci.yml'))
    for (const { file, jobs } of workflows.filter((each) => pushed.has(each.file))) {
      for (const [id, job] of Object.entries(jobs)) {
        const wrong = (job.uses ? [] : runnersOf(job)).filter(
          (runner) => !ownRules.systemsOfAPush.includes(systemOf(runner)),
        )
        assert.deepEqual(wrong, [], `${file}, ${id}`)
      }
    }
  })

  it('names the secrets it may read, because with one a change of a workflow could sign in somewhere', () => {
    for (const { file, text } of workflows) {
      const read = [...code(text).matchAll(/\bsecrets\s*(?:\.\s*(\w+)|\[\s*'([^']+)'\s*\])/g)].map(
        ([, name, quoted]) => name ?? quoted,
      )
      assert.deepEqual(
        read.filter((name) => !ownRules.secrets.includes(name)),
        [],
        file,
      )
      assert.doesNotMatch(code(text), /\bsecrets:\s*inherit\b|toJSON\(\s*secrets\s*\)/i, file)
    }
  })
})

describe('CI and the machine here', () => {
  it('scan with the same version of a scanner, or a finding would first be seen after the push', () => {
    const { delivery, steps } = ownDelivery()
    const here = JSON.stringify([delivery, steps])
    for (const { file, env = {} } of workflows) {
      for (const image of Object.values(env).filter((value) => /@sha256:/.test(value))) {
        const name = image.slice(0, image.search(/:[^/]*@/))
        const others = [...here.matchAll(/[\w./-]+:[\w.-]+@sha256:[0-9a-f]{64}/g)]
          .map(([found]) => found)
          .filter((found) => found.startsWith(`${name}:`))
        assert.deepEqual(
          others.filter((found) => found !== image),
          [],
          `${file}: ${name}`,
        )
      }
    }
  })

  it("run on one Node, which stands in the settings, or in the root's .nvmrc once there is one", () => {
    for (const { file, text, env } of workflows) {
      assert.doesNotMatch(code(text), /node-version: *['"]?\d/, file)
      if (env?.NODE_VERSION) assert.equal(env.NODE_VERSION, config.versions.node, file)
    }
    if (!existsSync(join(ROOT, '.nvmrc'))) return
    const major = (version) => /^v?(\d+)/.exec(version.trim())?.[1]
    assert.equal(major(readFileSync(join(ROOT, '.nvmrc'), 'utf8')), major(config.versions.node))
  })
})
