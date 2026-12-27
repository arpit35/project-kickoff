// Every way back is walked here in milliseconds, on the model of a host in release-testing.mjs. That the real programs
// take these commands is what the rehearsal in docs/runbooks/release.md shows.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { all, ask, begin, digest, host, NEW, OLD, OLDER, ref, repo, steps } from './release-testing.mjs'
import { EXIT, wayBack } from './release.mjs'

const broken = (letter) => (image) => (image.endsWith(digest(letter)) ? 'unhealthy' : 'healthy')

describe('a release', () => {
  it('migrates, starts beside the old one, switches, watches, and clears up last', async () => {
    const at = host({ begin: begin('a') })
    const { code, said } = await ask(['release', '--to', NEW], at)
    assert.equal(code, EXIT.done, said)
    assert.deepEqual(at.serves(), all('b'))
    assert.equal(at.containers.length, 3, 'nothing old is left')
    assert.deepEqual(steps(at), ['pull', 'pull', 'compose run', 'compose rm', 'compose up', 'compose up', 'stop', 'rm'])
    assert.ok(at.calls.some((line) => /up .*--no-recreate --scale api=2 --scale worker=2 api worker$/.test(line)))
    assert.ok(at.time >= 20_000, 'it watched')
  })

  it('leaves alone what this version did not change', async () => {
    const at = host({
      begin: [
        ['web', ref('web', 'a')],
        ['api', ref('api', 'b')],
        ['worker', ref('api', 'b')],
      ],
    })
    const { said } = await ask(['release', '--to', NEW], at)
    assert.match(said, /api: stays as it is/)
    assert.deepEqual(steps(at), ['pull', 'compose rm', 'compose up'], 'and no migration without a new api')
    assert.match(
      (await ask(['release', '--to', NEW], at)).said.split('\n').at(-1),
      /^nothing to do: this version serves already/,
    )
  })

  it('starts as many of a service as the Compose file says, the first time too, and otherwise as many as run', async () => {
    const count = (at, name) => at.serves()[name].length
    const first = host({ replicas: 3 })
    assert.equal((await ask(['release', '--to', NEW], first)).code, EXIT.done)
    assert.deepEqual([count(first, 'api'), count(first, 'worker'), first.containers.length], [3, 1, 5])

    const more = host({ replicas: 3, begin: begin('a') })
    await ask(['release', '--to', NEW], more)
    assert.deepEqual([count(more, 'api'), more.containers.length], [3, 5])

    const byHand = host({ begin: [...begin('a'), ['api', ref('api', 'a')]] })
    await ask(['release', '--to', NEW], byHand)
    assert.deepEqual([count(byHand, 'api'), byHand.containers.length], [2, 4])
  })

  it('starts the same version again when it is told to, because a changed secret reaches no container that runs', async () => {
    const at = host({ begin: begin('a') })
    await ask(['release', '--to', NEW], at)
    const ids = () => at.containers.map(({ id }) => id)
    const [before, first] = [ids(), at.containers[0].labels['release.at']]
    assert.match((await ask(['release', '--to', NEW], at)).said, /nothing to do.*With --again/)
    assert.deepEqual(ids(), before)
    const { code, said } = await ask(['release', '--to', NEW, '--again'], at)
    assert.equal(code, EXIT.done, said)
    assert.deepEqual([at.serves(), at.containers.length], [all('b'), 3])
    assert.ok(
      ids().every((id) => !before.includes(id)) && at.containers.every(({ labels }) => labels['release.at'] > first),
    )
    await ask(['rollback'], at)
    assert.deepEqual(at.serves(), all('a'), 'the way back still leads to the version before')
  })

  it('check changes nothing', async () => {
    const at = host({ begin: begin('a') })
    assert.equal((await ask(['check', '--to', NEW], at)).code, EXIT.done)
    assert.deepEqual([steps(at), at.serves()], [[], all('a')])
  })
})

