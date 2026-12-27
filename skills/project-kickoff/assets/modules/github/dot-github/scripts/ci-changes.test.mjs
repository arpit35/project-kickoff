import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'

import { baseOf, changedFiles, lastGreen, main, plan, unread } from './ci-changes.mjs'
import { capture, tempRepo } from './testing.mjs'

const check = (name, more) => ({
  name,
  folder: name,
  exists: `${name}/manifest`,
  changes: [`${name}/**`],
  toolchain: 'none',
  run: ['make'],
  ...more,
})
const config = {
  runner: 'linux-runner',
  timeoutMinutes: 10,
  versions: { node: '26' },
  runsEverything: ['.github/workflows/**'],
  rules: ['p/x'],
  notChecked: ['**/*.md', 'docs/**'],
  checks: [check('app', { shards: 2, alsoOn: ['**', '!research/**'] }), check('api')],
  quick: [{ name: 'rules', exists: 'infra/rules', changes: ['infra/rules'], run: ['lint'] }],
  stack: {
    exists: 'compose.yaml',
    changes: ['compose.yaml', 'infra/**'],
    prepare: ['make env'],
    apps: [
      { service: 'api', exists: 'api/manifest', changes: ['api/**'], url: 'http://127.0.0.1:1' },
      { service: 'web', exists: 'app/manifest', url: 'http://127.0.0.1:2' },
    ],
  },
  images: {
    registry: 'registry.example',
    timeoutMinutes: 20,
    changes: ['.dockerignore'],
    list: [
      { name: 'app', dockerfile: 'docker/app', exists: 'app/manifest', changes: ['app/**'] },
      { name: 'api', dockerfile: 'docker/api', exists: 'api/manifest', changes: ['api/**'] },
    ],
  },
}
const everything = () => true
const names = (list) => list.map((each) => each.name)

describe('what a change runs', () => {
  it('is the checks whose files it touches', () => {
    const { checks, stack, images } = plan(config, ['app/main'], everything)
    assert.deepEqual(names(checks), ['app (1 of 2)', 'app (2 of 2)'])
    assert.equal(stack, false)
    assert.deepEqual(names(images), ['app'])
    assert.equal(plan(config, ['api/main'], everything).stack, true)
    assert.deepEqual(plan(config, ['research/PROGRESS.md'], everything).checks, [])
    assert.deepEqual(names(plan(config, ['.dockerignore'], everything).images), ['app', 'api'])
  })

  it('is nothing of a project that does not exist, whatever changed', () => {
    const { checks, quick, stack, apps, images } = plan(config, null, () => false)
    assert.deepEqual([checks, quick, stack, apps, images], [[], [], false, [], []])
    const onlyApi = plan(config, null, (path) => path.startsWith('api/') || path.startsWith('docker/'))
    assert.deepEqual([names(onlyApi.checks), names(onlyApi.images)], [['api'], ['api']])
  })

  it('is everything when CI itself changed, or when the run is not a diff', () => {
    for (const files of [['.github/workflows/ci.yml'], null]) {
      const { table, stack, images } = plan(config, files, everything)
      assert.ok(table.every(([, runs]) => runs) && stack && images.length === 2)
    }
  })

  it('starts a slow security check when one of its files changed, and one that no file is named for always', () => {
    const tied = { ...config, security: { when: { code: ['**', '!research/**'], tools: ['research/**/*.mjs'] } } }
    assert.deepEqual(plan(tied, ['research/PROGRESS.md'], everything).slow, {
      code: false,
      tools: false,
      dependencies: true,
    })
    assert.deepEqual(plan(tied, ['app/main', 'research/a.mjs'], everything).slow, {
      code: true,
      tools: true,
      dependencies: true,
    })
    assert.deepEqual(plan(tied, null, everything).slow, { code: true, tools: true, dependencies: true })
    assert.deepEqual(
      plan(config, ['x'], everything).slow,
      { code: true, tools: true, dependencies: true },
      'settings without `when`',
    )
  })

  it('says of each check why it does not run', () => {
    const { table } = plan(config, ['api/main', 'research/x'], (path) => path !== 'app/manifest')
    assert.deepEqual(table, [
      ['app', false, 'app/manifest does not exist'],
      ['api', true, ''],
    ])
    assert.equal(plan(config, ['research/x'], everything).table[1][2], 'none of its files changed')
  })

  it('works for a project without a stack or images', () => {
    const without = { ...config, stack: undefined, images: undefined }
    const { stack, images, apps } = plan(without, null, everything)
    assert.deepEqual([stack, images, apps], [false, [], []])
    assert.deepEqual(unread(without, ['app/a'], everything), [])
  })
})

