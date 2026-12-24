// What may not be in a skill that is used for any product: traces of the machine, the people and the
// project it was written with. The words of that project are not known here: they come from a private
// file outside the skill (check-skill.mjs --words).
import { UsageError } from './cli.mjs';
import { lineAt, readText } from './files.mjs';

const MACHINE_PATH = /\b[a-z]:(?:\\\\?|\/)users(?:\\\\?|\/)\w|(?<![\w.])\/(?:c\/users|home|Users)\/\w+/gi;

/** Only addresses that nobody owns may appear. */
const EMAIL = /(?<![\w./:-])[\w.+-]+@([a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,})\b/gi;
const isNobody = (address, domain) =>
  /(^|\.)example\.(com|org|net)$|\.(example|test|invalid)$/i.test(domain) ||
  /^(noreply|no-reply|git)@/i.test(address) ||
  /noreply/i.test(domain);

/** The sample plan and the examples stay small, so a higher id comes from a real project. */
const MAX_SLICE = 20;
const MAX_MILESTONE = 12;

/** Reads the private list: one regular expression on a line, "#" starts a comment. */
export function readWords(file) {
  const text = readText(file);
  if (text === null) throw new UsageError(`cannot read the list of words in ${file}`);
  const words = [];
  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) return;
    try {
      words.push(new RegExp(line, 'gi'));
    } catch (error) {
      throw new UsageError(`${file}:${index + 1}  ${error.message}`);
    }
  });
  if (words.length === 0) throw new UsageError(`${file} holds no word`);
  return words;
}

/** Returns `[{ line, what }]`, in the order of the text. Tests may make up any id they like. */
export function findSourceWords(text, { ids = true, words = [] } = {}) {
  const found = [];
  const add = (index, what) => found.push({ line: lineAt(text, index), index, what });
  for (const pattern of words)
    for (const match of text.matchAll(pattern)) add(match.index, `"${match[0]}" is on the list of private words`);
  for (const match of text.matchAll(MACHINE_PATH)) add(match.index, `"${match[0]}" is a path of one machine`);
  for (const match of text.matchAll(EMAIL))
    if (!isNobody(match[0], match[1])) add(match.index, `"${match[0]}" is an e-mail address`);
  if (!ids) return inOrder(found);
  for (const match of text.matchAll(/\bS-(\d{3})\b/g))
    if (Number(match[1]) > MAX_SLICE) add(match.index, `${match[0]} is a slice id above S-0${MAX_SLICE}`);
  // The outlines of SVG icons hold commands such as "M24 12h3", which are not milestones.
  const withoutPaths = text.replace(
    /\bd=(["'])[^"']*\1|\b[MmLlHhVvCcSsQqTtAaZz][\d.,\s-]+[LlHhVvCcSsQqTtAaZz][\d.,\sLlHhVvCcSsQqTtAaZzMm-]*/g,
    (all) => all.replace(/[^\n]/g, ' '),
  );
  for (const match of withoutPaths.matchAll(/\bM(\d{2})\b/g))
    if (Number(match[1]) > MAX_MILESTONE) add(match.index, `${match[0]} is a milestone id above M${MAX_MILESTONE}`);
  return inOrder(found);
}

const inOrder = (found) => found.sort((a, b) => a.index - b.index).map(({ line, what }) => ({ line, what }));
