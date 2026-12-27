// Runs before each test file: the matchers for elements, what jsdom lacks, and a clean start for each test.
import '@testing-library/jest-dom/vitest'

import { cleanup } from '@testing-library/react'
import { afterEach, beforeEach } from 'vitest'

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
