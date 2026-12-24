// Works out the page's accent colours for both themes from the one setting in src/tokens.css,
// --accent-from: the same hue, as dark or as light as the words need to stay readable.
import { contrast, readTokens } from './theme-check.mjs'

const LEAST = 4.7 // a little above the 4.5 the check asks for, so that rounding cannot fail it

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
const toGamma = (c) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055)

/** A colour as lightness (0 to 1), chroma and hue in degrees (OKLCH), where equal steps look equal. */
export function oklch(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16) / 255))
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const x = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const y = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  return {
    l: 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    c: Math.hypot(x, y),
    h: ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360,
  }
}

/** Back to #rrggbb. A colour no screen can show loses chroma until it can be shown. */
export function hexOf({ l, c, h }) {
  for (let chroma = c; ; chroma = Math.max(0, chroma - 0.004)) {
    const x = chroma * Math.cos((h * Math.PI) / 180)
    const y = chroma * Math.sin((h * Math.PI) / 180)
    const [p, q, s] = [
      l + 0.3963377774 * x + 0.2158037573 * y,
      l - 0.1055613458 * x - 0.0638541728 * y,
      l - 0.0894841775 * x - 1.291485548 * y,
    ].map((v) => v ** 3)
    const rgb = [
      4.0767416621 * p - 3.3077115913 * q + 0.2309699292 * s,
      -1.2684380046 * p + 2.6097574011 * q - 0.3413193965 * s,
      -0.0041960863 * p - 0.7034186147 * q + 1.707614701 * s,
    ].map(toGamma)
    if (chroma === 0 || rgb.every((v) => v >= -0.001 && v <= 1.001))
      return `#${rgb.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('')}`
  }
}

/** Moves the lightness by small steps until the colour can be read on every ground. */
function readable(colour, step, grounds) {
  let { l } = colour
  const enough = () => grounds.every((g) => contrast(hexOf({ ...colour, l }), g) >= LEAST)
  while (!enough() && l > 0 && l < 1) l = Math.min(1, Math.max(0, l + step))
  return hexOf({ ...colour, l })
}

/** The four accent colours as `light-dark()` lines, made from one colour and the theme's grounds. */
export function accentTokens(seed, themes) {
  const { l, c, h } = oklch(seed)
  const grounds = (theme) => ['paper', 'sheet', 'sheet-2'].map((name) => themes[theme].get(name)).filter(Boolean)
  const light = { soft: hexOf({ l: 0.955, c: Math.min(c * 0.2, 0.03), h }), line: hexOf({ l: 0.82, c: Math.min(c * 0.45, 0.08), h }), on: '#ffffff' }
  const dark = { soft: hexOf({ l: 0.285, c: Math.min(c * 0.3, 0.045), h }), line: hexOf({ l: 0.44, c: Math.min(c * 0.55, 0.09), h }), on: hexOf({ l: 0.2, c: Math.min(c * 0.2, 0.04), h }) }
  light.accent = readable({ l, c, h }, -0.01, [...grounds('light'), light.soft, light.on])
  dark.accent = readable({ l: Math.max(l, 0.7), c: Math.min(c, 0.14), h }, 0.01, [...grounds('dark'), dark.soft, dark.on])
  const line = (name, key) => `--${name}: light-dark(${light[key]}, ${dark[key]});`
  return [line('accent', 'accent'), line('on-accent', 'on'), line('accent-soft', 'soft'), line('accent-line', 'line')]
}

const SETTING = /^([ \t]*)--accent-from:\s*([^;]*);/m
// Hues that already say something on the page.
const TAKEN = { idea: 'the owner’s ideas', sugg: 'suggestions', good: 'what is finished', warn: 'what needs care', crit: 'what is stopped' }

/** tokens.css with the accent worked out: `{ css, problems, notes }`. */
export function withAccent(css) {
  const [, indent, value] = SETTING.exec(css) ?? []
  const seed = value?.trim().toLowerCase()
  if (!/^#[0-9a-f]{6}$/.test(seed ?? ''))
    return { css, problems: [`src/tokens.css: --accent-from is ${seed ? `"${seed}"` : 'missing'}; write one colour like #0862c1`], notes: [] }
  const themes = readTokens(css)
  const own = oklch(seed)
  const notes = []
  if (own.c < 0.04) notes.push('src/tokens.css: --accent-from is nearly grey, so links look like plain text')
  else
    for (const [name, meaning] of Object.entries(TAKEN)) {
      const other = themes.light.get(name)
      const apart = other ? Math.abs(((oklch(other).h - own.h + 540) % 360) - 180) : 180
      if (apart < 20) notes.push(`src/tokens.css: --accent-from has nearly the hue of --${name}, which stands for ${meaning}; another hue is easier to tell apart`)
    }
  return { css: css.replace(SETTING, (all) => [all, ...accentTokens(seed, themes).map((l) => indent + l)].join('\n')), problems: [], notes }
}
