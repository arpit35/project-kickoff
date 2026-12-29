// JavaScript and TypeScript, split into statements for parts.mjs. It reads the words and signs of a file and not its
// grammar. Where a sign can mean two things (a slash, a quote in the text of a page), a wrong guess leaves a bracket open
// at the end, and then the file is not split.
import { isRead, part } from './parts.mjs'

const OPENS = '([{'
const CLOSES = ')]}'
const SIGNS = ['>>>=', '...', '===', '!==', '**=', '<<=', '>>=', '&&=', '||=', '??=', '=>', '==', '!=', '<=', '>=', '&&', '||', '??', '?.', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '**']
const WORDS = /[\p{L}\p{N}_$#]/u
/** After one of these a slash begins a pattern, after any other word it divides. */
const BEFORE_PATTERN = new Set(['return', 'typeof', 'case', 'in', 'of', 'delete', 'void', 'throw', 'new', 'else', 'do', 'await', 'yield', 'instanceof'])

/** Where a string that begins at `at` ends, or -1 when its line ends before it does. */
function endOfString(text, at) {
  for (let i = at + 1; i < text.length && text[i] !== '\n'; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === text[at]) return i + 1
  }
  return -1
}

/** Where a pattern ends, or -1 when this slash begins none. */
function endOfPattern(text, at) {
  let inSet = false
  for (let i = at + 1; i < text.length && text[i] !== '\n'; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === '[') inSet = true
    else if (text[i] === ']') inSet = false
    else if (text[i] === '/' && !inSet) {
      let end = i + 1
      while (/[a-z]/.test(text[end] ?? '')) end++
      return end
    }
  }
  return -1
}

/** Where a template ends, with the code inside it, or -1. */
function endOfTemplate(text, at) {
  for (let i = at + 1; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === '`') return i + 1
    else if (text[i] === '$' && text[i + 1] === '{') {
      const inside = tokensOf(text, i + 2, '}')
      if (!inside) return -1
      i = inside.end - 1
    }
  }
  return -1
}

/** Whether a slash after this token begins a pattern. */
const mayBePattern = (last) => !last || (last.kind === 'word' ? BEFORE_PATTERN.has(last.text) : last.kind === 'sign' && !')]<'.includes(last.text))

/**
 * The words, strings and signs of a text, `{ list, end }`, each token with the white space before it as `gap`. `until` ends
 * the code in a template at its own bracket. Null when a bracket or a string is left open.
 */
function tokensOf(text, from = 0, until = null) {
  const list = []
  const open = []
  let gap = ''
  let at = from
  let last // of the code; a comment that somebody reads stands between two tokens
  const add = (kind, end) => {
    // `x.default` and `x.from` are names, whatever the word means elsewhere.
    list.push({ kind, text: text.slice(at, end), gap, depth: open.length, isMember: last?.text === '.' || last?.text === '?.' })
    if (kind !== 'note') last = list.at(-1)
    gap = ''
    at = end
  }
  while (at < text.length) {
    const c = text[at]
    if (/\s/.test(c)) {
      gap = gap === '\n' || c === '\n' ? '\n' : ' '
      at++
    } else if (c === '/' && text[at + 1] === '/' && text[at - 1] !== ':') {
      const end = text.indexOf('\n', at) === -1 ? text.length : text.indexOf('\n', at)
      if (isRead(text.slice(at, end))) add('note', end)
      at = end
    } else if (c === '/' && text[at + 1] === '*') {
      const end = text.indexOf('*/', at) + 2
      if (end === 1) return null
      const said = text.slice(at, end)
      if (isRead(said)) add('note', end)
      else if (said.includes('\n')) gap = '\n'
      else gap ||= ' '
      at = end
    } else if (c === '`') {
      const end = endOfTemplate(text, at)
      if (end < 0) return null
      add('string', end)
    } else if ((c === '"' || c === "'") && endOfString(text, at) > 0) add('string', endOfString(text, at))
    else if (c === '/' && text[at + 1] !== '>' && mayBePattern(last) && endOfPattern(text, at) > 0) add('string', endOfPattern(text, at))
    else if (WORDS.test(c)) {
      let end = at + 1
      while (end < text.length && WORDS.test(text[end])) end++
      add('word', end)
    } else if (OPENS.includes(c)) {
      add('sign', at + 1)
      open.push(c)
    } else if (CLOSES.includes(c)) {
      if (!open.length) return c === until ? { list, end: at + 1 } : null
      if (OPENS.indexOf(open.pop()) !== CLOSES.indexOf(c)) return null
      add('sign', at + 1)
    } else add('sign', at + (SIGNS.find((s) => text.startsWith(s, at))?.length ?? 1))
  }
  return open.length || until ? null : { list, end: at }
}

