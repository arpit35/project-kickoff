#!/usr/bin/env node
// Copies the kickoff templates into a project, in two stages. It never overwrites what somebody wrote, and of
// git it only reads.
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { ANSWERS_FILE, checkAnswers, orderAnswers, readAnswersFile, today } from './lib/answers.mjs';
import { groupsOf } from './lib/brought.mjs';
import { sayByHand, takenByHand } from './lib/by-hand.mjs';
import { UsageError, isMain, readArgs, runMain } from './lib/cli.mjs';
import { earlierTexts } from './lib/earlier.mjs';
import { isInside, readText, realPathOf } from './lib/files.mjs';
import { isLeftOut, leftOutOf } from './lib/forms.mjs';
import { filesOf, insideBiggerRepository, lineEndsOf, trackedBy, trackedFiles } from './lib/git.mjs';
import { withoutHiding } from './lib/gitignore.mjs';
import { attributesFor, foreignFiles, hasHabits, ownFolders } from './lib/habits.mjs';
import { changeBetween, joinAll } from './lib/joining.mjs';
import { joinLeftOut, leaveOut, pathsOf, whyNotPlaced } from './lib/leaving.mjs';
import { skillVersion } from './lib/markdown.mjs';
import { notesOn } from './lib/notes.mjs';
import { pieceProblems } from './lib/pieces.mjs';
import { GITIGNORE, NEW_SUFFIX, checkPlace, decideAll, jsonOf, writeFile, writeOwn } from './lib/placing.mjs';
import { FORMS, partsOf } from './lib/parts.mjs';
import { RECORD_FILE, readRecord, recordOf } from './lib/record.mjs';
import { isOnlyAnswers, partsOrAll, render } from './lib/rendering.mjs';
import { MEANING, formatChange, formatReport } from './lib/report.mjs';
import { sizeOf } from './lib/size.mjs';
import { FULL, RESEARCH, STAGES, listStage } from './lib/stages.mjs';
import { ASSETS_DIR, SKILL_DIR, isListed, listModules, unmetNeeds } from './lib/templates.mjs';

export { ANSWERS_FILE, RECORD_FILE, formatReport };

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
  --previous <dir>     for a newer version of the skill: a copy of the one that set the project up. A run then says of
                       each file that both sides changed whether the two collide, and puts what does not collide into
                       the project's file. <skill>/references/upgrading.md has the steps
  --diff <path>        with --previous: what the skill changed in this file, and where that collides. Writes nothing
  --leave-out <path>   with --why "<reason>": the project does without this file, for good; with --until <slice or
                       milestone>: it comes then. Writes the answer and nothing else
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
    "pieces": ["database", "api-image"],
    "leftOut": [],
    "later": {}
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
  pieces           what Docker and CI are made of: <skill>/assets/pieces.json names each piece. Without this answer all
                   of them come
  leftOut          files of the templates that this project does without; a folder ends in "/". Better with the reason:
                   { "path": "docs/x.md", "why": "…" }
  later            files that wait for a slice or a milestone: { "docs/x.md": "S-004" }

A file that exists is never overwritten, unless it is still as an earlier run wrote it, but for its layout. When it
differs, the new version is written beside it as <name>${NEW_SUFFIX}, for an agent to merge; with --previous only
when the two collide. .gitignore gets its missing lines at its end, so that no key is committed before that. In a
repository that has files of its own, no line is added that would hide a kind of file it tracks, .gitattributes covers
only what comes with the kickoff, and .editorconfig is left out; the run names what it held back. Run it again whenever
you like, also to add a module.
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
    '.gitattributes'(item, text) {
      if (!habits) return item;
      const held = attributesFor(folders, text, (pattern) => lineEndsOf(target, pattern));
      return { ...item, content: Buffer.from(held.text), isHeldToFolders: true, notTaken: held.notTaken };
    },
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
  const leftOut = joinLeftOut(answers.leftOut ?? [], saved.leftOut ?? []);
  if (leftOut.length > 0) answers.leftOut = leftOut;
  if (saved.later || answers.later) answers.later = { ...saved.later, ...answers.later };
  answers.pieces ??= saved.pieces;
  const wrong = pieceProblems(answers.pieces, answers.modules);
  if (wrong.length > 0) throw new UsageError(wrong);
  return { answers, missing, warnings, isDerived };
}

