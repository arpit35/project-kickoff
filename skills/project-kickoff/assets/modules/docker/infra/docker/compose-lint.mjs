// Holds the local stack to the rules that keep it safe to run on a laptop and possible to run twice. It reads the
// model that Docker Compose resolves for every profile, with the values of the example files and never your own .env,
// so that a private setting cannot hide a finding.
//
//   ports     each published port is bound to 127.0.0.1 (anything else is open to the whole network you are on), and
//             comes from a variable, so that a second stack can move it. No `network_mode: host`
//   names     no fixed container, volume or network name: the project name keeps two stacks apart
//   images    a pulled image has a digest, and so has everything that the Dockerfile of a built one pulls. One that is
//             built on Node or Python has the version that the project pins (.nvmrc, .python-version), or what is tested is
//             not what is delivered
//   memory    each service has a limit, with no swap on top (mem_limit = memswap_limit). Without one, a single service
//             can fill Docker's virtual machine, and then every container on it slows down or dies
//   health    each service that keeps running has a health check, or a `lint.no-healthcheck` label with the reason
//   secrets   no password, token or key in the Compose files, not even as a default: the value comes from .env
//   env       each variable the Compose files read is in an example file
//
// It needs git and nothing of the other modules.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { basename, isAbsolute, join } from 'node:path'

import { examplesOf, isMain, PLACEHOLDER, ROOT } from './common.mjs'

const HELP = `
node infra/docker/compose-lint.mjs                   checks the stack and what it includes (needs Docker Compose)
node infra/docker/compose-lint.mjs --model <file>    checks a saved 'docker compose config --format json'

Exit 0 when nothing is found, 1 when something is, 2 for wrong use.
`

/** The names under which Docker Compose looks for the stack in the repository's root. */
const STACK = ['compose.yaml', 'compose.yml', 'docker-compose.yaml', 'docker-compose.yml']
const COMPOSE_FILE = /^(docker-)?compose([._-][\w.-]+)?\.ya?ml$/i
const SECRET_NAME = /(?:PASSWORD|PASSWD|SECRET|TOKEN|PRIVATE_KEY|SECRET_KEY|SECRET_ACCESS_KEY|API_KEY|CREDENTIALS)$/i
const DIGEST = /@sha256:[0-9a-f]{64}$/
/** What Compose gives its files by itself. */
const COMPOSE_OWN = /^COMPOSE_/

/** A mistake in how the script was called: one line on stderr, exit code 2. */
class UsageError extends Error {}

