#!/usr/bin/env node
// Lanes for the coordinator: a git worktree for each slice that is built beside another. Opens and closes them and says
// whether one can be merged. It never merges, commits, pushes or forces anything: those the coordinator types.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

import { runAsProgram, short } from './lib/cli.mjs'
import { CONFIG_FILE, loadConfig } from './lib/config.mjs'
import { howToEndProject, projectContainers } from './lib/containers.mjs'
import { matcher } from './lib/globs.mjs'
import { branchOf, laneFile, lanePorts, lanesDir, openLanes } from './lib/lanes.mjs'
import { readJson, runsIn, writeJson } from './lib/processes.mjs'
import { ROOT, UsageError, changedSince, commitOf, git, isWorktree, listTrees, slashes, trueCase } from './lib/repo.mjs'
import { LOGS } from './lib/state.mjs'
import { outsideWriteSet, writeSetIn } from './lib/write-set.mjs'

export const HELP = `usage: node research/delivery/tools/worktree.mjs <command>      (coordinator only, from the main tree)

  open S-002     a worktree on branch slice/s-002, made from the LOCAL default branch, with its own ports
                 --base <branch>    from another local branch
                 --anyway           also when next-slices.mjs says that the slice is not ready
  status         every open lane: its branch, what it has that the default branch lacks, runs going on
  check S-002    whether it can be merged: clean, report complete, files outside the write set explained, no conflict
  close S-002    copy its logs here, remove the worktree and its merged branch
                 --discard-ignored  delete the files too that git ignores and that are nowhere else

"lanes" in ${CONFIG_FILE} allows none (single), one (paired) or up to maxAgents (parallel).
Exit: 0 yes or done, 1 not yet (the output says why), 2 wrong use.`

const LANES_ALLOWED = { single: () => 0, paired: () => 1, parallel: (max) => max }
const say = (value) => console.log(JSON.stringify(value, null, 2))
const slicesIn = (tree) => readJson(join(tree, 'research/plan/slices.json'))?.slices ?? null
/** Uncommitted changes of a tree, new files too, without other worktrees. */
const dirty = (tree) => changedSince('HEAD', tree).map((c) => c.path)
const some = (list) => short(list, 5).join(', ')
/** What every slice may add a line to; `plan.appendOnly` of the settings, with the default of the plan's scripts: the ones that are there. */
const APPEND_ONLY = ['CHANGELOG.md', 'docs/whats-new.md', 'docs/data-map.md'].filter((file) => existsSync(join(ROOT, file)))

/** Refuses wherever the lane is not one that git and our own note agree on. */
function laneNamed(id) {
  const lane = openLanes().find((l) => l.id === id)
  if (!lane) throw new UsageError(`${id} has no open lane; "status" lists them`)
  return { ...lane, exists: existsSync(join(lane.path, '.git')) }
}

/** Why the plan does not have this slice next, or null. The plan's own script knows; without it nobody does. */
function notNext(id) {
  const script = join(ROOT, 'research/plan/next-slices.mjs')
  if (!existsSync(script)) return null
  const r = spawnSync(process.execPath, [script, '--json'], { cwd: ROOT, encoding: 'utf8', windowsHide: true })
  if (r.status !== 0) return `next-slices.mjs says: ${r.stderr.trim().split(/\r?\n/)[0]}`
  const { group = [], leftOut = [], inWork = [], advice } = JSON.parse(r.stdout)
  if (group.includes(id)) return null
  if (inWork.some((s) => s.id === id)) return 'it is in work already'
  return leftOut.find((s) => s.id === id)?.reason ?? `it belongs to another milestone, or is closed${advice ? ` (${advice.split('\n')[0]})` : ''}`
}

