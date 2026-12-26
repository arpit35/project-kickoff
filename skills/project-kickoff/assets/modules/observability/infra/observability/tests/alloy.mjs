// Reads the collector's files and does with a record what they say, without a container. So the tests use the lines that
// really run, and not a copy of them. It knows as much of Alloy's language as the files of this folder use, and as much of
// OTTL (the language of the statements) and of Loki's `stage.replace`; it stops at anything else.
import { readFileSync } from 'node:fs'

const TOKEN = /\s+|\/\/[^\n]*|`([^`]*)`|"((?:[^"\\\n]|\\.)*)"|(-?\d+(?:\.\d+)?)|([A-Za-z_]\w*)|([{}[\](),.+=])/y

function tokensOf(text, file) {
  const tokens = []
  TOKEN.lastIndex = 0
  while (TOKEN.lastIndex < text.length) {
    const at = TOKEN.lastIndex
    const found = TOKEN.exec(text)
    if (!found)
      throw new Error(`${file}:${text.slice(0, at).split('\n').length}: cannot read "${text.slice(at, at + 20)}"`)
    const [, raw, quoted, number, name, sign] = found
    if (raw !== undefined) tokens.push({ kind: 'text', value: raw })
    else if (quoted !== undefined) tokens.push({ kind: 'text', value: JSON.parse(`"${quoted}"`) })
    else if (number !== undefined) tokens.push({ kind: 'number', value: Number(number) })
    else if (name !== undefined) tokens.push({ kind: 'name', value: name })
    else if (sign) tokens.push({ kind: sign, value: sign })
  }
  return tokens
}

/** The blocks of an Alloy file: `[{ name, label, settings: { name: expression }, blocks }]`. */
export function parseAlloy(text, file = 'alloy') {
  const tokens = tokensOf(text, file)
  let at = 0
  const is = (kind, ahead = 0) => tokens[at + ahead]?.kind === kind
  const take = (kind) => {
    if (!is(kind)) throw new Error(`${file}: expected ${kind}, found ${tokens[at]?.value ?? 'the end'}`)
    return tokens[at++].value
  }
  const path = () => {
    const names = [take('name')]
    while (is('.')) names.push((take('.'), take('name')))
    return names.join('.')
  }
  const list = (end) => {
    const items = []
    while (!is(end)) {
      items.push(expression())
      if (!is(end)) take(',')
    }
    take(end)
    return items
  }
  const fields = () => {
    const map = {}
    while (!is('}')) {
      const key = is('text') ? take('text') : take('name')
      take('=')
      map[key] = expression()
      if (!is('}')) take(',')
    }
    take('}')
    return map
  }
  const one = () => {
    if (is('text') || is('number')) return { value: tokens[at++].value }
    if (is('[')) return (at++, { list: list(']') })
    if (is('{')) return (at++, { map: fields() })
    const name = path()
    return is('(') ? (at++, { call: name, args: list(')') }) : { name }
  }
  function expression() {
    let left = one()
    while (is('+')) left = (at++, { sum: [left, one()] })
    return left
  }
  const body = (end) => {
    const settings = {}
    const blocks = []
    while (end ? !is(end) : at < tokens.length) {
      const name = path()
      if (is('=')) settings[name] = (at++, expression())
      else {
        const label = is('text') ? take('text') : ''
        take('{')
        blocks.push({ name, label, ...body('}') })
      }
    }
    if (end) take(end)
    return { settings, blocks }
  }
  return body(null).blocks
}

export const parseFile = (url) => parseAlloy(readFileSync(url, 'utf8'), url.pathname.split('/').at(-1))

/** What an expression is worth. `names` gives the values that a path stands for, `env` the environment. */
export function valueOf(node, { names = {}, env = {} } = {}) {
  const of = (each) => valueOf(each, { names, env })
  if ('value' in node) return node.value
  if (node.list) return node.list.map(of)
  if (node.map) return Object.fromEntries(Object.entries(node.map).map(([key, each]) => [key, of(each)]))
  if (node.sum) return of(node.sum[0]) + of(node.sum[1])
  if (node.call === 'sys.env') return env[of(node.args[0])] ?? ''
  if (node.call === 'coalesce') return node.args.map(of).find((each) => each !== '' && each !== undefined) ?? ''
  if (node.call === 'array.concat') return node.args.flatMap(of)
  if (node.name === 'true' || node.name === 'false') return node.name === 'true'
  if (node.name in names) return names[node.name]
  throw new Error(`tests/alloy.mjs does not know ${node.call ?? node.name}`)
}

/** The exports of every use of a `declare`: `{ 'clean.body.texts': [statements] }`. */
export function exportsOf(blocks, env = {}) {
  const names = {}
  for (const { label: kind, blocks: parts } of blocks.filter(({ name }) => name === 'declare')) {
    for (const use of blocks.filter(({ name }) => name === kind)) {
      const given = Object.fromEntries(
        parts
          .filter(({ name }) => name === 'argument')
          .map(({ label, settings }) => {
            const from = use.settings[label] ?? settings.default
            if (!from) throw new Error(`${kind} "${use.label}" does not say ${label}`)
            return [`argument.${label}.value`, valueOf(from, { env })]
          }),
      )
      for (const { label, settings } of parts.filter(({ name }) => name === 'export')) {
        names[`${kind}.${use.label}.${label}`] = valueOf(settings.value, { names: given, env })
      }
    }
  }
  return names
}

const CLASSES = { '[:space:]': '\\t\\n\\v\\f\\r ', '[:cntrl:]': '\\x00-\\x1f\\x7f' }

/** An expression of Go (RE2) as one of JavaScript. What only one of the two understands is refused. */
export function regexOf(source, flags = '') {
  const [, start = '', rest] = /^(?:\(\?([im]+)\))?([\s\S]*)$/.exec(source)
  const text = rest.replace(/\[:\w+:\]/g, (name) => CLASSES[name] ?? name)
  if (/\(\?(?!:)|\\[1-9]|\[:\w+:\]/.test(text)) throw new Error(`not the same in Go and in JavaScript: ${source}`)
  return new RegExp(text, flags + start)
}

/** `function(arguments) where condition` in its three parts. */
function partsOf(statement) {
  const cut = statement.lastIndexOf(') where ')
  const [, name, inner] = /^(\w+)\((.*)\)$/s.exec(cut < 0 ? statement : statement.slice(0, cut + 1)) ?? []
  if (!name) throw new Error(`cannot read the statement ${statement}`)
  return { name, inner, when: cut < 0 ? undefined : statement.slice(cut + 8) }
}

const ARGUMENT = /\s*(?:"((?:[^"\\]|\\.)*)"|(String\(body\))|(\[[^\]]*\])|(\w[\w.]*(?:\["[^"]*"\])?))\s*(?:,|$)/y

function argumentsOf(text) {
  const found = []
  ARGUMENT.lastIndex = 0
  while (ARGUMENT.lastIndex < text.length) {
    const match = ARGUMENT.exec(text)
    if (!match) throw new Error(`cannot read the arguments ${text}`)
    const [, quoted, call, list, path] = match
    if (quoted !== undefined) found.push({ text: JSON.parse(`"${quoted}"`) })
    else if (list) found.push({ list: JSON.parse(list) })
    else found.push(call ? { asText: 'body' } : { path })
  }
  return found
}

/** Go's Expand: `${1}` is the first group, and nothing when that group took no part. */
const expand = (text, groups) => text.replace(/\$\{(\d+)\}/g, (_, n) => groups[n] ?? '')
const replaceIn = (value, source, by) =>
  typeof value === 'string'
    ? value.replace(regexOf(source, 'g'), (...found) =>
        expand(
          by,
          found.filter((each) => typeof each !== 'object'),
        ),
      )
    : value

/** JSON as Go writes it: it escapes three characters that JavaScript leaves as they are. */
const jsonOfGo = (value) =>
  JSON.stringify(value)?.replace(/[<>&]/g, (sign) => `\\u00${sign.charCodeAt(0).toString(16)}`)

const CONDITIONS = {
  'kind == SPAN_KIND_SERVER': (record) => record.kind === 'server',
  'not IsString(body)': (record) => typeof record.body !== 'string',
}

/** Where a path of a statement leads: `[object, key]`. */
function placeOf(record, path) {
  const [, field, key] = /^([\w.]+)(?:\["([^"]*)"\])?$/.exec(path)
  if (key === undefined) return [record, field]
  return [field === 'resource.attributes' ? record.resource.attributes : record[field], key]
}

/** Runs statements over a record, `{ attributes, name, body, kind, resource }`, and changes it. */
export function runStatements(statements, record) {
  for (const statement of statements) {
    const { name, inner, when } = partsOf(statement)
    if (when) {
      const missing = /^attributes\["([^"]+)"\] == nil$/.exec(when)?.[1]
      const holds = missing ? record.attributes[missing] === undefined : CONDITIONS[when]?.(record)
      if (holds === undefined) throw new Error(`tests/alloy.mjs does not know the condition ${when}`)
      if (!holds) continue
    }
    const [target, ...rest] = argumentsOf(inner)
    const [holder, key] = placeOf(record, target.path)
    if (name === 'set') {
      const [value] = rest
      if (value.path) holder[key] = ((from) => from[0][from[1]])(placeOf(record, value.path))
      else if (value.asText) holder[key] = jsonOfGo(record.body)
      else holder[key] = value.text
    } else if (name === 'delete_key') delete record.attributes[rest[0].text]
    else if (name === 'delete_matching_keys') {
      for (const each of Object.keys(record.attributes))
        if (regexOf(rest[0].text).test(each)) delete record.attributes[each]
    } else if (name === 'keep_keys') {
      for (const each of Object.keys(record.attributes))
        if (!rest[0].list.includes(each)) delete record.attributes[each]
    } else if (name === 'replace_pattern') {
      if (holder[key] !== undefined) holder[key] = replaceIn(holder[key], rest[0].text, rest[1].text)
    } else if (name === 'replace_all_patterns') {
      if (rest[0].text !== 'value') throw new Error('replace_all_patterns is used on values only')
      for (const each of Object.keys(record.attributes))
        record.attributes[each] = replaceIn(record.attributes[each], rest[1].text, rest[2].text)
    } else throw new Error(`tests/alloy.mjs does not know the function ${name}`)
  }
  return record
}

/** The statements of the transform `clean`: `{ 'span': […] }`, by the signal and what they are about ("trace span"). */
export function statementsOf(blocks, env = {}) {
  const names = exportsOf(blocks, env)
  const { blocks: parts } = blocks.find(
    ({ name, label }) => name === 'otelcol.processor.transform' && label === 'clean',
  )
  return Object.fromEntries(
    parts
      .filter(({ name }) => name.endsWith('_statements'))
      .map(({ name, settings }) => [
        `${name.split('_')[0]} ${settings.context.value}`,
        valueOf(settings.statements, { names, env }),
      ]),
  )
}

/** A log line after the stages of a `loki.process`. A stage replaces its groups, or the whole match when it has none. */
export function runStages(blocks, label, line) {
  const { blocks: stages } = blocks.find((block) => block.name === 'loki.process' && block.label === label)
  return stages.reduce((text, { name, settings }) => {
    if (name !== 'stage.replace') throw new Error(`tests/alloy.mjs does not know ${name}`)
    const by = settings.replace.value
    let out = ''
    let done = 0
    for (const match of text.matchAll(regexOf(settings.expression.value, 'gd'))) {
      const groups = match.indices.length > 1 ? match.indices.slice(1) : [match.indices[0]]
      for (const range of groups) {
        if (!range || range[0] < done) continue
        out += text.slice(done, range[0]) + by
        done = range[1]
      }
    }
    return out + text.slice(done)
  }, line)
}
