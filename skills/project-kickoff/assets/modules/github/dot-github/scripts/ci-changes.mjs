// Decides which jobs a push or a pull request needs, from the settings (ci-config.mjs) and the files that changed. A
// check runs when its project exists and one of its files changed; ci-gate.mjs then holds each of them to having run.
//
//   pull_request     the files the merge commit changes against its base (HEAD^1..HEAD)
//   push             the files changed since the last push to this branch whose CI was green, not since the last push: what
//                    a red one broke stays due until it is green (needs the history: fetch-depth: 0)
//   anything else    every check whose project exists
//
// When in doubt it runs everything: on a change to CI itself, and when no green push is known.
//
// `base` is the commit that a check with `compares` is given: the one that the files were compared with.
//
// A changed file that no check reads turns the gate red (`unread`). Without that, a folder that nobody wrote a check for,
// or one that was renamed, would be green for ever.
import { spawnSync } from 'node:child_process'
import { appendFileSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'

import { jobsOf, matcher, readConfig, SLOW, touches } from './ci-config.mjs'
import { ROOT, run, slashes, walk, writeSummary } from './shared.mjs'

const HELP = `
node .github/scripts/ci-changes.mjs

Reads EVENT_NAME, PUBLISH_IMAGES ('true' when the owner turned publishing on) and, for a push, BEFORE (the commit the
branch was at) and GITHUB_TOKEN from the environment, and the settings that ci-config.mjs explains. Writes the outputs of ci.yml's job 'changes' to
$GITHUB_OUTPUT and a table to the job's summary; without GitHub it prints both, which shows what a push would run.
`

/** What security.yml reads: CI itself, and the plan with its records and tools. */
const ALWAYS_READ = ['.github/**', 'research/**']

/**
 * What runs: the lists of jobs, images and apps, ready for a workflow's matrix, and which of the slow checks of
 * security.yml. `files` is the list of changed paths,
 * or null when the run is not a diff; `exists(path)` tells whether a file is in the repository.
 */
export function plan(config, files, exists) {
  const all = files === null || touches(files, config.runsEverything)
  const wanted = (globs) => all || touches(files, globs)
  const { stack, images } = config
  const { when = {} } = config.security ?? {}
  const checks = config.checks.map((check) => {
    const no = wanted([...check.changes, ...(check.alsoOn ?? [])]) ? '' : 'none of its files changed'
    return { check, no: exists(check.exists) ? no : `${check.exists} does not exist` }
  })
  const apps = (stack?.apps ?? []).filter((app) => exists(app.exists))
  return {
    table: checks.map(({ check, no }) => [check.name, !no, no]),
    checks: checks.filter(({ no }) => !no).flatMap(({ check }) => jobsOf(check, config, exists)),
    slow: Object.fromEntries(SLOW.map((name) => [name, !when[name] || wanted(when[name])])),
    quick: config.quick.filter((quick) => exists(quick.exists)).flatMap((quick) => quick.run),
    stack:
      Boolean(stack) && exists(stack.exists) && wanted([...stack.changes, ...apps.flatMap((app) => app.changes ?? [])]),
    apps,
    images: (images?.list ?? [])
      .filter((image) => exists(image.exists) && exists(image.dockerfile))
      .filter((image) => wanted([...image.changes, ...(images.changes ?? [])]))
      .map(({ name, dockerfile, serves }) => ({ name, dockerfile, serves: serves ?? null })),
  }
}

/**
 * The files that no check reads. The files of the stack and of the images count as read, but not the code that is only
 * built or started there: that it starts does not say that it works.
 */
export function unread(config, files, exists) {
  const { stack, images } = config
  const here = [...config.checks, ...config.quick].filter((check) => exists(check.exists))
  const read = matcher([
    ...ALWAYS_READ,
    ...here.flatMap((check) => check.changes),
    ...(stack && exists(stack.exists) ? stack.changes : []),
    ...(images?.changes ?? []),
    ...(images?.list ?? []).map((image) => image.dockerfile),
  ])
  const excused = matcher(config.notChecked)
  return files.filter((file) => !read(file) && !excused(file) && exists(file))
}

function sentenceOf(files) {
  if (!files.length) return ''
  const some = files.slice(0, 5).join(', ')
  const rest = files.length > 5 ? ` and ${files.length - 5} more` : ''
  const how =
    'Write a check for them in research/delivery/steps/, or name them with the reason under verify.notChecked in research/delivery/delivery.config.json'
  return `No check reads ${some}${rest}. ${how}.`
}

const git = (args) => {
  const { status, stdout } = spawnSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  })
  return status === 0 ? stdout : null
}

