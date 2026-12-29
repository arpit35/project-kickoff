import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { joinParts, jobsOf, readConfig, touches } from './ci-config.mjs'
import { UsageError } from './shared.mjs'
import { deliveryTool, ownDelivery, ownSettings, tempRepo } from './testing.mjs'

const general = { runner: 'linux-runner', timeoutMinutes: 15, versions: { node: '26' }, runsEverything: [] }
const delivery = {
  verify: { coverage: 80, notChecked: [{ files: ['docs/**'], why: 'read by people' }] },
  scan: { semgrepRules: ['p/x'] },
}
const check = {
  name: 'Tests',
  folder: 'app',
  exists: 'app/x',
  changes: ['app/**'],
  toolchain: 'none',
  run: ['make test'],
}
const { config } = joinParts(general, {}, delivery)
const everything = () => true

describe('the settings', () => {
  it('of this repository are valid', () => {
    assert.deepEqual(ownSettings().problems, [])
  })

  it('are joined from the general ones, the parts of the project, and what verify.mjs uses too', () => {
    const app = { versions: { uv: '1' }, checks: [{ ...check, toolchain: 'python', run: ['test {coverage}'] }] }
    const stack = { exists: 'compose.yaml', changes: ['compose.yaml'], profiles: ['core'] }
    const joined = joinParts(general, { 'a.ci.json': app, 'b.ci.json': { stack } }, delivery)
    assert.deepEqual(joined.problems, [])
    assert.deepEqual(joined.config.versions, { node: '26', uv: '1' })
    assert.deepEqual([joined.config.checks[0].name, joined.config.stack], ['Tests', stack])
    assert.deepEqual(
      [joined.config.coverage, joined.config.rules, joined.config.notChecked],
      [80, ['p/x'], ['docs/**']],
    )
  })

  it('scan with the rule sets of every part, each once, as verify.mjs does with the settings of this repository', async () => {
    const steps = {
      'a.json': { scan: { semgrepRules: ['p/y', 'p/x'], files: ['**/*.y'] } },
      'b.json': { scan: { semgrepRules: ['p/y'] } },
    }
    assert.deepEqual(joinParts(general, {}, delivery, steps).config.rules, ['p/x', 'p/y'])
    assert.deepEqual(joinParts(general, {}).config.rules, ['p/default'], 'a scan without rules would find nothing')
    const { withDefaults } = await deliveryTool('lib/config.mjs')
    const own = ownDelivery()
    const { scan } = withDefaults(
      own.delivery,
      Object.values(own.steps).map((data) => ({ data })),
    )
    assert.deepEqual(ownSettings().config.rules, scan.semgrepRules.length ? scan.semgrepRules : ['p/default'])
  })

  it('leave the same folders out of a scan as a slice’s own does: it would be red for what CI never reads', () => {
    const { delivery, steps } = ownDelivery()
    const all = [delivery.verify, ...Object.values(steps)].flatMap((part) => part.steps ?? [])
    const scans = all.filter((step) => !step.off && step.command?.some((word) => word.includes('{rule}')))
    for (const { files, command } of scans)
      for (const folder of ownSettings().config.security.skip) {
        assert.ok(files.includes(`!${folder}/**`), `files of the scan: ${folder}`)
        assert.ok(command.includes(`--exclude=${folder}`), `command of the scan: ${folder}`)
      }
  })

  it('excuse the same files as verify.mjs does with the settings of this repository', async () => {
    const { withDefaults } = await deliveryTool('lib/config.mjs')
    const { delivery, steps } = ownDelivery()
    const { verify } = withDefaults(
      delivery,
      Object.values(steps).map((data) => ({ data })),
    )
    assert.deepEqual(
      ownSettings().config.notChecked,
      verify.notChecked.flatMap(({ files }) => files),
    )
  })

  it('excuse what a part of the project adds in its steps file, and refuse an entry that names no files', () => {
    const steps = { 'a.json': { notChecked: [{ files: ['samples/**', '*.svg'], why: 'copied' }] } }
    assert.deepEqual(joinParts(general, {}, delivery, steps).config.notChecked, ['docs/**', 'samples/**', '*.svg'])
    for (const notChecked of [[{ 'docs/**': 'x' }], { 'docs/**': 'x' }]) {
      const { problems } = joinParts(general, {}, { verify: { notChecked } }, { 'a.json': null })
      assert.deepEqual(problems, [
        'research/delivery/delivery.config.json: verify.notChecked[0] needs files, a list of patterns',
      ])
    }
  })

  it('name every mistake at once and the file it is in, because each push to try again costs minutes', () => {
    const bad = { ...check, compares: 'main', toolchain: 'cobol', run: ['make {target}', 'a\nb'] }
    const parts = {
      'a.ci.json': { checks: [bad], check: [] },
      'b.ci.json': { checks: [check] },
      'c.ci.json': { checks: [check] },
    }
    assert.deepEqual(joinParts({ ...general, runner: '' }, parts).problems, [
      '.github/ci.config.json: runner is missing',
      'a.ci.json: there is no setting check',
      'a.ci.json: checks[0] (Tests): run: there is no {target}',
      'a.ci.json: checks[0] (Tests): run: a command is one line',
      'a.ci.json: checks[0] (Tests): toolchain is one of node, python, go, none',
      'a.ci.json: checks[0] (Tests): compares is true or false',
      'c.ci.json: Tests is in b.ci.json too',
    ])
  })

  it('need the coverage that a command asks for', () => {
    const { problems } = joinParts(general, { 'a.ci.json': { checks: [{ ...check, run: ['test {coverage}'] }] } })
    assert.deepEqual(problems, ['research/delivery/delivery.config.json: verify.coverage is missing'])
  })

  it('tie the slow security checks to files, and refuse one that does not exist', () => {
    const problems = (when) => joinParts({ ...general, security: { when } }, {}).problems
    assert.deepEqual(problems({ code: ['src/**'], tools: [] }), [])
    assert.deepEqual(problems({ secrets: ['**'], code: '**' }), [
      '.github/ci.config.json: security.when: there is no secrets, only code, tools, dependencies',
      '.github/ci.config.json: security.when.code must be a list of texts',
    ])
  })

  it('block what verify.mjs blocks, or a finding would first be seen after the push', () => {
    const { delivery, steps } = ownDelivery()
    const all = [delivery.verify, ...Object.values(steps)].flatMap((part) => part?.steps ?? [])
    const commands = all
      .flatMap(({ command, scoped }) => [command, scoped])
      .filter((command) => command?.includes('semgrep'))
    // The option of Semgrep 1 knows these three names. Rules marked HIGH or CRITICAL cannot be asked for, only read in
    // its result, as security.yml does.
    const blocks = ownSettings().config.security.blocks.filter((name) => ['INFO', 'WARNING', 'ERROR'].includes(name))
    for (const command of commands) {
      const asked = command.filter((_, i) => command[i - 1] === '--severity')
      if (asked.length) assert.deepEqual(asked.sort(), [...blocks].sort(), command.join(' '))
    }
  })

  it('hold the commands for the running stack to the same rules', () => {
    const stack = { exists: 'compose.yaml', changes: ['compose.yaml'], profiles: ['core'], after: ['ask {who}'] }
    assert.deepEqual(joinParts(general, { 'a.ci.json': { stack } }).problems, [
      'a.ci.json: stack: after: there is no {who}',
    ])
  })

  it('are read from their files, and refused as a whole when one cannot be read', () => {
    const files = {
      '.github/ci.config.json': JSON.stringify(general),
      'research/delivery/steps/app.ci.json': JSON.stringify({ checks: [check] }),
      'research/delivery/steps/app.json': JSON.stringify({ notChecked: [{ files: ['samples/**'], why: 'copied' }] }),
    }
    const read = readConfig(tempRepo(files))
    assert.deepEqual([read.checks, read.notChecked], [[check], ['**/*.md', 'samples/**']])
    for (const [file, text] of [
      ['.github/ci.config.json', '{'],
      ['.github/ci.config.json', '[]'],
      ['research/delivery/steps/x.ci.json', '{'],
    ]) {
      assert.throws(() => readConfig(tempRepo({ ...files, [file]: text })), UsageError, text)
    }
    assert.throws(() => readConfig('does-not-exist'), /ci\.config\.json is missing/)
    // The version stands in one place: in the root's .nvmrc, once there is one.
    assert.equal(read.versions.node, '26')
    assert.equal(readConfig(tempRepo({ ...files, '.nvmrc': '27.1.0\n' })).versions.node, '27.1.0')
  })
})

