// Writes the validator's brief of one slice. For the coordinator; delivery-process.md sections 5 and 7.
// Render the implementer's brief first: the write set is taken from it, so that both agents work from
// the same one.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import {
  DIGEST,
  LEAVE_CLOSED,
  PROCESS,
  RECORDS,
  SEARCH_OLDER,
  VERIFY,
  commitOf,
  criteriaLines,
  decisionLines,
  designNotes,
  mainFlowsOf,
  screenLines,
  sectionOf,
} from './lib/brief.mjs'
import { UsageError, emit, isMain, readArgs, readText, run } from './lib/cli.mjs'
import { bullets, page } from './lib/markdown.mjs'
import { criteriaOf, loadSoundPlan, pick } from './lib/plan.mjs'
import { short } from '../delivery/tools/lib/cli.mjs'
import { matcher } from '../delivery/tools/lib/globs.mjs'
import { changedSince } from '../delivery/tools/lib/repo.mjs'
import { outsideWriteSet, writeSetIn } from '../delivery/tools/lib/write-set.mjs'

const USAGE = `Usage: node research/plan/make-validator-brief.mjs S-001 [options]

Writes research/delivery/briefs/S-001-validator.md and prints its path. The brief lists what the slice changed
outside its write set, so make it when the implementer has finished.

  --base <commit>   the commit before the slice's work, as a hash or a name such as HEAD, so that the
                    validator sees the slice and no more; without it, the one in the implementer's
                    brief. A slice from a worktree needs it: the first parent of its merge
  --notes "<text>"  for example a place where a merge kept the other side
  --stdout          prints the brief and writes no file
  --force           writes over a brief that was changed by hand
  --root <dir>      another project folder

Exit code: 0 written, 2 refused: no implementer's brief, no base in it, a commit git does not know, a
brief changed by hand, wrong use.`

/** The commit that the implementer's brief begins at. In a lane that line stands elsewhere, and is not this slice's base. */
function baseIn(brief, id) {
  const base = /^Base commit: `([0-9a-f]{7,64})`/m.exec(brief)?.[1]
  if (base) return base
  throw new UsageError(
    `research/delivery/briefs/${id}.md does not name the commit its slice begins at: add --base <the commit before the slice's work> ` +
      '(for a slice from a worktree git rev-parse HEAD^1, right after its merge)',
  )
}

/** The coordinator changes these beside a slice; the brief tells the validator to ignore them. */
const COORDINATORS = matcher(['research/plan/', 'research/artifact/', '.claude/agents/', 'research/PROGRESS.md', 'research/delivery/{actuals.csv,decisions-log.md,followups.md,owner-actions.md}'])

const git = (root, ...args) => {
  const { status, stdout } = spawnSync('git', ['-C', root, '-c', 'core.quotepath=false', ...args], { encoding: 'utf8', windowsHide: true })
  return status === 0 ? stdout : ''
}

/** The paths that only commits of somebody else changed since the base: no message of theirs names the slice. */
function changedByOthers(root, base, id) {
  const isMine = new Map()
  for (const entry of git(root, 'log', '--no-merges', '--name-only', '--format=%x00%B%x01', `${base}..HEAD`).split('\0').slice(1)) {
    const [message, files] = entry.split('\x01')
    for (const path of files.split('\n').filter(Boolean)) isMine.set(path, isMine.get(path) || message.includes(id))
  }
  const open = new Set(git(root, 'diff', '--name-only', 'HEAD').split('\n'))
  return (path) => isMine.get(path) === false && !open.has(path)
}

/** A slice from a lane was built beside another one: the files that both changed, where a merge can lose something. */
function bothSides(slice, plan, base, implementerBrief) {
  const start = /^- Branch: .*Base commit: `([0-9a-f]{7,64})`/m.exec(implementerBrief)?.[1]
  if (!start) return null
  const theirs = new Set(git(plan.root, 'diff', '--name-only', start, base).split('\n').filter(Boolean))
  const both = changedSince(base, plan.root).map((c) => c.path).filter((path) => theirs.has(path) && !path.startsWith('research/'))
  return both.length ? `Changed on both sides while this slice was built: ${pathList(both)}. See that the merge lost nothing of either.` : null
}

