// Reads what CI runs. The workflows hold no folder, language, command, browser, shard count or limit of this project, so
// another stack is a change of these files, which are joined here:
//
//   .github/ci.config.json                   what fits any project
//   research/delivery/steps/*.ci.json        what each part of the project brings, one file for each. A part without a
//                                            file, or with another stack, gets one: write it like those that are there
//   research/delivery/delivery.config.json   what CI has in common with verify.mjs: verify.coverage (the {coverage} of a
//                                            command, in percent), verify.notChecked, and scan.semgrepRules
//   research/delivery/steps/*.json           the steps of verify.mjs. Only their notChecked and scan are read here
//
// In ci.config.json:
//   runner, timeoutMinutes   what a job runs on and how long it may take, unless it says otherwise. A limit bounds what
//                            a job that hangs can cost. Three small jobs start before this file is read: when GitHub's
//                            runners are not for you, set the repository variable CI_RUNNER as well
//   versions                 node: for the scripts here and for a check without a versionFile. A .nvmrc in the root goes
//                            before it, so that the version stands in one place
//   runsEverything           a change in one of these files runs every check
//   security                 folders that Semgrep skips, the severities that make the job red, and the most days an
//                            accepted risk may last. `when` names, for the slow ones among these checks, the files whose
//                            change starts them: `code` (Semgrep), `tools` (the tests of the delivery tools) and
//                            `dependencies` (Trivy). One that is not named runs on every push, and so should
//                            `dependencies`: a hole becomes known on a day when nothing changed here
//   ownRules                 what the owner decided about CI (own-rules.test.mjs)
//   plan, prices             the owner's GitHub plan, and what minutes cost, for minutes.mjs
//
// In a *.ci.json:
//   versions                 of the toolchains its checks use, for example uv
//   checks                   one job each (or several, see shards and browsers):
//     name, folder           what it is called, and where its commands run
//     exists                 it runs once this file is in the repository, so CI is green before the project is there
//     changes                the files it reads. It runs when one of them changed
//     alsoOn                 other files whose change starts it, although it does not really check them (a formatter)
//     toolchain              node (with packageManager), python (uv), go, or none: the runner's own tools
//     manifest               the package.json that names the package manager's version, when it is not in `folder`: with
//                            one workspace for the whole repository it is in the root
//     versionFile, lockfile  the file that pins the runtime; the lockfile, whose content names the cache
//     cache                  a folder outside the project that is worth keeping, for example downloaded browsers
//     install                commands that must all succeed, in order. For a language without a toolchain above they set
//                            it up as well: "rustup toolchain install stable --component clippy,rustfmt". A folder
//                            that is written into $GITHUB_PATH is on the PATH of `run`
//     run                    the checks. Each one runs, also after another has failed: one push shows every problem
//     shards, browsers       one job for each part, and for each browser. {shard} and {browser} name them in a command
//     compares               true for a check that compares with an earlier commit. It gets the whole history, and in
//                            $BASE_COMMIT that commit, or `none` in a history of one. Any other check has one commit only
//     keepOnFailure          files to keep from a red run
//     runner, timeoutMinutes for this check alone
//   quick                    checks that need nothing but Node and take seconds (name, exists, changes, run). They run in
//                            the root, on every push, inside a job that runs anyway
//   stack                    the local stack that compose-smoke.yml starts: `prepare` (commands in the root), the
//                            profiles of the services, then each app that exists, with an address that answers once it
//                            is ready. An app's `changes` start the stack too. `after` are commands in the root for the
//                            running stack: what only shows there, for example a sign-in, or a database that goes away.
//                            stack-try.mjs runs both without a shell: `&&` or `$NAME` belong into a script
//   images                   the registry, what every image depends on, and the images. `serves` tries a web image: the
//                            port, a path that answers, and a header its pages must carry. `release`, and `services` and
//                            `migrate` of an image, are for the script that puts a version on a host
//   scenarios                how e2e-matrix.yml runs a milestone's scenarios. Which systems and browsers it uses comes
//                            from that milestone's `matrix` in the plan; {milestone} is its id. `report` is the JUnit
//                            file that the commands write, from the root: without it nobody could prove later that a
//                            system was tried (research/delivery/tools/matrix-report.mjs)
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { UsageError } from './shared.mjs'

