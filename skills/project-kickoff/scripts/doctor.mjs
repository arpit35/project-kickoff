#!/usr/bin/env node
// Says whether a project that the kickoff set up is ready for its first slice, or, before the first gate and
// for a project that ended there, whether its research is in order.
import path from 'node:path';
import { CHECKS } from './lib/checks.mjs';
import { UsageError, count, isMain, readArgs, runMain } from './lib/cli.mjs';
import { diagnoseMachine } from './lib/machine.mjs';
import { Project } from './lib/project.mjs';
import { nextOf } from './lib/scope.mjs';
import { FULL, RESEARCH } from './lib/stages.mjs';
import { ASSETS_DIR } from './lib/templates.mjs';
import { skip } from './lib/verdict.mjs';

const HELP = `Checks that a project is ready to build its first slice. Of a project that has only the files of the research
stage, or that ended at its first gate, it checks the research and asks for nothing else.

  node doctor.mjs --target <dir> [--only <id,id>] [--json]
  node doctor.mjs --only machine [--target <dir>]

  --target <dir>   the project folder
  --only <ids>     run only these checks: ${CHECKS.map(({ id }) => id).join(', ')}
                   machine alone needs no project: whether Node and git are here, and git has a name and an
                   address to commit with. It shows neither and sets neither.
  --json           print the result as JSON, with every finding
  --assets <dir>   another template folder (for tests)

It changes nothing. For the plan, the research and the records it runs the project's own checks.
Exit codes: 0 nothing to fix (warnings do not count), 1 something to fix, 2 wrong use.`;

const LABEL = { ok: 'ok  ', warn: 'warn', fail: 'FIX ', skip: 'skip' };
const SHOWN = 25;

/** The computer is looked at before the first file is written, so this one needs no project. */
const isMachineAlone = (only) => only.length === 1 && only[0] === 'machine';

/** Runs the checks. A check that breaks is a finding, so that the others still run. */
export function diagnose(target, only = [], assetsDir = ASSETS_DIR) {
  if (isMachineAlone(only)) return diagnoseMachine(target);
  const unknown = only.filter((id) => !CHECKS.some((check) => check.id === id));
  if (unknown.length > 0)
    throw new UsageError(
      `unknown check ${unknown.join(', ')}; there are: ${CHECKS.map(({ id }) => id).join(', ')}, and machine alone`,
    );
  const project = new Project(target, assetsDir);
  const { scope } = project;
  const wanted = CHECKS.filter(({ id, afterGate }) =>
    only.length > 0 ? only.includes(id) : !(afterGate && scope.isResearch),
  );
  const checks = wanted.map(({ id, title, afterGate, run }) => {
    if (afterGate && scope.isResearch) return { id, title, ...skip('it looks at files that come after the gate') };
    try {
      return { id, title, ...run(project) };
    } catch (error) {
      return {
        id,
        title,
        status: 'fail',
        summary: 'the check itself stopped',
        items: [String(error?.stack ?? error)],
        fix: 'This is a defect of the skill, not of the project.',
      };
    }
  });
  const ready = checks.every(({ status }) => status !== 'fail');
  const stage = scope.ended ? 'ended' : scope.isResearch ? RESEARCH : FULL;
  return { target: project.root, stage, ready, next: nextOf(scope), checks };
}

export function formatResult({ target, ready, next, checks }) {
  const lines = target ? [`Project: ${target}`, ''] : [];
  for (const { status, title, summary } of checks) lines.push(`  ${LABEL[status]}  ${title.padEnd(12)}${summary}`);
  for (const [status, heading] of [
    ['fail', 'To fix'],
    ['warn', 'Worth a look'],
  ]) {
    for (const check of checks.filter((entry) => entry.status === status)) {
      lines.push('', `${heading}: ${check.title}. ${check.fix ?? ''}`.trimEnd());
      for (const item of check.items.slice(0, SHOWN)) lines.push(`  - ${item}`);
      if (check.items.length > SHOWN) lines.push(`  … and ${check.items.length - SHOWN} more (--json shows all)`);
    }
  }
  const failed = checks.filter(({ status }) => status === 'fail').length;
  const waits = checks.some(({ waitsForOwner }) => waitsForOwner);
  const good = waits ? 'Ready to build, when the owner has approved the plan.' : 'Ready to build.';
  lines.push('', ready ? (next ?? good) : `Not ${next ? 'in order' : 'ready'}: ${count(failed, 'check')} to fix.`);
  return lines.join('\n');
}

function main(argv) {
  const args = readArgs(argv, {
    target: { type: 'string' },
    only: { type: 'string' },
    assets: { type: 'string' },
    json: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  });
  if (args.help) {
    console.log(HELP);
    return 0;
  }
  const only = (args.only ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  if (!args.target && !isMachineAlone(only)) throw new UsageError('--target is missing: the project folder');
  const result = diagnose(path.resolve(args.target ?? '.'), only, args.assets ? path.resolve(args.assets) : ASSETS_DIR);
  console.log(args.json ? JSON.stringify(result, null, 2) : formatResult(result));
  return result.ready ? 0 : 1;
}

if (isMain(import.meta.url)) await runMain('doctor', main);