const pathList = (paths) => short(paths.map((path) => `\`${path}\``), 20).join(', ')

/** What the slice changed outside its write set, as one paragraph of the brief. */
function outsideLine(slice, plan, base, implementerBrief) {
  const changed = changedSince(base, plan.root).map((c) => c.path).filter((path) => !COORDINATORS(path))
  const report = readText(join(plan.root, 'research', 'delivery', 'reports', `${slice.id}-implementation.md`)) ?? ''
  const all = outsideWriteSet(changed, { writeSet: writeSetIn(implementerBrief), appendOnly: plan.config.plan.appendOnly, report })
  const isOthers = changedByOthers(plan.root, base, slice.id)
  const others = all.outside.filter(isOthers)
  const [outside, unexplained] = [all.outside, all.unexplained].map((paths) => paths.filter((path) => !others.includes(path)))
  const rest = others.length ? ` Not this slice's, by their commits: ${pathList(others)}.` : ''
  if (!outside.length) return `Changed outside it: none.${rest}`
  if (!unexplained.length) return `Changed outside it, and named in the report: ${pathList(outside)}. Judge whether each reason holds.${rest}`
  return `Changed outside it: ${pathList(outside)}. Not named in the report: ${unexplained.length === outside.length ? 'all of these' : pathList(unexplained)}. Find out why.${rest}`
}

const TIER = {
  full: 'Full: all boxes of the definition of done, and the "Full tier" part of the checklist.',
  light:
    'Light: documents or plain configuration only. If the diff turns out to hold runtime code, validate at full depth and say so in the report.',
}

