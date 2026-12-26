import type { Page } from '@playwright/test'

/** What takes longer than this is a clock or a progress bar, not something on its way in. */
const LONGEST_MS = 5_000

/**
 * Waits until the page stands still: its fonts are there, and what fades or slides in has arrived. A menu that is measured
 * half way in is neither in its place nor in its colours. What turns or pulses for ever has no end to wait for, and an
 * animation that is cancelled has ended too.
 */
export const settled = (page: Page): Promise<void> =>
  page.evaluate(async (longest) => {
    await document.fonts.ready
    const ending = document.getAnimations().filter(({ effect, playState }) => {
      const { endTime } = effect?.getComputedTiming() ?? {}
      return playState === 'running' && Number(endTime) <= longest
    })
    await Promise.all(ending.map((animation) => animation.finished.catch(() => null)))
  }, LONGEST_MS)
