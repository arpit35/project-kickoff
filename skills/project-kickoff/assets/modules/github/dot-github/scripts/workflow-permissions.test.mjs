import assert from 'node:assert/strict'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { writeFileSync } from 'node:fs'

import { UsageError } from './shared.mjs'
import { capture, ownWorkflows, SHA, tempRepo } from './testing.mjs'
import { checkWorkflow, main } from './workflow-permissions.mjs'
import { parseYaml } from './workflow-yaml.mjs'

const CHECKOUT = [
  `      - uses: actions/checkout@${SHA} # v7.0.1`,
  '        with:',
  '          persist-credentials: false',
]

/** A workflow with one job whose permissions and steps are given. */
const workflow = ({ top = 'permissions: {}', permissions = ['contents: read'], steps = [] } = {}) =>
  [
    'name: Fixture',
    'on:',
    '  push:',
    top,
    'jobs:',
    '  build:',
    '    runs-on: ubuntu-latest',
    '    timeout-minutes: 5',
    ...(permissions ? ['    permissions:', ...permissions.map((p) => `      ${p}`)] : []),
    '    steps:',
    ...CHECKOUT,
    ...steps,
  ].join('\n')

const messages = (text, load) => checkWorkflow(parseYaml(text), load).map((f) => f.message)

describe('a write permission', () => {
  it('fails when no step uses it (a job holding packages: write to run tests)', () => {
    const text = workflow({
      permissions: ['contents: read', 'packages: write'],
      steps: ['      - run: pnpm test'],
    })
    assert.deepEqual(messages(text), ['holds packages: write but nothing in it uses packages'])
  })

  it('passes when the job uses it: cosign signing with an OIDC token and a registry push', () => {
    const text = workflow({
      permissions: ['contents: read', 'packages: write', 'id-token: write'],
      steps: [
        '      - run: |',
        '          docker push "$IMAGE"',
        '          cosign sign --yes "$IMAGE"',
      ],
    })
    assert.deepEqual(messages(text), [])
  })

  it('fails on a write scope no rule knows, so a new kind of write is reviewed once', () => {
    const text = workflow({ permissions: ['checks: write'], steps: ['      - run: echo hi'] })
    assert.deepEqual(messages(text), [
      'holds checks: write, and no rule in USES says how it is used',
    ])
  })

  it('does not count a step name or a comment as a use', () => {
    const text = workflow({
      permissions: ['issues: write'],
      steps: [
        '      - name: gh issue create when it fails # gh issue comment',
        '        run: echo no',
      ],
    })
    assert.deepEqual(messages(text), ['holds issues: write but nothing in it uses issues'])
  })
})

describe('permissions', () => {
  it('fail when the workflow level grants anything, or is missing', () => {
    assert.deepEqual(messages(workflow({ top: 'permissions:\n  contents: read' })), [
      'workflow-level permissions must be {}: grant each job its own',
    ])
    assert.deepEqual(messages(workflow({ top: '' })), [
      'no workflow-level permissions: set `permissions: {}`',
    ])
  })

  it('fail on write-all, read-all, unknown scopes and bad values', () => {
    assert.match(messages(workflow({ top: 'permissions: write-all' }))[0], /grants every scope/)
    assert.deepEqual(messages(workflow({ permissions: ['content: read'] })), [
      'unknown permission scope "content"',
    ])
    assert.deepEqual(messages(workflow({ permissions: ['contents: admin'] })), [
      'contents: "admin" is not read, write or none',
    ])
  })

  it('fail when a job declares none', () => {
    assert.deepEqual(messages(workflow({ permissions: null })), ['declares no permissions'])
  })

  it('may be inherited by the jobs of a workflow that only runs through workflow_call', () => {
    const text = [
      'on:',
      '  workflow_call:',
      'jobs:',
      '  build:',
      '    runs-on: ubuntu-latest',
      '    timeout-minutes: 5',
      '    steps:',
      '      - run: echo hi',
    ].join('\n')
    assert.deepEqual(messages(text), [])
  })
})

