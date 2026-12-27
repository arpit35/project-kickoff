// The owner's review: Keep, Change or Cut on a feature, the recommendation or an override on a
// decision, and a note on either. Where it is kept (FEEDBACK.md):
//   live      the artifact's database, when the page runs on claude.ai and declares it;
//   readonly  the same, for someone who may only look;
//   local     this browser, everywhere else; "Copy my review" hands it over as text.
const RV = {
  mode: 'pending',
  db: null,
  me: null,
  comments: null,
  feature: new Map(),
  decision: new Map(),
  noteOpen: new Set(),
  pressed: false, // a button is held down
  timers: new Map(),
  typing: new Map(),
  queue: new Map(),
}
const COLLECTION = { feature: 'featureReviews', decision: 'decisionReviews' }
const itemOf = (kind, id) => (kind === 'feature' ? FEAT : DEC).get(id)

async function initReview() {
  const claude = window.claude
  if (!claude || typeof claude.use !== 'function') return goLocal()
  claude
    .use('comments')
    .then((c) => {
      RV.comments = c || null
      refreshReview()
    })
    .catch(() => {})
  // The database can take long to answer, or never: after a while the page works without it.
  const waiting = setTimeout(goLocal, 10000)
  try {
    const [db, user] = await Promise.all([claude.use('db'), claude.use('user')])
    clearTimeout(waiting)
    if (!db) return goLocal()
    // A review already started in this browser is not swapped for another one mid-way.
    if (RV.mode === 'local' && RV.feature.size + RV.decision.size) return
    RV.me = user ? await user.id() : null
    const can = user ? await user.can('data.write') : null
    RV.db = db
    for (const kind of ['feature', 'decision'])
      db.collection(COLLECTION[kind])
        .limit(1000)
        .onSnapshot(
          (snap) => {
            RV[kind] = new Map(snap.docs.map((d) => [d.id, d.data()]))
            refreshReview()
          },
          () => setReviewMode('readonly'),
        )
    setReviewMode(can === false ? 'readonly' : 'live')
  } catch {
    clearTimeout(waiting)
    goLocal()
  }
}
function goLocal() {
  if (RV.mode !== 'pending') return
  const kept = store.get().review || {}
  for (const kind of ['feature', 'decision']) RV[kind] = new Map(Object.entries(kept[kind] || {}))
  setReviewMode('local')
}
function setReviewMode(mode) {
  RV.mode = mode
  refreshReview()
}

const canReview = () => RV.mode === 'live' || RV.mode === 'local'
function saveReview(kind, id, patch) {
  if (!canReview()) return
  const before = RV[kind].get(id) || {}
  const next = {
    id,
    title: itemOf(kind, id)?.title || '',
    verdict: before.verdict ?? null,
    note: before.note ?? '',
    ...(kind === 'decision' ? { option: before.option ?? null } : {}),
    ...patch,
    updatedAt: new Date().toISOString(),
    updatedBy: RV.me,
  }
  if (kind === 'decision' && next.verdict !== 'override') next.option = null
  const blank = !next.verdict && !String(next.note).trim()
  if (blank) RV[kind].delete(id)
  else RV[kind].set(id, next)
  if (RV.mode === 'live') writeReview(kind, id, blank ? null : next)
  else {
    const review = Object.fromEntries(
      ['feature', 'decision'].map((k) => [k, Object.fromEntries(RV[k])]),
    )
    if (!store.set({ review }))
      toast('This browser does not keep data, so copy your review before you close the page.')
  }
  refreshReview()
}
// One write at a time for each document, in the order they were made; one retry when the store is busy.
function writeReview(kind, id, body) {
  const key = kind + '/' + id
  const ref = RV.db.collection(COLLECTION[kind]).doc(id)
  const write = () => (body ? ref.set(body) : ref.delete())
  const wait = (ms) => new Promise((done) => setTimeout(done, ms))
  const job = (RV.queue.get(key) || Promise.resolve())
    .then(write)
    .catch((e) => (e?.code === 'unavailable' ? wait(800).then(write) : Promise.reject(e)))
    .catch((e) =>
      toast(
        e?.code === 'quota_exceeded'
          ? 'The review store is full, so this was not saved.'
          : 'That change was not saved. Copy your review to be safe, then try again.',
      ),
    )
    .finally(() => {
      if (RV.queue.get(key) === job) RV.queue.delete(key)
      refreshReview()
    })
  RV.queue.set(key, job)
}
function noteTyped(kind, id, value, now = false) {
  const key = kind + '/' + id
  if (now && !RV.timers.has(key)) return
  clearTimeout(RV.timers.get(key))
  const save = () => {
    RV.timers.delete(key)
    RV.typing.delete(key)
    saveReview(kind, id, { note: value })
  }
  if (now) save()
  else {
    RV.timers.set(key, setTimeout(save, 900))
    RV.typing.set(key, save)
  }
}
// The page is closed or put aside before the pause that saves a note.
const saveTyped = () => [...RV.typing.values()].forEach((save) => save())