// ------------------------------------------------------------------ statements

/** The words a statement begins with that end it at a bracket, not at the end of a line. */
const HAS_BODY = new Set(['function', 'class', 'interface', 'enum', 'namespace', 'module', 'if', 'for', 'while', 'do', 'switch', 'try'])
const BEFORE = new Set(['export', 'default', 'declare', 'async', 'abstract'])
/** After these, and before those, a statement goes on in the next line. */
const GOES_ON_AFTER = /^(?:[([{,.=+\-*/%&|^!~?:<]|=>|&&|\|\||\?\?|\?\.|\*\*|[=!]==?|[<>]=|[+\-*/%&|^]=|\.\.\.|extends|implements|in|of|instanceof|as|satisfies|from|import|export|default|async|declare|abstract|new|typeof|await|return|throw|keyof|readonly)$/
const GOES_ON_BEFORE = /^(?:[)\]},.=+\-*/%&|^?:<>([]|=>|&&|\|\||\?\?|\?\.|\*\*|[=!]==?|[<>]=|[+\-*/%&|^]=|instanceof|in|as|satisfies|extends|implements|from|else|catch|finally)$/

/** The first word that says what a statement is, past `export default async` and the like. */
function headOf(tokens) {
  let at = 0
  // `type`, `async` and `abstract` are names too: `async (x) => …`, `type = 1`.
  while (BEFORE.has(tokens[at]?.text) && tokens[at + 1]?.kind === 'word') at++
  return at
}

/** Whether a token at the outer level begins a new statement. `last` is the code before it, `isBroken` a new line between them. */
function begins(token, last, { now, isBroken }) {
  const code = now.filter((t) => t.kind !== 'note')
  const decorates = code[0].text === '@'
  if (decorates && !code.some((t) => t.depth === 0 && t.text === 'class')) return false
  const isClosed = last.kind === 'sign' && last.text === '}' && last.depth === 0
  if (isClosed && (decorates || HAS_BODY.has(code[headOf(code)]?.text)))
    return !/^(?:else|catch|finally|while)$/.test(token.text) && (isBroken || !/^(?:[{|&[>,]|extends|implements)$/.test(token.text))
  if (!isBroken || (token.kind === 'string' && token.text[0] === '`')) return false
  if (/^(?:export|import|const|let|var)$/.test(token.text) && !BEFORE.has(last.text)) return true
  return !(last.kind !== 'string' && !last.isMember && GOES_ON_AFTER.test(last.text)) && !(token.kind !== 'string' && GOES_ON_BEFORE.test(token.text))
}

/** The tokens of each statement. */
function statementsOf(list) {
  const all = [[]]
  let last = null
  let isBroken = false
  for (const token of list) {
    isBroken ||= token.gap === '\n'
    if (token.depth === 0 && token.text === ';' && last) {
      all.push([])
      last = null
      continue
    }
    if (token.depth === 0 && last && begins(token, last, { now: all.at(-1), isBroken })) {
      all.push([])
      last = null
    }
    all.at(-1).push(token)
    if (token.kind === 'note') continue
    last = token
    isBroken = false
  }
  return all.filter((tokens) => tokens.length)
}

/** The code of some tokens, the white space between them in short: a line's end is not the same as a blank. */
const codeOf = (tokens) => tokens.map((t, i) => (i ? t.gap : '') + t.text).join('')
const valueOf = (token) => (token?.kind === 'string' && token.text[0] !== '/' ? token.text.slice(1, -1).replace(/\?.*$/, '') : null)

/** `{ a, b as c, type D }` from the token after its bracket: `[[name, as]]`, types left out. */
function listed(tokens, from) {
  const found = []
  let words = []
  for (let i = from; i < tokens.length; i++) {
    const { text, kind } = tokens[i]
    if (text !== ',' && text !== '}') {
      words.push(kind === 'string' ? text.slice(1, -1) : text)
      continue
    }
    const isType = words[0] === 'type' && words.length > 1 && words[1] !== 'as'
    if (words.length && !isType) found.push([words[0], words.at(-1)])
    words = []
    if (text === '}') return { found, end: i + 1 }
  }
  return null
}

/** An `import` statement, or null for a form that is not known. */
function importOf(tokens, text) {
  const first = tokens[1]
  const alone = valueOf(first)
  if (alone) return part(text, { loads: [alone], specs: [alone] })
  const isType = first.text === 'type' && tokens[2]?.text !== 'from' && tokens[2]?.text !== ','
  const taken = []
  let i = isType ? 2 : 1
  while (tokens[i] && !(tokens[i].text === 'from' && valueOf(tokens[i + 1]))) {
    const { text: word, kind } = tokens[i]
    if (word === '{') {
      const names = listed(tokens, i + 1)
      if (!names) return null
      taken.push(...names.found)
      i = names.end
    } else if (word === '*' && tokens[i + 1]?.text === 'as') {
      taken.push(['*', tokens[i + 2]?.text])
      i += 3
    } else if (kind === 'word') {
      taken.push(['default', word])
      i++
    } else if (word === ',') i++
    else return null
  }
  if (!tokens[i]) return null
  const spec = valueOf(tokens[i + 1])
  const takes = isType ? [] : taken.map(([name, as]) => ({ from: spec, name, as }))
  return part(text, { takes, specs: [spec], isType: !takes.length })
}

/** `export { … }`, `export … from` and `export *`, or null for a form that is not known. */
function handsOn(tokens, text) {
  let i = 1
  const isType = tokens[i].text === 'type'
  if (isType) i++
  let gives
  if (tokens[i].text === '*') {
    const as = tokens[i + 1]?.text === 'as' ? tokens[i + 2].text : '*'
    gives = [['*', as]]
    i += as === '*' ? 1 : 3
  } else {
    const names = listed(tokens, i + 1)
    if (!names) return null
    gives = names.found
    i = names.end
  }
  if (tokens[i]?.text !== 'from') return i < tokens.length ? null : part(text, { exports: isType ? [] : gives, isType: isType || !gives.length })
  const spec = valueOf(tokens[i + 1])
  if (spec === null) return null
  return part(text, { gives: isType ? [] : gives.map(([name, as]) => ({ from: spec, name, as })), specs: [spec], isType: isType || !gives.length })
}

/** The names of `const a = 1, { b, c: d } = x`: of a pattern every word, one too many does no harm. */
function namesOf(tokens, at) {
  const names = []
  const depth = tokens[at]?.depth ?? 0
  let wants = true
  for (let i = at; i < tokens.length; i++) {
    const t = tokens[i]
    if (wants && t.kind === 'word') names.push(t.text)
    if (wants && OPENS.includes(t.text)) for (i++; tokens[i]?.depth > depth; i++) if (tokens[i].kind === 'word') names.push(tokens[i].text)
    wants = t.depth === depth && t.text === ','
  }
  return names
}

/** The place of the bracket that closes the one at `at`. */
function closing(tokens, at) {
  let i = at + 1
  while (tokens[i]?.depth > tokens[at].depth) i++
  return i
}

/** Whether the bracket at `at` opens the body of a function or a method: `) {`, or `): Type {`. */
function opensBody(tokens, at) {
  if (tokens[at - 1]?.text === ')') return true
  let i = at - 1
  while (tokens[i] && tokens[i].depth >= tokens[at].depth && !/^(?:[;{}=?]|=>)$/.test(tokens[i].text) && tokens[i].text !== ':') i--
  return tokens[i]?.text === ':' && i < at - 1 && tokens[i - 1]?.text === ')'
}

/** What some code calls when it is reached, `[[name, method or null]]`: what a function's own body calls comes later. */
function callsOf(tokens) {
  const calls = []
  for (let i = 0; i < tokens.length; i++) {
    const { text, kind, depth } = tokens[i]
    if (text === '=>' && tokens[i + 1]?.text === '{') i = closing(tokens, i + 1)
    else if (text === '=>') while (tokens[i + 1]?.depth >= depth && !(tokens[i + 1].depth === depth && /^[,;]$/.test(tokens[i + 1].text))) i++
    else if (text === '{' && opensBody(tokens, i)) i = closing(tokens, i)
    else if (kind === 'word' && !/^\??\.$/.test(tokens[i - 1]?.text)) {
      let end = i + 1
      let method = null
      for (; /^\??\.$/.test(tokens[end]?.text) && tokens[end + 1]?.kind === 'word'; end += 2) method = tokens[end + 1].text
      if (tokens[i - 1]?.text === 'new' || /^[(<`]/.test(tokens[end]?.text)) calls.push([text, method])
    }
  }
  return calls
}

/** The files that a statement loads with `import()` or `require()` as it runs. */
const loadedIn = (tokens) =>
  tokens.flatMap((t, i) => (/^(?:import|require)$/.test(t.text) && t.kind === 'word' && tokens[i + 1]?.text === '(' && valueOf(tokens[i + 2]) ? [valueOf(tokens[i + 2])] : []))

function partOf(all) {
  const text = codeOf(all)
  const tokens = all.filter((t) => t.kind !== 'note')
  if (!tokens.length) return part(text, { runs: true })
  const [word, next] = [tokens[0].text, tokens[1]?.text]
  if (word === 'import' && next !== '(' && next !== '.') return importOf(tokens, text)
  if (word === 'export' && (next === '{' || next === '*' || (next === 'type' && /^[{*]$/.test(tokens[2]?.text)))) return handsOn(tokens, text)
  if (word === 'export' && (next === '=' || next === 'import')) return null
  if (word === 'export' && next === 'as') return part(text, { isType: true })

  const loads = loadedIn(tokens)
  const more = { inner: loads.map((from) => ({ from, name: '*' })), specs: loads }
  const isDecorated = word === '@'
  const start = isDecorated ? tokens.findIndex((t) => t.depth === 0 && (t.text === 'export' || t.text === 'class' || t.text === 'abstract')) : 0
  if (start < 0) return part(text, { ...more, runs: true })
  const rest = tokens.slice(start)
  const head = headOf(rest)
  const before = rest.slice(0, head).map((t) => t.text)
  const isExported = before.includes('export') || rest[head]?.text === 'export'
  const isDefault = before.includes('default') || (rest[head]?.text === 'default' && isExported) || (rest[head]?.text === 'export' && rest[head + 1]?.text === 'default')
  const what = rest[head]?.text
  const named = (names, extra = {}) => {
    const all = isDefault ? (names.length ? names : ['*default']) : names
    return part(text, { ...more, names: all, exports: isExported ? all.map((n) => [n, isDefault ? 'default' : n]) : [], runs: isDecorated, ...extra })
  }
  if (before.includes('declare')) return part(text, { isType: true })
  if ((what === 'type' || what === 'interface') && rest[head + 1]?.kind === 'word') return part(text, { isType: true, specs: loads })
  if (what === 'const' && rest[head + 1]?.text === 'enum') return named([rest[head + 2]?.text])
  if (/^(?:const|let|var|using)$/.test(what) && rest[head + 1] && /^(?:[\p{L}_$]|[{[])/u.test(rest[head + 1].text)) return named(namesOf(rest, head + 1), { calls: callsOf(rest.slice(head + 1)) })
  if (what === 'enum') return named([rest[head + 1]?.text])
  if (what === 'function' || what === 'class') {
    const name = rest.slice(head + 1).find((t) => t.text !== '*')
    const names = name?.kind === 'word' && !/^(?:extends|implements)$/.test(name.text) ? [name.text] : []
    if (!names.length && !isDefault) return part(text, { ...more, runs: true })
    return named(names, what === 'class' ? { calls: callsOf(rest.slice(head + 1)) } : {})
  }
  if (isDefault) return named([], { calls: callsOf(rest.slice(head)) })
  return part(text, { ...more, runs: true })
}

/** How a line at the margin begins that can be nothing but a statement of its own. */
const SURELY = /^(?:import|export|const|let|var|function|class|async function|type|interface|enum)\b/

/** The statements of a file, or null when it cannot be read to its end. */
export function splitScript(text) {
  const tokens = tokensOf(text.replace(/^#!.*/, ''))
  if (!tokens) return null
  const parts = statementsOf(tokens.list).map(partOf)
  if (parts.includes(null)) return null
  // One that stands in no statement of its own was swallowed by a string that is none.
  const seen = text.split('\n').filter((line) => SURELY.test(line)).length
  return seen > parts.filter((p) => SURELY.test(p.text) || /^[@/]/.test(p.text)).length ? null : parts
}
