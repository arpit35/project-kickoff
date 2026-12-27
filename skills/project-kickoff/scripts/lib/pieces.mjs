// The pieces that Docker and CI are made of. A project names the ones it needs in `pieces` of its kickoff.json; without
// that answer it gets them all, as every project did before there were pieces. assets/pieces.json lists them, with what
// each one needs and the files that come only with it. A text inside a template about a piece stands in a mark
// (parts.mjs), which takes the same expressions.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ASSETS_DIR, isListed, listModules } from './templates.mjs';

const LIST = JSON.parse(readFileSync(path.join(ASSETS_DIR, 'pieces.json'), 'utf8'));

/** `{ name: { module, what, needs, needsOneOf } }`: what is needed comes along; of `needsOneOf` the project names one. */
export const PIECES = LIST.pieces;
/** `{ path or folder with "/" at its end: expression }` */
export const PIECE_FILES = LIST.files;
/** Every name an expression may have besides the parts and the forms: the pieces and the modules. */
export const PIECE_NAMES = [...Object.keys(PIECES), ...listModules()];

const needsOf = (name) => PIECES[name]?.needs ?? LIST.modules[name] ?? [];

/** The names in an expression, such as `api-image+!cache|docker`. */
export const namesIn = (expression) => expression.split(/[|+]/).map((name) => name.replace(/^!/, ''));
/** Whether an expression is true for these names: `|` is one of them, `+` all of them, `!` not this one; `+` binds first. */
export const holds = (expression, holding) =>
  expression
    .split('|')
    .some((all) =>
      all.split('+').every((name) => (name.startsWith('!') ? !holding.includes(name.slice(1)) : holding.includes(name))),
    );

/** What holds for a project: its modules and pieces, with what those need. Everything, as long as `pieces` is no answer. */
export function holdingOf({ pieces, modules = [] } = {}) {
  if (pieces === undefined) return PIECE_NAMES;
  const found = [...modules, ...pieces];
  // The list grows while it is read, so what is needed brings its own needs too.
  for (const name of found) for (const other of needsOf(name)) if (!found.includes(other)) found.push(other);
  return found;
}

/** Whether a project does without a file because it does without the piece that the file belongs to. */
export function isWithoutPiece(file, project) {
  if (project.pieces === undefined) return false;
  const holding = holdingOf(project);
  return Object.entries(PIECE_FILES).some(([entry, all]) => isListed(file, [entry]) && !holds(all, holding));
}

/** What is wrong with the answer, one sentence each. */
export function pieceProblems(pieces = [], modules = []) {
  const unknown = pieces.filter((name) => !Object.hasOwn(PIECES, name));
  const known = Object.entries(PIECES).filter(([, { module }]) => modules.includes(module));
  const there = known.map(([name]) => name).join(', ') || 'none for these modules';
  return [
    ...unknown.map((name) => `"${name}" in "pieces" is no piece: there are ${there}`),
    ...pieces
      .filter((name) => !unknown.includes(name) && !modules.includes(PIECES[name].module))
      .map((name) => `the piece ${name} belongs to the module ${PIECES[name].module}: add it to the modules`),
    ...pieces
      .filter((name) => PIECES[name]?.needsOneOf?.every((other) => !pieces.includes(other)))
      .map((name) => `the piece ${name} needs one of ${PIECES[name].needsOneOf.join(', ')}: add it to the pieces`),
  ];
}

/** The pieces a file comes with, by the entry that names it most exactly. */
function piecesOf(file) {
  const entries = Object.keys(PIECE_FILES).filter((entry) => isListed(file, [entry]));
  const [closest] = entries.sort((a, b) => b.length - a.length);
  return closest ? namesIn(PIECE_FILES[closest]) : [];
}

/**
 * What each piece brings to a project, for a dry run: `[{ piece, what, isAsked, files }]`, with the paths of these that
 * would not come without it or one like it. `isAsked` is false for a piece that came because another one or a module needs
 * it. A piece without files of its own changes the text of others, as `python` does in ci.yml.
 */
export function piecesBrought(paths, project) {
  const { pieces, modules = [] } = project;
  const holding = holdingOf(project);
  const there = paths.filter((file) => !isWithoutPiece(file, project));
  return Object.entries(PIECES)
    .filter(([name, { module }]) => holding.includes(name) && modules.includes(module))
    .map(([piece, { what }]) => ({
      piece,
      what,
      isAsked: pieces === undefined || pieces.includes(piece),
      files: there.filter((file) => piecesOf(file).includes(piece)),
    }));
}