function open(id, { base: baseName, anyway }, config) {
  const { worktrees, lanes, maxAgents, defaultBranch, project } = config
  const allowed = LANES_ALLOWED[lanes](maxAgents)
  const now = openLanes()
  const branch = branchOf(id)
  const path = join(ROOT, ...worktrees.root.split('/'), id)
  if (now.some((l) => l.id === id)) throw new UsageError(`${id} is open already, in ${worktrees.root}/${id}`)
  if (now.length >= allowed)
    throw new UsageError(
      allowed === 0
        ? 'lanes is "single": one slice at a time, in the main tree. Set it to "paired" or "parallel" to use worktrees'
        : `${now.length} lane(s) are open (${now.map((l) => l.id).join(', ')}), and lanes "${lanes}" allows ${allowed}: merge and close one first`,
    )
  const plan = slicesIn(ROOT)
  if (plan && !plan.some((s) => s.id === id)) throw new UsageError(`research/plan/slices.json has no slice ${id}`)
  const reason = anyway ? null : notNext(id)
  if (reason) throw new UsageError(`${id} is not next: ${reason}; --anyway opens it all the same`)
  const base = baseName ?? defaultBranch
  const ref = git(['rev-parse', '--symbolic-full-name', base], { ok: true })?.trim()
  if (ref?.startsWith('refs/remotes/'))
    throw new UsageError(`${base} is a remote branch, which lacks the commits that are not pushed yet: name the local branch`)
  const baseCommit = commitOf(base)
  if (!baseCommit) throw new UsageError(`there is no local branch ${base}`)
  if (commitOf(`refs/heads/${branch}`))
    throw new UsageError(`the branch ${branch} is there already, from an earlier lane: look at it with "git log ${branch}" first`)
  if (existsSync(path)) throw new UsageError(`${slashes(path)} is there already`)

  const used = new Set(now.map((l) => l.lane))
  let lane = 1
  while (used.has(lane)) lane += 1
  mkdirSync(dirname(path), { recursive: true })
  git(['worktree', 'add', '--quiet', '-b', branch, path, baseCommit])
  const record = {
    id, lane, branch, path: trueCase(path), base, baseCommit, openedAt: new Date().toISOString(),
    ports: lanePorts(worktrees, lane), composeProject: `${project.slug}-${id.toLowerCase()}`,
  }
  mkdirSync(lanesDir(), { recursive: true })
  writeJson(laneFile(id), record)

  const notes = []
  const missing = dirty(ROOT).filter((p) => p !== 'research/PROGRESS.md')
  if (missing.length) notes.push(`${missing.length} uncommitted file(s) of the main tree are not in it: ${some(missing)}`)
  if (!hasFile(baseCommit, `research/delivery/briefs/${id}.md`))
    notes.push(`now write its brief: node research/plan/make-brief.mjs ${id} --worktree. It lies in the main folder, so the agent gets its absolute path`)
  notes.push('files that git ignores (.env, node_modules, .venv) are not in it: install the dependencies there')
  say({ opened: id, folder: slashes(relative(ROOT, path)), ...record, path: slashes(record.path), notes })
  return 0
}

const hasFile = (commit, path) => git(['cat-file', '-e', `${commit}:${path}`], { ok: true }) !== null
const count = (range, cwd = ROOT) => Number(git(['rev-list', '--count', range], { cwd, ok: true })?.trim() ?? 0)

function status(config) {
  const known = openLanes()
  const trees = listTrees()
  const lanes = known.map((l) => {
    const exists = existsSync(join(l.path, '.git'))
    return {
      id: l.id, lane: l.lane, branch: l.branch, folder: slashes(relative(ROOT, l.path)), ports: l.ports,
      composeProject: l.composeProject,
      ...(exists
        ? {
            uncommitted: dirty(l.path).length,
            commitsToMerge: count(`${config.defaultBranch}..${l.branch}`),
            behind: count(`${l.branch}..${config.defaultBranch}`),
            running: runsIn(l.path).map((r) => r.step ?? r.command),
          }
        : { gone: 'its folder is not there; "close" clears what is left of it' }),
    }
  })
  const strangers = trees.slice(1).filter((t) => !known.some((l) => trueCase(l.path) === t.path))
  say({
    lanes, allowed: LANES_ALLOWED[config.lanes](config.maxAgents), setting: config.lanes,
    ...(strangers.length ? { otherWorktrees: strangers.map((t) => ({ path: slashes(t.path), branch: t.branch })) } : {}),
  })
  return 0
}

/** The write set of a slice: from the plan, with what its brief added. */
function writeSetOf(id, tree) {
  const planned = slicesIn(tree)?.find((s) => s.id === id)?.writeSet ?? []
  const brief = join(tree, 'research/delivery/briefs', `${id}.md`)
  return [...new Set([...planned, ...(existsSync(brief) ? writeSetIn(readFileSync(brief, 'utf8')) : [])])]
}

/** What the lane's report still lacks, as check-records.mjs says it, or by its first line where that is not there. */
function reportProblems(id, tree) {
  const file = `research/delivery/reports/${id}-implementation.md`
  if (!existsSync(join(tree, file))) return [`there is no ${file}`]
  if (!/^\W*status\W+implemented\b/im.test(readFileSync(join(tree, file), 'utf8').split('\n').slice(0, 10).join('\n')))
    return [`${file} does not start with "Status: implemented"`]
  const checker = join(tree, 'research/delivery/tools/check-records.mjs')
  if (!existsSync(checker)) return []
  const r = spawnSync(process.execPath, [checker, '--implementation', id], { cwd: tree, encoding: 'utf8', windowsHide: true })
  if (r.status === 0) return []
  const lines = `${r.stdout}${r.stderr}`.trim().split(/\r?\n/).filter(Boolean)
  return lines.slice(0, 10).map((l) => `the report: ${l}`)
}

