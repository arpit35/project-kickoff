// Python, split into statements for parts.mjs. Outside a string and a bracket a new line ends a statement, and one that
// begins at the margin is a new one: that is the language itself, whoever laid the text out.
import { isRead, part } from './parts.mjs'

/** The lines of a text as Python reads them, without comments: a string or a bracket may hold several. Null when one is left open. */
function linesOf(text) {
  const lines = []
  let depth = 0
  let line = ''
  const end = () => {
    if (line.trim()) lines.push(line.trimEnd())
    line = ''
  }
  for (let at = 0; at < text.length; at++) {
    const c = text[at]
    if (c === '#') {
      const stop = text.indexOf('\n', at) === -1 ? text.length : text.indexOf('\n', at)
      if (isRead(text.slice(at, stop))) line += text.slice(at, stop)
      at = stop - 1
    } else if (c === '"' || c === "'") {
      const quote = text.startsWith(c.repeat(3), at) ? c.repeat(3) : c
      let stop = at + quote.length
      while (stop < text.length && !text.startsWith(quote, stop) && !(quote.length === 1 && text[stop] === '\n')) stop += text[stop] === '\\' ? 2 : 1
      if (!text.startsWith(quote, stop)) return null
      line += text.slice(at, stop + quote.length)
      at = stop + quote.length - 1
    } else if (c === '\\' && text[at + 1] === '\n') {
      line += ' '
      at++
    } else if (c === '\n' && depth === 0) end()
    else {
      if ('([{'.includes(c)) depth++
      else if (')]}'.includes(c) && --depth < 0) return null
      line += c
    }
  }
  end()
  return depth ? null : lines
}

/** The lines of each statement: a decorator belongs to what it decorates, an `else` to its `if`. */
function statementsOf(lines) {
  const all = []
  for (const line of lines) {
    const now = all.at(-1)
    const decorates = now?.every((l) => l.startsWith('@'))
    if (now && (/^\s/.test(line) || decorates || /^(?:else|elif|except|finally)\b/.test(line))) now.push(line)
    else all.push([line])
  }
  return all
}

