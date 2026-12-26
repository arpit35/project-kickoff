// Which calls of a page the browser tests refuse (e2e/helpers/api-guard.ts), and what they look for in telemetry.
import { describe, expect, it } from 'vitest'

import { callProblem, operationsOf, readOperations } from '../../e2e/helpers/api-guard'
import { leaksIn } from '../../e2e/helpers/telemetry'

const served = {
  page: 'http://127.0.0.1:4173',
  api: '/api',
  operations: operationsOf({
    paths: { '/v1/items': { get: {}, post: {}, summary: 'Items' }, '/v1/items/{itemId}/files': { delete: {} } },
  }),
  allowed: { '/telemetry': 'What the browser reports about itself.' },
}
const ask = (method: string, address: string, type = 'fetch', api = served.api) =>
  callProblem({ method, url: new URL(address, served.page).href, type }, { ...served, api })

describe('a call of the page', () => {
  it.each([
    ['one of the document', 'GET', '/api/v1/items?limit=20'],
    ['one with a value in its address', 'DELETE', '/api/v1/items/7/files'],
    ['a file of the app', 'GET', '/assets/index.js'],
    ['its own settings', 'GET', '/config/runtime.json'],
    ['telemetry, which is listed', 'POST', '/telemetry'],
    ['another company', 'POST', 'https://sign-in.example/token'],
  ])('passes: %s', (_, method, address) => {
    expect(ask(method, address)).toBeNull()
  })

  it.each([
    ['a method that the API does not have', 'PUT', '/api/v1/items', /PUT \/v1\/items is not in the OpenAPI document/],
    ['an address that it does not have', 'GET', '/api/v1/things', /GET \/v1\/things is not in/],
    ['a value over two parts', 'DELETE', '/api/v1/items/7/8/files', /is not in/],
    ['a call beside the API', 'POST', '/save', /POST to \/save goes past the API/],
  ])('is refused: %s', (_, method, address, says) => {
    expect(ask(method, address)).toMatch(says)
  })

  it('is judged where the API has an address of its own, too', () => {
    const api = 'https://api.example/'
    expect(ask('GET', 'https://api.example/v1/items', 'fetch', api)).toBeNull()
    expect(ask('GET', 'https://api.example/v2/items', 'fetch', api)).toMatch(/is not in/)
  })

  it('may be a socket only if it is listed', () => {
    expect(ask('GET', 'ws://127.0.0.1:4173/live', 'websocket')).toMatch(/a socket to \/live goes past the API/)
  })
})

it('without a document there is nothing to judge by, and a file that is none is refused', () => {
  expect(readOperations('no/such/openapi.json')).toBeNull()
  expect(() => operationsOf({ openapi: '3.1.0' })).toThrow(/has no paths/)
})

describe('the words of a person in telemetry', () => {
  const words = ['Zanzibar quarterly']

  it.each([
    ['in a value, deep inside', JSON.stringify({ spans: [{ name: 'open Zanzibar  Quarterly' }] })],
    ['in a key', JSON.stringify({ 'zanzibar quarterly': 1 })],
    ['in an address', JSON.stringify({ url: '/search?q=Zanzibar+quarterly' })],
    ['in a body that is no JSON', 'message=Zanzibar%20quarterly'],
  ])('are found %s', (_, body) => {
    expect(leaksIn(['{}', body], words)).toEqual([expect.stringContaining('"Zanzibar quarterly" is in')])
  })

  it('and nothing is found where they are not', () => {
    expect(leaksIn([JSON.stringify({ route: '/items/:itemId', count: 3, name: null })], words)).toEqual([])
  })
})
