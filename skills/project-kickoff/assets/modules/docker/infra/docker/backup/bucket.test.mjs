import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { openBucket, sign } from './bucket.mjs'
import { playStore } from './testing.mjs'

const settings = {
  endpoint: 'http://localhost:8334',
  name: 'backups',
  region: 'us-east-1',
  accessKeyId: 'user',
  secretAccessKey: 'hidden-word',
}
const open = (store, more) => openBucket(settings, { ask: store.ask, wait: async () => {}, ...more })
const read = async (stream) => {
  const parts = []
  for await (const part of stream) parts.push(part)
  return Buffer.concat(parts).toString()
}

describe('a request', () => {
  it('is signed as in the example that Amazon publishes', () => {
    const { authorization } = sign({
      method: 'GET',
      url: new URL('https://examplebucket.s3.amazonaws.com/test.txt'),
      headers: { range: 'bytes=0-9' },
      region: 'us-east-1',
      accessKeyId: ['AKIAIOSFODNN7', 'EXAMPLE'].join(''),
      secretAccessKey: ['wJalrXUtnFEMI', 'K7MDENG', 'bPxRfiCYEXAMPLEKEY'].join('/'),
      now: new Date('2013-05-24T00:00:00Z'),
    })
    assert.match(
      authorization,
      /SignedHeaders=host;range;x-amz-content-sha256;x-amz-date, Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41$/,
    )
  })

  it('goes to the bucket behind the address, or to the one inside it', async () => {
    const urls = []
    const ask = async (url) => (urls.push(String(url)), new Response('<R/>'))
    await openBucket(settings, { ask }).list()
    await openBucket({ ...settings, endpoint: 'https://{bucket}.s3.example.com' }, { ask }).remove('a/b')
    assert.deepEqual(urls, ['http://localhost:8334/backups?list-type=2', 'https://backups.s3.example.com/a/b'])
  })

  it('is asked again after a stumble of the store, and not after a no', async () => {
    for (const [status, code, times] of [
      [503, 'SlowDown', 3],
      [403, 'AccessDenied', 1],
    ]) {
      const store = playStore({ refuse: () => ({ status, code }) })
      await assert.rejects(
        open(store).list(),
        (error) =>
          error.reason === code && error.message.includes(`HTTP ${status}`) && !error.message.includes('hidden-word'),
      )
      assert.equal(store.asked.length, times)
    }
  })
})

describe('an object', () => {
  it('is written in parts, listed over several pages and read back', async () => {
    const store = playStore()
    const bucket = open(store, { part: 4 })
    assert.equal(await bucket.put('a/x', [Buffer.from('hello '), Buffer.from('world')]), 11)
    assert.equal(store.asked.filter((line) => line.startsWith('PUT')).length, 3)
    for (const key of ['b/x', 'c/x', 'd/x', 'e/x']) await bucket.put(key, [Buffer.from('1')])
    assert.deepEqual(
      (await bucket.list()).map(({ key, size }) => `${key} ${size}`),
      ['a/x 11', 'b/x 1', 'c/x 1', 'd/x 1', 'e/x 1'],
    )
    assert.equal(await read(await bucket.read('a/x')), 'hello world')
  })

  it('is listed once by a store that ends with an empty token', async () => {
    let asked = 0
    const ask = async () => {
      assert.ok((asked += 1) < 3, 'it never stops asking')
      return new Response(
        '<R><Contents><Key>a/x</Key><Size>1</Size></Contents><NextContinuationToken></NextContinuationToken></R>',
      )
    }
    assert.deepEqual(await openBucket(settings, { ask }).list(), [{ key: 'a/x', size: 1 }])
  })

  it('is not there when its source broke off, or was not right in the end', async () => {
    const store = playStore()
    async function* breaks() {
      yield Buffer.from('half')
      throw new Error('the source broke off')
    }
    await assert.rejects(open(store).put('a/x', breaks()), /the source broke off/)
    await assert.rejects(
      open(store).put('a/x', [Buffer.from('all')], () => Promise.reject(new Error('it was wrong'))),
      /it was wrong/,
    )
    assert.deepEqual([store.objects.size, store.uploads.size], [0, 0])
  })

  it('counts as not written when the store says 200 and then that it failed', async () => {
    const store = playStore()
    const ask = (url, request) =>
      request.method === 'POST' && url.searchParams.has('uploadId')
        ? new Response('<Error><Code>InternalError</Code></Error>')
        : store.ask(url, request)
    await assert.rejects(
      openBucket(settings, { ask, wait: async () => {} }).put('a/x', [Buffer.from('1')]),
      /finishing a\/x: InternalError/,
    )
  })
})
