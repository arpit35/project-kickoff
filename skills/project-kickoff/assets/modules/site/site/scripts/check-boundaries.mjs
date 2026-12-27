#!/usr/bin/env node
// Keeps the landing site and the app apart. The rules and the reasons are in the site's CLAUDE.md.
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

// In the name of the skill, of its folder and of its media host, whatever it is installed as.
const MOTIONSITES = 'motionsites'
const DEFAULTS = {
  appDirs: ['frontend', 'backend'],
  siteSkill: 'motionsites-web-builder',
  appSkills: ['ui-ux-pro-max'],
  siteOnlyPackages: ['astro', '@astrojs/*'],
  forbiddenHosts: [
    'fonts.googleapis.com',
    'fonts.gstatic.com',
    'cdn.jsdelivr.net',
    'unpkg.com',
    'cdnjs.cloudflare.com',
    'motionsites.ai',
  ],
  mayCross: [],
  mayImport: [],
}

const HELP = `Usage: node site/scripts/check-boundaries.mjs [--root <repository>] [--site <folder>] [--machine]

Fails when the landing site and the app are mixed:
  - a relative path or a package dependency from one project into the other
  - the site's skill installed outside the site, or an app's skill inside it
  - the examples/ or media/ folder of the motionsites skill in the repository (they may not be redistributed)
  - a site-only package in the app's package.json
  - a third-party font, script or media host in the site's source
  - a site with a package.json but no lockfile: its own, or the root's in a repository that is one workspace
  - another project in the repository, but none that the site is compared with

  --root <dir>   the repository (default: the nearest folder above the site with a .git, or the one above it)
  --site <dir>   the site's folder, from the repository (default: the project this script lies in)
  --machine      also fail when the site's skill is in the personal skills folder, where every project sees it
  --help         this text

The app's folders and the skills come from "plan.folders" and "uiSkills" in research/delivery/delivery.config.json.
Settings in the site's boundaries.json win; each key replaces its default:
${JSON.stringify(DEFAULTS, null, 2)}
"appDirs": [] says that there is no app. "mayCross" lists files, from the repository, that may read the other
project, such as a script that copies tokens. "mayImport" lists packages of a workspace that lie in an app's folder
and that the site may use by their name, such as the types that both sides share.

Exit codes: 0 nothing found, 1 something found, 2 wrong use.`

const DELIVERY_CONFIG = 'research/delivery/delivery.config.json'
const MANIFESTS = [
  'package.json',
  'pyproject.toml',
  'Cargo.toml',
  'go.mod',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
  'composer.json',
  'Gemfile',
  'pubspec.yaml',
]
const SKIPPED_DIRS = new Set([
  'node_modules',
  'dist',
  'build',
  'out',
  'coverage',
  'playwright-report',
  'test-results',
  'vendor',
  'venv',
  '__pycache__',
])
const SOURCE = /\.(?:[cm]?[jt]sx?|astro|vue|svelte|css|scss|less|html|mdx|json|ya?ml|toml|py)$/i
const LOCKFILES = ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', 'bun.lock', 'bun.lockb', 'npm-shrinkwrap.json']
const MAX_BYTES = 2_000_000

class UsageError extends Error {}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  } catch (error) {
    throw new UsageError(`${file} is not valid JSON: ${error.message}`)
  }
}

