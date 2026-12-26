// Puts a version of the product on a host, and takes it back. The runbook is docs/runbooks/release.md.
//
// A version is a set of digests. CI built, scanned and signed each image once; from there on it is only passed on and
// never built again, so what was tested is what runs. The order is the same on every host:
//
//   1  refuse    an image that is missing, that CI has not published for this commit yet, or that nobody signed
//   2  migrate   the new version's own job changes the database, while the version before still serves
//   3  start     the new version beside the old one, and wait until its health check is good
//   4  switch    the old one gets the stop signal and finishes its work; from now on the new one serves alone
//   5  watch     for a while, from inside, and with an address also from outside (check-live.mjs)
//   6  clear     remove the old one
//
// When step 3, 4 or 5 goes wrong, the version before goes back by itself. That needs neither the registry nor a
// signature: its image is still on the machine and was checked when it came. A service that holds a port of the machine
// itself (`ports:`) cannot stand beside itself; for that one, 3 and 4 are a single step with a gap of some seconds.
//
// What was there before is written on the containers, as labels. So the way back works from any machine, also after a
// crash in the middle, and there is no file that could be lost.
//
// Everything that speaks to the host is in release-host.mjs. A managed host needs that file anew, and nothing else.
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { checkLive } from './check-live.mjs'
import { Refusal } from './common.mjs'
import { isMain, ROOT } from './init-env.mjs'
import { composeHost, isFixed, seconds } from './release-host.mjs'
import { lastLine, linesOf, readSettings, runProgram, SETTINGS, wrongUse } from './stack.mjs'

const HELP = `
node infra/docker/release.mjs check --to <commit>      what a release would change, and whether it may; changes nothing
node infra/docker/release.mjs release --to <commit>    migrate, start, switch, watch; goes back by itself when it fails
node infra/docker/release.mjs rollback                 back to what the newest release replaced
node infra/docker/release.mjs rollback --to <commit>   back to an older version
node infra/docker/release.mjs rehearse                 back and forward again, with the time the way back took

  --url <address>       the product's address, to watch it from outside as well
  --compose <file>      the Compose file of the host
  --no-way-back         release: the migration takes away what the version before needs, so nothing goes back to it
  --again               release: also what serves already, so that it starts with a secret or a setting that changed
  --control <image>     check: an image that we never signed (name@sha256:...), which has to be refused
  --local --image <name>=sha256:<id>    release: an image built on this machine, to rehearse on the local stack

Exit 0 when it is done, 1 when it was refused and nothing has changed, 2 for wrong use, 3 when it failed and the version
before serves again, 4 when that failed too: a person is needed now.
`

export const EXIT = { done: 0, refused: 1, usage: 2, back: 3, stuck: 4 }
/** Each of them can stand under images.release in docker.ci.json. */
const DEFAULTS = { compose: 'compose.yaml', branch: 'main', url: null, readySeconds: 180, watchSeconds: 120, backSeconds: 300 }
const LOCAL_STACK = 'compose.yaml'
const LOOK_EVERY = 10_000

const isPublished = (ref) => isFixed(ref) && ref.includes('@')

// ---- 1. Which images, and whether they may

/** Git's patterns know no {a,b}, and leave out with a sign of their own. */
const pathspecs = (glob) => {
  const [, before, choice, after] = /^(.*?)\{([^{}]*)\}(.*)$/.exec(glob) ?? []
  if (choice !== undefined) return choice.split(',').flatMap((one) => pathspecs(`${before}${one}${after}`))
  return [glob.startsWith('!') ? `:(exclude,glob)${glob.slice(1)}` : `:(glob)${glob}`]
}

/**
 * The digest of each image at a commit: `{ refs: { name: ref }, problems }`. CI builds an image only when one of its
 * files changed, so it is the newest one published at that commit or before it. When its files changed since then, CI is
 * not ready or was red, and taking the older image would release old code without a word.
 */
export function resolveImages({ commit, images, base, digestOf, git }) {
  const commits = linesOf(git(['rev-list', '--first-parent', '--max-count=200', commit]))
  const refs = {}
  const problems = []
  for (const { name, files } of images) {
    let digest = null
    const at = commits.find((each) => (digest = digestOf(`${base}-${name}:sha-${each}`)) !== null)
    if (!at) {
      problems.push(`${name}: no image was published for this commit or the ${commits.length - 1} before it`)
      continue
    }
    const changed = at === commits[0] ? [] : linesOf(git(['diff', '--name-only', at, commit, '--', ...files.flatMap(pathspecs)]))
    if (changed.length) problems.push(`${name}: ${changed[0]} changed after its newest image (${at.slice(0, 7)}). Has CI finished for this commit, and was it green?`)
    else refs[name] = `${base}-${name}@${digest}`
  }
  return { refs, problems }
}

