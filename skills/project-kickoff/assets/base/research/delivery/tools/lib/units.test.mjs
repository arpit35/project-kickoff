// The small parts that verify.mjs and the others are made of: patterns, commands, imports, reports, processes, settings.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import { expand, fromFolder, inBatches, lineLength } from './commands.mjs'
import { configProblems, withDefaults } from './config.mjs'
import { runByNone, unscanned } from './final.mjs'
import { captures, inWriteSet, matcher } from './globs.mjs'
import { directUsers, importGraph, usersOfAny } from './imports.mjs'
import { readJunit, summarise } from './junit.mjs'
import { lanePorts } from './lanes.mjs'
import { planFix, planStep, settingsId } from './plan.mjs'
import { bootedAt, clockSeconds, findLeftovers, parsePs, readRuns, survivors, treeNamed } from './processes.mjs'
import { findBase } from './repo.mjs'
import { failingLines } from './runner.mjs'
import { mainFlowsOf, makeSelector } from './select.mjs'
import { descendants, findProgram, shownCommand, shownProcess, startPlan } from './spawn.mjs'
import { makeRepo, removeFolder } from './testing.mjs'

describe('patterns', () => {
  it('match paths the way they are read', () => {
    const is = matcher(['src/**/*.{ts,tsx}', 'docs/', 'go.mod', '!src/**/*.test.ts'])
    for (const p of ['src/a.ts', 'src/x/y/b.tsx', 'docs/deep/er.md', 'go.mod']) assert.equal(is(p), true, p)
    for (const p of ['src/a.js', 'src/x/a.test.ts', 'other/src/a.ts', 'go_mod', 'docs']) assert.equal(is(p), false, p)
  })
  it('keep a named word, and want the same word again', () => {
    assert.deepEqual(captures('src/{area}/{area}.ts', 'src/team/team.ts'), { area: 'team' })
    assert.equal(captures('src/{area}/{area}.ts', 'src/team/other.ts'), null)
  })
  it('take a write set’s folders and files with or without a pattern', () => {
    assert.equal(inWriteSet(['web/src/team'], 'web/src/team/list.ts'), true)
    assert.equal(inWriteSet(['web/src/team/', 'api/*.py'], 'api/app.py'), true)
    assert.equal(inWriteSet(['web/src/team', ''], 'web/src/teams.ts'), false)
  })
})

describe('commands', () => {
  it('repeat a word for each file, as the folder of the step sees it, and never as an option', () => {
    const argv = ['run', '--only={testPattern}', '{file}', '--at={base}']
    const got = expand(argv, { cwd: 'web', lists: { files: ['web/a.ts', 'web/-b.ts'], tests: ['web/e2e/a.spec.ts'] }, values: { base: 'abc$&' } })
    assert.deepEqual(got, ['run', '--only=e2e/a\\.spec\\.ts', 'a.ts', './-b.ts', '--at=abc$&'])
    assert.equal(fromFolder('api/x.py', 'web'), '../api/x.py')
    const tests = ['app/store/A_test.go', 'app/store/B_test.go', 'app/main_test.go', 'lib/HabitTest.kt']
    assert.deepEqual(expand(['{testDir}'], { cwd: 'app', lists: { tests } }), ['./store', '.', './../lib'])
    assert.deepEqual(expand(['--tests={testName}'], { lists: { tests: tests.slice(-1) } }), ['--tests=HabitTest'])
  })
  it('are cut into parts that fit a command line, without losing a file', () => {
    const files = Array.from({ length: 50 }, (_, i) => `folder/file-${i}.ts`)
    const parts = inBatches(['lint', '{file}'], { lists: { files } }, 'files', { limit: 200 })
    assert.deepEqual(parts.flatMap((p) => p.slice(1)), files)
    assert.equal(parts.every((p) => lineLength(p) <= 200), true)
    const [first, ...others] = inBatches(['lint', '--install', '{file}'], { lists: { files } }, 'files', { limit: 200, later: ['lint', '{file}'] })
    assert.deepEqual([first[1], others.some((p) => p.includes('--install'))], ['--install', false], 'what only the first part does')
  })
})

describe('imports', () => {
  const texts = {
    'web/src/day.ts': 'export const day = 1\n',
    'web/src/lib/index.ts': "export * from '../day'\n",
    'web/src/list.tsx': "// import x from './gone'\nimport {\n  day,\n} from '@/lib'\n",
    'web/src/app.ts': "const page = import('./list')\nimport type { T } from './day'\n",
    'web/src/styles.css': '',
    'api/app/db.py': 'x = 1\n',
    'api/app/__init__.py': '',
    'api/app/main.py': 'from . import db\n',
    'api/tests/test_main.py': 'from app.main import (\n    run,\n)\nimport os, json\n',
  }
  const graph = importGraph(Object.keys(texts), { read: (p) => texts[p], aliases: { '@/': 'web/src/' }, pythonRoots: ['api'] })
  it('are found through aliases, index files, lazy imports and Python packages, without types and comments', () => {
    assert.deepEqual([...directUsers(graph, 'web/src/day.ts')], ['web/src/list.tsx'])
    assert.deepEqual([...usersOfAny(graph, ['web/src/day.ts'])].sort(), ['web/src/app.ts', 'web/src/day.ts', 'web/src/lib/index.ts', 'web/src/list.tsx'])
    assert.equal(usersOfAny(graph, ['api/app/db.py']).has('api/tests/test_main.py'), true)
  })
  it('hold what pytest gives a test without an import: the conftest.py of its folder and of those above', () => {
    const files = { 'api/app/main.py': '', 'api/tests/conftest.py': 'from app.main import app\n', 'api/tests/db/test_rows.py': 'def test_a(client): ...\n', 'api/other/test_b.py': '' }
    const { users } = importGraph(Object.keys(files), { read: (p) => files[p], pythonRoots: ['api'] })
    assert.deepEqual([...usersOfAny({ users }, ['api/app/main.py'])].sort(), ['api/app/main.py', 'api/tests/conftest.py', 'api/tests/db/test_rows.py'])
  })
})

