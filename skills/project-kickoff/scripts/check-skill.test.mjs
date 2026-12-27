import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkSkill } from './check-skill.mjs';
import { CORE } from './lib/required.mjs';
import { findSourceWords, readWords } from './lib/source-words.mjs';
import { GROWS_AT, RESEARCH_FILES } from './lib/stages.mjs';
import { SKILL_DIR } from './lib/templates.mjs';
import { runScript, tempDir, writeFiles } from './lib/testing.mjs';

const SCRIPT = fileURLToPath(new URL('./check-skill.mjs', import.meta.url));
const GRADER = '---\ntype: llm\nfocus: trace\nweight: 1\n---\n\nIt works\n';
const PROMPT = '---\ntags: [a]\nmax_turns: 20\ntimeout_seconds: 600\nallowed_tools: [Read]\n---\n\nDo it\n';

/** Put together here, so that this file holds no address or path of its own. */
const SOMEBODY = ['me', 'company.dev'].join('@');

/** A project path as the template tree writes it. */
const asTemplate = (file) => {
  const dotted = file
    .split('/')
    .map((name) => (name.startsWith('.') ? `dot-${name.slice(1)}` : name))
    .join('/');
  return /(CLAUDE|SKILL)\.md$|\.claude\/agents\//.test(file) ? `${dotted}.tmpl` : dotted;
};

/** The smallest skill that passes every check; `changes` overwrites or adds files, null deletes. */
function goodSkill(t, changes = {}) {
  const root = path.join(tempDir(t), 'skills', 'project-kickoff');
  const files = {
    'SKILL.md':
      '---\nname: project-kickoff\nmetadata:\n  version: "1.3.0"\ndescription: "Sets up a project: research, plan, rules."\n---\n\nRead [one](references/one.md#part-two) and run `scripts/run.mjs`. Modules: `docker`, `site`.\n',
    'references/one.md':
      '# One\n\n## Part two\n\nThe ledger is `research/PROGRESS.md`; `research/plan/roadmap.json` comes later.\n',
    'scripts/run.mjs': '',
    'CHANGELOG.md': '# Changelog\n\n## Unreleased\n\n- One.\n\n## 1.3.0\n\n- Two.\n- By hand: nothing.\n\n## 1.2.0\n',
    'assets/modules/docker/compose.yaml': 'services: {}\n',
    'assets/modules/site/site/CLAUDE.md.tmpl': '# Site\n',
    'evals/new-product/prompt.md': PROMPT,
    'evals/new-product/case.yaml': 'schema_version: "1.1"\nname: new-product\nexpected_outcome: |\n  It works\n',
    'evals/new-product/graders/01-works.md': GRADER,
  };
  for (const file of new Set([...CORE, ...RESEARCH_FILES])) {
    const to = `assets/base/${asTemplate(file)}`;
    const agent = `---\nname: ${path.basename(file, '.md')}\ndescription: One thing\n---\n`;
    if (file.endsWith('/')) files[`${to}a.md`] = '# A\n';
    else if (file.startsWith('.claude/agents/')) files[to] = agent;
    else files[to] = file.endsWith('.json') ? {} : '# Title\n';
    if (GROWS_AT[file]) files[to] = `# Title\n\n${GROWS_AT[file]}\n\nThe slices come here.\n`;
  }
  files['assets/stages/research/README.md'] = '# Research for an idea\n';
  writeFiles(root, {
    ...files,
    ...Object.fromEntries(Object.entries(changes).filter(([, content]) => content !== null)),
  });
  for (const [file, content] of Object.entries(changes)) if (content === null) rmSync(path.join(root, file));
  return root;
}

const findings = (t, name, changes) =>
  checkSkill(goodSkill(t, changes)).checks.find((check) => check.name === name).items;

test('a skill in order has no finding', (t) => {
  const { good, checks } = checkSkill(goodSkill(t));
  assert.deepEqual(
    checks.filter(({ items }) => items.length > 0),
    [],
  );
  assert.equal(good, true);
});

