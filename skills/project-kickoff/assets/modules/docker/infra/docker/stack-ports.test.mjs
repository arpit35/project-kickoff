// The tables and answers of each system are written here as it gives them, so every system is tested on every one.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { listening, portTest, portVariables } from './stack-ports.mjs'

const COMPOSE = 'x-ports: ["${DB_HOST_PORT:-5432}"]\nweb: { ports: ["${WEB:-8080}:80"] }\n'

describe('ports', () => {
  it('are found under the value that .env gives them now', () => {
    assert.deepEqual(
      [...portVariables([COMPOSE], { DB_HOST_PORT: '6000' })],
      [
        [6000, 'DB_HOST_PORT'],
        [8080, 'WEB'],
      ],
    )
  })

  it('are read from the system’s own table on Windows, in any language, and on macOS', async () => {
    const table = (out) => () => ({ ok: true, out })
    const windows = table(
      '  Proto  Lokale Adresse  Remoteadresse  Status  PID\r\n  TCP    127.0.0.1:5432   0.0.0.0:0   ABHÖREN   71\r\n  TCP    [::1]:6379   [::]:0   ABHÖREN   72\r\n  TCP    10.0.0.2:5555   1.2.3.4:443   HERGESTELLT   73\r\n',
    )
    assert.deepEqual(
      [...listening('win32', windows)],
      [
        [5432, '71'],
        [6379, '72'],
      ],
    )
    // A second program may bind there, so the trial alone would say "free".
    const isFree = portTest('win32', windows, async () => true)
    assert.deepEqual([await isFree(5432), await isFree(5555)], [false, true])
    const mac = table('tcp46  0  0  *.3000  *.*  LISTEN\ntcp4  0  0  127.0.0.1.5432  127.0.0.1.50001  ESTABLISHED\n')
    assert.deepEqual([...listening('darwin', mac).keys()], [3000])
    assert.equal(listening('linux', mac), null)
  })
})
