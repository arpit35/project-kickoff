// Which images a release is made of, and whether they may go anywhere: step 1 of release.mjs. The commit says which digest
// each image has in the registry, and the signature says whether CI built it. One that is missing, older than its files
// or signed by nobody of ours is refused, before anything has changed.
import { existsSync } from 'node:fs'
import { join } from 'node:path'

import { lastLine, linesOf, readSettings, Refusal, SETTINGS, wrongUse } from './common.mjs'

/** Each of them can stand under images.release in docker.ci.json. */
const DEFAULTS = {
  compose: 'compose.yaml',
  branch: 'main',
  url: null,
  readySeconds: 180,
  watchSeconds: 120,
  backSeconds: 300,
}
const LOCAL_STACK = 'compose.yaml'

/** Whether an image is named by what cannot move: its digest, or its id on this machine. */
export const isFixed = (ref) => /^([^\s@]+@)?sha256:[0-9a-f]{64}$/.test(ref ?? '')
/** Whether an image is named by its digest in a registry, and not by its id on this machine. */
export const isPublished = (ref) => isFixed(ref) && ref.includes('@')

/** The settings of docker.ci.json with what git and GitHub know: which images, where they are, who signs them. */
export function settingsAt(root, { run, env }) {
  const { images = {} } = readSettings(root)
  const list = (images.list ?? []).filter(({ exists }) => existsSync(join(root, exists)))
  if (!list.length) throw wrongUse(`${SETTINGS} names no image whose code is here`)
  const own = { ...DEFAULTS, ...images.release }
  const remote = run('git', ['remote', 'get-url', 'origin'], { cwd: root }).out.trim()
  const repository =
    own.repository ?? env.GITHUB_REPOSITORY ?? /[:/]([^:/]+\/[^/]+?)(?:\.git)?$/.exec(remote)?.[1] ?? null
  const workflow = {
    identity: `https://github.com/${repository}/.github/workflows/images.yml@refs/heads/${own.branch}`,
    issuer: 'https://token.actions.githubusercontent.com',
  }
  return {
    ...own,
    signer: own.signer ?? workflow,
    base: repository && `${images.registry}/${repository.toLowerCase()}`,
    images: list.map((image) => ({
      ...image,
      services: image.services ?? [image.name],
      files: [...image.changes, image.dockerfile, ...(images.changes ?? [])],
    })),
  }
}

/** Git's patterns know no {a,b}, and leave out with a sign of their own. */
const pathspecs = (glob) => {
  const [, before, choice, after] = /^(.*?)\{([^{}]*)\}(.*)$/.exec(glob) ?? []
  if (choice !== undefined) return choice.split(',').flatMap((one) => pathspecs(`${before}${one}${after}`))
  return [glob.startsWith('!') ? `:(exclude,glob)${glob.slice(1)}` : `:(glob)${glob}`]
}

/**
 * The digest of each image at a commit: `{ refs: { name: ref }, problems }`. CI builds an image only when one of its
 * files changed, so it is the newest one published at that commit or before it. When its files changed since then, CI is
 * not ready or was red, and taking the older image would release old code without a word.
 */
export function resolveImages({ commit, images, base, digestOf, git }) {
  const commits = linesOf(git(['rev-list', '--first-parent', '--max-count=200', commit]))
  const refs = {}
  const problems = []
  for (const { name, files } of images) {
    let digest = null
    const at = commits.find((each) => (digest = digestOf(`${base}-${name}:sha-${each}`)) !== null)
    if (!at) {
      problems.push(`${name}: no image was published for this commit or the ${commits.length - 1} before it`)
      continue
    }
    const changed =
      at === commits[0] ? [] : linesOf(git(['diff', '--name-only', at, commit, '--', ...files.flatMap(pathspecs)]))
    if (changed.length)
      problems.push(
        `${name}: ${changed[0]} changed after its newest image (${at.slice(0, 7)}). Has CI finished for this commit, and was it green?`,
      )
    else refs[name] = `${base}-${name}@${digest}`
  }
  return { refs, problems }
}

/** The digest behind a tag in the registry, or null when there is no such tag. */
const digestIn = (run) => (ref) => {
  const { ok, out, err } = run('docker', ['buildx', 'imagetools', 'inspect', ref, '--format', '{{json .Manifest}}'])
  if (ok) return JSON.parse(out).digest
  if (/not found|manifest unknown|no such manifest/i.test(err)) return null
  throw new Refusal(`the registry did not answer for ${ref}: ${lastLine(err)}`)
}

/**
 * Why an image may not be released, or null when it carries our signature. cosign's yes is read again: the signature has
 * to be for this very digest, and by nobody but our workflow or our key.
 */
export function signatureProblem(ref, { identity, issuer, key }, run) {
  if (!isPublished(ref)) return 'it is not named by a digest in a registry'
  const who = key ? ['--key', key] : ['--certificate-identity', identity, '--certificate-oidc-issuer', issuer]
  const { ok, missing, out, err } = run('cosign', ['verify', ...who, '--output', 'json', ref])
  if (missing) return 'cosign is not installed here, so nobody can say who signed it'
  if (!ok) return `it has no signature of ours (${lastLine(err)})`
  let signatures = []
  try {
    signatures = [JSON.parse(out)].flat()
  } catch {
    // Not readable is not signed.
  }
  if (!signatures.length) return 'cosign named no signature'
  const digest = ref.split('@')[1]
  if (signatures.some((one) => one?.critical?.image?.['docker-manifest-digest'] !== digest))
    return 'a signature is for another digest'
  if (!key && signatures.some(({ optional }) => optional?.Subject && optional.Subject !== identity))
    return 'somebody else signed it'
  return null
}

/** The new version of each image, checked: `{ commit, refs }`. */
export function chosen(options, settings, { run, git, log }) {
  if (options.local) {
    if ((options.compose ?? settings.compose) !== LOCAL_STACK)
      throw wrongUse(`--local is for the local stack (${LOCAL_STACK}): an image that nobody signed goes nowhere else`)
    const unknown = Object.keys(options.images).filter((name) => !settings.images.some((image) => image.name === name))
    if (unknown.length) throw wrongUse(`${SETTINGS} knows no image ${unknown.join(', ')}`)
    return { commit: 'local', refs: options.images }
  }
  if (!settings.base)
    throw wrongUse(`nobody says where the images are: set images.release.repository in ${SETTINGS} to "owner/name"`)
  const commit = git(['rev-parse', '--verify', `${options.to}^{commit}`]).trim()
  const { refs, problems } = resolveImages({
    commit,
    images: settings.images,
    base: settings.base,
    digestOf: digestIn(run),
    git,
  })
  for (const [name, ref] of Object.entries(refs)) {
    const problem = signatureProblem(ref, settings.signer, run)
    if (problem) problems.push(`${name}: ${ref} is refused: ${problem}`)
    else log(`${name}: ${ref} is signed by us`)
  }
  if (options.control) {
    const problem = signatureProblem(options.control, settings.signer, run)
    // The last one is an image that somebody else signed.
    if (!/no signatures? found|no matching (signatures|attestations)/i.test(problem ?? ''))
      problems.push(
        `the check of signatures proves nothing: it said "${problem ?? 'signed by us'}" about ${options.control}, which we never signed`,
      )
    else log(`${options.control}: refused, as it has to be`)
  }
  if (problems.length) throw new Refusal(problems.join('\n'))
  return { commit, refs }
}
