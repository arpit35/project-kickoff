// The project's own settings, delivery.config.json and steps/*.json: a typing mistake would show only in the middle of
// a slice. In the kickoff skill this reads the templates of the base and of every module.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { sizingOf } from '../../plan/context-budget.mjs'
import { CONFIG_FILE, STEPS_FOLDER, configProblems, readParts, withDefaults } from './lib/config.mjs'
import { runByNone } from './lib/final.mjs'
import { matcher } from './lib/globs.mjs'
import { settingsOf } from './lib/records/settings.mjs'
import { treeMap } from './lib/repo.mjs'
import { mainFlowsOf } from './lib/select.mjs'

const at = (path) => new URL(path, import.meta.url)
// A template holds marks for the forms of the set-up; here it is read as the whole one.
const filled = (file) =>
  JSON.parse(
    readFileSync(file, 'utf8')
      .replace(/^<!-- only: lean -->$[^]*?^<!-- \/only -->$/gm, '')
      .replace(/^<!-- .* -->$/gm, '')
      .replace(/\{\{([A-Z_]+)\}\}/g, (_, name) => (name === 'MAX_AGENTS' ? '3' : 'x')),
  )
const inProject = existsSync(at('../delivery.config.json'))
const modules = at('../../../../modules/')

function partsOfSkill() {
  return readdirSync(modules).flatMap((module) => {
    const folder = new URL(`${module}/${STEPS_FOLDER}/`, modules)
    const names = existsSync(folder) ? readdirSync(folder).filter((n) => /(?<!\.ci)\.json(?:\.tmpl)?$/.test(n)) : []
    return names.map((n) => ({ file: `${STEPS_FOLDER}/${n.replace('.tmpl', '')}`, data: filled(new URL(n, folder)) }))
  })
}
const config = filled(at(inProject ? '../delivery.config.json' : '../delivery.config.json.tmpl'))
const parts = inProject ? readParts(fileURLToPath(at('../../../'))) : partsOfSkill()

describe('the settings', () => {
  it('have no mistake that their readers can see', () => {
    assert.deepEqual(configProblems(config, parts), [])
    settingsOf(config)
    sizingOf({ config })
  })

  it('name only delivery tools that are there', () => {
    const words = withDefaults(config, parts).verify.steps.flatMap((s) => [s.command, s.scoped, s.rerun].flatMap((c) => c ?? []))
    // A step that works in a part's folder names them by the way up: ../research/...
    const tools = [...new Set(words.map((w) => w.replace(/^(?:\.\.\/)+/, '')).filter((w) => /^research\/.*\.mjs$/.test(w) && !w.includes('*')))]
    assert.notEqual(tools.length, 0)
    const isBrought = (t) => !inProject && readdirSync(modules).some((module) => existsSync(new URL(`${module}/${t}`, modules)))
    assert.deepEqual(tools.filter((t) => !existsSync(at(`../../../${t}`)) && !isBrought(t)), [])
  })

  it('call no file scanned only because it is handed to the rule sets: each brings the languages it is for', () => {
    const handed = config.verify.steps.filter((s) => s.command?.some((word) => word.includes('{rule}')))
    assert.ok(inProject || handed.length)
    const { scan, verify } = withDefaults(config, parts)
    const all = [config, ...parts.map((p) => p.data)].flatMap((d) => (d.scan ? [d.scan] : []))
    assert.deepEqual(scan.semgrepRules, [...new Set(all.flatMap((s) => s.semgrepRules))])
    for (const { id } of handed) {
      const { judges } = verify.steps.find((s) => s.id === id)
      assert.deepEqual(judges.filter((f) => !f.startsWith('!')), [...new Set(all.flatMap((s) => s.files ?? []))])
    }
  })

  // A step that names its "modes" has decided for itself, such as a suite that takes a second.
  it('take single test files wherever a slice that reaches older tests runs them: one changed file does not bring a whole suite', () => {
    const mine = inProject ? config : { ...config, verify: { ...config.verify, sliceTests: 'reached' } }
    const decided = new Set([config.verify, ...parts.map((p) => p.data)].flatMap((d) => d.steps ?? []).filter((s) => s.modes).map((s) => s.id))
    const takesOne = ({ scoped = [] }) => ['{test}', '{testPattern}', '{testName}', '{testDir}', '{file}'].some((word) => scoped.some((w) => w.includes(word)))
    const whole = withDefaults(mine, parts).verify.steps.filter((s) => s.tests && s.modes.includes('check') && !s.kind.endsWith('own') && s.kind !== 'own-tests' && !decided.has(s.id) && !takesOne(s))
    assert.deepEqual(whole.map((s) => s.id), [], 'the step needs "scoped" with {test}, or "modes" when all of it may run in a slice')
  })

  it('have no area of code that the step of its tests does not read: a change there would choose nothing', () => {
    const { areas, steps } = withDefaults(config, parts).verify
    const sample = (glob) => glob.replace(/\{([^{}]+)\}/g, (_, words) => words.split(',')[0]).replace(/\*+|\/$/g, (m) => (m === '/' ? '/a' : 'a'))
    const follows = ({ code, tests }) =>
      steps.some((s) => s.modes.includes('full') && s.tests && tests.map(sample).some(matcher(s.tests)) && matcher(s.inputs ?? ['**'])(sample(code)))
    assert.deepEqual(areas.filter((a) => !follows(a)).map((a) => a.code), [])
  })

  it('name main flows that are there and that a step runs', () => {
    const { mainFlows, steps } = withDefaults(config, parts).verify
    const { flows, missing } = mainFlowsOf(mainFlows, inProject && mainFlows.length ? Object.keys(treeMap()) : [])
    assert.deepEqual(missing, [])
    assert.deepEqual(flows.filter((f) => !steps.some((s) => s.kind === 'e2e' && matcher(s.tests)(f))), [])
  })

  // One step that seems to run everything is enough to hide the tests of a new package, which nobody would see red.
  it('tell of a test in a place that no step runs', () => {
    const lost = ['lost.test.mjs', 'lost/new/a.test.ts', 'lost/test_new.py']
    assert.deepEqual(runByNone(lost.map((path) => ({ path })), withDefaults(config, parts).verify), lost)
  })

  it('leave the plan’s files out of the records, because a check may read them', () => {
    assert.deepEqual(withDefaults(config).verify.records.filter((r) => /research\/(?:\*\*|plan)/.test(r)), [], CONFIG_FILE)
  })
})
