// What the page gets of the plan: roadmap.json without the size figures of the slices, which are no
// matter for a reader, and with what the plan's own scripts work out from it, so that the page does
// not work it out a second time in another way.
import { CLOSED_SLICE, criteriaOf } from '../../plan/lib/plan.mjs'

/** `vision` holds the numbered points of the brief; only those the page names come along. */
export function forPage(plan, { vision = [], visionDeferred = [] } = {}) {
  const named = JSON.stringify([plan.features, plan.decisions, visionDeferred])
  return {
    ...plan,
    closedSlices: CLOSED_SLICE,
    visionDeferred,
    vision: vision.filter(({ ref }) => named.includes(`"${ref}"`)).map(({ ref, text }) => ({ ref, text })),
    slices: plan.slices.map((slice) => {
      const { owned, sliceWide } = criteriaOf(slice, plan)
      const shown = Object.entries(slice).filter(([key]) => key !== 'estimate')
      return {
        ...Object.fromEntries(shown),
        proves: [...owned, ...sliceWide].map(({ feature, n, text }) => ({ feature, n, text })),
      }
    }),
  }
}