/** The defaults, then what the delivery settings say about folders and skills, then the site's own file. */
function readSettings(root, site) {
  const config = path.join(root, ...DELIVERY_CONFIG.split('/'))
  const { plan, uiSkills = {} } = existsSync(config) ? readJson(config) : {}
  const folders = Object.entries(plan?.folders ?? {})
  const siteKey = folders.find(([, dir]) => path.resolve(root, dir) === site)?.[0] ?? 'site'
  const ofApps = (entries) => entries.filter(([key, value]) => key !== siteKey && value).map(([, value]) => value)
  const appSkills = ofApps(Object.entries(uiSkills))
  const defaults = {
    ...DEFAULTS,
    appDirs: [...new Set([...ofApps(folders), ...DEFAULTS.appDirs])],
    siteSkill: uiSkills[siteKey] || DEFAULTS.siteSkill,
    appSkills: appSkills.length > 0 ? appSkills : DEFAULTS.appSkills,
  }

  const file = path.join(site, 'boundaries.json')
  if (!existsSync(file)) return defaults
  const own = readJson(file)
  for (const [key, value] of Object.entries(own)) {
    if (!(key in DEFAULTS)) throw new UsageError(`${file}: unknown setting "${key}"`)
    const wantsList = Array.isArray(DEFAULTS[key])
    const fits = wantsList
      ? Array.isArray(value) && value.every((item) => typeof item === 'string')
      : typeof value === 'string' && value !== ''
    if (!fits) throw new UsageError(`${file}: "${key}" must be ${wantsList ? 'a list of strings' : 'a string'}`)
  }
  return { ...defaults, ...own }
}

const isDir = (dir) => existsSync(dir) && statSync(dir).isDirectory()
const inside = (parent, child) => {
  const relative = path.relative(parent, child)
  return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative))
}
const toPosix = (file) => file.split(path.sep).join('/')

/** Every source file under a project. Dot folders and build output are left out; links are not followed. */
function* sourceFiles(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!entry.name.startsWith('.') && !SKIPPED_DIRS.has(entry.name)) yield* sourceFiles(full)
    } else if (entry.isFile() && SOURCE.test(entry.name) && !LOCKFILES.includes(entry.name)) {
      if (statSync(full).size <= MAX_BYTES) yield full
    }
  }
}