/** Files that a merge would stop at, or null when this git cannot tell without merging (before 2.38). */
function conflicts(ours, theirs) {
  const args = ['merge-tree', '--write-tree', '--name-only', '--no-messages', ours, theirs]
  const r = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', windowsHide: true })
  if (r.status === 0) return []
  return r.status === 1 ? r.stdout.trim().split(/\r?\n/).slice(1) : null
}

/** A commit that the lane's folder stands on and that no branch we keep holds: it would be lost with the folder. */
function strayCommit(lane, defaultBranch) {
  const head = commitOf('HEAD', lane.path)
  const holds = (branch) => commitOf(branch) && git(['merge-base', '--is-ancestor', head, branch], { ok: true }) !== null
  if (!head || holds(`refs/heads/${lane.branch}`) || holds(defaultBranch)) return []
  return [`its folder stands on commit ${head.slice(0, 9)}, which neither ${lane.branch} nor ${defaultBranch} holds: merge it into ${lane.branch} there (git merge ${head.slice(0, 9)}), or it is lost`]
}

function check(id, config) {
  const lane = laneNamed(id)
  if (!lane.exists) throw new UsageError(`the folder of ${id} is gone (${slashes(lane.path)})`)
  const { defaultBranch } = config
  // The newest commit both sides have: what the default branch gained since, merged into the lane or not, is not the lane's.
  const fork = git(['merge-base', defaultBranch, lane.branch]).trim()
  const names = (from, to) => git(['diff', '--name-only', '-z', from, to, '--']).split('\0').filter(Boolean)
  const merging = commitOf('MERGE_HEAD', lane.path)
  const fromMerge = merging ? new Set(changedSince(merging, lane.path).map((c) => c.path)) : null
  const uncommitted = dirty(lane.path).filter((p) => !fromMerge || fromMerge.has(p))
  const mine = [...new Set([...names(fork, lane.branch), ...uncommitted])]
  const theirs = new Set(names(fork, defaultBranch))
  const problems = strayCommit(lane, defaultBranch)
  if (merging) problems.push(`a merge into ${lane.branch} is not finished there: solve what is open and commit it`)
  if (uncommitted.length) problems.push(`${uncommitted.length} file(s) are not committed on ${lane.branch}: ${some(uncommitted)}`)
  if (!count(`${defaultBranch}..${lane.branch}`)) problems.push(`${lane.branch} has no commit that ${defaultBranch} lacks`)
  for (const run of runsIn(lane.path)) problems.push(`a run is still going there: ${run.step ?? run.command} (process ${run.pid})`)
  const ledger = mine.filter((p) => p === 'research/PROGRESS.md' || /^research\/plan\/(?:slices|milestones|roadmap)\.json$/.test(p))
  if (ledger.length) problems.push(`it changed what only the coordinator writes: ${ledger.join(', ')}`)
  problems.push(...reportProblems(id, lane.path))
  const writeSet = writeSetOf(id, lane.path)
  const reportFile = join(lane.path, `research/delivery/reports/${id}-implementation.md`)
  const report = existsSync(reportFile) ? readFileSync(reportFile, 'utf8') : ''
  const { outside, unexplained } = writeSet.length ? outsideWriteSet(mine, { writeSet, appendOnly: config.plan?.appendOnly ?? APPEND_ONLY, report }) : { outside: [], unexplained: [] }
  if (unexplained.length) problems.push(`outside its write set and not explained in the report: ${some(unexplained)}`)
  const behind = count(`${lane.branch}..${defaultBranch}`)
  const conflicting = conflicts(defaultBranch, lane.branch)
  if (conflicting?.length) problems.push(`a merge would stop at ${some(conflicting)}: merge ${defaultBranch} into ${lane.branch} in the lane and solve it there`)
  say({
    slice: id, ready: problems.length === 0, problems,
    changed: mine.length,
    outsideWriteSet: writeSet.length ? outside : 'the slice has no write set',
    alsoChangedOnTheDefaultBranch: mine.filter((p) => theirs.has(p)),
    ...(conflicting ? { wouldConflict: conflicting } : {}),
    ...(behind ? { next: `${defaultBranch} has ${behind} commit(s) it lacks: merge ${defaultBranch} into ${lane.branch} in the lane first` } : {}),
  })
  return problems.length ? 1 : 0
}

