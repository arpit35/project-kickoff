// The doctor's checks of the steps that prove a slice: do they read the code there is, and the code the
// plan will write; are their programs here; do the scans know the languages. A step nobody wrote is not
// red, so without these checks a project can be green because nothing was looked at.
import path from 'node:path';
import { loadConfig } from '../../assets/base/research/delivery/tools/lib/config.mjs';
import { scansOf } from '../../assets/base/research/delivery/tools/lib/final.mjs';
import { matcher } from '../../assets/base/research/delivery/tools/lib/globs.mjs';
import { missingPrograms, waysOut } from '../../assets/base/research/delivery/tools/lib/programs.mjs';
import { pathsMeet } from '../../assets/base/research/plan/lib/write-sets.mjs';
import { count } from './cli.mjs';
import { git } from './git.mjs';
import { skip, verdict } from './verdict.mjs';

const LANGUAGES = {
  'C or C++': 'c cc cpp cxx h hpp',
  'C#': 'cs',
  Dart: 'dart',
  Elixir: 'ex exs',
  GDScript: 'gd',
  Go: 'go',
  Java: 'java',
  JavaScript: 'js mjs cjs jsx',
  Kotlin: 'kt kts',
  Lua: 'lua',
  PHP: 'php',
  Python: 'py',
  Ruby: 'rb',
  Rust: 'rs',
  Scala: 'scala',
  Svelte: 'svelte',
  Swift: 'swift',
  TypeScript: 'ts tsx mts cts',
  Vue: 'vue',
  Zig: 'zig',
};
const LANGUAGE_OF = new Map(
  Object.entries(LANGUAGES).flatMap(([name, endings]) => endings.split(' ').map((ending) => [ending, name])),
);
const LOCKFILE =
  /(^|\/)(pnpm-lock\.yaml|package-lock\.json|yarn\.lock|bun\.lockb?|uv\.lock|poetry\.lock|Pipfile\.lock|Cargo\.lock|go\.sum|Gemfile\.lock|composer\.lock|pubspec\.lock|packages\.lock\.json|gradle\.lockfile|Package\.resolved|Podfile\.lock|mix\.lock)$/;

const STEPS_FIX =
  'Write the missing steps into research/delivery/steps/<part>.json, or name the files with the reason under "notChecked".';

function settings(project) {
  try {
    return loadConfig(project.root);
  } catch {
    return null; // the check of the settings says what is wrong with them
  }
}

const SETTINGS = /^research\/delivery\/(steps\/[^/]+|delivery\.config)\.json$/;
const PROSE = ['about', 'why', 'note'];
/** A path in a sentence: words with slashes between them, without patterns, blanks to fill in and addresses. */
const PATH = /(?<![\w./<>*{}$@:-])[\w.@-]+(?:\/[\w.@-]+)+(?![\w./@*<>{}…-])/g;

/** The sentences in a settings file: `[{ where, text }]`. */
function proseOf(value, owner = '') {
  if (Array.isArray(value)) return value.flatMap((entry) => proseOf(entry, owner));
  if (typeof value !== 'object' || value === null) return [];
  const mine = typeof value.id === 'string' ? ` of ${value.id}` : owner;
  return Object.entries(value).flatMap(([key, entry]) =>
    PROSE.includes(key) && typeof entry === 'string'
      ? [{ where: `"${key}"${mine}`, text: entry }]
      : proseOf(entry, mine),
  );
}

/**
 * The paths that the settings name in their sentences and that are not there. Only what begins with a folder of the
 * project counts as a path. What a slice will write, and what git ignores because a command makes it, may be missing.
 */
export function wrongNames(project) {
  const slices = project.json('research/plan/slices.json').value?.slices;
  const toCome = (Array.isArray(slices) ? slices : []).flatMap(({ writeSet }) =>
    Array.isArray(writeSet) ? writeSet : [],
  );
  const items = [];
  for (const file of project.files.filter((name) => SETTINGS.test(name)))
    for (const { where, text } of proseOf(project.json(file).value))
      for (const [found] of text.matchAll(PATH)) {
        const name = found.replace(/[./]+$/, '');
        if (!name.includes('/') || !project.has(name.split('/')[0]) || project.has(name)) continue;
        if (
          toCome.some((pattern) => pathsMeet(pattern, name)) ||
          git(project.root, ['check-ignore', '-q', name]) !== null
        )
          continue;
        items.push(`${file}: ${where} names ${name}, which does not exist`);
      }
  return items;
}

/** The product's code by language: not what the set-up brought, not records, documents or tooling. */
function codeOf(project) {
  const brought = new Set(project.scaffolded);
  const byLanguage = new Map();
  for (const file of project.files) {
    if (brought.has(file) || /^(research|docs|\..*)\/|\.kickoff-new$/.test(file)) continue;
    const language = LANGUAGE_OF.get(path.posix.extname(file).slice(1).toLowerCase());
    if (language) byLanguage.set(language, [...(byLanguage.get(language) ?? []), file]);
  }
  return byLanguage;
}

