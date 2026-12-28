// What the three brief scripts share. A brief holds everything its agent needs from the plan, and no
// figure of size or time: an agent that sees one works to fill it.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { UsageError, readText } from './cli.mjs'
import { drawingsFor, placesOf, readDrawings } from './check-screens.mjs'
import { bullets } from './markdown.mjs'
import { appliedOf, byId } from './plan.mjs'

export const DIGEST = 'research/delivery/templates/standing-rules-digest.md'
export const VERIFY = 'node research/delivery/tools/verify.mjs'
export const RECORDS = 'node research/delivery/tools/check-records.mjs'
export const PROCESS = 'research/plan/delivery-process.md'

/** Written into every brief: these files are large, and what the agent needs from them is in the brief. */
export const LEAVE_CLOSED =
  'This brief is complete. Leave `research/plan/*.json`, the generated plan pages and `research/delivery/actuals.csv` closed: they are large, and all you need from them is here.'

/**
 * The full hash of a commit, from any name git knows. A name it does not know would leave the validator
 * with an empty diff, and nothing to find in it.
 */
export function commitOf(root, name) {
  const args = ['-C', root, 'rev-parse', '--verify', '--quiet', `${name}^{commit}`]
  const { status, stdout } = name.startsWith('-') ? {} : spawnSync('git', args, { encoding: 'utf8' })
  if (status !== 0) throw new UsageError(`git knows no commit "${name}" in ${root}`)
  return stdout.trim()
}