/** The variables that Compose files read: Map of name → default, or null when there is none. */
export function variablesOf(texts) {
  const found = new Map()
  for (const text of texts) {
    const code = text.replace(/^\s*#.*$/gm, '').replaceAll('$$', '')
    for (const [, name, fallback] of code.matchAll(/\$\{([A-Za-z_]\w*)(?::?-([^}]*))?/g)) {
      if (!found.get(name)) found.set(name, fallback ?? null)
    }
  }
  return found
}

const hostPorts = (names) => new Set([...names].filter((name) => name.endsWith('_HOST_PORT')))

/**
 * The variables that move a published port: every one that stands for the machine's port in a `ports:` entry, and
 * each *_HOST_PORT, wherever it is written.
 */
export function portNames(texts) {
  const found = hostPorts(variablesOf(texts).keys())
  for (const text of texts) {
    // `<NAME>` for a variable, so that the colons and commas of its default do not count.
    const code = text.replace(/(^|[ \t])#.*$/gm, '$1').replace(/\$\{([A-Za-z_]\w*)[^}]*\}/g, '<$1>')
    const entries =
      /^([ \t]*)(?:.*?[\s{,])?ports:[ \t]*(?:!\w+[ \t]*)?(?:\[([^\]]*)\]|\r?\n((?:\1(?:[ \t]+\S|- ).*(?:\r?\n|$)|[ \t]*\r?\n)*))/gm
    for (const [, , list, block] of code.matchAll(entries)) {
      for (const line of list === undefined ? block.split('\n') : list.split(',')) {
        const entry = line.replace(/^\s*-?\s*/, '')
        const published = /\bpublished:\s*([^,}]*)/.exec(entry)?.[1]
        // The short form is [address:]port:port in the container; in the long one every line has a key.
        const host = published ?? (/^\w+:\s/.test(entry) ? '' : (entry.split(':').at(-2) ?? ''))
        for (const [, name] of host.matchAll(/<(\w+)>/g)) found.add(name)
      }
    }
  }
  return found
}

/** The names an example file documents, whether they are set or commented out (`# NAME=value`). */
export const documentedIn = (text) =>
  new Set([...text.matchAll(/^[ \t]*(?:#[ \t]*)?([A-Z][A-Z0-9_]*)=/gm)].map((m) => m[1]))

/** A password inside a URL, `scheme://user:password@host`. */
const passwordIn = (value) => /^[a-z][a-z0-9+.-]*:\/\/[^:/@\s]*:([^@/\s]+)@/i.exec(value)?.[1]

/** A password behind an option, `--db-password=x` or `--requirepass x`; a variable or a path is none. */
const passwordOption = (text) =>
  /(?:^|\s)--?[\w-]*(?:pass|password|passwd|secret|token|api-?key)(?:=|\s+)(?!["']?[$/-])(\S+)/i.exec(text)?.[1]

function secretIn(name, value) {
  if (value === null || value === undefined || value === '') return false
  const text = String(value)
  if (text.includes(PLACEHOLDER)) return false
  return SECRET_NAME.test(name) || passwordIn(text) !== undefined
}

/** What a Dockerfile pulls without a digest: its bases, what it copies or mounts from, and its `# syntax=`. */
export function unpinnedIn(text) {
  const found = []
  const args = new Map()
  const stages = new Set(['scratch'])
  const look = (ref) => {
    const image = ref.replace(
      /\$\{?(\w+)(?::?-([^}]*))?\}?/g,
      (whole, name, fallback) => args.get(name) ?? fallback ?? whole,
    )
    if (!stages.has(image.toLowerCase()) && !/^\d+$/.test(image) && !DIGEST.test(image)) found.push(image)
  }
  const syntax = /^#\s*syntax\s*=\s*(\S+)/i.exec(text)
  if (syntax) look(syntax[1])
  const lines = text
    .replace(/^\s*#.*$/gm, '')
    .replace(/\\[ \t]*\r?\n(\s*\n)*/g, ' ')
    .split(/\r?\n/)
  for (const line of lines) {
    const [, word = '', rest = ''] = /^\s*(\w+)\s+(.*)$/.exec(line) ?? []
    const instruction = word.toUpperCase()
    if (instruction === 'ARG')
      for (const [, name, value] of rest.matchAll(/(\w+)=(\S+)/g)) args.set(name, value.replace(/^["']|["']$/g, ''))
    else if (instruction === 'FROM') {
      const [image, , stage] = rest
        .trim()
        .split(/\s+/)
        .filter((part) => !part.startsWith('--'))
      look(image)
      if (stage) stages.add(stage.toLowerCase())
    } else for (const [, source] of line.matchAll(/--(?:from=|mount=\S*?\bfrom=)([^\s,]+)/g)) look(source)
  }
  return found
}

/**
 * The runtimes that images are built on, and the file that pins each. nvm looks in the folders above too; uv looks in the
 * folder of the project that it runs and in none above it, so there a pin in the root is read by nobody.
 */
const RUNTIMES = [
  { name: 'Node', image: 'node', file: '.nvmrc' },
  { name: 'Python', image: 'python', file: '.python-version', inFolder: 'uv' },
]

/** The versions of the official image `name` (node, python) that a Dockerfile starts from. */
export const versionsIn = (text, name) =>
  [
    ...text.matchAll(new RegExp(`^\\s*(?:FROM\\s.*?|ARG\\s+\\w+=["']?)\\b(?:library/)?${name}:(\\d[\\d.]*)`, 'gim')),
  ].map(([, version]) => version)

/** What is wrong with the runtimes of an image, a line each. A pin may name the major version alone. */
export function wrongRuntimes(root, text) {
  const folder = /^\s*ARG\s+APP_DIR=["']?([^"'\s]+)/im.exec(text)?.[1]
  return RUNTIMES.flatMap(({ name, image, file, inFolder }) => {
    const versions = versionsIn(text, image)
    const own = folder && `${folder}/${file}`
    const path = (inFolder ? [own, file] : [file, own]).find((one) => one && existsSync(join(root, one)))
    if (!versions.length || !path) return []
    if (inFolder && own && path !== own)
      return [`${file} is in the root, and ${inFolder} looks for it in ${folder} alone: put it there`]
    const pinned = /^\s*v?(\d[\d.]*)\s*$/m.exec(readFileSync(join(root, path), 'utf8'))?.[1]
    return versions
      .filter((version) => pinned && !`${version}.`.startsWith(`${pinned}.`))
      .map((version) => `is built on ${name} ${version}, but ${path} says ${pinned}`)
  })
}

/**
 * Every finding in a resolved model: `[{ rule, where, message }]`. `variables`, `moving` and `documented` come from the
 * functions above, `readDockerfile(path)` returns the text of a built service's Dockerfile, `runtimesOf(text)` what is
 * wrong with the Node and the Python that it is built on. What is not given is not checked.
 */
export function lintModel(model, { variables, moving, documented, readDockerfile, runtimesOf } = {}) {
  const findings = []
  const add = (rule, where, message) => findings.push({ rule, where, message })

  const movers = moving ?? hostPorts(variables?.keys() ?? [])
  const movable = new Set()
  for (const [name, fallback] of variables ?? []) {
    if (documented && !COMPOSE_OWN.test(name) && !documented.has(name)) {
      add('env', name, `is read by a Compose file but is not in .env.example`)
    }
    if (secretIn(name, fallback)) {
      add(
        'secrets',
        name,
        `has a default in a Compose file; write \${${name}:?…} and ${PLACEHOLDER} in the example file`,
      )
    }
    if (!movers.has(name) || !fallback) continue
    if (movable.has(fallback)) add('ports', name, `has the default ${fallback}, which another variable has too`)
    movable.add(fallback)
  }

  for (const [name, service] of Object.entries(model.services ?? {})) {
    if (service.container_name) add('names', name, 'has a container_name, so it can run only once on a machine')
    if (service.network_mode === 'host')
      add('ports', name, 'uses the network of the machine itself, so each of its ports is open')
    for (const port of service.ports ?? []) {
      const where = `${port.published || 'a random port'} to ${port.target}`
      if (port.host_ip !== '127.0.0.1') add('ports', name, `${where} is open on ${port.host_ip || 'every interface'}`)
      if (variables && !movable.has(String(port.published))) {
        add('ports', name, `${where} is not the default of a variable, so nothing can move it`)
      }
    }
    if (service.build) {
      const { context, dockerfile = 'Dockerfile', dockerfile_inline: inline } = service.build
      const text = inline ?? readDockerfile?.(isAbsolute(dockerfile) ? dockerfile : join(context, dockerfile))
      for (const image of text ? unpinnedIn(text) : [])
        add('images', name, `is built from ${image}, which has no digest`)
      for (const wrong of (text && runtimesOf?.(text)) || []) add('images', name, wrong)
    } else if (!DIGEST.test(service.image ?? '')) add('images', name, `${service.image ?? 'no image'} has no digest`)

    const limit = service.mem_limit ?? service.deploy?.resources?.limits?.memory
    if (!limit) add('memory', name, 'has no memory limit')
    else if (String(service.memswap_limit) !== String(limit)) {
      add('memory', name, 'has a memswap_limit that differs from its mem_limit, so it can swap')
    }
    const reason = service.labels?.['lint.no-healthcheck']
    if (service.restart !== 'no' && !service.healthcheck && !reason) {
      add('health', name, 'keeps running and has no health check')
    }
    for (const [key, value] of Object.entries({ ...service.environment, ...service.build?.args })) {
      if (secretIn(key, value)) add('secrets', name, `${key} is written in a Compose file; take it from .env`)
    }
    for (const key of ['command', 'entrypoint']) {
      const words = [service[key] ?? []].flat()
      const secret = [
        ...words.flatMap((word) => word.split(/\s+/)).map(passwordIn),
        passwordOption(words.join(' ')),
      ].find(Boolean)
      if (secret && !secret.includes(PLACEHOLDER))
        add('secrets', name, `its ${key} holds a password; hand it over as a variable from .env`)
    }
  }
  for (const kind of ['volumes', 'networks']) {
    for (const [name, item] of Object.entries(model[kind] ?? {})) {
      if (item?.name && !item.external && !item.name.startsWith(`${model.name}_`)) {
        add('names', `${kind} ${name}`, `is always called ${item.name}, so two stacks would share it`)
      }
    }
  }
  return findings
}

/** The model of every profile, with the example files' values and nothing from the caller's own settings. */
function resolve(root) {
  const env = { COMPOSE_DISABLE_ENV_FILE: '1' }
  // What the docker program itself needs to run on each system.
  const needed =
    /^(PATH|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|SYSTEMROOT|TEMP|TMP|PROGRAMDATA|PROGRAMFILES|DOCKER_.*)$/i
  for (const [key, value] of Object.entries(process.env)) if (needed.test(key)) env[key] = value
  const files = examplesOf(root).flatMap((file) => ['--env-file', file])
  const args = ['compose', ...files, '--profile', '*', 'config', '--format', 'json']
  const { status, stdout, stderr, error } = spawnSync('docker', args, {
    cwd: root,
    env,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  })
  if (error?.code === 'ENOENT') throw new UsageError('docker is not installed; use --model <file>')
  if (error || status !== 0)
    throw new UsageError(`docker compose config failed: ${String(error?.message ?? stderr).trim()}`)
  return stdout
}

/** The Compose files of the repository, new ones too, but not what git ignores. */
function composeFiles(root) {
  const args = ['ls-files', '-z', '--cached', '--others', '--exclude-standard']
  const { status, stdout } = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
  })
  if (status !== 0) throw new UsageError('git cannot list the files: is this a repository?')
  return [...new Set(stdout.split('\0'))].filter(
    (path) => COMPOSE_FILE.test(basename(path)) && existsSync(join(root, path)),
  )
}

function check(argv, root) {
  if (argv.length && (argv[0] !== '--model' || argv.length !== 2)) throw new UsageError('see --help')
  const stack = composeFiles(root)
  if (!STACK.some((name) => existsSync(join(root, name)))) {
    if (stack.length) throw new UsageError(`the stack belongs into the root, but it is in ${stack.join(', ')}`)
    console.log('compose-lint: there is no Compose file yet')
    return 0
  }
  let model
  try {
    model = JSON.parse(argv[1] ? readFileSync(argv[1], 'utf8') : resolve(root))
  } catch (error) {
    if (error instanceof UsageError) throw error
    throw new UsageError(`cannot read the model: ${error.message}`)
  }
  const read = (path) => readFileSync(path, 'utf8')
  const texts = stack.map((path) => read(join(root, path)))
  const findings = lintModel(model, {
    variables: variablesOf(texts),
    moving: portNames(texts),
    documented: new Set(examplesOf(root).flatMap((file) => [...documentedIn(read(file))])),
    readDockerfile: (path) => (existsSync(path) ? read(path) : null),
    runtimesOf: (text) => wrongRuntimes(root, text),
  })
  for (const { rule, where, message } of findings) console.error(`compose-lint [${rule}] ${where}: ${message}`)
  const count = Object.keys(model.services ?? {}).length
  console.log(`compose-lint: ${count} services, ${findings.length ? `${findings.length} findings` : 'nothing found'}`)
  return findings.length ? 1 : 0
}

export function main(argv, root = ROOT) {
  try {
    return check(argv, root)
  } catch (error) {
    if (!(error instanceof UsageError)) throw error
    console.error(`compose-lint: ${error.message}`)
    return 2
  }
}

if (isMain(import.meta.url)) {
  const args = process.argv.slice(2)
  if (args.includes('--help') || args.includes('-h')) console.log(HELP.trim())
  else process.exitCode = main(args)
}
