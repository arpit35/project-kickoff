// Colours as numbers, for the test of the design tokens: jsdom paints nothing, so contrast is worked out from what the
// stylesheet says. OKLCH to sRGB after Björn Ottosson (https://bottosson.github.io/posts/oklab/), contrast after WCAG 2.2.

/** Red, green, blue as the screen gets them, 0 to 1, and how opaque. Below 0 or above 1 is outside what sRGB can show. */
export type Colour = { rgb: [number, number, number]; alpha: number }

const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})?$/i
const OKLCH = /^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+(-?[\d.]+)(?:deg)?\s*(?:\/\s*([\d.]+)(%?)\s*)?\)$/i

const encoded = (linear: number) =>
  linear <= 0.0031308 ? 12.92 * linear : 1.055 * Math.max(0, linear) ** (1 / 2.4) - 0.055
const linear = (channel: number) => (channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4)

function fromOklch(l: number, c: number, h: number): Colour['rgb'] {
  const a = c * Math.cos((h * Math.PI) / 180)
  const b = c * Math.sin((h * Math.PI) / 180)
  const long = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const medium = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const short = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    encoded(4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short),
    encoded(-1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short),
    encoded(-0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short),
  ]
}

/** Reads `#rrggbb`, `#rrggbbaa` and `oklch(L C H / A)`. Null for any other way to write a colour, and for what is none. */
export function parseColour(text: string): Colour | null {
  const hex = HEX.exec(text.trim())
  if (hex) {
    const [red = 0, green = 0, blue = 0, alpha = 255] = hex.slice(1).flatMap((two) => (two ? [parseInt(two, 16)] : []))
    return { rgb: [red / 255, green / 255, blue / 255], alpha: alpha / 255 }
  }
  const found = OKLCH.exec(text.trim())
  if (!found) return null
  const part = (value: string | undefined, percent: string | undefined) => Number(value) / (percent ? 100 : 1)
  const [, l, lPercent, c, h, a = '1', aPercent] = found
  return { rgb: fromOklch(part(l, lPercent), Number(c), Number(h)), alpha: part(a, aPercent) }
}

/** Whether a screen can show it. A browser moves any other colour, and with it the lightness that contrast depends on. */
export const isShowable = ({ rgb }: Colour) => rgb.every((channel) => channel >= -0.002 && channel <= 1.002)

const luminance = (rgb: Colour['rgb']) => {
  const [red, green, blue] = rgb.map((channel) => linear(Math.min(1, Math.max(0, channel)))) as Colour['rgb']
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

/** The contrast of one colour on another, 1 to 21. A front that lets the back through is first mixed with it. */
export function contrast(front: Colour, back: Colour): number {
  const mixed = front.rgb.map((channel, i) => channel * front.alpha + (back.rgb[i] ?? 0) * (1 - front.alpha))
  const [a, b] = [luminance(mixed as Colour['rgb']), luminance(back.rgb)]
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}
