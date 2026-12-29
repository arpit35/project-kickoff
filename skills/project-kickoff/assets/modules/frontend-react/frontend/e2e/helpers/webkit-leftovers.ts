import { type ChildProcess, execFile } from 'node:child_process'
import { subscribe } from 'node:diagnostics_channel'

import { PROGRAM_MS } from '../../limits'

// Playwright takes a browser as gone only when nothing holds its pipes any more. On Windows the helpers of WebKit (for the
// network, for each page, for the graphics) inherit those pipes, and now and then one stays when its browser has ended. The
// run is over then, all tests are green, and it stands still for hours, outside every time limit.
//
// So each worker notes the WebKit browsers that it starts itself, and looks every half minute whether one of them has gone
// and left a helper behind that does nothing any more. That helper is ended. One of another run is never touched, because
// its browser is not in this worker's notes. On other systems the pipes close with the browser, and nothing here runs.

const LOOK_MS = 30_000
const BROWSER = /[\\/]webkit[^\\/]*[\\/](?:[^\\/]+[\\/])*Playwright\.exe$/i
const HELPER = /^WebKit\w*Process\.exe$/i

/** A browser that this worker started: its process id, and when. Windows gives an id again, so the time counts too. */
export type Browser = { pid: number; at: number }
/** A process as Windows lists it. `cpuMs` is all the processor time it has used. */
export type Helper = { pid: number; parent: number; name: string; started: number; cpuMs: number }

/** The helpers of browsers that have gone: who is left, and who did nothing since the last look (`before`). */
export function leftHelpers(helpers: readonly Helper[], gone: readonly Browser[], before: ReadonlyMap<number, number>) {
  const left = helpers.filter(
    ({ name, parent, started }) => HELPER.test(name) && gone.some(({ pid, at }) => pid === parent && started >= at),
  )
  return { left, idle: left.filter(({ pid, cpuMs }) => before.get(pid) === cpuMs) }
}

type Means = { alive: (pid: number) => boolean; list: () => Promise<Helper[]>; end: (helper: Helper) => void }

/** Makes a function that looks once. It needs two looks for a helper: one that still works is only closing. */
export function lookerFor(browsers: Browser[], { alive, list, end }: Means): () => Promise<void> {
  let before = new Map<number, number>()
  return async () => {
    const gone = browsers.filter(({ pid }) => !alive(pid))
    // Asking Windows is slow, so it is asked only when a browser has gone.
    if (gone.length === 0) return
    const { left, idle } = leftHelpers(await list(), gone, before)
    for (const helper of idle) end(helper)
    before = new Map(left.map(({ pid, cpuMs }) => [pid, cpuMs]))
    for (const browser of gone)
      if (!left.some(({ parent }) => parent === browser.pid)) browsers.splice(browsers.indexOf(browser), 1)
  }
}

// Without a double quote, so that it reaches PowerShell unchanged.
const LIST = `
$ErrorActionPreference = 'Stop'
$list = Get-CimInstance Win32_Process -Filter 'Name LIKE ''WebKit%''' | ForEach-Object { [pscustomobject]@{
  pid = [long]$_.ProcessId; parent = [long]$_.ParentProcessId; name = $_.Name
  started = ([DateTimeOffset]$_.CreationDate).ToUnixTimeMilliseconds()
  cpuMs = ([double]$_.KernelModeTime + [double]$_.UserModeTime) / 1e4
} }
ConvertTo-Json -Compress -InputObject @($list)`

const isHelper = (value: unknown): value is Helper => {
  if (typeof value !== 'object' || value === null) return false
  const one: Record<string, unknown> = { ...value }
  return (
    typeof one.name === 'string' && ['pid', 'parent', 'started', 'cpuMs'].every((key) => typeof one[key] === 'number')
  )
}

/** Reads what LIST writes. */
export function parseHelpers(text: string): Helper[] {
  const value: unknown = JSON.parse(text)
  if (!Array.isArray(value) || !value.every(isHelper))
    throw new Error('This is not the list of processes that was asked for')
  return value
}

const listHelpers = () =>
  new Promise<Helper[]>((done, failed) => {
    const args = ['-NoProfile', '-NonInteractive', '-Command', LIST]
    execFile('powershell.exe', args, { windowsHide: true, timeout: PROGRAM_MS }, (error, stdout) => {
      if (error) failed(error)
      else Promise.resolve(stdout).then(parseHelpers).then(done, failed)
    })
  })

const isAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

const endHelper = ({ pid, parent, name }: Helper) => {
  process.kill(pid)
  console.error(
    `WebKit's ${name} (${pid}) was left by a browser that has gone (${parent}) and held this run open. It is ended.`,
  )
}

/** Notes the browsers of this worker from now on. test.ts calls it once, before the first one starts. */
export function noteWebKit(platform: NodeJS.Platform = process.platform): void {
  if (platform !== 'win32') return
  const browsers: Browser[] = []
  const look = lookerFor(browsers, { alive: isAlive, list: listHelpers, end: endHelper })
  let timer: NodeJS.Timeout | undefined
  // Node tells of every process it starts here, before the process has an id.
  subscribe('child_process', (message) => {
    const { process: child } = message as { process: ChildProcess }
    const at = Date.now()
    child.once('spawn', () => {
      if (child.pid === undefined || !BROWSER.test(child.spawnfile)) return
      browsers.push({ pid: child.pid, at })
      // A list that could not be read says nothing: the next look asks again. The clock never keeps a worker alive.
      timer ??= setInterval(() => void look().catch(() => undefined), LOOK_MS).unref()
    })
  })
}
