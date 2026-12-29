// Every test has the long limits of limits.ts, which only a hang reaches. A runner's own default is a few seconds, and
// comes back unseen when a line is lost from its settings.
import { getConfig } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { BROWSER, PROGRAM_MS, UNIT } from '../../limits'
import browserSettings from '../../playwright.config'
import unitSettings from '../../vitest.config'

describe('the limits of a test', () => {
  it('are those of limits.ts for a unit or component test, its hooks and its waits', ({ task }) => {
    expect(task.timeout).toBe(UNIT.test)
    expect(unitSettings.test?.hookTimeout).toBe(UNIT.test)
    expect(unitSettings.test?.expect?.poll?.timeout).toBe(UNIT.wait)
    expect(getConfig().asyncUtilTimeout).toBe(UNIT.wait)
  })

  it('and for vi.waitFor, which has a second of its own and no setting', async () => {
    const asked = Date.now()
    await vi.waitFor(() => expect(Date.now() - asked).toBeGreaterThan(1_200))
  })

  it('are those of limits.ts for a browser test, and no browser or size has others', () => {
    const { timeout, expect: checks, use, projects = [], webServer } = browserSettings
    expect([timeout, checks?.timeout, checks?.toPass?.timeout]).toEqual([BROWSER.test, BROWSER.wait, BROWSER.wait])
    expect([use?.actionTimeout, use?.navigationTimeout]).toEqual([BROWSER.wait, BROWSER.wait])
    for (const server of [webServer ?? []].flat()) expect(server.timeout).toBe(PROGRAM_MS)
    expect(projects.filter((one) => one.timeout ?? one.expect?.timeout ?? one.use?.actionTimeout)).toEqual([])
  })
})

describe('the short waits of a run by hand', () => {
  const limitsWith = async (asked: string | undefined) => {
    vi.resetModules()
    vi.stubEnv('SHORT_WAITS', asked)
    return import('../../limits')
  }
  afterEach(() => vi.unstubAllEnvs())

  it('come only when somebody asks for them', async () => {
    const long = await limitsWith(undefined)
    expect(await limitsWith('0')).toEqual(long)
    const short = await limitsWith('1')
    for (const kind of ['UNIT', 'BROWSER'] as const) {
      expect(short[kind].wait).toBeLessThan(long[kind].wait)
      expect(short[kind].test).toBeLessThan(long[kind].test)
    }
    // A build takes as long as it takes.
    expect(short.PROGRAM_MS).toBe(long.PROGRAM_MS)
  })
})
