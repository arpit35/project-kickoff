// The screens of the product and their drawings. areas.json says which screens there are and what stands
// where on them; docs/design/<name>/screens.json, beside the pictures, says which of them are drawn. This
// file reads both, holds them against each other, the slices and the folder of pictures, and tells a brief
// which pictures belong to its slice. README.md shows both forms.
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

import { designRecord } from '../../delivery/tools/lib/growing.mjs'
import { count, readText } from './cli.mjs'
import { CLOSED_SLICE, inPlanOrder, isLive } from './plan.mjs'
import { pathsMeet } from './write-sets.mjs'

/** Where a part of a screen can stand. "full" is the whole screen, or what works behind it and has no place. */
export const PLACES = ['top', 'left', 'center', 'right', 'bottom', 'drawer', 'modal', 'full']

const PICTURE = /\.(webp|png|jpe?g)$/i
const SCREEN_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/

const filled = (value) => typeof value === 'string' && value.trim() !== '' && !value.includes('[[FILL:')
const list = (value) => (Array.isArray(value) ? value : [])
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

// --- reading ---------------------------------------------------------------------------------------

/** Every screen of the plan, in the order of the areas. Its name everywhere else is `ref`: "AAA/price". */
export const screensOf = (areas) =>
  list(areas).flatMap((area) => list(area.screens).filter(isObject).map((screen) => ({ ...screen, ref: `${area.id}/${screen.id}`, area: area.id })))

/** The screen a region or a step leads to: "payment" in the same area, or "BBB/payment". */
export const refOf = (name, area) => (String(name).includes('/') ? String(name) : `${area}/${name}`)

/**
 * Where a slice puts the drawing of one screen: the draft, and a folder for its pictures. With paths of its own two
 * slices can draw at the same time; the list screens.json is a record that both may add to.
 */
export function placesOf(ref, record) {
  const name = ref.toLowerCase().replace('/', '-')
  return [`${record}/drafts/${name}.html`, `${record}/screens/${name}/**`]
}

/**
 * The list of drawings: { record, file, entries, problem }. `entries` is null while there is no list, and
 * every picture's path in it starts at the project's root.
 */
export function readDrawings({ root, config }) {
  const record = designRecord(root, config)
  const none = { record, file: record && `${record}/screens.json`, entries: null, problem: null }
  const text = record && readText(join(root, none.file))
  if (!text) return none
  let doc
  try {
    doc = JSON.parse(text)
  } catch (error) {
    return { ...none, problem: `is not valid JSON (${error.message})` }
  }
  if (!Array.isArray(doc?.screens) || !doc.screens.every(isObject)) return { ...none, problem: '"screens" must be a list of objects' }
  const at = (path) => `${record}/${String(path).replace(/^\.\//, '')}`
  const entries = doc.screens.map((entry) => ({
    ...entry,
    drawn: entry.drawn !== false,
    pictures: Object.entries(isObject(entry.pictures) ? entry.pictures : {}).map(([width, path]) => ({ width, file: at(path) })),
    ...(filled(entry.source) && { source: at(entry.source) }),
  }))
  return { ...none, entries }
}

/** The slices that build or change each screen, in plan order: "AAA/price" -> slices. */
function slicesByScreen(plan) {
  const found = new Map()
  for (const slice of inPlanOrder(plan))
    for (const ref of new Set(isLive(slice) ? list(slice.drawings) : [])) found.set(ref, [...(found.get(ref) ?? []), slice])
  return found
}

/** The slice that has to draw a screen without a picture: the first one still open that builds it. */
const drawerOf = (slices) => list(slices).find((slice) => !CLOSED_SLICE.includes(slice.status)) ?? null

/**
 * Every screen with what is known of its drawing. `drawn` is null while there is no list of drawings, or
 * the list does not name the screen; `by` is the slice that draws it.
 */
