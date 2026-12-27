// Shared by every sheet: small helpers, the plan with the progress laid over it, the words and
// marks used for origins and states, and the plan's text turned into safe HTML.
// The scripts of src/ share one scope; index.html lists them in order.
'use strict'

const $ = (sel, root = document) => root.querySelector(sel)
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel))
const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
// The build refuses an object where a text belongs. Should one come through, its words are shown.
const asText = (x) => (x && typeof x === 'object' ? Object.values(x).map(asText).join(': ') : String(x ?? ''))
const esc = (s) => asText(s).replace(/[&<>"']/g, (c) => ESCAPES[c])
const arr = (x) => (Array.isArray(x) ? x : [])
const LANG = document.documentElement.lang || 'en'
const fmt = (n) => Math.round(Number(n) || 0).toLocaleString(LANG)
// The terms of the trade in the page's own texts. `data-words="plain"` in index.html changes them for an owner
// who builds no software; the plan's texts stay as the project wrote them. `data-keep` names the terms this
// owner uses, so those stay too.
const PLAIN = document.documentElement.dataset.words === 'plain'
const KEEP = (document.documentElement.dataset.keep || '').toLowerCase().split(/[\s,]+/)
const PLAIN_WORDS = Object.fromEntries(
  Object.entries({
    slice: 'step', milestone: 'stage', 'release gate': 'last check', release: 'version', validated: 'checked', validating: 'checking',
    validation: 'the check', 'end-to-end': 'practical', observability: 'how we watch it', checkpoint: 'full test run',
  }).filter(([term]) => !KEEP.includes(term)),
)
const w = (text) =>
  PLAIN
    ? text.replace(new RegExp(`(?<![\\w#/.-])(${Object.keys(PLAIN_WORDS).join('|')})(?=s?\\b)`, 'gi'), (term) => {
        const plain = PLAIN_WORDS[term.toLowerCase()]
        return /^[A-Z]/.test(term) ? plain[0].toUpperCase() + plain.slice(1) : plain
      })
    : text
const plural = (n, one, many = one + 's') => `${fmt(n)} ${w(n === 1 ? one : many)}`
// An id as an address and as an element's id: letters, digits and hyphens only.
const slug = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
const day = (iso) => {
  const date = new Date(`${String(iso || '').slice(0, 10)}T00:00:00Z`)
  if (Number.isNaN(+date)) return esc(iso || '')
  return new Intl.DateTimeFormat(LANG, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date)
}
const dur = (min) => {
  const m = Math.round(Number(min) || 0)
  if (!m) return '—'
  return m < 60 ? `${m} m` : `${fmt(Math.floor(m / 60))} h${m % 60 ? ` ${m % 60} m` : ''}`
}

// ------------------------------------------------------------------ the plan and its progress
const R = window.ROADMAP && typeof window.ROADMAP === 'object' ? window.ROADMAP : null
const P = window.PROGRESS && typeof window.PROGRESS === 'object' ? window.PROGRESS : null
const PROJECT = { name: 'Project', slug: 'project', tagline: '', ...(R && R.project) }
const DIGEST = (R && R.digest) || {}
const HEADLINE = DIGEST.headline || {}
const TOPICS = arr(DIGEST.topics)
const COMPETITORS = arr(DIGEST.competitors)
const MATRIX = (R && R.matrix) || {}
const AREAS = arr(R && R.areas)
  .slice()
  .sort((a, b) => (a.order ?? 99) - (b.order ?? 99))
const FEATURES = arr(R && R.features)
const DECISIONS = arr(R && R.decisions)
const GAPS = arr(R && R.gaps)
const RELEASES = arr(R && R.releases)
const EXAMPLES = arr(R && R.examples)
const FLOW = arr(R && R.flow)
const SCREENS = arr(R && R.screens)
const FIRST5 = arr(R && R.first5Minutes)
const STATUS = (P && P.status) || {}
const SLICES = arr(R && R.slices).map((s) => ({
  ...s,
  status: STATUS.slices?.[s.id] || s.status || 'planned',
}))
const MILESTONES = arr(R && R.milestones).map((m) => ({
  ...m,
  status: STATUS.milestones?.[m.id] || m.status || 'planned',
  goNoGo: STATUS.goNoGo?.[m.id] || m.goNoGo || null,
}))
const REC = {
  ledger: arr(P && P.ledger),
  ownerActions: arr(P && P.ownerActions),
  decisionsLog: arr(P && P.decisionsLog),
  followups: arr(P && P.followups),
  whatsNew: arr(P && P.whatsNew),
  actuals: (P && P.actuals) || {},
  quality: (P && P.quality) || {},
  next: (P && P.next) || null,
}

const index = (list) => new Map(list.map((x) => [x.id, x]))
const AREA = index(AREAS)
const FEAT = index(FEATURES)
const DEC = index(DECISIONS)
const GAP = index(GAPS)
const SLI = index(SLICES)
const MS = index(MILESTONES)
const COMP = index(COMPETITORS)
const SCR = index(SCREENS)
const push = (map, key, value) => {
  if (!map.has(key)) map.set(key, [])
  map.get(key).push(value)
}
const featuresOf = new Map() // area → features
const neededBy = new Map() // feature → features that depend on it
const slicesOf = new Map() // feature → every slice that names it
const slicesOfMs = new Map() // milestone → slices, in build order
const slicesAfter = new Map() // slice → slices that wait for it
const decisionsOf = new Map() // feature or slice → decisions that affect it
for (const f of FEATURES) {
  push(featuresOf, f.area, f)
  for (const id of arr(f.dependsOn)) push(neededBy, id, f.id)
}
for (const s of SLICES) {
  for (const id of arr(s.featureIds)) push(slicesOf, id, s)
  for (const id of arr(s.dependsOn)) push(slicesAfter, id, s.id)
}
for (const m of MILESTONES) {
  const listed = arr(m.sliceIds)
  const own = SLICES.filter((s) => s.milestone === m.id && !listed.includes(s.id))
  slicesOfMs.set(m.id, [...listed.map((id) => SLI.get(id)).filter(Boolean), ...own])
}
for (const d of DECISIONS) for (const id of arr(d.impact)) push(decisionsOf, id, d.id)
for (const s of SLICES)
  for (const id of arr(s.decisionRefs))
    if (!arr(decisionsOf.get(s.id)).includes(id)) push(decisionsOf, s.id, id)

const isBuilt = (s) => s.status === 'validated'
const milestonesIn = (release) => MILESTONES.filter((m) => m.release === release)
const slicesIn = (release) => live(milestonesIn(release).flatMap((m) => arr(slicesOfMs.get(m.id))))
// Closed without being built: dropped, or rejected with its work given to other slices.
const CLOSED = arr(R && R.closedSlices)
const live = (list) => list.filter((s) => isBuilt(s) || !CLOSED.includes(s.status))
// A feature is built when every slice that builds it is validated. A fix repairs what others built.
function builtState(id) {
  const list = live(arr(slicesOf.get(id)).filter((s) => s.kind !== 'fix'))
  if (!list.length) return 'unsliced'
  const n = list.filter(isBuilt).length
  return n === list.length ? 'built' : n ? 'partly' : 'planned'
}

// ------------------------------------------------------------------ words and marks
const svg = (inner, size = 12) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 12 12" aria-hidden="true">${inner}</svg>`
const LINE = 'fill="none" stroke="currentColor" stroke-width="1.5"'
const ICON = {
  keep: svg(`<path d="m2 6.5 2.6 2.4L10 3.2" ${LINE} stroke-linecap="round" stroke-linejoin="round"/>`, 13),
  change: svg(`<path d="M7.9 1.9 10.1 4.1 4.5 9.8H2.2V7.5z" ${LINE} stroke-linejoin="round"/>`, 13),
  cut: svg(`<path d="m3 3 6 6M9 3 3 9" ${LINE} stroke-linecap="round"/>`, 13),
  comment: svg(`<path d="M1.8 2.5h8.4v5.4H5.6L3.4 9.8V7.9H1.8z" ${LINE} stroke-linejoin="round"/>`, 14),
  chev: '<svg class="chev" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="m3 4.5 3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  info: svg(`<circle cx="6" cy="6" r="4.9" fill="none" stroke="currentColor"/><path d="M6 5.4v3M6 3.6v.1" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>`, 18),
}
const ORIGIN = {
  owner: ['Your idea', 't-idea', svg('<circle cx="6" cy="6" r="4.6" fill="currentColor"/>', 11)],
  research: ['Suggested by research', 't-sugg', svg(`<path d="M6 1.2 10.8 6 6 10.8 1.2 6z" ${LINE}/>`, 11)],
  gap: ['Fills a gap', 't-sugg', svg('<path d="M6 1.2 10.8 6 6 10.8 1.2 6z" fill="currentColor"/>', 11)],
}
const originTag = (o) => {
  const x = ORIGIN[o]
  return x ? `<span class="tag ${x[1]}">${x[2]}${x[0]}</span>` : tag(asWords(o))
}
const PRIORITY = { must: 'Must have', should: 'Should have', could: 'Could have' }
const BUILT = {
  built: 'Built',
  partly: 'Partly built',
  planned: 'Planned',
  unsliced: w('Not in a slice yet'),
}
const STATE = {
  pending: 'Waiting',
  planned: 'Planned',
  in_progress: 'In progress',
  implemented: w('Being validated'),
  validated: w('Validated'),
  testing: w('End-to-end test'),
  done: 'Done',
  blocked: 'Blocked',
  paused: 'Paused',
  rejected: 'Rejected',
  dropped: 'Dropped',
  gate: 'Your yes needed',
}
// A word the page does not know is shown as the project wrote it.
const asWords = (s) => {
  const text = String(s ?? '').replace(/[_-]+/g, ' ').trim()
  return text.charAt(0).toUpperCase() + text.slice(1)
}
const stateWord = (s) => STATE[s] || asWords(s || 'planned')
const statusPill = (s) => `<span class="sp" data-s="${esc(s)}"><i></i>${esc(stateWord(s))}</span>`
// The choices of a filter: the ones the page has words for, then any other the data holds.
const choicesOf = (words, values) => [
  ...Object.entries(words).filter(([k]) => values.includes(k)),
  ...[...new Set(values)].filter((v) => v && !(v in words)).map((v) => [v, asWords(v)]),
]
const few = (names, most = 5) =>
  names.length > most ? `${names.slice(0, most - 1).join(', ')} and ${names.length - most + 1} more` : names.join(', ')
const tag = (text, cls = '') => `<span class="tag${cls ? ' ' + cls : ''}">${esc(text)}</span>`

// ------------------------------------------------------------------ text to HTML
// Everything is escaped. Only code spans, **bold**, https links and the plan's own ids become markup.
const TEXT_RE =
  /`([^`]+)`|\[([^\]]+)\]\((https:\/\/[^)\s]+)\)|(https:\/\/[^\s<>"'`]+)|\*\*([^*]+)\*\*|\b([A-Z][A-Z0-9]*-?\d+)\b/g