test('checks the frontmatter of SKILL.md, and that there is only one', (t) => {
  const long = `---\nname: Project_Kickoff\ndescription: ${'a'.repeat(1025)}\nmodel: x\n---\n`;
  assert.equal(findings(t, 'frontmatter', { 'SKILL.md': long }).length, 5);
  assert.match(
    findings(t, 'frontmatter', { 'SKILL.md': '---\nname: project-kickoff\ndescription: Two parts: one\n---\n' })[0],
    /not valid YAML/,
  );
  assert.match(findings(t, 'frontmatter', { 'landing-page/SKILL.md': 'x' })[0], /only one SKILL\.md/);
});

test('the version stands in the skill and is the same in the plugin and the marketplace', (t) => {
  const root = goodSkill(t);
  const plugin = { name: 'project-kickoff', version: '1.3.0' };
  const say = (one, other) => {
    writeFiles(path.join(root, '../..'), {
      '.claude-plugin/plugin.json': { ...plugin, ...one },
      '.claude-plugin/marketplace.json': { name: 'me', plugins: [{ name: 'other', version: '9' }, { ...plugin, ...other }] },
    });
    return checkSkill(root).checks.find(({ name }) => name === 'frontmatter').items;
  };
  assert.deepEqual(say({}, {}), []);
  assert.match(say({ version: '1.2.0' }, {}).join(), /version is 1\.3\.0, \.claude-plugin\/plugin\.json says 1\.2\.0$/);
  assert.match(say({}, { version: '1.4.0' }).join(), /marketplace\.json says 1\.4\.0$/);
  assert.deepEqual(say({ name: 'something-else', version: '7' }, {}), []);
  assert.match(
    findings(t, 'frontmatter', { 'SKILL.md': '---\nname: project-kickoff\ndescription: Two parts\n---\n' }).join(),
    /metadata\.version is missing/,
  );
});

test('the changelog comes with the skill, and says of its version what a project has to do by hand', (t) => {
  const said = (text) => findings(t, 'changelog', { 'CHANGELOG.md': text }).join();
  assert.match(said(null), /CHANGELOG\.md is missing/);
  assert.match(said('# C\n\n## Unreleased\n\n- a\n\n## 1.2.0\n\nBy hand: nothing.\n'), /newest section is 1\.2\.0, SKILL\.md says 1\.3\.0/);
  assert.match(said('# C\n\n## 1.3.0\n\n- a\n\n## 1.2.0\n\nBy hand: nothing.\n'), /1\.3\.0 does not say what a project has to do by hand/);
  assert.match(findings(t, 'links', { 'CHANGELOG.md': '[a](references/none.md)\n' }).join(), /none\.md does not exist/);
});

test('finds a broken link and a heading that is not there', (t) => {
  assert.deepEqual(
    findings(t, 'links', { 'references/two.md': '[a](three.md)\n[b](one.md#part-three)\n[c](../assets/)\n' }),
    [
      'references/two.md:1  three.md does not exist',
      'references/two.md:2  one.md#part-three: there is no heading for #part-three',
    ],
  );
});

test('follows the links of the templates as they will be in the project', (t) => {
  const items = findings(t, 'links', {
    'assets/base/README.md':
      '[rules](CLAUDE.md) [agents](.claude/agents/slice-validator.md) [stack](compose.yaml) [plan](research/plan/roadmap.json)\n',
    'assets/modules/docker/infra/README.md': '[up](../compose.yaml) [base](../CLAUDE.md) [other](../site/CLAUDE.md)\n',
  });
  assert.deepEqual(items, [
    'assets/base/README.md:1  compose.yaml does not exist',
    'assets/modules/docker/infra/README.md:1  ../site/CLAUDE.md does not exist',
  ]);
});

test('finds a file that a page names and nobody writes', (t) => {
  const items = findings(t, 'named files', {
    'references/two.md':
      'Read `references/three.md`, `assets/prompts/<name>.md`, `research/plan/other.mjs`, `research/delivery/briefs/S-001.md`.\n',
  });
  assert.deepEqual(items, [
    'references/two.md:1  references/three.md does not exist in the skill',
    'references/two.md:1  research/plan/other.mjs does not exist in the templates',
  ]);
});

test('knows what a brief lets an agent write, and nothing beside it', (t) => {
  const note = 'research/research_notes';
  const items = findings(t, 'named files', {
    'assets/prompts/research/market.md': `# Brief\n\n**Output.** \`${note}/market.md\` and\n\`research/reports/landscape.md\`\n\nRead \`${note}/users.md\`.\n`,
    'references/two.md': `The report links to \`${note}/market.md\` and \`${note}/market.md#part\`, not \`${note}/markets.md\`.\n`,
  });
  assert.deepEqual(items, [
    `assets/prompts/research/market.md:6  ${note}/users.md does not exist in the templates`,
    `references/two.md:1  ${note}/markets.md does not exist in the templates`,
  ]);
});

