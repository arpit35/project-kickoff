// The head to head: capabilities down, products across, our own plan first. Our column is worked out
// from the slices, so it moves as the project is built. One tab stop; the arrow keys move inside.
const LEVEL_GLYPH = {
  full: '<circle cx="6" cy="6" r="4.6" fill="currentColor"/>',
  partial: `<circle cx="6" cy="6" r="4.6" ${LINE}/><path d="M6 1.4a4.6 4.6 0 0 1 0 9.2z" fill="currentColor"/>`,
  none: `<circle cx="6" cy="6" r="4.6" ${LINE}/>`,
  unknown: `<path d="M3 6h6" ${LINE} stroke-linecap="round"/>`,
}
const levels = arr(MATRIX.levels)
const levelName = (id) => levels.find((l) => l.id === id)?.name || id
const levelTag = (id) =>
  `<span class="lv lv-${esc(id)}">${svg(LEVEL_GLYPH[id] || LEVEL_GLYPH.unknown)}${esc(levelName(id))}</span>`
const OURS = {
  built: ['Built', 'full'],
  partly: ['Partly built', 'partial'],
  planned: ['Planned', 'none'],
  missing: ['Not planned', 'unknown'],
}
const oursTag = (k) => `<span class="lv lv-${k}">${svg(LEVEL_GLYPH[OURS[k][1]])}${OURS[k][0]}</span>`
const HH = {
  caps: arr(MATRIX.capabilities),
  products: arr(MATRIX.competitors),
  q: '',
  sel: null,
}
const productName = (id) => COMP.get(id)?.name || id
const rating = (product, cap) => product.ratings?.[cap] || { level: 'unknown', note: '', source: '' }
function ourStatus(capId) {
  const ids = arr(MATRIX.ours?.[capId]?.featureIds).filter((id) => FEAT.has(id))
  if (!ids.length) return 'missing'
  const states = ids.map(builtState)
  if (states.every((s) => s === 'built')) return 'built'
  return states.some((s) => s === 'built' || s === 'partly') ? 'partly' : 'planned'
}
const fullIn = (capId) => HH.products.filter((p) => rating(p, capId).level === 'full')

