// What the doctor reads of a project: its files, its answers, its record of scaffolded files.
import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import path from 'node:path';
import { UsageError } from './cli.mjs';
import { readText } from './files.mjs';
import { isLeftOut } from './forms.mjs';
import { filesOf, insideBiggerRepository } from './git.mjs';
import { pathsOf } from './leaving.mjs';
import { FORMS, partsOf } from './parts.mjs';
import { isOfResearch, scopeOf } from './scope.mjs';
import { FULL, RESEARCH, listStage } from './stages.mjs';
import { ASSETS_DIR, isListed, listModules } from './templates.mjs';

const MAX_TEXT = 1_000_000;

export class Project {
  #texts = new Map();
  #sources;

  /** @param {string} assetsDir the template folder, which says what each module brings */
  constructor(root, assetsDir = ASSETS_DIR) {
    if (!existsSync(root) || !statSync(root).isDirectory()) throw new UsageError(`the target ${root} is not a folder`);
    const inside = insideBiggerRepository(root);
    if (inside) throw new UsageError(inside);
    this.root = path.resolve(root);
    this.files = filesOf(this.root);
    this.assetsDir = assetsDir;
    const record = this.json('research/.kickoff-files.json').value;
    /** Project paths of everything the scaffold put there or offered. */
    this.scaffolded = Object.keys(record?.files ?? {});
    /** The version of the skill whose scaffold ran here last. */
    this.skillVersion = record?.skillVersion;
    this.answers = this.json('research/kickoff.json').value;
    /** The answers as they were at the last run of the scaffold, and what they were before that. */
    this.recorded = record?.answers ?? {};
    this.formerly = record?.formerly ?? {};
    this.modules = Array.isArray(this.answers?.modules) ? this.answers.modules : [];
    this.knownModules = listModules(assetsDir);
    const chosen = this.modules.filter((name) => this.knownModules.includes(name));
    /** Templates this project does without, as paths; a folder ends in "/". */
    this.leftOut = pathsOf(this.answers?.leftOut);
    /** Those that wait for a slice or a milestone: `{ path: "S-004" }`. */
    this.later = this.answers?.later ?? {};
    // A record from before there were stages is one of the full set, and one from before there were forms is whole.
    this.stage = record?.stage ?? FULL;
    const { form = record?.form, parts, pieces } = this.answers ?? {};
    /** What decides which files the form brings: `{ form, parts, modules, pieces }`. */
    this.product = {
      form: FORMS.includes(form) ? form : 'whole',
      parts: partsOf([Array.isArray(parts) ? parts : undefined], chosen),
      modules: chosen,
      pieces: Array.isArray(pieces) ? pieces : undefined,
    };
    this.scope = scopeOf(this.stage, this.text('research/PROGRESS.md'));
    /** Files that the project had already, so that ours were not placed. */
    this.notPlaced = Object.keys(record?.notPlaced ?? {});
    /** Project paths of everything the scaffold brings to a project like this one. */
    const brought = listStage(this.scope.isResearch ? RESEARCH : FULL, chosen, assetsDir);
    /** Each file that "leftOut" names, also by its folder. */
    this.leftOutFiles = brought.map(({ to }) => to).filter((file) => isListed(file, this.leftOut));
    this.templates = brought
      .filter(({ to, keepsFolder }) => !keepsFolder && !isLeftOut(to, this.product))
      .filter(({ to }) => !this.doesWithout(to) && !this.notPlaced.includes(to))
      .map(({ to }) => to);
    this.#sources = new Map(brought.map(({ to, from }) => [to, path.join(assetsDir, from)]));
  }

  /** The template that a file of the project came from, or undefined. */
  sourceOf(relative) {
    return this.#sources.get(relative);
  }

  /** Whether the answers leave a file out, for good or until its slice. */
  doesWithout(file) {
    return isListed(file, [...this.leftOut, ...Object.keys(this.later)]);
  }

  /** Whether a file is judged: at the research stage only what the kickoff brought for the research is. */
  judges(file) {
    if (!this.scope.isResearch) return true;
    // An idea that ended after the full set came has the rules for building, and nobody will fill them in.
    if (file === 'CLAUDE.md' && this.stage === FULL) return false;
    return isOfResearch(file) && !this.notPlaced.includes(file);
  }

  path(relative) {
    return path.join(this.root, relative);
  }

  has(relative) {
    return existsSync(this.path(relative));
  }

  /** The text of a file, or null when it is missing, binary or very large. */
  text(relative) {
    if (!this.#texts.has(relative)) {
      const file = this.path(relative);
      const stat = statSync(file, { throwIfNoEntry: false });
      this.#texts.set(relative, stat?.isFile() && stat.size <= MAX_TEXT ? readText(file) : null);
    }
    return this.#texts.get(relative);
  }

  /** `{ value }` or `{ problem }`; a missing file is a problem too. */
  json(relative) {
    const text = this.has(relative) ? readText(this.path(relative)) : null;
    if (text === null) return { problem: 'the file is missing' };
    try {
      return { value: JSON.parse(text) };
    } catch (error) {
      return { problem: `not valid JSON: ${error.message}` };
    }
  }

  /** Runs one of the project's own node scripts from the project's root. */
  runNode(script, args = []) {
    const result = spawnSync(process.execPath, [this.path(script), ...args], {
      cwd: this.root,
      encoding: 'utf8',
      timeout: 180_000,
    });
    const lines = `${result.stdout ?? ''}\n${result.stderr ?? ''}`.split(/\r?\n/).filter((line) => line.trim() !== '');
    if (result.error) lines.push(result.error.message);
    return { ok: result.status === 0, code: result.status, lines };
  }
}
