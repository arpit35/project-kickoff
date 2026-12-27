// What has to follow a change of the records, in the one order that works: form, figures, plan pages, then the check of
// everything. Then what is ready to commit, with a subject for it. The commit itself stays with the coordinator.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { readLedger } from '../../../../plan/lib/ledger.mjs'
import { git } from '../repo.mjs'
import { startPlan } from '../spawn.mjs'
import { LEDGER, MILESTONES, SLICES } from './ledger.mjs'
import { COMMIT } from './settings.mjs'

const RESEARCH = fileURLToPath(new URL('../../../../', import.meta.url))
const PAGES = ['plan/build-roadmap.mjs', '--quiet']
const SCRIPTS = [['plan/context-budget.mjs', '--write'], [...PAGES, '--strict'], ['delivery/tools/check-records.mjs']]
const RECORDS = 'research/'
/** Lines of a green script that somebody has to act on; the rest of what it says is only for looking things up. */
const ADVICE = /^(Sizes|to do):/

/** Runs a command to its end: `{ ok, lines }`. */
function run(argv, root) {
  const { file, args, options } = startPlan(argv, { cwd: root })
  const r = spawnSync(file, args, { cwd: root, encoding: 'utf8', windowsHide: true, ...options })
  const lines = `${r.stdout ?? ''}${r.stderr ?? ''}${r.error ? `\n${r.error.message}` : ''}`.split(/\r?\n/).filter((l) => l.trim())
  return { ok: r.status === 0, lines }
}
const runScript = ([script, ...args], root) => run(['node', join(RESEARCH, script), ...args, '--root', root], root)

/** Builds the readable pages of the plan again. Returns why that did not work, or null. */
export function buildPages(root) {
  if (!existsSync(join(root, 'research/plan/areas.json'))) return null
  const { ok, lines } = runScript(PAGES, root)
  return ok ? null : (lines[0] ?? 'build-roadmap.mjs failed')
}

/** The records that people and agents write. The plan's files are left out: their form is the one its scripts give them. */
const isWritten = (path) => path === LEDGER || (/^research\/delivery\/.*\.(md|json)$/.test(path) && !path.startsWith('research/delivery/tools/'))

/** What a new status is called in a commit subject, the weightiest first. */
const SLICE_WORDS = {
  validated: (id) => `record ${id}'s validation`,
  implemented: (id) => `record ${id}'s implementation`,
  rejected: (id) => `${id} is rejected`,
  blocked: (id) => `${id} is blocked`,
  dropped: (id) => `drop ${id}`,
  in_progress: (id) => `start ${id}`,
}
const MILESTONE_WORDS = {
  done: (id) => `${id} is done`,
  go: (id) => `record ${id}'s go`,
  'no-go': (id) => `record ${id}'s no-go`,
  testing: (id) => `${id}'s pass begins`,
}

/** Steps that are neither a slice nor a milestone, by their ledger row. */
const STEP_WORDS = {
  done: (id) => `${id} is done`,
  blocked: (id) => `${id} is blocked`,
  in_progress: (id) => `start ${id}`,
}

/** What happened between two states of a list, in short phrases. */
export function phrases(words, before, now) {
  const was = new Map(before.map((x) => [x.id, x.status]))
  const order = Object.keys(words)
  return now
    .filter((x) => words[x.status] && was.get(x.id) !== x.status)
    .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status))
    .map((x) => words[x.status](x.id))
}

/** A subject of at most `maxSubject` characters: as many phrases as fit. */
export function subjectFor(said, { maxSubject, recordsPrefix: start } = COMMIT) {
  if (!said.length) return `${start}update the records`
  let subject = start + said[0]
  for (const phrase of said.slice(1)) {
    if (`${subject}; ${phrase}`.length > maxSubject) break
    subject += `; ${phrase}`
  }
  return subject
}

/** What `read` makes of a file as it was committed last; an empty list when there is nothing to read. */
const atHead = (root, file, read) => {
  try {
    return read(git(['show', `HEAD:${file}`], { cwd: root, ok: true }) ?? '')
  } catch {
    return []
  }
}
const slicesIn = (text) => JSON.parse(text).slices
/** A milestone that waits for its owner or its fix slices is still in testing, but its verdict is what is new. */
export const milestonesIn = (text) =>
  JSON.parse(text).milestones.map((m) => ({ id: m.id, status: (m.status === 'testing' && m.goNoGo?.verdict) || m.status }))
const stepsIn = (text) => readLedger(text).filter((row) => /^[A-Z]\d+[a-z]?$/.test(row.id))

/** Paths of `git status`, new files one by one. */
const changedPaths = (root) =>
  (git(['status', '--porcelain', '--untracked-files=all', '--no-renames', '-z'], { cwd: root, ok: true }) ?? '')
    .split('\0')
    .filter(Boolean)
    .map((line) => line.slice(3))

export function after(ctx) {
  const { root } = ctx.set
  const { format, commit } = ctx.settings
  const written = format ? changedPaths(root).filter((path) => isWritten(path) && existsSync(join(root, path))) : []
  const steps = SCRIPTS.map((script) => [script[0].split('/').at(-1), () => runScript(script, root)])
  if (written.length) steps.unshift(['records.format', () => run(format.flatMap((word) => (word === '{file}' ? written : [word])), root)])
  for (const [name, start] of steps) {
    const { ok, lines } = start()
    ctx.say(`${name}: ${ok ? 'good' : 'red'}`)
    if (ok) for (const line of lines.filter((l) => ADVICE.test(l))) ctx.say(`  ${line}`)
    if (!ok) {
      for (const line of lines.slice(0, 40)) ctx.say(`  ${line}`)
      if (lines.length > 40) ctx.say(`  … ${lines.length - 40} more lines`)
      ctx.say('Put this right and run "record.mjs after" again. Nothing is ready to commit.')
      return 1
    }
  }
  const paths = changedPaths(root)
  const records = paths.filter((p) => p.startsWith(RECORDS))
  const others = paths.length - records.length
  if (!records.length) {
    ctx.say('No record has changed since the last commit.')
    return 0
  }
  const said = [
    [MILESTONE_WORDS, MILESTONES, milestonesIn],
    [SLICE_WORDS, SLICES, slicesIn],
    [STEP_WORDS, LEDGER, stepsIn],
  ].flatMap(([words, file, read]) => phrases(words, atHead(root, file, read), existsSync(join(root, file)) ? read(ctx.set.read(file)) : []))
  ctx.say('Ready to commit, when no agent is writing in this tree:')
  for (const path of records) ctx.say(`  ${path}`)
  ctx.say(`Subject: ${subjectFor(said, commit)}`)
  if (others)
    ctx.say(
      `Changed outside ${RECORDS} too: ${others} file${others > 1 ? 's' : ''}. ` +
        "A validated slice's own commit, from templates/commit-message.txt, goes first.",
    )
  return 0
}
