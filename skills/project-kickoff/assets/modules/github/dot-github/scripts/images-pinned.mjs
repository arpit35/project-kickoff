// Fails when a container image could change under us. Every image in a Compose file, a Dockerfile or a workflow has to
// carry an `@sha256:` digest; the tag stays beside it for people and for Renovate, which moves both. A tag can be
// pushed again, so without the digest what we build and run could change with no change in this repository.
//
// In a Dockerfile it reads the `# syntax=` line (BuildKit pulls it as an image), every `FROM`, and `COPY --from=` or
// `RUN --mount=…from=` when they name an image and not a build stage. In a Compose file, every `image:` that is pulled
// (beside `build:` it is only a name), and every `dockerfile_inline:`. In a workflow, every service and job container,
// and every env value whose name ends in `_IMAGE`: an image that a step runs with `docker run` is declared there, where
// this check and Renovate can see it. What it cannot read fails.
import { existsSync, readFileSync } from 'node:fs'
import { basename, relative } from 'node:path'

import { ROOT, run, slashes, UsageError, walk } from './shared.mjs'
import { isMapping, parseYaml } from './workflow-yaml.mjs'

const HELP = `
node .github/scripts/images-pinned.mjs            checks the repository
node .github/scripts/images-pinned.mjs <file…>    checks these files only

Exit 0 when every image is pinned, 1 when one is not, 2 for wrong use.
`

const DIGEST = /@sha256:[0-9a-f]{64}$/

export const isDockerfile = (name) =>
  !/\.(dockerignore|md)$/i.test(name) &&
  /^(Dockerfile|Containerfile)([.-].+)?$|\.(dockerfile|containerfile)$/i.test(name)
export const isComposeFile = (name) => /^(docker-)?compose([._-][\w.-]+)?\.ya?ml$/i.test(name)
export const isWorkflowFile = (path) => /(^|[\\/])\.github[\\/]workflows[\\/][^\\/]+\.ya?ml$/.test(path)

/** Why an image reference is not pinned, or null when it is. */
export function checkImage(ref) {
  if (/\$\{?\w/.test(ref)) return 'holds an unresolved variable, so what it pulls is unknown'
  return DIGEST.test(ref) ? null : 'has no @sha256 digest'
}

// `${VAR}`, `${VAR:-default}`, `${VAR-default}` and `$VAR`, resolved from `vars` or the default.
const substitute = (value, vars) =>
  value.replace(/\$\{(\w+)(?::?-([^}]*))?\}|\$(\w+)/g, (whole, braced, fallback, bare) => {
    const name = braced ?? bare
    if (vars.has(name)) return vars.get(name)
    return fallback !== undefined ? fallback : whole
  })

// Dockerfile instructions with line continuations joined, each with the line it starts on.
function instructions(text) {
  const out = []
  let current = null
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trimEnd()
    if (current === null) {
      if (!line.trim() || line.trimStart().startsWith('#')) return
      current = { line: i + 1, text: '' }
    } else if (line.trimStart().startsWith('#')) {
      return // comment lines inside a continuation are dropped by the Dockerfile parser too
    }
    const continued = line.endsWith('\\')
    current.text += `${continued ? line.slice(0, -1) : line} `
    if (!continued) {
      out.push({ line: current.line, text: current.text.trim() })
      current = null
    }
  })
  if (current) out.push({ line: current.line, text: current.text.trim() })
  return out
}

