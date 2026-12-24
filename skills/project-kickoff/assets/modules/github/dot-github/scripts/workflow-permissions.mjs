// Holds every workflow to the least it needs, because a step that is taken over can do whatever its job may do.
//
//   - The workflow's own `permissions` is `{}`, so a job gets only what it declares. A workflow that only runs through
//     `workflow_call` may leave it out: its jobs then have the calling job's token, which is checked at the call.
//   - Every job declares `permissions` (or inherits them, as above). `write-all`, `read-all` and unknown scopes fail.
//   - Every `write` scope is used by the job's steps, or by the jobs of the local workflow it calls (USES below). A
//     scope without a rule there fails until somebody adds one, so each new kind of write is looked at once.
//   - A called workflow's job never asks for more than its caller grants: GitHub refuses to start such a run.
//   - No `pull_request_target`, and no job on `workflow_run` that has rights or secrets and fetches the code or the files
//     of the run before it: both run a stranger's code with this repository's token.
//   - No `secrets: inherit`, `persist-credentials: false` on every checkout, and `timeout-minutes` on every job with
//     steps, so that a job that hangs cannot use up the month's minutes.
//
// What a workflow of another repository does with its rights cannot be seen here. actions-pinned.mjs holds it to a
// commit, and somebody has to read it before that commit is written down.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'

import { ROOT, run, slashes, UsageError } from './shared.mjs'
import { isMapping, parseYaml } from './workflow-yaml.mjs'

const HELP = `
node .github/scripts/workflow-permissions.mjs            checks .github/workflows/
node .github/scripts/workflow-permissions.mjs <file…>    checks these files only

Exit 0 when every workflow passes, 1 when one does not, 2 for wrong use.
`

export const SCOPES = [
  'actions',
  'attestations',
  'checks',
  'contents',
  'deployments',
  'discussions',
  'id-token',
  'issues',
  'models',
  'packages',
  'pages',
  'pull-requests',
  'repository-projects',
  'security-events',
  'statuses',
]

/** How a job's steps show that they use each write scope. */
export const USES = {
  contents:
    /\bgit push\b|\bgh release (?:create|upload|edit|delete)\b|softprops\/action-gh-release/,
  packages:
    /\bdocker push\b|push-by-digest=true|\bpush=true\b|"push":"true"|\bimagetools create\b|\bcosign (?:sign|attest)\b/,
  'id-token':
    /\bcosign (?:sign|attest)\b|actions\/attest[\w-]*@|azure\/login@|aws-actions\/configure-aws-credentials@|google-github-actions\/auth@/,
  issues: /\bgh issue (?:create|comment|edit|close|reopen)\b/,
  'pull-requests': /\bgh pr (?:comment|review|edit|merge|close|create)\b/,
  'security-events': /github\/codeql-action\/(?:upload-sarif|analyze)@/,
  attestations: /actions\/attest[\w-]*@/,
  pages: /actions\/deploy-pages@/,
}

const VALUES = new Set(['read', 'write', 'none'])
const LEVEL = { none: 0, read: 1, write: 2 }

const triggers = (doc) => {
  const on = doc?.on
  if (typeof on === 'string') return [on]
  if (Array.isArray(on)) return on.map(String)
  return isMapping(on) ? Object.keys(on) : []
}

/** True when the workflow can only run as a reusable workflow called by another one. */
export const callOnly = (doc) => {
  const t = triggers(doc)
  return t.length === 1 && t[0] === 'workflow_call'
}

/** The text a job's steps act on (run scripts, action references and their inputs and env). */
export function stepsText(job) {
  const parts = []
  for (const step of Array.isArray(job?.steps) ? job.steps : []) {
    if (!isMapping(step)) continue
    for (const key of ['run', 'uses']) if (typeof step[key] === 'string') parts.push(step[key])
    for (const key of ['with', 'env'])
      if (isMapping(step[key])) parts.push(JSON.stringify(step[key]))
  }
  return parts.join('\n')
}

/** Validate a `permissions` value; returns { scopes: { scope: value }, problems: [string] }. */
export function readPermissions(value) {
  if (value === null || value === undefined) return { scopes: null, problems: [] }
  if (typeof value === 'string') {
    return { scopes: {}, problems: [`permissions: ${value} grants every scope; list each one`] }
  }
  if (!isMapping(value)) return { scopes: {}, problems: ['permissions must be a mapping'] }
  const problems = []
  for (const [scope, v] of Object.entries(value)) {
    if (!SCOPES.includes(scope)) problems.push(`unknown permission scope "${scope}"`)
    if (!VALUES.has(v)) problems.push(`${scope}: "${v}" is not read, write or none`)
  }
  return { scopes: value, problems }
}

/** Whether a job fetches code or files that the run named by the event made, which may be a stranger's. */
function takesForeign(job, text) {
  const steps = (Array.isArray(job.steps) ? job.steps : []).filter(isMapping)
  const checkout = steps.some((step) => /^actions\/checkout@/.test(String(step.uses ?? '')) && /github\.event\./.test(JSON.stringify(step.with ?? '')))
  const byHand = /\bgit (?:checkout|switch|fetch|pull|clone)\b|\bgh pr checkout\b/.test(text) && /github\.event\./.test(text)
  return checkout || byHand || /download-artifact|\bgh run download\b/.test(text)
}

const writes = (scopes) =>
  Object.entries(scopes ?? {})
    .filter(([, v]) => v === 'write')
    .map(([s]) => s)