describe('a JUnit report', () => {
  const xml = `<?xml version="1.0"?><testsuites>
    <testsuite name="tests/a.test.ts"><testcase classname="tests/a.test.ts" name="adds &gt; one"/>
      <testcase classname="tests/a.test.ts" name="fails"><failure message="1 &lt; 2 &#x2713;">at x <![CDATA[<b>]]></failure></testcase></testsuite>
    <testsuite name="pytest"><testcase classname="tests.unit.test_app.TestApp" name="test_x"><skipped/></testcase>
      <testcase classname="tests.unit.test_app.TestApp" name="test_y"><error message=""/></testcase></testsuite>
    <testsuite name="go"><testcase classname="store" name="TestSave"><failure message="Failed">
        /build/api/store/store_test.go:12: want 1</failure></testcase></testsuite></testsuites>`
  it('gives the failed tests with their files, whatever form the runner names them in', () => {
    const paths = new Set(['web/tests/a.test.ts', 'web/tests/unit/test_app.py', 'api/store/store_test.go'])
    const { ran, skipped, failed } = summarise(readJunit(xml), { paths, cwd: 'web' })
    assert.deepEqual([ran, skipped], [4, 1])
    assert.deepEqual(failed.map((f) => [f.file, f.title]), [['web/tests/a.test.ts', 'fails'], ['web/tests/unit/test_app.py', 'test_y'], ['api/store/store_test.go', 'TestSave']])
    assert.equal(failed[0].message, '1 < 2 ✓')
  })
  it('counts no file as a test, and reads what was escaped twice', () => {
    const paths = new Set(['test/a.test.mjs'])
    const node = (cases) => summarise(readJunit(`<testsuites>${cases}</testsuites>`), { paths, cwd: '.' })
    assert.equal(node('<testcase name="test\\a.test.mjs" classname="test"/>').ran, 0)
    const { failed } = node('<testcase name="says" classname="test" file="/p/test/a.test.mjs"><failure message="says &amp;quot;no&amp;quot;"/></testcase>')
    assert.deepEqual([failed[0].file, failed[0].message], ['test/a.test.mjs', 'says "no"'])
  })
  it('that is missing leaves the lines that say what went wrong', () => {
    assert.deepEqual(failingLines(['test_a ... ok', 'FAIL: test_exactly_at_the_limit', 'Ran 2 tests']), ['FAIL: test_exactly_at_the_limit'])
  })
})

