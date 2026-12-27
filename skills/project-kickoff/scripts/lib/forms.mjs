// The two forms of the set-up. "whole" brings everything. "lean" is the same process with the same tools, without
// what a small project never opens. This list is the only place that says what that is: the scaffold, the doctor,
// check-skill and the tests all read it. A text that speaks of such a file stands in a mark (parts.mjs).
import { partsOfModules } from './parts.mjs';
import { isWithoutPiece } from './pieces.mjs';
import { isListed } from './templates.mjs';

/**
 * What lean leaves out. `files` is a path, a folder that ends in "/", or a pattern. `neededBy` names the parts of a
 * product and the modules that use the files, and then they come in lean too; without it nobody else opens them.
 */
export const LEAN_WITHOUT = [
  {
    files: /^research\/(.+\/)?([^/]+\.test|testing(-[a-z]+)*)\.mjs$/,
    what: "the tools' own tests", // with their helpers: only somebody who changes a tool runs them
  },
  { files: /^research\/(artifact\/|artifact-requirements\.md$)/, what: 'the review page' },
  { files: 'docs/architecture/', what: 'the page that says what goes into docs/architecture/' },
  { files: '.editorconfig', what: 'the settings for editors' },
  { files: 'docs/design/', what: 'the rules for a design', neededBy: ['screens'] },
  { files: 'docs/runbooks/', what: 'the templates for runbooks', neededBy: ['server', 'docker'] },
  { files: 'docs/security/', what: 'the security register', neededBy: ['server'] },
  { files: '.env.example', what: 'the list of variables', neededBy: ['screens', 'server', 'docker'] },
];

const holds = ({ files }, file) => (typeof files === 'string' ? isListed(file, [files]) : files.test(file));
const isNeeded = ({ neededBy = [] }, { parts = [], modules = [] }) =>
  [...parts, ...partsOfModules(modules), ...modules].some((name) => neededBy.includes(name));

const isOutOfTheForm = (file, project, list) =>
  project.form === 'lean' && list.some((entry) => holds(entry, file) && !isNeeded(entry, project));

/** Whether a project does without a file, by its form or by its pieces. `project` is `{ form, parts, modules, pieces }`. */
export const isLeftOut = (file, project, list = LEAN_WITHOUT) =>
  isOutOfTheForm(file, project, list) || isWithoutPiece(file, project);

/** What the form left out of these paths, for the report: `[{ what, files }]`, with the number of files. */
export const leftOutOf = (paths, project) =>
  LEAN_WITHOUT.map((entry) => ({
    what: entry.what,
    files: paths.filter((file) => isOutOfTheForm(file, project, [entry])).length,
  })).filter(({ files }) => files > 0);

/** The entries of these paths that a product with these parts and modules hardly needs, in any form. */
export const hardlyNeeded = (paths, project) =>
  LEAN_WITHOUT.filter(
    (entry) => entry.neededBy && !isNeeded(entry, project) && paths.some((file) => holds(entry, file)),
  ).map(({ files }) => files);