test('knows the pages that a later step writes only for some projects', (t) => {
  const reports = 'research/reports';
  const page =
    `Send \`${reports}/first-steps.html\` or \`${reports}/first-steps.md\`. Read \`research/delivery/pull-requests.md\` and \`docs/records.md\`.\n`;
  assert.deepEqual(findings(t, 'named files', { 'references/two.md': page }), []);
  const small = `# Reports\n\n\`first-steps.html\` or \`first-steps.md\`; \`${reports}/first-steps.html\`\n`;
  assert.deepEqual(findings(t, 'small set', { 'assets/base/research/reports/README.md': small }), []);
});

test('the manifest of a plugin may stand in the folder of the skill, and has to be JSON', (t) => {
  const manifest = '.claude-plugin/plugin.json';
  const { good, checks } = checkSkill(goodSkill(t, { [manifest]: { name: 'project-kickoff', version: '1.0.0' } }));
  assert.deepEqual(
    checks.filter(({ items }) => items.length > 0),
    [],
  );
  assert.equal(good, true);
  assert.match(findings(t, 'json', { [manifest]: '{' })[0], /^\.claude-plugin\/plugin\.json/);
});

test('looks into the pages of the templates too, from their own folder and from the project', (t) => {
  const items = findings(t, 'named files', {
    'assets/base/research/plan/slicing.md':
      'Run `research/plan/build-roadmap.mjs`, then read `research/plans/sizes.md`.\n',
    'assets/modules/site/site/README.md': 'Run `scripts/check.mjs` and `scripts/run.mjs`.\n',
    'assets/modules/site/site/scripts/check.mjs': '',
    'assets/modules/site/a.md':
      'See `references/one.md`. [[FILL: from `references/one.md`, not `references/two.md`]]\n',
  });
  assert.deepEqual(items, [
    'assets/base/research/plan/slicing.md:1  research/plans/sizes.md does not exist in the templates',
    'assets/modules/site/a.md:1  references/one.md does not exist in the templates',
    'assets/modules/site/a.md:1  references/two.md does not exist in the skill',
    'assets/modules/site/site/README.md:1  scripts/run.mjs does not exist in the templates',
  ]);
});

test('checks the templates: endings, agents and placeholders', (t) => {
  const items = findings(t, 'templates', {
    'assets/modules/site/site/docs/CLAUDE.md': '# x\n',
    'assets/base/dot-claude/agents/plan-writer.md.tmpl':
      '---\nname: plan-writer\ndescription: Plans\nmodel: opus\n---\n',
    'assets/base/a.md.tmpl': '{{PROJECT_NAME}} {{COMPANY}} ${{ github.ref }}\n',
    'assets/base/b.md': '{{PROJECT_NAME}}\n',
    'assets/base/c.yml.tmpl':
      '# {{PROJECT_NAME}}\nname: "{{PROJECT_NAME}}"\ntitle: {{PROJECT_NAME}}\nslug: {{PROJECT_SLUG}}\n',
    'assets/base/research/delivery/templates/brief.md': '{{DATE}}\n',
  });
  assert.equal(items.length, 5, items.join('\n'));
  assert.match(items.join('\n'), /b\.md:1.*does not end in \.tmpl/);
  assert.match(items.join('\n'), /c\.yml\.tmpl:3.*needs double quotes/);
  assert.match(items.join('\n'), /sets "model"/);
  assert.match(items.join('\n'), /\{\{COMPANY\}\} is not a known placeholder/);
  assert.match(items.join('\n'), /site\/docs\/CLAUDE\.md: must end in \.tmpl/);
});

test('wants the core files in the base, and the modules that SKILL.md offers', (t) => {
  assert.deepEqual(findings(t, 'required files', { 'assets/base/research/plan/next-slices.mjs': null }), [
    'the base does not bring research/plan/next-slices.mjs',
  ]);
  const items = findings(t, 'required files', {
    'assets/modules/site/site/CLAUDE.md.tmpl': null,
    'assets/modules/mobile/a.md': 'x',
  });
  assert.deepEqual(items, ['SKILL.md does not mention the module `mobile`', 'assets/modules/site is empty']);
});