describe('a job that calls a local reusable workflow', () => {
  const callee = (permissions) =>
    parseYaml(
      [
        'on:',
        '  workflow_call:',
        'jobs:',
        '  publish:',
        '    runs-on: ubuntu-latest',
        '    timeout-minutes: 5',
        ...(permissions ? ['    permissions:', ...permissions.map((p) => `      ${p}`)] : []),
        '    steps:',
        '      - run: cosign sign --yes "$IMAGE"',
      ].join('\n'),
    )
  const caller = (permissions) =>
    [
      'on:',
      '  push:',
      'permissions: {}',
      'jobs:',
      '  images:',
      '    uses: ./.github/workflows/images.yml',
      '    permissions:',
      ...permissions.map((p) => `      ${p}`),
    ].join('\n')

  it('is checked against what the called workflow does', () => {
    const load = () => callee(null)
    assert.deepEqual(messages(caller(['contents: read', 'id-token: write']), load), [])
    assert.deepEqual(messages(caller(['contents: read', 'pages: write']), load), [
      'holds pages: write but nothing in it uses pages',
    ])
  })

  it('fails when the callee asks for more than the caller grants', () => {
    const load = () => callee(['contents: read', 'id-token: write'])
    assert.deepEqual(messages(caller(['contents: read']), load), [
      './.github/workflows/images.yml job publish asks for id-token: write, more than this job grants',
    ])
  })

  it('fails when the callee is missing or is not a reusable workflow', () => {
    assert.deepEqual(
      messages(caller(['contents: read']), () => null),
      ['calls ./.github/workflows/images.yml, which does not exist or cannot be read'],
    )
    const notReusable = () => parseYaml('on:\n  push:\njobs: {}\n')
    assert.deepEqual(messages(caller(['contents: read']), notReusable), [
      'calls ./.github/workflows/images.yml, which is not triggered by workflow_call',
    ])
  })

  it('fails on secrets: inherit', () => {
    const text = `${caller(['contents: read'])}\n    secrets: inherit`
    assert.deepEqual(
      messages(text, () => callee(null)),
      ['secrets: inherit hands every secret to the callee'],
    )
  })
})

describe('hardening', () => {
  it('fails a pull_request_target trigger', () => {
    const text = workflow().replace('  push:', '  pull_request_target:')
    assert.match(messages(text)[0], /pull_request_target/)
  })

  it('fails a job with rights or secrets that runs what an earlier, unprivileged run brought (workflow_run)', () => {
    const after = (options) => messages(workflow(options).replace('  push:', '  workflow_run:'))
    const checkout = ['          ref: ${{ github.event.workflow_run.head_sha }}']
    const download = ['      - run: gh run download "$ID" && sh ./made-there.sh']
    const issues = ['      - run: gh issue comment 1']
    assert.match(after({ permissions: ['issues: write'], steps: [...checkout, ...issues] })[0], /workflow_run/)
    assert.match(after({ permissions: ['issues: write'], steps: [...download, ...issues] })[0], /workflow_run/)
    const secret = ['      - run: deploy', '        env:', '          KEY: ${{ secrets.DEPLOY_KEY }}']
    assert.match(after({ steps: [...download, ...secret] })[0], /workflow_run/)
    // Without rights there is nothing to take, and without foreign code nobody to take it.
    assert.deepEqual(after({ steps: checkout }), [])
    assert.deepEqual(after({ permissions: ['issues: write'], steps: issues }), [])
  })

  it('asks nothing of a call of another repository\'s workflow that GitHub does not allow there', () => {
    const text = [
      'on:',
      '  push:',
      'permissions: {}',
      'jobs:',
      '  scan:',
      `    uses: org/repo/.github/workflows/scan.yml@${SHA}`,
      '    permissions:',
      '      security-events: write',
    ].join('\n')
    assert.deepEqual(messages(text), [])
  })

  it('fails a checkout that keeps the token on disk, and a job with no timeout', () => {
    const text = workflow()
      .replace('          persist-credentials: false', '          fetch-depth: 0')
      .replace('    timeout-minutes: 5\n', '')
    assert.deepEqual(messages(text), [
      'has no timeout-minutes',
      'actions/checkout without persist-credentials: false leaves the token on disk',
    ])
  })
})

describe('the command', () => {
  it('exits 1 on a write that no step uses, and 0 once it is gone', async () => {
    const path = '.github/workflows/ci.yml'
    const root = tempRepo({ [path]: workflow({ permissions: ['contents: write'], steps: ['      - run: make'] }) })
    const { code, err } = await capture(() => main([], root))
    assert.equal(code, 1)
    assert.equal(err, `${path} job build: holds contents: write but nothing in it uses contents`)
    writeFileSync(join(root, path), workflow())
    assert.equal((await capture(() => main([], root))).code, 0)
  })

  it('refuses a file that does not exist', () => {
    assert.throws(() => main(['nowhere.yml']), UsageError)
  })
})

describe("this repository's workflows", () => {
  it('pass', () => {
    const own = ownWorkflows()
    const load = (ref) => {
      const text = own[ref.replace('./.github/workflows/', '')]
      return text ? parseYaml(text) : null
    }
    for (const [name, text] of Object.entries(own)) assert.deepEqual(checkWorkflow(parseYaml(text), load), [], name)
  })
})
