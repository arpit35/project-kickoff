// Holds the small set of the research stage to itself: a project may end with it, so none of its pages may
// send a reader to a file, an agent or a step that comes only with the full set.
import path from 'node:path';
import { lineAt } from './files.mjs';
import { brokenLink, findLinks, namedPaths } from './markdown.mjs';
import { hasMarks } from './parts.mjs';
import { RESEARCH, RESEARCH_FILES, listStage, splitAt } from './stages.mjs';
import { listModules, listTemplates, templatesOf } from './templates.mjs';

/** What the research itself writes; its pages may name it. The scaffold and the briefs of K2 and K3 say so. */
const WRITTEN_HERE = [
  /^research\/(kickoff|\.kickoff-files)\.json$/,
  /^research\/research_notes\/([\w-]+\/)*[\w-]+\.md$/,
  /^research\/reports\/(landscape|gaps-and-recommendations|first-steps)\.md$/,
  /^research\/reports\/first-steps\.html$/,
];
/** The language of building in slices. Whoever reads the small set has not met it, and may never. */
const LATER_WORDS = /\b(slices?|milestones?)\b/gi;
const FILE_NAME =
  /(?<![\w./<>*{}$-])((?:[\w@.-]+\/)*[\w@.-]*\w\.(?:md|mjs|js|json|csv|ya?ml|toml|html|txt|tmpl)|(?:[\w@.-]+\/)+)(?![\w/<*{])/g;

const foldersOf = (files) =>
  new Set(
    files.flatMap((file) =>
      file
        .split('/')
        .slice(0, -1)
        .map((_, i, parts) => parts.slice(0, i + 1).join('/')),
    ),
  );
const endsWithPath = (known, wanted) => known === wanted || known.endsWith(`/${wanted}`);

/** Every name in a text that stands for a file, folder or agent of the full set that is not there yet. */
function findLater(text, small, full) {
  const isWritten = (wanted) =>
    WRITTEN_HERE.some((pattern) => pattern.test(wanted) || pattern.test(`research/${wanted}`));
  const found = [];
  for (const { 1: name, index } of text.matchAll(FILE_NAME)) {
    const wanted = name.replace(/\/$/, '');
    if (isWritten(wanted) || small.some((known) => endsWithPath(known, wanted))) continue;
    if (full.some((known) => endsWithPath(known, wanted)))
      found.push({ index, what: `${name} comes only with the full set` });
  }
  const agents = full.map((file) => /^\.claude\/agents\/([\w-]+)\.md$/.exec(file)?.[1]).filter(Boolean);
  for (const name of agents.filter((agent) => !small.includes(`.claude/agents/${agent}.md`)))
    for (const { index } of text.matchAll(new RegExp(`\\b${name}\\b`, 'g')))
      found.push({ index, what: `the agent ${name} comes only with the full set` });
  for (const { 0: word, index } of text.matchAll(LATER_WORDS))
    found.push({ index, what: `"${word}" means nothing before there is a plan` });
  return found;
}

/** @param {{ assets: string, text: (file: string) => string }} skill */
export function checkSmallSet(skill) {
  const items = listStage(RESEARCH, [], skill.assets);
  const texts = new Map();
  const findings = [];
  for (const { to, from, growsAt } of items) {
    const whole = skill.text(`assets/${from}`);
    const { start, rest } = growsAt ? splitAt(whole, growsAt) : { start: whole };
    if (growsAt && rest === '')
      findings.push(`assets/${from}: the line "${growsAt}" is missing, where the small set ends`);
    if (hasMarks(start))
      findings.push(`assets/${from}: has a mark for a part, and nobody knows the parts before the gate`);
    texts.set(to, { from: `assets/${from}`, text: start });
  }
  for (const file of RESEARCH_FILES.filter((name) => !texts.has(name)))
    findings.push(`the base does not bring ${file}, which the research stage needs`);
  for (const { to, from } of templatesOf(`stages/${RESEARCH}`, skill.assets))
    if (!texts.has(to)) findings.push(`assets/${from}: is not in the list of the research stage`);

  const files = [...texts.keys()];
  const small = [...files, ...foldersOf(files)];
  const allFiles = listTemplates(listModules(skill.assets), skill.assets).map(({ to }) => to);
  const full = [...allFiles, ...foldersOf(allFiles)];
  const exists = (wanted) => small.includes(wanted) || WRITTEN_HERE.some((pattern) => pattern.test(wanted));
  const textOf = (wanted) => texts.get(wanted)?.text ?? '';
  for (const [to, { from, text }] of texts) {
    const at = (index) => `${from}:${lineAt(text, index)}`;
    if (to.endsWith('.md')) {
      for (const link of findLinks(text)) findings.push(brokenLink({ file: from, ...link }, to, exists, textOf));
      for (const { wanted, index } of namedPaths(text))
        if (!exists(wanted)) findings.push(`${at(index)}  ${wanted} is not there at the research stage`);
      for (const { index, what } of findLater(text, small, full)) findings.push(`${at(index)}  ${what}`);
    }
    if (to.endsWith('.mjs'))
      for (const match of text.matchAll(/\bfrom '(\.[^']+)'|\bimport\('(\.[^']+)'\)/g)) {
        const wanted = path.posix.join(path.posix.dirname(to), match[1] ?? match[2]);
        if (!files.includes(wanted)) findings.push(`${at(match.index)}  imports ${wanted}, which is not there yet`);
      }
  }
  return findings.filter(Boolean);
}