test('holds the small set of the research stage to itself', (t) => {
  const small = (changes) => findings(t, 'small set', changes);
  const page = 'assets/base/research/reports/README.md';
  assert.deepEqual(
    small({
      [page]:
        '# Reports\n\n[Digest](../plan/research-digest.json), `gaps.json`, `reports/landscape.md`, `research_notes/competitors/one.md`.\n',
    }),
    [],
  );
  assert.deepEqual(
    small({
      [page]:
        '[a](../plan/decisions.json)\n`record.mjs`\n`delivery/`\nresearch/delivery/logs/\nThe milestone-tester\nEach slice\n',
    }),
    [
      `${page}:1  ../plan/decisions.json does not exist`,
      `${page}:4  research/delivery/logs is not there at the research stage`,
      `${page}:2  record.mjs comes only with the full set`,
      `${page}:3  delivery/ comes only with the full set`,
      `${page}:5  the agent milestone-tester comes only with the full set`,
      `${page}:5  "milestone" means nothing before there is a plan`,
      `${page}:6  "slice" means nothing before there is a plan`,
    ],
  );
  const script = 'assets/base/research/plan/ledger.mjs';
  assert.deepEqual(
    small({ [script]: "import { a } from './lib/ledger.mjs'\nimport { b } from './context-budget.mjs'\n" }),
    [`${script}:2  imports research/plan/context-budget.mjs, which is not there yet`],
  );
  assert.match(
    small({ 'assets/base/research/PROGRESS.md': '# Ledger\n' })[0],
    /the line "## After the gate" is missing/,
  );
  assert.match(small({ [script]: null })[0], /the base does not bring research\/plan\/ledger\.mjs/);
  assert.match(small({ 'assets/stages/research/NOTES.md': 'x' })[0], /not in the list of the research stage/);
});

test('notes a bare count for a person to judge, and stays good', (t) => {
  const text = [
    'Start with 14 research tracks and',
    'write five competitor dossiers.',
    '',
    'At most three agents at once by default. For example 4 slices. The context budget allows 12 features.',
    'Two agents never write one file. Read S-001 slices.',
  ].join('\n');
  const { good, checks } = checkSkill(goodSkill(t, { 'references/two.md': text }));
  const { status, items } = checks.find(({ name }) => name === 'fixed counts');
  assert.deepEqual([good, status], [true, 'note']);
  assert.deepEqual(items, ['references/two.md:1  14 research tracks', 'references/two.md:2  five competitor dossiers']);
});

test('finds machine paths, addresses and ids of a real project without a list', () => {
  const home = (...parts) => parts.join('/');
  const lines = [
    ['C:', 'Users', 'someone'].join('\\'),
    home('', 'home', 'someone', 'x'),
    home('', 'c', 'Users', 'someone'),
  ];
  assert.deepEqual(
    findSourceWords([...lines, 'S-021 and M13', SOMEBODY].join('\n')).map(({ line }) => line),
    [1, 2, 3, 4, 4, 5],
  );
  const fine =
    'S-020, M12, a@example.com, noreply@site.dev, git@github.com:x/y, vite@8.0.1, https://a.dev/home/x, <path d="M24 12h3"/>, M13.5 20.25H9';
  assert.deepEqual(findSourceWords(fine), []);
});

test('reads the private words from a file outside the skill', (t) => {
  const dir = writeFiles(tempDir(t), {
    'words.txt': '# invented\nblue[- ]?heron\n\\bkelp\\b\n',
    'bad.txt': 'fine\n(open\n',
    'empty.txt': '# nothing\n',
  });
  const words = path.join(dir, 'words.txt');
  const root = goodSkill(t, { 'references/two.md': 'A kelpie\nof Blue-Heron and Kelp\n' });
  assert.equal(checkSkill(root).good, true);
  const { items } = checkSkill(root, { words: readWords(words) }).checks.find(({ name }) => name === 'source words');
  assert.deepEqual(items, [
    'references/two.md:2  "Blue-Heron" is on the list of private words',
    'references/two.md:2  "Kelp" is on the list of private words',
  ]);
  const run = runScript(SCRIPT, ['--skill', root, '--words', words]);
  assert.equal(run.code, 1);
  assert.match(run.out, /Blue-Heron/);
  assert.match(runScript(SCRIPT, ['--skill', root]).out, /The private words were not checked \(--words\)/);
  assert.match(runScript(SCRIPT, ['--words', path.join(dir, 'bad.txt')]).err, /bad\.txt:2/);
  assert.equal(runScript(SCRIPT, ['--words', path.join(dir, 'empty.txt')]).code, 2);
  assert.equal(runScript(SCRIPT, ['--words', path.join(dir, 'none.txt')]).code, 2);
});