describe('the way back by itself', () => {
  it('leaves the old one serving when the new one never becomes ready beside it', async () => {
    const at = host({ begin: begin('a'), health: (image) => (image === ref('api', 'b') ? 'starting' : 'healthy') })
    const { code, said } = await ask(['release', '--to', NEW], at, { root: repo({ readySeconds: 30 }) })
    assert.equal(code, EXIT.back, said)
    assert.match(said, /it failed: api, worker not ready after 30\.0 s/)
    assert.match(said, /what served before serves again, \d/)
    assert.deepEqual([at.serves(), at.containers.length], [all('a'), 3])
    assert.ok(!steps(at).includes('stop'), 'the old one was never touched')
  })

  it('puts the old digest back where the two cannot stand beside each other', async () => {
    const at = host({ begin: begin('a'), health: (image) => (image === ref('web', 'b') ? 'unhealthy' : 'healthy') })
    const { code, said } = await ask(['release', '--to', NEW], at)
    assert.equal(code, EXIT.back)
    assert.match(said, /it failed: web is not healthy \(no database\)/)
    assert.match(said, /the last lines of web/)
    assert.deepEqual(at.serves(), all('a'))
  })

  it('comes too when the new one breaks while it is watched, inside or outside', async () => {
    const inside = host({ begin: begin('a') })
    inside.health = (image) => (inside.time > 10_000 ? broken('b')(image) : 'healthy')
    assert.equal((await ask(['release', '--to', NEW], inside)).code, EXIT.back)
    assert.deepEqual([inside.serves(), inside.containers.length], [all('a'), 3])

    const outside = host({ begin: begin('a') })
    const get = async (address) => {
      if (outside.time >= 10_000) throw new Error('down')
      return new Response(address.endsWith('.json') ? '{"environment":"production"}' : '<p>', {
        headers: { 'content-type': 'text/html' },
      })
    }
    const { code, said } = await ask(['release', '--to', NEW, '--url', 'https://app.shop.test'], outside, {
      tools: { get, certificate: async () => 1e15 },
    })
    assert.equal(code, EXIT.back)
    assert.match(said, /it failed: from outside: page: down/)
    assert.ok(!/headers|https/.test(/it failed: .*/.exec(said)[0]), 'what was wrong before is not its fault')
  })

  it('comes when the old one cannot be stopped, because then two versions would serve', async () => {
    const at = host({ begin: begin('a'), stops: false })
    const { code, said } = await ask(['release', '--to', NEW], at)
    assert.equal(code, EXIT.back)
    assert.match(said, /the old containers could not be stopped \(timeout\)/)
    assert.deepEqual([at.serves(), at.containers.length], [all('a'), 3])
  })

  it('comes when the release is broken off', async () => {
    const at = host({ begin: begin('a') })
    const { code, said } = await ask(['release', '--to', NEW], at, {
      stopped: () => (at.time > 5000 ? 'it was broken off (SIGINT)' : null),
    })
    assert.equal(code, EXIT.back)
    assert.match(said, /it failed: it was broken off/)
    assert.deepEqual(at.serves(), all('a'))
  })

  it('never takes the silence of Docker for "nothing runs there", and removes what serves', async () => {
    const asks = (line) => /^docker (compose ps|inspect)/.test(line)
    const before = host({ begin: begin('a') })
    before.silent = (line) => asks(line) && before.calls.some((call) => call.startsWith('docker compose run'))
    const { code, said } = await ask(['release', '--to', NEW], before)
    assert.equal(code, EXIT.back, said)
    assert.match(said, /it failed: Docker does not say what runs \(error during connect: no answer\)/)
    assert.deepEqual([before.serves(), steps(before)], [all('a'), ['pull', 'pull', 'compose run', 'compose rm']])

    const during = host({ begin: begin('a') })
    during.silent = (line) => asks(line) && during.time >= 10_000 && during.time < 40_000
    assert.equal((await ask(['release', '--to', NEW], during)).code, EXIT.back)
    assert.deepEqual([during.serves(), during.containers.length], [all('a'), 3])
  })

  it('does not say "nothing has changed" when the script itself broke off in the middle', async () => {
    const at = host({ begin: begin('a') })
    at.silent = (line) => assert.ok(!line.startsWith('docker compose run'), 'a mistake in the script')
    const { code, said } = await ask(['release', '--to', NEW], at)
    assert.equal(code, EXIT.stuck)
    assert.match(said, /a mistake in the script[^]*nobody knows how far it came/)
  })

  it('is not needed when the migration fails: nothing was switched', async () => {
    const at = host({ begin: begin('a'), migrates: false })
    const { code, said } = await ask(['release', '--to', NEW], at)
    assert.equal(code, EXIT.back)
    assert.match(said, /the migration failed: column "x" is locked\. The version before was not touched/)
    assert.ok(!steps(at).includes('compose up'))
  })

  it('says that a person is needed when the old one does not come up either', async () => {
    const at = host({ begin: begin('a') })
    // The machine breaks while the release is watched, and takes every version with it.
    at.health = () => (at.time > 10_000 ? 'unhealthy' : 'healthy')
    const { code, said } = await ask(['release', '--to', NEW], at)
    assert.equal(code, EXIT.stuck)
    assert.match(said, /NOT back after .*A person is needed now/)
  })

  it('does not come when the database no longer fits the version before', async () => {
    const at = host({ begin: begin('a'), health: broken('b') })
    const { code, said } = await ask(['release', '--to', NEW, '--no-way-back'], at)
    assert.equal(code, EXIT.stuck)
    assert.match(said, /does not fit the database any more/)
    assert.ok(!steps(at).includes('start'))
  })
})

