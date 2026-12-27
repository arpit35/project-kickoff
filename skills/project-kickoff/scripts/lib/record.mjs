// What earlier runs of the scaffold left in a project, so that a later one knows a file the project changed on purpose
// from a file whose template changed.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { readAnswersFile } from './answers.mjs';
import { rulesOf } from './gitignore.mjs';
import { formerlyOf } from './old-answers.mjs';
import { FORMS } from './parts.mjs';
import { GITIGNORE, hashOf, layoutHashOf } from './placing.mjs';
import { FULL } from './stages.mjs';
import { PLACEHOLDERS } from './templates.mjs';

/** The skill's version, the stage, the answers, a hash of each template as it was offered, and what was left out. */
export const RECORD_FILE = 'research/.kickoff-files.json';

/** Stands before each hash in the record: a secret scan takes `"tokens.css": "<hash>"` for a token. */
const MARK = 'sha256:';

const byPath = (entries) => Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1)));

export function readRecord(target) {
  const file = path.join(target, RECORD_FILE);
  const {
    skillVersion: version,
    files,
    stage,
    form,
    answers = {},
    formerly,
    habits = false,
    ignoreRules,
  } = existsSync(file) ? readAnswersFile(file) : {};
  const isMap = files && typeof files === 'object' && !Array.isArray(files);
  // "sha256:<hash>:<hash without the layout>"; a record from before 1.4.0 has the first alone.
  const hashes = Object.entries(isMap ? files : {}).map(([name, text]) => [name, String(text).replace(MARK, '').split(':')]);
  return {
    skillVersion: typeof version === 'string' ? version : null,
    files: Object.fromEntries(hashes.map(([name, [hash]]) => [name, hash])),
    layouts: Object.fromEntries(hashes.filter(([, [, layout]]) => layout).map(([name, [, layout]]) => [name, layout])),
    // A record from before there were stages is one of the full set.
    stage: isMap ? (stage ?? FULL) : null,
    form: FORMS.includes(form) ? form : 'whole',
    answers,
    formerly,
    habits,
    ignoreRules: Array.isArray(ignoreRules) ? ignoreRules : [],
  };
}

/** The answers that stand in files. */
const usedIn = (answers) =>
  Object.fromEntries([...new Set(Object.values(PLACEHOLDERS))].sort().map((key) => [key, answers[key]]));

/** The two hashes of what was offered last. That is not always the template: a newer one may wait for its turn. */
const entryOf = ({ item, hash }, earlier) => [
  hash,
  hash === hashOf(item.content) ? layoutHashOf(item.to, item.content) : earlier.layouts[item.to],
];

/** The record after a run: what earlier ones offered stays in it. */
export function recordOf(files, earlier, { stage, habits, answers, version }) {
  const offered = Object.fromEntries(
    Object.entries(earlier.files).map(([name, hash]) => [name, [hash, earlier.layouts[name]]]),
  );
  for (const file of files) if (file.hash) offered[file.item.to] = entryOf(file, earlier);
  const formerly = formerlyOf(earlier, answers);
  const ignore = files.find(({ item }) => item.to === GITIGNORE)?.item.content?.toString('utf8') ?? '';
  return {
    about: 'Written by the project-kickoff scaffold: a hash of each template as it was last offered. Keep it in git.',
    ...(version ? { skillVersion: version } : {}),
    stage,
    form: answers.form,
    answers: usedIn(answers),
    ...(Object.keys(formerly).length > 0 ? { formerly } : {}),
    habits,
    ignoreRules: [...new Set([...earlier.ignoreRules, ...rulesOf(ignore)])].sort(),
    notPlaced: byPath(files.filter(({ item }) => item.notHere).map(({ item }) => [item.to, item.notHere])),
    files: byPath(
      Object.entries(offered).map(([name, hashes]) => [name, `${MARK}${hashes.filter(Boolean).join(':')}`]),
    ),
  };
}
