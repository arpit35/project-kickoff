// The doctor's check of the version: which one the project is on, and whether files of a newer one came in beside it.
import { scaffold, versionOf } from '../scaffold.mjs';
import { sayByHand } from './by-hand.mjs';
import { compareVersions } from './changelog.mjs';
import { UsageError } from './cli.mjs';
import { ok, skip } from './verdict.mjs';

export function checkVersion({ root, assetsDir, skillVersion: from }) {
  const version = versionOf(assetsDir);
  if (!from || !version) return skip('nothing says which version of the skill the project is on');
  const order = compareVersions(from, version);
  if (order === 0) return ok(`set up with ${from}, the version of this skill`);
  if (order > 0) return skip(`set up with ${from}, and this skill is an older one, ${version}`);
  let byHand;
  try {
    byHand = scaffold({ target: root, dryRun: true, assetsDir }).takenByHand;
  } catch (error) {
    if (error instanceof UsageError) return skip('the scaffold cannot run here; its dry run says why');
    throw error;
  }
  if (!byHand) return ok(`set up with ${from}; this skill is ${version}`);
  const { found, advice } = sayByHand(byHand);
  return { status: 'warn', summary: found, items: byHand.files, fix: advice };
}
