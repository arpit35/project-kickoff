// The screens of the product: the real picture where one is drawn, and always a plan of what stands
// where, drawn from the places the plan gives and never from the meaning of a word. A screen without a
// picture says why, and which slice draws it.
const PLACE = {
  top: 'at the top', left: 'on the left', center: 'in the middle', right: 'on the right', bottom: 'at the bottom',
  drawer: 'slides in from the side', modal: 'opens on top', full: 'across the whole screen, or behind it',
}
const SV = { shot: new Map(), part: new Map(), zoom: null }
const isDrawn = (s) => s.shots.length > 0
// False while nobody has listed the drawings: then nothing is said to be missing.
const KNOWS_DRAWINGS = SCREENS.some((s) => s.drawn !== null)
const screensOfArea = new Map()
const screensWith = new Map() // feature → the screens it stands on
const featuresOn = (s) => [...new Set(arr(s.regions).flatMap((part) => arr(part.featureIds)))]
for (const s of SCREENS) {
  push(screensOfArea, s.area, s)
  for (const id of featuresOn(s)) push(screensWith, id, s.id)
}
const screenHref = (s) => '#screen-' + slug(s.id)
// The page of one file holds its pictures in PICTURES; the page beside its files loads them from there.
const urlOf = (file) => (window.PICTURES ? window.PICTURES[file] || '' : file || '')
const img = (size, alt) => `<img src="${urlOf(size.file)}" alt="${esc(alt)}" width="${size.w}" height="${size.h}" loading="lazy" decoding="async">`
/** By the window it was taken in: a long page makes a tall picture of a wide window too. */
const isPhone = (size) => size.width < 700
const whoDraws = (s) =>
  s.by ? `${w('Slice')} <a href="#slice-${slug(s.by)}">${esc(s.by)}</a> draws it. ${statusPill(SLI.get(s.by)?.status)}` : w('No slice draws it yet.')

// ------------------------------------------------------------------ the plan of a screen
/** Its parts where they stand. The more features a part holds, the larger it is. `small` is for a card. */
function planOf(s, small = false) {
  const parts = arr(s.regions).map((part, i) => ({ ...part, i }))
  if (!parts.length) return `<p class="muted small">${small ? '' : 'The plan does not say yet what stands on it.'}</p>`
  const box = (part) => {
    const n = arr(part.featureIds).length
    const open = SCR.get(part.opens)
    const inner = small
      ? `<b>${esc(part.name)}</b>`
      : `<button type="button" data-act="part" data-id="${esc(s.id)}" data-i="${part.i}" aria-pressed="${SV.part.get(s.id) === part.i}"><b>${esc(part.name)}</b><span class="k">${n ? plural(n, 'feature') : 'no feature of its own'}</span></button>${open ? `<a class="small" href="${screenHref(open)}">Opens ${esc(open.name)}</a>` : ''}`
    return `<div class="pl-box" style="--n: ${Math.sqrt(n + 1).toFixed(2)}">${inner}</div>`
  }
  const at = (place) => parts.filter((part) => part.at === place).map(box).join('')
  const col = (place) => (at(place) ? `<div class="pl-col pl-${place}">${at(place)}</div>` : '')
  const row = (place) => (at(place) ? `<div class="pl-row pl-${place}">${at(place)}</div>` : '')
  const mid = ['left', 'center', 'right', 'drawer'].map(col).join('')
  // With nothing in the middle the last part takes the room that is left, so that no hole gapes there.
  const inside = `${row('top')}${mid ? `<div class="pl-mid">${mid}</div>` : ''}${row('modal')}${row('bottom')}`
  const bar = s.route ? `<i></i><i></i><i></i><span>${esc(s.route)}</span>` : `<span>${esc(s.name)}</span>`
  return `<div class="plan"><div class="pl-bar">${bar}</div><div class="pl-body${mid ? '' : ' pl-open'}">${inside}${row('full')}</div></div>`
}
function thumb(s) {
  const size = s.shots[0]?.sizes[0]
  return size && urlOf(size.file)
    ? `<span class="thumb${isPhone(size) ? ' thumb-s' : ''}">${img(size, '')}</span>`
    : `<div class="thumb thumb-plan" aria-hidden="true">${planOf(s, true)}</div>`
}
const screenCard = (s) =>
  `<a class="sheetbox scr-card" href="${screenHref(s)}">${thumb(s)}<span class="scr-words"><b>${esc(s.name)}</b><span class="small muted">${s.route ? esc(s.route) : 'no address of its own'}</span><span class="row" style="--gap: 6px">${
    isDrawn(s) ? tag('Drawn', 't-good') : KNOWS_DRAWINGS ? tag(s.by ? w(`Slice ${s.by} draws it`) : 'Not drawn yet', s.by ? '' : 't-warn') : ''
  }${s.built.length ? tag('Built', 't-good') : ''}</span></span></a>`
