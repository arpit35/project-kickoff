// The checks of the doctor. Each takes a Project and returns a verdict (verdict.mjs).
import path from 'node:path';
import { checkAnswers } from './answers.mjs';
import { checkConfig, checkGates, checkLedger } from './checks-delivery.mjs';
import { checkImports, checkLeftovers, checkLinter, checkMemory, checkServers } from './checks-setup.mjs';
import { checkPrograms, checkScans, checkSteps, wrongNames } from './checks-steps.mjs';
import { checkVersion } from './checks-version.mjs';
import { count } from './cli.mjs';
import { countLines, lineAt } from './files.mjs';
import { isLeftOut } from './forms.mjs';
import { agentProblems, findAnchors, findLinks, isRelativeLink, readFrontmatter, splitLink } from './markdown.mjs';
import { checkOldAnswers } from './old-answers.mjs';
import { hasMarks } from './parts.mjs';
import { CORE, EXPECTED, EXPECTED_OF_RESEARCH, budgetOf } from './required.mjs';
import { findSecrets } from './secrets.mjs';
import { PLACEHOLDERS, findFillMarkers, placeholderPattern, unmetNeeds } from './templates.mjs';
import { ok, skip, verdict } from './verdict.mjs';

const isKickoffNew = (file) => /\.kickoff-new$/.test(file);
const isCode = (file) => /\.(m?js|cjs|m?ts|tsx|jsx|py|go|rs)$/.test(file);
/** Templates and rendered briefs may hold markers: their reader fills those in. */
const mayHoldMarkers = (file) =>
  /^research\/delivery\/(templates|briefs)\//.test(file) || /^research\/delivery\/milestones\/.*brief\.md$/.test(file);

function holds(project, required) {
  if (!required.endsWith('/')) return project.has(required);
  return project.files.some((file) => file.startsWith(required) && !file.endsWith('/.gitkeep'));
}

function checkKickoff(project) {
  const { value, problem } = project.json('research/kickoff.json');
  if (problem)
    return verdict([`research/kickoff.json: ${problem}`], {
      bad: 'the answers cannot be read',
      fix: 'Run scaffold.mjs first; it saves the answers there.',
    });
  const { problems } = checkAnswers(value);
  const unknown = project.modules.filter((name) => !project.knownModules.includes(name));
  problems.push(...unknown.map((name) => `unknown module "${name}"`), ...unmetNeeds(project.modules));
  if (problems.length > 0)
    return verdict(problems, { bad: 'some answers are not valid', fix: 'Correct research/kickoff.json.' });
  const old = checkOldAnswers(project);
  if (old.status !== 'ok') return old;
  if (project.scope.isResearch) return ok('what the research needs; the rest comes after the gate');
  // Without a known repository the templates say OWNER; a project that is not on GitHub has none.
  const unowned = project.scaffolded.filter((file) => !isCode(file) && /\bOWNER\b/.test(project.text(file) ?? ''));
  return verdict(unowned, {
    status: 'warn',
    good: `templates: base${project.modules.map((name) => `, ${name}`).join('')}; form: ${project.product.form}`,
    bad: `${count(unowned.length, 'file still says', 'files still say')} OWNER for the repository's owner`,
    fix: 'Put the name in once the repository exists.',
  });
}