/** The digest behind a tag in the registry, or null when there is no such tag. */
const digestIn = (run) => (ref) => {
  const { ok, out, err } = run('docker', ['buildx', 'imagetools', 'inspect', ref, '--format', '{{json .Manifest}}'])
  if (ok) return JSON.parse(out).digest
  if (/not found|manifest unknown|no such manifest/i.test(err)) return null
  throw new Refusal(`the registry did not answer for ${ref}: ${lastLine(err)}`)
}

/**
 * Why an image may not be released, or null when it carries our signature. cosign's yes is read again: the signature has
 * to be for this very digest, and by nobody but our workflow or our key.
 */
export function signatureProblem(ref, { identity, issuer, key }, run) {
  if (!isPublished(ref)) return 'it is not named by a digest in a registry'
  const who = key ? ['--key', key] : ['--certificate-identity', identity, '--certificate-oidc-issuer', issuer]
  const { ok, missing, out, err } = run('cosign', ['verify', ...who, '--output', 'json', ref])
  if (missing) return 'cosign is not installed here, so nobody can say who signed it'
  if (!ok) return `it has no signature of ours (${lastLine(err)})`
  let signatures = []
  try {
    signatures = [JSON.parse(out)].flat()
  } catch {
    // Not readable is not signed.
  }
  if (!signatures.length) return 'cosign named no signature'
  const digest = ref.split('@')[1]
  if (signatures.some((one) => one?.critical?.image?.['docker-manifest-digest'] !== digest)) return 'a signature is for another digest'
  if (!key && signatures.some(({ optional }) => optional?.Subject && optional.Subject !== identity)) return 'somebody else signed it'
  return null
}

// ---- What was there before

/** The labels of the newest release, also of one that was cut off before it served, or null when release.mjs made none here. */
const newestOf = (serving) => Object.values(serving).flatMap(({ labels, begun = {} }) => [labels, begun]).filter((labels) => labels['release.at'])
  .sort((a, b) => (a['release.at'] < b['release.at'] ? 1 : -1))[0] ?? null

/**
 * What the newest release replaced: `{ next }` for a way back, or `{ why }` there is none. Only the services it touched
 * go back; one that it left alone, or did not reach before a crash, is older and stays. When it reached none, `next` is
 * empty: what it was to replace still serves.
 */
export function wayBack(serving, at) {
  const newest = newestOf(serving)
  if (!newest) return { why: 'no release was made here with this script, so it does not know what was there before' }
  if (newest['release.floor'] && newest['release.floor'] === newest['release.commit']) {
    return { why: 'the newest release took something out of the database that the version before needs. Mend it with a new release' }
  }
  const next = {}
  for (const [service, { labels }] of Object.entries(serving)) {
    if (labels['release.at'] !== newest['release.at']) continue
    const [commit, ref] = (labels['release.previous'] ?? '').split(' ')
    if (!isFixed(ref)) return { why: `it is not known what ${service} was before this one. Name a version with --to` }
    next[service] = { ref, labels: labelsOf({ at, commit, floor: newest['release.floor'] }) }
  }
  return { next }
}

const labelsOf = ({ at, commit, previous = '', floor = '' }) => ({
  'release.at': at, 'release.commit': commit, 'release.previous': previous, 'release.floor': floor,
})

// ---- The order, the same for every host

/** Brings back what served before, three times over if need be, while the time for it lasts. */
async function goBack(step, { limits, log, now, sleep }) {
  const decided = now()
  let failed
  for (let i = 0; i < 3; i++) {
    // Some seconds without the network or without Docker are over then.
    if (i) await sleep(LOOK_EVERY)
    failed = await step.back(limits.back - (now() - decided))
    if (!failed || now() - decided >= limits.back) break
    log(`the way back failed: ${failed}`)
  }
  const took = seconds(now() - decided)
  if (failed) {
    log(`NOT back after ${took}: ${failed}. A person is needed now: docs/runbooks/release.md, "Stuck"`)
    return EXIT.stuck
  }
  log(`what served before serves again, ${took} after the decision (${limits.back / 1000} s are allowed)`)
  return EXIT.back
}

