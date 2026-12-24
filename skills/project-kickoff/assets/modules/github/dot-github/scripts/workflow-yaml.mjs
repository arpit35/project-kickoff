// A small, strict reader for the YAML that GitHub Actions workflows (and Trivy's ignore file) are
// written in, so that the checks here can look at the structure instead of matching lines. It reads block
// mappings and sequences, plain, single- and double-quoted scalars (a plain one may continue on
// more-indented lines), literal and folded block scalars with their chomping indicators, one-line
// flow sequences and mappings, comments and a leading `---`. Every scalar stays a string, keys
// included (`on` is a key, not YAML 1.1's boolean), so `timeout-minutes: 10` reads as '10'.
//
// Anything outside that subset (anchors, aliases, tags, multi-line flow or quoted scalars, tabs in
// indentation, a duplicate key) throws a YamlError with its line number: a check that cannot read
// a file must fail rather than pass it unchecked.
//
// Zero dependencies.

export class YamlError extends Error {
  constructor(message, line) {
    super(line ? `line ${line}: ${message}` : message)
    this.name = 'YamlError'
    this.line = line
  }
}

const isBlankOrComment = (line) => /^\s*(#.*)?$/.test(line)
const indentOf = (line) => /^ */.exec(line)[0].length

/** Strip a trailing ` # comment` from a plain value (a `#` after whitespace starts one). */
function stripComment(text) {
  const m = /(^|\s)#/.exec(text)
  return (m ? text.slice(0, m.index) : text).trimEnd()
}

function unquoteDouble(body, line) {
  return body.replace(/\\(.)/g, (_, c) => {
    const map = { n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\', '/': '/', 0: '\0', ' ': ' ' }
    if (!(c in map)) throw new YamlError(`unsupported escape \\${c}`, line)
    return map[c]
  })
}

/** A quoted scalar at the start of `text`: { value, rest } or null. */
function readQuoted(text, line) {
  if (text[0] === "'") {
    const m = /^'((?:[^']|'')*)'/.exec(text)
    if (!m) throw new YamlError('unterminated single-quoted scalar', line)
    return { value: m[1].replace(/''/g, "'"), rest: text.slice(m[0].length) }
  }
  if (text[0] === '"') {
    const m = /^"((?:[^"\\]|\\.)*)"/.exec(text)
    if (!m) throw new YamlError('unterminated double-quoted scalar', line)
    return { value: unquoteDouble(m[1], line), rest: text.slice(m[0].length) }
  }
  return null
}

/** One-line flow collection (`[a, 'b']`, `{ a: b }`) starting at text[pos]. */
function readFlow(text, line) {
  let pos = 0
  const ws = () => {
    while (text[pos] === ' ') pos++
  }
  const scalar = (stops) => {
    ws()
    const q = readQuoted(text.slice(pos), line)
    if (q) {
      pos = text.length - q.rest.length
      return q.value
    }
    const start = pos
    while (pos < text.length && !stops.includes(text[pos])) pos++
    return text.slice(start, pos).trim()
  }
  const node = () => {
    ws()
    if (text[pos] === '[') {
      pos++
      const out = []
      ws()
      if (text[pos] === ']') {
        pos++
        return out
      }
      for (;;) {
        out.push(node())
        ws()
        if (text[pos] === ',') pos++
        else if (text[pos] === ']') {
          pos++
          return out
        } else throw new YamlError('unterminated flow sequence', line)
      }
    }
    if (text[pos] === '{') {
      pos++
      const out = {}
      ws()
      if (text[pos] === '}') {
        pos++
        return out
      }
      for (;;) {
        const key = scalar([':', ',', '}'])
        if (text[pos] !== ':') throw new YamlError('flow mapping entry without a value', line)
        pos++
        if (key in out) throw new YamlError(`duplicate key "${key}"`, line)
        out[key] = node()
        ws()
        if (text[pos] === ',') pos++
        else if (text[pos] === '}') {
          pos++
          return out
        } else throw new YamlError('unterminated flow mapping', line)
      }
    }
    return scalar([',', ']', '}'])
  }
  const value = node()
  const rest = stripComment(text.slice(pos))
  if (rest) throw new YamlError(`unexpected "${rest}" after a flow collection`, line)
  return value
}

