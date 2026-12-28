// Sheet 01: what this is, what waits for the owner, the plan in numbers, what has been built, and how
// to review the rest.
const openTodo = REC.ownerActions.filter((a) => !a.done)
const nowTodo = openTodo.filter((a) => a.now !== false)
const laterTodo = openTodo.filter((a) => a.now === false)
// A task of the ledger, "S-002 implement"; its id says nothing to an owner who builds no software.
const taskWords = (r) => `${PLAIN ? '' : `<b>${esc(r.id)}</b> `}${inl(r.step)}`
const NO_PROGRESS =
  'Progress is not available: <code>progress.js</code> did not load, so everything shows as planned.'

function viewOverview() {
  const waiting = REC.ledger.filter((r) => r.status === 'gate')
  const now = REC.ledger.filter((r) => ['in_progress', 'testing', 'implemented'].includes(r.status))
  const done = REC.ledger.filter((r) => ['done', 'validated'].includes(r.status)).length
  const needs = DECISIONS.filter(needsYou)
  const calls = [
    ...waiting.map((r) => `<p>${statusPill('gate')} ${inl(r.step)}</p>`),
    nowTodo.length && `<p><a href="#overview-todo"><b>${plural(nowTodo.length, 'thing')} only you can do${laterTodo.length ? ' now' : ''}</b></a></p>`,
    needs.length && `<p><a href="#overview-choices"><b>${plural(needs.length, 'decision')} for you to make</b></a>, each with a recommendation</p>`,
  ].filter(Boolean)
  const simple = HEADLINE.simple || PROJECT.tagline
  return `
  <section class="hero">
    <div class="stack" style="--gap: 14px">
      <span class="label">Sheet 01 · Overview</span>
      <h1 class="h1">${esc(PROJECT.name)}, the whole plan on one page</h1>
      ${simple ? `<p class="lede">${inl(simple)}</p>` : ''}
      ${PROJECT.tagline && simple !== PROJECT.tagline ? `<p class="prose muted">${inl(PROJECT.tagline)}</p>` : ''}
      ${HEADLINE.whiteSpace ? `<div class="stack" style="--gap: 4px"><span class="label">The open space in the market</span><p class="prose">${inl(HEADLINE.whiteSpace)}</p></div>` : ''}
    </div>
    <div class="stack">
      ${
        calls.length
          ? `<div class="sheetbox pad stack todo-call" style="--gap: 8px"><span class="label">Waiting for you</span>
              ${calls.join('')}${laterTodo.length ? `<p class="small"><a href="#overview-todo">Can wait: ${laterTodo.length}</a></p>` : ''}</div>`
          : ''
      }
      ${HEADLINE.positioning ? `<div class="sheetbox pad stack" style="--gap: 8px"><span class="label">Positioning the research recommends</span><p class="quote">${inl(HEADLINE.positioning)}</p></div>` : ''}
      <div class="sheetbox pad stack" style="--gap: 8px"><span class="label">Where the project stands</span>
        ${
          REC.ledger.length
            ? `<p><b>${done} of ${REC.ledger.length}</b> tasks done.${now.length ? ` Now: ${[...new Set(now.map(taskWords))].join('; ')}.` : ''}</p>`
            : `<p class="muted">${P ? 'No tasks yet.' : NO_PROGRESS}</p>`
        }
        <p class="small muted">${P?.generatedAt ? `Progress as of ${day(P.generatedAt)}, ${esc(P.generatedAt.slice(11, 16))} UTC. ` : ''}<a href="#process">Every task</a></p>
      </div>
    </div>
  </section>
  ${todoSection()}
  ${choicesSection()}
  ${releasesSection()}
  ${screensSection()}
  ${numbersSection()}
  ${builtSection()}
  ${changesSection()}
  ${deferredSection()}
  ${reviewSection()}`
}

