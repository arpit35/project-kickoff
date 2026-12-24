// What the kickoff needs of the computer, before there is a project. It says whether something is set and never
// what: the name and the address of a person belong in no output that an agent keeps.
import { nodeProblem } from './cli.mjs';
import { existingFolder, git } from './git.mjs';
import { ok, verdict } from './verdict.mjs';

const IDENTS = ['GIT_AUTHOR_IDENT', 'GIT_COMMITTER_IDENT'];

/** Whether git would commit here with these settings beside its own, and without making a name up. */
const hasIdent = (dir, ...settings) => {
  const options = ['user.useConfigOnly=true', ...settings].flatMap((setting) => ['-c', setting]);
  return IDENTS.every((ident) => git(dir, [...options, 'var', ident]) !== null);
};

function lookAt(folder) {
  const dir = existingFolder(folder);
  const must = [nodeProblem()].filter(Boolean);
  if (git(dir, ['--version']) === null)
    must.push("git is not installed: with the owner's yes, install it from https://git-scm.com");
  if (must.length > 0) return verdict(must, { bad: 'something that every step needs is missing' });
  if (hasIdent(dir)) return ok('Node and git are here, and git has a name to commit with');
  // One of the two alone is found by giving git the other.
  const missing = [
    !hasIdent(dir, 'user.email=x@example.com') && 'name',
    !hasIdent(dir, 'user.name=x') && 'email address',
  ].filter(Boolean);
  return verdict([`git has no ${missing.join(' and no ')} to commit with, so every commit would fail`], {
    status: 'warn',
    bad: 'Node and git are here, but git does not know who commits',
    fix:
      'Ask the owner which name and address may stand on every commit, because whoever gets the repository can read them. ' +
      'Once the repository exists, set them for it alone: git config user.name "…" and git config user.email "…".',
  });
}

/** The same shape as the result of a project, without one. `folder` is where the project is or will be. */
export function diagnoseMachine(folder) {
  const check = { id: 'machine', title: 'Computer', ...lookAt(folder) };
  const ready = check.status !== 'fail';
  const next = ready ? 'The kickoff can start on this computer.' : null;
  return { target: null, stage: null, ready, next, checks: [check] };
}
