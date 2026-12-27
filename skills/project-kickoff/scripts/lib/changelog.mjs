// The changelog lies in the skill's own folder: a skill that is copied or installed as a plugin brings nothing else, and
// a project that takes over a newer version has to read what changed since its own.
const FILE = 'CHANGELOG.md';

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