function extLink(url, text) {
  if (!/^https:\/\//.test(url || '')) return esc(text || url)
  const shown = text || url.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, '')
  return `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(shown.length > 70 ? shown.slice(0, 67) + '…' : shown)}</a>`
}
function hrefOf(id) {
  if (FEAT.has(id)) return '#feature-' + slug(id)
  if (SLI.has(id)) return '#slice-' + slug(id)
  if (DEC.has(id)) return '#decision-' + slug(id)
  if (GAP.has(id)) return '#gap-' + slug(id)
  if (MS.has(id)) return '#milestone-' + slug(id)
  if (AREA.has(id)) return '#area-' + slug(id)
  if (SCR.has(id)) return '#screen-' + slug(id)
  return null
}
const titleOf = (id) =>
  (FEAT.get(id) || SLI.get(id) || DEC.get(id) || GAP.get(id) || MS.get(id) || {}).title ||
  (AREA.get(id) || SCR.get(id))?.name ||
  ''
function inl(text) {
  const s = asText(text)
  let out = ''
  let last = 0
  for (const m of s.matchAll(TEXT_RE)) {
    out += esc(s.slice(last, m.index))
    last = m.index + m[0].length
    const [all, code, label, url, bare, bold, id] = m
    if (code) out += `<code>${esc(code)}</code>`
    else if (url) out += extLink(url, label)
    else if (bare) {
      const tail = /[.,;:!?)\]]+$/.exec(bare)?.[0] || ''
      out += extLink(bare.slice(0, bare.length - tail.length)) + esc(tail)
    } else if (bold) out += `<strong>${esc(bold)}</strong>`
    else {
      // Only an id the plan has is a link. A milestone's is short, so it needs the word before it.
      const href = !MS.has(id) || /\bmilestones? $/i.test(s.slice(0, m.index)) ? hrefOf(id) : null
      out += href ? `<a href="${href}" title="${esc(titleOf(id))}">${esc(all)}</a>` : esc(all)
    }
  }
  return out + esc(s.slice(last))
}
// A point of the owner's brief, "§2.1", says little by itself: its words come with it.
const VISION = new Map(arr(R && R.vision).map((v) => [v.ref, v.text]))
const cite = (x) => (VISION.has(x) ? `your brief ${x}: ${VISION.get(x)}` : x)
const list = (items) =>
  arr(items).length
    ? `<ul>${items.map((x) => `<li>${inl(x)}</li>`).join('')}</ul>`
    : '<p class="muted">None listed.</p>'