export function drawingsOf(plan, drawings = readDrawings(plan)) {
  const builders = slicesByScreen(plan)
  return screensOf(plan.areas).map((screen) => {
    const entries = list(drawings.entries).filter((entry) => entry.screen === screen.ref)
    const drawn = entries.filter((entry) => entry.drawn)
    const waiting = entries.find((entry) => !entry.drawn)
    return {
      screen: screen.ref,
      name: screen.name,
      route: screen.route ?? null,
      states: list(screen.states),
      drawn: drawn.length ? true : waiting ? false : null,
      pictures: drawn.flatMap(({ state = null, shows, pictures }) => pictures.map((picture) => ({ state, ...picture, shows }))),
      sources: [...new Set(drawn.map((entry) => entry.source).filter(Boolean))],
      keep: [...new Set(drawn.map((entry) => entry.keep).filter(filled))],
      by: drawn.length ? null : (drawerOf(builders.get(screen.ref))?.id ?? null),
      why: drawn.length ? null : (waiting?.why ?? null),
    }
  })
}

/** What the briefs of a slice say about its screens: drawingsOf, and `draws` where this slice draws the screen first. */
export const drawingsFor = (slice, plan, drawings = readDrawings(plan)) =>
  drawingsOf(plan, drawings)
    .filter(({ screen }) => list(slice.drawings).includes(screen))
    .map((entry) => ({ ...entry, draws: entry.by === slice.id }))

const isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile() ?? false

// --- checking --------------------------------------------------------------------------------------

/** `ctx` is what check.mjs hands to each of its parts: the plan, its indexes, and error, gap and note. */
export function checkScreens(ctx) {
  const { plan } = ctx
  const screens = new Map(screensOf(plan.areas).map((screen) => [screen.ref, screen]))
  checkForm(ctx, screens)
  for (const [where, area, name] of namedIn(plan))
    if (!screens.has(refOf(name, area))) ctx.error(where, `names the screen ${name}, which areas.json does not have`)
  if (!screens.size) return
  const drawings = readDrawings(plan)
  checkSlices(ctx, screens)
  checkDrawings(ctx, screens, drawings)
}

/** Everything that names a screen: [where, the area it stands in, the name]. */
function* namedIn(plan) {
  for (const { id, screens } of plan.areas)
    for (const screen of list(screens).filter(isObject))
      for (const region of list(screen.regions)) if (region?.opens) yield [`areas.json ${id}/${screen.id} "${region.name}"`, id, region.opens]
  for (const example of plan.examples) for (const step of list(example.steps)) if (step.screen) yield [`examples.json ${example.id} step ${step.n}`, null, step.screen]
  for (const step of plan.flow) if (step.screen) yield [`recommended-flow.json step ${step.n}`, step.area, step.screen]
  for (const slice of plan.slices) for (const name of list(slice.drawings)) yield [`slices.json ${slice.id} "drawings"`, null, name]
}

function checkForm(ctx, screens) {
  const { plan } = ctx
  // A plan from before there were screens stays sound. Settings with "design" ask a new one for them; an upgrade
  // brings those settings too, so they ask nothing of a plan that something was built from.
  const built = plan.slices.some((slice) => slice.status === 'validated')
  const wanted = (Boolean(plan.config.design) && !built) || plan.areas.some((area) => 'screens' in area)
  const withInterface = new Set(plan.slices.filter((s) => s.uiTooling).flatMap((s) => list(s.featureIds).map((id) => String(id).slice(0, 3))))
  const old = []
  for (const area of plan.areas) {
    const where = `areas.json ${area.id}`
    if (area.route !== undefined && area.route !== null && !filled(area.route)) ctx.error(where, '"route" must be text, or null')
    if ('screens' in area) {
      checkScreensOf(ctx, where, area)
      continue
    }
    if (area.route && wanted) ctx.gap(where, 'has an address and no "screens": say which screens it has and what stands where on them')
    else if (area.route) old.push(area.id)
    if (!Array.isArray(area.regions)) ctx.error(where, '"regions" must be a list')
    else if (!area.regions.every((region) => typeof region === 'string')) ctx.error(where, '"regions" has an entry that is not a text; parts with a place belong to a screen, in "screens"')
    else if (!area.regions.length && (area.route || withInterface.has(area.id))) ctx.gap(where, '"regions" is empty')
    else if (!area.regions.every(filled)) ctx.gap(where, '"regions" has an empty entry')
  }
  if (old.length) ctx.note('areas.json', `${old.join(', ')} ${old.length > 1 ? 'have' : 'has'} no "screens", so the review page can only list the parts and draw no screen`)

  if (!screens.size) return
  const placed = new Set([...screens.values()].flatMap((screen) => list(screen.regions).flatMap((region) => list(region?.featureIds))))
  const withScreens = new Set([...screens.values()].map((screen) => screen.area))
  const missing = plan.features.filter((f) => withScreens.has(f.area) && !placed.has(f.id))
  for (const f of missing) ctx.gap(`areas.json ${f.area}`, `no screen shows ${f.id}: name it in a region ("at": "full" when it works behind the screen)`)
}

