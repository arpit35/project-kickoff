// For the tests of the doctor only: a small project that passes every check, and what the tests change in it.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after } from 'node:test';
import { diagnose } from '../doctor.mjs';
import { CORE } from './required.mjs';
import { tempDir, writeFiles } from './testing.mjs';

export const agent = (name, extra = '') => `---\nname: ${name}\ndescription: Does one thing.\n${extra}---\n\nBody.\n`;
export const LEDGER =
  '# Ledger\n\n| ID | Step | Status | Depends on | Agent ID | Output |\n| --- | --- | :-: | --- | --- | --- |\n';

export const BUILDING = LEDGER.replace('# Ledger', '## Building');

/** The smallest project that passes every check; `changes` overwrites or adds files, null deletes. */
export function healthy(t, changes = {}) {
  const root = tempDir(t);
  const files = {};
  for (const file of CORE) {
    if (file.endsWith('/')) files[`${file}a.md`] = '# A\n';
    else if (file.endsWith('.mjs')) files[file] = 'process.exit(0);\n';
    else if (file.startsWith('.claude/agents/')) files[file] = agent(path.basename(file, '.md'));
    else if (file.endsWith('.json')) files[file] = {};
    else files[file] = '# Title\n';
  }
  writeFiles(root, {
    ...files,
    'docs/adr/a.md': '# A\n',
    'research/kickoff.json': {
      projectName: 'Tidepool',
      projectSlug: 'tidepool',
      tagline: 'Habits',
      defaultBranch: 'main',
      maxAgents: 3,
      modules: [],
      githubOwner: 'example',
    },
    'research/.kickoff-files.json': { skillVersion: '1.0.0', files: { 'CLAUDE.md': 'x', 'docs/adr/a.md': 'x' } },
    'research/plan/slices.json': { slices: [{ id: 'S-001' }] },
    'research/reports/landscape.md': '# L\n',
    'research/reports/gaps-and-recommendations.md': '# G\n',
    'research/artifact/dist/index.html': '<p></p>\n',
    'research/delivery/delivery.config.json': {
      project: { name: 'Tidepool', slug: 'tidepool', tagline: 'Habits' },
      maxAgents: 3,
      lanes: 'paired',
      defaultBranch: 'main',
      worktrees: { root: '../tidepool-worktrees', portBase: 5200, portStep: 10 },
      verify: {},
    },
    'research/PROGRESS.md': `${LEDGER}| K0 | Intake | done | - | - | brief |\n| GATE | Plan | done | K0 | owner | |\n\n${BUILDING}| S-001 implement | Build | pending | K0 | | a \\| b |\n| GATE | Release | GATE | | | |\n`,
    '.gitignore': 'node_modules\n.env\n/research/delivery/logs/\n',
    ...Object.fromEntries(Object.entries(changes).filter(([, content]) => content !== null)),
  });
  for (const [file, content] of Object.entries(changes))
    if (content === null) rmSync(path.join(root, file), { recursive: true });
  return root;
}

/** A small skill of their own, so that these tests do not depend on the templates of this one. */
const SKILL = mkdtempSync(path.join(tmpdir(), 'kickoff-skill-'));
export const ASSETS = path.join(SKILL, 'assets');
after(() => rmSync(SKILL, { recursive: true, force: true }));
writeFiles(SKILL, { 'SKILL.md': '---\nname: x\nmetadata:\n  version: "1.0.0"\n---\n' });
writeFiles(ASSETS, {
  'base/CLAUDE.md.tmpl': 'x',
  'base/research/briefs/.gitkeep': '',
  'modules/mobile/app/README.md': 'x',
  'modules/mobile/dot-ci/run.yml.tmpl': 'x',
});

export const only = (root, id) => diagnose(root, [id], ASSETS).checks[0];