function matrixSection() {
  if (!HH.caps.length || !HH.products.length)
    return section('research-matrix', 'Head to head', '', empty('No comparison yet.', 'It rates every competitor on every capability from public sources, beside what this plan covers.'))
  const names = (rows) => rows.map((c) => `<li><button type="button" class="btn btn-ghost" data-act="hh-open" data-r="${esc(c.id)}">${esc(c.name)}</button></li>`).join('')
  const open = HH.caps.filter((c) => ourStatus(c.id) !== 'missing' && !fullIn(c.id).length)
  const lacking = HH.caps.filter((c) => ourStatus(c.id) === 'missing' && fullIn(c.id).length)
  const box = (title, rows, none) =>
    `<div class="sheetbox item"><h3 class="h3">${title} <span class="k">${rows.length}</span></h3>${rows.length ? `<ul class="chips" style="list-style: none; padding: 0">${names(rows)}</ul>` : `<p class="muted">${none}</p>`}</div>`
  return section(
    'research-matrix',
    'Head to head',
    `${plural(HH.products.length, 'product')}, ${plural(HH.caps.length, 'capability', 'capabilities')}${MATRIX.asOf ? `, as of ${day(MATRIX.asOf)}` : ''}`,
    `${MATRIX.method ? `<p class="prose muted">${inl(MATRIX.method)}</p>` : ''}
    <div class="twocol">${box('We plan it, nobody offers it in full', open, 'Every capability in this plan is offered in full by someone already.')}${box('Others offer it, we do not plan it', lacking, 'Nothing: the plan covers every capability a competitor offers in full.')}</div>
    <div class="row"><label class="sr" for="hh-q">Filter products</label><input id="hh-q" class="input" style="max-width: 320px" type="search" placeholder="Filter products…" autocomplete="off" value="${esc(HH.q)}" /></div>
    <div class="legend" aria-label="Legend">${levels.map((l) => `<span title="${esc(l.meaning)}">${levelTag(l.id)}</span>`).join('')}<span>In our column:</span>${Object.keys(OURS).map(oursTag).join('')}</div>
    <div class="hh-wrap"><div class="hh-scroll" id="hh-table"></div><div class="hh-side"><div class="hh-detail" id="hh-detail" role="region" aria-label="Rating detail" hidden></div><p class="hh-hint">Choose a cell, a product or a capability to read its note and source here.</p></div></div>`,
  )
}
function renderMatrix() {
  const box = $('#hh-table')
  if (!box) return
  const q = HH.q.trim().toLowerCase()
  const cols = HH.products.filter((p) =>
    `${productName(p.id)} ${COMP.get(p.id)?.category || ''}`.toLowerCase().includes(q),
  )
  const btn = (y, x, r, c, label, inner) =>
    `<button type="button" class="hh-b" tabindex="-1" data-act="hh-cell" data-y="${y}" data-x="${x}" data-r="${esc(r)}" data-c="${esc(c)}" aria-label="${esc(label)}">${inner}</button>`
  const groups = arr(MATRIX.groups).slice()
  const known = new Set(groups.map((g) => g.id))
  const loose = HH.caps.filter((c) => !known.has(c.group))
  if (loose.length) groups.push({ name: groups.length ? 'Other' : 'Capabilities', loose })
  let y = 0
  const body = groups
    .map((g) => {
      const rows = g.loose || HH.caps.filter((c) => c.group === g.id)
      return `<tbody><tr class="hh-g"><th class="hh-cap label" scope="rowgroup">${esc(g.name)}</th><td colspan="${cols.length + 1}"></td></tr>${rows
        .map((c) => {
          y++
          const ours = ourStatus(c.id)
          return `<tr><th class="hh-cap" scope="row">${btn(y, 0, c.id, '_cap', c.name, esc(c.name))}</th><td class="hh-ours">${btn(y, 1, c.id, '_ours', `${PROJECT.name}, ${c.name}: ${OURS[ours][0]}`, oursTag(ours))}</td>${cols
            .map((p, i) => {
              const lv = rating(p, c.id).level
              return `<td${lv === 'full' ? ' class="is-full"' : ''}>${btn(y, i + 2, c.id, p.id, `${productName(p.id)}, ${c.name}: ${levelName(lv)}`, levelTag(lv))}</td>`
            })
            .join('')}</tr>`
        })
        .join('')}</tbody>`
    })
    .join('')
  box.innerHTML = `<table class="hh-grid"><caption class="sr">Capabilities by product, ${esc(PROJECT.name)} first. Arrow keys move between the cells.</caption><thead><tr><th class="hh-cap label" scope="col">Capability</th><th class="hh-ours" scope="col">${btn(0, 1, '_head', '_ours', `${PROJECT.name}: about this column`, esc(PROJECT.name))}</th>${cols
    .map((p, i) => `<th scope="col">${btn(0, i + 2, '_head', p.id, productName(p.id), esc(productName(p.id)))}</th>`)
    .join('')}</tr></thead>${body}</table>`
  const first = HH.sel && matrixCell(HH.sel.r, HH.sel.c)
  if (first) selectCell(first)
  else {
    closeCell()
    const start = $('.hh-b[data-y="1"][data-x="1"]', box)
    if (start) start.tabIndex = 0
  }
}
const matrixCell = (r, c) => $$('#hh-table .hh-b').find((b) => b.dataset.r === r && b.dataset.c === c)
function selectCell(b) {
  for (const x of $$('#hh-table .hh-b')) {
    x.tabIndex = x === b ? 0 : -1
    x.classList.toggle('is-sel', x === b)
  }
  HH.sel = { r: b.dataset.r, c: b.dataset.c }
  const d = $('#hh-detail')
  d.innerHTML = `<div class="row spread"><span class="label">Detail</span><button type="button" class="btn btn-ghost" data-act="hh-close">Close</button></div>${cellDetail(HH.sel.r, HH.sel.c)}`
  d.hidden = false
  clearOfEdges(b)
}
// The sticky head and columns cover part of the scroller: bring the cell out from under them.
function clearOfEdges(b) {
  const box = $('#hh-table')
  const at = b.getBoundingClientRect()
  const frame = box.getBoundingClientRect()
  const pinned = $$('thead .hh-cap, thead .hh-ours', box).filter((th) => getComputedStyle(th).left !== 'auto')
  const left = frame.left + pinned.reduce((sum, th) => sum + th.offsetWidth, 0)
  const top = frame.top + $('thead', box).offsetHeight
  if (+b.dataset.x > 1) {
    if (at.left < left) box.scrollLeft -= left - at.left
    else if (at.right > frame.right) box.scrollLeft += at.right - frame.right + 2
  }
  if (+b.dataset.y > 0) {
    if (at.top < top) box.scrollTop -= top - at.top
    else if (at.bottom > frame.bottom) box.scrollTop += at.bottom - frame.bottom + 2
  }
}
function closeCell() {
  HH.sel = null
  $('#hh-table .is-sel')?.classList.remove('is-sel')
  const d = $('#hh-detail')
  if (d) d.hidden = true
}
function cellDetail(r, c) {
  const cap = HH.caps.find((x) => x.id === r)
  if (c === '_ours' && !cap)
    return `<h3 class="h3">${esc(PROJECT.name)}</h3><p>Each cell looks at the features that deliver the capability. <b>Built</b>: ${w('every slice of them is validated')}. <b>Partly built</b>: some are. <b>Planned</b>: none is yet. <b>Not planned</b>: no feature delivers it.</p>`
  if (c === '_ours') {
    const ours = MATRIX.ours?.[r] || {}
    return `<h3 class="h3">${esc(cap.name)}</h3><p>${oursTag(ourStatus(r))}</p>${ours.note ? `<p>${inl(ours.note)}</p>` : ''}${refs(ours.featureIds)}`
  }
  if (c === '_cap') {
    const full = fullIn(r)
    return `<h3 class="h3">${esc(cap.name)}</h3><p>${inl(cap.definition)}</p><p>${full.length ? `Offered in full by ${full.map((p) => esc(productName(p.id))).join(', ')}.` : 'No product offers it in full.'}</p><p>${esc(PROJECT.name)}: ${oursTag(ourStatus(r))}</p>`
  }
  const product = HH.products.find((p) => p.id === c)
  if (!product) return ''
  const card = COMP.has(c) ? `<p><a href="#competitor-${slug(c)}">Its research card</a></p>` : ''
  if (!cap) {
    const n = (lv) => HH.caps.filter((x) => rating(product, x.id).level === lv).length
    return `<h3 class="h3">${esc(productName(c))}</h3><p>${inl(COMP.get(c)?.whatItDoes)}</p><p class="small">${levels.map((l) => `${n(l.id)} ${esc(l.name.toLowerCase())}`).join(' · ')}</p>${card}`
  }
  const x = rating(product, r)
  return `<h3 class="h3">${esc(cap.name)}, ${esc(productName(c))}</h3><p>${levelTag(x.level)}</p>${x.note ? `<p>${inl(x.note)}</p>` : ''}<p class="small">${x.source ? `Source: ${source(x.source)}` : 'No source recorded.'}</p>${card}`
}
function matrixKey(e, b) {
  const [y, x] = [+b.dataset.y, +b.dataset.x]
  const at = (yy, xx) => $(`#hh-table .hh-b[data-y="${yy}"][data-x="${xx}"]`)
  const step = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[e.key]
  let to = null
  if (step) to = at(y + step[0], x + step[1])
  else if (e.key === 'Home') to = at(y, y ? 0 : 1)
  else if (e.key === 'End') to = $$(`#hh-table .hh-b[data-y="${y}"]`).at(-1)
  else if (e.key === 'Escape') return closeCell()
  else return
  e.preventDefault()
  if (to) {
    to.focus({ preventScroll: true })
    selectCell(to)
  }
}
