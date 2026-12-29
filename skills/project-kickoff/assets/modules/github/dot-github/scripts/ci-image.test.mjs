import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { imagesOf, main, wordsFor } from './ci-image.mjs'
import { UsageError } from './shared.mjs'
import { DIGEST, ownDelivery, ownWorkflows, tempRepo } from './testing.mjs'

const lint = `someone/linter:1.2.3@${DIGEST}`
const bot = `ghcr.io/a/bot:44.1@${DIGEST}`
const WORKFLOW = `
on: { workflow_call: {} }
env:
  LINTER_IMAGE: ${lint}
  OTHER: linter
jobs:
  security:
    runs-on: x
    steps:
      - uses: actions/checkout@v7
      - run: docker run "$LINTER_IMAGE"
      - uses: docker://${bot}
        with: { entrypoint: check }
`

describe('an image that CI runs', () => {
  it('is found by its name, where the workflow names it once for everybody', () => {
    assert.deepEqual(imagesOf(WORKFLOW), { linter: lint, bot })
  })

  it('reads the repository and changes nothing in it', () => {
    assert.deepEqual(wordsFor(lint, ['-color'], '/srv/shop'), [
      ...['run', '--rm', '-v', '/srv/shop:/repo:ro', '-w', '/repo', lint, '-color'],
    ])
    assert.deepEqual(wordsFor(bot, ['--entrypoint', 'check', '--strict', 'a.json'], '/srv/shop').slice(6), [
      ...['--entrypoint', 'check', bot, '--strict', 'a.json'],
    ])
  })

  it('is one that the workflow has: a misspelt name starts nothing', () => {
    const root = tempRepo({ '.github/workflows/security.yml': WORKFLOW })
    assert.throws(() => main(['lintre'], { root }), /names no image "lintre", only linter, bot/)
    assert.throws(() => main([], { root }), UsageError)
    const started = []
    const start = (...args) => started.push(args) && { status: 1 }
    assert.equal(main(['linter', '-color'], { root, start }), 1)
    assert.deepEqual(started[0].slice(0, 2), ['docker', wordsFor(lint, ['-color'], root)])
    assert.throws(() => main(['linter'], { root, start: () => ({ error: new Error('no such file') }) }), /Docker/)
  })
})

// CI goes red after the push for whatever no run before it looks at. A milestone's pass is the last run before a push.
it('every scanner of security.yml is also a step of the pass of a milestone', () => {
  const { delivery, steps } = ownDelivery()
  const all = [delivery.verify, ...Object.values(steps)].flatMap((part) => part.steps ?? [])
  const inFull = all.filter(({ modes }) => !modes || modes.includes('full'))
  const words = new Set(inFull.flatMap(({ command = [] }) => command))
  const missing = Object.keys(imagesOf(ownWorkflows()['security.yml'])).filter((name) => !words.has(name))
  assert.deepEqual(
    missing,
    [],
    'a step in research/delivery/steps/ with this program, or with ci-image.mjs and its name',
  )
})