/** The last commit, or null where there is no repository or no commit yet. */
export function headOf(root) {
  const { status, stdout } = spawnSync('git', ['-C', root, 'rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], { encoding: 'utf8' })
  return status === 0 ? stdout.trim() : null
}

/** What nobody has committed yet, without the records: the next slice's check would take it for that slice's change. */
export function uncommitted(root) {
  const { status, stdout } = spawnSync('git', ['-C', root, 'status', '--porcelain', '--no-renames', '-uall', '-z'], { encoding: 'utf8' })
  const paths = status === 0 ? stdout.split('\0').filter(Boolean).map((line) => line.slice(3)) : []
  return paths.filter((path) => !path.startsWith('research/'))
}

/** The files of the set-up that wait for one of these steps: "later" in research/kickoff.json. `isHere`: one has come. */
export function waitingFor(steps, root) {
  let later = {}
  try {
    later = JSON.parse(readText(join(root, 'research', 'kickoff.json'))).later ?? {}
  } catch {
    // Without the answers nothing waits; the skill's doctor.mjs says when they cannot be read.
  }
  return Object.entries(later)
    .filter(([, until]) => steps.includes(until))
    .map(([path, until]) => ({ path, until, isHere: existsSync(join(root, path)) }))
}

/** The main flows that verify.mjs knows: `mainFlows` of delivery.config.json and of the files in steps/. */
export function mainFlowsOf({ root, config }) {
  const folder = join(root, 'research', 'delivery', 'steps')
  let names = []
  try {
    names = readdirSync(folder).filter((name) => name.endsWith('.json') && !name.endsWith('.ci.json'))
  } catch {
    // A project without a steps folder has its steps in delivery.config.json.
  }
  const read = (name) => {
    try {
      return JSON.parse(readText(join(folder, name)))
    } catch (error) {
      throw new UsageError(`research/delivery/steps/${name} is not valid JSON (${error.message})`)
    }
  }
  return [config.verify, ...names.map(read)].flatMap((part) => part?.mainFlows ?? [])
}

/** The standing rules as a part of a brief: without title and comment, headings one level down. */
export function standingRules(root) {
  const text = readText(join(root, ...DIGEST.split('/')))
  if (!text) throw new UsageError(`${DIGEST} is missing; the brief ends with it`)
  return text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^# .*\n/, '')
    .replace(/^(#{2,5}) /gm, '#$1 ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** A question is settled in the feature's file by adding "Answered: …" to it, for every slice. */
const isAnswered = (question) => /\banswered:/i.test(question)

/**
 * The open questions of a slice's features against the answers given with --open "AAA-01 #2: <answer>".
 * An agent that has to guess builds the wrong thing well, so a brief waits until `open` is empty.
 */
export function settleQuestions(features, answers) {
  const all = features.flatMap((f) =>
    (f.openQuestions ?? []).map((question, i) => ({ id: `${f.id} #${i + 1}`, feature: f.id, question })),
  )
  const settled = new Map(all.filter((q) => isAnswered(q.question)).map((q) => [q.id, null]))
  for (const given of answers) {
    const [, id, answer] = /^([A-Z]{3}-\d{2,} #\d+):\s*(\S[^]*)$/.exec(given.trim()) ?? []
    if (!id) throw new UsageError(`--open takes "AAA-01 #2: <answer>", not "${given}"`)
    if (!all.some((q) => q.id === id)) throw new UsageError(`--open ${id}: this slice has no such question`)
    settled.set(id, answer.trim())
  }
  return {
    settled: all.filter((q) => settled.has(q.id)).map((q) => ({ ...q, answer: settled.get(q.id) })),
    open: all.filter((q) => !settled.has(q.id)),
  }
}

/** A slice's features, each after the ones it needs inside the slice. */
export function workOrder(slice, plan) {
  const features = byId(plan.features)
  const order = []
  const visit = (id, path = []) => {
    if (order.includes(id) || path.includes(id)) return
    for (const dep of features.get(id)?.dependsOn ?? [])
      if (slice.featureIds.includes(dep)) visit(dep, [...path, id])
    order.push(id)
  }
  for (const id of slice.featureIds ?? []) visit(id)
  return order.map((id) => {
    if (!features.has(id)) throw new UsageError(`${slice.id} names feature ${id}, which does not exist`)
    return features.get(id)
  })
}

/** Decisions that apply, with what to build: the owner's answer where there is one, else the recommendation. */
export function decisionLines(slice, plan) {
  const decisions = byId(plan.decisions)
  return bullets(
    (slice.decisionRefs ?? []).map((id) => {
      const d = decisions.get(id)
      if (!d) throw new UsageError(`${slice.id} names decision ${id}, which does not exist`)
      const open =
        d.status === 'open'
          ? ' The owner has not answered yet: build this so that another choice changes one place.'
          : ''
      const agreed = d.status === 'approved' && d.ownerAnswer ? ` The owner agreed: "${d.ownerAnswer}"` : ''
      return `**${id} ${d.title}.** ${d.question} Apply: ${appliedOf(d)}${agreed}${open}`
    }),
  )
}

/** Whoever changes a name or a text can break an older test that no run of a slice starts. */
export const SEARCH_OLDER = 'search the older tests for each name, text and state you changed, and correct those that are no longer true'

/**
 * The screens of a slice, each with its drawing, for the one who builds them or the validator; null without any.
 * A slice that builds a screen nobody has drawn draws it first, so that the next one finds a picture.
 */
export function screenLines(slice, plan) {
  const drawings = readDrawings(plan)
  const screens = drawingsFor(slice, plan, drawings)
  if (!screens.length) return null
  return bullets(
    screens.map((s) => {
      const about = [`**${s.screen}** ${s.name}${s.route ? `, \`${s.route}\`` : ''}.`, s.states.length && `States: ${s.states.join(', ')}.`]
      const pictures = s.pictures.map((p) => `\`${p.file}\` (${p.width} wide${p.state ? `, "${p.state}"` : ''})`)
      const drawn = [`Drawn: ${pictures.join(', ')}.`, s.sources.length && `Draft: ${s.sources.map((path) => `\`${path}\``).join(', ')}.`, s.keep.length && `Keep: ${s.keep.join(' ')}`]
      const why = s.why ? ` (${s.why})` : ''
      const missing = s.draws
        ? `Not drawn yet${why}: draw it first, in the look of the other pictures and in every state, wide and on a phone${drawings.record ? ` (draft and pictures: ${placesOf(s.screen, drawings.record).map((path) => `\`${path}\``).join(', ')})` : ''}, name the pictures in \`${drawings.file}\`, then build it.`
        : `Not drawn yet${why}${s.by ? `; ${s.by} draws it` : ''}.`
      return [...about, ...(s.drawn ? drawn : [missing])].filter(Boolean).join(' ')
    }),
  )
}

export const criteriaLines = (criteria) => criteria.map((c) => `- **${c.id}** ${c.text}`).join('\n')

/** The part of a brief under "## <heading>", without the heading. */
export const sectionOf = (brief, heading) =>
  new RegExp(`^## ${heading}\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm').exec(brief)?.[1].trim() ?? null

const READERS = ['the one who builds', 'the validator']
/**
 * What the design record of the slice's part, docs/design/<part>.md, says under "Notes for a brief" to one of the
 * readers; null without such a record. Both notes have to be there: the validator's would be missed only when the
 * slice is built.
 */
export function designNotes(slice, plan, reader) {
  const file = `docs/design/${slice.uiTooling}.md`
  const section = slice.uiTooling && sectionOf(readText(join(plan.root, ...file.split('/'))) ?? '', 'Notes for a brief')
  if (!section) return null
  const parts = section.split(new RegExp(`^\\*\\*For (${READERS.join('|')}):\\*\\*`, 'm'))
  const noteFor = (name) => (parts[parts.indexOf(name) + 1] ?? '').trim()
  for (const name of READERS)
    if (!parts.includes(name) || !noteFor(name) || noteFor(name).includes('[[FILL'))
      throw new UsageError(`${file}, "Notes for a brief": "**For ${name}:**" is not filled in, and every brief of this part brings it`)
  return [`From the design record, \`${file}\`:`, noteFor(reader)]
}
