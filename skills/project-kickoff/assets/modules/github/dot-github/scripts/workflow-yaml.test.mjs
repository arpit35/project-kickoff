// node --test .github/scripts/*.test.mjs
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { ownWorkflows } from './testing.mjs'
import { isMapping, parseYaml, YamlError } from './workflow-yaml.mjs'

describe('reading YAML', () => {
  it('reads mappings and sequences of mappings, keeping every scalar a string', () => {
    const doc = parseYaml(
      [
        '---',
        'on:',
        '  push:',
        '    branches: [main]',
        '  workflow_dispatch:',
        'jobs:',
        '  build:',
        '    timeout-minutes: 10',
        '    steps:',
        '      - uses: actions/checkout@abc # v7.0.1',
        '        with:',
        '          persist-credentials: false',
        '      - run: echo "uses: x"',
        'list:',
        '- a',
        '- - b',
        '  - c',
      ].join('\n'),
    )
    assert.deepEqual(doc.on, { push: { branches: ['main'] }, workflow_dispatch: null })
    assert.equal(doc.jobs.build['timeout-minutes'], '10')
    assert.deepEqual(doc.jobs.build.steps, [
      { uses: 'actions/checkout@abc', with: { 'persist-credentials': 'false' } },
      { run: 'echo "uses: x"' },
    ])
    assert.deepEqual(doc.list, ['a', ['b', 'c']])
  })

  it('reads quoted scalars and keys, and strips comments only outside quotes', () => {
    const doc = parseYaml(
      [
        `a: 'it''s # not a comment'`,
        'b: "tab\\tand \\"quote\\"" # comment',
        '"c d": plain # comment',
        "cron: '23 3 * * *'",
        "expr: ${{ github.event_name == 'push' }}",
      ].join('\n'),
    )
    assert.deepEqual(doc, {
      a: "it's # not a comment",
      b: 'tab\tand "quote"',
      'c d': 'plain',
      cron: '23 3 * * *',
      expr: "${{ github.event_name == 'push' }}",
    })
  })

  it('reads literal and folded block scalars with their chomping', () => {
    const doc = parseYaml(
      [
        'run: |',
        '  echo one',
        '  # a shell comment, not YAML',
        '',
        '    indented',
        'keep: |+',
        '  x',
        '',
        'strip: >-',
        '  --health-cmd "pg_isready"',
        '  --health-retries 30',
        'empty: |',
        'next: 1',
      ].join('\n'),
    )
    assert.equal(doc.run, 'echo one\n# a shell comment, not YAML\n\n  indented\n')
    assert.equal(doc.keep, 'x\n\n')
    assert.equal(doc.strip, '--health-cmd "pg_isready" --health-retries 30')
    assert.equal(doc.empty, '')
    assert.equal(doc.next, '1')
  })

  it('reads one-line flow collections and plain scalars that continue on the next line', () => {
    const doc = parseYaml(
      [
        "ports: ['5432:5432', 6379]",
        'permissions: {}',
        'map: { a: b, c: [d, e] }',
        'if: github.event_name == "push" &&',
        '  github.ref == "refs/heads/main"',
      ].join('\n'),
    )
    assert.deepEqual(doc.ports, ['5432:5432', '6379'])
    assert.deepEqual(doc.permissions, {})
    assert.deepEqual(doc.map, { a: 'b', c: ['d', 'e'] })
    assert.equal(doc.if, 'github.event_name == "push" && github.ref == "refs/heads/main"')
    assert.ok(isMapping(doc.map) && !isMapping(doc.ports) && !isMapping(null))
  })

  it('returns null for an empty document', () => {
    assert.equal(parseYaml('# only a comment\n'), null)
  })
})

describe('refusing what it cannot read', () => {
  const fails = (text, pattern) => {
    assert.throws(
      () => parseYaml(text),
      (e) => e instanceof YamlError && pattern.test(e.message),
    )
  }

  it('fails on anchors, aliases and tags, with the line number', () => {
    fails('a: 1\nb: &x 2', /line 2: anchors/)
    fails('b: *x', /anchors/)
    fails('b: !!str 2', /anchors/)
  })

  it('fails on a duplicate key, bad indentation, tabs and a second document', () => {
    fails('a: 1\na: 2', /duplicate key "a"/)
    fails('a:\n  b: 1\n    c: 2', /cannot follow a scalar|unexpected indentation/)
    fails('a:\n\tb: 1', /tab in indentation/)
    fails('a: 1\n---\nb: 2', /one document/)
    fails('  a: 1', /column 0/)
  })

  it('fails on unterminated quotes and flow collections, and junk after them', () => {
    fails("a: 'open", /unterminated single-quoted/)
    fails('a: "open', /unterminated double-quoted/)
    fails('a: [b, c', /unterminated flow sequence/)
    fails('a: { b: c', /unterminated flow mapping/)
    fails('a: { b }', /without a value/)
    fails('a: [b] c', /after a flow collection/)
    fails("a: 'b' c", /after a quoted scalar/)
    fails('a: "\\q"', /unsupported escape/)
    fails('a: |x', /bad block scalar header/)
    fails('- a\nb: c', /expected "key: value"|unexpected/)
  })
})

describe("this repository's workflows", () => {
  it('all parse, each with a trigger and at least one job', () => {
    const files = Object.entries(ownWorkflows())
    assert.ok(files.length > 0)
    for (const [name, text] of files) {
      const doc = parseYaml(text)
      assert.ok(isMapping(doc), name)
      assert.ok('on' in doc, `${name} has no trigger`)
      assert.ok(Object.keys(doc.jobs).length > 0, `${name} has no jobs`)
    }
  })
})