function checkPlaceholders(project) {
  const items = [];
  for (const file of project.files) {
    if (isCode(file) || isKickoffNew(file) || mayHoldMarkers(file) || !project.judges(file)) continue;
    const text = project.text(file);
    // Only a file that came with the set-up: "only" in a comment of the product's own pages means nothing here.
    if (text && hasMarks(text) && project.scaffolded.includes(file))
      items.push(`${file}: a mark of the templates is left, <!-- only: … -->. Run scaffold.mjs again`);
    if (!text || !/\{\{[A-Z]|\[\[FILL:/.test(text)) continue;
    for (const match of text.matchAll(placeholderPattern())) {
      if (Object.hasOwn(PLACEHOLDERS, match[1])) items.push(`${file}:${lineAt(text, match.index)}  ${match[0]}`);
    }
    for (const match of findFillMarkers(text)) items.push(`${file}:${lineAt(text, match.index)}  [[FILL:${match[1]}]]`);
  }
  return verdict(items, {
    good: 'nothing left to fill in',
    bad: `${count(items.length, 'place')} still to fill in`,
    fix: 'Write what each marker asks for, or remove the line when it does not apply.',
  });
}

function checkMerged(project) {
  const items = project.files.filter(isKickoffNew);
  return verdict(items, {
    good: 'no .kickoff-new file is left',
    bad: `${count(items.length, 'file')} still to merge`,
    fix: 'Take what the project needs into the file of the same name, then delete the .kickoff-new file.',
  });
}

function checkRequired(project) {
  const { isResearch, isResearched } = project.scope;
  const isBrought = (file) => !isLeftOut(file, project.product);
  const core = isResearch ? project.templates : CORE.filter(isBrought);
  const recorded = new Set(project.scaffolded);
  // A file that a chosen module has and the project never got: the scaffold did not run for it.
  const neverCopied = project.templates.filter((file) => !recorded.has(file) && !project.has(file));
  const missing = [...new Set([...core.filter((file) => !holds(project, file)), ...neverCopied])];
  if (missing.length > 0)
    return verdict(missing, {
      bad: `${count(missing.length, 'required file')} missing`,
      fix: 'Run scaffold.mjs again: it writes the files that are missing and leaves the others alone.',
    });
  const wanted = isResearch ? (isResearched ? EXPECTED_OF_RESEARCH : {}) : { ...EXPECTED_OF_RESEARCH, ...EXPECTED };
  const expected = Object.entries(wanted).filter(([file]) => isBrought(file) && !holds(project, file));
  const gone = project.scaffolded.filter(
    (file) =>
      !file.endsWith('.gitkeep') && project.judges(file) && !project.has(file) && !project.doesWithout(file),
  );
  const items = [
    ...expected.map(([file, why]) => `${file}: ${why}`),
    ...gone.map((file) => `${file}: it came with the set-up and is gone`),
  ];
  return verdict(items, {
    status: 'warn',
    good: `${count(new Set([...core, ...project.templates]).size, 'file')} of the set-up are there`,
    bad: `${count(items.length, 'expected file')} missing`,
    fix: 'Finish the phase. A file this project does without goes into "leftOut" of research/kickoff.json.',
  });
}

/** The text without its open markers, which are a check of their own: a link in one is only offered yet. */
const withoutMarkers = (text) =>
  findFillMarkers(text).reduce((rest, { 0: marker }) => rest.replace(marker, () => ''), text);

function checkLinks(project) {
  const known = new Set(project.files);
  const mine = new Set([
    ...project.scaffolded,
    ...project.files.filter((file) => /^(research|\.claude\/agents)\//.test(file)),
  ]);
  // Memories that wait there to be saved link to each other, not to files of the project.
  const isApart = (file) => mayHoldMarkers(file) || file === 'research/delivery/memory-to-save.md';
  const files = [...mine].filter((file) => file.endsWith('.md') && !isApart(file) && project.has(file)).sort();
  const anchors = new Map();
  const items = [];
  let checked = 0;
  for (const file of files) {
    for (const { target, line } of findLinks(withoutMarkers(project.text(file) ?? ''))) {
      if (!isRelativeLink(target)) continue;
      checked += 1;
      const link = splitLink(target);
      const base = link.file.startsWith('/')
        ? link.file.slice(1)
        : path.posix.join(path.posix.dirname(file), link.file);
      const to = link.file === '' ? file : path.posix.normalize(base).replace(/\/$/, '');
      if (to.startsWith('..')) items.push(`${file}:${line}  ${target} leads out of the project`);
      else if (!known.has(to) && !project.has(to)) items.push(`${file}:${line}  ${target} does not exist`);
      else if (link.anchor && to.endsWith('.md')) {
        if (!anchors.has(to)) anchors.set(to, findAnchors(project.text(to) ?? ''));
        if (!anchors.get(to).has(link.anchor))
          items.push(`${file}:${line}  ${target}: there is no heading for #${link.anchor}`);
      }
    }
  }
  items.push(...wrongNames(project));
  return verdict(items, {
    good: `${count(checked, 'link')} in ${count(files.length, 'file')} resolve`,
    bad: `${count(items.length, 'link or name of a file leads', 'links or names of files lead')} nowhere`,
    fix: 'Correct it, or write the file it points at.',
  });
}

function checkAgents(project) {
  const agents = project.files.filter((file) => /^\.claude\/agents\/[^/]+\.md$/.test(file));
  const skills = project.files.filter((file) => /(^|\/)\.claude\/skills\/[^/]+\/SKILL\.md$/.test(file));
  const items = agents.flatMap((file) =>
    agentProblems(project.text(file) ?? '', path.posix.basename(file, '.md')).map((problem) => `${file}: ${problem}`),
  );
  for (const file of skills) {
    const { values, problems } = readFrontmatter(project.text(file) ?? '');
    if (values && !values.description) problems.push('frontmatter has no "description"');
    items.push(...problems.map((problem) => `${file}: ${problem}`));
  }
  return verdict(items, {
    good: `${count(agents.length, 'agent')} and ${count(skills.length, 'skill')} are valid`,
    bad: `${count(items.length, 'problem')} in agent or skill definitions`,
    fix: 'Claude Code leaves out a definition it cannot read, so correct the frontmatter.',
  });
}

function checkJson(project) {
  const files = project.files.filter((file) => /^(research|\.claude)\/.*\.json$/.test(file));
  const items = files
    .map((file) => [file, project.json(file).problem])
    .filter(([, problem]) => problem)
    .map(([file, problem]) => `${file}: ${problem}`);
  return verdict(items, {
    good: `${count(files.length, 'JSON file')} parse`,
    bad: `${count(items.length, 'JSON file')} cannot be read`,
    fix: 'Correct the file; the plan and the review page read it.',
  });
}

function checkGitignore(project) {
  const lines = (project.text('.gitignore') ?? '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  const bare = lines.map((line) => line.replace(/^(\*\*)?\//, '').replace(/\/$/, ''));
  const items = [];
  if (!bare.some((line) => ['.env', '.env*', '*.env'].includes(line))) items.push('.gitignore does not leave out .env');
  if (
    !project.scope.isResearch &&
    !bare.some((line) =>
      ['logs', 'research/delivery/logs', 'research/delivery/logs/**', 'research/delivery/logs/*'].includes(line),
    )
  )
    items.push('.gitignore does not leave out research/delivery/logs/');
  if (bare.includes('.env*') && !lines.some((line) => /^!\/?\.env\.example$/.test(line)))
    items.push('.gitignore also leaves out .env.example; add the line !.env.example');
  const worktrees = project.json('research/delivery/delivery.config.json').value?.worktrees?.root;
  // Each folder in there is a whole checkout; without the line every search and check would scan it.
  if (
    typeof worktrees === 'string' &&
    !/^(\.\.|\/|[A-Za-z]:)/.test(worktrees) &&
    !bare.includes(worktrees.replace(/\/$/, ''))
  )
    items.push(`.gitignore does not leave out ${worktrees}/, where the worktrees of slices go`);
  items.push(
    ...project.files.filter((file) => /(^|\/)\.env(\.local)?$/.test(file)).map((file) => `${file} would be committed`),
  );
  return verdict(items, {
    good: project.scope.isResearch ? '.env stays out of git' : '.env and the logs stay out of git',
    bad: '.gitignore lets local files in',
    fix: 'Add the lines to .gitignore. If git already tracks the file, ask the owner before taking it out of the index.',
  });
}

function checkSecrets(project) {
  const found = project.files
    .filter((file) => !isKickoffNew(file))
    .flatMap((file) => findSecrets(file, project.text(file) ?? ''));
  const items = found.map(({ file, line, what }) => `${file}:${line}  ${what}`);
  return verdict(items, {
    good: 'no value looks like a secret',
    bad: `${count(items.length, 'value')} that looks like a secret`,
    fix: 'Move it to .env or the secret store. If it was ever pushed, the owner has to replace it at the provider.',
  });
}

function checkSizes(project) {
  const sized = project.files
    .filter((file) => budgetOf(file) && project.judges(file))
    .map((file) => ({ file, lines: countLines(project.text(file) ?? ''), max: budgetOf(file) }));
  const items = sized
    .filter(({ lines, max }) => lines > max)
    .map(({ file, lines, max }) => `${file}: ${lines} lines, the budget is ${max}`);
  return verdict(items, {
    status: 'warn',
    good: `${count(sized.length, 'rule file')} within budget`,
    bad: `${count(items.length, 'rule file')} over budget`,
    fix: 'Every agent reads these files, so move detail to the file that owns it and link to it.',
  });
}

/** Runs one of the project's own checks; a script that is not there is reported by "files". */
const runs =
  (script, args, { good, bad, fix }) =>
  (project) => {
    if (!project.has(script)) return skip(`${script} is missing`);
    const result = project.runNode(script, args);
    if (result.ok) return ok(good);
    return {
      status: 'fail',
      summary: `${bad} (exit ${result.code ?? 'by a signal'})`,
      items: result.lines.slice(-40),
      fix: `${fix} Run it yourself: node ${[script, ...args].join(' ')}`,
    };
  };

function checkPlan(project) {
  const slices = project.json('research/plan/slices.json').value?.slices;
  if (Array.isArray(slices) && slices.length === 0) {
    return verdict(['research/plan/slices.json has no slices'], {
      bad: 'there is no plan yet',
      fix: 'Finish the planning phase (K5).',
    });
  }
  return runs('research/plan/build-roadmap.mjs', ['--strict', '--check', '--quiet'], {
    good: `${count(slices?.length ?? 0, 'slice')}, the plan builds`,
    bad: 'the plan does not build, or its pages are out of date',
    fix: 'Correct the plan files it names, then run build-roadmap.mjs --strict.',
  })(project);
}

function checkResearch(project) {
  const { isResearch, isResearched } = project.scope;
  // Until the critic is through, a gap may wait for its verdict.
  const args = isResearch && !isResearched ? ['--before-critic'] : [];
  return runs('research/plan/check-research.mjs', args, {
    good: 'the research files are valid',
    bad: 'the research files are not valid',
    fix: 'Correct the files it names.',
  })(project);
}

/** In the order they run: what the others stand on comes first. `afterGate`: at the research stage there is
 *  nothing yet that it could look at. */
export const CHECKS = [
  { id: 'answers', title: 'Answers', run: checkKickoff },
  { id: 'version', title: 'Version', afterGate: true, run: checkVersion },
  { id: 'files', title: 'Files', run: checkRequired },
  { id: 'merge', title: 'Merged', run: checkMerged },
  { id: 'placeholders', title: 'Filled in', run: checkPlaceholders },
  { id: 'links', title: 'Links', run: checkLinks },
  { id: 'imports', title: 'Imports', run: checkImports },
  { id: 'leftovers', title: 'Left over', afterGate: true, run: checkLeftovers },
  { id: 'agents', title: 'Agents', run: checkAgents },
  { id: 'servers', title: 'Servers', afterGate: true, run: checkServers },
  { id: 'json', title: 'JSON', run: checkJson },
  { id: 'config', title: 'Settings', afterGate: true, run: checkConfig },
  { id: 'steps', title: 'Steps', afterGate: true, run: checkSteps },
  { id: 'programs', title: 'Programs', afterGate: true, run: checkPrograms },
  { id: 'scans', title: 'Scans', afterGate: true, run: checkScans },
  { id: 'linter', title: 'Linter', afterGate: true, run: checkLinter },
  { id: 'ledger', title: 'Ledger', run: checkLedger },
  { id: 'gates', title: 'Gates', run: checkGates },
  { id: 'memory', title: 'Memory', afterGate: true, run: checkMemory },
  { id: 'gitignore', title: 'Git ignore', run: checkGitignore },
  { id: 'secrets', title: 'Secrets', run: checkSecrets },
  { id: 'sizes', title: 'Sizes', run: checkSizes },
  { id: 'plan', title: 'Plan', afterGate: true, run: checkPlan },
  {
    id: 'next',
    title: 'Next slices',
    afterGate: true,
    run: runs('research/plan/next-slices.mjs', ['--json'], {
      good: 'the first slices can be chosen',
      bad: 'the next slices cannot be chosen',
      fix: 'It reads the plan and the delivery settings.',
    }),
  },
  { id: 'research', title: 'Research', run: checkResearch },
  {
    id: 'records',
    title: 'Records',
    afterGate: true,
    run: runs('research/delivery/tools/check-records.mjs', [], {
      good: 'the delivery records are valid',
      bad: 'the delivery records are not valid',
      fix: 'Correct the records it names.',
    }),
  },
];