const KEY =
  /^(?:"((?:[^"\\]|\\.)*)"|'((?:[^']|'')*)'|([^\s#'"[\]{},&*!|>%@`-][^#]*?|-[^\s#][^#]*?))\s*:(?:\s+(.*))?$/

class Parser {
  constructor(text) {
    if (text.includes('\t')) {
      const line = text.split('\n').findIndex((l) => /^\s*\t/.test(l)) + 1
      if (line > 0) throw new YamlError('tab in indentation', line)
    }
    this.lines = text.replace(/\r\n?/g, '\n').split('\n')
    this.i = 0
    if (this.lines[0]?.trim() === '---') this.i = 1
  }

  /** The next significant line ({ indent, text, no }) without consuming it, or null at the end. */
  peek() {
    while (this.i < this.lines.length && isBlankOrComment(this.lines[this.i])) this.i++
    if (this.i >= this.lines.length) return null
    const raw = this.lines[this.i]
    if (raw.trim() === '---' || raw.trim() === '...')
      throw new YamlError('only one document is supported', this.i + 1)
    const indent = indentOf(raw)
    return { indent, text: raw.slice(indent), no: this.i + 1 }
  }

  node(indent) {
    const l = this.peek()
    if (!l || l.indent < indent) return null
    return /^-( |$)/.test(l.text) ? this.sequence(l.indent) : this.mapping(l.indent)
  }

  mapping(indent) {
    const out = {}
    for (;;) {
      const l = this.peek()
      if (!l || l.indent < indent) return out
      if (l.indent > indent) throw new YamlError('unexpected indentation', l.no)
      if (/^-( |$)/.test(l.text)) return out
      const m = KEY.exec(l.text)
      if (!m) throw new YamlError(`expected "key: value", found "${l.text}"`, l.no)
      const key =
        m[1] !== undefined ? unquoteDouble(m[1], l.no) : (m[2]?.replace(/''/g, "'") ?? m[3])
      if (Object.hasOwn(out, key)) throw new YamlError(`duplicate key "${key}"`, l.no)
      this.i++
      out[key] = this.value(m[4] ?? '', indent, l.no)
    }
  }

  sequence(indent) {
    const out = []
    for (;;) {
      const l = this.peek()
      if (!l || l.indent < indent) return out
      if (l.indent > indent) throw new YamlError('unexpected indentation', l.no)
      if (!/^-( |$)/.test(l.text)) return out
      const content = l.text.slice(1).trimStart()
      const column = indent + (l.text.length - content.length)
      if (content === '' || content.startsWith('#')) {
        this.i++
        out.push(this.node(indent + 1))
      } else if (/^-( |$)/.test(content) || KEY.test(content)) {
        // `- key: value` opens a mapping (and `- - x` a sequence) at the column after the dash.
        this.lines[this.i] = ' '.repeat(column) + content
        out.push(/^-( |$)/.test(content) ? this.sequence(column) : this.mapping(column))
      } else {
        this.i++
        out.push(this.value(content, indent, l.no))
      }
    }
  }

  /** The value after `key:` (or `- `) on line `no`, whose parent sits at `indent`. */
  value(text, indent, no) {
    const t = text.trim()
    if (t === '' || t.startsWith('#')) {
      const next = this.peek()
      if (next && next.indent === indent && /^-( |$)/.test(next.text)) return this.sequence(indent)
      if (next && next.indent > indent) return this.node(next.indent)
      return null
    }
    if (/^[&*!]/.test(t)) throw new YamlError('anchors, aliases and tags are not supported', no)
    if (/^[|>]/.test(t)) return this.blockScalar(t, indent, no)
    if (t[0] === '[' || t[0] === '{') return readFlow(t, no)
    const q = readQuoted(t, no)
    if (q) {
      const rest = stripComment(q.rest)
      if (rest) throw new YamlError(`unexpected "${rest}" after a quoted scalar`, no)
      return q.value
    }
    // A plain scalar may continue on following lines indented deeper than its parent.
    let value = stripComment(t)
    for (;;) {
      const next = this.peek()
      if (!next || next.indent <= indent) break
      if (KEY.test(next.text) || /^-( |$)/.test(next.text)) {
        throw new YamlError('a mapping or sequence cannot follow a scalar value', next.no)
      }
      value += ` ${stripComment(next.text)}`
      this.i++
    }
    return value
  }

  blockScalar(header, indent, no) {
    const m = /^([|>])([+-]?)([1-9]?)([+-]?)\s*(#.*)?$/.exec(header)
    if (!m) throw new YamlError(`bad block scalar header "${header}"`, no)
    const style = m[1]
    const chomp = m[2] || m[4]
    let contentIndent = m[3] ? indent + Number(m[3]) : null
    const body = []
    while (this.i < this.lines.length) {
      const raw = this.lines[this.i]
      if (raw.trim() === '') {
        body.push('')
        this.i++
        continue
      }
      const ind = indentOf(raw)
      if (contentIndent === null) {
        if (ind <= indent) break
        contentIndent = ind
      }
      if (ind < contentIndent) break
      body.push(raw.slice(contentIndent))
      this.i++
    }
    let trailing = 0
    while (body.length && body[body.length - 1] === '') {
      body.pop()
      trailing++
    }
    let text
    if (style === '|') text = body.join('\n')
    else {
      text = ''
      body.forEach((line, k) => {
        if (k === 0) text = line
        else if (line === '' || body[k - 1] === '' || /^\s/.test(line)) text += `\n${line}`
        else text += ` ${line}`
      })
    }
    if (!body.length) return chomp === '+' ? '\n'.repeat(trailing) : ''
    if (chomp === '-') return text
    if (chomp === '+') return `${text}\n${'\n'.repeat(trailing)}`
    return `${text}\n`
  }
}

/** Parse one YAML document of the supported subset; throws YamlError on anything else. */
export function parseYaml(text) {
  const p = new Parser(text)
  const first = p.peek()
  if (!first) return null
  if (first.indent !== 0) throw new YamlError('the document must start at column 0', first.no)
  const value = p.node(0)
  const rest = p.peek()
  if (rest) throw new YamlError(`unexpected "${rest.text}"`, rest.no)
  return value
}

/** True for a non-null, non-array object (a YAML mapping). */
export const isMapping = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
