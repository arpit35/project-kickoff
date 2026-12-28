// What a run of the scaffold tells: one screen for a person, also about a large project.
import { count } from './cli.mjs';
import { caseName } from './parts.mjs';
import { NEW_SUFFIX } from './placing.mjs';
import { RESEARCH } from './stages.mjs';

export const MEANING = {
  created: 'new file',
  updated: 'nobody had changed it since an earlier run, so it is brought up to date',
  joined: 'both sides changed it and nothing collides: your file now has the change of the skill too',
  grown: 'the part for the time after the gate is added at the end, yours stays as it is',
  merged: 'the lines that were missing are added at the end, yours stay as they are',
  beside: `your file differs: the new version is beside it as <name>${NEW_SUFFIX}, merge it`,
  waiting: `an earlier <name>${NEW_SUFFIX} is still there, merge it and delete it`,
  kept: 'the project changed it since an earlier run, left alone',
  unchanged: 'already the same',
  'left out': 'not placed, see below',
};
const SHOWN = 12;

const shortList = (lines) =>
  lines.length > SHOWN ? [...lines.slice(0, SHOWN), `  … and ${lines.length - SHOWN} more (--json names all)`] : lines;

/** "6 at the top, 9 in .claude/, 140 in research/" */
function byFolder(paths) {
  const counts = new Map();
  for (const file of paths) {
    const folder = file.includes('/') ? `${file.slice(0, file.indexOf('/'))}/` : '';
    counts.set(folder, (counts.get(folder) ?? 0) + 1);
  }
  return [...counts]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([folder, n]) => (folder ? `${n} in ${folder}` : `${n} at the top`))
    .join(', ');
}

/** What a dry run ends with: what the owner has to hear before they say yes, for each form there is to choose. */
function sizeLines({ sizes, modules }) {
  const n = (value) => value.toLocaleString('en-US');
  const said = ({ files, lines, outside }) =>
    `${n(files)} files, ${n(lines)} lines; ${n(outside.files)} files with ${n(outside.lines)} lines of them outside research/ and .claude/`;
  if (sizes.length === 1) return ['', `What this run would add: ${said(sizes[0])}`];
  return [
    '',
    'What this run would add, for each "form" in research/kickoff.json:',
    ...sizes.map((size) => `  ${size.form.padEnd(6)}${said(size)}`),
    modules.length > 0
      ? `Counted with the modules ${modules.join(', ')}; more modules add to it.`
      : 'Counted without any module; modules add to it.',
  ];
}

/** What is new, by what it is for, and which of it the project probably does not want. Where everything is new, only the
 *  pieces are a choice. */
function groupLines({ groups, isUpgrade, answers }) {
  const shown = groups.filter(({ what, isUnwanted }) => isUpgrade || what || isUnwanted);
  if (shown.length === 0) return [];
  const width = Math.max(...shown.map(({ name }) => name.length));
  const lines = shown.map(({ name, what, files }) => {
    const said = files.length > 3 ? `${files.slice(0, 3).join(', ')} and ${files.length - 3} more` : files.join(', ');
    return `  ${name.padEnd(width)}  ${count(files.length, 'file')}: ${what ?? said}`;
  });
  if (!answers.pieces && shown.some(({ what }) => what))
    lines.push('Those with an explanation are pieces: "pieces" in research/kickoff.json takes only the ones it names.');
  const unwanted = shown.filter((group) => group.isUnwanted);
  if (unwanted.length === 0) return ['', 'New, by what it is for:', ...lines];
  return [
    '',
    'New, by what it is for:',
    ...lines,
    '',
    `The project does without everything else of ${unwanted.map(({ name }) => name).join(', ')}, so it hardly wants these. ` +
      'Into "leftOut" of research/kickoff.json, each with your reason:',
    ...unwanted.flatMap(({ files }) => files.map((file) => `  { "path": ${JSON.stringify(file)}, "why": "…" }`)),
  ];
}

/** How each file that both sides changed can be brought together. */
const besideLine = ({ path: file, collides }) =>
  `  ${file}${NEW_SUFFIX}${collides ? `  (${count(collides, 'place')} where both changed the same lines)` : ''}`;

export function formatChange({ path: file, status, labels: [, then, now], change, collisions }) {
  const lines = [`${file}: ${status}, ${MEANING[status]}`, ''];
  lines.push(change ? `What the skill changed from ${then} to ${now}:` : `The skill changed nothing in it from ${then} to ${now}.`);
  if (change) lines.push(change);
  if (collisions.length > 0) lines.push('', `Where your own edits collide with that (${count(collisions.length, 'place')}):`, ...collisions);
  return lines.join('\n');
}