describe('a changed file that no check reads', () => {
  const left = (files, exists = everything, more = {}) => unread({ ...config, ...more }, files, exists)

  it('is named, because its part of the project would be green for ever', () => {
    assert.deepEqual(left(['src/main.rs', 'app/a', 'api/b', 'infra/rules']), ['src/main.rs'])
  })

  it('is also one whose check has gone, for example with a renamed folder', () => {
    assert.deepEqual(
      left(['app/a', 'api/b'], (path) => path !== 'api/manifest'),
      ['api/b'],
    )
  })

  it('is not taken care of by a formatter that looks at everything, nor by a stack that only starts it', () => {
    assert.deepEqual(left(['other/a', 'api/b'], everything, { checks: [check('app', { alsoOn: ['**'] })] }), [
      'other/a',
      'api/b',
    ])
  })

  it('is not one that is gone, a document, or what the security checks read on every push', () => {
    assert.deepEqual(
      left(['gone.rs'], (path) => path !== 'gone.rs'),
      [],
    )
    assert.deepEqual(
      left(['README.md', 'docs/x.png', '.github/renovate.json', 'research/plan/slices.json', 'docker/app']),
      [],
    )
  })
})

describe('the commit that a push is compared with', () => {
  const env = {
    GITHUB_API_URL: 'https://api.example',
    GITHUB_REPOSITORY: 'owner/app',
    GITHUB_REF_NAME: 'main',
    GITHUB_WORKFLOW_REF: 'owner/app/.github/workflows/ci.yml@refs/heads/main',
    GITHUB_TOKEN: 'made-up',
  }
  const answer =
    (body, ok = true) =>
    async () => ({ ok, status: ok ? 200 : 500, json: async () => body })

  it('is that of the last green push, so that what a red one broke is checked until it is green', async () => {
    const asked = []
    const sha = await lastGreen(env, async (url) => {
      asked.push(url)
      return answer({ workflow_runs: [{ head_sha: 'abc' }] })()
    })
    assert.equal(sha, 'abc')
    const url = new URL(asked[0])
    assert.equal(url.pathname, '/repos/owner/app/actions/workflows/ci.yml/runs')
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      branch: 'main',
      event: 'push',
      status: 'success',
      per_page: '1',
    })
  })

  it('is not known without a green push, or when GitHub does not answer', async () => {
    assert.equal(await lastGreen(env, answer({ workflow_runs: [] })), null)
    assert.equal(await lastGreen({}, assert.fail), null)
    const { code } = await capture(() => lastGreen(env, answer({}, false)))
    assert.equal(code, null)
  })
})

describe('the changed files', () => {
  it('are the merge commit against its base for a pull request', () => {
    const calls = []
    const files = changedFiles('pull_request', undefined, (args) => {
      calls.push(args.join(' '))
      return 'a.txt\0folder/b c.txt\0'
    })
    assert.deepEqual(files, ['a.txt', 'folder/b c.txt'])
    assert.deepEqual(calls, ['diff --name-only --no-renames -z HEAD^1 HEAD'])
  })

  it('are unknown for a manual run, and for a push without a green one before it in the same history', () => {
    assert.equal(changedFiles('workflow_dispatch', undefined, assert.fail), null)
    assert.equal(changedFiles('push', null, assert.fail), null)
    const calls = []
    const gone = (args) => (calls.push(args.join(' ')), null)
    assert.equal(changedFiles('push', 'abc', gone), null)
    assert.deepEqual(calls, ['merge-base --is-ancestor abc HEAD'])
  })

  it('stop the run when git cannot tell, instead of skipping every job', () => {
    const runGit = (args) => (args[0] === 'merge-base' ? '' : null)
    assert.throws(() => changedFiles('push', 'abc', runGit), /fetch-depth: 0/)
  })
})

