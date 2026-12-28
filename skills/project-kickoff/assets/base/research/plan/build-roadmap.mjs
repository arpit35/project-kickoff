// Checks every file of the plan, and writes the readable copies and roadmap.json, the one file the
// review page is built from. Run it after every change of the plan.
import { join } from 'node:path'

import { UsageError, count, isMain, readArgs, readText, run, toJson, writeText } from './lib/cli.mjs'
import { checkPlan } from './lib/check.mjs'
import { renderAll } from './lib/markdown.mjs'
import { outline } from './lib/outline.mjs'
import { buildersOf, loadPlan } from './lib/plan.mjs'
import { refusedBriefs, refusedInWords } from './lib/split-rules.mjs'

const USAGE = `Usage: node research/plan/build-roadmap.mjs [--strict] [--check | --outline] [--quiet]

Checks areas.json, features/*.json, decisions.json, slices.json, milestones.json, examples.json,
recommended-flow.json and their links to the vision brief, the gaps and the competitor matrix. When
they are sound, writes roadmap.json, feature-catalogue.md, features/*.md, decisions.md, slices.md,
milestones.md, flow-and-examples.md and traceability.md.

  --strict       what is unfinished also fails (use it from the end of planning on), and one line names the planned
                 slices whose brief would be refused
  --check        writes nothing; fails when a generated file is missing or out of date
  --outline      writes nothing; prints the plan in short, without ids, for an owner who reads it in a chat:
                 what each stage brings, what is not in it, what only they can answer
  --quiet        prints problems only, no notes and no summary
  --root <dir>   another project folder

Exit code: 0 sound, 1 problems (nothing is written) or, with --check, pages out of date, 2 wrong use.`

/** roadmap.json without its date. */
export function roadmapOf(plan) {
  const { name, slug, tagline } = plan.config.project
  return {
    project: { name, slug, tagline },
    releases: plan.releases,
    areas: plan.areas,
    features: plan.features.map((f) => ({ ...f, sliceIds: buildersOf(plan.slices, f.id).map((s) => s.id) })),
    decisions: plan.decisions,
    gaps: plan.gaps,
    slices: plan.slices,
    milestones: plan.milestones,
    examples: plan.examples,
    flow: plan.flow,
    first5Minutes: plan.first5Minutes,
    digest: plan.digest,
    matrix: plan.matrix,
    stats: {
      features: plan.features.length,
      slices: plan.slices.filter((s) => s.status !== 'dropped').length,
      milestones: plan.milestones.length,
      validatedSlices: plan.slices.filter((s) => s.status === 'validated').length,
      decisionsOpen: plan.decisions.filter((d) => d.status === 'open').length,
      gaps: plan.gaps.length,
    },
  }
}

/** Keeps the old date while nothing else changed, so that a second run changes no file. */
export function withDate(content, previousText, now) {
  try {
    const { generated, ...previous } = JSON.parse(previousText)
    if (generated && toJson(previous) === toJson(content)) return { generated, ...content }
  } catch {
    // No roadmap yet, or a broken one: it is written anew.
  }
  return { generated: now.toISOString(), ...content }
}

function main(argv) {
  const given = readArgs(argv, {
    options: { strict: { type: 'boolean' }, check: { type: 'boolean' }, outline: { type: 'boolean' }, quiet: { type: 'boolean' } },
  })
  const { root, strict, check } = given
  const quiet = given.quiet || given.outline
  if (readText(join(root, 'research', 'plan', 'areas.json')) === null)
    throw new UsageError(`there is no research/plan/areas.json in ${root}`)
  const plan = loadPlan(root)
  const { errors, gaps, notes } = checkPlan(plan)
  for (const line of errors) console.error(`error  ${line}`)
  if (strict || !quiet) for (const line of gaps) console.error(`${strict ? 'error ' : 'todo  '} ${line}`)
  if (!quiet) for (const line of notes) console.log(`note   ${line}`)
  if (errors.length || (strict && gaps.length)) {
    const n = errors.length + (strict ? gaps.length : 0)
    console.error(`build-roadmap: ${count(n, 'problem')}; nothing was written`)
    return 1
  }
  if (given.outline) {
    process.stdout.write(outline(plan))
    if (gaps.length) console.error(`build-roadmap: ${count(gaps.length, 'point')} of the plan unfinished; --strict names them`)
    return 0
  }
  const roadmap = withDate(roadmapOf(plan), readText(join(plan.dir, 'roadmap.json')), new Date())
  const files = Object.entries({ 'roadmap.json': toJson(roadmap), ...renderAll(plan) })
  const pathOf = (name) => join(plan.dir, ...name.split('/'))
  const refused = strict ? refusedBriefs(plan) : []
  if (refused.length) console.log(refusedInWords(refused))
  if (check) return reportStale(files.map(([name, text]) => [name, text, readText(pathOf(name))]), quiet)
  const written = files.filter(([name, text]) => writeText(pathOf(name), text)).length
  if (!quiet) {
    const s = roadmap.stats
    console.log(
      `build-roadmap: ok. ${count(s.features, 'feature')}, ${count(s.slices, 'slice')} (${s.validatedSlices} validated), ` +
        `${count(s.milestones, 'milestone')}, ${count(s.decisionsOpen, 'decision')} open, ${gaps.length} to do; ${count(written, 'file')} written`,
    )
  }
  return 0
}

/** Names the generated files whose text on the disk is not the one the plan gives. */
function reportStale(files, quiet) {
  const stale = files.filter(([, text, there]) => text !== there)
  for (const [name, , there] of stale)
    console.error(`error  research/plan/${name} is ${there === null ? 'missing' : 'out of date'}`)
  if (stale.length) console.error('build-roadmap: run node research/plan/build-roadmap.mjs to write them')
  else if (!quiet) console.log('build-roadmap: ok, and every generated file is up to date')
  return stale.length ? 1 : 0
}

if (isMain(import.meta.url)) await run('build-roadmap', USAGE, main)
