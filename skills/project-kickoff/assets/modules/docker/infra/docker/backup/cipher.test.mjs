import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { describe, it } from 'node:test'

import { decrypt, encrypt, readKey } from './cipher.mjs'

const MIB = 1024 * 1024
const KEY = readKey('1f'.repeat(32))
const whole = async (source) => {
  const parts = []
  for await (const part of source) parts.push(part)
  return Buffer.concat(parts)
}
const sealed = (data, name = 'one/app.dump', key = KEY) => whole(encrypt([data], key, name))
const opened = (data, name = 'one/app.dump', key = KEY) => whole(decrypt([data], key, name))

describe('an encrypted copy', () => {
  it('opens to what went in, whatever its size and however it arrives', async () => {
    for (const size of [0, 1, MIB - 1, MIB, MIB + 1, 3 * MIB]) {
      const data = randomBytes(size)
      const copy = await sealed(data)
      assert.ok((await opened(copy)).equals(data), `${size} bytes`)
      const crumbs = Array.from({ length: Math.ceil(copy.length / 7001) }, (_, i) =>
        copy.subarray(i * 7001, (i + 1) * 7001),
      )
      assert.ok((await whole(decrypt(crumbs, KEY, 'one/app.dump'))).equals(data), `${size} bytes in crumbs`)
    }
  })

  it('shows nothing of its content, and is another text each time', async () => {
    const data = Buffer.from('a name that must not be read '.repeat(10))
    const [one, two] = [await sealed(data), await sealed(data)]
    assert.ok(!one.includes('a name'))
    assert.ok(!one.subarray(48).equals(two.subarray(48)))
  })

  it('does not open with another key, and says which one it needs', async () => {
    await assert.rejects(
      opened(await sealed(Buffer.from('x')), 'one/app.dump', readKey('2e'.repeat(32))),
      /was made with another key: it needs [0-9a-f]{16}, and BACKUP_ENCRYPTION_KEY is/,
    )
  })

  it('does not open when a byte changed, when its end is missing, or under another name', async () => {
    const copy = await sealed(randomBytes(2 * MIB + 5))
    for (const at of [60, MIB, copy.length - 1]) {
      const changed = Buffer.from(copy)
      changed[at] ^= 1
      await assert.rejects(opened(changed), /is damaged, cut off/, `byte ${at}`)
    }
    // Cut inside a block, between two blocks, inside the head and to nothing.
    for (const length of [copy.length - 3, 48 + 2 * (MIB + 16), 48 + MIB + 16, 48, 20, 0])
      await assert.rejects(opened(copy.subarray(0, length)), /cut off/, `${length} bytes`)
    await assert.rejects(opened(copy, 'two/app.dump'), /not the copy its name says/)
    await assert.rejects(opened(Buffer.alloc(100)), /no copy that this script made/)
  })

  it('is not made without a proper key', () => {
    assert.throws(() => readKey(''), /BACKUP_ENCRYPTION_KEY is missing/)
    for (const text of ['secret', 'ab'.repeat(31), 'xy'.repeat(32)]) {
      assert.throws(
        () => readKey(text),
        (error) => /64 hexadecimal digits/.test(error.message) && !error.message.includes(text),
      )
    }
  })
})
