// Sheet 05: milestones by release, every slice with its state and measured time, and the follow-ups.
const RM = { ms: null, slice: null, q: '', milestone: '', kind: '', status: '', sort: 'order', dir: 1 }
const timeOf = (id) => REC.actuals.bySlice?.[id] || null
/** What can start now, as next-slices.mjs says it, and the reason when nothing can: `[value, words]`. */
function startWords(c) {
  if (!REC.next) return ['—', 'Not known without the progress.']
  const { ready, gates, milestone } = REC.next
  const link = (id) => (PLAIN && SLI.has(id) ? `<a href="${hrefOf(id)}">${esc(titleOf(id))}</a>` : inl(id))
  if (ready.length) return [ready.length, ready.slice(0, 3).map(link).join(', ') + (ready.length > 3 ? ' and more' : '')]
  if (gates.length) return [0, `Waits for your yes: ${gates.map(inl).join('; ')}`]
  if (!c.planned) return [0, w(c.total && c.total === c.validated ? 'Every slice is built.' : 'No slice is planned.')]
  const isOver = live(arr(slicesOfMs.get(milestone))).every(isBuilt)
  return [0, isOver ? `${esc(titleOf(milestone))} is tested first, as a whole.` : w('Every planned slice waits for another.')]
}

function viewRoadmap(r) {
  if (r.milestone) RM.ms = r.milestone
  if (r.slice) Object.assign(RM, { slice: r.slice, q: '', milestone: '', kind: '', status: '' })
  const head = pageHead('roadmap', 'Roadmap and progress', 'What gets built, in which order, and how far it is. The <a href="#process">process</a> says what the words mean here.')
  if (!SLICES.length && !MILESTONES.length)
    return `${head}${empty('No roadmap yet.', 'Slices and milestones come once the features are settled.')}${followupSection()}`
  const c = countOf(SLICES)
  const [startable, startText] = startWords(c)
  const closed = ['rejected', 'dropped'].map((k) => [SLICES.filter((s) => s.status === k).length, k])
  const now = [[c.implemented, w('being validated')], [c.in_progress, 'being built'], [c.blocked, 'blocked'], ...closed].filter(([n]) => n)
  const time = REC.actuals.overall
  const defects = REC.quality.overall
  const lanes = [...RELEASES.map((x) => x.id), null]
    .map((id) => [
      id,
      MILESTONES.filter((m) => (id ? m.release === id : !RELEASES.some((x) => x.id === m.release))),
    ])
    .filter(([id, list]) => id || list.length)
  return `${head}${P ? '' : `<div class="banner" style="margin-bottom: 22px">${ICON.info}<p>${NO_PROGRESS}</p></div>`}
    <div class="kpis">
      <div class="kpi"><span class="label">${w('Slices validated')}</span><span class="v">${c.validated}<small>of ${c.total}</small></span>${meter(SLICES)}<span class="s">${now.map(([n, words]) => `${n} ${words}`).join(' · ') || 'None in progress'}</span></div>
      <div class="kpi"><span class="label">${w('Milestones done')}</span><span class="v">${MILESTONES.filter((m) => m.status === 'done').length}<small>of ${MILESTONES.length}</small></span><span class="s">${lanes.map(([id, l]) => `${esc(id || 'Other')} ${l.length}`).join(' · ')}</span></div>
      <div class="kpi"><span class="label">Can start now</span><span class="v">${startable}</span><span class="s">${startText}</span></div>
      <div class="kpi"><span class="label">Time so far, measured</span><span class="v">${dur(time?.totalMin)}</span><span class="s">${defects?.found ? w(`Validation found ${plural(defects.found, 'defect')}: ${defects.fixed} fixed, ${defects.deferred} moved to a later slice.`) : 'Agents at work, from the first brief to the last check.'}</span></div>
    </div>
    <div class="legend" style="margin-top: 12px"><span><i class="m-validated"></i>${STATE.validated}</span><span><i class="m-implemented"></i>${STATE.implemented}</span><span><i class="m-in_progress"></i>In progress</span><span><i style="background: var(--track)"></i>Not started</span></div>
    ${section('roadmap-milestones', 'Milestones by release', 'Open one for its slices and tests', `<div class="lanes">${lanes.map(([id, l]) => laneHtml(id, l)).join('')}</div>`)}
    ${section('roadmap-slices', 'Every slice', '<span id="sl-count" role="status"></span>', `${sliceFilters()}<div class="sheetbox tbl-wrap" id="sl-table" role="region" aria-label="${w('Slices')}" tabindex="0"></div>`)}
    ${followupSection()}
    ${timeSection()}`
}
function laneHtml(id, list) {
  const rel = RELEASES.find((x) => x.id === id)
  const open = list.find((m) => m.id === RM.ms)
  return `<div class="lane"><div class="lane-h"><b>${esc(id || 'Other')}</b><span class="muted small">${esc(rel?.goal || rel?.title || '')}</span></div>
    <div class="stack">${list.length ? `<div class="ms-grid">${list.map(msCard).join('')}</div>` : `<p class="muted">${w('No milestones yet. They are planned when this release comes near.')}</p>`}${open ? msDetail(open) : ''}</div></div>`
}
function msCard(m) {
  const own = arr(slicesOfMs.get(m.id))
  const c = countOf(own)
  const time = REC.actuals.byMilestone?.[m.id]
  return `<button type="button" class="sheetbox ms" data-act="milestone" data-id="${esc(m.id)}" aria-expanded="${RM.ms === m.id}">
    <span class="row spread"><span class="row"><span class="fid">${esc(m.id)}</span>${statusPill(m.status)}</span><span class="k">${c.validated}/${c.total}</span></span>
    <span class="h3">${esc(m.title)}</span><span class="goal">${esc(m.goal)}</span>${meter(own)}
    <span class="small muted">${plural(c.total, 'slice')}${time ? ` · ${dur(time.totalMin)} measured` : ''}</span></button>`
}
function msDetail(m) {
  const own = arr(slicesOfMs.get(m.id))
  const scenarios = arr(m.e2eScenarios)
  const mx = m.matrix || {}
  const size = (v) => (typeof v === 'string' ? v : `${v.name || ''}${v.width ? ` ${v.width}×${v.height}` : ''}`)
  const tested = [...arr(mx.browsers), ...arr(mx.os), ...arr(mx.viewports).map(size)]
  const later = REC.followups.filter((f) => f.target?.id === m.id)
  return `<div class="sheetbox detail" id="milestone-${slug(m.id)}">
    <div class="row spread"><div class="stack" style="--gap: 4px"><span class="label">${esc(m.id)} · ${esc(m.release || '')}</span><h3 class="h2">${esc(m.title)}</h3></div><button type="button" class="btn" data-act="milestone" data-id="${esc(m.id)}">Close</button></div>
    <p class="prose">${inl(m.goal)}</p>
    ${kv([
      ['Slices, in order', refs(own.map((s) => s.id), true)],
      ['Tested on', tested.length ? `<div class="chips">${tested.map((x) => tag(x)).join('')}</div>` : ''],
      ['How', inl(mx.policy)],
      ['Go or no-go', goNoGoWords(m.goNoGo)],
      ['Measured time', timeWords(REC.actuals.byMilestone?.[m.id])],
      ['Landing here', later.length ? list(later.map((f) => f.item)) : ''],
    ])}
    <div class="xps">${xp(w('End-to-end scenarios'), scenarios.length, scenarios.map((s) => `<div class="note-box stack" style="--gap: 6px"><b style="color: var(--ink)">${esc(s.id)} · ${esc(s.title)}</b><h5>Steps</h5>${list(s.steps)}<h5>Expected</h5>${list(s.expected)}</div>`).join(''))}${xpList('Release gate', m.releaseGate)}</div></div>`
}
function goNoGoWords(g) {
  if (!g?.verdict) return ''
  const signed = g.signature?.signedAt
  return `<div class="row">${tag(asWords(g.verdict), /^go/i.test(g.verdict) ? 't-good' : 't-crit')}${g.signature ? tag(signed ? 'Signed by you' : 'Waits for your signature', signed ? 't-good' : 'tag-inverse') : ''}${signed ? `<span class="k">${day(signed)}</span>` : ''}${g.passed ? `<span class="small">${plural(g.passed, 'gate item')} passed</span>` : ''}</div>${arr(g.failed).length ? `<p class="small">Not passed:</p>${list(g.failed)}` : ''}${g.record ? `<p class="small muted">${inl(g.record)}</p>` : ''}`
}
const ROLE = { implement: 'building', validate: w('validating'), e2e: w('end-to-end test') }
const timeWords = (t) =>
  t?.totalMin
    ? `${dur(t.totalMin)}: ${Object.entries(t.roles || {}).map(([role, v]) => `${ROLE[role] || role} ${dur(v)}`).join(', ')}`
    : ''