function todoSection() {
  const finished = REC.ownerActions.length - openTodo.length
  const items = (actions, box = '') =>
    `<ol class="todo${box}">${actions
      .map(
        (a) =>
          `<li><span>${inl(a.action)}</span><span class="row spread small muted"><span>${a.unblocks ? `Unblocks ${inl(a.unblocks)}` : ''}</span><span>${a.raised ? `since ${day(a.raised)}` : ''}</span></span></li>`,
      )
      .join('')}</ol>`
  // What can wait is folded, under the headings of the project's own list.
  const groups = [...new Set(laterTodo.map((a) => a.when))].map((when) => [when, laterTodo.filter((a) => a.when === when)])
  const body = !openTodo.length
    ? empty('No account, key, payment or approval is waiting.', 'What only you can get or sign is listed here when it comes up.')
    : `${nowTodo.length ? items(nowTodo, ' sheetbox') : empty('No account, key, payment or approval is needed today.', 'What will be needed later is below.')}${groups.length ? `<div class="xps">${groups.map(([when, actions]) => xp(esc(when), actions.length, items(actions))).join('')}</div>` : ''}`
  const title = `Your to-do${nowTodo.length ? ` <span class="count">${nowTodo.length}</span>` : ''}`
  return section('overview-todo', title, finished ? `${finished} done before` : '', body)
}

/** The decisions that wait for the owner, one line each: what the answer holds up, the first needed on top. */
function choicesSection() {
  const rows = DECISIONS.filter(needsYou).sort(byNeed)
  if (!rows.length) return ''
  return section(
    'overview-choices',
    `Decisions for you <span class="count">${rows.length}</span>`,
    'The one that is needed first is on top. Each has a recommendation.',
    `<ol class="todo sheetbox">${rows
      .map((d) => `<li><a href="#decision-${slug(d.id)}"><b>${esc(d.title)}</b></a>${holdsWords(d) ? `<span class="small muted">${holdsWords(d)}</span>` : ''}</li>`)
      .join('')}</ol>`,
  )
}

/** The first release with its milestones, the later ones folded, and the way to what comes later. */
function releasesSection() {
  const first = RELEASES.find((r) => milestonesIn(r.id).length)
  if (!first) return ''
  const size = (r) => {
    const n = FEATURES.filter((f) => f.release === r.id).length
    const ms = milestonesIn(r.id).length
    return [ms && `${plural(slicesIn(r.id).length, 'slice')} in ${plural(ms, 'milestone')}`, n && plural(n, 'feature')].filter(Boolean).join(' · ')
  }
  const row = (m) => `<li><span><a href="#milestone-${slug(m.id)}">${esc(m.title)}</a> <span class="k">${esc(m.id)} · ${plural(live(arr(slicesOfMs.get(m.id))).length, 'slice')}</span></span></li>`
  const what = (r) => `<p class="prose">${inl(r.goal)}</p>${milestonesIn(r.id).length ? `<ul class="lines">${milestonesIn(r.id).map(row).join('')}</ul>` : ''}`
  const terms = termWords('slice', 'milestone')
  const later = laterFeatures().length
  const rest = RELEASES.filter((r) => r !== first).map((r) => xp(`${esc(r.id)} · ${esc(r.title || r.id)}`, slicesIn(r.id).length ? plural(slicesIn(r.id).length, 'slice') : '', `<p class="small muted">${size(r)}</p>${what(r)}`))
  return section(
    'overview-releases',
    'What comes first, and what comes later',
    '',
    `${terms ? `<p class="prose muted">${terms}</p>` : ''}
    <div class="sheetbox pad stack"><div class="row">${tag(first.id, 'tag-mono')}<h3 class="h3">${esc(first.title || first.id)}</h3><span class="muted small">${size(first)}</span></div>${what(first)}</div>
    ${rest.length ? `<div class="xps">${rest.join('')}</div>` : ''}
    ${later ? `<div class="subnav"><a class="chip" href="#roadmap-later">What comes later, and what is done until then <span class="k">${later}</span></a></div>` : ''}`,
  )
}

