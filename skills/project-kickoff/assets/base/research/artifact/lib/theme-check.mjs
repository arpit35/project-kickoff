// Checks the contrast of the page's colours, so that a project can take its own accent safely.
// Reads src/tokens.css, where each colour holds its light and its dark value: light-dark(#…, #…).

/** Words on a ground: at least 4.5 to 1, for normal text (WCAG 2.2, 1.4.3). */
export const TEXT_PAIRS = [
  ...['ink', 'ink-2', 'muted', 'accent'].flatMap((fg) => ['paper', 'sheet', 'sheet-2'].map((bg) => [fg, bg])),
  ['ink', 'accent-soft'],
  ['on-accent', 'accent'],
  ['accent', 'accent-soft'],
  ['sheet', 'ink'],
  ...['idea', 'sugg', 'good', 'warn', 'crit'].flatMap((c) => [
    [`${c}-ink`, `${c}-soft`],
    [`${c}-ink`, 'sheet'],
  ]),
]
/** Marks that carry a meaning beside a word: at least 3 to 1 (WCAG 2.2, 1.4.11). */
export const MARK_PAIRS = [
  ['accent', 'sheet'],
  ['idea', 'sheet'],
  ['sugg', 'sheet'],
  ['prog-3', 'sheet'],
]

/** The colours of both themes: `{ light: Map, dark: Map }`, name without the leading dashes. */
export function readTokens(css) {
  const themes = { light: new Map(), dark: new Map() }
  for (const [, name, value] of css.matchAll(/--([\w-]+):\s*([^;]+);/g)) {
    const hex = /^#[0-9a-f]{6}$/i
    const both = /^light-dark\(\s*(#[0-9a-f]{6})\s*,\s*(#[0-9a-f]{6})\s*\)$/i.exec(value.trim())
    if (both) {
      themes.light.set(name, both[1])
      themes.dark.set(name, both[2])
    } else if (hex.test(value.trim())) for (const t of Object.values(themes)) t.set(name, value.trim())
  }
  return themes
}

const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m)
  return (x + 0.05) / (y + 0.05)
}

/** One line for each pair that is missing or too weak; an empty list is a pass. */
export function checkTheme(css) {
  const problems = []
  const themes = readTokens(css)
  for (const [pairs, least] of [
    [TEXT_PAIRS, 4.5],
    [MARK_PAIRS, 3],
  ])
    for (const [fg, bg] of pairs)
      for (const [theme, colours] of Object.entries(themes)) {
        const missing = [fg, bg].filter((name) => !colours.has(name))
        if (missing.length) {
          problems.push(`src/tokens.css: --${missing[0]} has no ${theme} value in the form light-dark(#rrggbb, #rrggbb)`)
          continue
        }
        const ratio = contrast(colours.get(fg), colours.get(bg))
        if (ratio < least)
          problems.push(`src/tokens.css: --${fg} on --${bg} is ${ratio.toFixed(2)} to 1 in the ${theme} theme; it needs ${least}`)
      }
  return [...new Set(problems)]
}
