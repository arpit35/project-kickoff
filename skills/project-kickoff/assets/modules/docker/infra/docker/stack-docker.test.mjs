// What Docker says, read. The commands themselves are in stack.test.mjs and stack-try.test.mjs, where a function plays it.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { failedIn, isNewEnough } from './stack-docker.mjs'

describe('what Docker says', () => {
  it('is a version, and those are compared as numbers', () => {
    assert.ok(
      isNewEnough('v5.6.0', [2, 24]) && isNewEnough('2.24.0-desktop.1', [2, 24]) && !isNewEnough('2.9.1', [2, 24]),
    )
    assert.ok(!isNewEnough('dev', [2, 24]))
  })

  it('is that a service failed, but not a job that ended well', () => {
    const rows = [
      { Service: 'done', State: 'exited', ExitCode: 0 },
      { Service: 'broken', State: 'exited', ExitCode: 1 },
      { Service: 'again', State: 'restarting' },
      { Service: 'slow', State: 'running', Health: 'starting' },
      { Service: 'plain', State: 'running', Health: '' },
    ]
    assert.deepEqual(failedIn(rows), ['broken', 'again', 'slow'])
  })
})
