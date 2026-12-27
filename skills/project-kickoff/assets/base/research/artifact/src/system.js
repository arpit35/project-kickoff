// The parts of the system and who asks whom, for the Process sheet: the same thing drawn and in words.
const SYSTEM = arr(R && R.system)
const PARTS = index(SYSTEM)
const BOX = { w: 170, h: 56, across: 64, down: 20 }

/** Each part stands one column right of the last one that asks it; a circle does not push it further. */
function columnsOf(parts) {
  const at = new Map()
  const visit = (id, column, path) => {
    if (path.includes(id) || (at.get(id) ?? -1) >= column) return
    at.set(id, column)
    for (const { to } of arr(PARTS.get(id)?.calls)) if (PARTS.has(to)) visit(to, column + 1, [...path, id])
  }
  const asked = new Set(parts.flatMap((x) => arr(x.calls).map((c) => c.to)))
  for (const x of parts) if (!asked.has(x.id)) visit(x.id, 0, [])
  for (const x of parts) if (!at.has(x.id)) visit(x.id, 0, [])
  const columns = []
  for (const x of parts) (columns[at.get(x.id)] ??= []).push(x)
  return columns.filter(Boolean)
}
function systemPicture() {
  const place = new Map()
  const columns = columnsOf(SYSTEM)
  const tall = Math.max(...columns.map((c) => c.length)) * (BOX.h + BOX.down) - BOX.down
  columns.forEach((column, i) => {
    const top = (tall - column.length * (BOX.h + BOX.down) + BOX.down) / 2
    column.forEach((x, j) => place.set(x.id, { x: 8 + i * (BOX.w + BOX.across), y: 8 + top + j * (BOX.h + BOX.down) }))
  })
  const wide = columns.length * (BOX.w + BOX.across) - BOX.across
  const lines = SYSTEM.flatMap((x) => arr(x.calls).filter((c) => PARTS.has(c.to) && c.to !== x.id).map((c) => [place.get(x.id), place.get(c.to)]))
  const line = ([a, b]) => {
    const [y1, y2] = [a.y + BOX.h / 2, b.y + BOX.h / 2]
    // To the right from side to side; to the same column or back, around the outside.
    const d =
      b.x > a.x
        ? `M${a.x + BOX.w} ${y1}C${a.x + BOX.w + BOX.across / 2} ${y1} ${b.x - BOX.across / 2} ${y2} ${b.x - 6} ${y2}`
        : `M${a.x + BOX.w} ${y1}C${a.x + BOX.w + BOX.across} ${y1} ${b.x + BOX.w + BOX.across} ${y2} ${b.x + BOX.w + 6} ${y2}`
    return `<path d="${d}" class="sys-line" marker-end="url(#sys-end)"/>`
  }
  const box = (x) => {
    const { x: left, y } = place.get(x.id)
    return `<foreignObject x="${left}" y="${y}" width="${BOX.w}" height="${BOX.h}"><div class="sys-box" data-kind="${esc(slug(x.kind))}"><b>${esc(x.name)}</b>${x.kind ? `<span>${esc(x.kind)}</span>` : ''}</div></foreignObject>`
  }
  const names = SYSTEM.map((x) => x.name).join(', ')
  return `<div class="tbl-wrap sheetbox pad" role="region" aria-label="The parts, drawn" tabindex="0"><svg class="sys" width="${wide + 16 + BOX.across / 2}" height="${tall + 16}" role="img" aria-label="${esc(`${names}. Who asks whom is written below.`)}"><defs><marker id="sys-end" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="8" markerHeight="8" orient="auto"><path d="M1 1 7 4 1 7" class="sys-line"/></marker></defs>${lines.map(line).join('')}${SYSTEM.map(box).join('')}</svg></div>`
}
function systemSection() {
  if (!SYSTEM.length) return ''
  const calls = (x) => arr(x.calls).map((c) => `<span class="small">asks <b>${esc(PARTS.get(c.to)?.name || c.to)}</b>${c.what ? `: ${inl(c.what)}` : ''}</span>`).join('')
  return section(
    'process-system',
    'What the product is made of',
    'An arrow points from the part that asks to the part that answers',
    `${systemPicture()}<div class="sheetbox pad"><ul class="lines">${SYSTEM.map((x) => `<li><span><b>${esc(x.name)}</b>${x.what ? `: ${inl(x.what)}` : ''}</span>${calls(x)}</li>`).join('')}</ul></div>`,
  )
}

/** The way of one slice, as four boxes with how many stand in each now. */
function sliceWay() {
  if (!SLICES.length) return ''
  const c = countOf(SLICES)
  const boxes = [
    ['planned', c.planned + c.blocked, 'What it builds, and how it is proven, is written down.'],
    ['in_progress', c.in_progress, 'One agent builds it with its tests and reports.'],
    ['implemented', c.implemented, 'Another agent, who did not build it, checks it and mends what it finds.'],
    ['validated', c.validated, 'It is done and counts.'],
  ]
  return section(
    'process-way',
    'The way of a slice',
    P ? '' : 'The numbers need the progress',
    `<ol class="way">${boxes.map(([state, n, text]) => `<li class="sheetbox pad stack" style="--gap: 6px">${statusPill(state)}<span class="v">${n}</span><span class="small">${text}</span></li>`).join('')}</ol>`,
  )
}