const CONFIG_FILE = '.github/ci.config.json'
const DELIVERY_FILE = 'research/delivery/delivery.config.json'
const PARTS = 'research/delivery/steps'

const TOOLCHAINS = ['node', 'python', 'go', 'none']
const PLACEHOLDERS = ['coverage', 'shard', 'browser', 'milestone']
/** What only one file may bring. */
const ONCE = ['stack', 'images', 'scenarios']
/** The slow checks of security.yml, which `security.when` can tie to files. */
export const SLOW = ['code', 'tools', 'dependencies']
const PART_KEYS = ['module', 'about', 'versions', 'checks', 'quick', ...ONCE]

const isObject = (x) => typeof x === 'object' && x !== null && !Array.isArray(x)
const isText = (x) => typeof x === 'string' && x !== ''
const isTexts = (x) => Array.isArray(x) && x.every(isText)
const isCount = (x) => Number.isInteger(x) && x > 0

function commandProblems(commands, at) {
  if (!isTexts(commands)) return [`${at} must be a list of commands`]
  const names = commands.flatMap((command) => [...command.matchAll(/(?<!\$)\{(\w+)\}/g)].map((m) => m[1]))
  const problems = names.filter((name) => !PLACEHOLDERS.includes(name)).map((name) => `${at}: there is no {${name}}`)
  // The workflows read them line by line.
  if (commands.some((command) => /[\r\n]/.test(command))) problems.push(`${at}: a command is one line`)
  return problems
}

function jobProblems(job, at) {
  if (!isObject(job)) return [`${at} is not an object`]
  const problems = [...commandProblems(job.run, `${at}: run`), ...commandProblems(job.install ?? [], `${at}: install`)]
  if (isTexts(job.run) && !job.run.length) problems.push(`${at}: run has no command`)
  if (!TOOLCHAINS.includes(job.toolchain)) problems.push(`${at}: toolchain is one of ${TOOLCHAINS.join(', ')}`)
  if (!isText(job.folder)) problems.push(`${at}: folder is missing`)
  if (job.shards !== undefined && !isCount(job.shards)) problems.push(`${at}: shards must be a whole number from 1`)
  if (![undefined, true, false].includes(job.compares)) problems.push(`${at}: compares is true or false`)
  return problems
}

/** Whether `exists` and `changes` of a check, an image or an app are there. */
const startProblems = (item, at) => [
  ...(isText(item?.exists) ? [] : [`${at}: exists is missing`]),
  ...(isTexts(item?.changes) ? [] : [`${at}: changes must be a list of texts`]),
]

function generalProblems(config) {
  if (!isObject(config)) return ['it is not a JSON object']
  const problems = []
  if (!isText(config.runner)) problems.push('runner is missing')
  if (!isCount(config.timeoutMinutes)) problems.push('timeoutMinutes must be a whole number from 1')
  if (!isText(config.versions?.node)) problems.push('versions.node is missing: the scripts here run on it')
  if (!isTexts(config.runsEverything)) problems.push('runsEverything must be a list of texts')
  const { when = {} } = config.security ?? {}
  if (!isObject(when)) problems.push('security.when is not an object')
  for (const [name, globs] of Object.entries(when)) {
    if (!SLOW.includes(name)) problems.push(`security.when: there is no ${name}, only ${SLOW.join(', ')}`)
    else if (!isTexts(globs)) problems.push(`security.when.${name} must be a list of texts`)
  }
  const plans = Object.keys(config.prices?.included ?? {})
  if (config.prices && !plans.includes(config.plan)) problems.push(`plan is one of ${plans.join(', ')}`)
  return problems
}

