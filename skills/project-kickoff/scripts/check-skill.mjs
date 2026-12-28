#!/usr/bin/env node
// Checks the skill itself: its frontmatter, the files it names, its templates, its budgets, and that
// nothing of one project, person or machine is in it. Run it after every change of the skill.
import { statSync } from 'node:fs';
import path from 'node:path';
import { casesWith, inCases, markProblems, moduleOf, treeFor } from './lib/cases.mjs';
import { changelogProblems } from './lib/changelog.mjs';
import { UsageError, count, isMain, readArgs, runMain } from './lib/cli.mjs';
import { countLines, lineAt, listTree, readText } from './lib/files.mjs';
import { agentProblems, brokenLink, findLinks, namedPaths, readFrontmatter, skillVersion, stripCode } from './lib/markdown.mjs';
import { CASES, caseName, formOf, hasMarks, resolveMarks } from './lib/parts.mjs';
import { CORE, budgetOf } from './lib/required.mjs';
import { checkSmallSet } from './lib/small-set.mjs';
import { findSourceWords, readWords } from './lib/source-words.mjs';
import {
  PLACEHOLDERS,
  SKILL_DIR,
  listModules,
  listTemplates,
  placeholderPattern,
  toProjectPath,
} from './lib/templates.mjs';

const HELP = `Checks the skill's own files.

  node check-skill.mjs [--skill <dir>] [--words <file>] [--json]

  --skill <dir>   the skill's folder; default: the one this script is in
  --words <file>  words that may not be in the skill, one regular expression on a line: names of the
                  project and the people it was written with. Keep that file outside the skill.
  --json          print the findings as JSON

Notes are for a person to judge: ids and counts that may belong to one project only.
Exit codes: 0 good (notes do not count), 1 something to fix, 2 wrong use.`;

/**
 * Files that are not ours to shorten or reword: the ui-ux-pro-max skill is copied as its authors
 * publish it (MIT, see its LICENSE), so its words, its links and its lengths are its own.
 * Placeholders and its frontmatter are still checked.
 */
const VENDORED = /^assets\/modules\/frontend-react\/dot-claude\/skills\/ui-ux-pro-max\//;

/** The folders whose files go into a project. */
const TEMPLATE = /^assets\/(base|(modules|stages)\/[^/]+)\//;

const FRONTMATTER_KEYS = ['name', 'description', 'license', 'allowed-tools', 'metadata', 'compatibility'];
const JUNK =
  /(^|\/)(__pycache__|node_modules|\.git|\.DS_Store|Thumbs\.db|desktop\.ini)(\/|$)|\.(pyc|log|tmp|bak|orig)$/;
const MAX_FILE = 1_500_000;
const MAX_TOTAL = 12_000_000;

/** Paths the pages may name although neither a template nor a brief brings them, with who does. */
const WRITTEN_LATER = [
  [/^\.claude\/worktrees$/, 'worktree.mjs makes it'],
  [/^\.claude\/skills\/motionsites[^/]*(\/|$)/, 'the owner installs that skill'],
  [/^(scripts\/shoot\.py|references\/craft\.md)$/, 'they are files of the motionsites skill'],
  [/^scripts\/sync-tokens\.mjs$/, 'the first slice of the site writes it'],
  [/^docs\/adr\/0002-stack\.md$/, 'the stack agent writes it in K6'],
  [/^docs\/records\.md$/, 'the agent for rules and docs writes it in K6, for a trade that prescribes records'],
  [/^docs\/design\/directions(\/|$)/, 'the design agent draws there in K6'],
  [/^research\/kickoff\.json$/, 'the scaffold saves the answers there'],
  [/^research\/reports\/first-steps\.(html|md)$/, 'K3 writes it when the answer is not to build'],
  [/^research\/plan\/(roadmap\.json|(milestones|slices|decisions)\.md)$/, 'build-roadmap.mjs writes them'],
  [/^research\/artifact\/dist(\/|$)/, 'build-data.mjs builds it in K7'],
  [/^research\/delivery\/(logs|briefs|reports|milestones)(\/|$)/, 'the delivery tools and agents write there'],
  [/^research\/delivery\/proofs-waiting\.json$/, 'prove.mjs writes it with the first repaired test'],
  [
    /^research\/delivery\/pull-requests\.md$/,
    'K6 copies it from assets/team/ when changes need an approval or several people build',
  ],
  [/^research\/delivery\/memory-to-save\.md$/, 'the hand-over writes it when the session ran outside the project'],
];
const isWrittenLater = (wanted) => WRITTEN_LATER.some(([pattern]) => pattern.test(wanted));

