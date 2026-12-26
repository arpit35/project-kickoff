// Which processes the browser tests end on Windows (e2e/helpers/webkit-leftovers.ts). A wrong answer here ends a program
// that belongs to another run, so every condition has its case.
import { describe, expect, it, vi } from 'vitest'

import { type Browser, type Helper, leftHelpers, lookerFor, parseHelpers } from '../../e2e/helpers/webkit-leftovers'

const browser: Browser = { pid: 100, at: 5_000 }
const helper: Helper = { pid: 101, parent: 100, name: 'WebKitNetworkProcess.exe', started: 5_400, cpuMs: 31.25 }

describe('a helper that is left', () => {
  const idleOf = (one: Helper, gone = [browser], before = new Map([[101, 31.25]])) =>
    leftHelpers([one], gone, before).idle

  it('is one of a browser that has gone, and does nothing', () => {
    expect(idleOf(helper)).toEqual([helper])
  })

  it.each([
    ['belongs to a browser of another run', { parent: 200 }],
    ['is older than the browser, whose number was used before', { started: 4_000 }],
    ['is another program', { name: 'explorer.exe' }],
    ['has worked since the last look', { cpuMs: 40 }],
    ['is seen for the first time', { pid: 102 }],
  ])('is not one that %s', (_, rest) => {
    expect(idleOf({ ...helper, ...rest })).toEqual([])
  })
})

describe('the look at the browsers of this worker', () => {
  const lookWith = (alive: boolean, lists: Helper[][]) => {
    const browsers = [browser]
    const list = vi.fn(() => Promise.resolve(lists.shift() ?? []))
    const end = vi.fn()
    return { browsers, list, end, look: lookerFor(browsers, { alive: () => alive, list, end }) }
  }

  it('asks Windows nothing as long as they all run', async () => {
    const { list, look } = lookWith(true, [])
    await look()
    expect(list).not.toHaveBeenCalled()
  })

  it('ends a helper at the second look, and forgets the browser when none is left', async () => {
    const { browsers, end, look } = lookWith(false, [[helper], [helper], []])
    await look()
    expect(end).not.toHaveBeenCalled()
    await look()
    expect(end).toHaveBeenCalledExactlyOnceWith(helper)
    expect(browsers).toHaveLength(1)
    await look()
    expect(browsers).toEqual([])
  })
})

it('the list of Windows is read, and anything else is refused', () => {
  expect(parseHelpers(JSON.stringify([helper]))).toEqual([helper])
  expect(parseHelpers('[]')).toEqual([])
  for (const text of ['{}', '[null]', '[{"pid":"1"}]', '']) expect(() => parseHelpers(text)).toThrow()
})
