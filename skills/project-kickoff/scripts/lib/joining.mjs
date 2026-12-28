// Three versions of one file: what the skill offered then, what it offers now, and what the project made of the first.
// git joins them. Nothing of the project's is dropped: where both changed the same lines it is a collision, and a person
// or an agent decides.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isBinary } from './files.mjs';

const WORKER = fileURLToPath(new URL('./joining-worker.mjs', import.meta.url));
const withLf = (buffer) => buffer.toString('utf8').replaceAll('\r\n', '\n');

/** Runs a command on copies of these texts, `{ name: text }`, in one folder that goes away again. */
function onCopies(texts, command, args) {
  const folder = mkdtempSync(path.join(tmpdir(), 'kickoff-join-'));
  try {
    for (const [name, text] of Object.entries(texts)) writeFileSync(path.join(folder, name), text);
    const result = spawnSync(command, args, { cwd: folder, encoding: 'utf8', windowsHide: true, maxBuffer: 256 * 1024 * 1024 });
    return result.error ? null : { code: result.status, out: result.stdout };
  } finally {
    rmSync(folder, { recursive: true, force: true, maxRetries: 3 });
  }
}

const HUNK = /^<{7} [\s\S]*?^>{7} .*$/gm;

function countLines(text) {
  const counts = new Map();
  for (const line of text.split('\n').map((line) => line.trim())) counts.set(line, (counts.get(line) ?? 0) + 1);
  return counts;
}

/**
 * The lines that stand in the joined text more often than in either of the two: both sides had added the same one, in
 * different places, and git keeps both. A short line, such as `return null`, may well be there twice on purpose.
 */
function doubled(joined, ...sides) {
  const before = sides.map(countLines);
  return [...countLines(joined)]
    .filter(([line, n]) => line.length >= 30 && /[a-z]/i.test(line) && before.every((counts) => (counts.get(line) ?? 0) < n))
    .map(([line]) => line);
}

/**
 * Joins many files, several at once: `[{ file, mine, earlier, offered }]` gives for each one
 * `{ content, collisions, isRelaid, twice }`: the project's file with the skill's change in it, the places where both
 * changed the same lines, as git shows them, whether that needed the skill's layout in the project's file, and the lines
 * that came in twice. Null for a file that is no text, and for all when git is not there.
 */
export function joinAll(files, labels = ['yours', 'then', 'now']) {
  const jobs = files.filter(({ mine, earlier, offered }) => ![mine, earlier, offered].some(isBinary));
  if (jobs.length === 0) return files.map(() => null);
  const texts = Object.fromEntries(
    jobs.flatMap(({ mine, earlier, offered }, n) => [
      [`${n}.mine`, withLf(mine)],
      [`${n}.then`, withLf(earlier)],
      [`${n}.now`, withLf(offered)],
    ]),
  );
  const wanted = JSON.stringify({ files: jobs.map(({ file }) => file), labels });
  const result = onCopies({ ...texts, 'wanted.json': wanted }, process.execPath, [WORKER]);
  const joined = result?.code === 0 ? JSON.parse(result.out) : [];
  return files.map((job) => {
    const { out, places, isRelaid } = joined[jobs.indexOf(job)] ?? {};
    if (out === undefined) return null;
    const isCrlf = job.mine.includes('\r\n');
    return {
      content: Buffer.from(isCrlf ? out.replaceAll('\n', '\r\n') : out),
      collisions: places === 0 ? [] : (out.match(HUNK) ?? ['']),
      isRelaid,
      twice: places === 0 ? doubled(out, withLf(job.mine), withLf(job.offered)) : [],
    };
  });
}

/** What changed between two versions, as git prints it, without its first lines. An empty text when nothing did. */
export function changeBetween(earlier, offered) {
  const texts = { then: withLf(earlier), now: withLf(offered) };
  const result = onCopies(texts, 'git', ['diff', '--no-index', '--no-color', '--no-ext-diff', '-U2', 'then', 'now']);
  if (!result || result.code > 1) return null;
  return result.out.slice(Math.max(0, result.out.indexOf('\n@@') + 1)).trimEnd();
}
