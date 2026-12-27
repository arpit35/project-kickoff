// Sheet 04: the choices in the plan, each with options, a recommendation and the owner's answer, and
// the log of what was decided while working.
const DSTATE = {
  open: ['Open', 't-warn'],
  default: ['Recommendation taken', ''],
  approved: ['You approved it', 't-good'],
  overridden: ['You chose otherwise', 't-idea'],
}
const needsYou = (d) => Boolean(d.needsOwner && d.status === 'open')
// The milestone that waits for the answer, as the plan says it in `holdsUp`; without it nothing is claimed.
const needAt = (d) => (MS.has(d.holdsUp?.milestone) ? MILESTONES.findIndex((m) => m.id === d.holdsUp.milestone) : MILESTONES.length)
const byNeed = (a, b) => needsYou(b) - needsYou(a) || (needsYou(a) ? needAt(a) - needAt(b) : 0)
function holdsWords(d) {
  const m = MS.get(d.holdsUp?.milestone)
  return [m && `${w('Needed for milestone')} <a href="#milestone-${slug(m.id)}">${esc(m.id)}, ${esc(m.title)}</a>.`, inl(d.holdsUp?.what)].filter(Boolean).join(' ')
}
const DFILTER = [
  ['you', 'Needs your answer', needsYou],
  ['all', 'All', () => true],
  ['open', 'Open', (d) => d.status === 'open'],
  ['default', 'Recommendation taken', (d) => d.status === 'default'],
  ['yours', 'Answered by you', (d) => ['approved', 'overridden'].includes(d.status)],
]
// What waits for the owner is what they came for; the rest is one press away.
const DV = { filter: DECISIONS.some(needsYou) ? 'you' : 'all', q: '', logQ: '' }
const decisionsNav = (here) =>
  `<nav class="seg pagenav" aria-label="Decisions"><a href="#decisions"${here === 'plan' ? ' aria-current="page"' : ''}>Choices in the plan <span class="k">${DECISIONS.length}</span></a><a href="#decisions-log"${here === 'log' ? ' aria-current="page"' : ''}>Log of decisions <span class="k">${REC.decisionsLog.length}</span></a></nav>`

function viewDecisions(r) {
  if (r.log) {
    return `${pageHead('decisions', 'What was decided on the way', 'Every choice made while researching, planning and building, with its reason, newest first. You can still change any of them.')}${decisionsNav('log')}
      ${
        REC.decisionsLog.length
          ? `<label class="sr" for="log-q">Search the log</label><input id="log-q" class="input" style="max-width: 360px" type="search" autocomplete="off" placeholder="Search the log…" value="${esc(DV.logQ)}" /><p class="sr" role="status" id="log-count"></p><div class="stack" id="log-list" style="margin-top: 14px"></div>`
          : empty('Nothing in the log yet.', P ? 'The first entries come with the first decisions.' : NO_PROGRESS)
      }`
  }
  // A link to one decision must find it, whatever filter was left on.
  if (r.decision && DEC.has(r.decision)) [DV.filter, DV.q] = [DV.filter === 'you' && needsYou(DEC.get(r.decision)) ? 'you' : 'all', '']
  return `${pageHead('decisions', 'Choices in the plan', 'Each has its options, a recommendation and the reason for it. Say so where you want something else.')}${decisionsNav('plan')}
    ${
      DECISIONS.length
        ? `<div class="stack"><div class="row"><label class="sr" for="dq">Search the decisions</label><input id="dq" class="input" style="max-width: 320px" type="search" autocomplete="off" placeholder="Search the decisions…" value="${esc(DV.q)}" />
            <div class="fopts" role="group" aria-label="Show">${DFILTER.map(([k, l, test]) => `<button type="button" class="fopt" data-act="dfilter" data-v="${k}" aria-pressed="${DV.filter === k}">${l} <span class="k">${DECISIONS.filter(test).length}</span></button>`).join('')}</div></div>
           <div class="stack" id="dlist"></div></div>`
        : empty('No decisions yet.', 'They come with the gaps and recommendations.')
    }`
}
function renderDecisions() {
  const log = $('#log-list')
  if (log) {
    const q = DV.logQ.trim().toLowerCase()
    const rows = REC.decisionsLog.filter((x) => `${x.decision} ${x.date} ${x.text}`.toLowerCase().includes(q))
    $('#log-count').textContent = plural(rows.length, 'entry', 'entries')
    log.innerHTML = rows.length
      ? rows
          .map((x) => `<article class="sheetbox item"><div class="row spread"><h2 class="h3">${inl(x.decision)}</h2><span class="k">${day(x.date)}</span></div><p class="prose">${inl(x.text)}</p></article>`)
          .join('')
      : empty('No entry matches.', 'Try fewer words.')
  }
  const box = $('#dlist')
  if (!box) return
  const q = DV.q.trim().toLowerCase()
  const test = DFILTER.find(([k]) => k === DV.filter)[2]
  const rows = DECISIONS.filter(
    (d) => test(d) && `${d.id} ${d.title} ${d.simple || ''} ${d.question} ${d.recommendation}`.toLowerCase().includes(q),
  ).sort(byNeed)
  box.innerHTML = rows.length
    ? rows.map(decisionCard).join('')
    : empty('No decision matches.', 'Change the filter or the words above.')
  refreshReview()
}
function decisionCard(d) {
  const [state, cls] = DSTATE[d.status] || [asWords(d.status), '']
  const options = arr(d.options)
  return `<article class="sheetbox" id="decision-${slug(d.id)}"><div class="item">
      <div class="row"><a class="fid" href="#decision-${slug(d.id)}">${esc(d.id)}</a>${tag(state, cls)}${needsYou(d) ? tag('Needs your answer', 'tag-inverse') : ''}</div>
      <h2 class="h3">${esc(d.title)}</h2>${d.simple ? `<p class="plain">${inl(d.simple)}</p>` : ''}<p class="prose">${inl(d.question)}</p>
      <div class="rec"><span class="label">Recommendation</span><p>${inl(d.recommendation)}</p>${d.why ? `<p class="why">${inl(d.why)}</p>` : ''}</div>
      ${needsYou(d) && holdsWords(d) ? kv([['What waits for it', holdsWords(d)]], 'kv-s') : ''}
      ${d.ownerAnswer ? `<div class="note-box answer"><b>Your answer${d.date ? `, ${day(d.date)}` : ''}:</b> ${inl(d.ownerAnswer)}</div>` : ''}
      <div class="xps">${xp(
        'Options',
        options.length,
        options
          .map((o) => `<div class="opt"><b>${esc(o.name)}</b><div><span class="label">For</span>${proCon(o.pros)}</div><div><span class="label">Against</span>${proCon(o.cons)}</div></div>`)
          .join(''),
        needsYou(d),
      )}${xpText('Background', d.context)}${xp('Sources', arr(d.sources).length, arr(d.sources).length ? list(d.sources.map(cite)) : '')}</div>
      ${arr(d.impact).length ? kv([['Affects', refs(d.impact)]], 'kv-s') : ''}</div>
    <div class="dbar">${reviewSlot('decision', d.id)}</div></article>`
}
const proCon = (x) => (Array.isArray(x) ? list(x) : `<p>${inl(x)}</p>`)