describe('the commit that a check compares with', () => {
  /** A history of these commits, newest first. */
  const git =
    (commits, shallow = false) =>
    (args) => {
      if (args.includes('--is-shallow-repository')) return `${shallow}\n`
      if (args[0] === 'merge-base') return commits.includes(args[2]) ? '' : null
      const wanted = args.at(-1).replace('^{commit}', '')
      const sha = wanted === 'HEAD^1' ? commits[1] : wanted
      return sha ? `${sha}\n` : null
    }

  it('is the last green one of a push, then the one the branch was at, then the parent', () => {
    const history = git(['new', 'parent', 'before', 'green'])
    assert.equal(baseOf('push', 'green', 'before', history), 'green')
    assert.equal(baseOf('push', null, 'before', history), 'before')
    assert.equal(baseOf('push', 'rewritten', 'gone', history), 'parent')
    assert.equal(baseOf('push', null, '0'.repeat(40), history), 'parent', 'a new branch')
    assert.equal(baseOf('workflow_dispatch', undefined, undefined, history), 'parent')
  })

  it('is the branch that a pull request goes into, whatever was pushed before', () => {
    assert.equal(baseOf('pull_request', null, 'before', git(['merge', 'base', 'before'])), 'base')
  })

  it('is none for the very first commit, and an error when the history was not fetched', () => {
    assert.equal(baseOf('push', null, '0'.repeat(40), git(['first'])), 'none')
    assert.throws(() => baseOf('push', null, undefined, git(['newest'], true)), /fetch-depth: 0/)
  })
})

describe('the command', () => {
  const outputs = async (env, changed = 'api/manifest\0') => {
    const root = tempRepo({ 'api/manifest': '', 'compose.yaml': '', 'src/new\u00e9': '', output: '', summary: '' })
    const files = { GITHUB_OUTPUT: join(root, 'output'), GITHUB_STEP_SUMMARY: join(root, 'summary') }
    const runGit = (args) => (args[0] === 'rev-parse' ? 'abc\n' : changed)
    const { code } = await capture(() =>
      main([], { root, config, runGit, green: async () => 'abc', env: { ...files, ...env } }),
    )
    assert.equal(code, 0)
    assert.match(readFileSync(files.GITHUB_STEP_SUMMARY, 'utf8'), /\| api \| (yes|no: none of its files changed) \|/)
    const lines = readFileSync(files.GITHUB_OUTPUT, 'utf8').trim().split('\n')
    return Object.fromEntries(
      lines.map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
    )
  }

  it('writes one line for each output, with the lists as JSON', async () => {
    const written = await outputs({ EVENT_NAME: 'push' })
    assert.deepEqual(names(JSON.parse(written.check_list)), ['api'])
    assert.deepEqual(
      [written.checks, written.stack, written.images, written.image_list],
      ['true', 'true', 'false', '[]'],
    )
    const settings = JSON.parse(written.settings)
    assert.equal(written.base, 'abc')
    assert.equal(settings.stack.apps[0].service, 'api')
    assert.equal(settings.stack.timeoutMinutes, 10)
    assert.deepEqual(
      [settings.stack.after, settings.stack.prepare, settings.quick, settings.security.rules],
      [[], ['make env'], [], ['p/x']],
    )
    assert.equal(written.unread, '""')
    assert.deepEqual(settings.security.when, { code: true, tools: true, dependencies: true })
    assert.deepEqual(settings.images, { timeoutMinutes: 20, registry: 'registry.example' })
  })

  it('hands a sentence about files that nobody checks to the gate, on one line whatever they are called', async () => {
    const written = await outputs({ EVENT_NAME: 'push' }, 'src/new\u00e9\0')
    assert.match(JSON.parse(written.unread), /^No check reads src\/new\u00e9\. .*notChecked/)
  })

  it('publishes only from a push, and only when the owner turned it on', async () => {
    assert.equal((await outputs({ EVENT_NAME: 'push' })).publish, 'false')
    assert.equal((await outputs({ EVENT_NAME: 'push', PUBLISH_IMAGES: 'true' })).publish, 'true')
    assert.equal((await outputs({ EVENT_NAME: 'pull_request', PUBLISH_IMAGES: 'true' })).publish, 'false')
    // Nor while a file is there that nobody checked.
    assert.equal((await outputs({ EVENT_NAME: 'push', PUBLISH_IMAGES: 'true' }, 'src/new\u00e9\0')).publish, 'false')
  })
})