const productOf = (answers) => ({
  form: answers.form,
  parts: partsOrAll(answers),
  modules: answers.modules,
  pieces: answers.pieces,
});

/** What a run with these answers would do, file by file. Writes nothing; refuses what cannot be done. */
function planRun({ target, answers, missing, record, stage, dryRun, assetsDir, earlier, only }) {
  const templates = listStage(stage, answers.modules, assetsDir);
  if (templates.length === 0) throw new UsageError(`there are no templates in ${assetsDir}`);
  const product = productOf(answers);
  const ofTheForm = templates.filter(({ to }) => !isLeftOut(to, product));
  // What waits for its slice counts as here once somebody has brought it.
  const whyNot = ({ to }) =>
    whyNotPlaced(to, existsSync(path.join(target, to)) ? { leftOut: answers.leftOut } : answers);
  const without = ofTheForm.filter(whyNot);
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
  const files = [
    ...decideAll(target, items, record, { grows, earlier, only }),
    ...without.map((item) => ({ item, status: 'left out', why: whyNot(item), isAnswered: true })),
  ];
  return {
    files,
    lacking,
    ofTheForm,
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
 * @returns the report: `{ target, stage, form, dryRun, modules, answers, files, groups, counts, sizes, warnings }`
 */
export function scaffold({
  target: wanted,
  answersFile,
  modules = [],
  stage = FULL,
  dryRun = false,
  assetsDir = ASSETS_DIR,
  previous,
  diff,
  tell = () => {},
}) {
  if (!STAGES.includes(stage)) throw new UsageError(`--stage takes research, not "${stage}"; without it all is placed`);
  const target = checkTarget(wanted);
  const record = readRecord(target);
  if (stage === RESEARCH && record.stage === FULL)
    throw new UsageError('the project has the full set already: leave --stage out');
  const { answers, missing, warnings, isDerived } = readAnswers({ target, answersFile, modules, record, assetsDir });
  const version = versionOf(assetsDir);
  const isUpgrade = Boolean(version && record.stage && record.skillVersion !== version);
  if (isUpgrade)
    warnings.push(
      `the project was set up with ${record.skillVersion ?? 'an older version'} of this skill, this is ${version}: ` +
        `follow ${path.join(SKILL_DIR, 'references', 'upgrading.md')}` +
        (previous ? '' : '. With --previous this run can tell what the skill changed and what your own edits collide with'),
    );
  const everything = listStage(FULL, answers.modules, assetsDir);
  for (const entry of [...pathsOf(answers.leftOut), ...Object.keys(answers.later ?? {})])
    if (!everything.some(({ to }) => isListed(to, [entry])))
      warnings.push(`leftOut or later names ${entry}, which no template writes`);

  const fit = (items) => fitToProject(target, items, record, record.stage).items;
  if (previous) tell(`Comparing ${diff ?? 'every file'} in three versions: ${record.skillVersion ?? 'the older one'}, ${version} and yours ...`);
  const older = previous ? earlierTexts({ target, previous, record, answers, current: version, fit }) : null;
  const shared = { target, missing, record, stage, dryRun, assetsDir, earlier: older?.texts, only: diff };
  const planFor = (form) => planRun({ ...shared, answers: { ...answers, form } });
  const plan = planFor(answers.form);
  const { files, own, lacking, formDoesWithout, ofTheForm } = plan;
  if (diff) return { change: changeOf(diff, { target, files, older, version }) };
  const isFirst = record.stage !== FULL;
  warnings.push(...notesOn({ target, answers, files, stage, dryRun, isFirst, isDerived, lacking }));
  // Before the run it can be put right; afterwards the record names this version.
  const byHand = dryRun ? takenByHand({ files, record, version, changelog: beside(assetsDir, 'CHANGELOG.md') }) : null;
  if (byHand) {
    const { found, advice } = sayByHand(byHand);
    warnings.push(`${found}: ${byHand.files.join(', ')}. ${advice}`);
  }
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
  const newFiles = files.filter(({ status }) => status === 'created').map(({ item }) => item.to);
  const groups =
    dryRun && stage === FULL ? groupsOf(newFiles, ofTheForm, productOf(answers), pathsOf(answers.leftOut)) : [];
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
    isUpgrade,
    ...(byHand ? { takenByHand: byHand } : {}),
    ...(older ? { previous: { version: older.version, told: older.texts.size } } : {}),
    groups,
    ...(sizes ? { sizes } : {}),
    files: files.map(({ item, status, write, added, why: reason, isAnswered, isFormatted, hasNews, collides, twice }) => ({
      path: item.to,
      status,
      ...(reason ? { why: reason } : {}),
      ...(isAnswered ? { isAnswered } : {}),
      ...(isFormatted ? { isFormatted } : {}),
      ...(twice ? { twice } : {}),
      ...(hasNews ? { hasNews } : {}),
      ...(collides ? { collides } : {}),
      ...(write && write !== item.to ? { written: write } : {}),
      ...(added ? { added } : {}),
      ...(item.heldBack?.length ? { heldBack: item.heldBack } : {}),
      ...(item.notTaken?.length ? { notTaken: item.notTaken } : {}),
    })),
    warnings,
  };
}

/** For --diff: what the skill changed in one file since it was offered last, and where the project's own edits collide. */
function changeOf(wanted, { target, files, older, version }) {
  if (!older) throw new UsageError('--diff needs --previous: the project keeps hashes of what it was offered, and no texts');
  const { item, status } = files.find((file) => file.item.to === wanted) ?? {};
  if (!item?.content) throw new UsageError(`${wanted} is no file that the skill brings to this project`);
  const earlier = older.texts.get(wanted);
  if (!earlier) throw new UsageError(`${wanted}: ${older.version} did not offer it, or an answer in it has changed since`);
  const labels = ['yours', older.version ?? 'then', version ?? 'now'];
  const place = path.join(target, wanted);
  const [joined] = existsSync(place)
    ? joinAll([{ file: wanted, mine: readFileSync(place), earlier, offered: item.content }], labels)
    : [];
  return { path: wanted, status, labels, change: changeBetween(earlier, item.content), collisions: joined?.collisions ?? [] };
}

/** A file of the skill whose templates these are. */
const beside = (assetsDir, file) => readText(path.join(assetsDir, '..', file));

/** The version of the skill whose templates these are. */
export const versionOf = (assetsDir) => skillVersion(beside(assetsDir, 'SKILL.md'));

function main(argv) {
  const args = readArgs(argv, {
    target: { type: 'string' },
    answers: { type: 'string' },
    modules: { type: 'string' },
    stage: { type: 'string' },
    assets: { type: 'string' },
    previous: { type: 'string' },
    diff: { type: 'string' },
    'leave-out': { type: 'string' },
    why: { type: 'string' },
    until: { type: 'string' },
    'dry-run': { type: 'boolean' },
    json: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  });
  if (args.help) {
    console.log(HELP);
    return 0;
  }
  if (!args.target) throw new UsageError('--target is missing: the project folder');
  const assetsDir = args.assets ? path.resolve(args.assets) : ASSETS_DIR;
  if (args['leave-out']) {
    const known = listStage(FULL, listModules(assetsDir), assetsDir).map(({ to }) => to);
    const { why, until } = args;
    console.log(leaveOut(checkTarget(args.target), { path: args['leave-out'], why, until }, known));
    return 0;
  }
  const report = scaffold({
    target: args.target,
    answersFile: args.answers,
    modules: (args.modules ?? '')
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean),
    stage: args.stage ?? FULL,
    dryRun: args['dry-run'] || Boolean(args.diff),
    assetsDir,
    previous: args.previous,
    diff: args.diff,
    tell: (text) => console.error(text), // beside the report, which may be JSON
  });
  if (report.change) console.log(args.json ? JSON.stringify(report.change, null, 2) : formatChange(report.change));
  else console.log(args.json ? JSON.stringify(report, null, 2) : formatReport(report));
  return 0;
}

if (isMain(import.meta.url)) await runMain('scaffold', main);