/** The lane's logs, which git ignores, copied to the main tree; a folder that is there already keeps its own. */
function copyLogs(id, tree) {
  const from = join(tree, LOGS, id)
  if (!existsSync(from)) return null
  const place = join(ROOT, LOGS, id)
  const to = existsSync(place) ? join(place, 'from-worktree') : place
  cpSync(from, to, { recursive: true })
  return slashes(relative(ROOT, to))
}

/** Files of a lane that git ignores and that are nowhere else: a key somebody typed in, a data file. Not what a command makes again. */
function onlyThere(tree, config) {
  const isRemade = matcher(config.worktrees.remade)
  const same = (path) => {
    const [here, there] = [join(ROOT, path), join(tree, path)]
    return !path.endsWith('/') && existsSync(here) && readFileSync(here).equals(readFileSync(there))
  }
  return git(['ls-files', '-o', '-i', '--exclude-standard', '--directory', '-z'], { cwd: tree })
    .split('\0')
    .filter((p) => p && !`${p}/`.startsWith(`${LOGS}/`) && !p.split('/').some((name) => name && isRemade(name)) && !same(p))
}

function close(id, { discardIgnored }, config) {
  const lane = laneNamed(id)
  const { containers, note } = projectContainers(config.project.slug)
  const own = containers.filter((c) => c.project === lane.composeProject)
  const { defaultBranch } = config
  const refused = lane.exists ? strayCommit(lane, defaultBranch) : []
  const ignored = lane.exists && !discardIgnored ? onlyThere(lane.path, config) : []
  const tip = commitOf(`refs/heads/${lane.branch}`)
  if (tip && git(['merge-base', '--is-ancestor', tip, defaultBranch], { ok: true }) === null)
    refused.push(`${lane.branch} has ${count(`${defaultBranch}..${lane.branch}`)} commit(s) that are not in ${defaultBranch}`)
  if (lane.exists) {
    const left = dirty(lane.path)
    if (left.length) refused.push(`it has ${left.length} uncommitted file(s): ${some(left)}`)
    for (const run of runsIn(lane.path)) refused.push(`a run is still going there: ${run.step ?? run.command} (process ${run.pid})`)
  }
  if (own.length) refused.push(`its containers are still there (${some(own.map((c) => c.service))}), and nobody finds them once it is closed: ${howToEndProject(lane.composeProject)}`)
  if (ignored.length)
    refused.push('git ignores files there that are nowhere else (ignoredFiles): copy what is needed, then close with --discard-ignored')
  if (refused.length) {
    say({ closed: false, slice: id, refused, ...(ignored.length ? { ignoredFiles: short(ignored) } : {}) })
    return 1
  }
  const logs = lane.exists ? copyLogs(id, lane.path) : null
  if (lane.exists) git(['-c', 'core.longpaths=true', 'worktree', 'remove', lane.path])
  else git(['worktree', 'prune'])
  // "-d" is git's own second look: it refuses a branch that is not merged into what is checked out here.
  const deleted = tip ? git(['branch', '-d', lane.branch], { ok: true }) !== null : true
  rmSync(laneFile(id), { force: true })
  say({
    closed: true, slice: id, ...(logs ? { logs } : {}), ...(note ? { containers: note } : {}),
    branch: deleted ? 'deleted' : `${lane.branch} is still there: check out ${defaultBranch} here and delete it with git branch -d`,
  })
  return 0
}

export function main(argv) {
  const [command, ...rest] = argv
  if (!command || command === '--help' || command === '-h') {
    console.log(HELP)
    return command ? 0 : 2
  }
  if (!['open', 'status', 'check', 'close'].includes(command)) throw new UsageError(`unknown command ${command}; --help lists them`)
  const at = rest.indexOf('--base')
  const base = at >= 0 ? rest.splice(at, 2)[1] : undefined
  if (at >= 0 && (command !== 'open' || !base)) throw new UsageError('--base <branch> belongs to "open"')
  const flag = (word, owner) => {
    const place = rest.indexOf(word)
    if (place < 0) return false
    if (command !== owner) throw new UsageError(`${word} belongs to "${owner}"`)
    return Boolean(rest.splice(place, 1))
  }
  const options = { base, anyway: flag('--anyway', 'open'), discardIgnored: flag('--discard-ignored', 'close') }
  if (isWorktree()) throw new UsageError('run this from the main tree: lanes are opened and closed by the coordinator, never from inside one')
  const config = loadConfig()
  if (command === 'status') {
    if (rest.length) throw new UsageError('status takes no arguments')
    return status(config)
  }
  const [id] = rest
  if (rest.length !== 1 || !/^[A-Z]+-?\d+[a-z]?$/.test(id)) throw new UsageError(`${command} needs one slice id, such as S-002`)
  return { open, check: (one) => check(one, config), close }[command](id, options, config)
}

runAsProgram(import.meta.url, 'worktree', main)