/**
 * Every finding in one parsed workflow, as { job, message }. `load(ref)` returns the parsed
 * callee of a local `uses: ./.github/workflows/x.yml`, or null when it does not exist.
 */
export function checkWorkflow(doc, load = () => null) {
  const findings = []
  const add = (job, message) => findings.push({ job, message })
  if (!isMapping(doc)) return [{ job: null, message: 'not a workflow (no top-level mapping)' }]

  if (triggers(doc).includes('pull_request_target')) {
    add(null, 'pull_request_target runs untrusted code with a privileged token; use pull_request')
  }
  const inherits = callOnly(doc) && !('permissions' in doc)
  if ('permissions' in doc) {
    const top = readPermissions(doc.permissions)
    for (const p of top.problems) add(null, p)
    if (top.scopes && Object.keys(top.scopes).length) {
      add(null, 'workflow-level permissions must be {}: grant each job its own')
    }
  } else if (!callOnly(doc)) {
    add(null, 'no workflow-level permissions: set `permissions: {}`')
  }

  for (const [id, job] of Object.entries(isMapping(doc.jobs) ? doc.jobs : {})) {
    if (!isMapping(job)) {
      add(id, 'is not a mapping')
      continue
    }
    const { scopes, problems } = readPermissions(job.permissions)
    for (const p of problems) add(id, p)
    if (scopes === null && !inherits) add(id, 'declares no permissions')

    if (job.secrets === 'inherit') add(id, 'secrets: inherit hands every secret to the callee')

    let text = stepsText(job)
    const power = writes(scopes).length > 0 || /\$\{\{[^}]*\bsecrets\./.test(JSON.stringify(job))
    if (triggers(doc).includes('workflow_run') && power && takesForeign(job, text)) {
      add(id, 'takes code or files of the run that started it (workflow_run) and has rights or secrets; split it')
    }
    if (typeof job.uses === 'string' && job.uses.startsWith('./')) {
      const callee = load(job.uses)
      if (!callee) add(id, `calls ${job.uses}, which does not exist or cannot be read`)
      else {
        if (!triggers(callee).includes('workflow_call')) {
          add(id, `calls ${job.uses}, which is not triggered by workflow_call`)
        }
        const calleeJobs = Object.entries(isMapping(callee.jobs) ? callee.jobs : {})
        text = calleeJobs.map(([, j]) => stepsText(j)).join('\n')
        for (const [cid, cjob] of calleeJobs) {
          for (const [scope, want] of Object.entries(
            readPermissions(cjob?.permissions).scopes ?? {},
          )) {
            const has = scopes?.[scope] ?? 'none'
            if ((LEVEL[want] ?? 0) > (LEVEL[has] ?? 0)) {
              add(
                id,
                `${job.uses} job ${cid} asks for ${scope}: ${want}, more than this job grants`,
              )
            }
          }
        }
      }
    } else if (typeof job.uses === 'string') {
      continue
    } else {
      if (job['timeout-minutes'] === undefined) add(id, 'has no timeout-minutes')
      for (const step of Array.isArray(job.steps) ? job.steps : []) {
        if (isMapping(step) && /^actions\/checkout@/.test(String(step.uses ?? ''))) {
          if (String(step.with?.['persist-credentials']) !== 'false') {
            add(id, 'actions/checkout without persist-credentials: false leaves the token on disk')
          }
        }
      }
    }

    for (const scope of writes(scopes)) {
      const rule = USES[scope]
      if (!rule) add(id, `holds ${scope}: write, and no rule in USES says how it is used`)
      else if (!rule.test(text)) add(id, `holds ${scope}: write but nothing in it uses ${scope}`)
    }
  }
  return findings
}

/** Check files and return { scanned, findings: [{ file, job, message }] }. */
export function checkFiles(files, root) {
  const findings = []
  for (const file of files) {
    let doc
    try {
      doc = parseYaml(readFileSync(file, 'utf8'))
    } catch (error) {
      findings.push({ file, job: null, message: `cannot be read: ${error.message}` })
      continue
    }
    const load = (ref) => {
      const path = resolve(root, ref)
      if (!existsSync(path)) return null
      try {
        return parseYaml(readFileSync(path, 'utf8'))
      } catch {
        return null
      }
    }
    for (const f of checkWorkflow(doc, load)) findings.push({ file, ...f })
  }
  return { scanned: files.length, findings }
}

export const workflowFiles = (root) => {
  const dir = join(root, '.github', 'workflows')
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((f) => /\.ya?ml$/.test(f))
    .sort()
    .map((f) => join(dir, f))
}

/** `root` is the repository's root, from which a local `uses: ./…` is found. */
export function main(argv, root = ROOT) {
  for (const file of argv) if (!existsSync(file)) throw new UsageError(`workflow-permissions: no such file: ${file}`)
  const files = argv.length ? argv.map((file) => resolve(file)) : workflowFiles(root)
  const { scanned, findings } = checkFiles(files, root)
  for (const { file, job, message } of findings) {
    console.error(`${slashes(relative(root, file))}${job ? ` job ${job}` : ''}: ${message}`)
  }
  const verdict = findings.length ? `${findings.length} problems` : 'least privilege holds'
  console.log(`workflow-permissions: ${scanned} workflows, ${verdict}`)
  return findings.length ? 1 : 0
}

run(import.meta.url, HELP, main)
