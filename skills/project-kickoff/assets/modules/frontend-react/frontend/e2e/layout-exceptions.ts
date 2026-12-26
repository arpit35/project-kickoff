import type { LayoutException } from './helpers/layout-rules'

// What the layout check lets be. The list starts empty and should stay short: most faults are quicker to mend than to
// excuse. Without an id and a reason that a stranger understands every layout test fails. An entry looks like this:
//
//   {
//     id: 'map-marks',
//     rules: ['target-size'],
//     selector: '[data-map] button',   // the element itself, or something round it
//     reason: 'Marks on the map: a pinch makes them larger, and the list beside it holds the same places.',
//   },
export const LAYOUT_EXCEPTIONS: readonly LayoutException[] = []
