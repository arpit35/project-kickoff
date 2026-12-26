// The five things a backup needs of an object store: list, write, read, delete, and on this machine also make the
// bucket. Any store that speaks S3 will do. Signed with version 4 over Node's own fetch, so there is nothing to install.
// An error says what was asked, the status and the store's own word for it, and never a header or a key.
import { createHash, createHmac } from 'node:crypto'
import { setTimeout as pause } from 'node:timers/promises'

import { Refusal } from '../common.mjs'
import { blocksOf } from './cipher.mjs'

/** A store takes at most 10,000 parts, so one database may be about 300 GB when it is packed. */
const PART = 32 * 1024 * 1024
const TIMEOUT_MS = 300_000
const ATTEMPTS = 3

const sha256 = (data) => createHash('sha256').update(data).digest('hex')
const hmac = (key, data) => createHmac('sha256', key).update(data).digest()
const encode = (text) =>
  encodeURIComponent(text).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)
const element = (xml, name) =>
  new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&')

/** The headers of a request with its signature (AWS Signature Version 4). */
export function sign({ method, url, headers = {}, body = '', region, accessKeyId, secretAccessKey, now }) {
  const time = now.toISOString().replace(/[-:]|\.\d{3}/g, '')
  const scope = `${time.slice(0, 8)}/${region}/s3/aws4_request`
  const all = { ...headers, host: url.host, 'x-amz-content-sha256': sha256(body), 'x-amz-date': time }
  const names = Object.keys(all).sort()
  const query = [...url.searchParams]
    .map(([name, value]) => `${encode(name)}=${encode(value)}`)
    .sort()
    .join('&')
  const lines = [
    method,
    url.pathname,
    query,
    ...names.map((name) => `${name}:${all[name]}`),
    '',
    names.join(';'),
    all['x-amz-content-sha256'],
  ]
  const key = scope.split('/').reduce(hmac, `AWS4${secretAccessKey}`)
  const signature = createHmac('sha256', key)
    .update(['AWS4-HMAC-SHA256', time, scope, sha256(lines.join('\n'))].join('\n'))
    .digest('hex')
  // fetch writes the host itself.
  const { host: _, ...sent } = all
  return {
    ...sent,
    authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}`,
  }
}

/**
 * The bucket `name` at `endpoint`. The name comes behind the address (https://s3.example.com/<name>), or where the
 * address says {bucket} (https://{bucket}.s3.example.com).
 */
export function openBucket(
  { endpoint, name, ...credentials },
  { ask = fetch, now = () => new Date(), wait = pause, part = PART } = {},
) {
  const base = endpoint.includes('{bucket}')
    ? endpoint.replace('{bucket}', name)
    : `${endpoint.replace(/\/$/, '')}/${name}`

  async function call(what, method, key, { query = {}, body, once = false, stream = false } = {}) {
    const url = new URL(key ? `${base}/${key}` : base)
    for (const [field, value] of Object.entries(query)) url.searchParams.set(field, value)
    for (let attempt = 1; ; attempt += 1) {
      let why
      let status = 0
      try {
        const headers = sign({ method, url, body, now: now(), ...credentials })
        const answer = await ask(url, {
          method,
          headers,
          body,
          signal: stream ? undefined : AbortSignal.timeout(TIMEOUT_MS),
        })
        if (answer.ok && stream) return answer.body
        const text = await answer.text()
        // A store can begin with "200" and find out later that it cannot finish. The error is then in the text.
        if (answer.ok && !text.includes('<Error>')) return { text, headers: answer.headers }
        status = answer.status
        why = `${element(text, 'Code') ?? 'no reason given'} (HTTP ${status})`
      } catch (error) {
        why = `no answer (${error.cause?.code ?? error.name})`
      }
      if (once || attempt === ATTEMPTS || (status >= 400 && status < 500 && status !== 429)) {
        throw Object.assign(new Refusal(`the backup store: ${what}: ${why}`), { reason: why.split(' ')[0] })
      }
      await wait(1000 * 2 ** attempt)
    }
  }

  return {
    /** Every object: `[{ key, size }]`. */
    async list() {
      const found = []
      for (let token = ''; token !== undefined;) {
        const query = { 'list-type': '2', ...(token && { 'continuation-token': token }) }
        const { text } = await call(`listing ${name}`, 'GET', '', { query })
        for (const [, item] of text.matchAll(/<Contents>(.*?)<\/Contents>/gs))
          found.push({ key: element(item, 'Key'), size: Number(element(item, 'Size')) })
        // Some stores send an empty one with the last page.
        token = element(text, 'NextContinuationToken') || undefined
      }
      return found
    },

    /**
     * Writes a stream in parts. Nothing is there until all of it is: when the source breaks off, or `confirm` says at
     * the end that it was not right, the parts are thrown away. Gives the number of bytes.
     */
    async put(key, source, confirm = () => {}) {
      const { text } = await call(`writing ${key}`, 'POST', key, { query: { uploads: '' } })
      const uploadId = element(text, 'UploadId')
      try {
        const parts = []
        let size = 0
        for await (const { block } of blocksOf(source, part)) {
          const partNumber = parts.length + 1
          const { headers } = await call(`writing ${key}, part ${partNumber}`, 'PUT', key, {
            query: { partNumber, uploadId },
            body: block,
          })
          parts.push(`<Part><PartNumber>${partNumber}</PartNumber><ETag>${headers.get('etag')}</ETag></Part>`)
          size += block.length
        }
        await confirm()
        const body = `<CompleteMultipartUpload>${parts.join('')}</CompleteMultipartUpload>`
        await call(`finishing ${key}`, 'POST', key, { query: { uploadId }, body, once: true })
        return size
      } catch (error) {
        await call(`giving up ${key}`, 'DELETE', key, { query: { uploadId } }).catch(() => {})
        throw error
      }
    },

    read: (key) => call(`reading ${key}`, 'GET', key, { stream: true }),
    remove: (key) => call(`deleting ${key}`, 'DELETE', key),
    make: () => call(`making the bucket ${name}`, 'PUT', ''),
  }
}
