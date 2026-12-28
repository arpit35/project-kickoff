// Sheet 03: the product by area with its screens and features, the worked examples, and the recommended flow.
const FILTERS = [
  ['origin', 'Where it comes from', choicesOf(Object.fromEntries(Object.entries(ORIGIN).map(([k, v]) => [k, v[0]])), FEATURES.map((f) => f.origin)), (f) => f.origin],
  ['release', w('Release'), RELEASES.map((r) => [r.id, r.title || r.id]), (f) => f.release],
  ['priority', 'Priority', choicesOf(PRIORITY, FEATURES.map((f) => f.priority)), (f) => f.priority],
  ['built', 'Progress', Object.entries(BUILT), (f) => builtState(f.id)],
  [
    'verdict',
    'Your verdict',
    [['keep', 'Keep'], ['change', 'Change'], ['cut', 'Cut'], ['none', 'Not reviewed']],
    (f) => RV.feature.get(f.id)?.verdict || 'none',
  ],
]
const PV = {
  area: null,
  screen: null,
  open: new Set(),
  more: false,
  q: '',
  on: Object.fromEntries(FILTERS.map(([k]) => [k, new Set()])),
}
const HAY = new Map(
  FEATURES.map((f) => [
    f.id,
    [f.id, f.title, f.oneLiner, f.simple, f.what, f.why, f.example].join(' ').toLowerCase(),
  ]),
)
const filterCount = () => FILTERS.reduce((n, [k]) => n + PV.on[k].size, 0) + (PV.q.trim() ? 1 : 0)
const matches = (f) =>
  PV.q
    .toLowerCase()
    .split(/\s+/)
    .every((w) => HAY.get(f.id).includes(w)) &&
  FILTERS.every(([k, , , get]) => !PV.on[k].size || PV.on[k].has(get(f)))
function clearFilters() {
  PV.q = ''
  for (const [k] of FILTERS) PV.on[k].clear()
}
const productNav = (here) =>
  `<nav class="seg pagenav" aria-label="Product">${[
    ['product', 'Areas and features', FEATURES.length],
    ['screens', 'Screens', SCREENS.length],
    ['examples', 'Examples', EXAMPLES.length],
    ['flow', 'Recommended flow', FLOW.length],
  ]
    .map(([id, l, n]) => `<a href="#${id}"${here === id ? ' aria-current="page"' : ''}>${l} <span class="k">${n}</span></a>`)
    .join('')}</nav>`

