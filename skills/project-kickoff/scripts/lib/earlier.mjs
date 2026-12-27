// What an older version of the skill offered this project. The record of a project keeps only hashes, so the texts come
// from a copy of that older version, and each one counts only when it has the hash that the record holds.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { UsageError } from './cli.mjs';
import { readText } from './files.mjs';
import { skillVersion } from './markdown.mjs';
import { hashOf } from './placing.mjs';
import { render } from './rendering.mjs';
import { listStage } from './stages.mjs';
import { listModules } from './templates.mjs';

/** The template folder in a copy of the skill, or in a clone of its whole repository. */
function assetsIn(dir) {
  const places = [dir, path.join(dir, 'skills', 'project-kickoff')].map((place) => path.resolve(place));
  const skill = places.find((place) => existsSync(path.join(place, 'SKILL.md')) && existsSync(path.join(place, 'assets')));
  if (!skill) throw new UsageError(`${dir} is no copy of this skill: there is no SKILL.md with a folder "assets" beside it`);
  return { assetsDir: path.join(skill, 'assets'), version: skillVersion(readText(path.join(skill, 'SKILL.md'))) };
}

/**
 * `{ version, texts }`: the older version, and a Map of project path to the text it offered. A file whose text cannot be
 * told, because an answer has changed since, is not in it. `fit` does to the templates what the scaffold does to its own.
 */
export function earlierTexts({ previous, record, answers, current, fit }) {
  const { assetsDir, version } = assetsIn(previous);
  if (record.skillVersion && record.skillVersion === current)
    throw new UsageError(
      `the project has taken over ${current} already, so there is nothing to compare with. To begin again: put the files back ` +
        'as they were before that run, research/.kickoff-files.json among them, and delete the .kickoff-new files',
    );
  if (record.skillVersion && version !== record.skillVersion)
    throw new UsageError(`the project was set up with ${record.skillVersion}, and ${previous} holds ${version ?? 'a version without a number'}`);
  const known = listModules(assetsDir);
  const modules = answers.modules.filter((name) => known.includes(name));
  const templates = listStage(record.stage, modules, assetsDir).filter(({ to }) => record.files[to]);
  // The answers as they were at the last run; those that the record does not keep are the ones of today.
  const then = { ...answers, ...record.answers, form: record.form, modules };
  const items = templates.flatMap((template) => {
    try {
      return render([template], then, { missing: new Map(), stage: record.stage, dryRun: true }).items;
    } catch (error) {
      if (error instanceof UsageError) return []; // a mark or a placeholder that this version no longer knows
      throw error;
    }
  });
  // All at once: fitting asks git about the whole project.
  const offered = fit(items).filter(({ to, content }) => content && hashOf(content) === record.files[to]);
  return { version, texts: new Map(offered.map(({ to, content }) => [to, content])) };
}
