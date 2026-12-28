// Writes the milestone tester's brief. For the coordinator; delivery-process.md sections 5 and 8.
import { DIGEST, LEAVE_CLOSED, PROCESS, VERIFY } from './lib/brief.mjs'
import { emit, isMain, readArgs, run } from './lib/cli.mjs'
import { bullets, matrixText, numbered, page, scenarioText, table } from './lib/markdown.mjs'
import { CLOSED_SLICE, byId, isLive, loadSoundPlan, pick } from './lib/plan.mjs'
import { withoutCovered } from './lib/write-sets.mjs'

const USAGE = `Usage: node research/plan/make-milestone-brief.mjs M0 [options]

Writes research/delivery/milestones/M0/brief.md and prints its path.

  --notes "<text>"  open advisories, a cell that cannot run here, what the owner wants to see
  --stdout          prints the brief and writes no file
  --force           writes over a brief that was changed by hand
  --root <dir>      another project folder

Exit code: 0 written, 2 refused: a brief changed by hand, wrong use.`

export function renderMilestoneBrief(milestone, plan, { notes } = {}) {
  const slices = byId(plan.slices)
  const all = (milestone.sliceIds ?? []).map((id) => slices.get(id)).filter(Boolean)
  const mine = all.filter(isLive)
  const out = all.filter((s) => !isLive(s))
  const followUps = plan.followUps.get(milestone.id) ?? []
  const release = plan.releases.find((r) => r.id === milestone.release)
  const last = plan.milestones.filter((m) => m.release === milestone.release).at(-1)?.id === milestone.id
  const folder = `research/delivery/milestones/${milestone.id}`
  const verify = `${VERIFY} --slice ${milestone.id}`
  const shared = mine.filter((s) => s.sharedCode).map((s) => s.id)
  const browsers = milestone.matrix?.browsers ?? []
  const { sliceTests, checkpointEvery, proofRuns } = plan.config.verify
  const ranBy = sliceTests === 'reached' ? 'No slice ran a whole suite, only the tests known to use what it changed' : 'The slices ran their own tests only'
  const seen = `${ranBy}${checkpointEvery ? ', and since the last checkpoint nobody ran the others' : ''}: a break in an unexpected place is found here`

  return page(
    `# Milestone brief: ${milestone.id} ${milestone.title}`,
    `Release ${milestone.release}${release ? ` (${release.title})` : ''}. ${last ? 'This is its last milestone: a `go` is a recommendation until the owner signs the `GATE` row, and your last run is a complete one on the final tree.' : 'Not a release gate.'}`,
    LEAVE_CLOSED,
    ['## Goal', milestone.goal],
    [
      '## Slices',
      table(['Slice', 'Title', 'Features', 'Status'], mine.map((s) => [s.id, s.title, s.featureIds?.join(', '), s.status])),
      out.length && `Not part of it: ${out.map((s) => `${s.id} (${s.status})`).join(', ')}. What such a slice left half-built is a defect.`,
      'Every slice listed has to be `validated` before you start. Their reports are in `research/delivery/reports/`.',
    ],
    ['## Scenarios', (milestone.e2eScenarios ?? []).map((s) => [`### ${s.id} ${s.title}`, scenarioText(s)])],
    ['## Matrix', matrixText(milestone.matrix)],
    followUps.length && ['## Follow-ups to settle in this pass', bullets(followUps)],
    ['## Release gate', bullets(milestone.releaseGate, '- no items for this milestone')],
    notes && ['## Notes of the coordinator', notes],
    [
      '## The order of your runs',
      numbered([
        `**Known problems first**: open follow-ups and advisories for this milestone${shared.length ? `, those in shared code before all others (${shared.join(', ')} changed it)` : ''}.`,
        `**Everything, once**: \`${verify} --full\`. ${seen}. So expect red tests, and read every failure before the first fix: one cause often breaks several.`,
        `**The scenarios** above, as automated tests in the folder the "Testing" table of \`CLAUDE.md\` gives, with real clicks, keys or commands.`,
        browsers.length > 1 && '**The wide run**: every browser test in the browsers of the matrix that the full run left out.',
        `**The matrix**: the scenarios in every cell, each system with its JUnit report in \`research/delivery/logs/${milestone.id}/matrix/\`. Then \`node research/delivery/tools/matrix-report.mjs --milestone ${milestone.id}\` says which cells are still open.`,
        `**After a fix**: \`${verify} --after-fix\`; after a cut: \`${verify} --resume\`; one step alone: \`${verify} --steps <a,b>\`. What failed runs again where it failed, with the tests of the code the fix changed; for code most of the product uses also the main flows, in every environment. Never a second whole run, wide run or matrix: the tool refuses a suite that has run.`,
        `**Proofs, once, when the last repair is in**: every test you repaired because it failed only sometimes, and those that wait from the slices, all in one command, ${proofRuns.milestone} runs each: \`node research/delivery/tools/prove.mjs --slice ${milestone.id} --waiting "<test file>::<title>" …\`.`,
        plan.parts.includes('server') && '**Last**: tests against a running local stack, where the project has them, because they delete its data.',
      ].filter(Boolean)),
      `\`${verify} --full --list-steps\` prints the steps. The reasons and the rules for late fixes: ${PROCESS}, sections 8 and 15.`,
    ],
    ['## Write set', 'You fix what you find, in this one pass. Yours are the scenario tests and their helpers, the records below, and what the slices could change:', bullets(withoutCovered(mine.flatMap((s) => s.writeSet ?? [])).map((p) => `\`${p}\``))],
    [
      '## Records',
      `Write \`${folder}/report.md\` (template: \`research/delivery/templates/milestone-report.md\`), \`evidence.md\`, \`defects.json\` and \`gonogo.json\` beside it, each part when its step is done. If the report exists, an earlier run was cut off: go on with its first missing part.`,
      `The standing rules are in \`${DIGEST}\`. No git command that changes state, no agents of your own; set only your own row in \`research/PROGRESS.md\`. A full context is no reason to stop: it is compacted, you read your report and the diff, and go on.`,
    ],
  )
}

function main(argv) {
  const args = readArgs(argv, {
    options: { notes: { type: 'string' }, stdout: { type: 'boolean' }, force: { type: 'boolean' } },
    positionals: ['M0'],
  })
  const plan = loadSoundPlan(args.root)
  const milestone = pick(plan.milestones, args.positionals[0], 'milestone')
  const waiting = plan.slices.filter(
    (s) => s.milestone === milestone.id && !CLOSED_SLICE.includes(s.status),
  )
  if (waiting.length)
    console.error(`note: not validated yet: ${waiting.map((s) => `${s.id} (${s.status})`).join(', ')}; the pass starts when all are`)
  emit(args.root, `research/delivery/milestones/${milestone.id}/brief.md`, renderMilestoneBrief(milestone, plan, args), args)
}

if (isMain(import.meta.url)) await run('make-milestone-brief', USAGE, main)
