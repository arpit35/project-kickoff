// Sheet 02: gaps and recommendations, the topics researched, the head to head and the competitors.
const VERDICT = {
  feasible: ['Feasible', 't-good'],
  'feasible-with-changes': ['Feasible with changes', 't-warn'],
  'not-now': ['Not now', 't-crit'],
}
// The critic of the research: another agent that went through every gap again.
const CRITIC = {
  upheld: ['Second check: holds', 't-good'],
  narrowed: ['Second check: holds in part', 't-warn'],
  refuted: ['Second check: does not hold', 't-crit'],
}
const oneOf = (map, key) => (map[key] ? tag(map[key][0], map[key][1]) : key ? tag(asWords(key)) : '')
// A source can be an address, a file of the project or plain words.
const source = (s) => (Array.isArray(s) ? s.map(source).join(', ') : inl(s))
const finding = (text, confidence, src) =>
  `<div class="find"><span class="conf conf-${esc(slug(confidence))}">${esc(confidence || '')}</span><span>${inl(text)}</span>${src ? `<span class="src">${source(src)}</span>` : ''}</div>`

function viewResearch() {
  const has = GAPS.length + TOPICS.length + COMPETITORS.length
  const nav = [
    ['research-gaps', 'Gaps and recommendations', GAPS.length],
    ['research-topics', 'Topics', TOPICS.length],
    ['research-matrix', 'Head to head', HH.caps.length],
    ['research-competitors', 'Competitors', COMPETITORS.length],
  ]
  return `${pageHead('research', 'What the research found', 'Every claim names its source and how sure it is. Open a card to see what it rests on.')}
    <nav class="subnav" aria-label="Parts of the research">${nav.map(([id, l, n]) => `<a class="chip" href="#${id}">${l} <span class="k">${n}</span></a>`).join('')}</nav>
    ${has ? '' : `<div style="margin-top: 22px">${empty('The research has not reported yet.', 'It fills this sheet when the first notes are digested.')}</div>`}
    ${gapsSection()}${topicsSection()}${matrixSection()}${competitorsSection()}`
}

function gapsSection() {
  const body = GAPS.length
    ? GAPS.map(gapCard).join('')
    : empty('No gaps recorded yet.', 'A gap is something people need that nobody serves well. Each comes with its evidence, a recommendation and the verdict of a second check.')
  return section('research-gaps', 'Gaps and recommendations', '', `<div class="stack">${body}</div>`)
}
function gapCard(g) {
  const becomes = [...arr(g.becomes?.featureIds), ...arr(g.becomes?.decisionIds)]
  const evidence = arr(g.evidence)
  return `<article class="sheetbox item" id="gap-${slug(g.id)}">
    <div class="row"><span class="fid">${esc(g.id)}</span>${tag(g.kind)}${g.size ? tag(`${g.size} gap`, 'tag-outline') : ''}${g.confidence ? tag(`${g.confidence} confidence`, 'tag-outline') : ''}${oneOf(CRITIC, g.critic?.verdict)}</div>
    <h3 class="h3">${esc(g.title)}</h3>
    ${g.simple ? `<p class="plain">${inl(g.simple)}</p>` : ''}
    ${g.recommendation ? `<div class="rec"><span class="label">Recommendation</span><p>${inl(g.recommendation)}</p></div>` : ''}
    ${kv([['Who feels it', inl(g.whoFeelsIt)], ['Served today by', inl(g.whoServesItToday)], ['If we ignore it', inl(g.costOfIgnoring)], ['The second check says', inl(g.critic?.note)], ['Becomes', refs(becomes)]], 'kv-s')}
    <div class="xps">${xp('Evidence', evidence.length, evidence.map((e) => finding(e.claim, e.confidence, e.source)).join(''))}${xpList('Other ways to answer it', g.alternatives)}</div>
  </article>`
}

function topicsSection() {
  const body = TOPICS.length
    ? TOPICS.map((t) => {
        const found = arr(t.keyFindings)
        return `<article class="sheetbox item" id="topic-${slug(t.id)}">
          <div class="row">${oneOf(VERDICT, t.verdict)}<h3 class="h3">${esc(t.title)}</h3></div>
          <p class="prose">${inl(t.simple || t.summary)}</p>
          ${t.recommendation ? `<div class="rec"><span class="label">Recommendation</span><p>${inl(t.recommendation)}</p></div>` : ''}
          <div class="xps">${t.simple && t.summary ? xpText('In more detail', t.summary) : ''}${xp('Key findings', found.length, found.map((k) => finding(k.finding, k.confidence, k.source)).join(''))}${xpList('Risks', t.risks)}${xpList('Open questions', t.openQuestions)}</div>
          ${notesFold(t.notesFile)}
        </article>`
      }).join('')
    : empty('No topics yet.', 'Each topic ends in a verdict: feasible, feasible with changes, or not now.')
  return section('research-topics', 'Topics', '', `<div class="stack">${body}</div>`)
}

/**
 * How much of what we plan a competitor already has: 1 for each capability of ours that it has whole, less for
 * less, by the order of the matrix's levels. Null without a matrix.
 */
function closeness(id) {
  const own = HH.caps.filter((c) => arr(MATRIX.ours?.[c.id]?.featureIds).length)
  const levels = arr(MATRIX.levels).map((l) => l.id)
  if (!own.length || levels.length < 2 || !HH.products.some((p) => p.id === id)) return null
  const ratings = HH.products.find((p) => p.id === id).ratings || {}
  return own.reduce((sum, c) => {
    const at = levels.indexOf(ratings[c.id]?.level)
    return sum + (at < 0 ? 0 : 1 - at / (levels.length - 1))
  }, 0)
}
function competitorsSection() {
  const near = new Map(COMPETITORS.map((c) => [c.id, closeness(c.id)]))
  const isRated = [...near.values()].some((n) => n !== null)
  const sorted = isRated ? COMPETITORS.slice().sort((a, b) => (near.get(b.id) ?? -1) - (near.get(a.id) ?? -1)) : COMPETITORS
  const body = COMPETITORS.length
    ? `<div class="cards">${sorted.map(
        (c) => `<article class="sheetbox item" id="competitor-${slug(c.id)}">
          <div class="row spread"><h3 class="h3">${esc(c.name)}</h3><span class="row" style="--gap: 6px">${c.category ? tag(c.category) : ''}${c.status ? tag(c.status, 'tag-outline') : ''}</span></div>
          <p>${inl(c.whatItDoes)}</p>
          ${kv([['Pricing', inl(c.pricing)], ['What we learn', c.lesson ? `<span style="color: var(--ink)">${inl(c.lesson)}</span>` : ''], ['Site', c.url ? extLink(c.url) : '']], 'kv-s')}
          <div class="xps">${xpList('Strengths', c.strengths)}${xpList('Weaknesses', c.weaknesses)}${notesFold(c.notesFile)}</div>
        </article>`,
      ).join('')}</div>`
    : empty('No competitors yet.', 'Each gets a card: what it does, what it costs, where it is strong and weak, and what we learn from it.')
  return section('research-competitors', 'Competitors', isRated ? 'The one that has most of what we plan comes first' : '', body)
}
