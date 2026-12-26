import assert from 'node:assert/strict'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { after, before, beforeEach, describe, it } from 'node:test'

import { breaksBetween } from './lib/openapi-breaks.mjs'
import { makeRepo } from './lib/testing.mjs'

/** A small API: `GET /v1/items/{id}` returns an item, `POST /v1/items` makes one. */
const api = (version = '1.0.0') => ({
  openapi: '3.1.0',
  info: { title: 'Items', version },
  paths: {
    '/v1/items/{id}': {
      get: {
        operationId: 'items_get',
        parameters: [
          { name: 'id', in: 'path', required: true, schema: { type: 'string' } },
          { name: 'fields', in: 'query', schema: { type: 'string' } },
        ],
        responses: { 200: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Item' } } } }, 404: {} },
      },
    },
    '/v1/items': {
      post: {
        operationId: 'items_create',
        requestBody: { required: true, content: { 'application/json': { schema: { $ref: '#/components/schemas/ItemIn' } } } },
        responses: { 201: {} },
      },
    },
  },
  components: {
    schemas: {
      Item: {
        type: 'object',
        required: ['id', 'name', 'tags'],
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          size: { anyOf: [{ type: 'integer' }, { type: 'null' }] },
          tags: { type: 'array', items: { $ref: '#/components/schemas/Tag' } },
          part: { oneOf: [{ $ref: '#/components/schemas/Tag' }, { $ref: '#/components/schemas/Box' }] },
        },
      },
      Tag: { title: 'Tag', type: 'object', required: ['label'], properties: { label: { type: 'string' } } },
      Box: { title: 'Box', type: 'object', properties: { item: { $ref: '#/components/schemas/Item' }, wide: { type: 'number' } } },
      ItemIn: {
        type: 'object',
        required: ['name'],
        properties: { name: { type: 'string' }, kind: { enum: ['one', 'many'], type: 'string' }, size: { type: 'number' } },
      },
    },
  },
})
/** The breaks that a change of the small API makes. */
const breaks = (change, old = () => {}) => {
  const [from, to] = [api(), api()]
  old(from)
  change(to, to.components.schemas, to.paths['/v1/items/{id}'].get, to.paths['/v1/items'].post)
  return breaksBetween(from, to)
}

describe('a break', () => {
  it('is nothing that is added, or that a request may leave out', () => {
    assert.deepEqual(breaks(() => {}), [])
    const added = breaks((doc, { Item, ItemIn }, get) => {
      doc.paths['/v1/health'] = { get: { operationId: 'health_get', responses: {} } }
      get.parameters.push({ name: 'expand', in: 'query', schema: { type: 'string' } })
      delete get.responses[404]
      Item.properties.owner = { type: 'string' }
      ItemIn.properties.note = { type: 'string' }
      ItemIn.properties.kind.enum.push('some')
      ItemIn.properties.name = { type: ['string', 'null'] }
    })
    assert.deepEqual(added, [])
  })

  it('is what an old client trips over, named with its place', () => {
    const found = breaks((_doc, { Item, ItemIn, Tag, Box }, get, post) => {
      get.operationId = 'items_read'
      get.parameters = [get.parameters[0], { name: 'Tenant', in: 'header', required: true, schema: { type: 'string' } }]
      Item.properties.size = { type: 'string' }
      Item.required = ['id', 'tags']
      delete Tag.properties.label
      delete Box.properties.wide
      ItemIn.required.push('kind')
      ItemIn.properties.kind.enum = ['one']
      ItemIn.properties.size = { type: 'integer' }
      post.responses = { 202: {} }
    })
    assert.deepEqual(found.toSorted(), [
      'GET /v1/items/{id}: the operationId changed from items_get to items_read, and generated clients name their functions after it',
      'GET /v1/items/{id}: the parameter "query fields" is gone',
      'GET /v1/items/{id}: the parameter "header tenant" is now required',
      'GET /v1/items/{id}, 200.name: the response field may now be missing',
      'GET /v1/items/{id}, 200.size: the response type changed from integer or null to string',
      'GET /v1/items/{id}, 200.tags[].label: the response field is gone',
      'GET /v1/items/{id}, 200.part.label: the response field is gone',
      'GET /v1/items/{id}, 200.part.wide: the response field is gone',
      'POST /v1/items, body.kind: a request may no longer send "many"',
      'POST /v1/items, body.size: the request type changed from number to integer',
      'POST /v1/items, body.kind: the request field is now required',
      'POST /v1/items: the response 201 is gone',
    ].toSorted())
  })

  it('is an operation that goes, unless clients were told before', () => {
    const remove = (doc) => delete doc.paths['/v1/items']
    assert.deepEqual(breaks(remove), ['POST /v1/items: the operation is gone, and it was never marked deprecated'])
    assert.deepEqual(breaks(remove, (old) => (old.paths['/v1/items'].post.deprecated = true)), [])
  })
})

