// The audit reports and lockfiles that advisories.mjs reads. Each reader gives findings of one shape:
// `{ package, version, ids, severity, fix, title, kind }`; a report of another form is an error, never "no findings".
import { escapeRegExp } from './globs.mjs'
import { UsageError } from './repo.mjs'

const lower = (text) => (text ? String(text).toLowerCase() : null)
const pythonName = (name) => String(name).toLowerCase().replace(/[-_.]+/g, '-')

function need(condition, what) {
  if (!condition) throw new UsageError(`this is not the report of ${what}`)
}

/** `pnpm audit --json`: one entry for each advisory, with the versions that were found. */
export function fromPnpm(json) {
  need(json?.advisories && json.metadata, 'pnpm audit --json')
  return Object.values(json.advisories).flatMap((a) =>
    [...new Set((a.findings ?? []).map((f) => f.version))].map((version) => ({
      package: a.module_name, version, ids: [a.github_advisory_id ?? String(a.id)], severity: lower(a.severity),
      fix: a.patched_versions && a.patched_versions !== '<0.0.0' ? a.patched_versions : null, title: a.title ?? '',
    })),
  )
}

/** `npm audit --json`: it names folders, not versions, so the versions come from today's package-lock.json. */
export function fromNpm(json, { lockText } = {}) {
  need(json?.auditReportVersion === 2 && json.vulnerabilities, 'npm audit --json (npm 7 or newer)')
  let packages
  try {
    packages = JSON.parse(lockText ?? '').packages ?? {}
  } catch {
    packages = {}
  }
  const found = []
  for (const [name, v] of Object.entries(json.vulnerabilities)) {
    const advisories = (v.via ?? []).filter((x) => typeof x === 'object')
    const versions = [...new Set((v.nodes ?? []).map((n) => packages[n]?.version ?? null))]
    for (const a of advisories)
      for (const version of versions.length ? versions : [null])
        found.push({
          package: name, version, ids: [/GHSA-[\w-]+/.exec(a.url ?? '')?.[0] ?? String(a.source)],
          severity: lower(a.severity), title: a.title ?? '',
          fix: v.fixAvailable ? (v.fixAvailable.version ?? 'a newer version') : null,
        })
  }
  return found
}

/** `pip-audit --format json`. It gives no severity. */
export function fromPip(json) {
  need(Array.isArray(json?.dependencies), 'pip-audit --format json')
  return json.dependencies.flatMap((d) =>
    (d.vulns ?? []).map((v) => ({
      package: pythonName(d.name), version: d.version, ids: [v.id, ...(v.aliases ?? [])], severity: null,
      fix: v.fix_versions?.join(', ') || null, title: String(v.description ?? '').split('\n')[0].slice(0, 160),
    })),
  )
}

/** `uv audit --output-format json`. The same advisory comes under several ids; it is told once. No severity. */
export function fromUv(json) {
  need(Array.isArray(json?.vulnerabilities) && json.summary, 'uv audit --output-format json')
  const found = []
  for (const v of json.vulnerabilities) {
    const ids = [v.id, ...(v.aliases ?? [])].filter(Boolean)
    const name = pythonName(v.dependency?.name ?? '?')
    const version = v.dependency?.version ?? null
    const fix = v.fix_versions?.join(', ') || null
    const same = found.find((f) => f.package === name && f.version === version && f.ids.some((id) => ids.includes(id)))
    if (!same) found.push({ package: name, version, ids, severity: null, fix, title: v.summary ?? '' })
    else {
      same.ids = [...new Set([...same.ids, ...ids])]
      same.fix ??= fix
      same.title ||= v.summary ?? ''
    }
  }
  return found
}

