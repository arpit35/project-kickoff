// The changelog lies in the skill's own folder: a skill that is copied or installed as a plugin brings nothing else, and
// a project that takes over a newer version has to read what changed since its own.
const FILE = 'CHANGELOG.md';

const numbersOf = (version) => version.split('.').map(Number);

/** Below 0 when `a` is the older version, 0 when they are one. */
export function compareVersions(a, b) {
  const [left, right] = [numbersOf(a), numbersOf(b)];
  const at = left.findIndex((number, index) => number !== right[index]);
  return at === -1 ? left.length - right.length : left[at] - (right[at] ?? -1);
}

/** The versions after `from` up to `to`, the oldest first; none when one of the two is not known or `from` is no older. */
export function versionsAfter(from, to, text) {
  if (!from || !to || compareVersions(from, to) >= 0) return [];
  const named = [...(text ?? '').matchAll(/^## (\d+(?:\.\d+)+)\s*$/gm)].map(([, name]) => name);
  return [...new Set([...named, to])]
    .filter((name) => compareVersions(name, from) > 0 && compareVersions(name, to) <= 0)
    .sort(compareVersions);
}

/** What is wrong with it for this version, one sentence each. `text` is '' when the file is missing. */
export function changelogProblems(text, version) {
  if (!text) return [`${FILE} is missing: nobody can tell what a newer version changes`];
  const sections = [...text.matchAll(/^## (.+)\n([^]*?)(?=^## |(?![^]))/gm)].map(([, name, body]) => ({ name: name.trim(), body }));
  const [first] = sections.filter(({ name }) => name !== 'Unreleased');
  if (!first || first.name !== version)
    return [`${FILE}: the newest section is ${first?.name ?? 'missing'}, SKILL.md says ${version}`];
  return /\bby hand\b/i.test(first.body)
    ? []
    : [`${FILE}: the section ${version} does not say what a project has to do by hand; "By hand: nothing." is an answer`];
}