describe('rollback', () => {
  const released = async (args = []) => {
    const at = host({ begin: begin('a') })
    assert.equal((await ask(['release', '--to', NEW, ...args], at)).code, EXIT.done)
    at.calls.length = 0
    return at
  }

  it('goes back to what the newest release replaced, without the registry, a signature or a migration', async () => {
    const at = await released()
    const { code, said } = await ask(
      ['rollback'],
      Object.assign(at, { signed: () => false, published: { web: {}, api: {} } }),
    )
    assert.equal(code, EXIT.done, said)
    assert.deepEqual(at.serves(), all('a'))
    assert.ok(!at.calls.some((line) => /^cosign|buildx|pull|compose run/.test(line)))
  })

  it('does not guess what was there two versions ago', async () => {
    const at = await released()
    await ask(['rollback'], at)
    const { code, said } = await ask(['rollback'], at)
    assert.equal(code, EXIT.refused)
    assert.match(said, /not known what api was before this one\. Name a version with --to/)
  })

  it('takes only what the newest release touched, also when that one was cut off in the middle', () => {
    const labels = (at, letter) => ({
      'release.at': at,
      'release.commit': NEW,
      'release.previous': `${OLD} ${ref('web', letter)}`,
      'release.floor': '',
    })
    const { next } = wayBack(
      { web: { ref: 'x', labels: labels('2026-02', 'a') }, api: { ref: 'y', labels: labels('2026-01', 'c') } },
      'now',
    )
    assert.deepEqual(Object.keys(next), ['web'])
    assert.equal(next.web.ref, ref('web', 'a'))
  })

  it('puts one version back after a release that was cut off with two of them running, and so does the release again', async () => {
    const labels = {
      'release.at': '2026-02',
      'release.commit': NEW,
      'release.previous': `${OLD} ${ref('api', 'a')}`,
      'release.floor': '',
    }
    // The new one is listed first, as Docker does with api-10 and api-9.
    const cutOff = () =>
      host({
        begin: [
          ['web', ref('web', 'a')],
          ['api', ref('api', 'b'), labels],
          ['api', ref('api', 'a')],
          ['worker', ref('api', 'a')],
        ],
      })
    const back = cutOff()
    assert.equal((await ask(['rollback'], back)).code, EXIT.done)
    assert.deepEqual([back.serves(), back.containers.length], [all('a'), 3])

    const again = cutOff()
    const { code, said } = await ask(['release', '--to', NEW], again)
    assert.equal(code, EXIT.done, said)
    assert.match(said, /api: an older version serves beside this one, and goes/)
    assert.deepEqual([again.serves(), again.containers.length], [all('b'), 3])
    assert.equal((await ask(['rollback'], again)).code, EXIT.done)
    assert.deepEqual(again.serves(), all('a'), 'it still knows what was there before')
  })

  it('does not go a version too far when the release was cut off before it served, and wakes nothing of it later', async () => {
    const cutOff = async (reached, floor = '') => {
      const at = await released()
      const labels = {
        'release.at': '2026-12',
        'release.commit': OLDER,
        'release.previous': `${NEW} ${ref('api', 'b')}`,
        'release.floor': floor,
      }
      for (const service of ['api', 'worker'])
        at.containers.push({
          id: `${service}-new`,
          service,
          image: ref('api', 'c'),
          labels,
          restarts: 0,
          status: reached.includes(service) ? 'running' : 'created',
        })
      return at
    }
    for (const reached of [[], ['worker']]) {
      const at = await cutOff(reached)
      const { code, said } = await ask(['rollback'], at)
      assert.deepEqual([code, at.serves(), at.containers.length], [EXIT.done, all('b'), 3], said)
    }
    assert.match((await ask(['rehearse'], await cutOff([]))).said, /cut off before it served. End it first/)
    assert.match((await ask(['rollback'], await cutOff([], OLDER))).said, /took something out of the database/)
  })

  it('refuses after a release that took something out of the database, and later past it', async () => {
    const at = await released(['--no-way-back'])
    assert.match(
      (await ask(['rollback'], at)).said,
      /there is no way back: the newest release took something out of the database/,
    )
    const past = await ask(['rollback', '--to', OLD], Object.assign(at, { isAncestor: false }))
    assert.equal(past.code, EXIT.refused)
    assert.match(past.said, /no way back to aaaaaaa: bbbbbbb took something out/)
    assert.equal(
      (await ask(['release', '--to', OLD], at)).code,
      EXIT.refused,
      'and not by releasing the old commit again',
    )
    assert.deepEqual(at.serves(), all('b'))
  })

  it('goes to an older version by name, checked like a release and without its migration', async () => {
    const at = await released()
    assert.equal((await ask(['rollback', '--to', OLD], at)).code, EXIT.done)
    assert.deepEqual(at.serves(), all('a'))
    assert.ok(
      at.calls.some((line) => line.startsWith('cosign')) && !at.calls.some((line) => line.includes('compose run')),
    )
  })

  it('refuses where no release was made with it', async () => {
    assert.match(
      (await ask(['rollback'], host({ begin: begin('a') }))).said,
      /no release was made here with this script/,
    )
  })
})

