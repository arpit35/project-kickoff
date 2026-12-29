// For the tests of these tools only: a small git repository of its own in the system's temporary folder, with a copy of
// the tools and a stand-in for every program, so that no test touches the real repository or starts a real suite.
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { SHORT_WAITS } from './short-waits.mjs'

const TOOLS = fileURLToPath(new URL('..', import.meta.url))

/** The stand-in: notes how it was called, then does what `.fake/<name>.json` says. What it leaves behind ends by itself, also when its test was killed. */
const FAKE = `import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
const at = (name) => new URL('.fake/' + name, import.meta.url)
const [name, ...args] = process.argv.slice(2)
mkdirSync(at(''), { recursive: true })
const calls = existsSync(at('calls')) ? readFileSync(at('calls'), 'utf8').split('\\n').filter((l) => l.startsWith('{"name":"' + name + '"')).length : 0
appendFileSync(at('calls'), JSON.stringify({ name, args, cwd: process.cwd(), port: process.env.WEB_PORT, compose: process.env.COMPOSE_PROJECT_NAME, python: process.env.PYTHONOPTIMIZE, utf8: process.env.PYTHONUTF8, shortWaits: process.env.SHORT_WAITS, reached: process.env.REACHED && JSON.parse(readFileSync(process.env.REACHED, 'utf8')) }) + '\\n')
const does = existsSync(at(name + '.json')) ? JSON.parse(readFileSync(at(name + '.json'), 'utf8')) : {}
if (does.write) writeFileSync(new URL(does.write, import.meta.url), String(Math.random()))
if (does.stays) { const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { stdio: 'inherit', detached: does.stays === 'alone' || process.platform === 'win32' }); writeFileSync(at('child'), String(c.pid)) }
if (does.child) { const c = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { stdio: 'ignore', detached: true }); writeFileSync(at('child'), String(c.pid)) }
const report = args.find((a) => a.startsWith('--report='))?.slice(9)
const bad = (does.fail ?? []).filter((f) => args.some((a) => a.replaceAll('\\\\', '').endsWith(f)) || does.always)
if (report) writeFileSync(report, does.cases ? '<testsuites><testsuite name="s">' + does.cases + '</testsuite></testsuites>' : '<testsuites><testsuite name="s">' + bad.map((f) => '<testcase classname="' + f + '" name="it works"><failure message="boom in ' + f + '"/></testcase>').join('') + (does.none ? '<testcase classname="ok" name="other"><skipped/></testcase>' : '<testcase classname="ok" name="fine"/>') + '</testsuite></testsuites>')
if (does.say) console.log(does.say)
const code = does.codes ? (does.codes[calls] ?? 0) : bad.length || does.red ? 1 : 0
while (does.hold && !existsSync(at('go'))) await new Promise((r) => setTimeout(r, 20))
process.exitCode = code
if (does.stays) process.exit()
`

/**
 * Deletes a folder that a process may still hold for a moment. Windows says EBUSY, EPERM or ENOTEMPTY then, and `rmSync`
 * gives up at once on some of them, whatever its `maxRetries` says.
 */
export function removeFolder(folder, { tries = 50, waitMs = 200 } = {}) {
  for (let left = tries; ; left--)
    try {
      return rmSync(folder, { recursive: true, force: true })
    } catch (e) {
      if (left <= 1) throw e
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, waitMs)
    }
}

/** What a tool printed, with its `last` line. A tool that refused has none: whoever asks for it then hears what it said. */
function withLast(result) {
  const { code, out, err, lines } = result
  if (lines.length) return { ...result, last: lines.at(-1) }
  const get = () => {
    throw new Error(`it printed no line of JSON (exit ${code}): ${out}${err}`)
  }
  return Object.defineProperty(result, 'last', { get })
}

