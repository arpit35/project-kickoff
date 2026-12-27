// Writes the implementer's brief of one slice. For the coordinator; delivery-process.md section 5.
import { existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'

import {
  LEAVE_CLOSED,
  PROCESS,
  RECORDS,
  SEARCH_OLDER,
  VERIFY,
  criteriaLines,
  decisionLines,
  designNotes,
  headOf,
  screenLines,
  settleQuestions,
  standingRules,
  uncommitted,
  waitingFor,
  workOrder,
} from './lib/brief.mjs'
import { UsageError, emit, isMain, readArgs, run, splitList } from './lib/cli.mjs'
import { buildingGates, gateText } from './lib/ledger.mjs'
import { bullets, page } from './lib/markdown.mjs'
import { CLOSED_SLICE, ENUMS, buildersOf, byId, criteriaOf, loadSoundPlan, pick } from './lib/plan.mjs'
import { shareOf, takenOver, unnamedRules } from './lib/split-rules.mjs'
import { overlaps, pathProblem } from './lib/write-sets.mjs'
import { sizeProblems } from './context-budget.mjs'

const USAGE = `Usage: node research/plan/make-brief.mjs S-001 [options]

Writes research/delivery/briefs/S-001.md from the plan and prints its path.

  --write "<paths; separated>"     the write set, in place of the one in slices.json
  --also "<path>: <why>"           a path the write set lacks; it stands there with its reason. May be repeated
  --hot "<files; separated>"       hot files this slice may change
  --no-touch "<files; separated>"  files another running slice owns
  --notes "<text>"                 what earlier slices taught: a trap, a helper to reuse, a moved file. A path the
                                   slice may write goes into --also: the checks and the validator do not read notes
  --open "AAA-01 #2: <answer>"     answers an open question of a feature for this slice; may be repeated
  --worktree                       the slice runs in its own git worktree (open it first with worktree.mjs)
  --stdout                         prints the brief and writes no file
  --force                          writes over a brief that was changed by hand
  --root <dir>                     another project folder

Exit code: 0 written, 2 refused: a gate that is not open, an open question without an answer, no write
set, a half of a cut feature whose rules nobody named, a design record without its notes for a brief, a brief
changed by hand, wrong use.`

const OPTIONS = {
  write: { type: 'string' },
  also: { type: 'string', multiple: true, default: [] },
  hot: { type: 'string' },
  'no-touch': { type: 'string' },
  notes: { type: 'string' },
  open: { type: 'string', multiple: true, default: [] },
  worktree: { type: 'boolean' },
  stdout: { type: 'boolean' },
  force: { type: 'boolean' },
}

/** The brief's text. `lane` is the open worktree's record, or null for the shared tree, whose last commit is `options.base`. */
export function renderBrief(slice, plan, options = {}, lane = null) {
  const features = workOrder(slice, plan)
  const questions = settleQuestions(features, options.open ?? [])
  if (questions.open.length)
    throw new UsageError(
      `${slice.id} has questions nobody has answered. Add "Answered: …" to each in its feature's file, or give --open "${questions.open[0].id}: <answer>":\n` +
        questions.open.map((q) => `  ${q.id}: ${q.question}`).join('\n'),
    )
  const lost = unnamedRules(slice, plan)
  if (lost.length)
    throw new UsageError(`${slice.id} would lose rules, because its brief is all its agent reads. Name them in the plan first:\n${lost.map((line) => `  ${line}`).join('\n')}`)
  const given = pathsGiven(options)
  const writeSet = given.write.length ? given.write : (slice.writeSet ?? [])
  if (!writeSet.length) throw new UsageError(`${slice.id} has no write set: add it to slices.json or give --write`)

  const why = 'it waited for this slice: fill it in, or say in your report why the project does without it'
  for (const { path } of waitingFor([slice.id], plan.root))
    if (![...writeSet, ...given.also.map((x) => x.path)].includes(path)) given.also.push({ path, why })

  const milestone = pick(plan.milestones, slice.milestone, 'milestone')
  const slices = byId(plan.slices)
  const criteria = criteriaOf(slice, plan)
  const report = `research/delivery/reports/${slice.id}-implementation.md`
  const needs = (slice.dependsOn ?? []).map((id) => `${id} ${slices.get(id)?.title ?? ''}`.trim())
  const followUps = plan.followUps.get(slice.id) ?? []
  const lead = lane && plan.config.lanes === 'paired' ? plan.slices.find((s) => s.status === 'implemented' && s.id !== slice.id) : null

  return page(
    `# Brief: ${slice.id} ${slice.title}`,
    `Milestone ${milestone.id} ${milestone.title} (${milestone.release}) · kind ${slice.kind} · ${features.length ? `features in work order: ${features.map((f) => f.id).join(', ')}` : 'no features, work for the project itself'}`,
    `Built on: ${needs.join('; ') || 'nothing before it'}.`,
    !lane && options.base && `Base commit: \`${options.base}\`. What differs from it is your slice.`,
    LEAVE_CLOSED,
    lane && laneSection(slice, lane, report, plan.root),
    lead && leadSection(slice, lead, [...writeSet, ...given.also.map((x) => x.path)], plan),
    ['## Goal', slice.summary, `It serves the milestone's goal: ${milestone.goal}`],
    ['## Scope', 'In:', bullets(slice.scope?.in), 'Out. Do not build these; note what you find missing:', bullets(slice.scope?.out)],
    [
      '## Write set',
      'You may create or change:',
      bullets([...writeSet.map((p) => `\`${p}\``), ...given.also.map(({ path, why }) => `\`${path}\` (added: ${why})`), `\`${report}\``]),
      plan.config.plan.appendOnly.length && `Records every slice adds to where they apply: ${plan.config.plan.appendOnly.map((p) => `\`${p}\``).join(', ')}.`,
      `Hot files you may change: ${given.hot.map((p) => `\`${p}\``).join(', ') || 'none beyond the list above'}.`,
      given.noTouch.length && `Not yours, another running slice owns them: ${given.noTouch.map((p) => `\`${p}\``).join(', ')}.`,
    ],
    features.length && [
      '## Features',
      'The number of a criterion, such as `AAA-01 #2`, is how your tests, your report and the validator name it.',
      features.map((f, i) => featureSection(f, i + 1, { slice, plan, criteria, questions })),
    ],
    criteria.sliceWide.length && ['## Criteria of the whole slice', criteriaLines(criteria.sliceWide)],
    followUps.length && ['## Follow-ups that land here', bullets(followUps)],
    ['## Tests', testLines(slice), 'Which tier fits what is in the "Testing" table of `CLAUDE.md`.'],
    ['## Observability and security', 'Observability:', bullets(slice.observability), 'Security:', bullets(slice.security)],
    ['## Decisions that apply', decisionLines(slice, plan)],
    slice.uiTooling && uiSection(slice, plan),
    slice.risks?.length && ['## Risks', bullets(slice.risks)],
    options.notes && ['## Notes of the coordinator', options.notes],
    howToWork(slice, features, report, { lane, plan }),
    ['## Standing rules', standingRules(plan.root)],
  )
}

