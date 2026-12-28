// What a project gets for its choice of pieces: with everything, with nothing, with each piece alone, and with each one
// missing, the files of Docker and CI have to be whole and may not speak of what is not there.
import assert from 'node:assert/strict';
import { posix } from 'node:path';
import { test } from 'node:test';
import { parseYaml } from '../assets/modules/github/dot-github/scripts/workflow-yaml.mjs';
import { isLeftOut } from './lib/forms.mjs';
import { missingImports } from './lib/imports.mjs';
import { PIECES, PIECE_FILES, holdingOf, isWithoutPiece, pieceProblems } from './lib/pieces.mjs';
import { render } from './lib/rendering.mjs';
import { listTemplates } from './lib/templates.mjs';

const MODULES = ['docker', 'github'];
const EVERY = Object.keys(PIECES);
const ANSWERS = {
  projectName: 'Tidepool',
  projectSlug: 'tidepool',
  tagline: 'Habits for small teams',
  defaultBranch: 'main',
  nodeVersion: '26',
  pythonVersion: '3.14',
  githubOwner: 'tidepool-app',
  maxAgents: 3,
  date: '2030-01-02',
  parts: ['screens', 'server', 'remote'],
  form: 'whole',
};
const sortedNeeds = (name) => [name, ...(PIECES[name].needsOneOf?.slice(0, 1) ?? [])];
/** Every piece but this one and those that cannot be without it. */
const without = (gone) =>
  EVERY.filter((name) => !holdingOf({ pieces: [name], modules: [] }).includes(gone));

const CASES = [
  ['every piece', undefined, MODULES],
  ['no piece', [], MODULES],
  ['no piece and no Docker', [], ['github']],
  ['no piece and no GitHub', [], ['docker']],
  ['neither image', without('api-image').filter((name) => !['web-image', 'releases'].includes(name)), MODULES],
  ['observability and no piece', [], [...MODULES, 'observability']],
  ...EVERY.map((name) => [`${name} alone`, sortedNeeds(name), MODULES]),
  ...EVERY.map((name) => [`all but ${name}`, without(name), MODULES]),
];

const BASE = new Set(listTemplates([]).map(({ to }) => to));

