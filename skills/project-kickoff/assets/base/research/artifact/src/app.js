// The router, the search and the events. An address is one plain #name (letters, digits, hyphens),
// which is what claude.ai passes on; an item's address is also the id of its element.
const view = $('#view')
const byslug = (map) => new Map([...map.keys()].map((id) => [slug(id), id]))
const SLUGS = {
  area: byslug(AREA),
  feature: byslug(FEAT),
  decision: byslug(DEC),
  milestone: byslug(MS),
  slice: byslug(SLI),
  screen: byslug(SCR),
}
const UNDER = { gap: 'research', topic: 'research', competitor: 'research', followups: 'roadmap' }

function parseHash() {
  const hash = location.hash.slice(1).toLowerCase()
  const cut = hash.indexOf('-')
  const kind = cut < 0 ? hash : hash.slice(0, cut)
  const id = SLUGS[kind]?.get(hash.slice(cut + 1))
  if (kind === 'example' || kind === 'examples') return { sheet: 'product', page: 'examples' }
  if (kind === 'flow') return { sheet: 'product', page: 'flow' }
  if (kind === 'area') return { sheet: 'product', area: id }
  if (kind === 'screens') return { sheet: 'product', page: 'screens' }
  if (kind === 'screen') return { sheet: 'product', screen: id }
  if (kind === 'feature') return { sheet: 'product', feature: id }
  if (kind === 'product') return { sheet: 'product', area: hash === 'product-all' ? 'all' : undefined }
  if (kind === 'decision') return { sheet: 'decisions', decision: id }
  if (kind === 'decisions') return { sheet: 'decisions', log: hash === 'decisions-log' }
  if (kind === 'milestone') return { sheet: 'roadmap', milestone: id }
  if (kind === 'slice') return { sheet: 'roadmap', slice: id }
  const sheet = UNDER[kind] || kind
  return { sheet: SHEETS.some((s) => s[0] === sheet) ? sheet : 'overview' }
}
function draw(r) {
  const page =
    { examples: viewExamples, flow: viewFlow, screens: viewScreens }[r.page] || { overview: viewOverview, research: viewResearch, product: viewProduct, decisions: viewDecisions, roadmap: viewRoadmap, process: viewProcess }[r.sheet]
  view.innerHTML = page(r)
  renderMatrix()
  renderProduct()
  renderDecisions()
  renderSlices()
  refreshReview()
}
function route() {
  const r = parseHash()
  const label = SHEETS.find((s) => s[0] === r.sheet)[1]
  for (const a of $$('#sheets a')) {
    if (a.dataset.sheet === r.sheet) a.setAttribute('aria-current', 'page')
    else a.removeAttribute('aria-current')
  }
  $('#tb-cells').innerHTML = `<span>Sheet <b>${sheetNo(r.sheet)}</b> / ${sheetNo('process')}</span><span><b>${esc(label)}</b></span>${R.generated ? `<span>Rev <b>${esc(String(R.generated).slice(0, 10))}</b></span>` : ''}`
  draw(r)
  const tab = $('#sheets [aria-current]')
  const nav = $('#sheets')
  nav.scrollLeft = tab.offsetLeft - nav.clientWidth / 2 + tab.offsetWidth / 2
  store.set({ hash: location.hash })
  requestAnimationFrame(() => {
    const target = location.hash.length > 1 && document.getElementById(location.hash.slice(1).toLowerCase())
    if (!target || !view.contains(target)) return window.scrollTo(0, 0)
    target.scrollIntoView({ block: 'start' })
    if (target.matches('.sheetbox, tr')) target.classList.add('is-flash')
  })
}
// An address changed by opening something in place: no redraw, no jump.
const note = (hash) => {
  history.replaceState(null, '', hash)
  store.set({ hash })
}

