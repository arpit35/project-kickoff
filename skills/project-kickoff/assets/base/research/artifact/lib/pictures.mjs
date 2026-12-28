// The pictures on the page: the drawings of the design record, and beside them the screenshots of what was
// built. Each gets a name of its own in dist/screens/; the page of one file holds them inside itself.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { drawingsOf, readDrawings, refOf, screensOf } from '../../plan/lib/check-screens.mjs'

const MB = 1024 * 1024
const LARGE = 600 * 1024 // a picture of a screen as WebP needs a tenth of it
/** All pictures of the page of one file together, unless `design.pictureLimitMB` says otherwise: a page on claude.ai may hold 16 MiB, and a picture grows by a third inside it. */
const LIMIT_MB = 10

const slug = (text) => String(text ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
const typeOf = (file) => ({ webp: 'image/webp', png: 'image/png' })[file.split('.').pop().toLowerCase()] ?? 'image/jpeg'

/** Width and height from the head of a WebP, PNG or JPEG file; null when it is none of them. */
export function pictureSize(data) {
  const ascii = (from, to) => data.toString('latin1', from, to)
  if (data.length > 24 && ascii(1, 4) === 'PNG') return { w: data.readUInt32BE(16), h: data.readUInt32BE(20) }
  if (data.length > 30 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') {
    const form = ascii(12, 16)
    if (form === 'VP8X') return { w: data.readUIntLE(24, 3) + 1, h: data.readUIntLE(27, 3) + 1 }
    if (form === 'VP8 ') return { w: data.readUInt16LE(26) & 0x3fff, h: data.readUInt16LE(28) & 0x3fff }
    if (form === 'VP8L') {
      const bits = data.readUInt32LE(21)
      return { w: (bits & 0x3fff) + 1, h: ((bits >> 14) & 0x3fff) + 1 }
    }
  }
  if (data[0] !== 0xff || data[1] !== 0xd8) return null
  // A JPEG is a row of blocks, each with its length; the one that starts the picture holds its size.
  for (let at = 2; at + 9 < data.length; at += 2 + data.readUInt16BE(at + 2)) {
    while (data[at + 1] === 0xff) at++
    if (data[at] !== 0xff) return null
    if (data[at + 1] >= 0xc0 && data[at + 1] <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(data[at + 1])) return { w: data.readUInt16BE(at + 7), h: data.readUInt16BE(at + 5) }
  }
  return null
}

/** The screens as the page draws them, without pictures: what the plan says about each one. */
export const screensForPage = (areas) =>
  screensOf(areas).map(({ ref, area, name, route, access, states, regions }) => ({
    id: ref, area, name, route: route ?? null, access: access ?? '', states: states ?? [],
    regions: (regions ?? []).map((region) => ({ ...region, ...(region.opens && { opens: refOf(region.opens, area) }) })),
    drawn: null, by: null, why: '', shots: [], built: [],
  }))

/**
 * Every screen of the plan with its pictures, and the pictures themselves by the name they get in dist/.
 * `plan` is the plan with the root and the settings of the project it lies in.
 */
export function readScreens(plan, problems, notes) {
  const pictures = new Map()
  const drawings = readDrawings(plan)
  if (drawings.problem) problems.push(`${drawings.file}: ${drawings.problem}`)
  const known = new Map(drawingsOf(plan, drawings).map((entry) => [entry.screen, entry]))
  const built = readBuilt(plan)
  const take = (path, name) => {
    let data
    try {
      data = readFileSync(join(plan.root, path))
    } catch {
      problems.push(`${path}: the picture is not there, and ${drawings.file} names it`)
      return null
    }
    const size = pictureSize(data)
    if (!size) return problems.push(`${path}: is no WebP, PNG or JPEG picture`), null
    if (data.length > LARGE) notes.push(`${path} has ${Math.round(data.length / 1024)} KB: save it as WebP, no wider than the page shows it`)
    const file = `screens/${name}.${path.split('.').pop().toLowerCase()}`
    pictures.set(file, data)
    return { file, ...size }
  }
  const byState = (list, name) => {
    const states = new Map()
    for (const { state, width, shows, file } of list) {
      const size = take(file, `${name}${state ? `-${slug(state)}` : ''}-${width}`)
      if (!size) continue
      if (!states.has(state)) states.set(state, { state, shows: shows ?? '', sizes: [] })
      states.get(state).sizes.push({ width: Number(width), ...size })
    }
    return [...states.values()].map((shot) => ({ ...shot, sizes: shot.sizes.sort((a, b) => b.width - a.width) }))
  }
  const screens = screensForPage(plan.areas).map((screen) => {
    const { drawn, by, why, pictures: drawnPictures } = known.get(screen.id)
    const slices = built.filter((picture) => picture.screen === screen.id)
    return {
      ...screen, drawn, by, why: why ?? '',
      // The screen as it usually is comes before its other states.
      shots: byState(drawnPictures.sort((a, b) => Number(a.state !== null) - Number(b.state !== null)), slug(screen.id)),
      built: [...new Set(slices.map((picture) => picture.slice))].map((slice) => ({ slice, shots: byState(slices.filter((picture) => picture.slice === slice), `${slug(slice)}-${slug(screen.id)}`) })),
    }
  })
  const unknown = built.filter((picture) => !picture.screen).map((picture) => picture.file)
  if (unknown.length)
    notes.push(`${unknown.slice(0, 5).join(', ')}${unknown.length > 5 ? ` and ${unknown.length - 5} more` : ''}: the name fits no screen and state of areas.json, so the page does not show it. A picture of what was built is called S-001-AAA-price-1440.png, or with a state S-001-AAA-price-waits-1440.png`)
  return { screens, pictures }
}

const REPORTS = 'research/delivery/reports'
/**
 * The screenshots of what was built, found by their name in the folder of the reports:
 * <slice>-<AREA>-<screen>[-<state>]-<width>.webp, such as S-012-AAA-price-waits-1440.webp. One that begins with a slice
 * and is called otherwise comes along without a screen, so that somebody hears of it.
 */
function readBuilt(plan) {
  let names
  try {
    names = readdirSync(join(plan.root, REPORTS)).sort()
  } catch {
    return []
  }
  const screens = screensOf(plan.areas)
  const found = []
  for (const name of names) {
    const [, slice, rest] = /^(S-\d{3,})-(.+)\.(?:webp|png|jpe?g)$/i.exec(name) ?? []
    if (!slice) continue
    const [, area = '', words, width] = /^([A-Z]{3})-([\w-]+)-(\d+)$/i.exec(rest) ?? []
    const fits = (screen) => [null, ...(screen.states ?? [])].find((state) => slug(`${screen.id} ${state ?? ''}`) === slug(words))
    const screen = screens.find((one) => one.area === area.toUpperCase() && fits(one) !== undefined)
    found.push({ slice: slice.toUpperCase(), screen: screen?.ref ?? null, state: screen ? fits(screen) : null, width, file: `${REPORTS}/${name}` })
  }
  return found
}

/**
 * The pictures for the page of one file: { files: { name: data URI }, left: [names] }. The widest picture of
 * every screen is always in it. The others follow while there is room: the other sizes, the other states,
 * and last what was built.
 */
export function embedded({ screens, pictures }, limitMB) {
  const names = [[], [], [], []]
  for (const { shots, built } of screens) {
    shots.forEach(({ sizes }, i) => sizes.forEach(({ file }, j) => names[i ? 2 : j ? 1 : 0].push(file)))
    for (const { shots: own } of built) for (const { sizes } of own) names[3].push(...sizes.map(({ file }) => file))
  }
  const room = (limitMB ?? LIMIT_MB) * MB
  const files = {}
  const left = []
  let used = 0
  names.forEach((group, i) => {
    for (const name of group) {
      const data = pictures.get(name)
      if (i && used + data.length > room) left.push(name)
      else {
        used += data.length
        files[name] = `data:${typeOf(name)};base64,${data.toString('base64')}`
      }
    }
  })
  return { files, left }
}