function checkScreensOf(ctx, where, area) {
  if (!Array.isArray(area.screens) || !area.screens.every(isObject)) return ctx.error(where, '"screens" must be a list of objects')
  if (!area.screens.length) ctx.gap(where, '"screens" is empty; an area without a screen has "regions" instead')
  const seen = new Set()
  for (const screen of area.screens) {
    const at = `${where}/${screen.id}`
    if (!SCREEN_ID.test(screen.id ?? '')) ctx.error(where, `the screen id "${screen.id}" must look like price or price-list`)
    if (seen.has(screen.id)) ctx.error(where, `the screen ${screen.id} stands there twice`)
    seen.add(screen.id)
    if (!filled(screen.name)) ctx.gap(at, '"name" is empty')
    if (screen.route !== null && !(filled(screen.route) && screen.route.startsWith('/')))
      ctx.error(at, `"route" is ${JSON.stringify(screen.route)}; it must be an address that starts with "/", or null for a screen without one`)
    if (screen.states !== undefined && !(Array.isArray(screen.states) && screen.states.every(filled))) ctx.error(at, '"states" must be a list of texts')
    if (!Array.isArray(screen.regions) || !screen.regions.every(isObject)) {
      ctx.error(at, '"regions" must be a list of objects with "name" and "at"')
      continue
    }
    if (!screen.regions.length) ctx.gap(at, '"regions" is empty')
    for (const region of screen.regions) {
      if (!filled(region.name)) ctx.gap(at, 'a region has no "name"')
      if (!PLACES.includes(region.at)) ctx.error(at, `"${region.name}" stands at ${JSON.stringify(region.at)}; it must be one of ${PLACES.join(', ')}`)
      for (const id of list(region.featureIds)) if (!ctx.features.has(id)) ctx.error(at, `"${region.name}" names feature ${id}, which does not exist`)
    }
  }
}

function checkSlices(ctx, screens) {
  const { plan } = ctx
  const areas = new Set([...screens.values()].map((screen) => screen.area))
  for (const slice of plan.slices) {
    const where = `slices.json ${slice.id}`
    if (slice.drawings !== undefined && !Array.isArray(slice.drawings)) ctx.error(where, '"drawings" must be a list of screens, such as AAA/price')
    if (CLOSED_SLICE.includes(slice.status) || !slice.uiTooling || slice.drawings) continue
    if (list(slice.featureIds).some((id) => areas.has(String(id).slice(0, 3))))
      ctx.gap(where, 'has an interface and no "drawings": name the screens it builds or changes, or write [] when it changes none')
  }
}

function checkDrawings(ctx, screens, { record, file, entries, problem }) {
  const { plan } = ctx
  if (!record) return // no design is chosen yet, so nothing can be drawn
  if (problem) return ctx.error(file, problem)
  if (!entries) return ctx.gap(file, 'is missing: it says for every screen of areas.json which pictures show it, or why it is not drawn yet')
  for (const entry of entries) {
    const where = `${file} ${entry.screen}${entry.state ? ` "${entry.state}"` : ''}`
    if (!screens.has(entry.screen)) ctx.error(where, 'is drawn, and areas.json has no such screen: take the drawing away, or put the screen into the plan')
    else if (entry.drawn) checkPictures(ctx, where, entry, screens.get(entry.screen))
    else if (!filled(entry.why)) ctx.gap(where, 'is not drawn, and "why" is empty')
  }
  const named = new Set(entries.flatMap((entry) => entry.pictures.map((picture) => picture.file.toLowerCase())))
  for (const path of picturesIn(join(plan.root, record, 'screens')))
    if (!named.has(`${record}/screens/${path}`.toLowerCase())) ctx.error(`${record}/screens/${path}`, 'is a picture that no screen in screens.json names: name it there, or delete it')

  const order = new Map(slicesByScreen(plan))
  for (const { screen, states, drawn, pictures, by } of drawingsOf(plan, { entries })) {
    const where = `${file} ${screen}`
    const both = drawn && entries.some((entry) => entry.screen === screen && !entry.drawn)
    if (both) ctx.gap(where, 'has pictures and stands there as not drawn too')
    if (drawn === null) ctx.gap(where, 'is not in it: name its pictures, or write "drawn": false and why')
    if (drawn) {
      const left = states.filter((state) => !pictures.some((picture) => picture.state === state))
      if (left.length) ctx.note(where, `no picture shows it in the state ${left.map((state) => `"${state}"`).join(', ')}`)
    } else if (drawn === false) checkDrawer(ctx, where, screen, by, order.get(screen), record)
  }
  checkWide(ctx, record)
}

