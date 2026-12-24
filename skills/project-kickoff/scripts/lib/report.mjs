// What a run of the scaffold tells: one screen for a person, also about a large project.
import { count } from './cli.mjs';
import { caseName } from './parts.mjs';
import { NEW_SUFFIX } from './placing.mjs';
import { RESEARCH } from './stages.mjs';

export const MEANING = {
  created: 'new file',
  updated: 'nobody had changed it since an earlier run, so it is brought up to date',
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

export function formatReport(report) {
  const { stage, counts, files, warnings, modules, parts, form, formDoesWithout, target, dryRun } = report;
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
  for (const { path: file, added } of files) if (added) lines.push('', `${file}: added ${added.join(', ')}`);
  if (formDoesWithout.length > 0) {
    const without = formDoesWithout.map((entry) => `${entry.what} (${count(entry.files, 'file')})`);
    lines.push('', `The lean form does without: ${without.join(', ')}.`);
  }
  const heldBack = files.flatMap(({ path: file, heldBack: rules = [] }) =>
    rules.map((entry) => `  ${entry.rule} in ${file}: the repository tracks such files (${entry.file})`),
  );
  const leftOut = [...withStatus('left out').map((file) => `  ${file.path}: ${file.why}`), ...heldBack];
  if (leftOut.length > 0) lines.push('', 'Left out:', ...shortList(leftOut));
  const toMerge = withStatus('beside', 'waiting');
  if (toMerge.length > 0)
    lines.push(
      '',
      `To merge by hand (${count(toMerge.length, 'file')}): take what the project needs into your file, then delete the ${NEW_SUFFIX} file.`,
      ...shortList(toMerge.map((file) => `  ${file.path}${NEW_SUFFIX}`)),
    );
  if (rows.length === 1 && counts.unchanged > 0) lines.push('', 'Nothing changed: the project already has all of it.');
  for (const warning of warnings) lines.push('', `Note: ${warning}`);
  if (isResearch && !dryRun)
    lines.push('', 'When the owner has chosen to go on, run it again without --stage: it adds the rest.');
  if (dryRun) lines.push(...sizeLines(report));
  return lines.join('\n');
}