/** The paths of the options, each one checked: a sentence among them would read as a path everywhere else. */
function pathsGiven(options) {
  const paths = (option) => splitList(options[option]).map((path) => checked(option, path))
  const also = (options.also ?? []).map((text) => {
    const [, path, why] = /^([^:]+):\s*(\S[^]*)$/.exec(text.trim()) ?? []
    if (!path) throw new UsageError(`--also takes "<path>: <why>", not "${text}"`)
    return { path: checked('also', path.trim()), why: why.replaceAll('`', '').trim() } // what stands in backticks there is a path
  })
  if (/\bwrite.set\b/i.test(options.notes ?? ''))
    throw new UsageError('--notes speaks of the write set, and neither the checks nor the validator read it there: give each path with --also "<path>: <why>"')
  return { write: paths('write'), hot: paths('hot'), noTouch: paths('no-touch'), also }
}

function checked(option, path) {
  const problem = pathProblem(path)
  if (problem) throw new UsageError(`--${option}, ${problem}`)
  return path
}

/** What a slice has to know that starts from one whose validator is still at work. */
function leadSection(slice, lead, writeSet, plan) {
  const both = overlaps(writeSet, lead.writeSet ?? [], plan.config.plan)
  return [
    `## ${lead.id} is still being validated`,
    `Your folder starts at its commit, marked "validation pending", while its validator reviews and repairs it in the main folder. ${PROCESS}, section 18.`,
    bullets(
      [
        `Build on what ${lead.id} ${lead.title} made as you find it. When something in it is wrong, never repair it: say it in your report under "For another slice", and its validator does.`,
        both.length && `Paths you both write: ${both.map((path) => `\`${path}\``).join(', ')}. Change there what your slice needs and no more, because both sides are merged.`,
        'The repairs reach your branch with the merge, after you have handed back. Do not fetch or merge them yourself.',
      ].filter(Boolean),
    ),
  ]
}

const named = (lines) => bullets(lines.map((l) => `${l.text} (${l.by.join(', ')})`))

function featureSection(f, position, { slice, plan, criteria, questions }) {
  const mine = criteria.owned.filter((c) => c.feature === f.id)
  const others = criteria.elsewhere
    .filter((c) => c.feature === f.id)
    .map((c) => {
      const owner = buildersOf(plan.slices, f.id).find(
        (s) => s.id !== slice.id && criteriaOf(s, plan).owned.some((o) => o.id === c.id),
      )
      return `${c.id}${owner ? ` (${owner.id})` : ''}`
    })
  const settled = questions.settled.filter((q) => q.feature === f.id)
  const share = shareOf(slice, f, plan)
  const own = (kind) => bullets(share.own.filter((l) => l.kind === kind).map((l) => l.text), '- none of its own in this slice')
  return [
    `### ${position}. ${f.id} ${f.title}`,
    `${f.oneLiner}`,
    `**What.** ${f.what}`,
    `**Why.** ${f.why}`,
    `**Example.** ${f.example}`,
    ['**Behaviour**', own('behaviour')],
    ['**States**', own('states')],
    slice.kind !== 'fix' &&
      takenOver(f, plan).map(({ feature, lines }) => [
        `**Rules that ${feature.id} left to this feature, to build here**`,
        bullets(lines.map((l) => l.text)),
        `Its observability: ${feature.observability} Its security: ${feature.security}`,
      ]),
    share.before.length && ['**Built before, and still true**', named(share.before)],
    share.later.length && ['**Built later, not here**', named(share.later)],
    ['**You have to prove**', criteriaLines(mine) || '- no criterion of its own; see the criteria of the whole slice'],
    others.length && `Proven elsewhere, do not build these here: ${others.join(', ')}.`,
    settled.length && ['**Questions, settled**', bullets(settled.map((q) => (q.answer ? `${q.question} Answered: ${q.answer}` : q.question)))],
    `**Observability.** ${f.observability}`,
    `**Security.** ${f.security}`,
    f.risks?.length && ['**Risks**', bullets(f.risks)],
  ]
}

