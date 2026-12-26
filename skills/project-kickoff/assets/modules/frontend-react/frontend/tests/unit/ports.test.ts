import { createServer } from 'node:net'

import { describe, expect, it } from 'vitest'

import { devPort, e2ePort, freePort, portFrom } from '../../ports'

describe('a port from the environment', () => {
  it('is the one that is set, else the usual one', () => {
    expect(devPort({ DEV_PORT: '20001' })).toBe(20001)
    expect(devPort({})).toBe(5173)
    expect(devPort({ DEV_PORT: ' ' })).toBe(5173)
  })

  it.each(['80a', '0', '65536', '-1', '1.5'])('is refused when it is none: %s', (text) => {
    expect(() => portFrom({ DEV_PORT: text }, 'DEV_PORT', 5173)).toThrow(/DEV_PORT=.* is not a port/)
  })
})

describe('the port of the browser tests', () => {
  it('is looked for once in a run, and the workers get the same one', () => {
    const env: Record<string, string | undefined> = {}
    let looked = 0
    const find = () => 30_000 + ++looked
    expect([e2ePort(env, find), e2ePort({ ...env }, find), looked]).toEqual([30_001, 30_001, 1])
  })

  it('is the one that is set', () => {
    expect(e2ePort({ E2E_PORT: '20002', E2E_PORT_CHOSEN: '30000' }, () => 1)).toBe(20002)
  })

  it('is one that a server can take', async () => {
    const server = createServer()
    await new Promise<void>((done, failed) => {
      server.once('error', failed)
      server.listen(freePort(), '127.0.0.1', done)
    })
    expect(server.listening).toBe(true)
    await new Promise((done) => server.close(done))
  })
})
