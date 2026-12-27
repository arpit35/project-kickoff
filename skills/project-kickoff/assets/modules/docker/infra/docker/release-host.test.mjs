// What a host is told, word for word. How it behaves is in release.test.mjs, on a model of one.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { override } from './release-host.mjs'
import { digest } from './release-testing.mjs'

describe('what goes to the host', () => {
  it('is a Compose text that replaces the build and keeps the labels', () => {
    const text = override(
      { web: { ref: digest('a'), labels: { 'release.at': 'now' } } },
      { services: { web: { build: {} } } },
    )
    assert.equal(
      text,
      `services:\n  "web":\n    build: !reset null\n    image: "${digest('a')}"\n    pull_policy: never\n    labels: {"release.at":"now"}\n`,
    )
  })
})