const testLines = (slice) =>
  bullets(
    ENUMS.testTiers.filter((tier) => slice.tests?.[tier]?.length).map((tier) => `${tier}: ${slice.tests[tier].join('; ')}`),
    '- none planned; say in your report how each criterion is proven',
  )

function uiSection(slice, plan) {
  const { [slice.uiTooling]: mine = '.', ...rest } = plan.config.plan.folders
  const others = Object.values(rest).filter((folder) => folder !== '.' && folder !== mine)
  const skill = plan.config.uiSkills?.[slice.uiTooling]
  const root = mine === '.'
  const apart = others.length
    ? `: ${others.map((folder) => `\`${folder}/\``).join(' and ')} ${others.length > 1 ? 'have rules' : 'has rules'} of ${others.length > 1 ? 'their' : 'its'} own, and they are never mixed`
    : ''
  const screens = screenLines(slice, plan)
  return [
    '## User interface',
    `This slice has UI${root ? '' : ` in \`${mine}/\``}. ${skill ? `Its design skill is \`${skill}\`; ` : ''}\`${root ? '' : `${mine}/`}CLAUDE.md\` names the references and the design documents. Use only those${apart}. Open the result as a user would, look at it, and put the screenshots' paths in your report, with one \`UI tooling:\` line for each UI feature (${PROCESS}, section 12).`,
    screens && ['Your screens. Look at each picture before you write its screen, and build what it shows:', screens, `Then take a screenshot of each screen and state you built, wide and on a phone, as \`research/delivery/reports/${slice.id}-<AREA>-<screen>[-<state>]-<width>.png\`: the review page shows it beside the drawing.`],
    designNotes(slice, plan, 'the one who builds'),
  ]
}