// A fold. An empty one is left out, so a young plan shows no hollow headings.
const xp = (title, count, inner, open = false) =>
  inner
    ? `<details class="xp"${open ? ' open' : ''}><summary>${title}${count ? ` <span class="k">${count}</span>` : ''}</summary><div class="xp-body">${inner}</div></details>`
    : ''
/** What the project's own process file says a slice, a milestone or a release is, in one line. */
const termWords = (...terms) => terms.map((term) => R?.process?.terms?.[term]).filter(Boolean).map((text) => inl(w(text))).join(' ')
/** A file of the research, opened in place. It is drawn when the fold opens, because there can be many. */
const notesFold = (file) =>
  !file
    ? ''
    : R.notes?.[file]
      ? `<details class="xp" data-notes="${esc(file)}"><summary>The full notes <span class="k">${esc(file)}</span></summary><div class="xp-body"></div></details>`
      : `<p class="small muted">Full notes: <code>${esc(file)}</code></p>`
const xpList = (title, items) => (arr(items).length ? xp(title, items.length, list(items)) : '')
const xpText = (title, text) => {
  const items = Array.isArray(text) ? text : text ? [text] : []
  return items.length ? xp(title, 0, items.length > 1 ? list(items) : `<p>${inl(items[0])}</p>`) : ''
}
const kv = (rows, cls = '') =>
  `<dl class="kv${cls ? ' ' + cls : ''}">${rows
    .filter(([, v]) => v)
    .map(([k, v]) => `<dt>${esc(w(k))}</dt><dd>${v}</dd>`)
    .join('')}</dl>`