const isMarked = (file, text) => TEMPLATE.test(file) && file.endsWith('.tmpl') && hasMarks(text);
/** The case with every part and every file. */
const WHOLE = CASES.at(-1);

function readSkill(root) {
  const tree = listTree(root, { skipDir: (relative) => relative === '.git' });
  const texts = new Map();
  const text = (file) => {
    if (!texts.has(file)) texts.set(file, readText(path.join(root, file)) ?? '');
    return texts.get(file);
  };
  /** What a template gives a project of this case; any other file is as it is. */
  const textFor = (file, names) => (isMarked(file, text(file)) ? resolveMarks(text(file), names).text : text(file));
  return { root, files: tree.files, links: tree.links, text, textFor, assets: path.join(root, 'assets') };
}

/** The version stands in three files, because each is read alone: a copied skill, the plugin, the marketplace. */
function versionProblems(root, version) {
  if (!version) return ['metadata.version is missing: a project records which version set it up'];
  const name = path.basename(root);
  const read = (file) => JSON.parse(readText(path.join(root, '../../.claude-plugin', file)) ?? 'null');
  const said = { 'plugin.json': read('plugin.json'), 'marketplace.json': read('marketplace.json')?.plugins?.find((p) => p.name === name) };
  return Object.entries(said)
    .filter(([, plugin]) => plugin?.name === name && plugin.version !== version)
    .map(([file, plugin]) => `metadata.version is ${version}, .claude-plugin/${file} says ${plugin.version}`);
}

function checkFrontmatter({ root, files, text }) {
  if (!files.includes('SKILL.md')) return ['SKILL.md is missing'];
  const { values, problems } = readFrontmatter(text('SKILL.md'));
  if (!values) return problems.map((problem) => `SKILL.md: ${problem}`);
  const items = [...problems];
  for (const key of Object.keys(values))
    if (!FRONTMATTER_KEYS.includes(key)) items.push(`frontmatter key "${key}" is not allowed`);
  const { name = '', description = '' } = values;
  if (!/^(?=.{1,64}$)[a-z0-9]+(-[a-z0-9]+)*$/.test(name))
    items.push(`the name "${name}" must be lowercase-with-hyphens, at most 64 characters`);
  if (name !== path.basename(root)) items.push(`the name is "${name}", but its folder is ${path.basename(root)}`);
  if (description === '') items.push('the description is missing');
  if (description.length > 1024) items.push(`the description has ${description.length} characters, the limit is 1,024`);
  if (/[<>]/.test(description)) items.push('the description may not hold < or >');
  items.push(...versionProblems(root, skillVersion(text('SKILL.md'))));
  // Upload to claude.ai refuses a skill with a second SKILL.md; templates end in .tmpl for that.
  const others = files.filter(
    (file) => /(^|\/)SKILL\.md$/.test(file) && file !== 'SKILL.md' && !file.startsWith('evals/'),
  );
  return [
    ...items.map((item) => `SKILL.md: ${item}`),
    ...others.map((file) => `${file}: a skill may hold only one SKILL.md; end the template in .tmpl`),
  ];
}