/** What an agent in its own worktree has to know. The record comes from worktree.mjs open. */
function laneSection(slice, lane, report, root) {
  const folder = relative(root, lane.path).replaceAll('\\', '/')
  const ports = Object.entries(lane.ports ?? {}).map(([name, port]) => `${name}=${port}`)
  // The name of the Compose project matters without a port too: two lanes would share containers and their data.
  const isCompose = ['compose.yaml', 'compose.yml', 'docker-compose.yml', 'docker-compose.yaml'].some((file) => existsSync(join(root, file)))
  const settings = [...ports, ...(ports.length || isCompose ? [`COMPOSE_PROJECT_NAME=${lane.composeProject}`] : [])]
  return [
    `## Your worktree (lane ${lane.lane})`,
    `You work in a git worktree, a second folder of this repository with its own branch, while other agents work in other folders. Rules: ${PROCESS}, section 18.`,
    bullets([
      `Folder: \`${folder}\`, counted from the main folder, the one this brief lies in; its full path begins like the brief's in the message that started you. Enter it first with \`EnterWorktree\`, also when you continue an interrupted run. Without that tool, use full paths under it and start every command with \`cd "<full path>" &&\`. Never create or remove a worktree.`,
      `Branch: \`${lane.branch}\`. Base commit: \`${lane.baseCommit}\`. Your work stays uncommitted; the coordinator commits and merges it.`,
      'Install the dependencies in this folder before anything else: they are not shared between folders.',
      settings.length && `Your lane's settings, on the same command line as every server, container or test you start by hand: \`${settings.join(' ')}\`. \`verify.mjs\` and \`machine-lock.mjs\` set them by themselves.`,
      `Write only inside this folder, your report \`${report}\` too. This brief lies in the main folder: read it there, change nothing there.`,
      'Do not touch `research/PROGRESS.md`, `research/plan/**` or the briefs. The coordinator keeps the ledger; your reply carries your status.',
      'Builds, coverage and browser runs outside `verify.mjs` go through `node research/delivery/tools/machine-lock.mjs run -- <command…>`, because the other agents test on this machine too.',
    ].filter(Boolean)),
    'Reply with these lines when you hand back:',
    `\`\`\`text\nStatus: implemented | blocked: <reason>\nSlice: ${slice.id}\nWorktree: ${folder}\nBranch: ${lane.branch}\nReport: ${report}\nLast check: ok <true|false>, final <true|false>\nOutside the write set: <files and why, or none>\nFor the merge: <generated files, migrations, records others may also have changed, or none>\n\`\`\``,
  ]
}

