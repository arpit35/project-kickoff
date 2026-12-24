// For check-skill: what each kind of project (CASES in parts.mjs) gets of the templates, and what is wrong there.
import { isLeftOut } from './forms.mjs';
import { shapeProblems } from './markdown.mjs';
import { CASES, FORMS, PARTS, caseName, formOf, hasMarks, partsOfModules, resolveMarks } from './parts.mjs';

/** The part of a project tree (project path to template) that a project of this case gets: lean leaves files out. */
export const treeFor = (tree, names, modules) =>
  new Map([...tree].filter(([to]) => !isLeftOut(to, { form: formOf(names), parts: names, modules })));

/** The module a template belongs to, as a list; none for the base. */
export const moduleOf = (file) => [/^assets\/modules\/([^/]+)\//.exec(file)?.[1]].filter(Boolean);

/** The kinds of project in which these modules can stand: a module brings its parts, so it is never without them. */
export const casesWith = (modules) =>
  CASES.filter((names) => partsOfModules(modules).every((part) => names.includes(part)));

/** The cases next to this one: the whole form instead of the lean one, or one part less. */
const simplerThan = (names) =>
  names
    .filter((name) => name !== 'whole')
    .map((one) => (one === 'lean' ? names.with(-1, 'whole') : names.filter((name) => name !== one)));

/** What `find` has in these cases, as `[{ names, …item }]`. An item that a simpler case has too is not told again. */
export function inCases(cases, find, key) {
  const found = new Map(cases.map((names) => [names.join(), find(names)]));
  const isKnown = (names, item) =>
    simplerThan(names).some((other) => found.get(other.join())?.some((one) => one[key] === item[key]));
  return cases.flatMap((names) =>
    found
      .get(names.join())
      .filter((item) => !isKnown(names, item))
      .map((item) => ({ ...item, names })),
  );
}

const isEmptyTable = ({ what }) => what === 'a table without rows';

/** What is wrong with the marks of a template, and with its page once they are resolved, in every case. */
export function markProblems(file, text) {
  if (!hasMarks(text)) return [];
  if (!file.endsWith('.tmpl')) return [`${file}: its marks stay as they are, because the file does not end in .tmpl`];
  const { problems } = resolveMarks(text, []);
  if (problems.length > 0) return problems.map(({ line, what }) => `${file}:${line}  ${what}`);
  if (!file.endsWith('.md.tmpl')) return [];
  // A table that has no row in the template itself is filled by the project; one that a mark empties is a mistake.
  const emptyAnyway = shapeProblems(resolveMarks(text, [...PARTS, ...FORMS]).text).filter(isEmptyTable).length;
  const shapeOf = (names) => {
    const found = shapeProblems(resolveMarks(text, names).text);
    return found.filter(isEmptyTable).length > emptyAnyway ? found : found.filter((problem) => !isEmptyTable(problem));
  };
  return inCases(casesWith(moduleOf(file)), shapeOf, 'what').map(
    ({ names, line, what }) => `${file}: for a product with ${caseName(names)}, line ${line} there: ${what}`,
  );
}