/** Steps 2 to 6. `outside()` resolves with what is wrong from outside: `[{ name, what }]`. */
export async function change({ host, next, migration = null, noWayBack = false, limits, watchMs, outside = async () => [], stopped = () => null, log, now = Date.now, sleep }) {
  // What was wrong before this release began is not its fault, and going back would not mend it.
  const known = new Set((await outside()).map(({ name }) => name))
  if (migration) {
    log(`the database first: ${migration.service}`)
    const failed = host.migrate(migration)
    if (failed) {
      log(`the migration failed: ${failed}. The version before was not touched and still serves`)
      return noWayBack ? EXIT.stuck : EXIT.back
    }
  }
  log(`starting ${Object.keys(next).join(', ')}`)
  const step = await host.put(next, { withinMs: limits.ready, stopped })
  let { failed } = step
  if (!failed) log(`ready, and serving. Watching for ${watchMs / 1000} s`)
  const until = now() + watchMs
  for (let missed = 0; !failed; ) {
    const wrong = (await outside()).filter(({ name }) => !known.has(name))
    missed = wrong.length ? missed + 1 : 0
    // One lost answer is the network, two in a row are the release.
    failed = stopped() ?? step.look() ?? (missed > 1 ? `from outside: ${wrong.map(({ name, what }) => `${name}: ${what}`).join('; ')}` : null)
    if (failed || (!missed && now() >= until)) break
    await sleep(LOOK_EVERY)
  }
  if (!failed) {
    step.keep()
    log('released')
    return EXIT.done
  }
  log(`it failed: ${failed}`)
  if (migration && noWayBack) {
    log('the version before does not fit the database any more, so it does not go back. A person is needed now: docs/runbooks/release.md, "Stuck"')
    return EXIT.stuck
  }
  return goBack(step, { limits, log, now, sleep })
}

/** The way back as in an emergency, and forward again, so that the host ends as it began. */
export async function rehearse({ host, previous, current, limits, stopped, log, now = Date.now, sleep }) {
  const began = now()
  const there = await host.put(previous, { withinMs: limits.back, stopped })
  if (there.failed) {
    log(`the way back does NOT work: ${there.failed}`)
    return goBack(there, { limits, log, now, sleep })
  }
  there.keep()
  const took = now() - began
  log(`the version before serves, after ${seconds(took)} (${limits.back / 1000} s are allowed). Forward again`)
  const again = await host.put(current, { withinMs: limits.ready })
  if (again.failed) {
    log(`the newest version did not come up again: ${again.failed}`)
    await goBack(again, { limits, log, now, sleep })
    return EXIT.stuck
  }
  again.keep()
  log(took <= limits.back ? 'rehearsed: the host is as it was' : 'the way back works, but it took too long. The host is as it was')
  return took <= limits.back ? EXIT.done : EXIT.back
}

// ---- The command

const COMMANDS = {
  check: ['to', 'control', 'compose'],
  release: ['to', 'url', 'compose', 'no-way-back', 'again', 'local', 'image'],
  rollback: ['to', 'url', 'compose'],
  rehearse: ['compose'],
}

export function readArgs(argv) {
  const [command, ...rest] = argv
  if (!Object.hasOwn(COMMANDS, command ?? '')) throw wrongUse('say check, release, rollback or rehearse; see --help')
  const options = { command, images: {} }
  while (rest.length) {
    const flag = rest.shift()
    const name = flag.replace(/^--/, '')
    if (!flag.startsWith('--') || !COMMANDS[command].includes(name)) throw wrongUse(`${command} does not know ${flag}; see --help`)
    if (['local', 'no-way-back', 'again'].includes(name)) {
      options[name] = true
      continue
    }
    const value = rest.shift()
    if (!value || value.startsWith('-')) throw wrongUse(`${flag} needs a value`)
    if (name !== 'image') options[name] = value
    else {
      const [image, id] = value.split('=')
      if (!isFixed(id) || isPublished(id)) throw wrongUse('--image wants <name>=sha256:<id>, from docker image inspect --format {{.Id}} <image>')
      options.images[image] = id
    }
  }
  const byImage = Object.keys(options.images).length > 0
  if (Boolean(options.local) !== byImage || (options.local && (options.to || options['no-way-back']))) throw wrongUse('--local and --image go together, without --to and --no-way-back')
  if (['check', 'release'].includes(command) && !options.to && !options.local) throw wrongUse(`${command} needs --to <commit>`)
  return options
}

