import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Holds the calls of every page to the committed OpenAPI document. Browser tests answer most calls themselves, so a call
// that the API no longer has would stay green there for ever. test.ts asks this file about each request; one that is not in
// the document fails its test.

/** The committed document, from the folder of the app. */
export const DOCUMENT = '../backend/apps/api/openapi.json'
/** Where the API is, as the page asks for it: `apiUrl` of /config/runtime.json. */
export const API_URL = process.env.E2E_API_URL ?? '/api'
/** What the page may send to its own address besides, each with the reason: telemetry, for example. */
export const ALSO_ALLOWED: Readonly<Record<string, string>> = {
  // '/telemetry': 'What the browser reports about itself. It is no operation of the API.',
}

export type Operation = { method: string; path: RegExp }
export type Call = { method: string; url: string; type: string }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch']

/** Every method of the document with the addresses that its template stands for. */
export function operationsOf(document: unknown): Operation[] {
  if (!isObject(document) || !isObject(document.paths)) throw new Error('This is no OpenAPI document: it has no paths')
  return Object.entries(document.paths).flatMap(([template, item]) => {
    const parts = template.split(/\{[^}]+\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    const path = new RegExp(`^${parts.join('[^/]+')}$`)
    return METHODS.filter((method) => isObject(item) && method in item).map((method) => ({
      method: method.toUpperCase(),
      path,
    }))
  })
}

/** What the document allows, or null as long as there is no document. */
export function readOperations(file = resolve(import.meta.dirname, '../..', DOCUMENT)): Operation[] | null {
  return existsSync(file) ? operationsOf(JSON.parse(readFileSync(file, 'utf8'))) : null
}

type Served = { page: string; api: string; operations: readonly Operation[]; allowed: Readonly<Record<string, string>> }

/** Why the app may not make this call, or null. Opening a page, reading its files and asking other companies are no API calls. */
export function callProblem({ method, url, type }: Call, { page, api, operations, allowed }: Served): string | null {
  const [asked, home] = [new URL(url), new URL(page)]
  const base = new URL(api, page)
  const root = base.pathname.replace(/\/$/, '')
  const isApi = asked.host === base.host && (asked.pathname === root || asked.pathname.startsWith(`${root}/`))
  if (type === 'document' || (allowed[asked.pathname] ?? '') !== '') return null
  if (isApi) {
    const path = asked.pathname.slice(root.length)
    if (operations.some((operation) => operation.method === method && operation.path.test(path))) return null
    return `${method} ${path || '/'} is not in the OpenAPI document (${DOCUMENT})`
  }
  const isRead = method === 'GET' || method === 'HEAD'
  if (asked.host !== home.host || (isRead && type !== 'websocket')) return null
  return `${type === 'websocket' ? 'a socket' : method} to ${asked.pathname} goes past the API`
}