/** What an import takes, or null when the line is none: `[{ from: { dots, module }, name, as, path? }]`. */
function importsOf(line) {
  const text = line.trim()
  const from = /^from\s+(\.*)\s*([\w.]*)\s+import\s+([^]+)$/.exec(text)
  const plain = /^import\s+([^]+)$/.exec(text)
  if (!from && !plain) return null
  const listed = (from?.[3] ?? plain[1]).replace(/#.*$/gm, '').replace(/[()]/g, ' ').split(',')
  return listed.map((one) => one.trim().split(/\s+as\s+/)).filter(([name]) => name).map(([name, as]) => {
    if (from) return { from: { dots: from[1].length, module: from[2] }, name, as: as ?? name }
    // `import a.b.c` gives the name `a`, and its code says `a.b.c.x`.
    return { from: { dots: 0, module: name }, name: '*', as: as ?? name.split('.')[0], ...(as ? {} : { path: name.split('.').slice(1) }) }
  })
}

/** Decorators that keep no list of what they decorate. */
const PLAIN_DECORATOR = /^@(?:property|staticmethod|classmethod|(?:dataclasses\.)?dataclass|(?:functools\.)?(?:cache|lru_cache|cached_property|wraps|total_ordering|singledispatch)|(?:contextlib\.)?(?:async)?contextmanager|(?:typing\.)?(?:final|overload|override|no_type_check|runtime_checkable)|(?:abc\.)?abstractmethod|(?:enum\.)?unique|pytest\.\w+|pytest_asyncio\.\w+|fixture|(?:unittest\.)?mock\.patch|patch)\b/
const PLAIN_BASE = /^(?:object|ABC|Protocol|Generic|NamedTuple|TypedDict|BaseModel|BaseSettings|RootModel|\w*Enum|\w*Flag|\w*(?:Error|Exception|Warning)|\w*TestCase|str|int|float|bytes|dict|list|set|frozenset|tuple|Thread)$/
const PLAIN_KEYWORD = /^(?:metaclass\s*=\s*(?:abc\.)?ABCMeta|total\s*=|frozen\s*=)/

/** The arguments between a pair of brackets, as texts. */
function argumentsOf(text) {
  const found = ['']
  let depth = 0
  for (const c of text) {
    if ('([{'.includes(c)) depth++
    if (')]}'.includes(c)) depth--
    if (c === ',' && depth === 0) found.push('')
    else found[found.length - 1] += c
  }
  return found.map((a) => a.trim()).filter(Boolean)
}

/** What the maker of a class may keep a list of: `{ bases, runs }`. */
function madeFrom(line) {
  const inside = /^class\s+\w+\s*(?:\[[^]*?\])?\s*\(([^]*)\)\s*:/.exec(line)?.[1]
  const all = argumentsOf(inside ?? '')
  const keywords = all.filter((a) => /^\w+\s*=(?!=)|^\*/.test(a))
  const names = all.filter((a) => !keywords.includes(a)).map((a) => a.replace(/\[[^]*$/, ''))
  return { bases: names.filter((n) => !PLAIN_BASE.test(n.split('.').at(-1)) || /\.Model$/.test(n)), runs: keywords.some((k) => !PLAIN_KEYWORD.test(k)) }
}

/** What an assignment calls, `[[name, method or null]]`. */
const callsOf = (text) =>
  [...text.matchAll(/(?<![\w.])([^\W\d]\w*)((?:\s*\.\s*\w+)*)\s*\(/g)].map(([, name, chain]) => [name, chain.split('.').at(-1).trim() || null])

function definition(lines, text, more) {
  const at = lines.findIndex((l) => !l.startsWith('@'))
  const [, kind, name] = /^(?:async\s+)?(def|class)\s+(\w+)/.exec(lines[at])
  const decorators = lines.slice(0, at)
  const fixture = decorators.find((d) => /^@(?:pytest\.|pytest_asyncio\.)?fixture\b/.test(d))
  const other = decorators.filter((d) => !PLAIN_DECORATOR.test(d))
  const { bases, runs } = kind === 'class' ? madeFrom(lines[at]) : { bases: [], runs: false }
  // A class's own lines run as it is made; a function's body runs later.
  const margin = /^\s*/.exec(lines[at + 1] ?? '')[0]
  const body = lines.slice(at + 1).filter((l) => l.startsWith(margin) && !/^\s|^(?:async\s+def|def|class|@)/.test(l.slice(margin.length)))
  return part(text, {
    ...more, bases, calls: kind === 'class' ? body.flatMap(callsOf) : [],
    names: [...new Set([name, /\bname\s*=\s*["'](\w+)["']/.exec(fixture ?? '')?.[1] ?? name])],
    touches: other.map((d) => /^@\s*(\w*)/.exec(d)[1]),
    // Every test has it without asking, or pytest calls it by its name.
    runs: runs || /\bautouse\s*=/.test(fixture ?? '') || name.startsWith('pytest_'),
  })
}

/** The names that `a = b = 1`, `a, b = x` and `a: int = 1` give, or null. */
function givenBy(text) {
  const typed = /^(\w+)\s*:(?!=)/.exec(text)
  if (typed) return [typed[1]]
  const names = []
  let rest = text
  for (let m; (m = /^\(?\s*(\*?\w+(?:\s*,\s*\*?\w+)*)\s*,?\s*\)?\s*=(?!=)\s*/.exec(rest)); rest = rest.slice(m[0].length)) names.push(...m[1].split(',').map((n) => n.trim().replace('*', '')))
  // `a = b.c = 1` changes something else beside.
  return names.length && !/^[\w.[\]"']+\s*=(?!=)/.test(rest) ? names : null
}

function partOf(lines) {
  const text = lines.join('\n')
  const [first] = lines
  // `import a; a.start()`: two statements in one line are not taken apart.
  if (/^(?:import|from)\b/.test(first)) {
    const takes = importsOf(first)
    return !takes || /;/.test(first) ? null : part(text, { takes, specs: takes.map((t) => t.from) })
  }
  const inner = lines.slice(1).flatMap((l) => importsOf(l) ?? [])
  const more = { inner, specs: inner.map((t) => t.from) }
  if (/^if\s+(?:typing\.)?TYPE_CHECKING\s*:/.test(first) && !lines.some((l) => l.startsWith('el'))) return part(text, { ...more, inner: [], isType: true })
  if (lines.some((l) => !/^[\s@]/.test(l) && /^(?:async\s+def|def|class)\b/.test(l))) return definition(lines, text, more)
  const names = /^type\s+\w+[^=]*=/.test(first) ? [/^type\s+(\w+)/.exec(first)[1]] : /^(?:if|for|while|with|try|match|async|assert|del|raise|print)\b/.test(first) ? null : givenBy(first)
  if (!names || lines.length > 1) return part(text, { ...more, runs: true })
  return part(text, { ...more, names, calls: callsOf(first), runs: names.includes('__all__') })
}

const STRING_ALONE = /^[rRbBuU]{0,2}(?:"""[^]*"""|'''[^]*'''|"[^"\n]*"|'[^'\n]*')$/

/** The statements of a file, or null when it cannot be read to its end. */
export function splitPython(text) {
  const lines = linesOf(text)
  if (!lines) return null
  const saysDoc = /\b__doc__\b/.test(text)
  const parts = statementsOf(lines).filter(([first, ...more]) => saysDoc || more.length || !STRING_ALONE.test(first)).map(partOf)
  if (parts.includes(null)) return null
  // In Python every name of a file can be taken from outside, also one that it has imported itself.
  for (const p of parts) p.exports = [...p.names, ...p.takes.map((t) => t.as)].filter((n) => n !== '*').map((n) => [n, n])
  return parts
}
