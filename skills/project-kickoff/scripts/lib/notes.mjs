// What the owner has to know about a run of the scaffold besides the files.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { NO_OWNER } from './answers.mjs';
import { readText } from './files.mjs';
import { hardlyNeeded } from './forms.mjs';
import { branchProblem, hasRemote } from './git.mjs';
import { missingImports } from './imports.mjs';
import { caseName, productOf } from './parts.mjs';
import { GITIGNORE } from './placing.mjs';
import { FULL, RESEARCH } from './stages.mjs';

const SHOWN = 8;

/** Scripts that would not start after this run, because a file that they import does not come: one note, or none. */
function lackedByScripts(target, files) {
  const placed = new Map(files.filter(({ status }) => status !== 'left out').map((file) => [file.item.to, file]));
  const textOf = (to) => {
    const { item, write, content = item.content } = placed.get(to);
    return write === to ? content.toString('utf8') : readText(path.join(target, to));
  };
  const has = (to) => placed.has(to) || existsSync(path.join(target, to));
  const lacking = missingImports([...placed.keys()], { textOf, has }).map(({ file, needs }) => `${file} imports ${needs}`);
  if (lacking.length === 0) return null;
  const more = lacking.length > SHOWN ? `; and ${lacking.length - SHOWN} more` : '';
  return (
    `these scripts cannot start, because the answers leave out what they import: ${lacking.slice(0, SHOWN).join('; ')}${more}. ` +
    'Take the file out of "leftOut" or "later", or name the script there too'
  );
}

export function notesOn({ target, answers, files, stage, dryRun, isFirst, isDerived, lacking }) {
  const { modules, parts, form } = answers;
  const fileOf = (to) => files.find(({ item }) => item.to === to);
  const notes = [branchProblem(target, answers.defaultBranch)];
  if (fileOf('CLAUDE.md')?.item.notHere)
    notes.push(
      'CLAUDE.md is yours and stays as it is. So a new session does not learn from it where this work stands: that is ' +
        'only in research/PROGRESS.md. Tell it "read research/PROGRESS.md and go on", or start the skill again there',
    );
  const attributes = fileOf('.gitattributes');
  if (attributes?.item.isHeldToFolders && attributes.write)
    notes.push('.gitattributes covers only the folders of the kickoff; all other files keep their line ends');
  const exceptions = fileOf(GITIGNORE)?.exceptions ?? [];
  if (exceptions.length > 0)
    notes.push(
      `.gitignore had exceptions of its own (${exceptions.join(', ')}): look whether an added line undoes one`,
    );
  if (stage === FULL && modules.includes('github') && answers.githubOwner === NO_OWNER)
    notes.push(
      'the module github needs "githubOwner"; without it its files say OWNER. When the account is not known yet, leave ' +
        'the module out for now and add it later with --modules github',
    );
  const old = files.filter(({ status, item }) => status === 'kept' && item.isOnlyAnswers).map(({ item }) => item.to);
  if (old.length > 0)
    notes.push(`the answers have changed; these files are filled in and still hold the old ones: ${old.join(', ')}`);
  if (stage === RESEARCH && modules.length > 0)
    notes.push(`the modules are saved (${modules.join(', ')}); their files come with the run without --stage`);
  const product = productOf(parts ?? []);
  if (stage === FULL && isDerived && product.length === 1)
    notes.push(
      `the modules bring ${caseName(product)}, so the texts speak of nothing else. When the product has a ` +
        `${product[0] === 'server' ? 'screen' : 'server'} too, name both in the answers: "parts": ["screens", "server"]`,
    );
  if (stage === FULL && isFirst && parts && !parts.includes('remote') && hasRemote(target))
    notes.push(
      'this repository has a remote, and the answers do not name it: the texts say nothing about pushing and about ' +
        'checks there. When the work goes there, add "remote" to "parts"; the module github does it by itself',
    );
  if (lacking.length > 0)
    notes.push(
      `some answers are still missing, and the real run asks for them. ${lacking.join('. ')}` +
        `${parts ? '' : '. Until then every text is counted, those for screens and for a server too'}`,
    );
  notes.push(lackedByScripts(target, files));
  const placed = files.filter(({ status }) => status !== 'left out').map(({ item }) => item.to);
  const unused = dryRun && stage === FULL && parts && form === 'whole' ? hardlyNeeded(placed, answers) : [];
  if (unused.length > 0)
    notes.push(
      `a product with ${caseName(parts)} hardly needs these. Name the ones it does without in the answers: ` +
        `"leftOut": ${JSON.stringify(unused)}`,
    );
  return notes.filter(Boolean);
}