describe('the jobs of a check', () => {
  it('are one for each browser and shard, with the commands filled in', () => {
    const jobs = jobsOf(
      { ...check, browsers: ['a', 'b'], shards: 2, run: ['t {browser} {shard} {coverage} ${HOME}'] },
      config,
      everything,
    )
    assert.deepEqual(
      jobs.map((job) => [job.name, job.run[0]]),
      [
        ['Tests (a, 1 of 2)', 't a 1/2 80 ${HOME}'],
        ['Tests (a, 2 of 2)', 't a 2/2 80 ${HOME}'],
        ['Tests (b, 1 of 2)', 't b 1/2 80 ${HOME}'],
        ['Tests (b, 2 of 2)', 't b 2/2 80 ${HOME}'],
      ],
    )
  })

  it('take the general runner and limit unless the check has its own', () => {
    const [plain] = jobsOf(check, config, everything)
    assert.deepEqual([plain.name, plain.runner, plain.timeoutMinutes], ['Tests', 'linux-runner', 15])
    const [own] = jobsOf({ ...check, runner: 'mac', timeoutMinutes: 5 }, config, everything)
    assert.deepEqual([own.runner, own.timeoutMinutes], ['mac', 5])
  })

  it("find the package manager's version in their own folder, or where the settings say, as with one workspace in the root", () => {
    const manifest = (more) => jobsOf({ ...check, ...more }, config, everything)[0].manifest
    assert.deepEqual(
      [manifest({}), manifest({ folder: '.' }), manifest({ manifest: 'package.json' })],
      ['app/package.json', 'package.json', 'package.json'],
    )
  })

  it('have one commit, and the whole history when they compare with an earlier one', () => {
    const history = (more) => jobsOf({ ...check, ...more }, config, everything)[0].history
    assert.deepEqual([history({}), history({ compares: true })], [1, 0])
  })

  it("use the project's own version file once it is there", () => {
    const pinned = { ...check, versionFile: 'app/.nvmrc' }
    const read = (exists) => jobsOf(pinned, config, exists).map((job) => [job.versionFile, job.nodeVersion])[0]
    assert.deepEqual(read(everything), ['app/.nvmrc', ''])
    assert.deepEqual(
      read(() => false),
      ['', '26'],
    )
  })
})

describe('a pattern', () => {
  it('matches a folder with everything in it, hidden files too, and one star inside a folder only', () => {
    assert.ok(touches(['app/.nvmrc'], ['app/**']))
    assert.ok(touches(['app/a/b.ts'], ['app/**']))
    assert.ok(touches(['app/a/b.ts'], ['app/']))
    assert.ok(touches(['x/y/stack.env.example', 'z'], ['**/*.env.example']))
    assert.ok(touches(['any/thing'], ['**']))
    assert.ok(!touches(['application/x'], ['app/**']))
    assert.ok(!touches(['app/a/b.ts'], ['app/*']))
    assert.ok(!touches(['composeXyaml'], ['compose.yaml']))
  })

  it('can name alternatives, one letter, and what it leaves out', () => {
    assert.ok(touches(['app/src/a.tsx'], ['app/{src,tests}/*.ts?']))
    assert.ok(!touches(['app/e2e/a.tsx'], ['app/{src,tests}/*.ts?']))
    assert.ok(!touches(['docs/a.md'], ['**', '!docs/**']))
    assert.ok(touches(['docs/a.md', 'b'], ['**', '!docs/**']))
  })
})