// A note is saved when it is left, and the press on another button is what leaves it. The buttons are drawn anew
// only after that press: otherwise the click would find its button gone, and the verdict would be lost.
function watchPresses() {
  document.addEventListener('mousedown', () => (RV.pressed = true))
  document.addEventListener('click', () => (RV.pressed = false), true)
  document.addEventListener('mouseup', () =>
    setTimeout(() => {
      RV.pressed = false
      refreshReview()
    }),
  )
}

// ------------------------------------------------------------------ controls
const reviewSlot = (kind, id) => `<div class="rv" data-rv="${esc(id)}" data-kind="${kind}"></div>`
function reviewControls(kind, id) {
  const r = RV[kind].get(id) || {}
  const key = kind + '/' + id
  const comment = RV.comments
    ? `<button type="button" class="btn btn-ghost" data-act="comment" data-target="${kind}-${slug(id)}">${ICON.comment}Comment</button>`
    : ''
  if (RV.mode === 'pending') return comment
  const off = canReview() ? '' : ' disabled'
  const choices =
    kind === 'feature'
      ? [
          ['keep', 'Keep', 'keep'],
          ['change', 'Change', 'change'],
          ['cut', 'Cut', 'cut'],
        ]
      : [
          ['recommendation', 'Go with the recommendation', 'keep'],
          ['override', 'Choose otherwise', 'change'],
        ]
  const noteId = `note-${kind}-${slug(id)}`
  const showNote = r.note || ['change', 'cut', 'override'].includes(r.verdict) || RV.noteOpen.has(key)
  let html = `<div class="seg" role="group" aria-label="Your verdict on ${esc(id)}">${choices
    .map(
      ([v, label, icon]) =>
        `<button type="button" data-act="verdict" data-kind="${kind}" data-id="${esc(id)}" data-v="${v}" aria-pressed="${r.verdict === v}"${off}>${ICON[icon]}${label}</button>`,
    )
    .join('')}</div>`
  if (!showNote && canReview())
    html += `<button type="button" class="btn btn-ghost" data-act="note" data-kind="${kind}" data-id="${esc(id)}">Add a note</button>`
  html += comment
  if (r.verdict || r.note)
    html += `<span class="muted small" data-saved>${RV.queue.has(key) || RV.timers.has(key) ? 'Saving…' : 'Saved'}</span>`
  if (!showNote) return html
  let options = ''
  if (kind === 'decision' && r.verdict === 'override')
    options = `<label class="small muted" for="opt-${slug(id)}">Go with this instead</label><select class="sel" id="opt-${slug(id)}" data-option="${esc(id)}"${off}><option value="">Choose an option…</option>${arr(
      DEC.get(id)?.options,
    )
      .map((o) => `<option${r.option === o.name ? ' selected' : ''}>${esc(o.name)}</option>`)
      .join('')}<option value="other"${r.option === 'other' ? ' selected' : ''}>Something else (say what in the note)</option></select>`
  const hint = { change: 'What should change?', cut: 'Why cut it?', override: 'What instead, and why?' }
  return `${html}<div class="rv-full">${options}<label class="sr" for="${noteId}">Note on ${esc(id)}</label><textarea id="${noteId}" data-note="${esc(id)}" data-kind="${kind}" maxlength="4000" placeholder="${hint[r.verdict] || 'Your note'}"${off ? ' readonly' : ''}>${esc(r.note || '')}</textarea></div>`
}
function refreshReview() {
  if (RV.pressed) return
  for (const el of $$('[data-rv]')) {
    const { rv: id, kind } = el.dataset
    // Never redraw a field that is being typed in: refresh only the buttons around it.
    if (el.contains(document.activeElement) && document.activeElement.matches('textarea, select')) {
      const r = RV[kind].get(id) || {}
      for (const b of $$('[data-v]', el)) b.setAttribute('aria-pressed', String(r.verdict === b.dataset.v))
      const saved = $('[data-saved]', el)
      const key = kind + '/' + id
      if (saved) saved.textContent = RV.queue.has(key) || RV.timers.has(key) ? 'Saving…' : 'Saved'
      continue
    }
    const had = el.contains(document.activeElement) ? document.activeElement.dataset : null
    const again = had && { act: had.act, v: had.v }
    el.innerHTML = reviewControls(kind, id)
    if (again) $$('button', el).find((b) => b.dataset.act === again.act && b.dataset.v === again.v)?.focus()
  }
  const box = $('#review-status')
  if (box) box.innerHTML = reviewStatus()
}