// ------------------------------------------------------------------ slices
function sliceFilters() {
  const select = (key, label, rows) =>
    `<label class="sr" for="sl-${key}">${label}</label><select class="sel" id="sl-${key}" data-sl="${key}"><option value="">${label}: all</option>${rows.map(([v, l]) => `<option value="${esc(v)}"${RM[key] === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`
  const used = (key) => [...new Set(SLICES.map((s) => s[key]).filter(Boolean))]
  return `<div class="row"><label class="sr" for="sl-q">${w('Filter slices')}</label><input id="sl-q" class="input" style="flex: 1 1 200px; width: auto" type="search" autocomplete="off" placeholder="${w('Filter slices…')}" value="${esc(RM.q)}" />
    ${select('milestone', w('Milestone'), MILESTONES.map((m) => [m.id, `${m.id} · ${m.title}`]))}${select('kind', 'Kind', used('kind').sort().map((k) => [k, k]))}${select('status', 'Status', used('status').map((k) => [k, stateWord(k)]))}</div>`
}
function renderSlices() {
  const box = $('#sl-table')
  if (!box) return
  const q = RM.q.trim().toLowerCase()
  const at = new Map(SLICES.map((s, i) => [s.id, i]))
  const value = {
    order: (s) => at.get(s.id),
    title: (s) => s.title.toLowerCase(),
    milestone: (s) => MILESTONES.findIndex((m) => m.id === s.milestone),
    status: (s) => Object.keys(STATE).indexOf(s.status),
    time: (s) => timeOf(s.id)?.totalMin || 0,
  }[RM.sort]
  const rows = SLICES.filter(
    (s) =>
      (!RM.milestone || s.milestone === RM.milestone) &&
      (!RM.kind || s.kind === RM.kind) &&
      (!RM.status || s.status === RM.status) &&
      `${s.id} ${s.title} ${s.summary} ${arr(s.featureIds).join(' ')}`.toLowerCase().includes(q),
  ).sort((a, b) => (value(a) < value(b) ? -1 : value(a) > value(b) ? 1 : 0) * RM.dir)
  $('#sl-count').textContent = `${rows.length} of ${SLICES.length}`
  const th = (k, label, cls = '') =>
    `<th scope="col" class="${cls}" aria-sort="${RM.sort === k ? (RM.dir > 0 ? 'ascending' : 'descending') : 'none'}"><button type="button" data-act="sort" data-k="${k}">${label}${RM.sort === k ? (RM.dir > 0 ? ' ↑' : ' ↓') : ''}</button></th>`
  box.innerHTML = rows.length
    ? `<table class="tbl"><thead><tr>${th('order', w('Slice'))}${th('title', 'Title')}${th('milestone', w('Milestone'))}<th scope="col">Kind</th>${th('status', 'Status')}<th scope="col" class="r">Features</th>${th('time', 'Measured', 'r')}</tr></thead><tbody>${rows
        .map((s) => {
          const open = RM.slice === s.id
          return `<tr class="is-click${open ? ' is-open' : ''}" id="slice-${slug(s.id)}" data-act="slice" data-id="${esc(s.id)}"><td><button type="button" class="rowbtn" data-act="slice" data-id="${esc(s.id)}" aria-expanded="${open}">${esc(s.id)}</button></td><td class="wide">${esc(s.title)}</td><td class="mono">${esc(s.milestone || '')}</td><td>${esc(s.kind)}</td><td>${statusPill(s.status)}</td><td class="r">${arr(s.featureIds).length}</td><td class="r">${dur(timeOf(s.id)?.totalMin)}</td></tr>${open ? `<tr><td colspan="7" style="padding: 0">${sliceDetail(s)}</td></tr>` : ''}`
        })
        .join('')}</tbody></table>`
    : empty('No slice matches.', 'Change the filters above.')
  box.style.setProperty('--slw', box.clientWidth + 'px')
}
function sliceDetail(s) {
  const tests = Object.entries(s.tests || {}).filter(([, v]) => arr(v).length)
  const defects = REC.quality.bySlice?.[s.id]
  const later = REC.followups.filter((f) => f.target?.id === s.id)
  return `<div class="detail"><p class="plain">${inl(s.summary)}</p>
    ${kv([
      ['Milestone', refs([s.milestone].filter(Boolean))],
      ['Features', refs(s.featureIds)],
      ['In scope', arr(s.scope?.in).length ? list(s.scope.in) : ''],
      ['Out of scope', arr(s.scope?.out).length ? list(s.scope.out) : ''],
      ['Waits for', refs(s.dependsOn, true)],
      ['Needed by', refs(slicesAfter.get(s.id), true)],
      ['Decisions', refs(decisionsOf.get(s.id))],
      ['Validation', `${esc(asWords(s.validationTier))}${defects ? `: ${defects.verdict ? esc(defects.verdict) + ', ' : ''}${plural(defects.found, 'defect')} found, ${defects.fixed} fixed, ${defects.deferred} ${w('moved to a later slice')}` : ''}`],
      ['Measured time', timeWords(timeOf(s.id))],
      ['Landing here', later.length ? list(later.map((f) => f.item)) : ''],
    ])}
    <div class="xps">${xp('Done when', arr(s.proves).length, arr(s.proves).length ? `<ul>${s.proves.map((c) => `<li>${c.feature ? `${inl(c.feature)} #${c.n}: ` : ''}${inl(c.text)}</li>`).join('')}</ul>` : '')}${xp('Tests', tests.length, tests.length ? kv(tests.map(([k, v]) => [k, list(v)])) : '')}${xpList('Observability', s.observability)}${xpList('Security', s.security)}${xpList('Risks', s.risks)}</div></div>`
}

// ------------------------------------------------------------------ follow-ups and time
function followupSection() {
  const rows = REC.followups
  const body = rows.length
    ? `<div class="sheetbox tbl-wrap" role="region" aria-label="Follow-ups" tabindex="0"><table class="tbl"><thead><tr><th scope="col">What</th><th scope="col">Raised by</th><th scope="col">Lands in</th></tr></thead><tbody>${rows.map((f) => `<tr><td class="wide">${inl(f.item)}</td><td>${inl(f.raisedBy)}</td><td>${inl(f.landsIn)}</td></tr>`).join('')}</tbody></table></div>`
    : empty('No follow-ups.', 'A defect or an idea that is too big for its slice is written down here with the slice it moves to.')
  return section('followups', 'Follow-ups', rows.length ? plural(rows.length, 'item') : '', body)
}
function timeSection() {
  const rows = MILESTONES.map((m) => [m, REC.actuals.byMilestone?.[m.id]]).filter(([, t]) => t?.totalMin)
  if (!rows.length) return ''
  const max = Math.max(...rows.map(([, t]) => t.totalMin))
  const bar = (v, cls) => (v ? `<i class="${cls}" style="width:${((v / max) * 62).toFixed(1)}%"></i>` : '')
  return section(
    'roadmap-time',
    'Measured time',
    'What the agents really took; never an estimate',
    `<div class="sheetbox pad stack"><div class="legend"><span><i class="b-ink"></i>Building</span><span><i class="b-ink2"></i>Everything else</span></div><div class="bars">${rows
      .map(
        ([m, t]) =>
          `<b title="${esc(m.title)}">${esc(m.id)}</b><div class="bar">${bar(t.roles?.implement, 'b-ink')}${bar(t.totalMin - (t.roles?.implement || 0), 'b-ink2')}<span>${dur(t.totalMin)}</span></div>`,
      )
      .join('')}</div></div>`,
  )
}
