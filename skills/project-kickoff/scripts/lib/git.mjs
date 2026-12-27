// Reading git. Nothing here changes a repository.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { listTree } from './files.mjs';

/** What git prints, or null: it is not installed, this is no repository, or the answer is no. */
export function git(dir, args) {
  const env = { ...process.env };
  // A hook or another tool may have pointed git at its own repository.
  for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_PREFIX']) delete env[name];
  const options = { encoding: 'utf8', env, windowsHide: true, maxBuffer: 256 * 1024 * 1024 };
  const result = spawnSync('git', ['-C', dir, ...args], options);
  return result.status === 0 ? result.stdout : null;
}

/** The folder itself, or the nearest one above it that is there. */
export function existingFolder(dir) {
  let existing = path.resolve(dir);
  while (!existsSync(existing) && path.dirname(existing) !== existing) existing = path.dirname(existing);
  return existing;
}

/**
 * Every delivery tool takes the top of the repository for the project, so a project in a folder of a
 * bigger one is not supported. Returns the sentence that says so, or null. The folder need not exist.
 */
export function insideBiggerRepository(dir) {
  const existing = existingFolder(dir);
  const prefix = git(existing, ['rev-parse', '--show-prefix'])?.trim();
  if (prefix === undefined || (prefix === '' && existing === path.resolve(dir))) return null;
  const top = git(existing, ['rev-parse', '--show-toplevel'])?.trim();
  return (
    `${dir} is a folder inside the repository ${top}, and the kickoff works only on a whole repository: ` +
    'choose the top folder, or, when this is a project of its own, run "git init" in its folder first'
  );
}

/** A sentence when the repository has another branch than the answers say, or null. */
export function branchProblem(dir, wanted) {
  const current = git(dir, ['symbolic-ref', '--short', 'HEAD'])?.trim();
  if (!current || current === wanted || git(dir, ['show-ref', '--verify', `refs/heads/${wanted}`]) !== null)
    return null;
  return `defaultBranch is "${wanted}", but there is no such branch here; this is "${current}"`;
}

/** Whether the repository knows another one to push to. Its address may hold a key, so nobody gets to see it. */
export const hasRemote = (dir) => Boolean(git(dir, ['remote'])?.trim());

const paths = (output) => (output ?? '').split('\0').filter(Boolean);

/** The files the repository tracks; none where there is no repository. */
export const trackedFiles = (dir) => paths(git(dir, ['ls-files', '-z']));

const SKIPPED_DIRS = new Set([
  '.git',
  'node_modules',
  '.venv',
  '__pycache__',
  '.pnpm-store',
  'coverage',
  'test-results',
]);
const SKIPPED_PATHS = new Set(['research/delivery/logs', '.claude/worktrees']);

/** The files git would commit, or, without git, every file that is not plainly local or built. */
export function filesOf(root) {
  if (!existsSync(root)) return [];
  if (existsSync(path.join(root, '.git'))) {
    const listed = git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
    if (listed !== null) {
      const files = [...new Set(paths(listed))];
      return files.filter((file) => existsSync(path.join(root, file))).sort();
    }
  }
  const skipDir = (relative, name) => SKIPPED_DIRS.has(name) || SKIPPED_PATHS.has(relative);
  return listTree(root, { skipDir }).files.filter((file) => !/(^|\/)\.env(\.(?!example$).*)?$/.test(file));
}

/** The line ends of the tracked files that match a pattern: `[{ stored, here }]`, each "lf", "crlf", "mixed", "none" or
 *  "-text" as git says it. */
export const lineEndsOf = (dir, pattern) =>
  [...(git(dir, ['ls-files', '--eol', '--', pattern]) ?? '').matchAll(/^i\/(\S*)\s+w\/(\S*)/gm)].map(
    ([, stored, here]) => ({ stored, here }),
  );

/** The tracked files that these lines of a .gitignore would leave out. */
export const trackedBy = (dir, rules) =>
  paths(git(dir, ['ls-files', '-z', '--cached', '--ignored', ...rules.map((rule) => `--exclude=${rule}`)]));