// ------------------------------------------------------------------ summary and hand-over
const reviewedOnly = (kind) =>
  [...RV[kind].entries()].filter(([id, r]) => itemOf(kind, id) && (r.verdict || r.note))
function reviewStatus() {
  const f = reviewedOnly('feature')
  const d = reviewedOnly('decision')
  const n = (rows, v) => rows.filter(([, r]) => r.verdict === v).length
  const where = {
    pending: 'Checking where your review can be kept…',
    live: '<b>Your review is saved with this page.</b> Every click is kept, and Claude reads it back when you say you are done.',
    readonly: '<b>You can read the review here, but not change it.</b>',
    local: '<b>Your review is kept in this browser only.</b> When you are done, copy it and paste it into the session with Claude.',
  }[RV.mode]
  const text = reviewText()
  return `<p>${where}</p>
    <p class="small">${plural(f.length, 'feature')} of ${fmt(FEATURES.length)} reviewed: ${n(f, 'keep')} keep, ${n(f, 'change')} change, ${n(f, 'cut')} cut. ${plural(d.length, 'decision')} of ${fmt(DECISIONS.length)}: ${n(d, 'recommendation')} with the recommendation, ${n(d, 'override')} otherwise.</p>
    ${
      f.length + d.length
        ? `<div class="row"><button type="button" class="btn btn-primary" data-act="copy-review">Copy my review</button></div>
           <label class="sr" for="review-text">Your review as text</label><textarea id="review-text" readonly hidden rows="8">${esc(text)}</textarea>`
        : ''
    }`
}
function reviewText() {
  const line = ([id, r], kind) => {
    const verdict = r.verdict === 'override' ? `override${r.option ? ` with "${r.option}"` : ''}` : r.verdict
    const note = r.note ? ` Note: ${String(r.note).trim().replace(/\s+/g, ' ')}` : ''
    return `- ${id} ${itemOf(kind, id).title}: ${verdict || 'note only'}.${note}`
  }
  const rows = (kind) => reviewedOnly(kind).map((x) => line(x, kind))
  const f = rows('feature')
  const d = rows('decision')
  return [
    `Review of the ${PROJECT.name} plan (built ${String(R.generated || '').slice(0, 10) || 'date unknown'})`,
    '',
    'Features',
    ...(f.length ? f : ['- none reviewed']),
    '',
    'Decisions',
    ...(d.length ? d : ['- none reviewed']),
    '',
    `Not reviewed, so as planned: ${plural(FEATURES.length - f.length, 'feature')}, ${plural(DECISIONS.length - d.length, 'decision')}.`,
  ].join('\n')
}
async function copyReview() {
  const box = $('#review-text')
  try {
    await navigator.clipboard.writeText(reviewText())
    toast('Copied. Paste it into the session with Claude.')
  } catch {
    // The browser refused: show the text, selected, for the reader to copy.
    box.hidden = false
    box.focus()
    box.select()
    toast('Copying is blocked here. The text is selected: copy it with your keyboard.')
  }
}