function howToWork(slice, features, report, { lane, plan }) {
  const ledger = lane ? 'Leave the ledger alone' : 'Set your own row in `research/PROGRESS.md` (find it with a search) and no other'
  const own = `${VERIFY} --slice ${slice.id} --own`
  const reaches = plan.config.verify.sliceTests === 'reached'
  const check = reaches
    ? `\`${own} --tests <files>\`. It finds your new and changed tests itself; \`--tests\` names older test files you have a reason to think you broke, and is left out when there are none.`
    : `\`${own}\`. It finds your new and changed tests itself and runs no others. So before it, ${SEARCH_OLDER}: they are then tests of this slice.`
  return [
    '## How to work',
    [
      `1. **One ${features.length ? 'feature' : 'part of the scope'} at a time**, with its tests, in the order above. Then write its section in \`${report}\` (template: \`research/delivery/templates/implementation-report.md\`) before you write code for the next. That section is your checkpoint. If the report exists, an earlier run was cut off: read it and the current diff, and go on with the first part that has no section.`,
      `2. **Your own check, once**, when everything is built: ${check} Red: read every failure, fix them together, then \`${own} --after-fix\`. Cut off: \`${VERIFY} --slice ${slice.id} --resume\`. What runs where, and why no more than this: ${PROCESS}, section 15.`,
      `3. **Done** means every box of ${PROCESS}, section 6, and every criterion above with its evidence in the report.`,
      `4. **Hand back** when the report's first line is \`Status: implemented\` or \`Status: blocked: <reason>\` and \`${RECORDS} --implementation ${slice.id}\` passes. ${ledger}. A full context is no reason to stop: it is compacted, you read your report and the diff, and go on.`,
    ].join('\n'),
  ]
}

/** The lane that worktree.mjs opened for this slice. */
async function openLane(root, id) {
  const tool = pathToFileURL(join(root, 'research', 'delivery', 'tools', 'lib', 'lanes.mjs')).href
  const { openLanes } = await import(tool)
  const lane = openLanes(root).find((l) => l.id === id)
  if (!lane)
    throw new UsageError(`${id} has no open worktree. First: node research/delivery/tools/worktree.mjs open ${id}`)
  return lane
}

async function main(argv) {
  const args = readArgs(argv, { options: OPTIONS, positionals: ['S-001'] })
  const plan = loadSoundPlan(args.root)
  const slice = pick(plan.slices, args.positionals[0], 'slice')
  if (CLOSED_SLICE.includes(slice.status)) throw new UsageError(`${slice.id} is ${slice.status}`)
  const gates = buildingGates(plan, slice)
  if (gates.length && !args.stdout) throw new UsageError(gateText(gates))
  if (gates.length) console.error(`note: ${gateText(gates)}`)
  const lane = args.worktree ? await openLane(args.root, slice.id) : null
  const base = headOf(args.root)
  const text = renderBrief(slice, plan, { ...args, base }, lane)
  const others = lane || !base ? [] : uncommitted(args.root)
  if (others.length)
    console.error(
      `note: not committed yet: ${others.slice(0, 3).join(', ')}${others.length > 3 ? ` and ${others.length - 3} more` : ''}. The check would take this for a change of ${slice.id}. Commit it first and render again, unless ${slice.id} itself wrote it`,
    )
  const slices = byId(plan.slices)
  for (const id of slice.dependsOn ?? []) {
    const { status } = slices.get(id) ?? {}
    const isPending = status === 'implemented' && plan.config.lanes === 'paired'
    if (status !== 'validated' && !(isPending && lane))
      console.error(`note: ${id} is ${status}; start the agent when it is validated${isPending ? ', or in a worktree (--worktree)' : ''}`)
  }
  for (const { path, until, isHere } of waitingFor([slice.id, slice.milestone], args.root))
    if (!isHere)
      console.error(
        `note: ${path} waits for ${until}: take it out of "later" in research/kickoff.json, run the scaffold of the skill project-kickoff and commit it, so that the agent finds it`,
      )
  for (const problem of slice.status === 'planned' ? sizeProblems(slice, plan) : [])
    console.error(`note: ${slice.id} ${problem}`)
  emit(args.root, `research/delivery/briefs/${slice.id}.md`, text, args)
}

if (isMain(import.meta.url)) await run('make-brief', USAGE, main)