/** The project tree the templates make: project path → template path, for a list of modules. */
function projectTree(skill, modules) {
  const byPath = new Map();
  for (const { to, from } of listTemplates(modules, skill.assets)) byPath.set(to, from.replace(/\/$/, ''));
  return byPath;
}

const isIn = (paths, wanted) => paths.has(wanted) || [...paths.keys()].some((known) => known.startsWith(`${wanted}/`));

/** Links between the skill's own pages, and links inside the project that the templates make. A base
 *  file may link only to base files, because a module may not be chosen. */
function checkLinks(skill) {
  const items = [];
  const own = new Map(skill.files.map((file) => [file, file]));
  const linksOf = (file) => findLinks(skill.text(file)).map((link) => ({ file, ...link }));
  // The briefs under assets/prompts are left out: their reader works in the project.
  for (const file of skill.files.filter((name) =>
    /^((SKILL|CHANGELOG)\.md|(references|landing-page|assets\/memory)\/.*\.md)$/.test(name),
  )) {
    for (const link of linksOf(file)) items.push(brokenLink(link, file, (to) => isIn(own, to), skill.text));
  }
  for (const part of [null, ...listModules(skill.assets)]) {
    const tree = projectTree(skill, part ? [part] : []);
    for (const [to, from] of tree) {
      const file = `assets/${from}`;
      if (!to.endsWith('.md') || VENDORED.test(file) || !from.startsWith(part ? `modules/${part}/` : 'base/')) continue;
      items.push(...linksInCases(skill, tree, { file, to, modules: part ? [part] : [] }));
    }
  }
  return items.filter(Boolean);
}

/** The broken links of a template in every kind of project: a mark can take away a link's heading, or the link, and
 *  the lean form the file it leads to. */
function linksInCases(skill, tree, { file, to, modules }) {
  const brokenFor = (names) => {
    const placed = treeFor(tree, names, modules);
    if (!placed.has(to)) return [];
    const exists = (wanted) => isIn(placed, wanted) || isWrittenLater(wanted);
    const textOf = (wanted) => (placed.has(wanted) ? skill.textFor(`assets/${placed.get(wanted)}`, names) : '');
    const links = findLinks(skill.textFor(file, names)).map((link) => ({ file, ...link }));
    return links
      .map((link) => ({ target: link.target, problem: brokenLink(link, to, exists, textOf) }))
      .filter(({ problem }) => problem);
  };
  const always = brokenFor(WHOLE);
  const sometimes = inCases(casesWith(modules), brokenFor, 'target')
    .filter(({ target }) => !always.some((other) => other.target === target))
    .map(({ names, target }) => `${file}: ${target} leads nowhere for a product with ${caseName(names)}`);
  return [...always.map(({ problem }) => problem), ...sometimes];
}

/** The marks of the templates, and the shape of each page once they are resolved, in every case. */
const checkMarks = (skill) =>
  skill.files
    .filter((file) => TEMPLATE.test(file) && !VENDORED.test(file) && !/\.m?js$/.test(file))
    .flatMap((file) => markProblems(file, skill.text(file)));

/** What a brief says its agent writes: the paths in its paragraph "**Output.**" or "**Yours.**". */
function outputsOfBriefs(skill) {
  const briefs = skill.files.filter((file) => /^assets\/(prompts|base\/research\/plan\/prompts)\/.*\.md$/.test(file));
  const paragraphs = briefs.flatMap((file) =>
    skill
      .text(file)
      .split(/\r?\n\s*\r?\n/)
      .filter((text) => /^\*\*(Output|Yours|Your hand-over note)\b/.test(text)),
  );
  return new Map(paragraphs.flatMap(namedPaths).map(({ wanted }) => [wanted, true]));
}

