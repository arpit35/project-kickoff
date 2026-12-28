// Decides what happens to each file of the scaffold, and writes it. A file of the project is never lost: only
// one that is exactly as an earlier run wrote it is replaced.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { isBinary, isInside, realPathOf, writeSafely } from './files.mjs';
import { ignoreAddition, rulesOf } from './gitignore.mjs';
import { joinAll } from './joining.mjs';
import { isSameButLayout, layoutFree } from './layout.mjs';
import { isSeed, splitAt } from './stages.mjs';

export const NEW_SUFFIX = '.kickoff-new';
export const GITIGNORE = '.gitignore';

/** Two texts that differ only in their line ends (a git setting) count as the same file. */
const comparable = (buffer) =>
  isBinary(buffer) ? buffer : Buffer.from(buffer.toString('latin1').replaceAll('\r\n', '\n'), 'latin1');
const digest = (content) => createHash('sha256').update(content).digest('hex').slice(0, 16);
export const hashOf = (buffer) => digest(comparable(buffer));
/** The same for every layout of a text, or null for what is no text. */
export const layoutHashOf = (file, buffer) => {
  const text = layoutFree(file, buffer);
  return text === null ? null : digest(text);
};

/** Refuses a path that leaves the project through a link, or that a folder or file is in the way of. */
export function checkPlace(target, relative, checkedDirs) {
  const segments = relative.split('/');
  let current = target;
  for (const segment of segments.slice(0, -1)) {
    current = path.join(current, segment);
    if (checkedDirs.has(current)) continue;
    if (existsSync(current)) {
      if (!lstatSync(realPathOf(current)).isDirectory())
        return `${relative}: ${segment} is a file in the project, a folder is needed`;
      if (!isInside(target, realPathOf(current)))
        return `${relative}: the folder ${segment} is a link that leads out of the project`;
    }
    checkedDirs.add(current);
  }
  const stat = lstatSync(path.join(target, relative), { throwIfNoEntry: false });
  if (stat?.isDirectory()) return `${relative}: a folder with this name exists in the project`;
  if (stat?.isSymbolicLink() && !isInside(target, realPathOf(path.join(target, relative)))) {
    return `${relative}: it is a link that leads out of the project`;
  }
  return null;
}

/** A .gitignore gets what is missing at its end; its own bytes stay, whatever they are encoded in. */
function mergeIgnore(current, item, hash, offered) {
  const { text, added, exceptions } = ignoreAddition(current.toString('utf8'), item.content.toString('utf8'), offered);
  if (added.length > 0) {
    const content = Buffer.concat([current, Buffer.from(text)]);
    return { status: 'merged', hash, write: item.to, replaces: true, content, added, exceptions };
  }
  const has = new Set(rulesOf(current.toString('utf8')));
  const isWhole = rulesOf(item.content.toString('utf8')).every(
    (rule) => has.has(rule) || has.has(rule.replace(/\/$/, '')),
  );
  return { status: isWhole ? 'unchanged' : 'kept', hash };
}

/** The file with the part of the template that only the full set has, or null when it has that part already. */
function grown(current, { content, growsAt }) {
  const { rest } = splitAt(content.toString('utf8'), growsAt);
  if (rest === '' || splitAt(current.toString('utf8'), growsAt).rest !== '') return null;
  const gap = current.at(-1) === 10 ? '\n' : '\n\n';
  const eol = current.includes('\r\n') ? '\r\n' : '\n';
  return Buffer.concat([current, Buffer.from(`${gap}${rest}`.replaceAll(/\r?\n/g, eol))]);
}

/**
 * Decides what happens to one file. `write` is the path to write, when there is one, `content` what goes
 * there when it is not the template itself, and `hash` what the record keeps as the last offer. `record`
 * is what earlier runs left: `{ files, layouts, ignoreRules }`; `grows` says that this run adds the rest of the
 * files that the research stage began. `earlier` is the text that was offered last, when an older version of the skill
 * is at hand: then `join` holds the three texts of a file that both sides changed, for `decideAll`.
 */
