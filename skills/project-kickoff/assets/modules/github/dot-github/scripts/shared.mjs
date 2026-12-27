// What the scripts in this folder share: the repository's root, the list of its files, the command line, and GitHub's
// job summary. No dependencies.
import { spawnSync } from 'node:child_process'
import { appendFileSync, realpathSync, statSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The repository's root: the folder that holds `.github/`. */
export const ROOT = resolve(fileURLToPath(new URL('../../', import.meta.url)))

/** A mistake in how a script was called: one line on stderr, exit code 2. */
export class UsageError extends Error {}

export const slashes = (path) => path.replaceAll('\\', '/')

/**
 * Every file under `root` for which `wanted(name, path from the root)` is true, sorted. Git lists them, tracked and new.
 * So what .gitignore names (dependencies, build output, the worktrees of other slices) is left out by itself.
 */
export function walk(root, wanted) {
  const args = ['ls-files', '-z', '--cached', '--others', '--exclude-standard']
  const { status, stdout } = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  })
  if (status !== 0) throw new UsageError(`git cannot list the files of ${root}: is it a repository?`)
  const isFile = (path) => statSync(path, { throwIfNoEntry: false })?.isFile() === true
  const files = [...new Set(stdout.split('\0'))].filter((path) => path && wanted(basename(path), path))
  return files
    .sort()
    .map((path) => join(root, path))
    .filter(isFile)
}

/** Adds Markdown to the job's summary on GitHub, and prints it anywhere else. */
export function writeSummary(markdown, env = process.env) {
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, markdown)
  else console.log(markdown)
}

const real = (path) => {
  try {
    return realpathSync.native(path)
  } catch {
    return path
  }
}

/**
 * Runs `main(argv)` when the script at `url` is the one that was started, and turns its result into the exit
 * code. `--help` prints `help`; a UsageError is one line and exit code 2.
 */
export async function run(url, help, main) {
  if (!process.argv[1] || real(resolve(process.argv[1])) !== real(fileURLToPath(url))) return
  const argv = process.argv.slice(2)
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(help.trim())
    return
  }
  try {
    process.exitCode = await main(argv)
  } catch (error) {
    if (!(error instanceof UsageError)) throw error
    console.error(error.message)
    process.exitCode = 2
  }
}
