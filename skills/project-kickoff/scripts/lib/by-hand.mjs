// Files of a newer version that somebody took over by hand. The record still names the older version then, and what else
// came in between is missing without a word. A project keeps only a hash of each file, so this finds those that are as
// the version at hand has them, and not those that a version in between had in another form.
import { versionsAfter } from './changelog.mjs';
import { count } from './cli.mjs';
import { layoutHashOf } from './placing.mjs';

const partOf = ({ from }) => /^modules\/[^/]+/.exec(from)?.[0] ?? 'base';

/** `{ from, files, versions }`: the project's version, the files, and the versions after it up to this one; or null. */
export function takenByHand({ files, record, version, changelog }) {
  const versions = versionsAfter(record.skillVersion, version, changelog);
  if (versions.length === 0) return null;
  const known = new Set(files.filter(({ item }) => record.files[item.to]).map(({ item }) => partOf(item)));
  const isNews = ({ item, hash }) => {
    const recorded = record.files[item.to];
    // A part of the product that is new here was never offered, whatever its version.
    if (!recorded) return known.has(partOf(item));
    if (recorded === hash) return false;
    const layout = record.layouts[item.to];
    return !layout || layout !== layoutHashOf(item.to, item.content);
  };
  const taken = files
    .filter(({ item, status }) => status === 'unchanged' && !item.keepsFolder && !item.isOnlyAnswers)
    .filter(isNews)
    .map(({ item }) => item.to);
  return taken.length > 0 ? { from: record.skillVersion, files: taken.sort(), versions } : null;
}

/** "1.0.2, 1.0.10 and 1.1.0" */
const listed = (names) => [names.slice(0, -1).join(', '), names.at(-1)].filter(Boolean).join(' and ');

/** What was found and what to do about it, for the scaffold and the doctor: `{ found, advice }`. */
export function sayByHand({ from, files, versions }) {
  const here = count(files.length, 'file is here as', 'files are here as');
  return {
    found: `${here} ${versions.at(-1)} has ${files.length === 1 ? 'it' : 'them'}, and skillVersion says ${from}`,
    advice:
      `Somebody took ${files.length === 1 ? 'it' : 'them'} over by hand. ${listed(versions)} did not come through the scaffold, so ` +
      'what else they brought may be missing. Take the versions over with it, in their order: references/upgrading.md.',
  };
}
