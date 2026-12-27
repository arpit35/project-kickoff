// The templates a project does without, for good (`leftOut`) or for now (`later`), each with its reason. Without the
// reason nobody can tell later whether it still holds.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { ANSWERS_FILE, checkAnswers, orderAnswers, readAnswersFile } from './answers.mjs';
import { UsageError } from './cli.mjs';
import { writeOwn } from './placing.mjs';

/** An entry is a path, or `{ path, why }`. */
export const pathOf = (entry) => (typeof entry === 'string' ? entry : entry?.path);
/** The paths alone; a folder ends in "/". */
export const pathsOf = (leftOut) => (Array.isArray(leftOut) ? leftOut.map(pathOf).filter(Boolean) : []);
const whyOf = (entry) => (typeof entry === 'string' ? undefined : entry?.why);

/** One list from several: each path once, with the first reason that anybody gave. */
export function joinLeftOut(...lists) {
  const reasons = new Map();
  for (const entry of lists.flat())
    if (entry) reasons.set(pathOf(entry), reasons.get(pathOf(entry)) ?? whyOf(entry));
  return [...reasons]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([file, why]) => (why ? { path: file, why } : file));
}

const names = (entry, file) => file === entry || (entry.endsWith('/') && file.startsWith(entry));

/** Why a file is not placed, or null: `{ leftOut, later }` are the answers. */
export function whyNotPlaced(file, { leftOut = [], later = {} }) {
  const entry = leftOut.find((one) => names(pathOf(one), file));
  if (entry) return whyOf(entry) ?? `"leftOut" in ${ANSWERS_FILE} names it`;
  const waits = Object.keys(later).find((one) => names(one, file));
  return waits ? `waits for ${later[waits]} ("later" in ${ANSWERS_FILE})` : null;
}

/** Writes one path into the answers of a project and returns the sentence for whoever ran it. Places and deletes nothing. */
export function leaveOut(target, { path: file, why, until }, known) {
  if (Boolean(why) === Boolean(until))
    throw new UsageError('say --why "<the reason>" when the project does without it for good, or --until <slice or milestone> when it comes then');
  if (!known.some((one) => names(file, one))) throw new UsageError(`${file} is no file that the skill brings; a folder ends in "/"`);
  const saved = readAnswersFile(path.join(target, ANSWERS_FILE));
  const waiting = Object.entries(saved.later ?? {}).filter(([one]) => one !== file);
  const others = joinLeftOut(saved.leftOut ?? []).filter((entry) => pathOf(entry) !== file);
  if (until) waiting.push([file, until]);
  const wanted = {
    ...saved,
    leftOut: why ? joinLeftOut(others, [{ path: file, why }]) : others,
    later: waiting.length > 0 ? Object.fromEntries(waiting) : undefined,
  };
  const { answers, problems } = checkAnswers(wanted);
  if (problems.length > 0) throw new UsageError(problems);
  writeOwn(target, ANSWERS_FILE, orderAnswers(answers));
  const isThere = existsSync(path.join(target, file));
  return (
    `${ANSWERS_FILE}: ${why ? `the project does without ${file}` : `${file} comes with ${until}`}.` +
    (isThere ? ' It is still there: this script deletes nothing, so take it out yourself when it should go.' : '')
  );
}
