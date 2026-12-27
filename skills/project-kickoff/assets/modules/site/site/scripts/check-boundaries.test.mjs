import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { checkBoundaries, compareBoundaries } from './check-boundaries.mjs'

const SCRIPT = fileURLToPath(new URL('./check-boundaries.mjs', import.meta.url))
const made = []
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

const CLEAN = {
  'site/package.json': '{ "name": "tidepool-site", "dependencies": { "astro": "1.0.0" } }',
  'site/pnpm-lock.yaml': '',
  'site/src/pages/index.astro': "---\nimport Hero from '../sections/Hero.astro';\n---\n<Hero />\n",
  'site/CLAUDE.md': 'Never use ui-ux-pro-max here.',
  'frontend/package.json': '{ "name": "tidepool-app", "dependencies": { "react": "1.0.0" } }',
  'frontend/src/main.ts': "import './index.css';\n",
  'frontend/CLAUDE.md': 'Never use motionsites here.',
}

function repository(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'boundaries-'))
  made.push(root)
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, name)
    mkdirSync(path.dirname(file), { recursive: true })
    writeFileSync(file, content)
  }
  return root
}
const problemsOf = (extra, options = {}) => checkBoundaries({ root: repository({ ...CLEAN, ...extra }), ...options })
const only = (problems, pattern) => {
  assert.equal(problems.length, 1, problems.join('\n'))
  assert.match(problems[0], pattern)
}

test('a site and an app that keep apart pass, also when their rules name the other skill', () => {
  assert.deepEqual(problemsOf({}), [])
})

test('works before the site and the app are built, and without an app', () => {
  assert.deepEqual(checkBoundaries({ root: repository({ 'site/CLAUDE.md': '' }) }), [])
})

test('finds an import from the site into the app, with its line', () => {
  only(
    problemsOf({ 'site/src/a.ts': "\nimport { Button } from '../../frontend/src/Button';\n" }),
    /^site\/src\/a\.ts:2: reaches into frontend\//,
  )
})