/** The settings of docker.ci.json with what git and GitHub know: which images, where they are, who signs them. */
function settingsAt(root, { run, env }) {
  const { images = {} } = readSettings(root)
  const list = (images.list ?? []).filter(({ exists }) => existsSync(join(root, exists)))
  if (!list.length) throw wrongUse(`${SETTINGS} names no image whose code is here`)
  const own = { ...DEFAULTS, ...images.release }
  const remote = run('git', ['remote', 'get-url', 'origin'], { cwd: root }).out.trim()
  const repository = own.repository ?? env.GITHUB_REPOSITORY ?? /[:/]([^:/]+\/[^/]+?)(?:\.git)?$/.exec(remote)?.[1] ?? null
  const workflow = {
    identity: `https://github.com/${repository}/.github/workflows/images.yml@refs/heads/${own.branch}`,
    issuer: 'https://token.actions.githubusercontent.com',
  }
  return {
    ...own, signer: own.signer ?? workflow, base: repository && `${images.registry}/${repository.toLowerCase()}`,
    images: list.map((image) => ({ ...image, services: image.services ?? [image.name], files: [...image.changes, image.dockerfile, ...(images.changes ?? [])] })),
  }
}

/** The new version of each image, checked: `{ commit, refs }`. */
function chosen(options, settings, { run, git, log }) {
  if (options.local) {
    if ((options.compose ?? settings.compose) !== LOCAL_STACK) throw wrongUse(`--local is for the local stack (${LOCAL_STACK}): an image that nobody signed goes nowhere else`)
    const unknown = Object.keys(options.images).filter((name) => !settings.images.some((image) => image.name === name))
    if (unknown.length) throw wrongUse(`${SETTINGS} knows no image ${unknown.join(', ')}`)
    return { commit: 'local', refs: options.images }
  }
  if (!settings.base) throw wrongUse(`nobody says where the images are: set images.release.repository in ${SETTINGS} to "owner/name"`)
  const commit = git(['rev-parse', '--verify', `${options.to}^{commit}`]).trim()
  const { refs, problems } = resolveImages({ commit, images: settings.images, base: settings.base, digestOf: digestIn(run), git })
  for (const [name, ref] of Object.entries(refs)) {
    const problem = signatureProblem(ref, settings.signer, run)
    if (problem) problems.push(`${name}: ${ref} is refused: ${problem}`)
    else log(`${name}: ${ref} is signed by us`)
  }
  if (options.control) {
    const problem = signatureProblem(options.control, settings.signer, run)
    // The last one is an image that somebody else signed.
    if (!/no signatures? found|no matching (signatures|attestations)/i.test(problem ?? '')) problems.push(`the check of signatures proves nothing: it said "${problem ?? 'signed by us'}" about ${options.control}, which we never signed`)
    else log(`${options.control}: refused, as it has to be`)
  }
  if (problems.length) throw new Refusal(problems.join('\n'))
  return { commit, refs }
}