function viewProduct(r) {
  const feature = r.feature && FEAT.get(r.feature)
  PV.screen = r.screen || null
  if (feature) {
    SV.part.clear()
    if (!matches(feature)) {
      clearFilters()
      toast(`The filters were cleared to show ${feature.id}.`)
    }
    PV.open.add(feature.id)
    PV.area = feature.area
  } else if (r.screen) PV.area = SCR.get(r.screen).area
  else if (r.area) PV.area = r.area
  if (PV.area !== 'all' && !AREA.has(PV.area)) PV.area = AREAS[0]?.id || 'all'
  const head = pageHead('product', 'The product, area by area', 'Every feature says what it is, why it matters and the same thing again in plain words. The tag shows whether it was your idea or a suggestion.')
  if (!FEATURES.length && !AREAS.length)
    return `${head}${productNav('product')}${empty('No features yet.', 'They arrive with the plan, one area at a time.')}`
  const here = PV.area === 'all' ? 'Every area' : AREA.get(PV.area).name
  return `${head}${productNav('product')}
    <div class="scr-layout"><div>
      <button type="button" class="btn rail-toggle" data-act="rail" aria-expanded="false" aria-controls="rail">${esc(here)} ${ICON.chev}</button>
      <nav class="rail" id="rail" aria-label="Areas"></nav></div>
      <div style="min-width: 0"><div class="sheetbox filters">
        <div class="row"><label class="sr" for="fq">Filter features</label><input id="fq" class="input" type="search" autocomplete="off" placeholder="Filter features by words or id…" value="${esc(PV.q)}" />
          <button type="button" class="btn" data-act="more-filters" aria-expanded="${PV.more}" aria-controls="fgroups">Filters ${ICON.chev}</button>
          <button type="button" class="btn btn-ghost" data-act="clear-filters" id="fclear" hidden>Clear all</button></div>
        <div class="fgroups" id="fgroups"${PV.more ? '' : ' hidden'}></div></div>
      <div id="area-body"></div></div></div>${wordsSection()}`
}
// Redraws the parts that depend on the filters. The word field itself is never redrawn.
function renderProduct() {
  if (!$('#area-body')) return
  const active = filterCount()
  $('#fclear').hidden = !active
  $('#fgroups').innerHTML = FILTERS.map(([k, label, options, get]) => {
    const n = {}
    for (const f of FEATURES) n[get(f)] = (n[get(f)] || 0) + 1
    return `<div class="stack" role="group" aria-label="${esc(label)}" style="--gap: 6px"><span class="label">${esc(label)}</span><div class="fopts">${options
      .map(
        ([v, l]) =>
          `<button type="button" class="fopt" data-act="filter" data-k="${k}" data-v="${esc(v)}" aria-pressed="${PV.on[k].has(v)}">${esc(l)} <span class="k">${n[v] || 0}</span></button>`,
      )
      .join('')}</div></div>`
  }).join('')
  const railRow = (id, name, list) => {
    const hit = list.filter(matches).length
    return `<a href="#${id === 'all' ? 'product-all' : 'area-' + slug(id)}"${PV.area === id && !PV.screen ? ' aria-current="page"' : ''}><span class="k">${id === 'all' ? 'ALL' : esc(id)}</span><span>${esc(name)}</span><span class="k${active && hit ? ' is-hit' : ''}">${active ? `${hit}/${list.length}` : list.length}</span></a>${PV.area === id ? railScreens(id) : ''}`
  }
  $('#rail').innerHTML =
    railRow('all', 'Every area', FEATURES) + AREAS.map((a) => railRow(a.id, a.name, arr(featuresOf.get(a.id)))).join('')
  $('#area-body').innerHTML = PV.screen ? oneScreen(SCR.get(PV.screen)) : PV.area === 'all' ? allAreas() : oneArea(AREA.get(PV.area))
  refreshReview()
}
/** The screens of the area that is open, under its line in the list. */
const railScreens = (area) =>
  arr(screensOfArea.get(area)).map((s) => `<a class="rail-sub" href="${screenHref(s)}"${PV.screen === s.id ? ' aria-current="page"' : ''}><span></span><span>${esc(s.name)}</span></a>`).join('')
const noMatch = () =>
  `<div class="empty" style="margin-top: 16px"><b>No feature matches.</b><span>Try fewer words, or <button type="button" class="btn btn-ghost" data-act="clear-filters">clear the filters</button></span></div>`
function allAreas() {
  const groups = [...AREAS.map((a) => [a, arr(featuresOf.get(a.id)).filter(matches)])].filter(([, l]) => l.length)
  return (
    groups
      .map(
        ([a, l]) =>
          `<div class="scr-group"><span class="fid">${esc(a.id)}</span><h2 class="h2"><a href="#area-${slug(a.id)}">${esc(a.name)}</a></h2><span class="muted">${plural(l.length, 'feature')}</span></div><div class="flist">${l.map(featureCard).join('')}</div>`,
      )
      .join('') || noMatch()
  ) + parkedFold(arr(R.parked))
}
function oneArea(a) {
  const all = arr(featuresOf.get(a.id))
  const shown = all.filter(matches)
  const i = AREAS.indexOf(a)
  const link = (x, words) =>
    x ? `<a href="#area-${slug(x.id)}"><span class="label">${words}</span><span>${esc(x.name)}</span></a>` : ''
  const screens = arr(screensOfArea.get(a.id))
  const parked = arr(R.parked).filter((x) => x.area === a.id)
  const none = parked.length
    ? empty('Nothing of this area is part of this build.', 'What was thought of stands below, each with its reason.')
    : empty('No features in this area yet.', 'They arrive with the plan.')
  const placed = new Set(screens.flatMap(featuresOn))
  const loose = ['On no screen', all.filter((f) => !placed.has(f.id)).map((f) => f.id)]
  // An area with one screen is that screen; with several, each has a card, and the features stand under its name.
  const cards = () =>
    screens.length === 1 && !loose[1].length
      ? screenFeatures(screens[0])
      : screens.length
        ? featureGroups([...screens.map((s) => [`<a href="${screenHref(s)}">${esc(s.name)}</a>`, featuresOn(s)]), loose], a.id)
        : `<div class="flist">${shown.map(featureCard).join('')}</div>`
  return `<div class="stack">
      <div class="row"><span class="tag tag-mono tag-inverse">${esc(a.id)}</span><h2 class="h1">${esc(a.name)}</h2></div>
      <p class="lede">${inl(a.purpose)}</p>
      ${kv([['Who uses it', inl(a.whoUsesIt)], ['Address', a.route ? `<code>${esc(a.route)}</code>` : '']], 'kv-s')}
      ${screens.length === 1 ? screenBody(screens[0]) : screens.length ? screenCards(screens) : madeOf(a)}</div>
    <p class="muted small" style="margin-top: 18px">${plural(all.length, 'feature')}${shown.length !== all.length ? `, ${shown.length} shown` : ''}</p>
    ${shown.length ? cards() : all.length ? noMatch() : none}
    ${parkedFold(parked, !all.length)}
    <nav class="pager" aria-label="Area by area">${link(AREAS[i - 1], '← Previous area')}${link(AREAS[i + 1], 'Next area →')}</nav>`
}
/** The parts of an area whose screens nobody described: a command, a library, or a plan from before there were screens. */
const madeOf = (a) =>
  arr(a.regions).length ? `<div class="sheetbox pad stack" style="--gap: 6px"><span class="label">What it is made of</span>${list(a.regions)}</div>` : ''
