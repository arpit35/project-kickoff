// The little Markdown the project's own files use, its process and its research notes: paragraphs, lists, tables, headings and
// code. The words inside go through inl(), so everything is escaped.
const MD_ITEM = /^(\s*)(?:[-*]|(\d+)\.)\s+(.*)$/
const mdCells = (line) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replaceAll('\\|', '|'))

function md(text) {
  const lines = String(text || '').split('\n')
  const out = []
  let i = 0
  const isStart = (line) => /^\s*(```|\||#{1,6}\s)/.test(line) || MD_ITEM.test(line)
  while (i < lines.length) {
    const line = lines[i]
    if (!line.trim()) i++
    else if (/^\s*```/.test(line)) {
      const from = ++i
      while (i < lines.length && !/^\s*```/.test(lines[i])) i++
      out.push(`<pre tabindex="0"><code>${esc(lines.slice(from, i++).join('\n'))}</code></pre>`)
    } else if (/^\s*\|/.test(line)) {
      const rows = []
      while (/^\s*\|/.test(lines[i] || '')) rows.push(mdCells(lines[i++]))
      const [head, , ...body] = rows
      out.push(`<div class="tbl-wrap" role="region" aria-label="Table" tabindex="0"><table class="tbl"><thead><tr>${head.map((c) => `<th scope="col">${inl(c)}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${inl(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`)
    } else if (/^\s*#{1,6}\s/.test(line)) {
      out.push(`<h3 class="h3">${inl(line.replace(/^\s*#+\s+/, ''))}</h3>`)
      i++
    } else if (MD_ITEM.test(line)) {
      const [, indent, number] = MD_ITEM.exec(line)
      const items = []
      while (i < lines.length) {
        const m = MD_ITEM.exec(lines[i])
        if (!m || m[1].length !== indent.length || Boolean(m[2]) !== Boolean(number)) break
        const own = [m[3]]
        // What stands further in belongs to the item: its next line, or a list below it.
        for (i++; i < lines.length && lines[i].trim() && /^\s*/.exec(lines[i])[0].length > indent.length; i++)
          own.push(lines[i].slice(indent.length + 2))
        while (i < lines.length && !lines[i].trim() && MD_ITEM.exec(lines[i + 1] || '')?.[1].length === indent.length) i++
        items.push(own)
      }
      const html = (own) => {
        const nested = own.findIndex((l, n) => n && isStart(l))
        const words = (nested < 0 ? own : own.slice(0, nested)).map((l) => l.trim()).join(' ')
        return `<li>${inl(words)}${nested < 0 ? '' : md(own.slice(nested).join('\n'))}</li>`
      }
      out.push(number ? `<ol start="${number}">${items.map(html).join('')}</ol>` : `<ul>${items.map(html).join('')}</ul>`)
    } else {
      const from = i++
      while (i < lines.length && lines[i].trim() && !isStart(lines[i])) i++
      out.push(`<p>${inl(lines.slice(from, i).map((l) => l.trim()).join(' '))}</p>`)
    }
  }
  return out.length ? `<div class="md">${out.join('')}</div>` : ''
}