test('needs no exception for the files of this check', () => {
  for (const file of ['lib/source-words.mjs', 'check-skill.mjs', 'check-skill.test.mjs'])
    assert.deepEqual(
      findSourceWords(readFileSync(path.join(SKILL_DIR, 'scripts', file), 'utf8'), { ids: false }),
      [],
      file,
    );
});

test('notes a feature id of an area that nothing in the skill defines', (t) => {
  const items = findings(t, 'feature ids', {
    'scripts/fixtures/sample/research/plan/areas.json': { areas: [{ code: 'HAB' }] },
    'references/two.md': 'The page is an area of its own, `SIT`.\n\nHAB-01, SIT-02, XYZ-03, UTF-16\n',
  });
  assert.deepEqual(items, ['references/two.md:3  XYZ-03']);
});

test('leaves the vendored skill as its authors wrote it', (t) => {
  const vendored = 'assets/modules/frontend-react/dot-claude/skills/ui-ux-pro-max';
  const skillMd = '---\nname: project-kickoff\nmetadata:\n  version: "1.3.0"\ndescription: x\n---\nModules: `docker`, `site` and `frontend-react`.\n';
  const root = goodSkill(t, {
    'SKILL.md': skillMd,
    [`${vendored}/data.md`]: `${SOMEBODY} [x](gone.md)\n${'line\n'.repeat(900)}`,
    [`${vendored}/run.py`]: 'x\n'.repeat(900),
  });
  assert.equal(checkSkill(root).good, true);
});

test('checks budgets, junk and JSON', (t) => {
  const over = findings(t, 'budgets', {
    'references/one.md': `# One\n## Part two\n${'x\n'.repeat(300)}`,
    'assets/modules/backend-python/backend/CLAUDE.md.tmpl': 'x\n'.repeat(151),
  });
  assert.deepEqual(over, [
    'assets/modules/backend-python/backend/CLAUDE.md.tmpl: 151 lines, the budget is 150',
    'references/one.md: 302 lines, the budget is 300',
  ]);
  assert.match(findings(t, 'junk', { 'scripts/__pycache__/a.pyc': 'x' })[0], /does not belong/);
  assert.match(findings(t, 'json', { 'evals/trigger-queries.json': '[' })[0], /^evals\/trigger-queries\.json/);
});

test('checks the strict layout of the test cases', (t) => {
  const items = findings(t, 'evals', {
    'evals/new-product/case.yaml': 'schema_version: 1.1\nname: other\n',
    'evals/new-product/prompt.md': 'Do it\n',
    'evals/new-product/graders/works.md': 'x',
    'evals/new-product/files/a.txt': 'x',
  });
  assert.equal(items.length, 4, items.join('\n'));
});

test('the command ends with 0, 1 or 2', (t) => {
  const root = goodSkill(t);
  assert.equal(runScript(SCRIPT, ['--skill', root]).code, 0);
  writeFiles(root, { 'references/two.md': '[a](three.md)\n' });
  const bad = runScript(SCRIPT, ['--skill', root, '--json']);
  assert.equal(bad.code, 1);
  assert.equal(JSON.parse(bad.out).good, false);
  assert.equal(runScript(SCRIPT, ['--skill', path.join(root, 'nowhere')]).code, 2);
  assert.equal(runScript(SCRIPT, ['all']).code, 2);
});

