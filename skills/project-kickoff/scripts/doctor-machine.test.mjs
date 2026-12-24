// What the doctor says about the computer itself, before there is a project. Every test brings its own settings of
// git, so that it does not depend on the person who runs it.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { nodeProblem, runMain } from './lib/cli.mjs';
import { git, runScript, tempDir, writeFiles } from './lib/testing.mjs';

const SCRIPT = fileURLToPath(new URL('./doctor.mjs', import.meta.url));
const NAME = 'Some Body';
const EMAIL = 'somebody@example.com';

/** The environment of a computer whose git has only these settings. */
function computer(t, settings = '') {
  const home = writeFiles(tempDir(t), { gitconfig: settings, 'work/': null });
  const env = { ...process.env, GIT_CONFIG_GLOBAL: path.join(home, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1' };
  for (const name of Object.keys(env)) if (/^(GIT_(AUTHOR|COMMITTER)_\w+|EMAIL)$/i.test(name)) delete env[name];
  const cwd = path.join(home, 'work');
  return { cwd, env, look: (...args) => runScript(SCRIPT, ['--only', 'machine', ...args], { cwd, env }) };
}
const checkOf = ({ out }) => JSON.parse(out).checks[0];

test('a computer with Node, git and a name to commit with is ready, and nobody has to name a project', (t) => {
  const { look } = computer(t, `[user]\n\tname = ${NAME}\n\temail = ${EMAIL}\n`);
  const { code, out, err } = look();
  assert.equal(code, 0, err);
  assert.match(out, /The kickoff can start on this computer\.\s*$/);
  assert.doesNotMatch(out, /Project:/);
  assert.equal(checkOf(look('--json')).status, 'ok');
});

test('says that git has no name or address yet and what to do, and shows neither', (t) => {
  const missing = (settings) => {
    const { look } = computer(t, settings);
    const { code, out, err } = look();
    assert.equal(code, 0, 'the research needs no commit');
    assert.match(out, /Ask the owner which name and address may stand on every commit/);
    assert.doesNotMatch(`${out}${err}${look('--json').out}`, new RegExp(`${NAME}|${EMAIL}`));
    const { status, items } = checkOf(look('--json'));
    assert.equal(status, 'warn');
    return items;
  };
  assert.match(missing('')[0], /^git has no name and no email address to commit with/);
  assert.match(missing(`[user]\n\tname = ${NAME}\n`)[0], /^git has no email address to commit with/);
  assert.match(missing(`[user]\n\temail = ${EMAIL}\n`)[0], /^git has no name to commit with/);
});

test('looks where the project will be: a name set for that repository alone counts, and it changes nothing', (t) => {
  const { cwd, look } = computer(t);
  const project = path.join(cwd, 'tidepool');
  assert.equal(checkOf(look('--target', project, '--json')).status, 'warn');
  assert.equal(existsSync(project), false, 'the folder is still to be made');
  writeFiles(project, { 'a.txt': 'a' });
  git(project, 'init', '-q');
  git(project, 'config', 'user.name', NAME);
  git(project, 'config', 'user.email', EMAIL);
  assert.equal(checkOf(look('--target', project, '--json')).status, 'ok');
  assert.equal(checkOf(look('--json')).status, 'warn', 'elsewhere there is still none');
});

test('a computer without git has something to fix, in one sentence', (t) => {
  const { cwd, env } = computer(t);
  // Windows writes the variable as Path.
  for (const name of Object.keys(env)) if (/^path$/i.test(name)) delete env[name];
  const { code, out } = runScript(SCRIPT, ['--only', 'machine'], { cwd, env: { ...env, PATH: cwd } });
  assert.equal(code, 1);
  assert.match(out, /- git is not installed: .*git-scm\.com/);
  assert.match(out, /Not ready: 1 check to fix\./);
  assert.doesNotMatch(out, /user\.name|ENOENT/);
});

test('only this check goes without a project', (t) => {
  const { cwd, env } = computer(t);
  const { code, err } = runScript(SCRIPT, ['--only', 'machine,answers'], { cwd, env });
  assert.equal(code, 2);
  assert.match(err, /--target is missing/);
});

test('an old Node is refused by every script with one sentence, before anything else', async (t) => {
  for (const version of ['22.0.0', '24.1.0', '100.0.0']) assert.equal(nodeProblem(version), null, version);
  for (const version of ['21.7.3', '9.0.0'])
    assert.match(nodeProblem(version), new RegExp(`^Node ${version} is too old: .*22 or newer.*nodejs\\.org`));
  const lines = [];
  t.mock.method(console, 'error', (line) => lines.push(line));
  const before = process.exitCode;
  await runMain('scaffold', () => assert.fail('it must not start'), '20.11.0');
  const code = process.exitCode;
  process.exitCode = before;
  assert.equal(code, 2);
  assert.deepEqual(lines, [`scaffold: ${nodeProblem('20.11.0')}`]);
});