export function renderValidatorBrief(slice, plan, { base, notes, implementerBrief }) {
  const milestone = pick(plan.milestones, slice.milestone, 'milestone')
  const { owned, sliceWide } = criteriaOf(slice, plan)
  const followUps = plan.followUps.get(slice.id) ?? []
  const reports = `research/delivery/reports/${slice.id}`
  const verify = `${VERIFY} --slice ${slice.id}`
  const writeSet = sectionOf(implementerBrief, 'Write set')
  if (!writeSet) throw new UsageError(`research/delivery/briefs/${slice.id}.md has no "## Write set"; render it again`)

  const reaches = plan.config.verify.sliceTests === 'reached'

  return page(
    `# Validator's brief: ${slice.id} ${slice.title}`,
    `Milestone ${milestone.id} ${milestone.title} (${milestone.release}) · kind ${slice.kind} · tier **${slice.validationTier}**`,
    `Base commit: \`${base}\`. The slice is everything that changed since then, committed or not.`,
    bullets([
      `The implementer's brief, with each feature's full text: \`research/delivery/briefs/${slice.id}.md\``,
      `The implementer's report, which you do not trust until you have seen the proof: \`${reports}-implementation.md\``,
      `The implementer's runs: \`research/delivery/logs/${slice.id}/\`. Read result lines; open a log only at its failing lines.`,
      'The checklist: `research/delivery/templates/validator-checklist.md`',
      `The standing rules: \`${DIGEST}\``,
    ]),
    LEAVE_CLOSED,
    ['## Your task', `One pass, in the order of ${PROCESS}, section 7: read the diff, check every criterion, fix what is wrong inside the write set (a behaviour defect with a failing test first), then run the slice's check once. The slice does not go back to its implementer. Defer a defect only when it is too large for your session or needs the owner.`, TIER[slice.validationTier]],
    [
      '## Commands',
      [
        `1. \`git status --porcelain -uall\` and \`git diff --stat ${base}\`: what changed.`,
        `2. While you review and fix: single test files only. ${reaches ? 'The check knows only the older tests that an import, or a rule for a folder, leads to' : 'Nothing runs the older tests for you'}, so ${SEARCH_OLDER}.`,
        `3. \`${verify} --check --list-steps\` shows what the check would run and what it leaves for later. ${
          reaches
            ? "Beside the slice's own tests and yours it runs the older ones known to use what changed, each once, and never a whole suite. `testsToName` lists changed files whose tests nobody can tell: search for them. `--specs <files>` adds one you suspect and it does not find; `--specs none` says that a search found none, and without an answer the run does not count. `--leave-out <files> --why \"<reason>\"` leaves an older test out that proves nothing here; the reason stays in the record."
            : "It runs the slice's own tests and yours, and no others."
        }`,
        `4. \`${verify} --check\`, once, when your fixes are in. Change no file while it runs.${reaches ? mainFlows(slice, plan) : ''}`,
        `5. Red: read every failure, fix them together, then \`${verify} --after-fix\`. Cut off: \`${verify} --resume\`. The run counts when its last line says \`"ok":true\` and \`"final":true\`.`,
      ].join('\n'),
      `What each run covers, and why no slice runs everything: ${PROCESS}, section 15.`,
    ],
    ['## Write set, from the implementer\'s brief', writeSet, outsideLine(slice, plan, base, implementerBrief), bothSides(slice, plan, base, implementerBrief)],
    ['## Criteria', criteriaLines([...owned, ...sliceWide])],
    followUps.length && ['## Follow-ups that land here, to check like criteria', bullets(followUps)],
    ['## Decisions to find in the code', decisionLines(slice, plan)],
    slice.uiTooling && uiSection(slice, plan),
    notes && ['## Notes of the coordinator', notes],
    [
      '## Not yours',
      'The coordinator changes these while you work. Ignore changes there and never edit them:',
      bullets([`\`research/plan/**\`,${existsSync(join(plan.root, 'research', 'artifact')) ? ' `research/artifact/**`,' : ''} \`.claude/agents/**\``, '`research/delivery/briefs/**`, `research/delivery/actuals.csv`', 'other rows of `research/PROGRESS.md` than your own']),
    ],
    [
      '## Records',
      `Write \`${reports}-validation.md\` (template: \`research/delivery/templates/validation-report.md\`; first line \`Verdict: PASS\` or \`Verdict: REJECT\`) and \`${reports}-validation-r1.json\`, part by part as you go. If the report exists, an earlier run was cut off: go on with its first missing part. \`REJECT\` is only for a criterion that cannot be met at all.`,
      `Hand back when \`${RECORDS} --validation ${slice.id}\` passes. Set your own row in \`research/PROGRESS.md\`. No git command that changes state, no agents of your own. A full context is no reason to stop: it is compacted, you read your report and the diff, and go on.`,
    ],
  )
}

/** Whoever built a screen no longer sees what is wrong with it, so the validator is the one who judges it. */
function uiSection(slice, plan) {
  const screens = screenLines(slice, plan)
  return [
    '## User interface',
    `You did not build these screens, so you judge them. Open each one in the running product as a user would, wide and on a phone, in every state, with the keyboard too. Judge what is seen: words, order, spacing, focus, what happens on an error. Its part's \`CLAUDE.md\` says what else to look at.`,
    screens && ['Hold each one against its picture. A difference is a defect, unless the report gives a reason that holds:', screens],
    designNotes(slice, plan, 'the validator'),
  ]
}

function mainFlows(slice, plan) {
  if (!slice.sharedCode) return ''
  const why = ' This slice changes code most of the product uses'
  return mainFlowsOf(plan).length
    ? `${why}, so the check adds the **main flows** by itself. When it reports that they fail widely, fix what they share before anything else.`
    : `${why}, and no main flows are named yet (\`mainFlows\` in the delivery settings), so the check adds none: name with \`--specs\` the tests that show the product still does its main job, or say in the report that there are none.`
}

function main(argv) {
  const args = readArgs(argv, {
    options: {
      base: { type: 'string' },
      notes: { type: 'string' },
      stdout: { type: 'boolean' },
      force: { type: 'boolean' },
    },
    positionals: ['S-001'],
  })
  const plan = loadSoundPlan(args.root)
  const slice = pick(plan.slices, args.positionals[0], 'slice')
  const implementerBrief = readText(join(args.root, 'research', 'delivery', 'briefs', `${slice.id}.md`))
  if (!implementerBrief)
    throw new UsageError(`render the implementer's brief first: node research/plan/make-brief.mjs ${slice.id}`)
  const base = commitOf(args.root, args.base ?? baseIn(implementerBrief, slice.id))
  const text = renderValidatorBrief(slice, plan, { base, notes: args.notes, implementerBrief })
  emit(args.root, `research/delivery/briefs/${slice.id}-validator.md`, text, args)
}

if (isMain(import.meta.url)) await run('make-validator-brief', USAGE, main)
