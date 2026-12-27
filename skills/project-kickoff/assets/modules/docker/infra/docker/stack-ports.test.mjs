// The tables and answers of each system are written here as it gives them, so every system is tested on every one.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { holderOf, listening, planPorts, portTest, portVariables } from './stack-ports.mjs'

const COMPOSE = 'x-ports: ["${DB_HOST_PORT:-5432}", "${WEB_HOST_PORT:-8080}"]\n'

describe('ports', () => {
  const plan = (more) =>
    planPorts({
      ports: [
        { service: 'db', port: 5432 },
        { service: 'web', port: 5433 },
      ],
      own: new Set(),
      starting: new Set(['db', 'web']),
      variables: new Map([
        [5432, 'DB_HOST_PORT'],
        [5433, 'WEB_HOST_PORT'],
      ]),
      mayMove: true,
      holder: () => 'somebody',
      isFree: async (port) => ![5432, 5434].includes(port),
      ...more,
    })

  it('move to the next one that is free and that no other service wants', async () => {
    const { moved, problems } = await plan()
    assert.deepEqual([[...moved], problems], [[['DB_HOST_PORT', 5435]], []])
  })

  it('stay a problem when nothing can move them', async () => {
    const { moved, problems } = await plan({ variables: new Map() })
    assert.equal(moved.size, 0)
    assert.match(problems[0], /it has no \*_HOST_PORT variable/)
  })

  it('are found under the value that .env gives them now', () => {
    assert.deepEqual(
      [...portVariables([COMPOSE], { DB_HOST_PORT: '6000' })],
      [
        [6000, 'DB_HOST_PORT'],
        [8080, 'WEB_HOST_PORT'],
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

  it('name the program that holds them on each system', () => {
    const answers = (known) => (command, args) => ({ ok: true, out: known[command] ?? '', args })
    assert.equal(
      holderOf(
        5432,
        'win32',
        answers({
          netstat: '  TCP  0.0.0.0:5432  0.0.0.0:0  LISTENING  71\n',
          tasklist: '"postgres.exe","71","Services","0","9 K"',
        }),
      ),
      'postgres.exe',
    )
    assert.match(holderOf(5432, 'win32', answers({})), /Windows itself/)
    assert.equal(holderOf(5432, 'darwin', answers({ lsof: 'p71\ncpostgres\n' })), 'postgres')
    assert.equal(
      holderOf(
        5432,
        'linux',
        answers({ ss: 'LISTEN 0 244 127.0.0.1:5432 0.0.0.0:* users:(("postgres",pid=71,fd=5))' }),
      ),
      'postgres',
    )
    assert.equal(holderOf(5432, 'linux', answers({})), 'a program of another user')
  })
})