export function formatReport(report) {
  const { stage, counts, files, warnings, modules, parts, form, formDoesWithout, target, dryRun, groups = [] } = report;
  const isResearch = stage === RESEARCH;
  const templates = isResearch
    ? 'what the research needs; the rest comes after the gate'
    : `base${modules.map((name) => `, ${name}`).join('')}${parts ? `; for a product with ${caseName(parts)}` : ''}; form: ${form}`;
  const lines = [`${dryRun ? 'Dry run, nothing was written. ' : ''}Project: ${target}`, `Templates: ${templates}`, ''];
  const rows = Object.entries(counts).filter(([, n]) => n > 0);
  for (const [status, n] of rows) lines.push(`  ${status.padEnd(10)}${String(n).padStart(5)}  ${MEANING[status]}`);
  const withStatus = (...wanted) => files.filter(({ status }) => wanted.includes(status));
  const created = withStatus('created').map((file) => file.path);
  if (created.length > 0) lines.push('', `New files: ${byFolder(created)}`);
  if (groups.length > 0) lines.push(...groupLines(report));
  const formatted = files.filter((file) => file.isFormatted);
  if (formatted.length > 0)
    lines.push('', `Your formatter had laid out ${count(formatted.length, 'file')} of those updated or joined: run it over them again.`);
  const seeds = files.filter((file) => file.hasNews).map((file) => file.path);
  if (seeds.length > 0)
    lines.push('', `Kept, because they hold what is yours, but their form has news (upgrading.md says which): ${seeds.join(', ')}.`);
  for (const { path: file, added } of files) if (added) lines.push('', `${file}: added ${added.join(', ')}`);
  if (formDoesWithout.length > 0) {
    const without = formDoesWithout.map((entry) => `${entry.what} (${count(entry.files, 'file')})`);
    lines.push('', `The lean form does without: ${without.join(', ')}.`);
  }
  const heldBack = files.flatMap(({ path: file, heldBack: rules = [], notTaken = [] }) => [
    ...rules.map((entry) => `  ${entry.rule} in ${file}: the repository tracks such files (${entry.file})`),
    ...notTaken.map((rule) => `  ${rule} in ${file}: a rule for the whole repository, which has files of its own`),
  ]);
  const left = withStatus('left out');
  const byUs = [...left.filter((file) => !file.isAnswered).map((file) => `  ${file.path}: ${file.why}`), ...heldBack];
  if (byUs.length > 0) lines.push('', 'Held back, because the repository has habits of its own:', ...byUs);
  const byAnswer = left.filter((file) => file.isAnswered).map((file) => `  ${file.path}: ${file.why}`);
  if (byAnswer.length > 0) lines.push('', 'Left out by your answers:', ...shortList(byAnswer));
  const toMerge = withStatus('beside', 'waiting');
  if (toMerge.length > 0)
    lines.push(
      '',
      `To merge by hand (${count(toMerge.length, 'file')}): take what the project needs into your file, then delete the ${NEW_SUFFIX} file.`,
      ...(report.previous ? toMerge.map(besideLine) : shortList(toMerge.map(besideLine))),
    );
  if (report.previous) {
    const joined = withStatus('joined');
    if (joined.length > 0) lines.push('', 'Both changed, and nothing collides:', ...joined.map((file) => `  ${file.path}`));
    const twice = joined.flatMap(({ path: file, twice: own = [] }) => own.map((line) => `  ${file}: ${line}`));
    if (twice.length > 0) lines.push('', 'Both had added the same line, in two places, so it stands there twice now. Take one of them away:', ...shortList(twice));
    // Afterwards the record holds the new version, and there is nothing left to compare with.
    if (dryRun)
      lines.push('', 'One file at a time, and only before the run: --diff <path> shows what the skill changed in it and where that collides.');
  }
  if (rows.length === 1 && counts.unchanged > 0) lines.push('', 'Nothing changed: the project already has all of it.');
  for (const warning of warnings) lines.push('', `Note: ${warning}`);
  if (isResearch && !dryRun)
    lines.push('', 'When the owner has chosen to go on, run it again without --stage: it adds the rest.');
  if (dryRun) lines.push(...sizeLines(report));
  return lines.join('\n');
}
