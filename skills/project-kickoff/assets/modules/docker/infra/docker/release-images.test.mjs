// Which images a release is made of, and which it refuses, on the model of a host in release-testing.mjs.
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { isFixed, resolveImages, signatureProblem } from './release-images.mjs'
import { all, ask, begin, digest, host, IDENTITY, NEW, OLDER, ref, repo, steps } from './release-testing.mjs'
import { EXIT } from './release.mjs'

describe('what is refused, before anything has changed', () => {
  const refused = async (state, args = ['release', '--to', NEW], more) => {
    const at = host({ begin: begin('a'), ...state })
    const { code, said } = await ask(args, at, more)
    assert.equal(code, EXIT.refused, said)
    assert.match(said, /refused; nothing has changed/)
    assert.deepEqual([steps(at).filter((step) => step !== 'pull'), at.serves()], [[], all('a')])
    return said
  }

  it('an image without our signature, also when only one of them has none', async () => {
    assert.match(
      await refused({ signed: (image) => !image.includes('api') }),
      /api: .* is refused: it has no signature of ours/,
    )
    assert.match(await refused({ cosign: 'missing' }), /cosign is not installed here/)
  })

  it('a commit whose images CI has not published yet, although older ones are there', async () => {
    const published = { web: { [NEW]: 'b' }, api: { [OLDER]: 'c' } }
    assert.match(
      await refused({ published, diff: 'api/main.py\n' }),
      /api: api\/main\.py changed after its newest image \(ccccccc\)\. Has CI finished/,
    )
    assert.match(await refused({ published: { web: {}, api: {} } }), /web: no image was published/)
  })

  it('an image that cannot be fetched', async () => {
    const at = host({ begin: begin('a') })
    const run = (program, args, options) =>
      args[0] === 'pull' ? { ok: false, out: '', err: 'denied' } : at.run(program, args, options)
    const { code, said } = await ask(['release', '--to', NEW], { ...at, run })
    assert.deepEqual([code, at.serves()], [EXIT.refused, all('a')])
    assert.match(said, /cannot be had on this machine: denied/)
  })

  it('a check of signatures that would let anything pass', async () => {
    const control = `docker.io/library/postgres:18@${digest('d')}`
    assert.match(
      await refused({}, ['check', '--to', NEW, '--control', control]),
      /proves nothing: it said "signed by us"/,
    )
    const at = host({ begin: begin('a'), signed: (image) => image !== control })
    for (const refusal of [
      'Error: no signatures found',
      'Error: no matching attestations: failed to verify signature',
    ]) {
      assert.equal(
        (await ask(['check', '--to', NEW, '--control', control], Object.assign(at, { refusal }))).code,
        EXIT.done,
      )
    }
    assert.match(
      (
        await ask(
          ['check', '--to', NEW, '--control', control],
          Object.assign(at, { refusal: 'Error: no route to host' }),
        )
      ).said,
      /proves nothing: it said ".*no route to host/,
    )
  })

  it('an image of this machine anywhere but on the local stack', async () => {
    const args = ['release', '--local', '--image', `web=${digest('e')}`]
    assert.equal((await ask([...args, '--compose', 'live.yaml'], host())).code, EXIT.usage)
    assert.equal((await ask(args, host(), { root: repo({ compose: 'live.yaml' }) })).code, EXIT.usage)
    const at = host({ begin: begin('a') })
    assert.equal((await ask(args, at)).code, EXIT.done)
    assert.deepEqual(at.serves().web, [digest('e')])
  })
})

describe('the choice of the images', () => {
  it('knows what cannot move: a digest, and an id on this machine', () => {
    assert.ok(
      isFixed(ref('web', 'a')) &&
        isFixed(digest('a')) &&
        !isFixed('ghcr.io/anna/shop-web:main') &&
        !isFixed('') &&
        !isFixed(undefined),
    )
  })

  it('takes the image of an earlier commit when none of its files changed since', () => {
    const asked = []
    const { refs, problems } = resolveImages({
      commit: NEW,
      base: 'ghcr.io/anna/shop',
      images: [{ name: 'web', files: ['web/**', '{a,b}/x', '!web/docs/**'] }],
      digestOf: (tag) => (tag.endsWith(OLDER) ? digest('c') : null),
      git: (args) => (asked.push(args), args[0] === 'rev-list' ? `${NEW}\n${OLDER}\n` : ''),
    })
    assert.deepEqual([refs, problems], [{ web: ref('web', 'c') }, []])
    assert.deepEqual(asked[1], [
      'diff',
      '--name-only',
      OLDER,
      NEW,
      '--',
      ':(glob)web/**',
      ':(glob)a/x',
      ':(glob)b/x',
      ':(exclude,glob)web/docs/**',
    ])
  })

  it('believes a signature only for this digest and by our workflow, or by our own key', () => {
    const signer = { identity: IDENTITY, issuer: 'https://token.actions.githubusercontent.com' }
    const cosign = (letter, Subject) => () => ({
      ok: true,
      out: JSON.stringify([
        { critical: { image: { 'docker-manifest-digest': digest(letter) } }, optional: { Subject } },
      ]),
    })
    assert.equal(signatureProblem(ref('web', 'a'), signer, cosign('a', IDENTITY)), null)
    assert.match(signatureProblem(ref('web', 'a'), signer, cosign('b', IDENTITY)), /another digest/)
    assert.match(
      signatureProblem(ref('web', 'a'), signer, cosign('a', IDENTITY.replace('Anna', 'Eve'))),
      /somebody else/,
    )
    assert.match(
      signatureProblem(ref('web', 'a'), signer, () => ({ ok: true, out: '' })),
      /named no signature/,
    )
    assert.match(
      signatureProblem('ghcr.io/anna/shop-web:main', signer, () => assert.fail('asked about a tag')),
      /not named by a digest/,
    )
    signatureProblem(
      ref('web', 'a'),
      { key: 'cosign.pub' },
      (_, args) => (assert.deepEqual(args.slice(0, 3), ['verify', '--key', 'cosign.pub']), { ok: false, err: '' }),
    )
  })
})