/** What the plan names and does not build. It is in no count. Where there is nothing else, the list is open. */
const parkedFold = (rows, open) =>
  rows.length
    ? `<div class="xps" style="margin-top: 22px">${xp('Not part of this build', rows.length, `<ul class="lines">${rows.map((x) => `<li><span><span class="k">${esc(x.id)}</span> <b>${esc(x.title)}</b></span>${x.simple ? `<span>${inl(x.simple)}</span>` : ''}<span class="muted">Why not: ${inl(x.why)}</span></li>`).join('')}</ul>`, open)}</div>`
    : ''
/** The words of this project, from the table in the vision brief. */
const wordsSection = () =>
  arr(R.words).length ? section('product-words', 'Words we use', '', `<div class="sheetbox pad">${`<dl class="kv kv-s">${R.words.map((x) => `<dt>${esc(x.word)}</dt><dd>${inl(x.meaning)}${x.not ? ` <span class="muted small">Not: ${inl(x.not)}</span>` : ''}</dd>`).join('')}</dl>`}</div>`) : ''

function featureCard(f) {
  const open = PV.open.has(f.id)
  const state = builtState(f.id)
  return `<article class="sheetbox fcard${open ? ' is-open' : ''}" id="feature-${slug(f.id)}">
    <div class="fmain"><div class="row" style="--gap: 6px"><a class="fid" href="#feature-${slug(f.id)}">${esc(f.id)}</a>${originTag(f.origin)}${tag(PRIORITY[f.priority] || asWords(f.priority), f.priority === 'must' ? 'tag-strong' : '')}${tag(f.release, 'tag-mono')}${tag(BUILT[state], state === 'built' ? 't-good' : 'tag-outline')}</div>
      <h3 class="h3">${esc(f.title)}</h3><p style="color: var(--ink-2)">${inl(f.oneLiner)}</p></div>
    <div class="fbar"><button type="button" class="btn" data-act="feature" data-id="${esc(f.id)}" aria-expanded="${open}" aria-controls="fb-${slug(f.id)}">Details ${ICON.chev}</button>${reviewSlot('feature', f.id)}</div>
    <div class="fbody" id="fb-${slug(f.id)}"${open ? '' : ' hidden'}>${open ? featureBody(f) : ''}</div></article>`
}
function featureBody(f) {
  const from = [...arr(f.visionRefs).map((x) => (VISION.has(x) ? cite(x) : `your brief ${x}`)), ...arr(f.researchRefs), ...arr(f.gapRefs)]
  return `${f.simple ? `<p class="plain">${inl(f.simple)}</p>` : ''}
    ${kv([['What it is', inl(f.what)], ['Why it matters', inl(f.why)], ['For example', inl(f.example)], ['Comes from', from.length > 1 ? list(from) : from.map(inl).join('')]])}
    <div class="xps">${xpList('How it behaves', f.behaviour)}${xpList('States', f.states)}${xpList('Done when', f.acceptance)}${xpText(w('Observability'), f.observability)}${xpText('Security', f.security)}${xpList('Risks', f.risks)}${xpList('Open questions', f.openQuestions)}</div>
    ${kv([['Until then', inl(f.until)], ['On the screens', refs(screensWith.get(f.id))], ['Depends on', refs(f.dependsOn)], ['Needed by', refs(neededBy.get(f.id))], ['Decisions', refs(decisionsOf.get(f.id))], ['Built in', refs(arr(slicesOf.get(f.id)).map((s) => s.id), true)]])}`
}