const refs = (ids, withStatus = false) =>
  arr(ids).length
    ? `<div class="chips">${ids
        .map((id) => {
          const href = hrefOf(id)
          const inner = `<span class="mono">${esc(id)}</span>${titleOf(id) ? `<span class="ct">${esc(titleOf(id))}</span>` : ''}${withStatus && SLI.has(id) ? statusPill(SLI.get(id).status) : ''}`
          return href
            ? `<a class="chip" href="${href}" title="${esc(titleOf(id))}">${inner}</a>`
            : `<span class="chip">${inner}</span>`
        })
        .join('')}</div>`
    : ''
const empty = (title, text) => `<div class="empty"><b>${esc(w(title))}</b><span>${w(text)}</span></div>`
const pageHead = (sheet, title, lede) =>
  `<div class="page-head"><span class="label">Sheet ${sheetNo(sheet)} · ${esc(SHEETS.find((s) => s[0] === sheet)[1])}</span><h1 class="h1">${w(title)}</h1>${lede ? `<p class="lede">${w(lede)}</p>` : ''}</div>`
const section = (id, title, side, body) =>
  `<section class="section" id="${id}" aria-labelledby="${id}-h"><div class="section-head"><h2 class="h2" id="${id}-h">${w(title)}</h2>${side ? `<span class="muted small">${w(side)}</span>` : ''}</div>${body}</section>`

// ------------------------------------------------------------------ progress of a set of slices
function countOf(slices) {
  const c = { total: 0, validated: 0, implemented: 0, in_progress: 0, blocked: 0, planned: 0 }
  for (const s of live(slices)) {
    c.total++
    if (s.status in c && s.status !== 'total') c[s.status]++
  }
  return c
}
function meter(slices) {
  const c = countOf(slices)
  const seg = ['validated', 'implemented', 'in_progress']
    .filter((k) => c[k])
    .map((k) => `<i class="m-${k}" style="width:${((c[k] / c.total) * 100).toFixed(2)}%"></i>`)
  return `<span class="meter" role="img" aria-label="${c.validated} of ${plural(c.total, 'slice')} ${w('validated')}">${seg.join('')}</span>`
}

// ------------------------------------------------------------------ what this browser remembers
// Conveniences only: the open sheet, the filters and, away from claude.ai, the review itself.
const store = {
  key: 'blueprint:' + PROJECT.slug,
  memory: {},
  get() {
    try {
      return JSON.parse(localStorage.getItem(store.key) || 'null') || store.memory
    } catch {
      return store.memory
    }
  },
  set(patch) {
    store.memory = { ...store.get(), ...patch }
    try {
      localStorage.setItem(store.key, JSON.stringify(store.memory))
      return true
    } catch {
      return false // storage is blocked: the page works, and forgets when it is closed
    }
  },
}

let toastTimer
function toast(message) {
  const t = $('#toast')
  t.textContent = message
  t.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => (t.hidden = true), 4000)
}

const SHEETS = [
  ['overview', 'Overview'],
  ['research', 'Research'],
  ['product', 'Product'],
  ['decisions', 'Decisions'],
  ['roadmap', 'Roadmap'],
  ['process', 'Process'],
]
const sheetNo = (id) => String(SHEETS.findIndex((s) => s[0] === id) + 1).padStart(2, '0')
