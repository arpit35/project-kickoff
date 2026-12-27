// What a run would bring that is new, in groups that somebody can judge: a piece of Docker or CI, or a folder of a
// module. A list of eighty paths is approved without being read.
import path from 'node:path';
import { piecesBrought } from './pieces.mjs';
import { isListed } from './templates.mjs';

const folderOf = (file) => `${path.posix.dirname(file)}/`.replace(/^\.\/$/, '');

/** "docker: infra/docker/", or "base: docs/" */
function placeOf({ from, to }) {
  const [tree, module] = from.split('/');
  const [first, second] = folderOf(to).split('/');
  return `${tree === 'modules' ? module : 'base'}: ${second ? `${first}/${second}/` : first ? `${first}/` : 'the top folder'}`;
}

/**
 * `[{ name, what, files, isUnwanted }]` for the new files among `templates`. `product` is the project's form, parts,
 * modules and pieces, `leftOut` the paths it does without. A group is unwanted when the project has left out every other
 * file of it.
 */
export function groupsOf(newFiles, templates, product, leftOut) {
  const paths = templates.map(({ to }) => to);
  const isNew = (file) => newFiles.includes(file);
  const isOut = (file) => isListed(file, leftOut);
  const groups = piecesBrought(paths, product).map(({ piece, what, files }) => ({ name: piece, what, all: files }));
  const inPieces = new Set(groups.flatMap(({ all }) => all));
  const places = Map.groupBy(
    templates.filter(({ to }) => !inPieces.has(to)),
    placeOf,
  );
  for (const [name, items] of places) groups.push({ name, all: items.map(({ to }) => to) });
  return groups
    .map(({ all, ...group }) => {
      const others = all.filter((file) => !isNew(file));
      return { ...group, files: all.filter(isNew), isUnwanted: others.length > 0 && others.every(isOut) };
    })
    .filter(({ files }) => files.length > 0);
}