/** Whether a page names a file that is there in the whole form, for some product that has the page without the file. */
function isGoneInLean(skill, project, { file, to, wanted }) {
  const modules = moduleOf(file);
  return casesWith(modules).some((names) => {
    if (formOf(names) !== 'lean') return false;
    const placed = treeFor(project, names, modules);
    if (!placed.has(to) || !isIn(project, wanted) || isIn(placed, wanted)) return false;
    return namedPaths(skill.textFor(file, names)).some((named) => named.wanted === wanted);
  });
}

/** The paths that the pages of the skill and of the templates name in their text and code. */
function checkNamedFiles(skill) {
  const own = new Map(skill.files.map((file) => [file, file]));
  const project = projectTree(skill, listModules(skill.assets));
  const placeOf = new Map([...project].map(([to, from]) => [`assets/${from}`, to]));
  const outputs = outputsOfBriefs(skill);
  const items = [];
  for (const file of skill.files) {
    const isPage = /^(SKILL\.md|(references|landing-page|assets)\/.*\.md(\.tmpl)?)$/.test(file);
    if (!isPage || VENDORED.test(file)) continue;
    const folder = placeOf.has(file) ? path.posix.dirname(placeOf.get(file)) : null;
    const text = skill.text(file);
    for (const { wanted, index } of namedPaths(text)) {
      // A marker is filled in during the kickoff, so it may send its reader to a file of the skill.
      const inMarker = text.lastIndexOf('[[FILL:', index) > text.lastIndexOf(']]', index);
      const inSkill = /^(references|assets|scripts|landing-page|evals)\//.test(wanted) && (folder === null || inMarker);
      const source = /^(frontend|backend|site)\/(?!CLAUDE\.md|README\.md)/.test(wanted);
      if (folder !== null && isGoneInLean(skill, project, { file, to: placeOf.get(file), wanted }))
        items.push(
          `${file}:${lineAt(text, index)}  the lean form leaves out ${wanted}: put the text between "<!-- only: whole -->" and "<!-- /only -->"`,
        );
      if (source || (inSkill && isIn(own, wanted)) || isIn(project, wanted)) continue;
      if (folder !== null && isIn(project, path.posix.join(folder, wanted))) continue;
      if (isIn(outputs, wanted) || isWrittenLater(wanted)) continue;
      const where = inSkill ? 'skill' : 'templates';
      items.push(`${file}:${lineAt(text, index)}  ${wanted} does not exist in the ${where}`);
    }
  }
  return items;
}

/** The base brings the core files, and SKILL.md offers exactly the modules that exist. */
function checkRequiredTemplates(skill) {
  const base = projectTree(skill, []);
  const items = CORE.filter((file) => !isIn(base, file.replace(/\/$/, ''))).map(
    (file) => `the base does not bring ${file}`,
  );
  const modules = listModules(skill.assets);
  for (const name of modules) {
    const own = listTemplates([name], skill.assets).filter(({ from }) => from.startsWith(`modules/${name}/`));
    if (own.every(({ keepsFolder }) => keepsFolder)) items.push(`assets/modules/${name} is empty`);
    if (!skill.text('SKILL.md').includes(`\`${name}\``)) items.push(`SKILL.md does not mention the module \`${name}\``);
  }
  const offered = /\bModules:((?:\s*`[a-z0-9-]+`(?:,|\s+and|\s+or)?)+)/.exec(skill.text('SKILL.md'))?.[1] ?? '';
  for (const [, name] of offered.matchAll(/`([a-z0-9-]+)`/g)) {
    if (!modules.includes(name))
      items.push(`SKILL.md offers the module \`${name}\`, but assets/modules/${name} is missing`);
  }
  return items;
}