async function start(options, { root, run, env, log, now, sleep, stopped, tools }) {
  const git = (args) => {
    const { ok, out, err } = run('git', args, { cwd: root })
    if (!ok) throw new Refusal(`git ${args[0]} failed (is the whole history here?): ${lastLine(err)}`)
    return out
  }
  const settings = settingsAt(root, { run, env })
  const file = options.compose ?? settings.compose
  const host = composeHost({ root, file, run, log, now, sleep })
  const services = settings.images.flatMap((image) => image.services)
  const strangers = services.filter((service) => !host.model.services[service])
  if (strangers.length) throw wrongUse(`${file} has no service ${strangers.join(', ')}: name the services of each image in ${SETTINGS}`)
  const serving = host.serving(services)
  const at = new Date(now()).toISOString()
  const limits = { ready: settings.readySeconds * 1000, back: settings.backSeconds * 1000 }
  const url = options.url ?? settings.url
  const outside = async () => (url ? (await checkLive({ url }, tools)).filter(({ ok }) => ok === false) : [])
  const floor = newestOf(serving)?.['release.floor'] ?? ''
  const clear = () => host.clear(Object.keys(serving).filter((service) => serving[service].begun))

  if (options.command === 'rehearse' || (options.command === 'rollback' && !options.to)) {
    const { next, why } = wayBack(serving, at)
    if (why) throw new Refusal(`there is no way back: ${why}`)
    const isWhole = Object.keys(next).length > 0
    if (!isWhole && options.command === 'rehearse') throw new Refusal('the newest release was cut off before it served. End it first: `rollback`, or the same release once more')
    clear()
    if (!isWhole) {
      log('the newest release was cut off before it served: what it was to replace still serves, and what it left is gone')
      return EXIT.done
    }
    for (const [service, { ref }] of Object.entries(next)) log(`${service}: back to ${ref}`)
    if (options.command === 'rollback') return change({ host, next, limits, watchMs: settings.watchSeconds * 1000, outside, stopped, log, now, sleep })
    return rehearse({ host, previous: next, current: Object.fromEntries(Object.keys(next).map((name) => [name, serving[name]])), limits, stopped, log, now, sleep })
  }

  const { commit, refs } = chosen(options, settings, { run, git, log })
  const isBack = options.command === 'rollback'
  // With `release` too: an old commit released again is a way back by another name.
  if (floor && !options.local && !run('git', ['merge-base', '--is-ancestor', floor, commit], { cwd: root }).ok) {
    throw new Refusal(`there is no way back to ${commit.slice(0, 7)}: ${floor.slice(0, 7)} took something out of the database that it needs`)
  }
  const next = {}
  for (const { name, services: its } of settings.images.filter((image) => refs[image.name])) {
    for (const service of its) {
      const was = serving[service]
      const same = was?.ref === refs[name]
      // Cut off in the middle: the old version still serves beside this one, so this one is put here once more, alone.
      const half = same && was.mixed
      const again = same && (half || options.again)
      log(`${service}: ${half ? 'an older version serves beside this one, and goes' : again ? 'starts again as it is, with the settings of now' : same ? 'stays as it is' : `${was?.ref ?? 'nothing'} becomes ${refs[name]}`}`)
      if (same && !again) continue
      const replaced = again ? was.labels['release.previous'] : was && `${was.labels['release.commit'] || '-'} ${was.ref}`
      const previous = isBack ? '' : (replaced ?? '')
      next[service] = { ref: refs[name], labels: labelsOf({ at, commit, previous, floor: options['no-way-back'] ? commit : floor }) }
    }
  }
  if (options.command !== 'check') clear()
  if (!Object.keys(next).length || options.command === 'check') {
    log(options.command === 'check' ? 'checked: this could be released' : 'nothing to do: this version serves already. With --again it starts anew, for a secret or a setting that changed')
    return EXIT.done
  }
  for (const ref of new Set(Object.values(next).map((each) => each.ref))) {
    const { ok, err } = isPublished(ref) ? run('docker', ['pull', '--quiet', ref]) : run('docker', ['image', 'inspect', ref])
    if (!ok) throw new Refusal(`${ref} cannot be had on this machine: ${lastLine(err)}`)
  }
  const migrator = isBack ? null : settings.images.find((image) => image.migrate && image.services.some((service) => next[service]))
  return change({
    host, next, limits, outside, stopped, log, now, sleep, watchMs: settings.watchSeconds * 1000, noWayBack: options['no-way-back'],
    migration: migrator ? { service: migrator.migrate, ref: refs[migrator.name] } : null,
  })
}

/** `run`, `tools` (for check-live.mjs) and the clock are handed in by the tests. */
export async function main(argv, given = {}) {
  const context = {
    root: ROOT, run: runProgram, env: process.env, now: Date.now, stopped: () => null,
    sleep: (ms) => new Promise((done) => setTimeout(done, ms)),
    log: (line) => console.log(`${new Date().toISOString()} ${line}`), ...given,
  }
  try {
    return await start(readArgs(argv), context)
  } catch (error) {
    if (!(error instanceof Refusal)) {
      // It can have stopped anywhere, and 1 would say that nothing has changed.
      console.error(error)
      console.error('release: this script itself broke off, and nobody knows how far it came: docs/runbooks/release.md, "Stuck"')
      return EXIT.stuck
    }
    console.error(`release: ${error.message}${error.code === EXIT.refused ? '\nrelease: refused; nothing has changed' : ''}`)
    return error.code
  }
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2)
  if (args.includes('--help') || args.includes('-h')) console.log(HELP.trim())
  else {
    // A release that is broken off counts as one that failed: the version before goes back. A second signal ends it here.
    let signal = null
    for (const name of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
      process.once(name, () => {
        signal ??= `it was broken off (${name})`
        console.log('release: going back to what served before; once more ends this script where it is')
      })
    }
    process.exitCode = await main(args, { stopped: () => signal })
  }
}
