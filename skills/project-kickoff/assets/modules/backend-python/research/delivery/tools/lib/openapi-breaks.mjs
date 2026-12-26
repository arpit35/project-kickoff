// What a new OpenAPI document takes away from somebody who was written against the old one. Reads two documents and
// decides; openapi-check.mjs finds them and says what to do.
//
// A client writes requests and reads responses, so the same change can be harmless in one and break the other: a field
// that is new is welcome in a response, and a required one in a request stops every old client. Found, for each
// operation: that it is gone (unless it was marked deprecated), another operationId, a success status or a media type
// that is gone, a parameter or field that is gone, has another type or is newly required, a response field that may now
// be missing, a value that a request may no longer send.
//
// Not seen: a schema that is put together with `allOf`, a pattern or a limit that became tighter, and what the document
// does not say, such as the order of a list. Those need a contract test.

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace']

/** What a `$ref` points at inside its document, or the value itself. */
function resolve(document, value) {
  let current = value
  const seen = new Set()
  while (typeof current?.$ref === 'string') {
    if (seen.has(current.$ref)) return {}
    seen.add(current.$ref)
    const path = current.$ref.replace(/^#\//, '').split('/')
    current = path.reduce((node, key) => node?.[key.replace(/~1/g, '/').replace(/~0/g, '~')], document)
  }
  return current ?? {}
}

/** The alternatives of a schema: the members of its anyOf or oneOf, or the schema alone. */
function variants(document, schema) {
  const resolved = resolve(document, schema)
  // Some generators wrap a single reference only to put words beside it.
  if (resolved.allOf?.length === 1) return variants(document, resolved.allOf[0])
  const members = resolved.anyOf ?? resolved.oneOf
  return Array.isArray(members) ? members.flatMap((member) => variants(document, member)) : [resolved]
}

/** The JSON types that a schema admits: "any" where it says nothing. */
function typesOf(document, schema) {
  const found = variants(document, schema).flatMap(({ type, properties, const: only }) => {
    if (type !== undefined) return type
    if (properties) return 'object'
    return only === undefined ? 'any' : typeof only
  })
  return new Set(found)
}

/** Whether everything of `narrow` fits into `wide`. Every integer is a number, and not the other way round. */
const admits = (wide, narrow) =>
  wide.has('any') || [...narrow].every((type) => wide.has(type) || (type === 'integer' && wide.has('number')))

/** Pairs of objects that stand for the same thing: the only one on both sides, or those with the same title. */
function objectPairs(ctx, before, after) {
  const objectsOf = (document, schema) => variants(document, schema).filter((v) => v.properties || v.type === 'object')
  const old = objectsOf(ctx.before, before)
  const now = objectsOf(ctx.after, after)
  if (old.length === 1 && now.length === 1) return [[old[0], now[0]]]
  return old.flatMap((one) => {
    const same = now.find(({ title }) => title !== undefined && title === one.title)
    return same ? [[one, same]] : []
  })
}

function itemsOf(document, schema) {
  const lists = variants(document, schema).filter((v) => v.type === 'array' && v.items)
  return lists.length === 1 ? lists[0].items : null
}

function valuesOf(document, schema) {
  const values = variants(document, schema).flatMap((v) => v.enum ?? [])
  return values.length ? new Set(values.map((value) => JSON.stringify(value))) : null
}

/** `direction` is "request", where the new side must take all that the old one took, or "response", where it must give it. */
function compareSchemas(ctx, before, after, where, direction, seen = new Set()) {
  const key = JSON.stringify([before, after])
  if (seen.has(key)) return
  seen.add(key)
  const isRequest = direction === 'request'
  const say = (at, what) => ctx.breaks.push(`${at}: ${what}`)
  const old = typesOf(ctx.before, before)
  const now = typesOf(ctx.after, after)
  if (!(isRequest ? admits(now, old) : admits(old, now)))
    return say(where, `the ${direction} type changed from ${[...old].join(' or ')} to ${[...now].join(' or ')}`)

  const values = valuesOf(ctx.after, after)
  if (isRequest && values)
    for (const value of valuesOf(ctx.before, before) ?? [])
      if (!values.has(value)) say(where, `a request may no longer send ${value}`)

  for (const [one, other] of objectPairs(ctx, before, after)) {
    const wasRequired = new Set(one.required ?? [])
    const isRequired = new Set(other.required ?? [])
    for (const [name, schema] of Object.entries(one.properties ?? {})) {
      const at = `${where}.${name}`
      const next = other.properties?.[name]
      if (next === undefined) {
        say(at, `the ${direction} field is gone`)
        continue
      }
      if (!isRequest && wasRequired.has(name) && !isRequired.has(name)) say(at, 'the response field may now be missing')
      compareSchemas(ctx, schema, next, at, direction, seen)
    }
    if (isRequest) for (const name of isRequired) if (!wasRequired.has(name)) say(`${where}.${name}`, 'the request field is now required')
  }

  const [oldItems, newItems] = [itemsOf(ctx.before, before), itemsOf(ctx.after, after)]
  if (oldItems && newItems) compareSchemas(ctx, oldItems, newItems, `${where}[]`, direction, seen)
}

function parametersOf(document, item, operation) {
  const all = [...(item.parameters ?? []), ...(operation.parameters ?? [])].map((raw) => resolve(document, raw))
  // Names of headers have no capital letters, and an operation's own parameter replaces the one of its path.
  return new Map(all.map((p) => [`${p.in} ${p.in === 'header' ? String(p.name).toLowerCase() : p.name}`, p]))
}

/** Compares the media types of a body: each one of the old side has to be there still. */
function compareContent(ctx, before, after, where, direction) {
  for (const [media, { schema = {} }] of Object.entries(before ?? {})) {
    const next = after?.[media]
    if (next) compareSchemas(ctx, schema, next.schema ?? {}, where, direction)
    else ctx.breaks.push(`${where}: ${media} is no longer ${direction === 'request' ? 'accepted' : 'given'}`)
  }
}

function compareOperation(ctx, where, method, oldItem, newItem) {
  const [old, now] = [oldItem[method], newItem[method]]
  const say = (what) => ctx.breaks.push(`${where}: ${what}`)
  if (old.operationId && now.operationId !== old.operationId)
    say(`the operationId changed from ${old.operationId} to ${now.operationId}, and generated clients name their functions after it`)

  const parameters = parametersOf(ctx.after, newItem, now)
  const before = parametersOf(ctx.before, oldItem, old)
  for (const [key, parameter] of before) {
    const next = parameters.get(key)
    if (!next) say(`the parameter "${key}" is gone`)
    else compareSchemas(ctx, parameter.schema ?? {}, next.schema ?? {}, `${where}, ${key}`, 'request')
  }
  for (const [key, { required }] of parameters) if (required && !before.get(key)?.required) say(`the parameter "${key}" is now required`)

  const oldBody = resolve(ctx.before, old.requestBody)
  const newBody = resolve(ctx.after, now.requestBody)
  if (newBody.required && !oldBody.required) say('a request body is now required')
  if (newBody.content) compareContent(ctx, oldBody.content, newBody.content, `${where}, body`, 'request')

  for (const [status, raw] of Object.entries(old.responses ?? {})) {
    const next = now.responses?.[status]
    if (next) compareContent(ctx, resolve(ctx.before, raw).content, resolve(ctx.after, next).content, `${where}, ${status}`, 'response')
    else if (status.startsWith('2')) say(`the response ${status} is gone`) // an error that no longer happens hurts nobody
  }
}

/** Every change from one OpenAPI document to the next that breaks a client of the first, in words. */
export function breaksBetween(before, after) {
  const ctx = { before, after, breaks: [] }
  for (const [path, oldItem] of Object.entries(before.paths ?? {})) {
    const newItem = after.paths?.[path] ?? {}
    for (const method of METHODS.filter((name) => oldItem[name])) {
      const where = `${method.toUpperCase()} ${path}`
      if (newItem[method]) compareOperation(ctx, where, method, oldItem, newItem)
      else if (!oldItem[method].deprecated) ctx.breaks.push(`${where}: the operation is gone, and it was never marked deprecated`)
    }
  }
  return ctx.breaks
}