// ------------------------------------------------------------------ examples and flow
const steps = (rows, n, title, body) =>
  `<ol class="tl">${rows.map((x, i) => `<li><span class="n">${esc(n(x, i))}</span><div class="stack"><h3 class="h3">${title(x)}</h3>${body(x)}</div></li>`).join('')}</ol>`
function viewExamples() {
  const head = pageHead('product', 'The product in use', 'Made-up people using the product from start to finish, with the features each step needs.') + productNav('examples')
  if (!EXAMPLES.length) return head + empty('No examples yet.', 'They arrive with the plan.')
  return (
    head +
    (EXAMPLES.length > 1 ? `<nav class="subnav" aria-label="Examples">${EXAMPLES.map((e) => `<a class="chip" href="#example-${slug(e.id)}"><span class="mono">${esc(e.id)}</span><span class="ct">${esc(e.title)}</span></a>`).join('')}</nav>` : '') +
    EXAMPLES.map((e) =>
      section(
        `example-${slug(e.id)}`,
        `${esc(e.id)} · ${esc(e.title)}`,
        '',
        `<div class="sheetbox pad">${kv([['Who', inl(e.persona?.who)], ['Wants', inl(e.persona?.goal)], ['Knows', inl(e.persona?.experience)]], 'kv-s')}</div>${steps(arr(e.steps), (s, i) => s.n ?? i + 1, (s) => esc(s.title), (s) => `<p>${inl(s.what)}</p>${stepScreen(s)}${refs(s.featureIds)}`)}`,
      ),
    ).join('')
  )
}
function viewFlow() {
  const head = pageHead('product', 'The recommended flow', 'The path a new user should take through the product, and why in this order.') + productNav('flow')
  if (!FLOW.length && !FIRST5.length) return head + empty('No flow yet.', 'It arrives with the plan.')
  const first = FIRST5.length
    ? section('flow-first', 'The first five minutes', '', `<div class="sheetbox pad">${kv(FIRST5.map((x) => [x.time, inl(x.what)]), 'kv-s')}</div>`)
    : ''
  const body = (x) => `<p>${inl(x.what)}</p>${x.why ? `<p class="small muted">${inl(x.why)}</p>` : ''}${stepScreen(x)}${refs([x.area, ...arr(x.featureIds)].filter(Boolean))}`
  const path = (rows) => steps(rows, (x, i) => x.n ?? i + 1, (x) => esc(x.title), body)
  return `${head}${path(FLOW)}${first}${changedFlow(path)}`
}
/** The order the owner had in mind, beside the recommended one, with the reason for every change. */
function changedFlow(path) {
  const [own, changes] = [arr(R.ownerFlow), arr(R.changes)]
  if (!own.length && !changes.length) return ''
  const row = (x) => `<li><span><span class="muted">You had:</span> ${inl(x.from)}</span><span><span class="muted">Recommended:</span> <b>${inl(x.to)}</b></span><span>${inl(x.why)}</span>${x.source ? `<span class="small muted">${source(x.source)}</span>` : ''}</li>`
  return section(
    'flow-changes',
    'Your order, and what changed',
    changes.length ? plural(changes.length, 'change') : '',
    `${changes.length ? `<div class="sheetbox pad"><ul class="lines">${changes.map(row).join('')}</ul></div>` : ''}${own.length ? `<div class="xps">${xp('The order you had in mind', own.length, path(own), !changes.length)}</div>` : ''}`,
  )
}