/** `trivy … --format json`, of an image or a folder. `kind` is "os" for the system's own packages. */
export function fromTrivy(json) {
  need(json?.SchemaVersion === 2 && Array.isArray(json.Results ?? []), 'trivy --format json')
  return (json.Results ?? []).flatMap((r) =>
    (r.Vulnerabilities ?? []).map((v) => ({
      package: /python|pip|poetry|uv/.test(r.Type ?? '') ? pythonName(v.PkgName) : v.PkgName,
      version: v.InstalledVersion ?? null, ids: [v.VulnerabilityID], severity: lower(v.Severity),
      fix: v.FixedVersion || null, title: v.Title ?? '', kind: r.Class === 'os-pkgs' ? 'os' : 'library',
    })),
  )
}

export const FORMATS = { pnpm: fromPnpm, npm: fromNpm, pip: fromPip, uv: fromUv, trivy: fromTrivy }

function pnpmLock(text) {
  if (!/^lockfileVersion: '?9/m.test(text)) return null
  const sections = [...text.matchAll(/^packages:\r?\n([\s\S]*?)(?=^\S|(?![\s\S]))/gm)].map((m) => m[1]).join('\n')
  return [...sections.matchAll(/^ {2}(['"]?)(\S.*?)\1:(?: \{\})?\r?$/gm)].map((m) => m[2].replace(/\(.*$/, ''))
}
function npmLock(text) {
  const { packages } = JSON.parse(text)
  if (!packages) return null
  const nameOf = (folder, p) => p.name ?? folder.replace(/^.*node_modules\//, '')
  return Object.entries(packages).flatMap(([folder, p]) => (folder ? [`${nameOf(folder, p)}@${p.version}`] : []))
}
/** uv, Poetry and Cargo write one [[package]] block for each package. */
const blockLock = (nameOf) => (text) =>
  text.split(/^\[\[package\]\]\r?$/m).slice(1).flatMap((block) => {
    const value = (key) => new RegExp(`^${key} = "([^"]+)"`, 'm').exec(block)?.[1]
    return value('version') ? [`${nameOf(value('name'))}@${value('version')}`] : []
  })
const requirements = (text) =>
  [...text.matchAll(/^([\w.-]+)(?:\[[^\]]*\])?==([^\s;\\]+)/gm)].map((m) => `${pythonName(m[1])}@${m[2]}`)

const LOCKFILES = [
  [/(?:^|\/)pnpm-lock\.yaml$/, pnpmLock],
  [/(?:^|\/)(?:package-lock|npm-shrinkwrap)\.json$/, npmLock],
  [/(?:^|\/)(?:uv|poetry)\.lock$/, blockLock(pythonName)],
  [/(?:^|\/)Cargo\.lock$/, blockLock((name) => name)],
  [/(?:^|\/)requirements[\w.-]*\.txt$/, requirements],
]

const indentOf = (line) => /^\s*/.exec(line)[0].length

/** Whether a lockfile of any form names a package beside this version: in its line, or in the lines that belong to it. */
function textHolds(lines, name, version) {
  const isName = new RegExp(`(?<![\\w./@-])${escapeRegExp(name)}(?![\\w./-])`, 'i')
  const isVersion = new RegExp(`(?<![\\w.])v?${escapeRegExp(version.replace(/^v/, ''))}(?![\\w.+-])`)
  return lines.some((line, i) => {
    if (!isName.test(line)) return false
    if (isVersion.test(line.replace(isName, ' '))) return true
    for (let j = i + 1; j < lines.length && lines[j].trim(); j++) {
      const belongs = indentOf(lines[j]) > indentOf(line) || (j === i + 1 && /\bversion\b/i.test(lines[j]))
      if (!belongs) return false
      if (isVersion.test(lines[j])) return true
    }
    return false
  })
}

/** Says of a package and a version whether a lockfile holds them. */
export function holderOf(path, text) {
  const known = lockedPackages(path, text)
  if (known) return (name, version) => known.has(`${name}@${version}`)
  const lines = text.split(/\r?\n/)
  return (name, version) => textHolds(lines, name, version)
}

/** Every `name@version` a lockfile holds, or null for a form this does not read. */
export function lockedPackages(path, text) {
  const read = LOCKFILES.find(([name]) => name.test(path))?.[1]
  try {
    const found = read?.(text) ?? null
    return found && new Set(found)
  } catch {
    return null
  }
}