/** The files of the modules in a project: Map of path → text. */
function filesFor(pieces, modules) {
  const project = { ...ANSWERS, pieces, modules };
  const mine = listTemplates(modules).filter(({ from, to }) => /^modules\//.test(from) && !isLeftOut(to, project));
  const { items } = render(mine, project, { missing: new Map(), stage: 'full', dryRun: false });
  return new Map(items.map(({ to, content }) => [to, content.toString('utf8')]));
}

/** The block of a top-level key in a Compose file: `{ name: its lines }`. */
function blockOf(compose, key) {
  const [, block = ''] = new RegExp(`^${key}:\\n((?:(?: .*)?\\n)*)`, 'm').exec(compose.replace(/^\s*#.*\n/gm, '')) ?? [];
  const found = {};
  for (const part of block.split(/^(?= {2}[\w-]+:)/m)) {
    const name = /^ {2}([\w-]+):/.exec(part)?.[1];
    if (name) found[name] = part;
  }
  return found;
}

function composeProblems(compose, documented) {
  const problems = [];
  const services = blockOf(compose, 'services');
  const volumes = Object.keys(blockOf(compose, 'volumes'));
  if (!Object.keys(services).length) problems.push('it has no service');
  for (const [name, text] of Object.entries(services)) {
    const [, waits = ''] = /^ {4}depends_on:\n((?: {6}.*\n)*)/m.exec(text) ?? [];
    if (/^ {4}depends_on:/m.test(text) && !waits) problems.push(`${name} waits for nobody`);
    for (const [, other] of waits.matchAll(/^ {6}([\w-]+):/gm))
      if (!services[other]) problems.push(`${name} waits for ${other}`);
    for (const [, volume] of text.matchAll(/^ {6}- ([\w-]+):\//gm))
      if (!volumes.includes(volume)) problems.push(`${name} keeps its data in ${volume}`);
  }
  for (const volume of volumes)
    if (!Object.values(services).some((text) => text.includes(`- ${volume}:/`))) problems.push(`nobody uses ${volume}`);
  for (const [, anchor] of compose.matchAll(/(?:: |<<: )\*([\w-]+)/g))
    if (!compose.includes(`&${anchor}`)) problems.push(`*${anchor} is nowhere`);
  const read = compose.replace(/^\s*#.*$/gm, '').matchAll(/\$\{([A-Z]\w*)/g);
  const names = [...new Set([...read].map(([, name]) => name))].filter((name) => name !== 'COMPOSE_PROJECT_NAME');
  for (const name of names) if (!documented.includes(name)) problems.push(`${name} is not in env.example`);
  const said = compose.replaceAll('COMPOSE_PROJECT_NAME', '');
  for (const name of documented)
    if (/_(MEMORY|IMAGE|HOST_PORT)$/.test(name) && !said.includes(name)) problems.push(`nobody reads ${name}`);
  return problems;
}

for (const [what, pieces, modules] of CASES) {
  test(`the files for ${what} are whole`, () => {
    assert.deepEqual(pieceProblems(pieces, modules), []);
    const files = filesFor(pieces, modules);
    const problems = [];
    for (const [file, text] of files) {
      if (/<!-- (only:|\/only)/.test(text)) problems.push(`${file} still has a mark`);
      if (file.endsWith('.json')) assert.doesNotThrow(() => JSON.parse(text), `${file} for ${what}`);
      if (/\n\n\n/.test(text) && /\.(md|ya?ml)$/.test(file)) problems.push(`${file} has a gap`);
    }

    const compose = files.get('compose.yaml');
    const example = files.get('infra/docker/env.example') ?? '';
    const documented = [...example.matchAll(/^(?:# )?([A-Z][A-Z0-9_]*)=/gm)].map(([, name]) => name);
    if (compose) problems.push(...composeProblems(compose, documented).map((problem) => `compose.yaml: ${problem}`));

    for (const [file, text] of [...files].filter(([name]) => name.startsWith('.github/workflows/'))) {
      const { jobs } = parseYaml(text);
      for (const [id, job] of Object.entries(jobs)) {
        for (const other of [job.needs ?? []].flat()) if (!jobs[other]) problems.push(`${file}: ${id} needs ${other}`);
        const called = /^\.\/(.+)$/.exec(job.uses ?? '')?.[1];
        if (called && !files.has(called)) problems.push(`${file}: ${id} calls ${called}`);
      }
    }

    const has = (file) => files.has(file) || BASE.has(file);
    for (const { file, needs } of missingImports([...files.keys()], { textOf: (file) => files.get(file), has }))
      problems.push(`${file} imports ${needs}`);

    // A file that did not come may not be named, so that nobody looks for it.
    const gone = listTemplates(modules).filter(({ to }) => isWithoutPiece(to, { pieces, modules }));
    // With Docker and no service of ours, the first service of the project's own brings this one.
    const names = [...new Set(gone.map(({ to }) => to))].filter((name) => name !== 'compose.yaml');
    for (const [file, text] of [...files].filter(([name]) => !name.endsWith('.test.mjs')))
      for (const name of names) if (text.includes(name)) problems.push(`${file} names ${name}`);
    for (const [file, text] of [...files].filter(([name]) => name.endsWith('.md')))
      for (const [, link] of text.matchAll(/\]\(([\w./-]+\.\w+)(?:#[\w-]+)?\)/g))
        if (names.includes(posix.join(posix.dirname(file), link))) problems.push(`${file} links to ${link}`);
    assert.deepEqual(problems, []);
  });
}

test('the paths of the list are the ones a project has', () => {
  for (const entry of Object.keys(PIECE_FILES)) assert.doesNotMatch(entry, /(^|\/)dot-|\.tmpl$/, entry);
});
