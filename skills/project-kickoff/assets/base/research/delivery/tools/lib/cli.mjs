// What every tool here does the same way at its edges: how it starts, how it ends, and how it is told to stop.
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { UsageError, insideBigger } from './repo.mjs'

/** A list short enough for one line. */
export const short = (list, most = 10) => (list.length > most ? [...list.slice(0, most), `and ${list.length - most} more`] : list)

/** Calls `stop(signal)` once when the tool is told to end: Ctrl-C, a closed terminal, a kill. */
export function onSignal(stop) {
  let told = false
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK'])
    process.on(signal, () => {
      if (told) return
      told = true
      stop(signal)
    })
}

const same = (a, b) => {
  try {
    return realpathSync.native(a) === realpathSync.native(b)
  } catch {
    return false
  }
}

/**
 * Runs `main(argv)` when the file was started itself, not imported. Its number is the exit code. Wrong use prints one
 * line and exits 2; a fault of the tool prints where it happened and exits 1.
 */
export function runAsProgram(url, name, main, atExit = () => {}) {
  if (!process.argv[1] || !same(process.argv[1], fileURLToPath(url))) return
  process.on('exit', atExit)
  Promise.resolve()
    .then(() => {
      const argv = process.argv.slice(2)
      const wrongPlace = argv.includes('--help') || argv.includes('-h') ? null : insideBigger()
      if (wrongPlace) throw new UsageError(wrongPlace)
      return main(argv)
    })
    .then(
      (code) => process.exit(code ?? 0),
      (e) => {
        console.error(e instanceof UsageError ? `${name}: ${e.message}` : e)
        process.exit(e instanceof UsageError ? 2 : 1)
      },
    )
}
