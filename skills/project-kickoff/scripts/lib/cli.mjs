// Small helpers for the command lines of the kickoff scripts.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import util from 'node:util';

/** Wrong use, or a request the script refuses. The command line ends with exit code 2. */
export class UsageError extends Error {
  /** @param {string | string[]} problems one line for each problem */
  constructor(problems) {
    const lines = Array.isArray(problems) ? problems : [problems];
    super(lines.join('\n'));
    this.name = 'UsageError';
    this.lines = lines;
  }
}

/** Reads the command line; an unknown flag or a missing value becomes a UsageError. */
export function readArgs(argv, options) {
  try {
    return util.parseArgs({ args: argv, options, allowPositionals: false, strict: true }).values;
  } catch (error) {
    throw new UsageError(error.message.split('\n')[0]);
  }
}

/** True when the module is the program that node was started with, not an import. */
export function isMain(metaUrl) {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(metaUrl));
  } catch {
    return false;
  }
}

const OLDEST_NODE = 22;

/** A sentence when this Node is older than the scripts need, or null. */
export const nodeProblem = (version = process.versions.node) =>
  Number.parseInt(version, 10) >= OLDEST_NODE
    ? null
    : `Node ${version} is too old: ${OLDEST_NODE} or newer is needed, best the current long-term-support version from https://nodejs.org`;

/** Runs a command's main function and turns its outcome into an exit code. */
export async function runMain(name, main, version = process.versions.node) {
  const problem = nodeProblem(version);
  if (problem) {
    // Otherwise an old one stops somewhere in the middle, with an error that names no reason.
    console.error(`${name}: ${problem}`);
    process.exitCode = 2;
    return;
  }
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    if (error instanceof UsageError) {
      for (const line of error.lines) console.error(`${name}: ${line}`);
      console.error(`${name}: run it with --help to see the options.`);
      process.exitCode = 2;
    } else {
      // A file system error says enough in its message; anything else is a defect of the script.
      console.error(`${name}: ${error?.syscall ? error.message : (error?.stack ?? error)}`);
      process.exitCode = 1;
    }
  }
}

export const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