/** A look at the product: its drawn screens, two rows of them at most; while there are few, also some that are only planned. */
function screensSection() {
  if (!SCREENS.length) return ''
  const drawn = SCREENS.filter(isDrawn)
  const some = [...drawn, ...SCREENS.filter((s) => !isDrawn(s))].slice(0, Math.min(10, Math.max(4, drawn.length)))
  return section('overview-screens', 'How it will look', `<a href="#screens">Every screen (${SCREENS.length})</a>`, screenCards(some))
}

function numbersSection() {
  const by = (o) => FEATURES.filter((f) => f.origin === o).length
  const c = countOf(SLICES)
  const openD = DECISIONS.filter((d) => d.status === 'open').length
  const total = REC.actuals.overall?.totalMin || 0
  const inSlices = FEATURES.filter((f) => builtState(f.id) !== 'unsliced').length
  const cut = RELEASES.filter((r) => milestonesIn(r.id).length)
  const kpi = (label, value, text) =>
    `<div class="kpi"><span class="label">${w(label)}</span><span class="v">${value}</span><span class="s">${text}</span></div>`
  const tiles = [
    kpi('Features', fmt(FEATURES.length), FEATURES.length ? `${inSlices < FEATURES.length && SLICES.length ? `${inSlices} ${w('of them are in a slice')}. ` : ''}${by('owner')} your ideas · ${by('research')} from research · ${by('gap')} fill a gap` : 'Planning has not reached them yet.'),
    SCREENS.length
      ? kpi('Screens', fmt(SCREENS.length), `${KNOWS_DRAWINGS ? `${SCREENS.filter(isDrawn).length} drawn, ` : ''}in ${plural(AREAS.length, 'area')}. <a href="#screens">See them</a>`)
      : kpi('Areas', fmt(AREAS.length), AREAS.length ? esc(few(AREAS.map((a) => a.name))) : 'The screens or parts of the product.'),
    kpi('Gaps found', fmt(GAPS.length), GAPS.length ? `${criticWords()}<a href="#research-gaps">Read them</a>` : 'Research has not reported yet.'),
    kpi('Decisions', fmt(DECISIONS.length), DECISIONS.length ? `${openD ? `${openD} still open` : 'All settled'}. <a href="#decisions">See them</a>` : 'None recorded yet.'),
    kpi('Competitors', fmt(COMPETITORS.length), COMPETITORS.length ? '<a href="#research-competitors">What each one does</a>' : 'None studied yet.'),
    kpi('Milestones', fmt(MILESTONES.length), cut.length ? `in ${plural(cut.length, 'release')}: ${esc(few(cut.map((r) => r.id)))}` : 'Being planned.'),
    kpi('Slices built', c.total ? `${c.validated}<small>of ${c.total}</small>` : '—', c.total ? '<a href="#roadmap">The roadmap</a>' : 'Being planned.'),
    kpi('Time so far, measured', dur(total), total ? `Agents at work, in ${plural(REC.actuals.overall.runs || 0, 'run')}.` : 'Nothing measured yet.'),
  ]
  return section(
    'overview-numbers',
    'The plan in numbers',
    R.generated ? `Plan built ${day(R.generated)}` : '',
    `<div class="kpis">${tiles.join('')}</div>${releaseBars()}`,
  )
}
function criticWords() {
  const n = {}
  for (const g of GAPS) if (g.critic?.verdict) n[g.critic.verdict] = (n[g.critic.verdict] || 0) + 1
  const words = Object.entries(n).map(([k, v]) => `${v} ${esc(CRITIC[k] ? CRITIC[k][0].replace(/^.*: /, '') : asWords(k).toLowerCase())}`)
  return words.length ? `After a second check: ${words.join(', ')}. ` : ''
}
function releaseBars() {
  const rows = RELEASES.map((r) => {
    const fs = FEATURES.filter((f) => f.release === r.id)
    return { r, mine: fs.filter((f) => f.origin === 'owner').length, total: fs.length }
  })
  const max = Math.max(...rows.map((x) => x.total), 0)
  if (!max) return ''
  const bar = (n) => (n ? `<i class="b-W" style="width:${((n / max) * 62).toFixed(1)}%"></i>` : '')
  return `<div class="sheetbox pad stack"><div class="row spread"><h3 class="h3">${w('Features in each release')}</h3>
    <div class="legend"><span><i class="b-idea"></i>Your ideas</span><span><i class="b-sugg"></i>Suggested by the research</span></div></div>
    <div class="bars">${rows
      .map(
        ({ r, mine, total }) =>
          `<b title="${esc(r.title)}">${esc(r.id)}</b><div class="bar">${bar(mine).replace('b-W', 'b-idea')}${bar(total - mine).replace('b-W', 'b-sugg')}<span>${mine} yours · ${total - mine} suggested</span></div>`,
      )
      .join('')}</div></div>`
}

