#!/usr/bin/env node
// Copies the kickoff templates into a project, in two stages. It never overwrites what somebody wrote, and of
// git it only reads.
import { existsSync, lstatSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { checkAnswers, orderAnswers, readAnswersFile, today } from './lib/answers.mjs';
import { UsageError, isMain, readArgs, runMain } from './lib/cli.mjs';
import { isInside, readText, realPathOf } from './lib/files.mjs';
import { isLeftOut, leftOutOf } from './lib/forms.mjs';
import { filesOf, insideBiggerRepository, trackedBy, trackedFiles } from './lib/git.mjs';
import { rulesOf, withoutHiding } from './lib/gitignore.mjs';
import { attributesFor, foreignFiles, hasHabits, ownFolders } from './lib/habits.mjs';
import { skillVersion } from './lib/markdown.mjs';
import { notesOn } from './lib/notes.mjs';
import { formerlyOf } from './lib/old-answers.mjs';
import { GITIGNORE, NEW_SUFFIX, checkPlace, decide, jsonOf, writeFile, writeOwn } from './lib/placing.mjs';
import { FORMS, partsOf } from './lib/parts.mjs';
import { isOnlyAnswers, partsOrAll, render } from './lib/rendering.mjs';
import { MEANING, formatReport } from './lib/report.mjs';
import { sizeOf } from './lib/size.mjs';
import { FULL, RESEARCH, STAGES, listStage } from './lib/stages.mjs';
import { ASSETS_DIR, PLACEHOLDERS, SKILL_DIR, isListed, listModules, unmetNeeds } from './lib/templates.mjs';

export { formatReport };

export const ANSWERS_FILE = 'research/kickoff.json';
/** What earlier runs did, so that a later one knows a file the project changed on purpose from a file whose
 *  template changed: the skill's version, the stage, the answers, a hash of each template as it was offered, and what
 *  was left out. */
export const RECORD_FILE = 'research/.kickoff-files.json';
const TOOLS_README = 'research/delivery/tools/README.md';

const HELP = `Copies the kickoff templates into a project folder, in two stages.

  node scaffold.mjs --target <dir> --stage research [--dry-run]    before the research: only what it needs
  node scaffold.mjs --target <dir> [--modules a,b] [--dry-run]     when the owner goes on: everything else

The answers of the intake lie in <dir>/${ANSWERS_FILE}: write them there first. With --answers they come from
another file and are saved there.

  --target <dir>       the project folder; it is made when it does not exist
  --answers <file>     another file with the answers
  --stage research     the small set: the brief, the ledger, the folders and rules for the notes, two agents
  --modules <a,b>      modules to add to the ones the answers and the project already have
  --dry-run            say what would happen and write nothing. It ends with the size of both forms: how many files
                       and lines would come. The first three answers are enough for that
  --json               every file, for a program; the summary without it is the one to read
  --assets <dir>       another template folder (for tests)

The answers, all of them:

  {
    "projectName": "Tidepool",
    "projectSlug": "tidepool",
    "tagline": "A shared habit tracker for small groups",
    "defaultBranch": "main",
    "maxAgents": 3,
    "modules": [],
    "parts": ["screens", "server", "remote"],
    "form": "whole",
    "nodeVersion": "24",
    "pythonVersion": "3.14",
    "githubOwner": "tidepool-app",
    "leftOut": []
  }

The first three are all that the research stage needs. After it:
  parts            what the product consists of: "screens", which people look at in a browser or an app, and "server",
                   which runs and answers others; and "remote" when its repository is online too, with checks there.
                   [] for a command line tool or a library that is only here. The texts then speak only of what there
                   is. The modules say it for what they bring, github for the remote; a part that comes later is
                   added here
  form             "whole" (when nothing is said) or "lean": the same process with the same tools, without the tools'
                   own tests, the review page and pages that a small project never opens. A lean project gets the rest
                   when it is set to "whole" and this runs again; nothing is ever taken away
  nodeVersion      always: the Node that runs the project's own scripts, here and in CI, whatever the product is
                   written in. Look up the current long-term-support version
  pythonVersion    with the module backend-python
  githubOwner      with the module github. Not known yet? Leave the module out for now and add it later
  leftOut          files of the templates that this project does without; a folder ends in "/"

A file that exists is never overwritten, unless it is still exactly as an earlier run wrote it. When it differs,
the new version is written beside it as <name>${NEW_SUFFIX}, for an agent to merge. Only .gitignore gets its
missing lines at its end, so that no key is committed before that. In a repository that has files of its own, no
line is added that would hide a kind of file it tracks, .gitattributes covers only the folders that come with the
kickoff, and .editorconfig is left out. Run it again whenever you like, also to add a module.
When an answer changes, such as the tagline of an idea that took another direction, change it in the answers and run
this again: files that nobody has touched follow, and doctor.mjs names the others while they hold the old words.
Exit codes: 0 done, 1 a file could not be written, 2 wrong use or refused (nothing was written).`;

function checkTarget(target) {
  const real = realPathOf(target);
  if (existsSync(real) && !lstatSync(real).isDirectory()) throw new UsageError(`the target ${target} is not a folder`);
  if (isInside(realPathOf(SKILL_DIR), real))
    throw new UsageError('the target is inside the skill itself; choose the project folder');
  if (real === path.parse(real).root || isInside(real, realPathOf(homedir()))) {
    throw new UsageError(`the target ${real} is not a project folder but a drive or a home folder`);
  }
  const inside = insideBiggerRepository(real);
  if (inside) throw new UsageError(inside);
  return real;
}

/** Stands before each hash in the record: a secret scan takes `"tokens.css": "<hash>"` for a token. */
const MARK = 'sha256:';
const mapValues = (map, change) => Object.fromEntries(Object.entries(map).map(([key, value]) => [key, change(value)]));

function readRecord(target) {
  const file = path.join(target, RECORD_FILE);
  const {
    skillVersion: version,
    files,
    stage,
    form,
    answers = {},
    formerly,
    habits = false,
    ignoreRules,
  } = existsSync(file) ? readAnswersFile(file) : {};
  const isMap = files && typeof files === 'object' && !Array.isArray(files);
  return {
    skillVersion: typeof version === 'string' ? version : null,
    files: isMap ? mapValues(files, (hash) => String(hash).replace(MARK, '')) : {},
    // A record from before there were stages is one of the full set.
    stage: isMap ? (stage ?? FULL) : null,
    form: FORMS.includes(form) ? form : 'whole',
    answers,
    formerly,
    habits,
    ignoreRules: Array.isArray(ignoreRules) ? ignoreRules : [],
  };
}

function chooseModules(names, assetsDir) {
  const known = listModules(assetsDir);
  const chosen = [...new Set(names)].sort();
  const unknown = chosen.filter((name) => !known.includes(name));
  if (unknown.length > 0) {
    throw new UsageError(
      `unknown module ${unknown.map((name) => `"${name}"`).join(', ')}; there are: ${known.join(', ') || 'none'}`,
    );
  }
  const unmet = unmetNeeds(chosen);
  if (unmet.length > 0) throw new UsageError(unmet);
  return chosen;
}

/**
 * Fits the shared files to what is there. A repository keeps its habits: no line of .gitignore hides a kind
 * of file it tracks, and where it has files of its own, the rules for line ends cover only our folders and
 * there is no .editorconfig.
 */
function fitToProject(target, items, record, stage) {
  const tracked = trackedFiles(target);
  // Code that is not committed yet has a form too, and the first commit would change it.
  const foreign = foreignFiles(filesOf(target), Object.keys(record.files));
  // Once everything is placed, the files are those of the project we set up.
  const habits = record.stage === FULL ? record.habits : hasHabits(foreign);
  const paths = items.map(({ to }) => to);
  const folders = habits ? ownFolders(paths, foreign) : [];
  const keepTheirs = (item) => {
    const isTheirs = !record.files[item.to] && existsSync(path.join(target, item.to));
    return stage === RESEARCH && isTheirs ? { ...item, notHere: 'the project has one' } : item;
  };
  const fit = {
    'CLAUDE.md': keepTheirs,
    'README.md': keepTheirs,
    [GITIGNORE](item, text) {
      if (tracked.length === 0) return item;
      const kept = withoutHiding(text, (rules) => trackedBy(target, rules));
      return { ...item, content: Buffer.from(kept.text), heldBack: kept.leftOut };
    },
    '.gitattributes': (item, text) =>
      habits ? { ...item, content: Buffer.from(attributesFor(folders, text)), isHeldToFolders: true } : item,
    '.editorconfig': (item) =>
      habits ? { ...item, notHere: 'this repository has files of its own, and they keep their form' } : item,
  };
  const fitted = items.map((item) =>
    Object.hasOwn(fit, item.to) ? fit[item.to](item, item.content.toString('utf8')) : item,
  );
  return { items: fitted, habits };
}

/** The answers, checked and completed with what earlier runs saved: `{ answers, missing, warnings, isDerived }`. */
function readAnswers({ target, answersFile, modules, record, assetsDir }) {
  const ownAnswers = path.join(target, ANSWERS_FILE);
  if (!answersFile && !existsSync(ownAnswers))
    throw new UsageError(`there are no answers yet: write them into ${ownAnswers}, or name their file with --answers`);
  const earlier = existsSync(ownAnswers) ? readAnswersFile(ownAnswers) : {};
  const raw = readAnswersFile(answersFile ?? ownAnswers);
  const listOf = (value) => (Array.isArray(value) ? value : []);
  const wantedModules = [...listOf(raw.modules), ...modules, ...listOf(earlier.modules)];
  const { answers, problems, warnings, missing } = checkAnswers(raw, wantedModules);
  if (problems.length > 0) throw new UsageError([...problems, ...warnings]);
  const saved = checkAnswers(earlier).answers;
  answers.date ??= saved.date ?? record.answers.date ?? today();
  answers.modules = chooseModules(wantedModules, assetsDir);
  const isDerived = answers.parts === undefined && saved.parts === undefined;
  answers.parts = partsOf([answers.parts, saved.parts], answers.modules);
  answers.form ??= saved.form ?? record.form;
  if (record.stage === FULL && record.form === 'whole' && answers.form === 'lean')
    throw new UsageError(
      'the project has the whole set-up already, and this script takes no file away: set "form" back to "whole" in ' +
        `${ANSWERS_FILE}. A file that the project does without can be deleted and named in "leftOut"`,
    );
  const leftOut = [...new Set([...(answers.leftOut ?? []), ...(saved.leftOut ?? [])])].sort();
  if (leftOut.length > 0) answers.leftOut = leftOut;
  return { answers, missing, warnings, isDerived };
}

/** What a run with these answers would do, file by file. Writes nothing; refuses what cannot be done. */
function planRun({ target, answers, missing, record, stage, dryRun, assetsDir }) {
  const { leftOut = [] } = answers;
  const templates = listStage(stage, answers.modules, assetsDir);
  if (templates.length === 0) throw new UsageError(`there are no templates in ${assetsDir}`);
  const product = { form: answers.form, parts: partsOrAll(answers), modules: answers.modules };
  const ofTheForm = templates.filter(({ to }) => !isLeftOut(to, product));
  const without = ofTheForm.filter(({ to }) => isListed(to, leftOut));
  const { items: rendered, lacking } = render(
    ofTheForm.filter((template) => !without.includes(template)),
    answers,
    { missing, stage, dryRun },
  );
  const { items: fitted, habits } = fitToProject(target, rendered, record, stage);
  const items = fitted.map((item) => ({ ...item, isOnlyAnswers: isOnlyAnswers(item, record, stage, answers) }));
  const checkedDirs = new Set();
  const inTheWay = [ANSWERS_FILE, RECORD_FILE, ...items.map((item) => item.to)]
    .map((relative) => checkPlace(target, relative, checkedDirs))
    .filter(Boolean);
  const own = items.find((item) => [ANSWERS_FILE, RECORD_FILE].includes(item.to));
  if (own) inTheWay.push(`template ${own.from} writes ${own.to}, which this script owns`);
  if (inTheWay.length > 0) throw new UsageError(inTheWay);

  const grows = stage === FULL && record.stage === RESEARCH;
  const why = `"leftOut" in ${ANSWERS_FILE} names it`;
  const files = [
    ...items.map((item) => ({ item, ...decide(target, item, record, { grows }) })),
    ...without.map((item) => ({ item, status: 'left out', why })),
  ];
  return {
    files,
    lacking,
    formDoesWithout: leftOutOf(
      templates.map(({ to }) => to),
      product,
    ),
    own: {
      [ANSWERS_FILE]: orderAnswers(answers),
      [RECORD_FILE]: recordOf(files, record, { stage, habits, answers, version: versionOf(assetsDir) }),
    },
  };
}

/** The size of what a planned run writes, its own two files included. */
const sizeOfRun = (target, { files, own }) =>
  sizeOf(target, [
    ...files.filter(({ write }) => write).map(({ write, item, content = item.content }) => ({ path: write, content })),
    ...Object.entries(own).map(([file, value]) => ({ path: file, content: Buffer.from(jsonOf(value)) })),
  ]);

/**
 * Copies the templates. Every check runs before the first write, so a refusal changes nothing.
 * @returns the report: `{ target, stage, form, dryRun, modules, answers, files, counts, sizes, warnings }`
 */
export function scaffold({
  target: wanted,
  answersFile,
  modules = [],
  stage = FULL,
  dryRun = false,
  assetsDir = ASSETS_DIR,
}) {
  if (!STAGES.includes(stage)) throw new UsageError(`--stage takes research, not "${stage}"; without it all is placed`);
  const target = checkTarget(wanted);
  const record = readRecord(target);
  if (stage === RESEARCH && record.stage === FULL)
    throw new UsageError('the project has the full set already: leave --stage out');
  const { answers, missing, warnings, isDerived } = readAnswers({ target, answersFile, modules, record, assetsDir });
  const version = versionOf(assetsDir);
  if (version && record.stage && record.skillVersion !== version)
    warnings.push(
      `the project was set up with ${record.skillVersion ?? 'an older version'} of this skill, this is ${version}: do what "Taking over a newer version of the skill" in ${TOOLS_README} says`,
    );
  const everything = listStage(FULL, answers.modules, assetsDir);
  for (const entry of answers.leftOut ?? [])
    if (!everything.some(({ to }) => isListed(to, [entry])))
      warnings.push(`leftOut names ${entry}, which no template writes`);

  const planFor = (form) =>
    planRun({ target, answers: { ...answers, form }, missing, record, stage, dryRun, assetsDir });
  const plan = planFor(answers.form);
  const { files, own, lacking, formDoesWithout } = plan;
  const isFirst = record.stage !== FULL;
  warnings.push(...notesOn({ target, answers, files, stage, dryRun, isFirst, isDerived, lacking }));
  // The form is a choice until the whole set-up is there, so a dry run tells what each of the two would bring.
  const hasChoice = stage === FULL && !(record.stage === FULL && answers.form === 'whole');
  const sizeFor = (form) => ({ form, ...sizeOfRun(target, form === answers.form ? plan : planFor(form)) });
  const sizes = dryRun ? (hasChoice ? FORMS : [answers.form]).map(sizeFor) : undefined;
  if (!dryRun) {
    for (const file of files) if (file.write) writeFile(target, file);
    for (const [file, value] of Object.entries(own)) writeOwn(target, file, value);
  }
  const counts = Object.fromEntries(
    Object.keys(MEANING).map((status) => [status, files.filter((file) => file.status === status).length]),
  );
  return {
    target,
    stage,
    dryRun,
    modules: answers.modules,
    parts: answers.parts,
    form: answers.form,
    formDoesWithout,
    answers: orderAnswers(answers),
    counts,
    ...(sizes ? { sizes } : {}),
    files: files.map(({ item, status, write, added, why: reason }) => ({
      path: item.to,
      status,
      ...(reason ? { why: reason } : {}),
      ...(write && write !== item.to ? { written: write } : {}),
      ...(added ? { added } : {}),
      ...(item.heldBack?.length ? { heldBack: item.heldBack } : {}),
    })),
    warnings,
  };
}

/** The answers that stand in files. */
const usedIn = (answers) =>
  Object.fromEntries([...new Set(Object.values(PLACEHOLDERS))].sort().map((key) => [key, answers[key]]));

/** The version of the skill whose templates these are. */
const versionOf = (assetsDir) => skillVersion(readText(path.join(assetsDir, '..', 'SKILL.md')));

/** The record after a run: what earlier ones offered stays in it. */
function recordOf(files, earlier, { stage, habits, answers, version }) {
  const byPath = (entries) => Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1)));
  const offered = { ...earlier.files };
  for (const { item, hash } of files) if (hash) offered[item.to] = hash;
  const formerly = formerlyOf(earlier, answers);
  const ignore = files.find(({ item }) => item.to === GITIGNORE)?.item.content?.toString('utf8') ?? '';
  return {
    about: 'Written by the project-kickoff scaffold: a hash of each template as it was last offered. Keep it in git.',
    ...(version ? { skillVersion: version } : {}),
    stage,
    form: answers.form,
    answers: usedIn(answers),
    ...(Object.keys(formerly).length > 0 ? { formerly } : {}),
    habits,
    ignoreRules: [...new Set([...earlier.ignoreRules, ...rulesOf(ignore)])].sort(),
    notPlaced: byPath(files.filter(({ item }) => item.notHere).map(({ item }) => [item.to, item.notHere])),
    files: byPath(Object.entries(mapValues(offered, (hash) => `${MARK}${hash}`))),
  };
}

function main(argv) {
  const args = readArgs(argv, {
    target: { type: 'string' },
    answers: { type: 'string' },
    modules: { type: 'string' },
    stage: { type: 'string' },
    assets: { type: 'string' },
    'dry-run': { type: 'boolean' },
    json: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  });
  if (args.help) {
    console.log(HELP);
    return 0;
  }
  if (!args.target) throw new UsageError('--target is missing: the project folder');
  const report = scaffold({
    target: args.target,
    answersFile: args.answers,
    modules: (args.modules ?? '')
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean),
    stage: args.stage ?? FULL,
    dryRun: args['dry-run'],
    assetsDir: args.assets ? path.resolve(args.assets) : ASSETS_DIR,
  });
  console.log(args.json ? JSON.stringify(report, null, 2) : formatReport(report));
  return 0;
}

if (isMain(import.meta.url)) await runMain('scaffold', main);