const screenCards = (screens) => `<div class="scr-cards">${screens.map(screenCard).join('')}</div>`
/** A small picture beside a step of an example or of the flow. */
function stepScreen(step) {
  const s = SCR.get(String(step.screen ?? '').includes('/') ? step.screen : `${step.area}/${step.screen}`)
  return s ? `<a class="step-shot" href="${screenHref(s)}">${thumb(s)}<span class="small">${esc(s.name)}</span></a>` : ''
}

// ------------------------------------------------------------------ the pictures of a screen
const NOT_INSIDE = 'This picture is not in this one file, which it would make too large. The page in the folder <code>dist</code> shows it.'
const stateOf = (shot) => shot.state || 'As usual'
function pictureButton(s, shot, size) {
  const small = isPhone(size) ? ' shot-s' : ''
  if (!urlOf(size.file)) return `<p class="shot shot-none${small}">${NOT_INSIDE}</p>`
  return `<button type="button" class="shot${small}" data-act="zoom" data-id="${esc(s.id)}" data-file="${esc(size.file)}">${img(size, shot.shows || s.name)}<span class="sr">Open it large, ${size.width} pixels wide</span></button>`
}
/** One screen in one of its states, wide and on a phone side by side, with the choice of the state above. */
function shotFigure(s, key, shots, title) {
  const chosen = Math.min(SV.shot.get(key) || 0, shots.length - 1)
  const shot = shots[chosen]
  const choice = shots
    .map((x, i) => `<button type="button" class="fopt" data-act="shot" data-k="${esc(key)}" data-i="${i}" aria-pressed="${i === chosen}">${esc(stateOf(x))}</button>`)
    .join('')
  return `<figure class="stack"><h3 class="h3">${title}</h3>${shots.length > 1 || shot.state ? `<div class="fopts" role="group" aria-label="State of the screen">${choice}</div>` : ''}
    <div class="shots">${shot.sizes.map((size) => pictureButton(s, shot, size)).join('')}</div>${shot.shows ? `<figcaption class="small muted">${esc(shot.shows)}</figcaption>` : ''}</figure>`
}
function screenBody(s) {
  const drawn = isDrawn(s) ? shotFigure(s, s.id, s.shots, 'As drawn') : ''
  const made = s.built.map((b) => shotFigure(s, `${s.id} ${b.slice}`, b.shots, `As built by <a href="#slice-${slug(b.slice)}">${esc(b.slice)}</a> ${statusPill(SLI.get(b.slice)?.status)}`))
  const last = made.pop() || ''
  const missing = !drawn && KNOWS_DRAWINGS ? `<div class="banner">${ICON.info}<div class="stack" style="--gap: 4px"><b>Not drawn yet.</b>${s.why ? `<span>${inl(s.why)}</span>` : ''}<span>${whoDraws(s)}</span></div></div>` : ''
  return `${kv([['Address', s.route ? `<code>${esc(s.route)}</code>` : ''], ['Who gets in', inl(s.access)], ['Its states', arr(s.states).length ? esc(s.states.join(', ')) : '']], 'kv-s')}
    ${missing}${drawn && last ? `<div class="pair">${drawn}${last}</div>` : drawn + last}${xp('As built before', made.length, made.join(''))}
    <figure class="stack"><h3 class="h3">What stands where</h3>${planOf(s)}<figcaption class="small muted">Drawn from the plan; it is not the design. Press a part to see only its features. The more it holds, the larger it is.</figcaption></figure>`
}

// ------------------------------------------------------------------ one screen, and all of them
/**
 * Features in groups, `[title, ids]`. Each one is a card where it comes first; where it comes again, or
 * belongs to another area, it is a short link.
 */
