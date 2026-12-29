// Runs before each test file: the matchers for elements, what jsdom lacks, and a clean start for each test.
import '@testing-library/jest-dom/vitest'

import { cleanup, configure } from '@testing-library/react'
import { afterEach, beforeEach, vi } from 'vitest'

import { UNIT } from '../limits.ts'

// Every wait has the one limit that only a hang reaches: `findBy…` and `waitFor` here, `expect.poll` in vitest.config.ts,
// and by hand `vi.waitFor` and `vi.waitUntil`, because Vitest has no setting for their one second.
configure({ asyncUtilTimeout: UNIT.wait })
const { waitFor, waitUntil } = vi
const patient = (options: Parameters<typeof waitFor>[1]) =>
  typeof options === 'number' ? options : { timeout: UNIT.wait, ...options }
vi.waitFor = (check, options) => waitFor(check, patient(options))
vi.waitUntil = (check, options) => waitUntil(check, patient(options))

// The menus and dialogs of shadcn ask for these, and jsdom has none, because it has no layout. They stand here so that
// such a part can be drawn at all. A test about size, scrolling or dragging belongs in e2e/ and never leans on them. A test
// in Node's own environment has no page, and so none of this (vitest.config.ts says which tests those are).
if (typeof Element !== 'undefined') {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  Element.prototype.scrollIntoView ??= () => {}
  Element.prototype.hasPointerCapture ??= () => false
  Element.prototype.setPointerCapture ??= () => {}
  Element.prototype.releasePointerCapture ??= () => {}
}

beforeEach(() => {
  if (typeof Element !== 'undefined') {
    localStorage.clear()
    sessionStorage.clear()
  }
  // A Zustand store lives as long as its module, so what one test leaves in it reaches the next. Add each store here:
  //   useItemsStore.setState(useItemsStore.getInitialState(), true)
})

afterEach(cleanup)