function partProblems(part) {
  if (!isObject(part)) return ['it is not a JSON object']
  const problems = Object.keys(part)
    .filter((key) => !PART_KEYS.includes(key))
    .map((key) => `there is no setting ${key}`)
  const list = (value, at) => {
    if (value !== undefined && !Array.isArray(value)) problems.push(`${at} must be a list`)
    return Array.isArray(value) ? value.entries() : []
  }
  const named = (item, at) =>
    isText(item?.name) ? `${at} (${item.name})` : (problems.push(`${at}: name is missing`), at)
  for (const [i, check] of list(part.checks, 'checks')) {
    const at = named(check, `checks[${i}]`)
    problems.push(...jobProblems(check, at), ...startProblems(check, at))
  }
  for (const [i, quick] of list(part.quick, 'quick')) {
    const at = named(quick, `quick[${i}]`)
    problems.push(...commandProblems(quick?.run, `${at}: run`), ...startProblems(quick, at))
  }
  if (part.stack) {
    problems.push(...startProblems(part.stack, 'stack'))
    for (const key of ['prepare', 'after']) problems.push(...commandProblems(part.stack[key] ?? [], `stack: ${key}`))
    if (!isTexts(part.stack.profiles)) problems.push('stack: profiles must be a list of texts')
  }
  for (const [i, image] of list(part.images?.list, 'images.list')) {
    const at = named(image, `images.list[${i}]`)
    if (!/^[a-z0-9][a-z0-9-]*$/.test(image?.name ?? '')) problems.push(`${at}: name must be lowercase-with-hyphens`)
    if (!isText(image?.dockerfile)) problems.push(`${at}: dockerfile is missing`)
    problems.push(...startProblems(image, at))
  }
  if (part.scenarios) {
    problems.push(...jobProblems(part.scenarios, 'scenarios'))
    if (!isObject(part.scenarios.runners)) problems.push('scenarios: runners must name a runner for each system')
  }
  return problems
}

/**
 * One configuration from the general settings, the parts and the steps of verify.mjs (both `{ file: its JSON }`), and the
 * delivery settings: `{ config, problems }`, every mistake in words and with the file it is in.
 */
export function joinParts(general, parts, delivery = {}, steps = {}) {
  const problems = generalProblems(general).map((problem) => `${CONFIG_FILE}: ${problem}`)
  // The same list, with the same default, as in research/delivery/tools/lib/config.mjs; a test compares them.
  const excuses = { ...steps, [DELIVERY_FILE]: { notChecked: [{ files: ['**/*.md'] }], ...delivery.verify } }
  const notChecked = []
  for (const file of [DELIVERY_FILE, ...Object.keys(steps)]) {
    for (const [i, entry] of [excuses[file]?.notChecked ?? []].flat().entries()) {
      if (isTexts(entry?.files)) notChecked.push(...entry.files)
      else
        problems.push(
          `${file}: ${file === DELIVERY_FILE ? 'verify.' : ''}notChecked[${i}] needs files, a list of patterns`,
        )
    }
  }
  const rules = [delivery, ...Object.values(steps)].flatMap((part) => part?.scan?.semgrepRules ?? [])
  const config = {
    ...general,
    versions: { ...general?.versions },
    coverage: delivery.verify?.coverage,
    notChecked,
    rules: rules.length ? [...new Set(rules)] : ['p/default'],
    checks: [],
    quick: [],
  }
  const from = {}
  /** Whether `key` is new; a second one is a problem that names both files. */
  const first = (key, file) => {
    if (from[key]) problems.push(`${file}: ${key} is in ${from[key]} too`)
    return !from[key] && Boolean((from[key] = file))
  }
  for (const [file, part] of Object.entries(parts)) {
    const wrong = partProblems(part)
    problems.push(...wrong.map((problem) => `${file}: ${problem}`))
    if (wrong.length) continue
    Object.assign(config.versions, part.versions)
    for (const kind of ['checks', 'quick'])
      config[kind].push(...(part[kind] ?? []).filter(({ name }) => first(name, file)))
    for (const kind of ONCE) if (part[kind] && first(kind, file)) config[kind] = part[kind]
  }
  if (config.checks.some((check) => check.toolchain === 'python') && !config.versions.uv)
    problems.push('versions.uv is missing')
  if (config.coverage === undefined && JSON.stringify(config.checks).includes('{coverage}')) {
    problems.push(`${DELIVERY_FILE}: verify.coverage is missing`)
  }
  return { config, problems }
}

function filesIn(root, isOne) {
  const dir = join(root, PARTS)
  const names = existsSync(dir) ? readdirSync(dir).filter(isOne) : []
  return Object.fromEntries(names.sort().map((name) => [`${PARTS}/${name}`, readJson(root, `${PARTS}/${name}`)]))
}
/** Every *.ci.json in a repository: `{ file: its JSON }`, in name order. */
export const partsIn = (root) => filesIn(root, (name) => name.endsWith('.ci.json'))
/** The steps files of verify.mjs beside them. */
export const stepsIn = (root) => filesIn(root, (name) => name.endsWith('.json') && !name.endsWith('.ci.json'))