describe('the rehearsal', () => {
  const released = async (state) => {
    const at = host({ begin: begin('a') })
    await ask(['release', '--to', NEW], at)
    return Object.assign(at, state)
  }

  it('goes back and forward again, says how long it took, and leaves everything as it was', async () => {
    const at = await released()
    const before = at.containers.map(({ service, image, labels }) => ({ service, image, labels }))
    const { code, said } = await ask(['rehearse'], at)
    assert.equal(code, EXIT.done, said)
    assert.match(said, /the version before serves, after .* \(300 s are allowed\)/)
    const byName = (list) => list.toSorted((a, b) => (a.service < b.service ? -1 : 1))
    assert.deepEqual(
      byName(at.containers.map(({ service, image, labels }) => ({ service, image, labels }))),
      byName(before),
    )
  })

  it('finds out that the way back is broken, with the newest version still serving', async () => {
    const at = await released({ health: broken('a') })
    const { code, said } = await ask(['rehearse'], at)
    assert.equal(code, EXIT.back)
    assert.match(said, /the way back does NOT work/)
    assert.deepEqual(at.serves(), all('b'))
  })

  it('calls a person when the newest version does not come up again', async () => {
    const at = await released()
    at.composeFails = ({ api }) => api.image === ref('api', 'b')
    const { code, said } = await ask(['rehearse'], at)
    assert.equal(code, EXIT.stuck)
    assert.match(said, /did not come up again: Compose could not start it/)
    assert.deepEqual(at.serves(), all('a'), 'somebody serves all the same')
  })
})

describe('wrong use', () => {
  it('is refused before Docker is asked', async () => {
    const wrong = [
      [],
      ['deploy'],
      ['release'],
      ['release', '--to'],
      ['rehearse', '--to', NEW],
      ['release', '--local'],
      ['release', '--to', NEW, '--local', '--image', `web=${digest('a')}`],
      ['release', '--local', '--image', 'web=shop-web:latest'],
      ['release', '--force', '--to', NEW],
    ]
    for (const args of wrong) {
      const at = host()
      assert.equal((await ask(args, at)).code, EXIT.usage, args.join(' '))
      assert.deepEqual(at.calls, [])
    }
  })
})
