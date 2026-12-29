import { describe, expect, it } from 'vitest'

import { workersHere } from '../../scripts/lib/workers'

const at = (...words: string[]) => workersHere(['node', 'playwright', 'test', ...words], 'win32', 12)

describe('how many browser tests run at once', () => {
  it('is one limit for the whole run as soon as a slow browser is asked for, at however many sizes', () => {
    expect(at('--project=webkit-phone')).toBe(3)
    expect(at('--project=chromium-phone', '--project', 'firefox-desktop')).toBe(3)
    expect(at('--project=webkit-phone', '--project=webkit-desktop', '--project=firefox-*')).toBe(3)
    expect(at('--project=*')).toBe(3)
  })

  it('is left to Playwright for Chromium alone, at every size too, and on other systems', () => {
    expect(at()).toBeUndefined()
    expect(at('--project=chromium-*', 'a11y')).toBeUndefined()
    expect(workersHere(['--project=*'], 'linux', 12)).toBeUndefined()
  })

  it('is never less than one', () => {
    expect(workersHere(['--project=*'], 'win32', 2)).toBe(1)
  })
})