/** Quoted relative paths (imports, aliases, CSS, URLs), bare url(...) values and file:, link: or portal: dependencies. */
function relativePaths(line) {
  const found = []
  for (const match of line.matchAll(/(["'`])(?:(?:file|link|portal):)?(\.{1,2}\/[^"'`]*)\1/g)) found.push(match[2])
  for (const match of line.matchAll(/url\(\s*(\.{1,2}\/[^"')\s]+)/g)) found.push(match[1])
  return found.map((value) => value.replace(/[?#].*$/, ''))
}

const matchesPackage = (name, pattern) =>
  pattern.endsWith('/*') ? name.startsWith(pattern.slice(0, -1)) : name === pattern

function dependencyNames(manifest) {
  const groups = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']
  return groups.flatMap((group) => Object.keys(manifest[group] ?? {}))
}

/** The names of a project's packages: the one at its top, and those in the folders below, as a workspace has them. */
const packageNames = (dir) =>
  [...sourceFiles(dir)]
    .filter((file) => path.basename(file) === 'package.json')
    .map((file) => readJson(file).name)
    .filter((name) => typeof name === 'string' && name !== '')

/** Whether the repository is one workspace, with one lockfile in its root. */
function isWorkspace(root) {
  if (existsSync(path.join(root, 'pnpm-workspace.yaml'))) return true
  const manifest = path.join(root, 'package.json')
  return existsSync(manifest) && Boolean(readJson(manifest).workspaces)
}

/** Folder names and `name:` lines of the skills in one skills folder. */
function installedSkills(skillsDir) {
  if (!isDir(skillsDir)) return []
  return readdirSync(skillsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
    .map((entry) => {
      const dir = path.join(skillsDir, entry.name)
      const file = path.join(dir, 'SKILL.md')
      const name = existsSync(file) ? /^name:\s*["']?([^"'\r\n]+)/m.exec(readFileSync(file, 'utf8'))?.[1] : undefined
      return { dir, names: [entry.name, name?.trim() ?? ''] }
    })
}

/** Projects at the top of the repository or one folder below; shared/ is where both may read. A workspace's root is none. */
function otherProjects(root, site) {
  const hasManifest = (dir) => MANIFESTS.some((name) => existsSync(path.join(dir, name)))
  const foldersIn = (dir) =>
    readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && !SKIPPED_DIRS.has(entry.name))
      .map((entry) => path.join(dir, entry.name))
  const top = foldersIn(root).filter((dir) => path.basename(dir) !== 'shared')
  const below = top.filter((dir) => dir !== site && !hasManifest(dir)).flatMap(foldersIn)
  return [...(isWorkspace(root) ? [] : [root]), ...top, ...below].filter((dir) => dir !== site && hasManifest(dir))
}

/** The problems, and the folders the site was compared with. */
export function compareBoundaries({ root, site: siteFolder = 'site', machine = false, home = homedir() }) {
  if (!isDir(root)) throw new UsageError(`no such folder: ${root}`)
  const site = path.resolve(root, siteFolder)
  if (!isDir(site) || site === root || !inside(root, site)) throw new UsageError(`no site folder at ${site}`)
  const settings = readSettings(root, site)

  const problems = []
  const show = (file) => toPosix(path.relative(root, file)) || '.'
  const SITE = show(site)
  const report = (file, message, line) => problems.push(`${show(file)}${line ? `:${line}` : ''}: ${message}`)

  const apps = settings.appDirs.map((dir) => path.join(root, dir)).filter(isDir)
  if (apps.length === 0 && settings.appDirs.length > 0) {
    for (const dir of otherProjects(root, site)) {
      report(
        dir,
        `a project the site is not compared with; name its source folders under "appDirs" in ${SITE}/boundaries.json`,
      )
    }
  }
  const oneSkill = settings.appSkills.includes(settings.siteSkill)
  const appSkills = settings.appSkills.filter((name) => name !== settings.siteSkill)
  const siteSkill = settings.siteSkill.toLowerCase().includes(MOTIONSITES) ? MOTIONSITES : settings.siteSkill
  const mayCross = new Set(settings.mayCross.map((file) => path.resolve(root, file)))
  const ownFiles = ['check-boundaries.mjs', 'check-boundaries.test.mjs'].map((name) => path.join(site, 'scripts', name))
  const scan = (project, others, { bannedText, bannedPackages, allowed = [], hint = '' }) => {
    const otherNames = others.flatMap(packageNames).filter((name) => !allowed.includes(name))
    /** The other project's package that a line imports. A workspace can find it without a dependency that names it. */
    const imported = (line) =>
      otherNames.find((name) =>
        ['"', "'", '`'].some((quote) => line.includes(`${quote}${name}${quote}`) || line.includes(`${quote}${name}/`)),
      )
    for (const file of sourceFiles(project)) {
      if (ownFiles.includes(file) || file === path.join(site, 'boundaries.json')) continue
      readFileSync(file, 'utf8')
        .split(/\r?\n/)
        .forEach((line, index) => {
          if (!mayCross.has(file)) {
            for (const value of relativePaths(line)) {
              const target = path.resolve(path.dirname(file), value)
              const other = others.find((dir) => inside(dir, target))
              if (other)
                report(file, `reaches into ${show(other)}/ (${value}); share it through a file outside both`, index + 1)
            }
            const name = path.basename(file) === 'package.json' ? undefined : imported(line)
            if (name) report(file, `imports the other project's package "${name}"${hint}`, index + 1)
          }
          for (const { text, why } of bannedText) {
            if (line.toLowerCase().includes(text.toLowerCase())) report(file, `names "${text}"; ${why}`, index + 1)
          }
        })
      if (path.basename(file) !== 'package.json') continue
      for (const name of dependencyNames(readJson(file))) {
        if (otherNames.includes(name)) report(file, `depends on the other project's package "${name}"${hint}`)
        if (bannedPackages.some((pattern) => matchesPackage(name, pattern))) {
          report(file, `depends on "${name}", which belongs to the landing site only`)
        }
      }
    }
  }

  scan(site, apps, {
    bannedText: [
      ...appSkills.map((text) => ({ text, why: "that is the app's design skill" })),
      ...settings.forbiddenHosts.map((text) => ({
        text,
        why: 'serve fonts, scripts and media from the site itself, so no visitor address reaches a third party',
      })),
    ],
    bannedPackages: [],
    allowed: settings.mayImport,
    hint: `; when both are meant to share it, name it under "mayImport" in ${SITE}/boundaries.json`,
  })
  for (const app of apps) {
    scan(app, [site], {
      bannedText: oneSkill ? [] : [{ text: siteSkill, why: "that is the landing site's design skill" }],
      bannedPackages: settings.siteOnlyPackages,
    })
  }

  const holds = (skill, wanted) => skill.names.some((name) => name.toLowerCase().includes(wanted.toLowerCase()))
  for (const dir of oneSkill ? [] : [root, ...apps]) {
    for (const skill of installedSkills(path.join(dir, '.claude', 'skills'))) {
      if (holds(skill, siteSkill)) report(skill.dir, `the site's skill may be installed only in ${SITE}/.claude/skills`)
    }
  }
  for (const skill of installedSkills(path.join(site, '.claude', 'skills'))) {
    if (appSkills.some((name) => holds(skill, name)))
      report(skill.dir, "the app's design skill may not be installed in the site")
    if (!holds(skill, MOTIONSITES)) continue
    for (const folder of ['examples', 'media']) {
      const dir = path.join(skill.dir, folder)
      if (isDir(dir))
        report(dir, 'its licence does not allow redistributing this folder; delete it from the repository')
    }
  }
  if (machine) {
    for (const skill of installedSkills(path.join(home, '.claude', 'skills'))) {
      if (holds(skill, siteSkill)) {
        problems.push(
          `${skill.dir}: the site's skill is installed for every project on this machine; keep only the copy in ${SITE}/`,
        )
      }
    }
  }

  const hasLockfile = (dir) => LOCKFILES.some((name) => existsSync(path.join(dir, name)))
  if (existsSync(path.join(site, 'package.json')) && !hasLockfile(site) && !(isWorkspace(root) && hasLockfile(root))) {
    const where = isWorkspace(root) ? 'in the root of the workspace' : 'inside this folder'
    report(site, `has a package.json but no lockfile of its own; install ${where} and commit the lockfile`)
  }
  return { problems, compared: apps.map(show) }
}

export const checkBoundaries = (options) => compareBoundaries(options).problems

/** Where this script lies says which folder is the site. */
function ownPlace() {
  const site = path.resolve(path.dirname(realpathSync(fileURLToPath(import.meta.url))), '..')
  let root = path.dirname(site)
  while (!existsSync(path.join(root, '.git')) && path.dirname(root) !== root) root = path.dirname(root)
  if (!existsSync(path.join(root, '.git'))) root = path.dirname(site)
  return { root, site }
}

function main(argv) {
  let values
  try {
    ;({ values } = parseArgs({
      args: argv,
      options: {
        root: { type: 'string' },
        site: { type: 'string' },
        machine: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
      },
    }))
  } catch (error) {
    throw new UsageError(`${error.message} (see --help)`)
  }
  if (values.help) {
    console.log(HELP)
    return 0
  }
  const own = ownPlace()
  const root = path.resolve(values.root ?? own.root)
  const site = values.site ?? (values.root ? path.basename(own.site) : own.site)
  const { problems, compared } = compareBoundaries({ root, site, machine: values.machine })
  for (const problem of problems) console.error(problem)
  if (problems.length > 0) console.log(`${problems.length} boundary problem(s).`)
  else if (compared.length > 0) console.log(`The site keeps apart from ${compared.join(', ')}.`)
  else console.log("No app folder yet: only the site's own rules were checked.")
  return problems.length === 0 ? 0 : 1
}

/** Compared by real path: through a link the two would differ, and the check would end green without a look. */
function startedDirectly() {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}

if (startedDirectly()) {
  try {
    process.exitCode = main(process.argv.slice(2))
  } catch (error) {
    if (!(error instanceof UsageError)) throw error
    console.error(`check-boundaries: ${error.message}`)
    process.exitCode = 2
  }
}
