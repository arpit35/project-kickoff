// The project's own settings, delivery.config.json and steps/*.json: a typing mistake would show only in the middle of
// a slice. In the kickoff skill this reads the templates of the base and of every module.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { sizingOf } from '../../plan/context-budget.mjs'
import { CONFIG_FILE, STEPS_FOLDER, configProblems, readParts, withDefaults } from './lib/config.mjs'
import { settingsOf } from './lib/records/settings.mjs'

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
    const words = withDefaults(config, parts).verify.steps.flatMap((s) => [...(s.command ?? []), ...(s.scoped ?? [])])
    const tools = [...new Set(words.filter((w) => /^research\/.*\.mjs$/.test(w) && !w.includes('*')))]
    assert.notEqual(tools.length, 0)
    assert.deepEqual(tools.filter((t) => !existsSync(at(`../../../${t}`))), [])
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

  it('leave the plan’s files out of the records, because a check may read them', () => {
    assert.deepEqual(withDefaults(config).verify.records.filter((r) => /research\/(?:\*\*|plan)/.test(r)), [], CONFIG_FILE)
  })
})
