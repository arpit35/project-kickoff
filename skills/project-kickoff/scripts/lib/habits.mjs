// What a repository that has files of its own keeps as it is: which files count as its own, and the rules for
// line ends, which then cover only the folders that the kickoff brings.
import { rulesOf } from './gitignore.mjs';

/** What a host or a person puts into an empty folder: notes, sketches, a licence. Where nothing else is, there
 *  are no habits yet. */
const FIRST_FILES =
  /^(\.git(ignore|attributes|keep)|\.editorconfig|[^/]+\.(md|txt|pdf|docx?|xlsx?|pptx?|png|jpe?g|webp)|(licen[sc]e|copying|notice|authors)[^/]*)$/i;

/** The files that did not come with the kickoff. `placed` are the paths that did. */
export const foreignFiles = (files, placed) =>
  files.filter((file) => !file.startsWith('research/') && !file.endsWith('.kickoff-new') && !placed.includes(file));

export const hasHabits = (foreign) => foreign.some((file) => !file.startsWith('.claude/') && !FIRST_FILES.test(file));

/** The highest folders of `files` in which no file of the repository lies, each with "/" at its end. */
export function ownFolders(files, foreign, inside = '') {
  const folders = new Set(
    files
      .filter((file) => file.startsWith(inside) && file.slice(inside.length).includes('/'))
      .map((file) => file.slice(0, file.indexOf('/', inside.length) + 1)),
  );
  const isShared = (folder) => foreign.some((file) => file.toLowerCase().startsWith(folder.toLowerCase()));
  return [...folders].sort().flatMap((folder) => (isShared(folder) ? ownFolders(files, foreign, folder) : [folder]));
}

/** The rules of a .gitattributes template, held to these folders. A rule for a kind of file anywhere is left out. */
export function attributesFor(folders, template) {
  const rules = rulesOf(template).flatMap((rule) => {
    const [pattern, ...attributes] = rule.split(/\s+/);
    const inFolder = (folder) => `${folder}** ${attributes.join(' ')}`;
    if (pattern === '*') return folders.map(inFolder);
    if (folders.some((folder) => pattern.startsWith(folder))) return [rule];
    // The folder of the rule is shared with the repository: the rule holds for our part of it.
    const wide = /^(.+\/)\*\*$/.exec(pattern)?.[1];
    return wide ? folders.filter((folder) => folder.startsWith(wide)).map(inFolder) : [];
  });
  return (
    '# Only the folders that came with the project kickoff. The files that were here before keep their line ends.\n' +
    `${rules.join('\n')}\n`
  );
}
