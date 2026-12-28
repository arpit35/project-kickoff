// A made-up project for the tests of verify.mjs: a web app in web/, a service in api/, a site that is not there yet, and
// a stand-in for every program they would need.
import { makeRepo } from './testing.mjs'

/** A command that calls the stand-in under a name; testing.mjs says what it does. */
export const fake = (name, ...args) => ['node', '{root}/fake.mjs', name, ...args]

export const CONFIG = {
  project: { name: 'Tidepool', slug: 'tidepool' }, maxAgents: 3, lanes: 'single', defaultBranch: 'main',
  verify: {
    sliceTests: 'reached', // verify-kinds.test.mjs has the other setting, and a project without checkpoints
    checkpointEvery: 5, repeats: 3, maxReruns: 2, wideFailure: 2, hubLimit: 3, lock: { lookSeconds: 0.05 },
    records: ['research/**'],
    sharedCode: ['web/src/app/**'],
    mainFlows: ['web/e2e/main.spec.ts'],
    areas: [{ code: 'web/src/features/{area}/**', tests: ['web/e2e/{area}*.spec.ts'] }],
    imports: { code: ['web/**/*.ts', 'api/**/*.py'], aliases: { '@/': 'web/src/' }, pythonRoots: ['api'] },
    steps: [
      { id: 'types', kind: 'static', cwd: 'web', command: fake('types'), inputs: ['web/**'] },
      { id: 'lint', kind: 'static', cwd: 'web', command: fake('lint', '--all'), scoped: fake('lint', '{file}'), files: ['web/**/*.ts'], wholeWhen: ['web/lint.config'], inputs: ['web/**'] },
      { id: 'guards', kind: 'static', command: fake('guards') },
      { id: 'site', kind: 'static', cwd: 'site', command: fake('site') },
      { id: 'build', kind: 'build', cwd: 'web', command: fake('build'), inputs: ['web/src/**'], needs: ['types'] },
      { id: 'own-unit', kind: 'own-tests', repeats: true, cwd: 'web', scoped: fake('own-unit', '{test}', '--report={report}'), tests: ['web/tests/**/*.test.ts'] },
      {
        id: 'unit', kind: 'related-unit', cwd: 'web', command: fake('unit', '--all', '--report={report}'), scoped: fake('unit', 'related', '{file}', '--report={report}'),
        rerun: fake('unit', '{test}', '--report={report}'), coverageArgs: ['--cover={source}', '--limit={coverage}'],
        files: ['web/src/**', 'web/tests/**'], sources: ['web/src/**'], tests: ['web/tests/**/*.test.ts'], inputs: ['web/**'], wholeWhen: ['web/package.json'],
      },
      {
        id: 'api', kind: 'unit', cwd: 'api', command: fake('api', '--report={report}'), rerun: fake('api', '{test}', '--report={report}'),
        tests: ['api/tests/test_*.py'], inputs: ['api/**'],
      },
      { id: 'own-e2e', kind: 'e2e-own', cwd: 'web', scoped: fake('own-e2e', '{testPattern}', '--project={browser}', '--repeat={repeats}'), tests: ['web/e2e/*.spec.ts'], browsers: { slice: ['one'], full: ['one', 'two'] } },
      {
        id: 'e2e', kind: 'e2e', cwd: 'web', command: fake('e2e', '--project={browser}', '--report={report}'), scoped: fake('e2e', '{test}', '--project={browser}', '--report={report}'),
        tests: ['web/e2e/*.spec.ts'], inputs: ['web/**'], browsers: { slice: ['one'], full: ['one', 'two'] },
      },
      { id: 'secrets', kind: 'scan', modes: ['own', 'check', 'full'], command: ['no-such-scanner-here', '{changedDir}'], ifMissing: 'note' },
    ],
  },
}
export const FILES = {
  'web/package.json': '{}\n', 'web/lint.config': 'x\n',
  'web/src/app/shell.ts': "import { list } from '@/features/habits/list'\n",
  'web/src/features/habits/list.ts': "import { day } from '../../lib/day'\nexport const list = day\n",
  'web/src/features/team/team.ts': 'export const team = 1\n',
  'web/src/lib/day.ts': 'export const day = 1\n',
  'web/tests/day.test.ts': "import { day } from '@/lib/day'\n", 'web/tests/team.test.ts': "import { team } from '@/features/team/team'\n",
  'web/e2e/habits.spec.ts': 'x\n', 'web/e2e/habits-edit.spec.ts': 'x\n', 'web/e2e/team.spec.ts': 'x\n', 'web/e2e/main.spec.ts': 'x\n',
  'api/app.py': 'x = 1\n', 'api/tests/test_app.py': 'import app\n', 'api/tests/test_other.py': 'x\n',
}

export const names = (calls) => calls.map((c) => c.name)
export const argsOf = (calls, name) => calls.filter((c) => c.name === name).map((c) => c.args)

/** A repository for one test, removed after it, with a clean tree and a slice to work on. `change(verify, steps)` fits its settings. */
export function sampleProject(t, change = () => {}) {
  const config = structuredClone(CONFIG)
  change(config.verify, Object.fromEntries(config.verify.steps.map((s) => [s.id, s])))
  const repo = makeRepo({ files: FILES, config })
  t.after(() => repo.remove())
  const slice = 'S-001'
  return {
    repo, slice,
    verify: (...args) => repo.run('verify', ['--slice', slice, ...args]),
    verifyWith: (more, ...args) => repo.run('verify', ['--slice', slice, ...args], { more }),
    summary: (mode) => JSON.parse(repo.read(`research/delivery/logs/${slice}/summary-${mode}.json`)),
  }
}

/** Tests with a repository each can run side by side; more at once than this only makes a busy computer slower. */
export const TOGETHER = { concurrency: 4 }
