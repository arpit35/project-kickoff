// An answer that changes later, such as the tagline of an idea that took another direction. The scaffold updates
// the files that nobody has touched. A file that is filled in belongs to the project, so no script rewrites it:
// the record keeps the old words, and the doctor names the files that still hold them.
import { NO_OWNER } from './answers.mjs';
import { lineAt, readText } from './files.mjs';
import { ok, verdict } from './verdict.mjs';

const ANSWERS = 'research/kickoff.json';
const RECORD = 'research/.kickoff-files.json';

/** The answers that stand in files as words. */
const WORDS = ['tagline', 'projectName', 'projectSlug', 'githubOwner'];
/** These may be a common word too, so only the files whose template carries them are read. */
const PLACE_OF = { projectSlug: '{{PROJECT_SLUG}}', githubOwner: '{{GITHUB_OWNER}}' };

/** What tells of the past keeps the words of its day. The settings are compared with the answers by a check of their own. */
const LEFT_ALONE = [
  /^CHANGELOG\.md$|^docs\/adr\//,
  /^research\/(PROGRESS\.md$|kickoff\.json$|\.kickoff-files\.json$|(research_notes|reports)\/)/,
  /^research\/plan\/(research-digest|competitor-matrix|gaps|decisions)\.json$/,
  /^research\/delivery\/((logs|briefs|reports|milestones)\/|(decisions-log|followups)\.md$|delivery\.config\.json$)/,
];

/** The values that answers had at earlier runs and have no more, for the record: `{ tagline: ['…'] }`. */
export function formerlyOf({ answers: before, formerly }, now) {
  const all = WORDS.map((key) => {
    const earlier = Array.isArray(formerly?.[key]) ? formerly[key] : [];
    const isOld = (value) => typeof value === 'string' && ![now[key], NO_OWNER, ''].includes(value);
    return [key, [...new Set([...earlier, before[key]])].filter(isOld)];
  });
  return Object.fromEntries(all.filter(([, values]) => values.length > 0));
}

/** Finds a value as whole words, also where a line breaks inside it. */
const patternOf = (value, flags) => {
  const words = value.trim().split(/\s+/);
  const escaped = words.map((word) => word.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&'));
  return new RegExp(`(?<![\\p{L}\\p{N}_]-?)${escaped.join('\\s+')}(?![\\p{L}\\p{N}_])`, flags);
};

/** The line of the first old value in a text, or null. The new one may hold the old one, so it is blanked first. */
function lineOfOld(text, key, now, values) {
  const flags = key === 'tagline' ? 'iu' : 'u';
  const blank = (all) => all.replace(/[^\n]/g, ' ');
  const rest = now ? text.replace(patternOf(now, `${flags}g`), blank) : text;
  const places = values.map((value) => patternOf(value, flags).exec(rest)?.index).filter((index) => index !== undefined);
  return places.length > 0 ? lineAt(rest, Math.min(...places)) : null;
}

/** Whether the answers have changed and the files have not followed, as a verdict of the doctor. */
export function checkOldAnswers(project) {
  const { recorded, formerly } = project;
  const answers = project.answers ?? {};
  const moved = Object.keys(recorded).filter((key) => answers[key] !== undefined && answers[key] !== recorded[key]);
  if (moved.length > 0)
    return verdict(
      moved.map((key) => `${ANSWERS} has another ${key} than at the last run of scaffold.mjs`),
      {
        status: 'warn',
        bad: 'an answer has changed, and no file knows it yet',
        fix: 'Run scaffold.mjs again: it brings the files along that nobody has changed. Then this check names the others.',
      },
    );
  const items = [];
  for (const [key, values] of Object.entries(formerly)) {
    if (!WORDS.includes(key) || !Array.isArray(values) || values.length === 0) continue;
    const isRead = (file) =>
      !LEFT_ALONE.some((past) => past.test(file)) &&
      (!PLACE_OF[key] || (readText(project.sourceOf(file) ?? '') ?? '').includes(PLACE_OF[key]));
    for (const file of project.files.filter(isRead)) {
      const line = lineOfOld(project.text(file) ?? '', key, answers[key], values);
      if (line !== null) items.push(`${file}:${line}  the old ${key}`);
    }
  }
  if (items.length === 0) return ok('no file holds an old answer');
  return verdict(items, {
    status: 'warn',
    bad: 'an answer has changed, and these files still say the old words',
    fix:
      `Bring each one in line with ${ANSWERS}. No script does it, because these files are filled in. When the old words ` +
      `are meant to stay, take them out of "formerly" in ${RECORD}.`,
  });
}