const patternsOf = (step) => [...step.files, ...step.sources, ...(step.tests ?? []), ...(step.inputs ?? [])];
/** The folder a pattern starts in, "" when it starts at the root. */
const folderOf = (pattern) => pattern.replace(/[*?{].*$/, '').replace(/[^/]*$/, '');

export function checkSteps(project) {
  const config = settings(project);
  if (!config) return skip('the settings are not valid');
  const proving = config.verify.steps.filter(({ proves, off }) => proves && !off);
  const working = proving.filter(({ onlyIf = [] }) => onlyIf.every((file) => project.has(file)));
  const readers = working.map((step) => matcher(patternsOf(step)));
  const isExcused = matcher(config.verify.notChecked.flatMap(({ files }) => files));
  const unread = [];
  for (const [language, files] of codeOf(project)) {
    const missed = files.filter((file) => !isExcused(file) && !readers.some((reads) => reads(file)));
    if (missed.length === 0) continue;
    const more = missed.length > 1 ? ` and ${count(missed.length - 1, 'more file')}` : '';
    unread.push(`${missed[0]}${more} of ${language}: no step reads ${missed.length > 1 ? 'them' : 'it'}`);
  }
  if (unread.length > 0)
    return verdict(unread, {
      bad: 'there is code that no check looks at, so a green run proves nothing for it',
      fix: STEPS_FIX,
    });

  const starts = proving
    .flatMap(patternsOf)
    .filter((pattern) => !pattern.startsWith('!'))
    .map(folderOf);
  const waiting = new Map();
  const slices = project.json('research/plan/slices.json').value?.slices;
  for (const { id, status, writeSet } of Array.isArray(slices) ? slices : []) {
    if (['dropped', 'rejected'].includes(status) || !Array.isArray(writeSet)) continue;
    for (const pattern of writeSet) {
      const folder = folderOf(pattern);
      const top = folder.split('/')[0];
      if (folder === '' || /^(research|docs|\..*)$/.test(top)) continue;
      if (starts.some((start) => folder.startsWith(start) || start.startsWith(folder))) continue;
      waiting.set(top, new Set([...(waiting.get(top) ?? []), id]));
    }
  }
  const items = [...waiting].map(
    ([top, ids]) => `${top}/: no step reads it, and ${[...ids].join(', ')} will write there`,
  );
  return verdict(items, {
    status: 'warn',
    good: `${count(proving.length, 'step')}; all code is read by one`,
    bad: 'the plan writes code that no step would check',
    fix: STEPS_FIX,
  });
}

/** Programs of steps that are not on this machine. Without this check the first milestone is the one to notice. */
export function checkPrograms(project) {
  const config = settings(project);
  if (!config) return skip('the settings are not valid');
  const missing = missingPrograms(config.verify.steps);
  const off = config.verify.steps.filter((step) => step.off).map((step) => `${step.id} (${step.off})`);
  const items = missing.map(({ program, steps, isNoted }) => {
    const who = isNoted ? 'a milestone' : 'every slice';
    return `${program} is not installed; ${who} needs it (${steps.join(', ')})`;
  });
  return verdict(items, {
    good: `every program the steps use is installed${off.length > 0 ? `; taken out by the owner: ${off.join(', ')}` : ''}`,
    bad: `${count(items.length, 'program is', 'programs are')} not installed`,
    fix: `${waysOut(missing)}.`,
  });
}

/** Languages and lockfiles without a scan. One that was answered is shown as decided, and not asked for again. */
export function checkScans(project) {
  const config = settings(project);
  if (!config) return skip('the settings are not valid');
  const { reads, whyNot } = scansOf(config.verify);
  const items = [];
  const decided = new Map(); // the reason, with what it was given for
  const judge = (name, files, item) => {
    if (files.some(reads)) return;
    const open = files.find((file) => whyNot(file) === null);
    if (open) return items.push(item(open));
    for (const why of new Set(files.map(whyNot).filter(Boolean))) decided.set(why, [...(decided.get(why) ?? []), name]);
  };
  for (const [name, files] of [...codeOf(project)].sort())
    judge(name, files, (file) => `${name} (${file}): no scan has rules for it`);
  for (const file of project.files.filter((name) => LOCKFILE.test(name)))
    judge(file, [file], () => `${file}: no audit names it`);
  const answered = [...decided].map(([why, names]) => `${names.join(', ')} (${why})`).join('; ');
  const also = answered && `; decided: ${answered}`;
  return verdict(items, {
    status: 'warn',
    good: `the scans know every ${answered ? 'other ' : ''}language and lockfile${also}`,
    bad: `${count(items.length, 'language or lockfile', 'languages or lockfiles')} without a scan${also}`,
    fix: 'Name rules for it, and its files, under "scan" in research/delivery/steps/<part>.json. When there are none, name the files with the reason under "notScanned" there.',
  });
}
