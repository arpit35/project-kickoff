import type { Page } from '@playwright/test'

import { tabKey } from './run'

// What axe cannot see, because it reads the page and does not use it: where the focus goes, whether a person sees it there,
// and whether anything still moves.

export type Stop = {
  /** What has the focus. */
  name: string
  /** The page looks the same with the focus and without it. */
  isUnseen: boolean
  /** What lies over all of it (WCAG 2.2, 2.4.11), or null. */
  hiddenBy: string | null
}
export type Walk = { stops: Stop[]; /** The walk came round again, or to the end of the page. */ isWhole: boolean }

/** Looks at what has the focus, in the page. `back` puts the focus there again, as the keyboard would. */
const lookAtFocus = (page: Page) =>
  page.evaluate(() => {
    const el = document.activeElement
    if (!(el instanceof HTMLElement) || el === document.body) return null
    const said = (el.getAttribute('aria-label') ?? el.textContent).replace(/\s+/g, ' ').trim()
    const { left, top, right, bottom } = el.getBoundingClientRect()
    const box = {
      left: Math.max(left, 0),
      top: Math.max(top, 0),
      right: Math.min(right, innerWidth),
      bottom: Math.min(bottom, innerHeight),
    }
    const covers = new Set<string>()
    let shows = false
    for (const across of [0.1, 0.5, 0.9])
      for (const down of [0.1, 0.5, 0.9]) {
        const x = box.left + (box.right - box.left) * across
        const hit = document.elementFromPoint(x, box.top + (box.bottom - box.top) * down)
        if (hit === null) covers.add('the edge of the window')
        else if (el.contains(hit) || hit.contains(el)) shows = true
        else covers.add(hit.tagName.toLowerCase())
      }
    return {
      name: `${el.tagName.toLowerCase()} "${said.slice(0, 40)}"`,
      box,
      hiddenBy: shows ? null : [...covers].join(', '),
    }
  })

/**
 * Goes through the page with Tab until it comes round, and compares two pictures at every stop: one with the focus and one
 * without it. So it counts whatever a person would see, however it is drawn. `most` stops a walk that never comes round.
 */
export async function walkWithTab(page: Page, most = 150): Promise<Walk> {
  const stops: Stop[] = []
  const first = await page.evaluateHandle(() => ({ el: null as Element | null }))
  while (stops.length < most) {
    await page.keyboard.press(tabKey(page))
    const isRound = await page.evaluate((kept) => {
      const isFirst = kept.el === document.activeElement
      kept.el ??= document.activeElement
      return isFirst
    }, first)
    const at = await lookAtFocus(page)
    // Behind the last control a browser leaves the page, or begins again.
    if (at === null || (isRound && stops.length > 0)) return { stops, isWhole: true }

    const { left, top, right, bottom } = at.box
    const room = 8
    const { width, height } = page.viewportSize() ?? { width: right, height: bottom }
    const clip = {
      x: Math.max(0, left - room),
      y: Math.max(0, top - room),
      width: Math.min(width, right + room) - Math.max(0, left - room),
      height: Math.min(height, bottom + room) - Math.max(0, top - room),
    }
    let isUnseen = true
    if (clip.width >= 1 && clip.height >= 1) {
      const picture = () => page.screenshot({ clip, animations: 'disabled' })
      const focused = await page.evaluateHandle(() => document.activeElement)
      const withFocus = await picture()
      await page.evaluate((el) => el instanceof HTMLElement && el.blur(), focused)
      const without = await picture()
      const byKeyboard = { preventScroll: true, focusVisible: true }
      await page.evaluate(([el, options]) => el instanceof HTMLElement && el.focus(options), [
        focused,
        byKeyboard,
      ] as const)
      isUnseen = withFocus.equals(without)
    }
    stops.push({ name: at.name, isUnseen, hiddenBy: at.hiddenBy })
  }
  return { stops, isWhole: false }
}

/** What a walk found wrong, one line each. */
export function walkFaults({ stops, isWhole }: Walk): string[] {
  if (stops.length === 0) return ['Tab reaches nothing on this page']
  return [
    ...(isWhole ? [] : [`Tab never comes round: after ${stops.length} stops it is at ${stops.at(-1)?.name}`]),
    ...stops.flatMap(({ name, isUnseen, hiddenBy }) => {
      if (hiddenBy !== null) return [`the focus is at ${name}, under ${hiddenBy}`]
      return isUnseen ? [`${name} looks the same with the focus and without it`] : []
    }),
  ]
}

/** What moves on the page now, one line each. With reduced motion asked for, nothing may. */
export const movingOn = (page: Page): Promise<string[]> =>
  page.evaluate(() =>
    document.getAnimations().flatMap((animation) => {
      if (animation.playState !== 'running' || !(Number(animation.effect?.getComputedTiming().duration) > 0)) return []
      const target = animation.effect instanceof KeyframeEffect ? animation.effect.target : null
      const what = animation instanceof CSSAnimation ? animation.animationName : 'a transition'
      return [
        `${what} on ${target?.tagName.toLowerCase() ?? 'something'} "${target?.textContent.trim().slice(0, 40) ?? ''}"`,
      ]
    }),
  )