function checkTemplates(skill) {
  const items = [];
  for (const file of skill.files.filter((name) => TEMPLATE.test(name))) {
    const inProject = toProjectPath(file.replace(TEMPLATE, ''));
    const isTemplate = file.endsWith('.tmpl');
    if (!isTemplate && /(^|\/)(CLAUDE|SKILL)\.md$|^\.claude\/agents\/[^/]+\.md$/.test(inProject))
      items.push(`${file}: must end in .tmpl, or Claude Code may load it as a live file`);
    const text = skill.text(file);
    if (/^\.claude\/agents\/[^/]+\.md$/.test(inProject))
      for (const names of CASES)
        for (const problem of agentProblems(skill.textFor(file, names), path.posix.basename(inProject, '.md')))
          items.push(`${file}: ${problem}`);
    for (const match of text.matchAll(placeholderPattern())) {
      const where = `${file}:${lineAt(text, match.index)}  ${match[0]}`;
      if (isTemplate && !Object.hasOwn(PLACEHOLDERS, match[1])) items.push(`${where} is not a known placeholder`);
      if (
        !isTemplate &&
        Object.hasOwn(PLACEHOLDERS, match[1]) &&
        !/^research\/delivery\/templates\//.test(inProject) &&
        !/\.m?js$/.test(file)
      )
        items.push(`${where} stays as it is, because the file does not end in .tmpl`);
      if (
        isTemplate &&
        /\.(ya?ml|toml|json)$/.test(inProject) &&
        ['PROJECT_NAME', 'PROJECT_TAGLINE'].includes(match[1]) &&
        !isQuoted(text, match.index)
      )
        items.push(`${where} is a free text and needs double quotes in this format`);
    }
  }
  return items;
}