describe('programs and processes', () => {
  it('give every argument to a Windows shim exactly as it was written', { skip: process.platform !== 'win32' }, () => {
    const dir = mkdtempSync(join(tmpdir(), 'delivery shim-'))
    try {
      writeFileSync(join(dir, 'echo.mjs'), 'console.log(JSON.stringify(process.argv.slice(2)))\n')
      writeFileSync(join(dir, 'shim.cmd'), `@echo off\r\n"${process.execPath}" "%~dp0echo.mjs" %*\r\n`)
      const words = ['a b', 'x&calc', '%PATH%', 'say "hi"', '^caret|pipe', 'end\\', '(a) > b', '!x!', 'e2e/a\\.spec\\.ts', '']
      const { file, args, options } = startPlan([join(dir, 'shim.cmd'), ...words])
      const r = spawnSync(file, args, { encoding: 'utf8', windowsHide: true, ...options })
      assert.deepEqual(JSON.parse(r.stdout), words)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
  it('are looked up as each system does it', () => {
    const files = new Set(['C:\\bin\\pnpm.cmd', '/usr/bin/pnpm'])
    const exists = (p) => files.has(p)
    assert.equal(findProgram('pnpm', { platform: 'win32', env: { Path: 'C:\\x;C:\\bin', PATHEXT: '.EXE;.CMD' }, exists }), 'C:\\bin\\pnpm.cmd')
    assert.equal(findProgram('pnpm', { platform: 'linux', env: { PATH: '/bin:/usr/bin' }, exists }), '/usr/bin/pnpm')
    assert.equal(findProgram('gone', { platform: 'linux', env: { PATH: '/bin' }, exists }), null)
  })
  it('are shown without secrets', () => {
    assert.equal(shownCommand('deploy --token abc --password="d e" API_KEY=xyz ok'), 'deploy --token … --password=… API_KEY=… ok')
    // The folder of a program can be longer than all that is shown.
    assert.equal(shownProcess('"C:\\Program Files\\x y\\node.exe" C:\\p\\run.js --all', 30), 'node.exe C:\\p\\run.js --all')
    assert.deepEqual(['/usr/bin/node /p/run.js', 'node a/b.js', 'System'].map((c) => shownProcess(c)), ['node /p/run.js', 'node a/b.js', 'System'])
  })
  it('are read from ps', () => {
    assert.deepEqual(parsePs('  42     7    40 Mon Jan  6 10:00:00 2031 01:02:03 node a.mjs --x'), {
      pid: 42, ppid: 7, group: 40, born: Date.parse('Mon Jan 6 10:00:00 2031'), cpuS: 3723, command: 'node a.mjs --x',
    })
    assert.equal(clockSeconds('2-00:00:01'), 172_801)
    assert.deepEqual(descendants(1, [{ pid: 1, ppid: 0 }, { pid: 2, ppid: 1 }, { pid: 3, ppid: 2 }, { pid: 9, ppid: 8 }]), [3, 2, 1])
  })
  it('are ours only when they began with the note, never because an id was used again', () => {
    const note = { pid: 10, at: 1_000_000 }
    const left = (processes, platform = 'win32') => survivors(note, processes, { platform, until: 1_500_000, trees: ['/p'] })
    const child = (born, command = 'x', group = 10) => ({ pid: 11, ppid: 10, group, born, command })
    assert.deepEqual(left([{ pid: 10, ppid: 1, born: 1_000_100 }]), [{ pid: 10, sure: true }])
    assert.deepEqual(left([{ pid: 10, ppid: 1, born: 9_000_000 }]), [], 'the number belongs to another program now')
    for (const platform of ['win32', 'linux']) {
      assert.deepEqual(left([child(1_002_000)], platform), [{ pid: 11, sure: true }], 'it began while the command ran')
      assert.deepEqual(left([child(9_000_000)], platform), [{ pid: 11, sure: false }], 'its parent may have been somebody else')
      assert.deepEqual(left([child(9_000_000, 'node /p/web/server.js')], platform), [{ pid: 11, sure: true }])
      assert.deepEqual(left([child(900_000)], platform), [], 'older than the command')
    }
    assert.deepEqual(left([child(1_002_000, 'x', 12)], 'linux'), [], 'in a group of its own')
  })
  it('of before the last start of the computer are forgotten, whoever has their number now', () => {
    const dir = mkdtempSync(join(tmpdir(), 'delivery notes-'))
    process.env.DELIVERY_STATE_DIR = dir
    try {
      mkdirSync(join(dir, 'runs'))
      const note = { pid: process.pid, owner: 1, tree: '/p', command: 'x' }
      writeFileSync(join(dir, 'runs/old.json'), JSON.stringify({ ...note, at: bootedAt() - 60_000 }))
      writeFileSync(join(dir, 'runs/new.json'), JSON.stringify({ ...note, at: Date.now() }))
      assert.deepEqual(readRuns().map((r) => r.file), [join(dir, 'runs/new.json')])
      assert.deepEqual(readdirSync(join(dir, 'runs')), ['new.json'])
    } finally {
      delete process.env.DELIVERY_STATE_DIR
      rmSync(dir, { recursive: true, force: true })
    }
  })
  it('are looked after by whoever began them, and not by a later program with that number', () => {
    const dir = mkdtempSync(join(tmpdir(), 'delivery notes-'))
    process.env.DELIVERY_STATE_DIR = dir
    try {
      mkdirSync(join(dir, 'runs'))
      const at = Date.now()
      const livesOn = (born, ownerBorn) => {
        writeFileSync(join(dir, 'runs/a.json'), JSON.stringify({ pid: 1, owner: process.ppid, ownerBorn, tree: '/p', command: 'x', at }))
        return readRuns(undefined, { processes: [{ pid: process.ppid, ppid: 0, born }] })[0].ownerAlive
      }
      assert.equal(livesOn(at - 60_000, at - 60_000), true)
      assert.equal(livesOn(at + 60_000, at - 60_000), false, 'the number was given out again')
      assert.equal(livesOn(at + 60_000, undefined), false, 'a note from before the birth was kept')
      assert.equal(livesOn(at - 60_000, at - 3_600_000), true, 'the clock was set: whoever was there before the note is the owner')
      assert.equal(readRuns(undefined, { processes: null })[0].ownerAlive, true, 'nobody can tell, so nothing is taken for left behind')
    } finally {
      delete process.env.DELIVERY_STATE_DIR
      rmSync(dir, { recursive: true, force: true })
    }
  })
  it('are unsure when nothing says whose they are, and then hold nobody up', (t) => {
    const repo = makeRepo({ config: {} })
    t.after(() => repo.remove())
    const found = (command, { ppid = 1, more = [] } = {}) => {
      const processes = [{ pid: 700, ppid, born: 5, cpuS: 1, command }, ...more]
      return findLeftovers({ patterns: ['vitest'], cwd: repo.root, processes, runs: [] }).others.map((o) => Boolean(o.unsure))
    }
    const node = '"C:\\Program Files\\nodejs\\node.exe"'
    assert.deepEqual(found(`${node} node_modules/vitest/vitest.mjs run`), [true], 'a relative path, and whoever started it is gone')
    assert.deepEqual(found(`${node} ${join(repo.root, 'web/node_modules/vitest/vitest.mjs')} run`), [false], 'it names this repository')
    assert.deepEqual(found(`${node} C:\\other\\node_modules\\vitest\\vitest.mjs run`), [], 'it names another place')
    assert.deepEqual(found('/usr/bin/node /srv/other/node_modules/vitest/vitest.mjs run'), [])
    assert.deepEqual(found('node node_modules/vitest/vitest.mjs run', { ppid: 600, more: [{ pid: 600, ppid: 1, born: 4, command: 'sh' }] }), [], 'somebody still waits for it')
  })
  it('belong to the worktree they name, not to the main tree around it', () => {
    const trees = ['C:\\p', 'C:\\p\\.claude\\worktrees\\S-002']
    assert.equal(treeNamed('node c:/p/.claude/worktrees/S-002/web/run.js', trees, 'win32'), trees[1])
    assert.equal(treeNamed('node C:\\p\\web\\run.js', trees, 'win32'), trees[0])
    assert.equal(treeNamed('node C:\\pp\\run.js', trees, 'win32'), null)
  })
})

describe('settings', () => {
  const good = { project: { slug: 'tidepool' }, maxAgents: 3, lanes: 'single' }
  it('name every mistake at once, in words', () => {
    assert.deepEqual(configProblems(good), [])
    const steps = [
      { id: 'Lint', kind: 'lint', command: 'pnpm lint' }, { id: 'e2e', kind: 'e2e', command: ['x', '{fiel}'], needs: ['gone'], shell: true },
      { id: 'e2e', kind: 'static' },
    ]
    const said = configProblems({ ...good, lanes: 'many', verify: { repeat: 5, steps } }).join('\n')
    for (const words of [/lanes takes/, /no setting "repeat"/, /lower-case-with-hyphens/, /kind must be one of/, /never one line for a shell/, /unknown \{fiel\}/, /no setting "shell"/, /needs tests/, /needs a command/])
      assert.match(said, words)
  })
  it('refuse what would pass without a check, or wait for ever', () => {
    const step = (id, more) => ({ id, kind: 'custom', command: ['x'], ...more })
    const said = (steps, verify = {}, parts = []) => configProblems({ ...good, verify: { steps, ...verify } }, parts).join('\n')
    for (const repeats of [0, '3', { least: 0 }, { least: 6 }, { minutes: 0 }, { often: 3 }]) assert.match(said([], { repeats }), /verify\.repeats takes least, most .* and minutes/)
    for (const repeats of [1, { least: 2 }, { least: 3, most: 3, minutes: 0.5 }]) assert.equal(said([], { repeats }), '')
    assert.match(said([], { proofRuns: 0 }), /verify\.proofRuns/)
    assert.match(said([step('a', { needs: ['gone'] })]), /"gone", which is no step/)
    assert.match(said([step('a', { needs: ['b'] }), step('b', { needs: ['a'] })]), /\(a\): needs "b", which does not run before it/)
    assert.match(said([step('a', { command: undefined, scoped: ['x', '{file}'] })]), /--checkpoint and --full need a command/)
    assert.match(said([], { notChecked: [{ files: ['x/**'] }] }), /notChecked\[0\] needs files \(patterns\) and why/)
    assert.match(said([], { sliceTests: 'all' }), /sliceTests takes own or reached/)
    assert.match(said([], { checkpointEvery: -1 }), /checkpointEvery must be a whole number from 0/)
    assert.match(said([], { proofRuns: { slices: 5 } }), /proofRuns takes a whole number from 1 for slice and for milestone/)
    assert.match(said([], { quiet: { cpu: 5 } }), /verify\.quiet\.cpu is no setting/)
    assert.match(said([step('a', { repeats: 3 })]), /only own-tests and e2e-own steps have repeats/)
    assert.match(said([{ id: 'a', kind: 'own-tests', scoped: ['x'], tests: ['x'], repeats: 0 }]), /repeats takes a whole number from 1, or true/)
    for (const filesRead of ['on \\d+ files', 'on (', 3]) assert.match(said([step('a', { filesRead })]), /filesRead takes a pattern with one group/)
    assert.equal(said([step('a', { filesRead: 'on (\\d+) files' })]), '')
    for (const more of [{ cheap: true }, { lock: false }, { group: 'g' }]) assert.match(said([step('a', { quiet: true, ...more })]), /nothing beside it/)
    assert.equal(said([step('a', { quiet: true })], { checkpointEvery: 0, proofRuns: 20 }), '')
    assert.match(configProblems({ ...good, design: { pictureLimitMB: 0 } }).join(), /design takes record/)
    assert.deepEqual(configProblems({ ...good, design: { record: null, pictureLimitMB: 10 } }), [])
    const forSome = (systems) => said([{ id: 'a', kind: 'static', command: ['x'], systems }])
    for (const wrong of [[], ['win32'], 'linux']) assert.match(forSome(wrong), /systems takes windows, linux, macos/)
    assert.equal(forSome(['windows', 'macos']), '')
  })
  it('put a step into the runs of its kind, and those of an older project into the checkpoint too', () => {
    const modesOf = (step, verify = {}) => withDefaults({ ...good, verify: { ...verify, steps: [{ id: 'a', command: ['x'], tests: ['x'], ...step }] } }).verify.steps[0].modes.join()
    assert.equal(modesOf({ kind: 'e2e', scoped: ['x', '{test}'] }), 'check,checkpoint,full', 'the older tests of what changed, when nothing is set')
    assert.equal(modesOf({ kind: 'e2e', scoped: ['x', '{test}'] }, { sliceTests: 'own' }), 'checkpoint,full')
    assert.equal(modesOf({ kind: 'e2e' }), 'checkpoint,full', 'a slice would run all of them')
    for (const sliceTests of ['own', 'reached']) assert.equal(modesOf({ kind: 'own-tests' }, { sliceTests }), 'own,check')
    assert.equal(modesOf({ kind: 'unit', modes: ['check', 'full'] }), 'check,checkpoint,full')
    assert.equal(modesOf({ kind: 'custom', modes: ['full'] }), 'full', 'for the milestone alone')
  })
  it('count one number of proof runs for a slice and a milestone, and repeat every new test', () => {
    const of = (verify) => withDefaults({ ...good, verify }).verify
    assert.deepEqual(of({}).proofRuns, { slice: 5, milestone: 20 })
    assert.deepEqual(of({ proofRuns: 8 }).proofRuns, { slice: 8, milestone: 8 })
    assert.deepEqual(of({ proofRuns: { milestone: 30 } }).proofRuns, { slice: 5, milestone: 30 })
    const repeats = (step, verify = {}) => of({ ...verify, steps: [{ id: 'a', scoped: ['x'], tests: ['x'], ...step }] }).steps[0].repeats
    for (const kind of ['e2e-own', 'own-tests']) {
      assert.deepEqual(repeats({ kind }), { least: 3, most: 5, minutes: 10 }, kind)
      assert.deepEqual(repeats({ kind }, { repeats: { most: 9 } }), { least: 3, most: 9, minutes: 10 }, kind)
      assert.deepEqual(repeats({ kind }, { repeats: 4 }), { least: 4, most: 4 }, 'one number counts for both')
      assert.deepEqual(repeats({ kind, repeats: 2 }), { least: 2, most: 2 }, 'a step that says a number of its own')
    }
    assert.deepEqual(repeats({ kind: 'unit', command: ['x'] }), { least: 1, most: 1 }, 'older tests run once')
  })
  it('in the examples of README.md are sound, however many a project has kept', () => {
    const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
    const parts = [...readme.matchAll(/^```json\r?\n(\{\r?\n[\s\S]*?\n\})\r?\n```/gm)].map((m, i) => ({ file: `example-${i + 1}.json`, data: JSON.parse(m[1]) }))
      .filter(({ data }) => data.steps) // the others are for CI
    // Those of one kind of project may use the same step ids, so each is judged alone. A need may be met in the one before.
    for (const [i, part] of parts.entries()) {
      const alone = configProblems(good, [part])
      if (alone.length) assert.deepEqual(configProblems(good, [parts[i - 1], part]), [], part.file)
      const { steps } = withDefaults(good, [part]).verify
      if (steps.some((s) => ['unit', 'related-unit'].includes(s.kind))) assert.ok(steps.some((s) => s.ownOnly), `${part.file}: no slice would run its own tests`)
      // Rust has its tests inside the sources, and README.md says so.
      for (const s of steps.filter((s) => ['unit', 'related-unit'].includes(s.kind) && s.command[0] !== 'cargo')) assert.ok(s.tests && s.scoped, `${part.file}: ${s.id} would run whole in a slice`)
    }
  })
  it('of the parts join into one, and an id used twice names both files', () => {
    const part = (name, more) => ({ file: `research/delivery/steps/${name}.json`, data: { module: name, steps: [{ id: name, kind: 'static', command: ['x'] }], ...more } })
    const parts = [part('app', { ports: ['WEB_PORT'], sharedCode: ['app/shell/**'], imports: { code: ['app/**'] } }), part('api', { imports: { code: ['api/**'] } })]
    const { verify, worktrees } = withDefaults(good, parts)
    assert.deepEqual([verify.steps.map((s) => s.id), verify.sharedCode, verify.imports.length, worktrees.ports], [['app', 'api'], ['app/shell/**'], 2, ['WEB_PORT']])
    assert.deepEqual(configProblems(good, parts), [])
    const twice = { file: 'research/delivery/steps/other.json', data: { steps: [{ id: 'app', kind: 'static', command: ['x'] }] } }
    assert.match(configProblems(good, [...parts, twice]).join(), /"app" is used twice, in research\/delivery\/steps\/app\.json and in research\/delivery\/steps\/other\.json/)
  })
  it('fill in what is not given, and give each lane its own ports', () => {
    const { verify, worktrees } = withDefaults({ ...good, worktrees: { ports: ['WEB_PORT', 'API_PORT'], portBase: 30_000 }, verify: { lock: { lookSeconds: 3 } } })
    assert.deepEqual([verify.sliceTests, verify.checkpointEvery], ['reached', 0], 'the tests of what changed, and no whole run between slices')
    assert.deepEqual(verify.lock, { lookSeconds: 3, goneAfterSeconds: 300 })
    assert.equal(verify.records.includes('research/PROGRESS.md'), true)
    assert.equal(matcher(verify.records)('research/plan/slices.json'), false, 'tests may read the plan')
    assert.deepEqual(lanePorts(worktrees, 2), { WEB_PORT: 30_200, API_PORT: 30_201 })
  })
})

describe('the tests that a step runs', () => {
  const of = (steps, ...paths) => runByNone(paths.map((path) => ({ path })), withDefaults({ project: { name: 'T', slug: 't' }, verify: { steps: steps.map((s) => ({ id: 'a', kind: 'static', ...s })) } }).verify)
  it('are its tests, and the patterns and folders its command names', () => {
    const [web, tool, py] = ['shared/x/a.test.ts', 'tools/deep/b.test.mjs', 'api/tests/guards/test_layout.py']
    assert.deepEqual(of([], web, 'shared/x/a.ts', 'docs/attest.ts'), [web])
    assert.deepEqual(of([{ inputs: ['**'], command: ['pnpm', '-C', 'shared', 'lint'] }], web), [web], 'reading a test is not running it')
    assert.deepEqual(of([{ kind: 'unit', tests: ['shared/**/*.test.ts'], command: ['x'] }], web, tool), [tool])
    assert.deepEqual(of([{ command: ['node', '--test', 'tools/**/*.test.mjs'] }, { cwd: 'api', command: ['pytest', '--junitxml={report}', './tests/guards'] }], tool, py), [])
    assert.deepEqual(of([{ command: ['node', '--test', 'tools/*.test.mjs'] }], tool), [tool])
  })
  it('are all that it reads when it is a step of tests and names none', () => {
    assert.deepEqual(of([{ kind: 'unit', inputs: ['shared/**'], command: ['pnpm', 'test', '{"a*"}'] }], 'shared/x/a.test.ts', 'pay/pay_test.go'), ['pay/pay_test.go'])
    assert.deepEqual(of([{ kind: 'unit', cwd: 'pay', command: ['go', 'test', './...'] }], 'pay/pay_test.go', 'web/a.test.ts'), ['web/a.test.ts'])
  })
  it('are none when it is a check of our own that names neither: one of these would hide every test that nobody runs', () => {
    const [test] = ['shared/x/a.test.ts']
    for (const kind of ['custom', 'docker', 'parity']) {
      const own = { kind, command: ['node', 'tools/check-records.mjs'] }
      assert.deepEqual(of([own], test), [test], kind)
      assert.deepEqual(of([{ ...own, inputs: ['shared/**'] }], test), [], kind)
    }
  })
  it('are those its command names, and not all it reads beside them', () => {
    const step = { kind: 'custom', inputs: ['tools/**'], command: ['node', '--test', 'tools/*.test.mjs'] }
    assert.deepEqual(of([step], 'tools/a.test.mjs', 'tools/page/b.test.js'), ['tools/page/b.test.js'])
  })
  it('do not count when no milestone runs them: a slice would be the last to see them', () => {
    const own = { kind: 'own-tests', tests: ['web/**/*.test.ts'], scoped: ['x', '{test}'] }
    assert.deepEqual(of([own], 'web/a.test.ts'), ['web/a.test.ts'])
    assert.deepEqual(of([own, { id: 'all', kind: 'unit', tests: ['web/**/*.test.ts'], command: ['x'] }], 'web/a.test.ts'), [])
    assert.deepEqual(of([{ kind: 'unit', tests: ['web/**'], command: ['x'], off: 'D04' }], 'web/a.test.ts'), [], 'the owner took it out')
  })
})

describe('the plan of a step', () => {
  const step = { id: 'audit', kind: 'scan', program: 'trivy', ifMissing: 'note', command: ['node', 'x.mjs', '--', 'trivy'], argsIf: { 'scan.yaml': ['--config', '{root}/scan.yaml'] } }
  const texts = { 'api/libs/db/src/db/store.py': '', 'api/tests/test_store.py': 'from db.store import x\n' }
  const { verify } = withDefaults({ project: { slug: 'x' }, maxAgents: 1, lanes: 'single', verify: { steps: [step], imports: { code: ['api/**'], pythonRoots: ['api/libs/*/src'] } } })
  const plan = (has, mode = 'check') =>
    planStep(verify.steps[0], { config: { verify }, mode, root: '/p', logs: '/l', changed: [{ path: 'a' }], named: [], exists: (p) => has.includes(p), hasProgram: (p) => has.includes(p) })
  it('adds words for a file that is there, and tells of a program that is not', () => {
    assert.deepEqual(plan(['trivy']).commands, [['node', 'x.mjs', '--', 'trivy']])
    assert.deepEqual(plan(['trivy', 'scan.yaml']).commands[0].slice(-2), ['--config', '/p/scan.yaml'])
    assert.equal(plan([]).notInstalled, 'trivy')
    assert.deepEqual([plan([], 'full').run, plan([], 'full').notInstalled], [true, 'trivy'], 'a milestone needs it')
  })
  it('runs a list of tests that is too long for one command in parts, and never the whole suite instead', () => {
    const tests = Array.from({ length: 1000 }, (_, i) => `web/tests/${'a-long-name-'.repeat(9)}${i}.test.ts`)
    const step = { id: 'unit', kind: 'related-unit', command: ['all'], scoped: ['some', '{test}'], coverageArgs: ['--cover={source}'], tests: ['web/tests/**'], sources: ['web/src/**'] }
    const { verify } = withDefaults({ project: { slug: 'x' }, verify: { steps: [step] } })
    const paths = new Set([...tests, 'web/src/a.ts'])
    const ctx = { config: { verify }, mode: 'check', root: '/p', logs: '/l', changed: [...paths].map((path) => ({ path })), named: [], paths, exists: () => true, hasProgram: () => true }
    const got = planStep(verify.steps[0], { ...ctx, selector: makeSelector({ config: { verify }, paths, read: () => '' }) })
    assert.ok(got.inParts && got.commands.length > 1)
    assert.ok(got.commands.every((c) => c[0] === 'some' && c.at(-1) === '--cover=web/src/a.ts' && lineLength(c) <= 100_000))
    assert.deepEqual(got.commands.flatMap((c) => c.slice(1, -1)).sort(), [...tests].sort())
  })
  it('measures with all tests at once where the form for single tests judges by itself: a few of them would miss the limit', () => {
    const paths = new Set(['src/a.js', 'test/a.test.js', 'test/b.test.js', 'package.json'])
    const fixed = (coverageArgs) => {
      const step = { id: 'unit', kind: 'related-unit', command: ['all'], scoped: ['some', '{test}'], coverageArgs, tests: ['test/**'], sources: ['src/**'], wholeWhen: ['package.json'] }
      const { verify } = withDefaults({ project: { slug: 'x' }, verify: { steps: [step] } })
      const ctx = { config: { verify }, mode: 'full', root: '/p', logs: '/l', changed: [...paths].map((path) => ({ path })), named: [], fresh: [], paths, exists: () => true, hasProgram: () => true, measured: () => new Set(['src/a.js']) }
      const before = { ok: false, handed: 'all', gate: 'missing', failedFiles: ['test/a.test.js'], settings: settingsId(verify.steps[0]) }
      return planFix(verify.steps[0], { ...ctx, selector: makeSelector({ config: { verify }, paths, read: () => '' }) }, before, [{ path: 'package.json' }])
    }
    assert.deepEqual((({ commands, gate }) => [commands, gate])(fixed([])), [[['all']], 'judged'])
    assert.deepEqual((({ commands, gate }) => [commands, gate])(fixed(['--cover={source}'])), [[['some', 'test/a.test.js']], 'missing'])
  })
  it('names the languages without a rule set, not the folders a scan leaves out on purpose', () => {
    const steps = [
      { id: 'rules', kind: 'scan', files: ['**/*.{ts,kt,mjs}', '!research/**'], command: ['s', '--config={rule}', '.'] },
      { id: 'audit', kind: 'scan', inputs: ['app/uv.lock'], command: ['t'] },
    ]
    const least = { project: { slug: 'x' }, maxAgents: 1, lanes: 'single' }
    const base = { ...least, scan: { semgrepRules: ['all'] }, verify: { steps, records: [], notChecked: [{ files: ['docs/**'], why: 'documents' }] } }
    const paths = ['src/a.ts', 'src/b.kt', 'research/tool.mjs', 'app/uv.lock', 'other/uv.lock', 'docs/a.py']
    const left = (...scans) => unscanned(paths, withDefaults(base, scans.map((scan) => ({ file: 'x.json', data: { scan } }))).verify)
    assert.deepEqual(left(), ['*.kt', '*.ts', 'other/uv.lock'])
    assert.deepEqual(left({ semgrepRules: ['ts'], files: ['**/*.ts'] }), ['*.kt', 'other/uv.lock'])
    const decided = (verify) => unscanned(paths, withDefaults({ ...base, verify: { ...base.verify, ...verify } }).verify)
    assert.deepEqual(decided({ notScanned: [{ files: ['**/*.kt', 'other/uv.lock'], why: 'no rules for it' }] }), ['*.ts'])
    assert.deepEqual(decided({ steps: [{ ...steps[0], off: 'D04' }, steps[1]] }), ['other/uv.lock'], 'the owner took the scanner out')
    const excuse = (notScanned) => configProblems({ ...least, verify: { notScanned } }).join()
    assert.equal(excuse([{ files: ['**/*.kt'], why: 'no rules' }]), '')
    assert.match(excuse([{ files: ['**/*.kt'] }]), /notScanned\[0\] needs files \(patterns\) and why/)
    const wrong = (scan, part) => configProblems({ ...least, scan }, part ? [{ file: 'x.json', data: { scan: part } }] : []).join()
    assert.equal(wrong({ semgrepRules: ['all'] }), '')
    assert.match(wrong({ files: ['**/*.go'] }), /scan needs semgrepRules/)
    assert.match(wrong(undefined, { semgrepRules: ['go'] }), /x\.json: scan needs files, the languages/)
  })
  it('knows the main flows by patterns, and the pattern that is there for no file', () => {
    const paths = ['web/e2e/words.spec.ts', 'web/e2e/sign-in.spec.ts', 'web/e2e/a11y.spec.ts']
    assert.deepEqual(mainFlowsOf(['web/e2e/{words,sign-in}.spec.ts', 'web/e2e/pay*.spec.ts'], paths), { flows: paths.slice(0, 2), missing: ['web/e2e/pay*.spec.ts'] })
    assert.deepEqual(mainFlowsOf(['web/e2e/*.spec.ts', '!web/e2e/a11y.spec.ts'], paths), { flows: paths.slice(0, 2), missing: [] })
  })
  it('finds the tests of a package whose folder is given as a pattern', () => {
    const { related } = makeSelector({ config: { verify }, paths: new Set(Object.keys(texts)), read: (p) => texts[p] })
    assert.deepEqual([...related({ tests: ['api/tests/test_*.py'] }, [{ path: 'api/libs/db/src/db/store.py' }]).tests.keys()], ['api/tests/test_store.py'])
  })
})

describe('the older tests of a changed file', () => {
  const tests = ['a', 'b', 'c', 'd'].map((n) => `web/tests/${n}.test.ts`)
  const texts = {
    'web/src/day.ts': '', 'web/src/list.ts': "import './day'\n", 'web/src/alone.ts': "import empty from '../empty.json'\n", 'web/styles.css': '',
    'web/words.json': '{}', 'web/empty.json': '{}',
    ...Object.fromEntries(tests.map((t) => [t, "import '../src/list'\n"])), [tests[0]]: "import '../src/day'\nimport '../src/list'\n",
    [tests[3]]: "import '../src/list'\nimport words from '../words.json'\n",
  }
  const verify = (more) => withDefaults({ project: { slug: 'x' }, verify: { hubLimit: 3, imports: { code: ['web/**/*.ts'] }, ...more } }).verify
  const step = { id: 'unit', tests: ['web/tests/*.test.ts'] }
  const related = (paths, more, options) => {
    const got = makeSelector({ config: { verify: verify(more) }, paths: new Set(Object.keys(texts)), read: (p) => texts[p] }).related(step, paths.map((path) => ({ path })), options)
    return { ...got, tests: [...got.tests.keys()] }
  }
  it('are those that use it themselves when very many reach it, and none when those are too many as well', () => {
    const day = related(['web/src/day.ts'])
    assert.deepEqual([day.tests, day.hubs], [[tests[0]], ['web/src/day.ts']])
    const list = related(['web/src/list.ts'])
    assert.deepEqual([list.tests, list.hubs], [[], ['web/src/list.ts']], 'four tests name it, and the limit is three')
    assert.deepEqual(related(['web/src/day.ts'], {}, { everyUser: true }).tests, tests, 'a milestone takes them all')
  })
  it('are known or not: no import and no area leads from some files to a test', () => {
    const got = related(['web/src/alone.ts', 'web/styles.css'])
    assert.deepEqual([got.tests, got.unmapped, got.placeless], [[], ['web/src/alone.ts', 'web/styles.css'], ['web/styles.css']])
    const areas = [{ code: 'web/styles.css', tests: ['web/tests/b.test.ts'] }]
    assert.deepEqual(related(['web/styles.css'], { areas }).tests, [tests[1]])
    assert.deepEqual([related(['web/words.json']).tests, related(['web/empty.json']).placeless], [[tests[3]], []], 'code imports them, so it is known who uses them')
  })
})

describe('a folder of a test', () => {
  it('is deleted also when a process holds it for a moment longer', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'delivery held-'))
    // On Windows nobody can delete the folder that a process works in. Elsewhere this passes at once.
    const holder = spawn(process.execPath, ['-e', 'console.log(1); setTimeout(() => {}, 1000)'], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
    await once(holder.stdout, 'data')
    removeFolder(dir)
    assert.equal(existsSync(dir), false)
  })
})

describe('the commit a slice began at', () => {
  const at = (cwd, more) => findBase({ slice: 'S-002', defaultBranch: 'main', cwd, ...more })
  it('is the last commit in the shared tree, also on a branch of its own: what earlier slices committed is not this slice', (t) => {
    const repo = makeRepo({ config: {} })
    t.after(() => repo.remove())
    repo.git('switch', '-q', '-c', 'setup/agents')
    repo.write('one.txt', 'the slice before\n')
    const before = repo.commit('S-001')
    assert.deepEqual(at(repo.root), { base: before, from: 'HEAD (the work is not committed yet)' })
    repo.write('research/delivery/briefs/S-002.md', `# Brief\n\nBase commit: \`${before}\`.\n`)
    repo.write('two.txt', 'committed too early\n')
    repo.commit('S-002, half of it')
    assert.deepEqual(at(repo.root), { base: before, from: 'briefs/S-002.md' })
  })
  it('is where the branch left the default branch in a linked worktree, whose brief lies in the main tree', (t) => {
    const repo = makeRepo({ config: {} })
    t.after(() => repo.remove())
    const fork = repo.git('rev-parse', 'HEAD')
    repo.git('worktree', 'add', '-q', '-b', 'slice/s-002', '.claude/worktrees/S-002')
    const lane = join(repo.root, '.claude/worktrees/S-002')
    writeFileSync(join(lane, 'two.txt'), 'the lane\n')
    for (const args of [['add', '-A'], ['commit', '-q', '-m', 'S-002']]) spawnSync('git', args, { cwd: lane })
    assert.deepEqual(at(lane), { base: fork, from: 'where slice/s-002 left main' })
  })
})