function decide(target, item, record, { grows, earlier }) {
  if (item.notHere) return { status: 'left out', why: item.notHere };
  const place = path.join(target, item.to);
  const hash = hashOf(item.content);
  const recorded = record.files[item.to];
  const folder = path.dirname(place);
  if (item.keepsFolder && existsSync(folder) && !existsSync(place) && readdirSync(folder).length > 0)
    return { status: 'unchanged', hash };
  if (!lstatSync(place, { throwIfNoEntry: false })) return { status: 'created', hash, write: item.to };
  const current = readFileSync(place);
  const currentHash = hashOf(current);
  if (currentHash === hash || isSameButLayout(item.to, current, item.content)) return { status: 'unchanged', hash };
  if (currentHash === recorded || (earlier && currentHash === hashOf(earlier)))
    return { status: 'updated', hash, write: item.to, replaces: true };
  // The project's formatter ran over it, and nobody changed a word.
  const layout = earlier ? layoutHashOf(item.to, earlier) : record.layouts?.[item.to];
  if (layout && layout === layoutHashOf(item.to, current))
    return { status: 'updated', hash, write: item.to, replaces: true, isFormatted: true };
  if (item.to === GITIGNORE && !isBinary(current)) return mergeIgnore(current, item, hash, record.ignoreRules);
  const whole = grows && item.growsAt ? grown(current, item) : null;
  if (whole) return { status: 'grown', hash, write: item.to, replaces: true, content: whole };
  const besidePath = item.to + NEW_SUFFIX;
  const beside = path.join(target, besidePath);
  if (existsSync(beside)) {
    const besideHash = hashOf(readFileSync(beside));
    // Only a version that nobody touched since this script wrote it may make way for a newer one.
    if (besideHash !== hash && besideHash === recorded)
      return { status: 'beside', hash, write: besidePath, replaces: true };
    // This version was not offered, so the record keeps the older one: the next run offers it.
    return { status: 'waiting', hash: recorded };
  }
  // A new name or tagline is no reason to offer an empty page beside one that is filled in, nor is a new layout.
  if (item.isOnlyAnswers || recorded === hash || (layout && layout === layoutHashOf(item.to, item.content)))
    return { status: 'kept', hash };
  // What the project filled in is its own: an empty form is nothing to merge with it.
  if (recorded && isSeed(item.to)) return { status: 'kept', hash, hasNews: true };
  const join = earlier ? { file: item.to, mine: current, earlier, offered: item.content } : null;
  return { status: 'beside', hash, write: besidePath, ...(join ? { join } : {}) };
}

/** What happens to each file of a run. Those that both sides changed are joined at the end, all at once; `only` names
 *  the one that matters, and then the others count as not joined. */
export function decideAll(target, items, record, { grows = false, earlier = new Map(), only } = {}) {
  const files = items.map((item) => ({ item, ...decide(target, item, record, { grows, earlier: earlier.get(item.to) }) }));
  const open = files.filter(({ item, join }) => join && (!only || only === item.to));
  const results = joinAll(open.map(({ join }) => join));
  return files.map((file) => {
    const { join, ...plain } = file;
    const joined = join && results[open.indexOf(file)];
    if (!joined) return plain;
    const { collisions, content, isRelaid, twice } = joined;
    if (collisions.length > 0) return { ...plain, collides: collisions.length };
    // Only a hint for what the project has written there long ago is another one.
    if (isSameButLayout(plain.item.to, content, join.mine))
      return { item: plain.item, status: 'kept', hash: plain.hash };
    const more = { ...(isRelaid ? { isFormatted: true } : {}), ...(twice.length > 0 ? { twice } : {}) };
    return { ...plain, status: 'joined', write: plain.item.to, replaces: true, content, ...more };
  });
}

export function writeFile(target, { item, write, replaces, content = item.content }) {
  const isScript = content.subarray(0, 2).toString() === '#!';
  // A link to a file inside the project stays a link.
  const place = realPathOf(path.join(target, write));
  writeSafely(place, content, { isNew: !replaces, mode: isScript ? 0o755 : 0o644 });
}

export const jsonOf = (value) => `${JSON.stringify(value, null, 2)}\n`;

/** Writes a JSON file that the scaffold owns, only when its content changes. */
export function writeOwn(target, relative, value) {
  const place = path.join(target, relative);
  const text = jsonOf(value);
  if (!existsSync(place) || readFileSync(place, 'utf8') !== text) writeSafely(place, text);
}