const unquote = (v) => v.replace(/^(['"])(.*)\1$/, '$2')

/** Every unpinned image in a Dockerfile, as { line, ref, reason }. */
export function scanDockerfile(text) {
  const findings = []
  const flag = (line, ref) => {
    const reason = checkImage(ref)
    if (reason) findings.push({ line, ref, reason })
  }

  // Parser directives: only at the very top, before any other comment, blank line or instruction.
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const m = /^#\s*(\w+)\s*=\s*(\S+)\s*$/.exec(lines[i])
    if (!m) break
    if (m[1].toLowerCase() === 'syntax') flag(i + 1, m[2])
  }

  const globalArgs = new Map()
  const stages = new Set()
  let seenFrom = false
  for (const { line, text: ins } of instructions(text)) {
    const [keyword, ...rest] = ins.split(/\s+/)
    const kw = keyword.toUpperCase()
    if (kw === 'ARG' && !seenFrom) {
      for (const decl of rest) {
        const eq = decl.indexOf('=')
        if (eq > 0) globalArgs.set(decl.slice(0, eq), unquote(decl.slice(eq + 1)))
      }
    } else if (kw === 'FROM') {
      seenFrom = true
      const args = rest.filter((a) => !a.startsWith('--'))
      const image = substitute(args[0] ?? '', globalArgs)
      if (image.toLowerCase() !== 'scratch' && !stages.has(image.toLowerCase())) flag(line, image)
      // Added after the check: a stage can only be referenced by the instructions after it.
      if (args[1]?.toUpperCase() === 'AS' && args[2]) stages.add(args[2].toLowerCase())
    } else if (kw === 'COPY' || kw === 'ADD' || kw === 'RUN') {
      for (const m of ins.matchAll(/--(?:from=|mount=\S*?\bfrom=)([^\s,]+)/g)) {
        const source = substitute(unquote(m[1]), globalArgs)
        if (/^\d+$/.test(source) || stages.has(source.toLowerCase())) continue
        flag(line, source)
      }
    }
  }
  return findings
}

// Any line holding an `image` key, in block or flow style, with the key quoted or not. A line that
// matches this but not the block-style form cannot be read here, so it fails rather than passing.
const IMAGE_KEY = /^\s*(?:-\s+)?(?:(?:[\w.-]+\s*:\s*)?\{(?:.*[,{])?\s*)?(?:image|"image"|'image')\s*:/
const UNREADABLE = 'cannot be checked in this form: write it in block style, `image: name:tag@sha256:…`'
const UNREADABLE_INLINE = 'cannot be checked in this form: write it as a block, `dockerfile_inline: |`'

const indentOf = (line) => /^ */.exec(line)[0].length

/** The lines of the mapping that line `at` belongs to, below and above it. */
function neighbours(lines, at) {
  const indent = indentOf(lines[at])
  const inside = (line) => /^\s*(#|$)/.test(line) || indentOf(line) >= indent
  let from = at
  let to = at
  while (from > 0 && inside(lines[from - 1])) from--
  while (to < lines.length - 1 && inside(lines[to + 1])) to++
  return lines.slice(from, to + 1).filter((line) => indentOf(line) === indent)
}

/** The lines of the block scalar whose key is on line `at`. */
function blockOf(lines, at) {
  const rest = lines.slice(at + 1)
  const end = rest.findIndex((line) => line.trim() && indentOf(line) <= indentOf(lines[at]))
  return end < 0 ? rest : rest.slice(0, end)
}

/** Every unpinned image in a Compose file, as { line, ref, reason }. */
export function scanCompose(text) {
  const findings = []
  const lines = text.split(/\r?\n/)
  lines.forEach((raw, i) => {
    const inline = /^\s*dockerfile_inline:\s*(.*)$/.exec(raw)
    if (inline) {
      if (!/^[|>]/.test(inline[1])) findings.push({ line: i + 1, ref: raw.trim(), reason: UNREADABLE_INLINE })
      else
        for (const found of scanDockerfile(blockOf(lines, i).join('\n')))
          findings.push({ ...found, line: found.line + i + 1 })
    }
    if (!IMAGE_KEY.test(raw)) return
    const m = /^\s*(?:-\s+)?image:\s*(.+?)\s*$/.exec(raw)
    if (!m) {
      findings.push({ line: i + 1, ref: raw.trim(), reason: UNREADABLE })
      return
    }
    if (neighbours(lines, i).some((line) => /^\s*build:/.test(line))) return
    const value = unquote(m[1].replace(/\s+#.*$/, ''))
    const ref = substitute(value, new Map())
    const reason = checkImage(ref)
    if (reason) findings.push({ line: i + 1, ref, reason })
  })
  return findings
}

/** Every unpinned image of a GitHub Actions workflow, as { line: null, where, ref, reason }. */
export function scanWorkflow(text) {
  const findings = []
  const flag = (where, ref) => {
    const reason = typeof ref === 'string' ? checkImage(ref) : 'is not a plain image reference'
    if (reason) findings.push({ line: null, where, ref: String(ref), reason })
  }
  const envImages = (env, where) => {
    for (const [k, v] of Object.entries(isMapping(env) ? env : {})) {
      if (/_IMAGE$/.test(k)) flag(`${where}.env.${k}`, v)
    }
  }
  let doc
  try {
    doc = parseYaml(text)
  } catch (error) {
    return [{ line: error.line ?? 0, where: '', ref: '', reason: `cannot be read: ${error.message}` }]
  }
  envImages(doc?.env, 'workflow')
  for (const [id, job] of Object.entries(isMapping(doc?.jobs) ? doc.jobs : {})) {
    const at = `jobs.${id}`
    envImages(job?.env, at)
    const container = job?.container
    if (container !== undefined && container !== null) {
      flag(`${at}.container`, isMapping(container) ? container.image : container)
    }
    for (const [name, service] of Object.entries(isMapping(job?.services) ? job.services : {})) {
      flag(`${at}.services.${name}.image`, isMapping(service) ? service.image : service)
    }
    for (const [i, step] of (Array.isArray(job?.steps) ? job.steps : []).entries()) {
      envImages(step?.env, `${at}.steps[${i}]`)
    }
  }
  return findings
}

/** The Dockerfiles, Compose files and workflows under a root. */
export const defaultFiles = (root) =>
  walk(root, (name, path) => isDockerfile(name) || isComposeFile(name) || isWorkflowFile(path))

/** Every unpinned image in one file. */
export function scanFile(file) {
  const text = readFileSync(file, 'utf8')
  if (isWorkflowFile(file)) return scanWorkflow(text)
  return isComposeFile(basename(file)) ? scanCompose(text) : scanDockerfile(text)
}

export function main(argv, root = ROOT) {
  for (const file of argv) if (!existsSync(file)) throw new UsageError(`images-pinned: no such file: ${file}`)
  const files = argv.length ? argv : defaultFiles(root)
  let unpinned = 0
  for (const file of files) {
    for (const { line, where, ref, reason } of scanFile(file)) {
      unpinned += 1
      console.error(`${slashes(relative(root, file))}${line === null ? ` ${where}` : `:${line}`}: ${ref} ${reason}`)
    }
  }
  const verdict = unpinned ? `${unpinned} unpinned` : 'every image pinned by digest'
  console.log(`images-pinned: ${files.length} Dockerfiles, Compose files and workflows, ${verdict}`)
  return unpinned ? 1 : 0
}

run(import.meta.url, HELP, main)