function builtSection() {
  const groups = REC.whatsNew.filter((g) => g.items.length)
  const built = countOf(SLICES).validated
  const body = groups.length
    ? `<div class="xps">${groups
        .map((g, i) =>
          xp(esc(g.title), g.items.length, `<ul class="lines">${g.items.map((t) => `<li><span>${inl(t)}</span></li>`).join('')}</ul>`, i === 0),
        )
        .join('')}</div>`
    : empty(
        built ? 'Nothing yet that a user would notice.' : 'Nothing built yet.',
        `${built ? `${plural(built, 'slice')} ${built === 1 ? 'is' : 'are'} built: <a href="#roadmap">see the roadmap</a>. ` : ''}Each piece of work that changes what a user can do adds a line here, in plain words.`,
      )
  return section('overview-built', 'What’s been built', '', body)
}

function changesSection() {
  const rows = arr(HEADLINE.topChanges)
  if (!rows.length) return ''
  return section(
    'overview-changes',
    'What the research changed in your plan',
    '<a href="#research">All the research</a>',
    `<div class="cards">${rows
      .map(
        (x) =>
          `<article class="sheetbox item"><h3 class="h3">${esc(x.area)}</h3>${kv([['Your plan', inl(x.ownerPlan)], ['Recommended', inl(x.recommended)]], 'kv-s')}${xpText('Why', x.why)}</article>`,
      )
      .join('')}</div>`,
  )
}

function deferredSection() {
  const rows = arr(R.visionDeferred)
  if (!rows.length) return ''
  return section(
    'overview-later',
    'Left for later',
    'Points of your brief that no feature takes up',
    `<div class="sheetbox pad">${kv(rows.map((x) => [x.ref, `${VISION.has(x.ref) ? `<b>${inl(VISION.get(x.ref))}</b><br>` : ''}${inl(x.why)}`]), 'kv-s')}</div>`,
  )
}

function reviewSection() {
  if (!FEATURES.length && !DECISIONS.length) return ''
  // For an owner who builds no software the research comes last: they judge the product, not the market.
  const gaps = GAPS.length && 'Read the <a href="#research-gaps">gaps and recommendations</a>: what the market lacks, and what it means for this project.'
  const steps = [
    !PLAIN && gaps,
    DECISIONS.length && 'Settle the <a href="#decisions">decisions</a>. Each has a recommendation; choose otherwise where you disagree.',
    SCREENS.length && 'Look at <a href="#screens">every screen</a>. Does it show what you had in mind?',
    FEATURES.length && 'Walk the <a href="#product">product</a>, area by area. Mark a feature <b>Keep</b>, <b>Change</b> or <b>Cut</b>, and add a note when you want something different.',
    MILESTONES.length && 'Check the <a href="#roadmap">roadmap</a>: is the first thing you can use the right one, and is the order right?',
    PLAIN && gaps,
    'What you do not mark stays as planned.',
  ].filter(Boolean)
  return section(
    'overview-review',
    'How to review this page',
    '',
    `<div class="hero"><ol class="steps prose">${steps.map((s) => `<li><span>${s}</span></li>`).join('')}</ol><div class="banner">${ICON.info}<div class="stack" style="--gap: 8px" id="review-status">${reviewStatus()}</div></div></div>`,
  )
}