test('marks for the parts of a product are resolved before anything else, and judged in every case', (t) => {
  const marked = (part, ...text) => [`<!-- only: ${part} -->`, ...text, '<!-- /only -->'];
  const page = (...text) => ['# Page', '', ...text, ''].join('\n');
  const agent = [
    '---',
    'name: helper',
    'description: One thing',
    'tools:',
    '  - Read',
    ...marked('screens', '  - Web'),
  ];
  const good = goodSkill(t, {
    'SKILL.md': '---\nname: project-kickoff\nmetadata:\n  version: "1.3.0"\ndescription: x\n---\nModules: `docker`, `site` and `github`.\n',
    'assets/base/dot-claude/agents/helper.md.tmpl': [...agent, '---', ''].join('\n'),
    'assets/base/docs/a.md.tmpl': page('| a |', '| - |', '| b |', ...marked('server', '| c |')),
    'assets/base/docs/push.md.tmpl': page('a', '', ...marked('remote', '## CI', '', 'b')),
    // The module brings the remote, so its page never stands beside the other text.
    'assets/modules/github/docs/ci.md.tmpl': page('[c](push.md#ci)'),
  });
  assert.deepEqual(
    checkSkill(good).checks.filter(({ status }) => status === 'fail'),
    [],
  );
  const bad = goodSkill(t, {
    'assets/base/docs/open.md.tmpl': page('<!-- only: screens -->', 'a'),
    'assets/base/docs/copied.md': page(...marked('screens', 'a')),
    'assets/base/docs/table.md.tmpl': page('| a |', '| - |', ...marked('server', '| c |')),
    'assets/base/docs/links.md.tmpl': page('[b](#b)', '', '## A', '', 'a', '', ...marked('screens', '## B', '', 'b')),
    'assets/base/docs/push.md.tmpl': page(
      'a',
      '',
      ...marked('remote', '[b](#b)', ''),
      ...marked('screens', '## B', '', 'b'),
    ),
    'assets/stages/research/README.md.tmpl': page('a', '', ...marked('screens', 'b')),
    'assets/stages/research/README.md': null,
  });
  const items = (name) => checkSkill(bad).checks.find((check) => check.name === name).items;
  assert.deepEqual(items('marks'), [
    'assets/base/docs/copied.md: its marks stay as they are, because the file does not end in .tmpl',
    'assets/base/docs/open.md.tmpl:3  has no "<!-- /only -->"',
    'assets/base/docs/table.md.tmpl: for a product with neither screens nor a server, line 3 there: a table without rows',
  ]);
  assert.deepEqual(items('links'), [
    'assets/base/docs/links.md.tmpl: #b leads nowhere for a product with neither screens nor a server',
    'assets/base/docs/push.md.tmpl: #b leads nowhere for a product with neither screens nor a server, with a remote',
  ]);
  assert.match(items('small set').join('\n'), /README\.md\.tmpl: has a mark for a part/);
});

test('a page may not send the reader of a lean project to a file that the lean form leaves out', (t) => {
  const page = (...text) => ['# Page', '', ...text, ''].join('\n');
  const inWhole = (...text) => ['<!-- only: whole -->', ...text, '<!-- /only -->'];
  const runbooks = { 'assets/base/docs/runbooks/README.md': '# Runbooks\n' };
  const good = goodSkill(t, {
    ...runbooks,
    'assets/base/docs/a.md.tmpl': page(
      'Text.',
      '',
      ...inWhole('[r](runbooks/README.md), `research/artifact/build-data.mjs`'),
    ),
    'assets/base/research/artifact/UPDATE.md': page('`research/artifact/build-data.mjs`'),
    'assets/modules/docker/infra/README.md': page('[r](../docs/runbooks/README.md)'),
    'assets/base/docs/state.md.tmpl': page('Rows come later.', '', ...inWhole('a', ''), '| a |', '| - |'),
  });
  assert.deepEqual(
    checkSkill(good).checks.filter(({ status }) => status === 'fail'),
    [],
  );
  const bad = goodSkill(t, {
    ...runbooks,
    'assets/base/docs/a.md': page('[r](runbooks/README.md) and `research/artifact/build-data.mjs`'),
  });
  const items = (name) => checkSkill(bad).checks.find((check) => check.name === name).items;
  assert.deepEqual(items('links'), [
    'assets/base/docs/a.md: runbooks/README.md leads nowhere for a product with neither screens nor a server, in the lean form',
  ]);
  assert.deepEqual(items('named files'), [
    'assets/base/docs/a.md:3  the lean form leaves out research/artifact/build-data.mjs: put the text between "<!-- only: whole -->" and "<!-- /only -->"',
  ]);
});
