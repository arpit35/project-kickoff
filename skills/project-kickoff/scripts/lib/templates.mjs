// The template trees: how a template path becomes a project path, and which placeholders exist.
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UsageError } from './cli.mjs';
import { listTree } from './files.mjs';

export const SKILL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const ASSETS_DIR = path.join(SKILL_DIR, 'assets');

/** Every placeholder a template may use, with the answer in kickoff.json that fills it. */
export const PLACEHOLDERS = {
  PROJECT_NAME: 'projectName',
  PROJECT_SLUG: 'projectSlug',
  PROJECT_TAGLINE: 'tagline',
  DEFAULT_BRANCH: 'defaultBranch',
  DATE: 'date',
  MAX_AGENTS: 'maxAgents',
  NODE_VERSION: 'nodeVersion',
  PYTHON_VERSION: 'pythonVersion',
  GITHUB_OWNER: 'githubOwner',
};

/** `{{NAME}}`, but not GitHub's `${{ … }}` nor Docker's `{{.State}}`. A fresh regex each time. */
export const placeholderPattern = () => /(?<!\$)\{\{([A-Z][A-Z0-9_]*)\}\}/g;

/** The marker for what an agent fills in with judgement. A bare mention of the marker, as in
 *  `[[FILL: …]]`, says nothing about what to write and does not count. */
export function findFillMarkers(text) {
  return [...text.matchAll(/\[\[FILL:([^\n]*?)(?:\]\]|\n|$)/g)].filter(
    ([, what]) => /\p{L}{2}/u.test(what) && !/^\s*(`|…|\.\.\.|what belongs here|what goes here)/i.test(what),
  );
}

/** Turns a template path into the project path: `dot-x` becomes `.x`, `.tmpl` goes. */
export function toProjectPath(templatePath) {
  const segments = templatePath.split('/').map((name) => (name.startsWith('dot-') ? `.${name.slice(4)}` : name));
  const last = segments.length - 1;
  if (segments[last].endsWith('.tmpl')) segments[last] = segments[last].slice(0, -'.tmpl'.length);
  for (const name of segments) {
    if (/^\.{0,2}$/.test(name) || /[\\:*?"<>|\0]/.test(name) || /[. ]$/.test(name)) {
      throw new UsageError(`template ${templatePath} has a path that is not safe to write: "${name}"`);
    }
  }
  if (segments[0].toLowerCase() === '.git') {
    throw new UsageError(`template ${templatePath} would write inside .git`);
  }
  return segments.join('/');
}

export function listModules(assetsDir = ASSETS_DIR) {
  const dir = path.join(assetsDir, 'modules');
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
}

/** What a module stands on: its files use the ones of the other. */
export const MODULE_NEEDS = { observability: ['docker'] };

/** One sentence for each chosen module without the one it stands on. */
export const unmetNeeds = (chosen) =>
  chosen.flatMap((name) =>
    (MODULE_NEEDS[name] ?? [])
      .filter((other) => !chosen.includes(other))
      .map((other) => `the module ${name} needs ${other}: add it to the modules`),
  );

/** True when a project path is one of `paths`, or lies in one of them that ends in "/". */
export const isListed = (file, paths) =>
  paths.some((entry) => file === entry || (entry.endsWith('/') && file.startsWith(entry)));

/** These two hold the rules of the base and of every chosen module; any other file has one template. */
const JOINED = ['.gitignore', '.gitattributes'];

/** The files of one part of the template folder, such as "base": `[{ from, source, to, isTemplate, keepsFolder }]`. */
export function templatesOf(part, assetsDir = ASSETS_DIR) {
  const root = path.join(assetsDir, part);
  const { files, emptyDirs, links } = listTree(root);
  if (links.length > 0) throw new UsageError(links.map((link) => `template ${part}/${link} is a symbolic link`));
  return [
    ...files.map((file) => {
      const to = toProjectPath(file);
      return {
        from: `${part}/${file}`,
        source: path.join(root, file),
        to,
        isTemplate: file.endsWith('.tmpl'),
        keepsFolder: path.posix.basename(to) === '.gitkeep',
      };
    }),
    ...emptyDirs.map((dir) => ({
      from: `${part}/${dir}/`,
      source: null,
      to: `${toProjectPath(dir)}/.gitkeep`,
      isTemplate: false,
      keepsFolder: true,
    })),
  ];
}

/**
 * The files of the base and the chosen modules, by project path. `more` holds the further templates of a
 * joined file. Refuses two templates for any other project path, also when only the case of letters
 * differs, which is one file on Windows and macOS, and symbolic links.
 */
export function listTemplates(modules, assetsDir = ASSETS_DIR) {
  const problems = [];
  const byPath = new Map();
  for (const item of ['base', ...modules.map((name) => `modules/${name}`)].flatMap((part) =>
    templatesOf(part, assetsDir),
  )) {
    const key = item.to.toLowerCase();
    const other = byPath.get(key);
    if (!other) byPath.set(key, item);
    else if (JOINED.includes(item.to)) other.more = [...(other.more ?? []), item];
    else problems.push(`two templates write ${item.to}: ${other.from} and ${item.from}`);
  }
  if (problems.length > 0) throw new UsageError(problems);
  return [...byPath.values()].sort((a, b) => (a.to < b.to ? -1 : 1));
}
