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

/** The end of the bracket that opens before `from`, when it holds one choice `a ? b : c` and no list; else -1. */
function endOfChoice(text, from) {
  let isChoice = false;
  for (let i = from, depth = 0; i < text.length; i++) {
    if ('([{'.includes(text[i])) depth++;
    else if (')]}'.includes(text[i]) && depth-- === 0) return isChoice && text[i] === ')' ? i : -1;
    else if (depth === 0 && text[i] === ',') return -1;
    else if (depth === 0 && text[i] === '?') {
      if (text[i + 1] === '.' || text[i + 1] === '?') i++;
      else isChoice = true;
    }
  }
  return -1;
}

/** `=>(a?b:c)`: a formatter drops these brackets when it breaks the line before them. */
function withoutBracketsOfChoices(text) {
  let out = text;
  for (let at = out.lastIndexOf('=>('); at >= 0; at = at > 0 ? out.lastIndexOf('=>(', at - 1) : -1) {
    const end = endOfChoice(out, at + 3);
    // What goes on behind them belongs to the whole choice only with the brackets.
    if (end < 0 || /^(?:[.([?+\-*%<>=&|^]|\/(?![/*]))/.test(out.slice(end + 1, end + 3))) continue;
    out = out.slice(0, at + 2) + out.slice(at + 3, end) + out.slice(end + 1);
  }
  return out;
}

/** Quotes, semicolons, commas at an end, brackets around one argument and all white space are the formatter's business. */
const code = (text) =>
  withoutBracketsOfChoices(
    withLiterals(text)
      .replaceAll(/["']/g, "'")
      .replaceAll(/(?<=\w)\s+(?=\w)/g, ' ')
      .replaceAll(/(?<!\w)\s+|\s+(?!\w)/g, '')
      .replaceAll(';', '')
      .replaceAll(/,(?=[)\]}>])/g, '')
      .replaceAll(/\(([\w$]+)\)=>/g, '$1=>')
      .replaceAll(/(?<=[{,])'([\w$]+)':/g, '$1:'),
  );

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

/** The depth of a line has a meaning in YAML, so it stays. The first comment below a name comes up to its line. */
const yaml = (text) =>
  text
    .replaceAll(/["']/g, "'")
    .replaceAll(/( &[\w-]+)\n\s*#/g, '$1 #')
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