/** Two slices that may both write the whole folder of the design cannot run side by side, though each draws its own screens. */
function checkWide({ plan, note }, record) {
  const isWhole = (path) => `${record}/`.startsWith(`${String(path).replace(/\/\*{1,2}$/, '')}/`)
  const wide = plan.slices.filter((slice) => !CLOSED_SLICE.includes(slice.status) && list(slice.drawings).length && list(slice.writeSet).some(isWhole))
  if (wide.length < 2) return
  const names = wide.slice(0, 5).map((slice) => slice.id).join(', ')
  note('slices.json', `${count(wide.length, 'slice')} may write all of ${record} (${names}${wide.length > 5 ? ', …' : ''}), so no two of them can run side by side: name the paths of their screens instead, such as ${placesOf(wide[0].drawings[0], record).join(' and ')}`)
}

/** A screen without a picture needs the slice that draws it, and that slice needs the right to write there. */
function checkDrawer(ctx, where, screen, by, builders, record) {
  const done = list(builders).filter((slice) => CLOSED_SLICE.includes(slice.status))
  if (done.length) ctx.gap(where, `was built by ${done.map((slice) => slice.id).join(', ')} and has no picture: add the pictures of what was built`)
  else if (by) {
    if (!list(list(builders).find((slice) => slice.id === by).writeSet).some((path) => pathsMeet(path, `${record}/screens`)))
      ctx.gap(`slices.json ${by}`, `is the first to build ${screen}, which is not drawn: it draws it, so its write set needs ${placesOf(screen, record).join(' and ')}`)
  } else if (cutFeatures(ctx, screen)) ctx.gap(where, 'is not drawn, and no slice names it in "drawings", so nobody draws it')
}

/** True when a slice builds something that stands on this screen: before that, no slice can be named. */
function cutFeatures({ plan }, ref) {
  const screen = screensOf(plan.areas).find((one) => one.ref === ref)
  const onIt = new Set(list(screen?.regions).flatMap((region) => list(region.featureIds)))
  return plan.slices.some((slice) => isLive(slice) && slice.uiTooling && list(slice.featureIds).some((id) => onIt.has(id)))
}

function checkPictures(ctx, where, entry, screen) {
  if (!filled(entry.shows)) ctx.gap(where, '"shows" is empty: one sentence that says what the picture shows, also for those who cannot see it')
  if (entry.state && !list(screen.states).includes(entry.state)) ctx.gap(where, 'is a state that areas.json does not name for this screen')
  if (!entry.pictures.length) ctx.error(where, 'names no picture; a screen without one says "drawn": false and why')
  for (const { width, file } of entry.pictures) {
    if (!/^[1-9]\d*$/.test(width)) ctx.error(where, `"${width}" must be the width of the window in pixels, such as "1440"`)
    if (!PICTURE.test(file)) ctx.error(where, `${file} must be a WebP, PNG or JPEG picture`)
    else if (file.split('/').includes('..')) ctx.error(where, `${file} lies outside the design of record`)
    else if (!isFile(join(ctx.plan.root, file))) ctx.error(where, `names the picture ${file}, which is not there`)
  }
  if (entry.source && !isFile(join(ctx.plan.root, entry.source.replace(/[?#].*$/, '')))) ctx.error(where, `names the draft ${entry.source}, which is not there`)
}

function picturesIn(folder) {
  try {
    return readdirSync(folder, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && PICTURE.test(entry.name))
      .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1).replaceAll('\\', '/'))
      .sort()
  } catch {
    return []
  }
}