function featureGroups(groups, area) {
  const seen = new Set()
  return groups
    .map(([title, ids]) => {
      const mine = ids.map((id) => FEAT.get(id)).filter((f) => f && matches(f))
      const cards = mine.filter((f) => f.area === area && !seen.has(f.id))
      const again = mine.filter((f) => !cards.includes(f)).map((f) => f.id)
      for (const f of cards) seen.add(f.id)
      return mine.length
        ? `<div class="scr-part"><h3 class="h3">${title}</h3>${again.length ? `<div class="row small muted"><span>Also here:</span>${refs(again)}</div>` : ''}${cards.length ? `<div class="flist">${cards.map(featureCard).join('')}</div>` : ''}</div>`
        : ''
    })
    .join('')
}
function screenFeatures(s) {
  const chosen = SV.part.get(s.id)
  const parts = arr(s.regions)
  const groups = parts.filter((_, i) => chosen === undefined || i === chosen).map((part) => [`${esc(part.name)} <span class="muted small">${PLACE[part.at] || ''}</span>`, arr(part.featureIds)])
  const only = parts[chosen]
  const note = only ? `Only what belongs to “${esc(only.name)}”. <button type="button" class="btn btn-ghost" data-act="part" data-id="${esc(s.id)}" data-i="${chosen}">Show every part</button>` : ''
  const cards = featureGroups(groups, s.area)
  return `<p class="muted small" role="status">${note}</p>${cards || (only && !arr(only.featureIds).length ? '<p class="muted">This part has no feature of its own.</p>' : featuresOn(s).length ? noMatch() : '')}`
}
function oneScreen(s) {
  const a = AREA.get(s.area)
  const i = SCREENS.indexOf(s)
  const link = (x, words) => (x ? `<a href="${screenHref(x)}"><span class="label">${words}</span><span>${esc(x.name)}</span></a>` : '')
  return `<div class="stack scr-one" id="screen-${slug(s.id)}"><p class="small"><a href="#screens">Every screen</a> / <a href="#area-${slug(s.area)}">${esc(a?.name || s.area)}</a></p>
      <h2 class="h1">${esc(s.name)}</h2>${screenBody(s)}</div>
    ${screenFeatures(s)}
    <nav class="pager" aria-label="Screen by screen">${link(SCREENS[i - 1], '← Previous screen')}${link(SCREENS[i + 1], 'Next screen →')}</nav>`
}
function undrawnSection() {
  const rows = SCREENS.filter((s) => !isDrawn(s))
  if (!KNOWS_DRAWINGS || !rows.length) return ''
  return section(
    'screens-undrawn',
    'Not drawn yet',
    `${rows.length} of ${plural(SCREENS.length, 'screen')}`,
    `<div class="sheetbox pad"><ul class="lines">${rows
      .map((s) => `<li><span><a href="${screenHref(s)}"><b>${esc(s.name)}</b></a> <span class="k">${esc(AREA.get(s.area)?.name || s.area)}</span></span>${s.why ? `<span>${inl(s.why)}</span>` : ''}<span class="small muted">${whoDraws(s)}</span></li>`)
      .join('')}</ul></div>`,
  )
}
function viewScreens() {
  const head = pageHead('product', 'Every screen', 'Press one to see it large, with everything that stands on it. Where a screen is not drawn yet, a plan shows its parts in their places.') + productNav('screens')
  if (!SCREENS.length) return head + empty('No screens yet.', 'The plan names them area by area. A product without screens, such as a command or a library, shows its parts with each area.')
  const drawn = SCREENS.filter(isDrawn).length
  const left = SCREENS.length - drawn
  const down = left ? ` <a href="#screens-undrawn">${left} not drawn yet</a>` : ''
  return `${head}<p class="muted">${KNOWS_DRAWINGS ? `${drawn} of ${plural(SCREENS.length, 'screen')} drawn.${down}` : 'The drawings come with the design. Until then you see the plan of each screen.'}</p>
    <div class="scr-sets">${AREAS.filter((a) => screensOfArea.has(a.id)).map(screenSet).join('')}</div>
    ${undrawnSection()}`
}
/** The screens of one area under its name, as wide as its cards, so that small areas share a row. */
function screenSet(a) {
  const screens = screensOfArea.get(a.id)
  const id = `screens-${slug(a.id)}`
  return `<section class="scr-set" id="${id}" aria-labelledby="${id}-h" style="--n: ${screens.length}"><div class="scr-set-h"><h2 class="h3" id="${id}-h">${esc(a.name)}</h2><span class="muted small">${plural(screens.length, 'screen')}</span></div>${screens.map(screenCard).join('')}</section>`
}

// ------------------------------------------------------------------ one picture, large
/** Every picture of a screen that this page holds, in the order the large view walks through them. */
const walkOf = (s) =>
  [
    ...s.shots.map((shot) => ({ ...shot, from: 'As drawn' })),
    ...s.built.flatMap((b) => b.shots.map((shot) => ({ ...shot, from: `As built by ${b.slice}` }))),
  ].flatMap(({ sizes, ...shot }) => sizes.filter((size) => urlOf(size.file)).map((size) => ({ ...shot, ...size })))
function drawZoom(step = 0) {
  const s = SCR.get(SV.zoom.id)
  const walk = walkOf(s)
  const i = Math.max(0, Math.min(walk.length - 1, walk.findIndex((x) => x.file === SV.zoom.file) + step))
  const now = walk[i]
  SV.zoom.file = now.file
  const move = (by, words) => `<button type="button" class="btn" data-act="zoom-step" data-by="${by}"${walk[i + by] ? '' : ' disabled'}>${words}</button>`
  $('#zoom').innerHTML = `<div class="zoom-bar"><p role="status"><b>${esc(s.name)}</b> <span class="small muted">${esc(now.from)} · ${esc(stateOf(now))} · ${now.width} wide · ${i + 1} of ${walk.length}</span></p><div class="row">${move(-1, '← Before')}${move(1, 'Next →')}<button type="button" class="btn btn-primary" data-act="zoom-close">Close</button></div></div>
    <div class="zoom-body" tabindex="0" role="region" aria-label="The picture">${img(now, now.shows || s.name)}</div>${now.shows ? `<p class="small muted">${esc(now.shows)}</p>` : ''}`
}
function openZoom(id, file) {
  SV.zoom = { id, file }
  drawZoom()
  const box = $('#zoom')
  if (!box.open) box.showModal?.()
}
function stepZoom(by) {
  drawZoom(by)
  const button = $$('#zoom [data-act="zoom-step"]').find((b) => Number(b.dataset.by) === by)
  ;(button?.disabled ? $('#zoom [data-act="zoom-close"]') : button)?.focus()
}