/** A repository with the tools, the given files and configuration, all in one commit. */
export function makeRepo({ files = {}, config, tools = TOOLS } = {}) {
  // In a folder of its own: the tools look at the repositories beside this one, and those of other tests are none of them.
  const home = realpathSync.native(mkdtempSync(join(tmpdir(), 'delivery-tools-')))
  const root = join(home, 'own')
  mkdirSync(root)
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const write = (path, text) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), typeof text === 'string' ? text : `${JSON.stringify(text, null, 2)}\n`)
  }
  cpSync(tools, join(root, 'research/delivery/tools'), { recursive: true, filter: (p) => !/\.(?:test\.mjs|md)$/.test(p) })
  write('.gitignore', '.fake/\n.claude/worktrees/\nresearch/delivery/logs/\n')
  write('fake.mjs', FAKE)
  // Whether the computer that runs these tests is busy says nothing about the tools: the ones about that set a limit.
  const quiet = { processor: 100, memory: 100, lookSeconds: 0.05 }
  write('research/delivery/delivery.config.json', config ? { ...config, verify: { quiet, ...config.verify } } : config)
  for (const [path, text] of Object.entries(files)) write(path, text)
  git('init', '-q', '-b', 'main')
  for (const [key, value] of [['user.name', 'Test'], ['user.email', 'test@example.com'], ['core.autocrlf', 'false'], ['commit.gpgsign', 'false']])
    git('config', key, value)
  const commit = (message = 'change') => {
    git('add', '-A')
    git('commit', '-q', '--allow-empty', '-m', message)
    return git('rev-parse', 'HEAD')
  }
  commit('start')

  const env = { ...process.env, DELIVERY_LOCK_TOKEN: '', DELIVERY_STATE_DIR: '' }
  /** Starts a tool of the tree `cwd`, in its folder `from`; gives the child and a promise of `{ code, out, err, lines }`. */
  const startTool = (tool, args, { cwd = root, from = '.', more = {} } = {}) => {
    const script = join(cwd, 'research/delivery/tools', `${tool}.mjs`)
    const child = spawn(process.execPath, [script, ...args], { cwd: join(cwd, from), env: { ...env, ...more }, windowsHide: true })
    let out = ''
    let err = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (err += d))
    const done = new Promise((resolve) =>
      child.on('close', (code) => {
        const lines = out.split('\n').filter((l) => l.startsWith('{')).flatMap((l) => {
          try {
            return [JSON.parse(l)]
          } catch {
            return [] // the first line of a value printed over several lines
          }
        })
        resolve(withLast({ code, out, err, lines }))
      }),
    )
    return { child, done }
  }
  return {
    root, git, write, commit, startTool,
    run: (tool, args, options) => startTool(tool, args, options).done,
    read: (path) => readFileSync(join(root, path), 'utf8'),
    has: (path) => existsSync(join(root, path)),
    /**
     * Whether the tool `child` has noted a command as running. It does so just after the start, so a test that kills it
     * waits for this and not for a sign of the command: killed in between, nobody could know what it left behind.
     */
    noted: (child, step = null) => {
      const dir = join(root, '.git/delivery/runs')
      const names = existsSync(dir) ? readdirSync(dir).filter((name) => name.endsWith('.json')) : []
      return names.some((name) => {
        try {
          const note = JSON.parse(readFileSync(join(dir, name), 'utf8'))
          return note.owner === child.pid && note.step === step
        } catch {
          return false // the command of this one has just ended
        }
      })
    },
    fake: (name, does) => write(`.fake/${name}.json`, does),
    /** Puts a program with this name first on the PATH, as an installation would. Gives the options for `run` that find it. */
    program: (name, code) => {
      const isWindows = process.platform === 'win32'
      const file = `.fake/bin/${name}${isWindows ? '.cmd' : ''}`
      write(`.fake/bin/${name}.mjs`, code)
      write(file, isWindows ? `@"${process.execPath}" "%~dp0${name}.mjs" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "$(dirname "$0")/${name}.mjs" "$@"\n`)
      if (!isWindows) chmodSync(join(root, file), 0o755)
      const key = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH')
      return { more: { [key]: `${join(root, '.fake/bin')}${delimiter}${process.env[key]}` } }
    },
    /** What the stand-ins were asked since the last look: `[{ name, args }]`. */
    calls: ({ from = root } = {}) => {
      const file = join(from, '.fake/calls')
      const found = existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []
      rmSync(file, { force: true })
      return found
    },
    remove: () => removeFolder(home),
  }
}

/** How long a test waits for a state: so long that only a hang gets there, never a busy computer. */
export const HANG_MS = process.env[SHORT_WAITS] === '1' ? 60_000 : 600_000

/** Waits until `check` gives something true, and gives that. */
export async function until(check, what = 'it', limitMs = HANG_MS) {
  const end = Date.now() + limitMs
  for (;;) {
    const value = await check()
    if (value) return value
    if (Date.now() > end) throw new Error(`waited too long for ${what}`)
    await new Promise((r) => setTimeout(r, 50))
  }
}