/** The commit of the last push to this branch whose run of this workflow was green, or null when none is known. */
export async function lastGreen(env, get = fetch) {
  const workflow = /\.github\/workflows\/([^/@]+)@/.exec(env.GITHUB_WORKFLOW_REF ?? '')?.[1]
  if (!env.GITHUB_TOKEN || !workflow) return null
  const query = new URLSearchParams({ branch: env.GITHUB_REF_NAME, event: 'push', status: 'success', per_page: '1' })
  const url = `${env.GITHUB_API_URL}/repos/${env.GITHUB_REPOSITORY}/actions/workflows/${workflow}/runs?${query}`
  try {
    const headers = { accept: 'application/vnd.github+json', authorization: `Bearer ${env.GITHUB_TOKEN}` }
    const answer = await get(url, { headers, signal: AbortSignal.timeout(20_000) })
    if (!answer.ok) throw new Error(`it answered ${answer.status}`)
    return (await answer.json()).workflow_runs[0]?.head_sha ?? null
  } catch (error) {
    console.log(`GitHub did not say which push was green last (${error.message}), so everything runs.`)
    return null
  }
}

/** The changed files of this event, or null when the run is not a diff. `runGit(args)` returns null when git refuses. */
export function changedFiles(event, green, runGit = git) {
  let range
  if (event === 'pull_request') range = ['HEAD^1', 'HEAD']
  // After a rewritten history the green commit is not part of this one.
  else if (event === 'push' && green && runGit(['merge-base', '--is-ancestor', green, 'HEAD']) !== null)
    range = [green, 'HEAD']
  else return null
  const out = runGit(['diff', '--name-only', '--no-renames', '-z', ...range])
  if (out === null) throw new Error(`git diff ${range.join('..')} failed: is the history fetched (fetch-depth: 0)?`)
  return out.split('\0').filter(Boolean)
}

/**
 * The commit that a check compares with. Without a green one it is the one before this push, and at last the parent. It is
 * `none` only when there is no earlier commit; a check that gets nothing at all has to stop and not to pass.
 */
export function baseOf(event, green, before, runGit = git) {
  const known = event === 'pull_request' ? [] : [green, before].filter((sha) => sha && !/^0+$/.test(sha))
  const inHistory = known.find((sha) => runGit(['merge-base', '--is-ancestor', sha, 'HEAD']) !== null)
  const sha = runGit(['rev-parse', '--verify', '--quiet', `${inHistory ?? 'HEAD^1'}^{commit}`])
  if (sha === null && runGit(['rev-parse', '--is-shallow-repository'])?.trim() !== 'false') {
    throw new Error('no commit to compare with: is the history fetched (fetch-depth: 0)?')
  }
  return sha?.trim() ?? 'none'
}

export async function main(
  _argv,
  { env = process.env, root = ROOT, runGit = git, green = lastGreen, config = readConfig(root) } = {},
) {
  const event = env.EVENT_NAME ?? ''
  const exists = (path) => existsSync(join(root, path))
  const last = event === 'push' ? await green(env) : null
  const files = changedFiles(event, last, runGit)
  const base = baseOf(event, last, env.BEFORE, runGit)
  const { table, checks, slow, quick, stack, apps, images } = plan(config, files, exists)
  const nobody = unread(config, files ?? walk(root, () => true).map((file) => slashes(relative(root, file))), exists)
  const outputs = {
    base,
    checks: checks.length > 0,
    check_list: JSON.stringify(checks),
    stack,
    images: images.length > 0,
    image_list: JSON.stringify(images),
    // As JSON, so that a line break in a file's name cannot begin another output.
    unread: JSON.stringify(sentenceOf(nobody)),
    // Images leave this repository only from a push that was checked whole, and once the owner has turned publishing on.
    publish: event === 'push' && env.PUBLISH_IMAGES === 'true' && !nobody.length,
    // What the called workflows read. They get it as one text, because an input cannot be an object.
    settings: JSON.stringify({
      runner: config.runner,
      node: config.versions.node,
      quick,
      security: {
        timeoutMinutes: config.timeoutMinutes,
        skip: [],
        blocks: ['ERROR'],
        ...config.security,
        rules: config.rules,
        when: slow,
      },
      stack: {
        timeoutMinutes: config.timeoutMinutes,
        waitSeconds: 600,
        prepare: [],
        profiles: [],
        after: [],
        ...config.stack,
        apps,
      },
      images: {
        timeoutMinutes: config.images?.timeoutMinutes ?? config.timeoutMinutes,
        registry: config.images?.registry ?? '',
      },
    }),
  }
  const lines = Object.entries(outputs).map(([name, value]) => `${name}=${value}`)
  if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, `${lines.join('\n')}\n`)
  else console.log(lines.join('\n'))
  const why =
    files === null
      ? 'Not compared with an earlier run: everything that exists.'
      : `${files.length} changed files since ${base.slice(0, 9)}.`
  const tied = Object.keys(config.security?.when ?? {}).map((name) => [`Security: ${name}`, slow[name]])
  const rows = [...table, ...tied, ['Local stack', stack], ['Images', images.length > 0]]
  const cells = rows.map(([name, on, no]) => `| ${name} | ${on ? 'yes' : `no${no ? `: ${no}` : ''}`} |`)
  // All of them only here, where there is room.
  const left = nobody.length ? ['', sentenceOf(nobody), '', ...nobody.slice(0, 200).map((file) => `- \`${file}\``)] : []
  writeSummary(
    ['### What runs', '', why, '', '| Check | Runs |', '| --- | --- |', ...cells, ...left, ''].join('\n'),
    env,
  )
  return 0
}

run(import.meta.url, HELP, main)
