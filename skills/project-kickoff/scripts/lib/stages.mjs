// The set of files a project gets, in two stages. An idea may rightly end after its research, so the first
// stage places only what the research needs; the full set comes when the owner has chosen to go on.
import { listTemplates, templatesOf } from './templates.mjs';

export const RESEARCH = 'research';
export const FULL = 'full';
export const STAGES = [RESEARCH, FULL];

/** The base files of the research stage, as project paths. What a page, a script or an agent of this list
 *  opens has to be in it too; check-skill.mjs holds the list to that. */
export const RESEARCH_FILES = [
  '.gitignore',
  '.claude/agents/market-researcher.md',
  '.claude/agents/research-critic.md',
  'CLAUDE.md',
  'README.md',
  'research/00-vision-brief.md',
  'research/PROGRESS.md',
  'research/README.md',
  'research/research_notes/README.md',
  'research/research_notes/competitors/README.md',
  'research/reports/README.md',
  'research/plan/research-digest.json',
  'research/plan/competitor-matrix.json',
  'research/plan/gaps.json',
  'research/plan/check-research.mjs',
  'research/plan/ledger.mjs',
  'research/plan/lib/cli.mjs',
  'research/plan/lib/ledger.mjs',
  'research/plan/lib/table.mjs',
];

/** Files that grow: in the research stage they end before this line, and the full set adds the rest. So
 *  nothing in the small set speaks of files, tools or steps that are not there yet. */
export const GROWS_AT = {
  '.gitignore':
    '# Delivery: raw logs of the checks, and git worktrees of slices that run side by side (each is a whole checkout)',
  'research/PROGRESS.md': '## After the gate',
  'research/README.md': '## The plan and its delivery',
};

/** Files that the skill only begins. Filled in they are the project's data, its log or the owner's words, so an upgrade
 *  leaves them alone and says that their form has news; references/upgrading.md tells which. */
const SEEDS = [
  /^(CHANGELOG|docs\/(data-map|whats-new|adr\/0001-[\w-]+|design\/site(-copy)?))\.md$/,
  /^research\/(00-vision-brief|PROGRESS|delivery\/(decisions-log|followups|owner-actions))\.md$/,
  /^research\/plan\/[\w-]+\.json$/,
];
export const isSeed = (file) => SEEDS.some((pattern) => pattern.test(file));

/** A template of this folder takes the place of the base's file with the same path. */
const OWN_FOLDER = `stages/${RESEARCH}`;

/** The templates of a stage. A template whose file grows carries the line as `growsAt`. */
export function listStage(stage, modules, assetsDir) {
  const all = listTemplates(stage === RESEARCH ? [] : modules, assetsDir).map((item) =>
    Object.hasOwn(GROWS_AT, item.to) ? { ...item, growsAt: GROWS_AT[item.to] } : item,
  );
  if (stage !== RESEARCH) return all;
  const own = new Map(templatesOf(OWN_FOLDER, assetsDir).map((item) => [item.to, item]));
  return all.filter(({ to }) => RESEARCH_FILES.includes(to)).map((item) => own.get(item.to) ?? item);
}

/** `{ start, rest }`: a text before a line and from it on. `rest` is empty when it has no such line. */
export function splitAt(text, first) {
  const lines = text.split('\n');
  const at = lines.findIndex((line) => line.trimEnd() === first);
  if (at < 0) return { start: text, rest: '' };
  return { start: `${lines.slice(0, at).join('\n').trimEnd()}\n`, rest: lines.slice(at).join('\n') };
}
