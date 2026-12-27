// Joins the files that joining.mjs laid into this folder, several at once, and prints what came out as JSON. It is a
// program of its own because the scaffold does one thing after another, and a git for each file takes its time.
import { execFile } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { layoutFree, layoutFreeLines } from './layout.mjs';

const AT_ONCE = 8;
const { files, labels } = JSON.parse(readFileSync('wanted.json', 'utf8'));
const read = (name) => readFileSync(name, 'utf8');

const git = (...args) =>
  new Promise((resolve) => {
    execFile('git', args, { encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024 }, (error, out) =>
      resolve({ code: error ? error.code : 0, out }),
    );
  });

const HUNK = /^<{7} .*\n([^]*?)^\|{7} .*\n([^]*?)^={7}\n([^]*?)^>{7} .*\n/gm;
const HINT = '[[FILL:';

/** Takes the project's side where the skill changed nothing but its hints for what to write there, and that is written. */
function withoutHints({ out, places }) {
  let settled = 0;
  const text = out.replaceAll(HUNK, (all, mine, then, now) => {
    const [before, after] = [then, now].map((side) => side.split('\n'));
    const changed = [...before.filter((line) => !after.includes(line)), ...after.filter((line) => !before.includes(line))];
    if (mine.includes(HINT) || !changed.every((line) => line.includes(HINT))) return all;
    settled += 1;
    return mine;
  });
  return { out: text, places: places - settled };
}

/** `{ out, places }`, or null. The exit code is the number of collisions; from 128 on git could not do it. */
async function merge(mine, then, now) {
  const names = labels.flatMap((label) => ['-L', label]);
  const { code, out } = await git('merge-file', '-p', '--diff3', ...names, mine, then, now);
  return Number.isInteger(code) && code < 128 ? withoutHints({ out, places: code }) : null;
}

/**
 * Writes one side's text in the layout of what the project was offered, wherever nothing but the layout differs, and
 * gives the copy's name. A formatter touches lines everywhere, and each would collide with the other side's edit beside it.
 */
async function relaid(file, side, then) {
  const names = [then, side];
  const texts = names.map(read);
  const lines = texts.map((text) => text.split('\n'));
  names.forEach((name, i) => writeFileSync(`${name}.bare`, layoutFreeLines(file, texts[i]).join('\n')));
  const { code, out } = await git('diff', '--no-index', '--no-color', '--no-ext-diff', '--text', '-U0', ...names.map((name) => `${name}.bare`));
  if (code !== 0 && code !== 1) return side;
  // One line more on both sides: whether a comma at an end counts is told by what follows it.
  const bare = (i, from, count) => layoutFree(file, Buffer.from(lines[i].slice(from, from + count + 1).join('\n')));
  const text = [];
  let at = 0;
  for (const found of out.matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)) {
    const [a, b, c, d] = found.slice(1).map((number) => Number(number ?? 1));
    // A side without lines names the line before the place.
    const [then0, side0] = [b ? a - 1 : a, d ? c - 1 : c];
    const isLayout = bare(0, then0, b) === bare(1, side0, d);
    text.push(...lines[0].slice(at, then0), ...(isLayout ? lines[0].slice(then0, then0 + b) : lines[1].slice(side0, side0 + d)));
    at = then0 + b;
  }
  writeFileSync(`${side}.relaid`, [...text, ...lines[0].slice(at)].join('\n'));
  return `${side}.relaid`;
}

/** As the files are; and when that collides, once more without what only a formatter did, on either side. */
async function join(file, n) {
  const [mine, then, now] = ['mine', 'then', 'now'].map((name) => `${n}.${name}`);
  const plain = await merge(mine, then, now);
  if (!plain?.places || !layoutFreeLines(file, '')) return plain;
  const second = await merge(await relaid(file, mine, then), then, await relaid(file, now, then));
  return second && second.places < plain.places ? { ...second, isRelaid: true } : plain;
}

const results = [];
const waiting = files.entries();
const lane = async () => {
  for (const [n, file] of waiting) results[n] = await join(file, n);
};
await Promise.all(Array.from({ length: AT_ONCE }, lane));
process.stdout.write(JSON.stringify(results));