test('finds an import from the app into the site, a CSS url and a path alias', () => {
  only(problemsOf({ 'frontend/src/b.ts': "const x = await import('../../site/src/x');" }), /reaches into site\//)
  only(problemsOf({ 'site/src/c.css': 'a { background: url(../../frontend/public/a.png) }' }), /frontend\/public/)
  only(
    problemsOf({ 'site/tsconfig.json': '{ "paths": { "@app/*": ["../frontend/src/*"] } }' }),
    /reaches into frontend/,
  )
})

test('a folder whose name only starts like the app is not the app', () => {
  assert.deepEqual(problemsOf({ 'site/src/d.ts': "import '../../frontend-notes/x';" }), [])
})

test('finds a dependency on the other project, by path and by name', () => {
  const byPath = '{ "name": "tidepool-site", "dependencies": { "app": "file:../frontend" } }'
  only(problemsOf({ 'site/package.json': byPath }), /reaches into frontend/)
  const byName = '{ "name": "tidepool-site", "dependencies": { "tidepool-app": "workspace:*" } }'
  only(problemsOf({ 'site/package.json': byName }), /depends on the other project's package "tidepool-app"/)
})

test('finds a site-only package in the app', () => {
  const manifest = '{ "name": "tidepool-app", "devDependencies": { "@astrojs/react": "1.0.0" } }'
  only(problemsOf({ 'frontend/package.json': manifest }), /"@astrojs\/react", which belongs to the landing site only/)
})

test("finds the site's skill outside the site, by folder and by name", () => {
  only(
    problemsOf({ '.claude/skills/motionsites-web-builder/SKILL.md': '' }),
    /installed only in site\/\.claude\/skills/,
  )
  only(
    problemsOf({ 'frontend/.claude/skills/pages/SKILL.md': '---\nname: motionsites-web-builder\n---\n' }),
    /^frontend\/\.claude\/skills\/pages/,
  )
})

test("allows the site's skill in the site, but not its media and not the app's skill", () => {
  const skill = 'site/.claude/skills/motionsites-web-builder'
  assert.deepEqual(problemsOf({ [`${skill}/SKILL.md`]: 'https://motionsites.ai' }), [])
  only(problemsOf({ [`${skill}/media/MEDIA.md`]: '' }), /licence does not allow/)
  only(problemsOf({ 'site/.claude/skills/ui-ux-pro-max/SKILL.md': '' }), /app's design skill/)
})

test('finds a third-party host in the site, not in its build output', () => {
  const page = '<link href="https://fonts.googleapis.com/css2?family=Inter" rel="stylesheet">'
  only(problemsOf({ 'site/src/e.astro': page, 'site/dist/index.html': page }), /^site\/src\/e\.astro:1: names "fonts/)
})

test("finds the site's media host in the app", () => {
  only(problemsOf({ 'frontend/src/f.ts': "const v = 'https://motionsites.ai/a.mp4';" }), /landing site's design skill/)
})

test('a site needs a lockfile of its own', () => {
  const root = repository({ 'site/package.json': '{ "name": "s" }', 'pnpm-lock.yaml': '' })
  only(checkBoundaries({ root }), /no lockfile of its own/)
})

// One workspace for the whole repository: one lockfile, in the root, and packages that parts share by their name.
const WORKSPACE = {
  'package.json': '{ "name": "tidepool" }',
  'pnpm-workspace.yaml': 'packages: [site, frontend, "packages/*"]\n',
  'pnpm-lock.yaml': '',
  'site/package.json': '{ "name": "tidepool-site", "dependencies": { "@tidepool/contract": "workspace:*" } }',
  'site/src/a.ts': "import type { Order } from '@tidepool/contract/order';\n",
  'packages/contract/package.json': '{ "name": "@tidepool/contract" }',
  'packages/server/package.json': '{ "name": "@tidepool/server" }',
}
const workspaceProblems = (settings, more = {}) =>
  checkBoundaries({ root: repository({ ...WORKSPACE, 'site/boundaries.json': JSON.stringify(settings), ...more }) })

test('in a workspace the lockfile is the one in the root, and the root is no project of its own', () => {
  const settings = { appDirs: ['packages'], mayImport: ['@tidepool/contract'] }
  assert.deepEqual(workspaceProblems(settings), [])
  const root = repository({ ...WORKSPACE, 'site/boundaries.json': JSON.stringify(settings) })
  rmSync(path.join(root, 'pnpm-lock.yaml'))
  only(checkBoundaries({ root }), /install in the root of the workspace/)
  const alone = {
    'package.json': '{ "workspaces": ["site"] }',
    'package-lock.json': '{}',
    'site/package.json': '{ "name": "s" }',
  }
  assert.deepEqual(checkBoundaries({ root: repository(alone) }), [])
})

test('in a workspace the site uses only the packages that are named for it', () => {
  const found = workspaceProblems({ appDirs: ['packages'] })
  assert.equal(found.length, 2, found.join('\n'))
  assert.match(found[0], /^site\/package\.json: depends on .*"@tidepool\/contract"; .*"mayImport"/)
  assert.match(found[1], /^site\/src\/a\.ts:1: imports the other project's package "@tidepool\/contract"/)
  const settings = { appDirs: ['packages'], mayImport: ['@tidepool/contract'] }
  only(
    workspaceProblems(settings, { 'site/src/b.ts': "import { db } from '@tidepool/server';" }),
    /imports .*"@tidepool\/server"/,
  )
  only(
    workspaceProblems(settings, { 'packages/server/a.ts': "import 'tidepool-site/tokens';" }),
    /^packages\/server\/a\.ts:1: imports/,
  )
})

test('--machine looks in the personal skills folder', () => {
  const home = repository({ '.claude/skills/motionsites-web-builder/SKILL.md': '' })
  assert.deepEqual(problemsOf({}, { home }), [])
  only(problemsOf({}, { home, machine: true }), /every project on this machine/)
})

test('settings name other folders and let one script cross', () => {
  const files = {
    'site/boundaries.json': '{ "appDirs": ["web"], "mayCross": ["site/scripts/sync-tokens.mjs"] }',
    'site/scripts/sync-tokens.mjs': "const from = '../../web/src/tokens.css';",
    'web/src/tokens.css': '',
  }
  assert.deepEqual(problemsOf(files), [])
  only(problemsOf({ ...files, 'site/src/g.ts': "import '../../web/src/x';" }), /^site\/src\/g\.ts/)
})

test('takes the folders and the skills from the delivery settings', () => {
  const files = {
    'research/delivery/delivery.config.json': JSON.stringify({
      plan: { folders: { web: 'web', phone: 'mobile', site: 'www' } },
      uiSkills: { web: 'calm-ui', phone: 'touch-ui', site: 'loud-pages' },
    }),
    'www/package.json': '{ "name": "s" }',
    'www/pnpm-lock.yaml': '',
    'web/package.json': '{ "name": "w" }',
    'mobile/package.json': '{ "name": "m" }',
  }
  const check = (extra) => checkBoundaries({ root: repository({ ...files, ...extra }), site: 'www' })
  assert.deepEqual(check({}), [])
  only(check({ 'www/src/a.ts': "import '../../mobile/src/x';" }), /reaches into mobile\//)
  only(check({ '.claude/skills/loud-pages/SKILL.md': '' }), /installed only in www\/\.claude\/skills/)
  only(check({ 'www/.claude/skills/touch-ui/SKILL.md': '' }), /app's design skill/)
})

test('knows the motionsites skill by its short name too, in the app and among the skills', () => {
  // The settings carry the name it is installed under; an address of its media holds only the short one.
  const settings = JSON.stringify({ uiSkills: { app: 'ui-ux-pro-max', site: 'motionsites-web-builder' } })
  const check = (extra) => problemsOf({ 'research/delivery/delivery.config.json': settings, ...extra })
  assert.deepEqual(check({}), [])
  only(check({ 'frontend/src/f.ts': "const v = 'https://motionsites.ai/a.mp4';" }), /landing site's design skill/)
  only(check({ '.claude/skills/motionsites/SKILL.md': '' }), /installed only in site/)
})

test('one design skill for both parts is no mix', () => {
  const settings = JSON.stringify({ uiSkills: { app: 'one-look', site: 'one-look' } })
  const files = { 'research/delivery/delivery.config.json': settings, '.claude/skills/one-look/SKILL.md': '' }
  assert.deepEqual(problemsOf({ ...files, 'site/src/a.ts': '// one-look', 'frontend/src/a.ts': '// one-look' }), [])
})

test('says so when there is a project it does not compare with', () => {
  const site = { 'site/CLAUDE.md': '' }
  const check = (extra) => checkBoundaries({ root: repository({ ...site, ...extra }) })
  only(check({ 'web/package.json': '{}' }), /^web: .*"appDirs"/)
  only(check({ 'apps/shop/pyproject.toml': '' }), /^apps\/shop: .*"appDirs"/)
  only(check({ 'Cargo.toml': '', 'src/main.rs': '' }), /^\.: .*"appDirs"/)
  only(check({ 'web/package.json': '{}', 'site/boundaries.json': '{ "appDirs": ["wbe"] }' }), /^web: /)
  assert.deepEqual(check({ 'shared/tokens/package.json': '{}' }), [])
  assert.deepEqual(check({ 'web/package.json': '{}', 'site/boundaries.json': '{ "appDirs": [] }' }), [])
})

test('names what it compared, so that a green line proves something', () => {
  assert.deepEqual(compareBoundaries({ root: repository(CLEAN) }).compared, ['frontend'])
  assert.deepEqual(compareBoundaries({ root: repository({ 'site/CLAUDE.md': '' }) }).compared, [])
})

const run = (script, ...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' })

/** The script where a project has it, so that it finds the project by itself. */
function installed(folder, files) {
  const root = repository({ ...files, [`${folder}/scripts/keep.txt`]: '' })
  const script = path.join(root, folder, 'scripts', 'check-boundaries.mjs')
  copyFileSync(SCRIPT, script)
  return { root, script }
}

test('finds the site by its own place, whatever the folder is called', () => {
  const bad = { 'web/package.json': '{}', 'www/src/a.ts': "import '../../web/src/x';" }
  const { script } = installed('www', { ...bad, 'www/boundaries.json': '{ "appDirs": ["web"] }' })
  const result = run(script)
  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stderr, /^www\/src\/a\.ts:1: reaches into web\//)

  const deep = installed('apps/www', {
    '.git/HEAD': '',
    'web/package.json': '{}',
    'apps/www/src/a.ts': "import '../../../web/x';",
  })
  writeFileSync(path.join(deep.root, 'apps', 'www', 'boundaries.json'), '{ "appDirs": ["web"] }')
  assert.match(run(deep.script).stderr, /^apps\/www\/src\/a\.ts:1: reaches into web\//)
})

test('still checks when it is started through a link', () => {
  const { root } = installed('site', { ...CLEAN, 'site/src/a.ts': "import '../../frontend/src/x';" })
  const link = `${root}-link`
  made.push(link)
  symlinkSync(root, link, 'junction')
  const result = run(path.join(link, 'site', 'scripts', 'check-boundaries.mjs'))
  assert.equal(result.status, 1, result.stdout + result.stderr)
  assert.match(result.stderr, /reaches into frontend\//)
})

test('the command exits 0, 1 and 2, with one clear line for wrong use', () => {
  const check = (...args) => run(SCRIPT, ...args)
  assert.equal(check('--root', repository(CLEAN)).status, 0)
  assert.equal(check('--root', repository({ ...CLEAN, 'site/src/h.ts': "import '../../frontend/x';" })).status, 1)
  const wrong = [
    check('--nope'),
    check('--root', repository({ 'README.md': '' })),
    check('--root', repository({ ...CLEAN, 'site/boundaries.json': '{ "apps": [] }' })),
    check('--root', repository({ ...CLEAN, 'site/boundaries.json': '{ "appDirs": "web" }' })),
  ]
  for (const result of wrong) {
    assert.equal(result.status, 2, result.stderr)
    assert.match(result.stderr, /^check-boundaries: .+\n$/)
  }
  assert.match(check('--help').stdout, /^Usage:/)
})
