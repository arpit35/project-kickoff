// Helpers for the tests: temporary folders filled from an object of paths and contents.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { scaffold } from '../scaffold.mjs';
import { UsageError } from './cli.mjs';

/** A new temporary folder that goes away when the test ends. */
export function tempDir(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'kickoff-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));
  return dir;
}

/** Writes `{ 'a/b.md': 'text', 'empty/': null }`; an object value is written as JSON. */
export function writeFiles(root, files) {
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(root, relative);
    if (relative.endsWith('/')) {
      mkdirSync(file, { recursive: true });
      continue;
    }
    mkdirSync(path.dirname(file), { recursive: true });
    const isPlain = typeof content === 'string' || Buffer.isBuffer(content);
    writeFileSync(file, isPlain ? content : `${JSON.stringify(content, null, 2)}\n`);
  }
  return root;
}

export const read = (root, relative) => readFileSync(path.join(root, relative), 'utf8');

/** Runs a script of this folder the way a person does, with node and a list of arguments. */
export function runScript(script, args, options = {}) {
  const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', ...options });
  return { code: result.status, out: result.stdout, err: result.stderr };
}

export const git = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: 'pipe' });

/** A repository with one commit of everything in the folder, each byte as it is. */
export function commitAll(cwd, branch = 'main') {
  git(cwd, 'init', '-q', '-b', branch);
  git(cwd, 'config', 'core.autocrlf', 'false');
  git(cwd, 'add', '-A');
  git(cwd, '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', 'commit', '-qm', 'x');
}

/** The answers of an intake; the first three are all that the research stage needs. */
export const FIRST_ANSWERS = {
  projectName: 'Tidepool',
  projectSlug: 'tidepool',
  tagline: "Habits for small teams, without the nagging: it's calm",
};

/** A project folder with its answers in place, and `run`, which scaffolds it from the skill's own templates. */
export function newProject(t, { files = {}, answers = {}, isRepository = false } = {}) {
  const target = writeFiles(path.join(tempDir(t), 'project'), files);
  mkdirSync(target, { recursive: true });
  if (isRepository) commitAll(target);
  const answer = (more) => writeFiles(target, { 'research/kickoff.json': { ...FIRST_ANSWERS, ...more } });
  answer(answers);
  return { target, answer, run: (options = {}) => scaffold({ target, ...options }) };
}

export const statusOf = (report, file) => report.files.find((entry) => entry.path === file)?.status;

/** The message of a refusal; any other error, and none at all, fails the test. */
export function refusal(fn) {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof UsageError, String(error?.stack));
    return error.message;
  }
  return assert.fail('it was not refused');
}
