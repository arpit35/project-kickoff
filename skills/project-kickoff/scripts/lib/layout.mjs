// Two versions of a file that say the same in another layout. A project runs its formatter over what the scaffold
// brought; that is no change of its own, and no reason to merge anything. This reduces a text to what a formatter
// leaves as it is. Where it is not sure it calls the two different: that costs somebody a look, the other way round it
// would cost them their work.
import path from 'node:path';
import { isBinary } from './files.mjs';

/** Every sign of a text in quotes counts, so each that a formatter would drop elsewhere gets a name. */
const LITERAL = /(["'])((?:\\[^\n]|(?!\1)[^\\\n])*)\1|`(?:\\[^]|[^`\\])*`/g;
const named = (text) => text.replaceAll(/[^\w\n]/g, (sign) => `_${sign.charCodeAt(0)}_`);
const withLiterals = (text) =>
  text.replaceAll(LITERAL, (all, quote, inner) =>
    quote ? `'${named(inner.replaceAll(/\\(["'])/g, '$1'))}'` : named(all).replaceAll('\n', '_10_\n'),
  );

/** Quotes, semicolons, commas at an end, brackets around one argument and all white space are the formatter's business. */
const code = (text) =>
  withLiterals(text)
    .replaceAll(/["']/g, "'")
    .replaceAll(/(?<=\w)\s+(?=\w)/g, ' ')
    .replaceAll(/(?<!\w)\s+|\s+(?!\w)/g, '')
    .replaceAll(';', '')
    .replaceAll(/,(?=[)\]}>])/g, '')
    .replaceAll(/\(([\w$]+)\)=>/g, '$1=>')
    .replaceAll(/(?<=[{,])'([\w$]+)':/g, '$1:');

/** A table's padding, the sign of a list and of emphasis. Words that move to another line stay the same words. */
const prose = (text) =>
  text
    .replaceAll(/^(\s*)[*+-] /gm, '$1- ')
    .replaceAll(/(?<=\|)\s*(:?)-+(:?)\s*(?=\|)/g, '$1-$2')
    .replaceAll(/ *\| */g, '|')
    .replaceAll(/\\(?=[*_])/g, '')
    .replaceAll('*', '_')
    .replaceAll(/\s+/g, ' ')
    .trim();

/** The depth of a line has a meaning in YAML, so it stays. */
const yaml = (text) =>
  text
    .replaceAll(/["']/g, "'")
    .split('\n')
    .map((line) => line.trimEnd().replace(/\s+#/, ' #'))
    .filter((line) => line !== '')
    .join('\n');

const KINDS = [
  [/\.(m?js|cjs|m?ts|cts|tsx|jsx|jsonc?|json5|css|scss|html)$/i, code],
  [/\.(md|mdx)$/i, prose],
  [/\.ya?ml$/i, yaml],
];

const reducerOf = (file) => KINDS.find(([pattern]) => pattern.test(path.posix.basename(file)))?.[1];

/** The text without its layout. A kind of file that no formatter of the set-up touches stays as it is. */
export function layoutFree(file, buffer) {
  if (isBinary(buffer)) return null;
  const text = buffer.toString('utf8').replaceAll('\r\n', '\n');
  return (reducerOf(file) ?? String)(text);
}

/** The same for each line, so that two texts can be laid beside each other; null for a kind that no formatter touches. */
export function layoutFreeLines(file, text) {
  const reduce = reducerOf(file);
  return reduce ? (reduce === code ? withLiterals(text) : text).split('\n').map(reduce) : null;
}

/** Whether two versions of a file differ in their layout alone, or not at all. */
export function isSameButLayout(file, one, other) {
  const left = layoutFree(file, one);
  return left !== null && left === layoutFree(file, other);
}
