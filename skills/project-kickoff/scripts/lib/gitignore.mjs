// The rules of .gitignore: joined from several templates, held back where they would hide what a repository
// keeps, and added to the .gitignore a project already has. .gitattributes is joined in the same way.
const HEADING = '# Added by the project kickoff';

const linesOf = (text) => text.split(/\r?\n/).map((line) => line.trim());
const isRule = (line) => line !== '' && !line.startsWith('#');
const isException = (rule) => rule.startsWith('!');
const blocksOf = (text) => text.split(/\r?\n[ \t]*\r?\n/).filter((block) => block.trim() !== '');
const blockOf = (block, rules) => [...linesOf(block).filter((line) => line.startsWith('#')), ...rules].join('\n');

export const rulesOf = (text) => linesOf(text).filter(isRule);

/**
 * The blocks of a template with the rules that are missing in `has`, and those rules. The last line that
 * matches wins in git, so an exception ("!x") is written again after a line it has to undo. A rule of
 * `offered` was there once: the project took it out.
 */
function missingIn(has, template, offered = new Set()) {
  // "x" leaves out the folder "x/" too.
  const isThere = (rule) => has.has(rule) || has.has(rule.replace(/\/$/, '')) || offered.has(rule);
  const blocks = [];
  const added = [];
  for (const block of blocksOf(template)) {
    let addedHere = false;
    const rules = rulesOf(block).filter((rule) => {
      const take = !isThere(rule) || (addedHere && isException(rule));
      addedHere ||= take && !isException(rule);
      return take;
    });
    if (rules.length === 0) continue;
    added.push(...rules);
    blocks.push(blockOf(block, rules));
  }
  return { blocks, added };
}

/** One text from the rules of several templates; a rule that an earlier one has is not repeated. */
export function joinRules([first, ...others]) {
  let text = first;
  for (const other of others) {
    const { blocks } = missingIn(new Set(rulesOf(text)), other);
    if (blocks.length > 0) text = `${text.trimEnd()}\n\n${blocks.join('\n\n')}\n`;
  }
  return text;
}

/** Secrets stay out of git also where files such as .env.development are kept in it on purpose. */
const NARROWER = { '.env*': ['.env', '.env.local', '.env.*.local'] };

/**
 * A template without the rules that would hide a file, or a kind of file, that the repository tracks:
 * `{ text, leftOut: [{ rule, file }] }`. `hides(rules)` names the tracked files that these rules leave out.
 */
export function withoutHiding(template, hides) {
  if (hides(rulesOf(template)).length === 0) return { text: template, leftOut: [] };
  const leftOut = [];
  const blocks = [];
  for (const block of blocksOf(template)) {
    const rules = rulesOf(block);
    // Asking git takes its time, so line by line only where it is needed.
    if (rules.length === 0 || hides(rules).length === 0) {
      blocks.push(block);
      continue;
    }
    const exceptions = rules.filter(isException);
    const hidden = (rule) => hides([rule, ...exceptions])[0];
    const kept = rules
      .filter((rule) => !isException(rule))
      .flatMap((rule) => {
        const file = hidden(rule);
        if (!file) return [rule];
        leftOut.push({ rule, file });
        return (NARROWER[rule] ?? []).filter((other) => !hidden(other));
      });
    if (kept.length > 0) blocks.push(blockOf(block, [...kept, ...exceptions]));
  }
  return { text: `${blocks.join('\n\n')}\n`, leftOut };
}

/**
 * What goes at the end of the project's file: `{ text, added, exceptions }`, with an empty text when
 * nothing is missing. Nothing of the file is changed or taken out. `exceptions` are the project's own
 * ones, which the added lines could undo in turn. `offered` are the rules of earlier runs.
 */
export function ignoreAddition(current, template, offered = []) {
  const has = new Set(rulesOf(current));
  const { blocks, added } = missingIn(has, template, new Set(offered));
  if (added.length === 0) return { text: '', added, exceptions: [] };
  const eol = current.includes('\r\n') ? '\r\n' : '\n';
  const start = current === '' || current.endsWith('\n') ? '' : '\n';
  const text = `${start}${current && '\n'}${HEADING}\n\n${blocks.join('\n\n')}\n`;
  const known = new Set(rulesOf(template));
  return {
    text: text.replaceAll('\n', eol),
    added,
    exceptions: [...has].filter((rule) => isException(rule) && !known.has(rule)),
  };
}
