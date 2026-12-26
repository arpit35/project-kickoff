// Containers that an agent or a closed lane left behind. A stand-in answers for Docker, so nothing here needs it.
import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { rmSync } from 'node:fs'
import { join } from 'node:path'

import { makeRepo } from './lib/testing.mjs'

const CONFIG = { project: { name: 'Tidepool', slug: 'tidepool' }, maxAgents: 2, lanes: 'paired', defaultBranch: 'main', worktrees: { remade: ['.fake'] } }
/** Answers \`docker ps\` and \`docker inspect\` from a file, or fails like a Docker that is switched off. */
const DOCKER = `import { readFileSync } from 'node:fs'
const { off, containers } = JSON.parse(readFileSync(new URL('../docker.json', import.meta.url), 'utf8'))
if (off) { console.error('error during connect: is the daemon running?\\nmore'); process.exit(1) }
const [command, ...rest] = process.argv.slice(2)
for (const c of containers)
  if (command === 'ps') console.log(JSON.stringify({ Names: c.name, State: c.state, Status: c.status ?? c.state, Labels: 'maintainer=x' + (c.project ? ',com.docker.compose.project=' + c.project + ',com.docker.compose.service=' + c.name : '') }))
  else if (rest.includes(c.name)) console.log('"/' + c.name + '" ' + (c.restarts ?? 0) + ' "' + new Date(Date.now() - (c.ago ?? 0)).toISOString() + '"')
`
let repo
let onPath
before(() => {
  repo = makeRepo({ files: { 'compose.yaml': 'services: {}\n' }, config: CONFIG })
  onPath = repo.program('docker', DOCKER)
})
after(() => repo.remove())
const docker = (value) => repo.write('.fake/docker.json', Array.isArray(value) ? { containers: value } : value)
const leftovers = () => repo.run('machine-lock', ['leftovers'], onPath)
const worktree = (...args) => repo.run('worktree', args, onPath)

describe('containers that were left behind', () => {
  it('are those that keep restarting, and those of a lane that is closed', async () => {
    docker([
      { name: 'web', project: 'tidepool', state: 'running' }, { name: 'sign-in', project: 'tidepool', state: 'running', restarts: 524 },
      { name: 'db', project: 'tidepool-s-009', state: 'exited', status: 'Exited (0) 2 hours ago' }, { name: 'other', project: 'somebody-else', state: 'restarting' }, { name: 'alone', state: 'restarting' },
    ])
    const r = await leftovers()
    assert.equal(r.code, 1, r.err)
    assert.deepEqual(r.lines.slice(0, 2).map((l) => [l.container, l.why, l.end]), [
      ['sign-in', 'it keeps restarting', 'docker compose -p tidepool down'], ['db', 'its lane is closed', 'docker compose -p tidepool-s-009 down'],
    ])
    assert.equal(r.last.leftovers, 2)
  })

  it('are not a stack that is up and well, or one that came up at its third try; it is only named', async () => {
    docker([{ name: 'db', project: 'tidepool', state: 'running', restarts: 3, ago: 3_600_000 }, { name: 'api', project: 'tidepool', state: 'running', restarts: 3, status: 'Up 20 seconds (healthy)' }])
    const r = await leftovers()
    assert.equal(r.code, 0, r.out + r.err)
    assert.deepEqual(r.lines[0], { upNow: 'tidepool', services: ['db', 'api'], end: 'docker compose -p tidepool down' })
  })

  it('are told by the watch at its second look, and at once with --once', async () => {
    docker([{ name: 'sign-in', project: 'tidepool', state: 'restarting' }])
    const words = /^LEFTOVER: the container sign-in of tidepool, because it keeps restarting; end it with: docker compose -p tidepool down$/m
    assert.match((await repo.run('watch-stuck', ['--once'], onPath)).out, words)
    const watch = await repo.run('watch-stuck', ['--every', '0.001'], onPath)
    assert.equal(watch.code, 0, watch.err)
    assert.match(watch.out, words)
  })

  it('stop nothing when Docker does not answer: one line says that nobody looked', async () => {
    docker({ off: true })
    const r = await leftovers()
    assert.equal(r.code, 0, r.err)
    assert.match(r.last.containers, /nobody looked for containers, because Docker did not answer: error during connect: is the daemon running\?$/)
  })

  it('keep a lane open until they are gone', async () => {
    docker([])
    assert.equal((await worktree('open', 'S-002')).code, 0)
    docker([{ name: 'db', project: 'tidepool-s-002', state: 'running' }])
    assert.equal((await leftovers()).code, 0, 'the lane is open: its stack is in use')
    const no = await worktree('close', 'S-002')
    assert.equal(no.code, 1)
    assert.match(no.out, /its containers are still there \(db\).*docker compose -p tidepool-s-002 down/)
    docker({ off: true })
    const closed = await worktree('close', 'S-002')
    assert.equal(closed.code, 0, closed.out + closed.err)
    assert.match(closed.out, /nobody looked for containers/)
  })

  it('are not asked for in a project without a Compose file', async () => {
    rmSync(join(repo.root, 'compose.yaml'))
    const { code, last } = await leftovers()
    assert.deepEqual([code, last.containers], [0, undefined])
  })
})
