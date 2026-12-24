// The doctor's checks of how the project builds: its settings, its steps, its ledger and its gates. The
// rules for those files are the ones of the delivery tools, so their own readers are used, from the
// templates of the skill: the project's copy may be the thing that is broken.
import { loadConfig } from '../../assets/base/research/delivery/tools/lib/config.mjs';
import { gateText, openGates, readLedger } from '../../assets/base/research/plan/lib/ledger.mjs';
import { count } from './cli.mjs';
import { branchProblem } from './git.mjs';
import { ok, skip, verdict } from './verdict.mjs';

const CONFIG = 'research/delivery/delivery.config.json';
const ANSWERS = 'research/kickoff.json';

/** A version such as 24 also stands for 24.1.2. */
const isSameVersion = (one, other) => `${one}.`.startsWith(`${other}.`) || `${other}.`.startsWith(`${one}.`);

/** The images of the project's Dockerfiles that start from another version than the answers say. */
function imageVersions(project) {
  const items = [];
  for (const file of project.files.filter((name) => /(^|[/.])Dockerfile[^/]*$/.test(name)))
    for (const [, image, version] of (project.text(file) ?? '').matchAll(/\b(node|python):(\d+(?:\.\d+)*)/g)) {
      const wanted = project.answers?.[`${image}Version`];
      if (wanted && !isSameVersion(version, wanted))
        items.push(`${file} starts from ${image} ${version}, ${ANSWERS} says ${image}Version ${wanted}`);
    }
  return [...new Set(items)];
}

export function checkConfig(project) {
  let config;
  try {
    config = loadConfig(project.root);
  } catch (error) {
    return verdict(error.message.replace(`${CONFIG}: `, '').split('; '), {
      bad: 'the delivery settings are not valid',
      fix: 'Every delivery tool reads them; research/delivery/tools/README.md explains each one.',
    });
  }
  const answers = project.answers ?? {};
  const pairs = [
    ['projectName', config.project.name],
    ['projectSlug', config.project.slug],
    ['tagline', config.project.tagline],
    ['defaultBranch', config.defaultBranch],
    ['maxAgents', config.maxAgents],
  ];
  const items = pairs
    .filter(([key, value]) => answers[key] !== undefined && answers[key] !== value)
    .map(([key, value]) => `${key}: ${answers[key]} in ${ANSWERS}, ${value} in ${CONFIG}`);
  items.push(...[branchProblem(project.root, config.defaultBranch)].filter(Boolean), ...imageVersions(project));
  return verdict(items, {
    status: 'warn',
    good: `lanes: ${config.lanes}, at most ${count(config.maxAgents, 'agent')}`,
    bad: 'the settings, the answers and the repository differ',
    fix: `The tools follow the delivery settings. Correct whichever of the two is out of date.`,
  });
}

const LEDGER = 'research/PROGRESS.md';
const LEDGER_STATUS = [
  'pending',
  'in_progress',
  'blocked',
  'paused',
  'implemented',
  'validated',
  'done',
  'dropped',
  'GATE',
];

export function checkLedger(project) {
  const text = project.text(LEDGER);
  if (text === null) return skip(`${LEDGER} is missing`);
  const items = [];
  let rows = [];
  try {
    rows = readLedger(text);
    if (rows.length === 0)
      items.push(
        `${LEDGER} has no table with the columns ID, Step, Status, Depends on, Agent ID, Output and at least one row`,
      );
  } catch (error) {
    items.push(error.message);
  }
  const seen = new Set();
  for (const { id, status, line } of rows) {
    if (!LEDGER_STATUS.includes(status)) items.push(`${LEDGER}:${line + 1}  "${status}" is not a status`);
    if (seen.has(id) && id !== 'GATE') items.push(`${LEDGER}:${line + 1}  the id ${id} appears twice`);
    seen.add(id);
  }
  for (const { id, line } of project.scope.ended?.open ?? [])
    items.push(
      `${LEDGER}:${line + 1}  ${id} is still open, but the project ended at its gate: set it to done with "not needed, ended at the gate"`,
    );
  return verdict(items, {
    good: `${count(rows.length, 'row')} parse`,
    bad: `${count(items.length, 'problem')} in the ledger`,
    fix: 'A session that resumes the work finds its place in this table, so keep its columns and its statuses.',
  });
}

const GAPS = 'research/reports/gaps-and-recommendations.md';
/** A page that opens with a double click, or a text for an owner who works with such files. */
const FIRST_STEPS = ['research/reports/first-steps.html', 'research/reports/first-steps.md'];

/** What a project that ended still owes its owner; ledger.mjs names the same three when it ends one. */
function owedAtTheEnd(project) {
  const items = [];
  // A report that is not there at all is a finding of the check of the files.
  const report = project.text(GAPS);
  if (report !== null && !/^(#{1,6}\s+|\*\*)Decided\b/im.test(report))
    items.push(`${GAPS}: no section "## Decided" with what was decided, why, and what would change the answer`);
  if (!FIRST_STEPS.some((file) => project.text(file)?.trim()))
    items.push(`${FIRST_STEPS[0]}: what the owner does next, ready to use (or first-steps.md)`);
  const readme = project.text('README.md') ?? '';
  // A README that was there before the kickoff speaks of another thing than this idea.
  const isOurs = !project.notPlaced.includes('README.md');
  if (isOurs && (/^\*\*Result:\*\* none yet/m.test(readme) || !/\bfirst-steps\.(html|md)\b/.test(readme)))
    items.push('README.md: the result in one sentence, with links to both; it is the page somebody opens first');
  return items;
}

/** The gate of the research: an answer of the owner ends it, one way or the other. */
function checkFirstGate(project) {
  const { ended, isDecided, isResearched } = project.scope;
  if (ended)
    return verdict(owedAtTheEnd(project), {
      good: 'the owner ended the project at its gate',
      bad: 'the project has ended, and how it ended stands nowhere the owner would look',
      fix: 'Write what is missing: until then the answer is only in the conversation.',
    });
  if (isDecided) return ok('the owner has chosen to go on');
  if (!isResearched) return ok('the first gate comes when the research is done');
  return {
    ...verdict(['the direction: go on, change the idea, or end here'], {
      status: 'warn',
      bad: 'the research is done, and the owner has to choose',
      fix: `Only the owner answers, in the conversation; then the gate's row in ${LEDGER} is set to done.`,
    }),
    waitsForOwner: true,
  };
}

/** Building starts when the owner has approved the plan, and only the owner opens a gate. */
export function checkGates(project) {
  if (project.scope.isResearch) return checkFirstGate(project);
  let gates;
  try {
    gates = openGates(project.text(LEDGER) ?? '');
  } catch {
    return skip('the ledger cannot be read');
  }
  if (gates.length === 0) return ok('no gate of the kickoff is open');
  return {
    ...verdict([gateText(gates)], {
      status: 'warn',
      bad: `${count(gates.length, 'gate of the kickoff waits', 'gates of the kickoff wait')} for the owner`,
      fix: 'No slice starts before that.',
    }),
    waitsForOwner: true,
  };
}