// ------------------------------------------------------------------ search
const found = (type, id, title, text, href) => ({
  type, id, title, text: String(text || ''), href,
  hay: `${id} ${title} ${text || ''}`.toLowerCase(),
})
const SEARCH = [
  ...FEATURES.map((f) => found('Features', f.id, f.title, f.oneLiner, '#feature-' + slug(f.id))),
  ...SCREENS.map((s) => found('Screens', s.id, s.name, `${s.route || ''} ${arr(s.regions).map((part) => part.name).join(', ')}`.trim(), screenHref(s))),
  ...AREAS.map((a) => found('Areas', a.id, a.name, a.purpose, '#area-' + slug(a.id))),
  ...GAPS.map((g) => found('Gaps', g.id, g.title, g.simple || g.recommendation, '#gap-' + slug(g.id))),
  ...DECISIONS.map((d) => found('Decisions', d.id, d.title, d.simple || d.recommendation, '#decision-' + slug(d.id))),
  ...TOPICS.map((t) => found('Research', '', t.title, t.simple || t.summary, '#topic-' + slug(t.id))),
  ...COMPETITORS.map((c) => found('Competitors', '', c.name, c.whatItDoes, '#competitor-' + slug(c.id))),
  ...MILESTONES.map((m) => found('Milestones', m.id, m.title, m.goal, '#milestone-' + slug(m.id))),
  ...SLICES.map((s) => found('Slices', s.id, s.title, s.summary, '#slice-' + slug(s.id))),
]
const gq = $('#gq')
const gres = $('#gres')
function renderSearch() {
  const q = gq.value.trim().toLowerCase()
  gres.hidden = !q
  if (!q) return void ($('#gq-count').textContent = '')
  const words = q.split(/\s+/)
  const score = (x) =>
    x.id.toLowerCase() === q ? 3 : x.title.toLowerCase().includes(q) ? 2 : words.every((w) => x.hay.includes(w)) ? 1 : 0
  const hits = SEARCH.map((x) => [score(x), x]).filter(([n]) => n).sort((a, b) => b[0] - a[0]).map(([, x]) => x)
  const types = [...new Set(hits.map((x) => x.type))]
  $('#gq-count').textContent = plural(hits.length, 'result')
  gres.innerHTML = hits.length
    ? types
        .map((t) => {
          const rows = hits.filter((x) => x.type === t)
          return `<span class="label">${w(t)} · ${rows.length}</span>${rows.slice(0, 6).map((x) => `<a href="${x.href}" data-act="found"><span class="mono">${esc(x.id || '·')}</span><span style="min-width: 0"><b>${esc(x.title)}</b><small>${esc(x.text.replace(/[`*]/g, ''))}</small></span></a>`).join('')}`
        })
        .join('')
    : `<p>Nothing matches “${esc(gq.value)}”.</p>`
}
function searchKey(e) {
  const links = $$('a', gres)
  const at = links.indexOf(document.activeElement)
  if (e.key === 'Escape') {
    gres.hidden = true
    gq.focus()
  } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault()
    const to = at + (e.key === 'ArrowDown' ? 1 : -1)
    ;(to < 0 ? gq : links[Math.min(to, links.length - 1)] || gq).focus()
  } else if (e.key === 'Enter' && at < 0 && links[0]) links[0].click()
}

// ------------------------------------------------------------------ events
const ACTIONS = {
  skip: (el, e) => (e.preventDefault(), view.focus()),
  found: () => (gres.hidden = true),
  rail: (el) => el.setAttribute('aria-expanded', String($('#rail').classList.toggle('is-open'))),
  feature: (el) => {
    const id = el.dataset.id
    const body = document.getElementById('fb-' + slug(id))
    const open = body.hidden
    if (open) body.innerHTML = featureBody(FEAT.get(id))
    PV.open[open ? 'add' : 'delete'](id)
    body.hidden = !open
    el.setAttribute('aria-expanded', String(open))
    el.closest('.fcard').classList.toggle('is-open', open)
    note(open ? '#feature-' + slug(id) : PV.screen ? '#screen-' + slug(PV.screen) : PV.area === 'all' ? '#product-all' : '#area-' + slug(PV.area))
  },
  part: (el) => {
    const { id } = el.dataset
    const i = Number(el.dataset.i)
    if (SV.part.get(id) === i) SV.part.delete(id)
    else SV.part.set(id, i)
    renderProduct()
    $$('.plan [data-act="part"]').find((b) => Number(b.dataset.i) === i)?.focus({ preventScroll: true })
  },
  shot: (el) => {
    const { k } = el.dataset
    const i = Number(el.dataset.i)
    SV.shot.set(k, i)
    renderProduct()
    $$('[data-act="shot"]').find((b) => b.dataset.k === k && Number(b.dataset.i) === i)?.focus({ preventScroll: true })
  },
  zoom: (el) => openZoom(el.dataset.id, el.dataset.file),
  'zoom-step': (el) => stepZoom(Number(el.dataset.by)),
  'zoom-close': () => $('#zoom').close(),
  filter: (el) => {
    const { k, v } = el.dataset
    const set = PV.on[k]
    set[set.has(v) ? 'delete' : 'add'](v)
    renderProduct()
    $$('#fgroups .fopt').find((b) => b.dataset.k === k && b.dataset.v === v)?.focus()
  },
  'more-filters': (el) => {
    PV.more = !PV.more
    $('#fgroups').hidden = !PV.more
    el.setAttribute('aria-expanded', String(PV.more))
  },
  'clear-filters': () => {
    clearFilters()
    $('#fq').value = ''
    renderProduct()
    $('#fq').focus()
  },
  verdict: (el) => {
    const { kind, id, v } = el.dataset
    saveReview(kind, id, { verdict: RV[kind].get(id)?.verdict === v ? null : v })
  },
  note: (el) => {
    const { kind, id } = el.dataset
    RV.noteOpen.add(kind + '/' + id)
    refreshReview()
    document.getElementById(`note-${kind}-${slug(id)}`)?.focus()
  },
  comment: (el) => {
    const element = document.getElementById(el.dataset.target)
    RV.comments?.openComposer({ element }).catch(() => toast('Comments are not available here.'))
  },
  'copy-review': () => copyReview(),
  dfilter: (el) => {
    DV.filter = el.dataset.v
    for (const b of $$('[data-act="dfilter"]')) b.setAttribute('aria-pressed', String(b === el))
    renderDecisions()
  },
  milestone: (el) => {
    const id = el.dataset.id
    RM.ms = RM.ms === id ? null : id
    note(RM.ms ? '#milestone-' + slug(id) : '#roadmap')
    const y = window.scrollY
    draw({ sheet: 'roadmap' })
    window.scrollTo(0, y)
    $$('.ms').find((b) => b.dataset.id === id)?.focus({ preventScroll: true })
  },
  slice: (el, e) => {
    if (e.target.closest('a')) return
    const id = el.dataset.id
    RM.slice = RM.slice === id ? null : id
    note(RM.slice ? '#slice-' + slug(id) : '#roadmap')
    renderSlices()
    $$('.rowbtn').find((b) => b.dataset.id === id)?.focus({ preventScroll: true })
  },
  sort: (el) => {
    const k = el.dataset.k
    if (RM.sort === k) RM.dir *= -1
    else Object.assign(RM, { sort: k, dir: k === 'time' ? -1 : 1 })
    renderSlices()
    $$('#sl-table [data-act="sort"]').find((b) => b.dataset.k === k)?.focus()
  },
  'hh-cell': (el) => {
    selectCell(el)
    el.focus({ preventScroll: true })
  },
  'hh-open': (el) => {
    const cell = matrixCell(el.dataset.r, '_cap')
    if (!cell) return
    $('#hh-table').scrollIntoView({ block: 'start' })
    selectCell(cell)
    cell.focus({ preventScroll: true })
  },
  'hh-close': () => {
    const cell = HH.sel && matrixCell(HH.sel.r, HH.sel.c)
    closeCell()
    cell?.focus({ preventScroll: true })
  },
}
const TYPED = {
  gq: renderSearch,
  fq: (v) => ((PV.q = v), renderProduct()),
  dq: (v) => ((DV.q = v), renderDecisions()),
  'log-q': (v) => ((DV.logQ = v), renderDecisions()),
  'sl-q': (v) => ((RM.q = v), renderSlices()),
  'hh-q': (v) => ((HH.q = v), renderMatrix()),
}

function start() {
  // The build writes "<project> <the page's name>" into the title, from the title in index.html.
  $('#wm').textContent = PROJECT.name
  $('#wm-page').textContent = document.title.replace(PROJECT.name, '').trim()
  $('#sheets').innerHTML = SHEETS.map(([id, label]) => `<a href="#${id}" data-sheet="${id}"><span class="n">${sheetNo(id)}</span>${label}</a>`).join('')
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]')
    if (el) ACTIONS[el.dataset.act]?.(el, e)
    else if (e.target.id === 'zoom') e.target.close() // beside the picture
    if (!e.target.closest('.gsearch')) gres.hidden = true
  })
  document.addEventListener('input', (e) => {
    const el = e.target
    if (el.dataset.note) noteTyped(el.dataset.kind, el.dataset.note, el.value)
    else TYPED[el.id]?.(el.value)
  })
  document.addEventListener('change', (e) => {
    const { sl, option } = e.target.dataset
    if (sl) {
      RM[sl] = e.target.value
      renderSlices()
    } else if (option) saveReview('decision', option, { option: e.target.value || null })
  })
  document.addEventListener('focusout', (e) => {
    if (e.target.dataset?.note) noteTyped(e.target.dataset.kind, e.target.dataset.note, e.target.value, true)
  })
  document.addEventListener('keydown', (e) => {
    const el = e.target
    if ($('#zoom').open) {
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') stepZoom(e.key === 'ArrowRight' ? 1 : -1)
    } else if (el.closest?.('.gsearch')) searchKey(e)
    else if (el.classList?.contains('hh-b')) matrixKey(e, el)
    else if (e.key === 'Escape' && el.closest?.('#hh-detail')) ACTIONS['hh-close']()
    else if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(el.tagName)) {
      e.preventDefault()
      gq.focus()
    }
  })
  // The notes of a topic are drawn when their fold opens.
  document.addEventListener(
    'toggle',
    (e) => {
      const { notes } = e.target.dataset || {}
      const body = notes && e.target.open && $('.xp-body', e.target)
      if (body && !body.innerHTML) body.innerHTML = md(R.notes[notes])
    },
    true,
  )
  gq.addEventListener('focus', renderSearch)
  window.addEventListener('hashchange', route)
  window.addEventListener('pagehide', saveTyped)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && saveTyped())
  // The sticky parts below the header follow its real height; the open slice keeps the visible width.
  const sizes = () => {
    document.documentElement.style.setProperty('--header-h', $('#tb').offsetHeight + 'px')
    const table = $('#sl-table')
    table?.style.setProperty('--slw', table.clientWidth + 'px')
  }
  sizes()
  if ('ResizeObserver' in window) new ResizeObserver(sizes).observe(document.body)
  const last = store.get().hash
  if (!location.hash && last && last.length > 1) history.replaceState(null, '', last)
  route()
  initReview()
  watchPresses()
}

if (R) start()
else
  view.innerHTML = empty('The plan did not load.', '<code>data.js</code> is missing beside this page. Build it with <code>node research/artifact/build-data.mjs</code>, or open <code>dist/index.standalone.html</code>, which needs no other file.')
