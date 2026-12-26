// Encrypts a copy before it leaves the machine, and reads it back. The store never sees more than names and sizes.
//
// The form of a file, for somebody who has to read one without this script:
//
//   8 bytes    the word BACKUP01
//   8 bytes    the id of the key: the beginning of HMAC-SHA256(key, "id"). It tells keys apart and gives none away
//   32 bytes   a random salt; HKDF-SHA256(key, salt, "backup") is the key of this one file
//   the rest   blocks of 1 MiB, each encrypted with AES-256-GCM and followed by its tag of 16 bytes. The last may be
//              shorter. The nonce is the number of the block (11 bytes, from 0) and one byte that is 1 for the last
//
// So a block that was changed, moved or left out is found, and so is an end that is missing. Every block is checked
// before anything of it is given on. The file's name counts as part of each block: an old copy, or the one of another
// database, cannot stand in the place of this one.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from 'node:crypto'

import { Refusal } from '../common.mjs'

const WORD = Buffer.from('BACKUP01')
const HEADER = 48
const BLOCK = 1024 * 1024
const TAG = 16

/** The key from its setting, 64 hexadecimal digits. */
export function readKey(text) {
  if (!text)
    throw new Refusal(
      'BACKUP_ENCRYPTION_KEY is missing: nothing is backed up unencrypted, and nothing can be read without it',
    )
  if (!/^[0-9a-f]{64}$/i.test(text))
    throw new Refusal('BACKUP_ENCRYPTION_KEY must be 64 hexadecimal digits (openssl rand -hex 32)')
  return Buffer.from(text, 'hex')
}

export const keyId = (key) => createHmac('sha256', key).update('id').digest().subarray(0, 8)

/** Cuts a stream into blocks of one size: `{ block, last }`. The last one may be shorter, or empty. */
export async function* blocksOf(source, size) {
  let held = []
  let length = 0
  for await (const chunk of source) {
    held.push(chunk)
    length += chunk.length
    // Exactly one block may still be the last one, which only the end of the stream tells.
    if (length <= size) continue
    const all = Buffer.concat(held)
    let at = 0
    for (; length - at > size; at += size) yield { block: all.subarray(at, at + size), last: false }
    held = [all.subarray(at)]
    length -= at
  }
  yield { block: Buffer.concat(held), last: true }
}

const fileKey = (key, salt) => Buffer.from(hkdfSync('sha256', key, salt, 'backup', 32))
function nonce(number, last) {
  const bytes = Buffer.alloc(12)
  bytes.writeUIntBE(number, 5, 6)
  bytes[11] = last ? 1 : 0
  return bytes
}

export async function* encrypt(source, key, name) {
  const salt = randomBytes(32)
  yield Buffer.concat([WORD, keyId(key), salt])
  const own = fileKey(key, salt)
  let number = 0
  for await (const { block, last } of blocksOf(source, BLOCK)) {
    const cipher = createCipheriv('aes-256-gcm', own, nonce(number++, last)).setAAD(Buffer.from(name))
    yield Buffer.concat([cipher.update(block), cipher.final(), cipher.getAuthTag()])
  }
}

export async function* decrypt(source, key, name) {
  const input = (async function* () {
    yield* source
  })()
  let head = Buffer.alloc(0)
  while (head.length < HEADER) {
    const { value, done } = await input.next()
    if (done) throw new Refusal(`${name} is cut off: only ${head.length} bytes of it are there`)
    head = Buffer.concat([head, value])
  }
  if (!head.subarray(0, 8).equals(WORD)) throw new Refusal(`${name} is no copy that this script made`)
  const id = head.subarray(8, 16)
  if (!id.equals(keyId(key))) {
    throw new Refusal(
      `${name} was made with another key: it needs ${id.toString('hex')}, and BACKUP_ENCRYPTION_KEY is ${keyId(key).toString('hex')}`,
    )
  }
  const own = fileKey(key, head.subarray(16, HEADER))
  async function* rest() {
    yield head.subarray(HEADER)
    yield* input
  }
  let number = 0
  for await (const { block, last } of blocksOf(rest(), BLOCK + TAG)) {
    const cut = Math.max(block.length - TAG, 0)
    try {
      const decipher = createDecipheriv('aes-256-gcm', own, nonce(number++, last), { authTagLength: TAG }).setAAD(
        Buffer.from(name),
      )
      decipher.setAuthTag(block.subarray(cut))
      yield Buffer.concat([decipher.update(block.subarray(0, cut)), decipher.final()])
    } catch {
      throw new Refusal(`${name} is damaged, cut off, or not the copy its name says (block ${number})`)
    }
  }
}
