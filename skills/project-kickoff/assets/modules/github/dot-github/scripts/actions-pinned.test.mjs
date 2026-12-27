import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { checkUses, main, scanText } from './actions-pinned.mjs'
import { UsageError } from './shared.mjs'
import { capture, DIGEST, ownWorkflows, SHA, tempRepo } from './testing.mjs'

describe('a uses: reference', () => {
  it('passes with a full commit SHA and the release in a comment', () => {
    assert.equal(checkUses(`actions/checkout@${SHA}`, '# v7.0.1'), null)
    assert.equal(checkUses(`org/repo/.github/workflows/ci.yml@${SHA}`, '# v2'), null)
  })

  it('fails on a tag, a branch or a short SHA, because those can be moved', () => {
    assert.match(checkUses('actions/checkout@v4', '# v4'), /not a full 40-character commit SHA/)
    assert.match(checkUses('actions/checkout@main'), /not a full 40-character commit SHA/)
    assert.match(checkUses(`actions/checkout@${SHA.slice(0, 7)}`, '# v4'), /40-character/)
    assert.match(checkUses('actions/checkout'), /no @ref/)
  })

  it('fails on a SHA that does not say which release it is', () => {
    assert.match(checkUses(`actions/checkout@${SHA}`), /# vX\.Y\.Z/)
    assert.match(checkUses(`actions/checkout@${SHA}`, '# pinned'), /# vX\.Y\.Z/)
  })

  it('lets local actions through and holds docker:// steps to a digest', () => {
    assert.equal(checkUses('./.github/actions/setup'), null)
    assert.equal(checkUses(`docker://alpine:3.24@${DIGEST}`), null)
    assert.match(checkUses('docker://alpine:3.24'), /@sha256 digest/)
  })
})

describe('a workflow', () => {
  it('is reported line by line, quoted or not, reusable workflows included', () => {
    const text = [
      'jobs:',
      '  call:',
      '    uses: org/repo/.github/workflows/build.yml@main',
      '  build:',
      '    steps:',
      `      - uses: actions/checkout@${SHA} # v7.0.1`,
      "      - uses: 'actions/setup-node@v4'",
      '      - run: echo "uses: actions/cache@v4"',
    ].join('\n')
    assert.deepEqual(
      scanText(text).findings.map((f) => [f.line, f.ref]),
      [
        [3, 'org/repo/.github/workflows/build.yml@main'],
        [7, 'actions/setup-node@v4'],
      ],
    )
  })

  it('fails on a uses: it cannot read, instead of letting it through unchecked', () => {
    const text = [
      '      - { name: Checkout, uses: actions/checkout@v4 }',
      '      - "uses": actions/setup-node@v4',
      '      - run: echo "- uses: x"',
    ].join('\n')
    const { findings } = scanText(text)
    assert.deepEqual(
      findings.map((f) => f.line),
      [1, 2],
    )
    for (const f of findings) assert.match(f.reason, /cannot be checked/)
  })

  it("holds for every one of this repository's own", () => {
    for (const [name, text] of Object.entries(ownWorkflows())) assert.deepEqual(scanText(text).findings, [], name)
  })
})

describe('the command', () => {
  it('follows a local action wherever it is, and what that one calls in turn', async () => {
    const root = tempRepo({
      '.github/workflows/ci.yml': 'steps:\n  - uses: ./tools/setup\n  - uses: ./.github/workflows/called.yml\n',
      '.github/workflows/called.yml': 'steps:\n  - uses: ./tools/setup\n',
      '.github/workflows/README.md': 'uses: a/b@main',
      '.github/actions/unused/action.yml': 'steps:\n  - uses: a/unused@main\n',
      'tools/setup/action.yaml': 'steps:\n  - uses: ./tools/inner\n  - uses: a/b@main\n',
      'tools/inner/action.yml': "runs:\n  using: docker\n  image: 'docker://alpine:3'\n",
    })
    const { code, err, out } = await capture(() => main([], root))
    assert.equal(code, 1)
    assert.deepEqual(
      err.split('\n').map((line) => line.split(': ').slice(0, 2).join(': ')),
      [
        '.github/actions/unused/action.yml:2: a/unused@main',
        'tools/setup/action.yaml:3: a/b@main',
        'tools/inner/action.yml:3: docker://alpine:3',
      ],
    )
    assert.match(out, /in 5 files, 3 unpinned/)
  })

  it('fails on a local action that is not in the repository', async () => {
    const root = tempRepo({ '.github/workflows/ci.yml': 'steps:\n  - uses: ./downloaded/action\n' })
    const { code, err } = await capture(() => main([], root))
    assert.equal(code, 1)
    assert.match(err, /downloaded\/action: is not in this repository/)
  })

  it('exits 1 while a reference is unpinned, and 0 when none is or there are no workflows', async () => {
    const bad = tempRepo({ '.github/workflows/ci.yml': 'steps:\n  - uses: actions/cache@v4\n' })
    const result = await capture(() => main([], bad))
    assert.equal(result.code, 1)
    assert.match(result.err, /^\.github\/workflows\/ci\.yml:2: actions\/cache@v4/)
    const good = tempRepo({ '.github/workflows/ci.yml': `steps:\n  - uses: actions/cache@${SHA} # v6.1.0\n` })
    assert.equal((await capture(() => main([], good))).code, 0)
    assert.equal((await capture(() => main([], tempRepo()))).code, 0)
  })

  it('refuses a file that does not exist', () => {
    assert.throws(() => main(['nowhere.yml']), UsageError)
  })
})