function readJson(root, file) {
  try {
    return JSON.parse(readFileSync(join(root, file), 'utf8'))
  } catch (error) {
    throw new UsageError(error.code === 'ENOENT' ? `${file} is missing` : `${file} is not valid JSON: ${error.message}`)
  }
}

/** The settings, joined and checked. */
export function readConfig(root) {
  const general = readJson(root, CONFIG_FILE)
  const pinned = existsSync(join(root, '.nvmrc')) ? readFileSync(join(root, '.nvmrc'), 'utf8').trim() : ''
  if (pinned && isObject(general)) general.versions = { ...general.versions, node: pinned }
  const delivery = existsSync(join(root, DELIVERY_FILE)) ? readJson(root, DELIVERY_FILE) : {}
  const { config, problems } = joinParts(general, partsIn(root), delivery, stepsIn(root))
  if (problems.length) throw new UsageError(problems.join('\n'))
  return config
}

/** The settings, or null in a repository that has none: for a script that needs one value and has a default for it. */
export const configIfAny = (root) => (existsSync(join(root, CONFIG_FILE)) ? readConfig(root) : null)

const fill = (text, values) => text.replace(/(?<!\$)\{(\w+)\}/g, (whole, name) => values[name] ?? whole)

/**
 * One check as the entries of a workflow's matrix: an entry for each browser and shard, with every command filled in
 * and every setting a workflow step reads. `exists(path)` tells whether a file is in the repository.
 */
export function jobsOf(check, config, exists, more = {}) {
  const browsers = check.browsers ?? ['']
  const shards = check.shards ?? 1
  const pinned = isText(check.versionFile) && exists(check.versionFile)
  return browsers.flatMap((browser) =>
    Array.from({ length: shards }, (_, i) => {
      const values = { coverage: String(config.coverage ?? ''), browser, shard: `${i + 1}/${shards}`, ...more }
      const part = [browsers.length > 1 && browser, shards > 1 && `${i + 1} of ${shards}`].filter(Boolean).join(', ')
      return {
        name: part ? `${check.name} (${part})` : check.name,
        folder: check.folder,
        runner: check.runner ?? config.runner,
        timeoutMinutes: check.timeoutMinutes ?? config.timeoutMinutes,
        toolchain: check.toolchain,
        packageManager: check.packageManager ?? '',
        manifest: check.manifest ?? (check.folder === '.' ? 'package.json' : `${check.folder}/package.json`),
        versionFile: pinned ? check.versionFile : '',
        nodeVersion: pinned ? '' : config.versions.node,
        uvVersion: config.versions.uv ?? '',
        lockfile: check.lockfile ?? '',
        cache: check.cache ?? '',
        cacheName: `${check.toolchain}-${browser || 'tools'}`,
        // How many commits the job has: all, or the newest.
        history: check.compares ? 0 : 1,
        install: (check.install ?? []).map((command) => fill(command, values)),
        run: check.run.map((command) => fill(command, values)),
        keep: (check.keepOnFailure ?? check.keep ?? []).join('\n'),
      }
    }),
  )
}

const WILD = { '**/': '(?:.*/)?', '**': '.*', '*': '[^/]*', '?': '[^/]' }
const source = (glob) =>
  glob
    .split(/(\*\*\/|\*\*|\*|\?|\{[^}]*\})/)
    .map((part) => {
      if (part.startsWith('{')) return `(?:${part.slice(1, -1).split(',').map(source).join('|')})`
      return WILD[part] ?? part.replace(/[.+^$()|[\]\\{}]/g, '\\$&')
    })
    .join('')
const pattern = (glob) => new RegExp(`^${source(glob.endsWith('/') ? `${glob}**` : glob)}$`)

/**
 * A test of paths against a list of patterns, written as in delivery.config.json: `*` stays inside a folder, `**` does
 * not, `{a,b}` is one of these, and `!pattern` leaves out.
 */
export function matcher(globs) {
  const yes = globs.filter((glob) => !glob.startsWith('!')).map(pattern)
  const no = globs.filter((glob) => glob.startsWith('!')).map((glob) => pattern(glob.slice(1)))
  return (path) => yes.some((each) => each.test(path)) && !no.some((each) => each.test(path))
}

/** Whether one of the files matches the patterns. */
export const touches = (files, globs) => files.some(matcher(globs))