describe('openapi-check', () => {
  const file = 'backend/apps/api/openapi.json'
  let repo
  const check = (...args) => repo.run('openapi-check', ['--document', file, ...args])
  // Stands in for the app: prints what this file holds, or fails the way Python does.
  const app = ['--', 'node', 'app.mjs']
  before(() => {
    repo = makeRepo({
      config: {},
      files: { 'app.mjs': "import { readFileSync } from 'node:fs'\nprocess.stdout.write(readFileSync('made.json', 'utf8'))\n" },
    })
  })
  beforeEach(() => {
    repo.write(file, api())
    repo.write('made.json', api())
    repo.commit('an API')
  })
  after(() => repo.remove())

  it('is red when the app says something else, and writes the document again', async () => {
    assert.equal((await check(...app)).code, 0)
    const made = api()
    made.components.schemas.Item.properties.owner = { type: 'string' }
    repo.write('made.json', JSON.stringify(made, null, 2).replaceAll('\n', '\r\n'))
    const stale = await check(...app)
    assert.equal(stale.code, 1)
    assert.match(stale.out, /something else .* at components › schemas › Item › properties › owner/)
    assert.equal((await check('--write', ...app)).code, 0)
    assert.doesNotMatch(repo.read(file), /\r/)
    assert.equal((await check(...app)).code, 0)
  })

  it('is red when the app cannot make one, or when none is committed', async () => {
    for (const text of ['', 'INFO: started', '{}']) {
      repo.write('made.json', text)
      assert.equal((await check(...app)).code, 2, text)
    }
    const r = await repo.run('openapi-check', ['--document', 'backend/none.json', '--base', 'HEAD'])
    assert.deepEqual([r.code, /is not there/.test(r.out)], [1, true])
  })

  it('refuses a change that breaks a client of the base', async () => {
    const next = api()
    delete next.components.schemas.Item.properties.id
    repo.write(file, next)
    const r = await check('--base', 'HEAD')
    assert.equal(r.code, 1)
    assert.match(r.out, /^error: GET .*200\.id: the response field is gone/m)
    // The way a milestone's run names its base. Every slice was compared before.
    assert.equal((await check('--base', repo.git('hash-object', '-t', 'tree', '--stdin'))).code, 1)
  })

  it('finds the old document under the name it had', async () => {
    const next = api()
    delete next.paths['/v1/items']
    rmSync(join(repo.root, file))
    repo.write('moved/openapi.json', next)
    const r = await repo.run('openapi-check', ['--document', 'moved/openapi.json', '--base', 'HEAD'])
    assert.deepEqual([r.code, /POST \/v1\/items/.test(r.out)], [1, true])
  })

  it('lets a break through while the version promises nothing, says so, and holds a promise once given', async () => {
    const broken = (version) => ({ ...api(version), paths: {} })
    repo.write(file, api('0.4.0'))
    repo.commit('not released yet')
    repo.write(file, broken('0.4.0'))
    const free = await check('--base', 'HEAD')
    assert.deepEqual([free.code, /2 breaking change\(s\), let through because version 0\.4\.0/.test(free.out)], [0, true])
    repo.write(file, api())
    repo.commit('released')
    repo.write(file, api('0.5.0'))
    assert.match((await check('--base', 'HEAD')).out, /error: the version went back from 1\.0\.0 to 0\.5\.0/)
  })

  it('never passes for want of something to compare with', async () => {
    const gone = await check('--base', 'a'.repeat(40))
    assert.deepEqual([gone.code, /does not have that commit/.test(gone.err)], [2, true])
    // A variable that nobody set.
    for (const args of [['--base', ''], [], ['--write']]) assert.equal((await check(...args)).code, 2, args.join(' '))
    assert.match((await check('--base', 'none')).out, /nothing was compared/)
  })

  it('has nothing to say against the first document', async () => {
    repo.write('other/first.json', api())
    const r = await repo.run('openapi-check', ['--document', 'other/first.json', '--base', 'HEAD'])
    assert.deepEqual([r.code, /the first document/.test(r.out)], [0, true])
  })
})
