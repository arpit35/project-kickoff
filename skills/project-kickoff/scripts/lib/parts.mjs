// The parts a product consists of, the form of its set-up, and the text of the templates that only makes sense with
// one of them.
//
//   <!-- only: screens -->
//   This text stays when the product has screens.
//   <!-- /only -->
//
// `screens` is something people look at in a browser or an app, `server` something that runs and answers others. A
// command line tool or a library has neither. `remote` is a repository online with checks there: a text about pushing,
// CI or its results stands in `<!-- only: remote -->`. `<!-- only: screens|server -->` means either of them. `whole`
// and `lean` are the forms of the set-up (forms.mjs): a text about a file that lean leaves out stands in
// `<!-- only: whole -->`.
//
// A mark can also name a piece of Docker or CI, or a module (pieces.mjs): `<!-- only: cache -->`. Those hold in every
// project that has not said which pieces it needs. `<!-- only: api-image+cache -->` means both together, and `!cache`
// that there is none; `+` binds before `|`.
//
// How the marks behave:
// - A mark is a line of its own, written exactly like this; it may be indented. Its line always goes, so rows of a
//   table, items of a list and items in the frontmatter of an agent join again, as if the marks had never been there.
// - What is between them stays or goes as it is, blank lines too. A paragraph takes one of its blank lines with it
//   into the marks, or two are left behind.
// - In JSON every item in marks ends with its comma, except the last one. When that one goes, so does the comma before.
// - Nothing is counted again: in a numbered list the item that may go is the last one, or not numbered.
// - Marks inside marks, one that stays open, an end without a beginning, a name nobody knows and anything that only
//   looks like a mark are refused, all at once and with their lines.
// - They work in files that end in .tmpl, like placeholders. A placeholder in text that goes is not asked for.
import { UsageError } from './cli.mjs';
import { PIECE_NAMES, holdingOf, holds, namesIn } from './pieces.mjs';

export const PARTS = ['screens', 'server', 'remote'];
export const FORMS = ['whole', 'lean'];
const NAMES = [...PARTS, ...FORMS];
/** What people use of the product. Where its repository lies says nothing about that. */
export const productOf = (parts) => parts.filter((part) => ['screens', 'server'].includes(part));
/** Every project there can be, each as the names that hold for it in a mark. The last one has every part. */
export const CASES = ['lean', 'whole'].flatMap((form) =>
  PARTS.reduce((some, part) => [...some, ...some.map((parts) => [...parts, part])], [[]]).map((parts) => [
    ...parts,
    form,
  ]),
);
export const formOf = (names) => (names.includes('lean') ? 'lean' : 'whole');
export const caseName = (names) => {
  const product = productOf(names).map((part) => (part === 'server' ? 'a server' : part));
  const name = product.join(' and ') || 'neither screens nor a server';
  return `${name}${names.includes('remote') ? ', with a remote' : ''}${names.includes('lean') ? ', in the lean form' : ''}`;
};

const START = /^\s*<!-- only: (\S+) -->\s*$/;
const END = /^\s*<!-- \/only -->\s*$/;
const LIKE_ONE = /<!--\s*\/?\s*only\b/i;
export const hasMarks = (text) => LIKE_ONE.test(text);
/** Whether a mark asks for a part of the product, and not only for the form. */
export const asksForParts = (text) =>
  text.split('\n').some((line) => namesIn(START.exec(line)?.[1] ?? '').some((name) => PARTS.includes(name)));

/**
 * `{ text, problems }`: the text where these names hold, and what is wrong with the marks: `[{ line, what }]`. `pieces`
 * are the names of pieces and modules that hold (`holdingOf`), which are all of them where nobody chose.
 */
export function resolveMarks(text, holding, pieces = holdingOf()) {
  const all = [...holding, ...pieces];
  const problems = [];
  const kept = [];
  let open = null;
  let isAfterGap = false;
  text.split('\n').forEach((source, i) => {
    const problem = (what, line = i + 1) => problems.push({ line, what });
    const expression = START.exec(source)?.[1];
    if (expression) {
      for (const name of namesIn(expression).filter((one) => !NAMES.includes(one) && !PIECE_NAMES.includes(one)))
        problem(`"${name}" is no part and no form: there are ${NAMES.join(', ')}, the modules and assets/pieces.json`);
      if (open) problem(`stands inside the mark of line ${open.line}: marks do not go into each other`);
      open = { line: i + 1, stays: holds(expression, all) };
    } else if (END.test(source)) {
      if (!open) problem('ends a mark that nothing began');
      isAfterGap ||= open?.stays === false;
      open = null;
    } else if (LIKE_ONE.test(source))
      problem(`is not a mark: "<!-- only: ${PARTS.join('|')} -->" and "<!-- /only -->" stand alone on their lines`);
    else if (!open || open.stays) {
      // In JSON the item that is the last one now may not keep its comma.
      if (isAfterGap && /^\s*[\]}]/.test(source)) kept.push(kept.pop()?.replace(/,(\r?)$/, '$1') ?? '');
      isAfterGap = false;
      kept.push(source);
    }
  });
  if (open) problems.push({ line: open.line, what: 'has no "<!-- /only -->"' });
  return { text: kept.join('\n'), problems };
}

/** The text of a template where these names hold. Refuses every wrong mark at once. */
export function onlyFor(text, holding, file, pieces) {
  if (!hasMarks(text)) return text;
  const { text: result, problems } = resolveMarks(text, holding, pieces);
  if (problems.length > 0) throw new UsageError(problems.map(({ line, what }) => `${file}:${line}  ${what}`));
  return result;
}

/** What a module says about the product. Docker says nothing: it also runs the services that only tests need. */
const BROUGHT_BY = {
  'backend-python': ['server'],
  'frontend-react': ['screens'],
  github: ['remote'],
  observability: ['server'],
  site: ['screens'],
};
export const partsOfModules = (modules) =>
  PARTS.filter((part) => modules.some((name) => BROUGHT_BY[name]?.includes(part)));

/** The parts of a project: the ones that are named and the ones its modules bring. Undefined when nobody has said what
 *  the product is; a remote alone does not say it. */
export function partsOf(named, modules) {
  const brought = partsOfModules(modules);
  if (named.every((parts) => parts === undefined) && productOf(brought).length === 0) return undefined;
  return PARTS.filter((part) => brought.includes(part) || named.some((parts) => parts?.includes(part)));
}