/** True inside double quotes or after a comment sign on the same line. */
function isQuoted(text, index) {
  const before = text.slice(text.lastIndexOf('\n', index - 1) + 1, index);
  return (before.match(/"/g)?.length ?? 0) % 2 === 1 || /(^|\s)#/.test(before);
}

function checkBudgets(skill) {
  const items = [];
  for (const file of skill.files) {
    if (VENDORED.test(file)) continue;
    const inProject = TEMPLATE.test(file) ? toProjectPath(file.replace(TEMPLATE, '')) : null;
    let max = inProject ? budgetOf(inProject) : undefined;
    if (file === 'SKILL.md' || /^references\/[^/]+\.md$/.test(file)) max = 300;
    if (file === 'references/parallel-slices.md') max = 250;
    if (/\.(m?js|py|sh)$/.test(file)) max = 500;
    const lines = max ? countLines(skill.textFor(file, WHOLE)) : 0;
    if (lines > max) items.push(`${file}: ${lines} lines, the budget is ${max}`);
  }
  return items;
}

function checkJunk({ root, files, links }) {
  const items = [
    ...files.filter((file) => JUNK.test(file)).map((file) => `${file}: does not belong in the skill`),
    ...links.map((file) => `${file}: is a symbolic link`),
  ];
  let total = 0;
  for (const file of files) {
    const { size } = statSync(path.join(root, file));
    total += size;
    if (size > MAX_FILE) items.push(`${file}: ${Math.round(size / 1000)} KB, the limit is ${MAX_FILE / 1000} KB`);
  }
  if (total > MAX_TOTAL) items.push(`the skill is ${Math.round(total / 1e6)} MB, the limit is ${MAX_TOTAL / 1e6} MB`);
  return items;
}

function checkSourceWords(skill) {
  return skill.files
    .filter((file) => !VENDORED.test(file))
    .flatMap((file) =>
      findSourceWords(`${file}\n${skill.text(file)}`, { words: skill.words, ids: !/\.test\.m?js$/.test(file) }).map(
        ({ line, what }) => `${file}${line > 1 ? `:${line - 1}` : ' (its name)'}  ${what}`,
      ),
    );
}

function checkJson(skill) {
  const items = [];
  for (const file of skill.files.filter((name) => name.endsWith('.json'))) {
    try {
      JSON.parse(skill.text(file));
    } catch (error) {
      items.push(`${file}: ${error.message}`);
    }
  }
  return items;
}

const GRADER = '---\ntype: llm\nfocus: trace\nweight: 1\n---\n';

/** The strict layout of test cases that `claude plugin eval` reads. */
function checkEvals(skill) {
  const cases = new Set(skill.files.filter((file) => /^evals\/[^/]+\/./.test(file)).map((file) => file.split('/')[1]));
  const items = cases.size === 0 ? ['evals/ has no test case'] : [];
  for (const name of cases) {
    const dir = `evals/${name}`;
    if (!/^[a-z][a-z0-9-]*$/.test(name) || ['results', 'mocks', 'files', 'true', 'false', 'null'].includes(name))
      items.push(`${dir}: not a valid case name`);
    const yaml = skill.text(`${dir}/case.yaml`);
    if (
      !yaml.includes('schema_version: "1.1"') ||
      !yaml.includes(`\nname: ${name}\n`) ||
      !/\nexpected_outcome: \|\n {2}\S/.test(yaml)
    )
      items.push(`${dir}/case.yaml: needs schema_version: "1.1", name: ${name} and expected_outcome: |`);
    const prompt = readFrontmatter(skill.text(`${dir}/prompt.md`));
    if (!prompt.values || Object.keys(prompt.values).join() !== 'tags,max_turns,timeout_seconds,allowed_tools')
      items.push(`${dir}/prompt.md: its settings must be tags, max_turns, timeout_seconds and allowed_tools`);
    const graders = skill.files.filter((file) => file.startsWith(`${dir}/graders/`));
    if (graders.length === 0) items.push(`${dir}: has no grader`);
    for (const file of graders)
      if (!/\/\d\d-[a-z0-9-]+\.md$/.test(file) || !skill.text(file).startsWith(GRADER))
        items.push(`${file}: needs a name like 01-few-words.md and the standard block on top`);
    const hasFiles = skill.files.some((file) => file.startsWith(`${dir}/files/`));
    if (
      hasFiles &&
      !(skill.files.includes(`${dir}/place-files.sh`) && yaml.includes('scaffold_script: place-files.sh'))
    )
      items.push(`${dir}: has files/ but does not place them with place-files.sh`);
  }
  return items;
}

/** The areas that the skill itself defines: those of its sample plan, and those a page names alone in
 *  code, like `ABC`. A feature id of another area may come from a real project. */
function checkFeatureIds(skill) {
  const pages = skill.files.filter((file) => /\.(md|tmpl)$/.test(file) && !VENDORED.test(file));
  const known = new Set(
    pages.flatMap((file) => [...skill.text(file).matchAll(/`([A-Z]{3})`/g)].map(([, code]) => code)),
  );
  for (const file of skill.files.filter((name) => /^scripts\/.*\/areas\.json$/.test(name)))
    for (const [, code] of skill.text(file).matchAll(/"code":\s*"([A-Z]{3})"/g)) known.add(code);
  const items = [];
  for (const file of pages) {
    const text = stripCode(skill.text(file), { inline: false });
    for (const match of text.matchAll(/\b(?!UTF-)([A-Z]{3})-\d{2}\b/g))
      if (!known.has(match[1])) items.push(`${file}:${lineAt(text, match.index)}  ${match[0]}`);
  }
  return items;
}

const NUMBER =
  '\\d+(?:\\s*(?:to|-|–|or)\\s*\\d+)?|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|dozen';
const COUNTED =
  'features?|slices?|milestones?|releases?|tracks?|dossiers?|competitors?|agents?|browsers?|repeats?|repetitions?|runs?|times|waves?|sections?|directions?|flows?|decisions?|questions?|examples?|gaps?|viewports?|screen sizes?';
const FIXED_COUNT = new RegExp(
  `(?<![\\w.#/-])(?:${NUMBER})\\s+(?:(?!minute|hour|day|week)[a-z-]+\\s+){0,2}(?:${COUNTED})\\b`,
  'gi',
);
/** Words that say that a number is a setting, an example or the owner's to change. */
const SAYS_WHY = /default|setting|example|for instance|e\.g\.|such as|sample|maxAgents|config|override|budget/i;

/** A project decides its own amounts, so a bare number beside "slices" or "agents" is worth a look.
 *  Only a person can tell a limit with a reason from a number that slipped in. */
function noteFixedCounts(skill) {
  const guides =
    /^(SKILL\.md|(references|landing-page|assets\/(prompts|memory))\/.*\.md|assets\/(base|(modules|stages)\/[^/]+)\/.*\.(md|md\.tmpl))$/;
  const items = [];
  for (const file of skill.files.filter((name) => guides.test(name) && !VENDORED.test(name))) {
    const text = stripCode(skill.text(file), { inline: false });
    for (const match of text.matchAll(FIXED_COUNT)) {
      const before = text.slice(0, match.index);
      const start = Math.max(...['. ', '.\n', '\n\n', '\n|', '\n- '].map((end) => before.lastIndexOf(end)), 0);
      const rest = text.slice(match.index);
      const end = rest.search(/[.!?](\s|$)|\n\n|\n\||\n- /);
      const sentence = text.slice(start, end < 0 ? text.length : match.index + end);
      if (!SAYS_WHY.test(sentence))
        items.push(`${file}:${lineAt(text, match.index)}  ${match[0].replace(/\s+/g, ' ')}`);
    }
  }
  return items;
}

const CHECKS = [
  ['frontmatter', 'fail', checkFrontmatter],
  ['changelog', 'fail', ({ text }) => changelogProblems(text('CHANGELOG.md'), skillVersion(text('SKILL.md')))],
  ['junk', 'fail', checkJunk],
  ['json', 'fail', checkJson],
  ['templates', 'fail', checkTemplates],
  ['marks', 'fail', checkMarks],
  ['required files', 'fail', checkRequiredTemplates],
  ['small set', 'fail', checkSmallSet],
  ['links', 'fail', checkLinks],
  ['named files', 'fail', checkNamedFiles],
  ['source words', 'fail', checkSourceWords],
  ['budgets', 'fail', checkBudgets],
  ['evals', 'fail', checkEvals],
  ['feature ids', 'note', checkFeatureIds],
  ['fixed counts', 'note', noteFixedCounts],
];

/** `words` are the private words, as regular expressions; without them only general traces are found. */
export function checkSkill(root = SKILL_DIR, { words = [] } = {}) {
  const skill = { ...readSkill(path.resolve(root)), words };
  if (skill.files.length === 0) throw new UsageError(`there is no skill in ${root}`);
  const checks = CHECKS.map(([name, level, run]) => {
    let items;
    try {
      items = [...new Set(run(skill))];
    } catch (error) {
      if (!(error instanceof UsageError)) throw error;
      items = error.lines;
    }
    return { name, status: items.length === 0 ? 'ok' : level, items };
  });
  return { skill: skill.root, good: checks.every(({ status }) => status !== 'fail'), checks };
}

function main(argv) {
  const args = readArgs(argv, {
    skill: { type: 'string' },
    words: { type: 'string' },
    json: { type: 'boolean' },
    help: { type: 'boolean', short: 'h' },
  });
  if (args.help) {
    console.log(HELP);
    return 0;
  }
  const result = checkSkill(args.skill, { words: args.words ? readWords(args.words) : [] });
  if (args.json) console.log(JSON.stringify(result, null, 2));
  else {
    for (const { name, status, items } of result.checks) {
      console.log(
        `${{ ok: 'ok  ', note: 'note', fail: 'FIX ' }[status]}  ${name}${items.length ? `: ${count(items.length, 'finding')}` : ''}`,
      );
      for (const item of items) console.log(`        ${item}`);
    }
    console.log(result.good ? 'The skill is in order.' : 'The skill needs a fix.');
    if (!args.words) console.log('The private words were not checked (--words).');
  }
  return result.good ? 0 : 1;
}

if (isMain(import.meta.url)) await runMain('check-skill', main);
