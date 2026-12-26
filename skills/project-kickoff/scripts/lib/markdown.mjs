// Just enough Markdown: frontmatter, links, named paths and heading anchors. No dependency, no full parser.
import path from 'node:path';

/** Blanks out fenced code blocks and, unless told not to, inline code. Line numbers stay. */
export function stripCode(text, { inline = true } = {}) {
  let fence = null;
  const lines = text.split('\n').map((line) => {
    const mark = /^\s*(?:>\s*)?(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = null;
      return '';
    }
    if (mark) {
      fence = mark;
      return '';
    }
    return line;
  });
  const out = lines.join('\n');
  if (!inline) return out;
  return out.replace(/(?<!`)(`+)(?!`)([^\n]*?[^`\n])\1(?!`)/g, (all) => ' '.repeat(all.length));
}

/** The targets of `[a](target)`, `![a](target)` and `[a]: target`, outside code. */
export function findLinks(text) {
  const clean = stripCode(text);
  const inline = /\]\(\s*(<[^>\n]*>|[^()\s]*(?:\([^()\s]*\)[^()\s]*)*)(?:\s+["'][^\n]*?["'])?\s*\)/g;
  const reference = /^ {0,3}\[[^\]\n]+\]:\s+(\S+)/gm;
  return [...clean.matchAll(inline), ...clean.matchAll(reference)].map((match) => ({
    target: match[1].replace(/^<|>$/g, ''),
    line: clean.slice(0, match.index).split('\n').length,
  }));
}

/** The anchors GitHub gives to the headings of a text, plus explicit `id` and `name` attributes. */
export function findAnchors(text) {
  const anchors = new Set();
  const seen = new Map();
  for (const line of stripCode(text, { inline: false }).split('\n')) {
    for (const match of line.matchAll(/\b(?:id|name)="([^"]+)"/g)) anchors.add(match[1]);
    const heading = /^ {0,3}#{1,6}\s+(.*?)\s*#*\s*$/.exec(line)?.[1];
    if (heading === undefined) continue;
    const slug = heading
      .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/<\/?[a-z][^>]*>/gi, '')
      .trim()
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}\p{Pc}\- ]/gu, '')
      .replace(/ /g, '-');
    const times = seen.get(slug) ?? 0;
    seen.set(slug, times + 1);
    anchors.add(times === 0 ? slug : `${slug}-${times}`);
  }
  return anchors;
}

/** True for a link that points at a file of the same tree (not a URL, not a mail address). */
export const isRelativeLink = (target) =>
  target !== '' && !/^[a-z][a-z0-9+.-]*:/i.test(target) && !target.startsWith('//');

/**
 * What is wrong with a relative link of the page `base`, or null. `file` and `line` say where it stands;
 * `exists` and `textOf` answer for the paths of the tree that the page is part of.
 */
export function brokenLink({ file, line, target }, base, exists, textOf) {
  if (!isRelativeLink(target)) return null;
  const link = splitLink(target);
  const to =
    link.file === ''
      ? base
      : path.posix.normalize(path.posix.join(path.posix.dirname(base), link.file)).replace(/\/$/, '');
  if (to.startsWith('..') || !exists(to)) return `${file}:${line}  ${target} does not exist`;
  if (link.anchor && to.endsWith('.md') && !findAnchors(textOf(to)).has(link.anchor))
    return `${file}:${line}  ${target}: there is no heading for #${link.anchor}`;
  return null;
}

const NAMED_PATH =
  /(?<![\w./<>*{}$-])((?:references|assets|scripts|landing-page|evals|research|docs|infra|\.claude|\.github|site|frontend|backend)\/[\w./@*<>{}…-]*)/g;

/** `[{ wanted, index }]`: the paths a text names, without patterns, examples and ids. */
export const namedPaths = (text) =>
  [...text.matchAll(NAMED_PATH)]
    .map((match) => ({ wanted: match[1].replace(/[.…]+$/, '').replace(/\/$/, ''), index: match.index }))
    .filter(({ wanted }) => wanted.includes('/') && !/[*<>{}…]|NNN|\bM[N\d]|\b[ST]-?\d/.test(wanted));

const cellsOf = (row) => row.replace(/\[\[FILL.*?\]\]|`[^`]*`/g, '').split(/(?<!\\)\|/).length;

/**
 * What a cut leaves behind in a page: two blank lines, a heading with nothing under it, a numbered list that does not
 * count on, a table without its rule or its rows, or with a row of another width. `[{ line, what }]`.
 */
export function shapeProblems(text) {
  const lines = stripCode(text, { inline: false }).replace(/\r$/gm, '').split('\n');
  const found = [];
  const isRow = (line) => /^ *\|/.test(line ?? '');
  const source = text.split('\n');
  const next = new Map(); // the number that comes next, by how far the list is indented
  let head = 0;
  lines.forEach((line, i) => {
    const say = (what) => found.push({ line: i + 1, what });
    if (i > 0 && source[i].trim() === '' && source[i - 1].trim() === '' && i + 1 < lines.length)
      say('a second blank line');
    const heading = /^(#+) /.exec(line);
    if (heading) {
      const after = lines.slice(i + 1).find((other, j) => other.trim() || source[i + 1 + j].trim());
      const level = /^(#+) /.exec(after ?? '#')?.[1].length;
      if (after === undefined || level <= heading[1].length) say(`nothing stands under "${line}"`);
    }
    const item = /^( *)(\d+)\. /.exec(line);
    if (heading || (/^\S/.test(line) && !item && !/^[-*] /.test(line) && !isRow(line))) next.clear();
    if (item) {
      const wanted = next.get(item[1].length) ?? 1;
      if (Number(item[2]) !== wanted) say(`the item ${item[2]} should be number ${wanted}`);
      next.set(item[1].length, wanted + 1);
      for (const indent of next.keys()) if (indent > item[1].length) next.delete(indent);
    }
    if (!isRow(line)) return;
    if (!isRow(lines[i - 1])) {
      head = i;
      if (!/^ *\|[\s:|-]+$/.test(lines[i + 1] ?? '')) say('a table without the rule under its first row');
      else if (!isRow(lines[i + 2])) say('a table without rows');
    } else if (cellsOf(line) !== cellsOf(lines[head])) say('a row with another number of cells than its table');
  });
  return found;
}

/** Splits `docs/a%20b.md#part` into its decoded path and its anchor. */
export function splitLink(target) {
  const decode = (value) => {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  };
  const [file, ...anchor] = target.split('#');
  return { file: decode(file.split('?')[0]), anchor: decode(anchor.join('#')) };
}

/** `metadata.version` of a SKILL.md, or null. A copied skill has no other file that says it. */
export const skillVersion = (text) =>
  /^metadata:[ \t]*\r?\n(?:[ \t]+\S.*\r?\n)*?[ \t]+version:[ \t]*["']?(\d+(?:\.\d+)+)/m.exec(text ?? '')?.[1] ?? null;

/**
 * Reads the frontmatter of a Markdown file. It knows the YAML that agent definitions and skills
 * use: `key: value`, quoted values, block scalars and indented children. It also reports what a
 * real YAML parser would refuse there, above all an unquoted value that holds ": ".
 */
export function readFrontmatter(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!match) return { values: null, problems: ['no frontmatter between two "---" lines at the top'] };
  const values = {};
  const problems = [];
  const lines = match[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim() === '' || line.startsWith('#')) continue;
    const pair = /^([A-Za-z][\w-]*):(?:[ \t]+(.*))?$/.exec(line);
    if (!pair) {
      problems.push(`frontmatter line ${i + 2} is not "key: value"`);
      continue;
    }
    const children = [];
    while (i + 1 < lines.length && /^(\s|- |$)/.test(lines[i + 1])) {
      children.push(lines[i + 1].trim());
      i += 1;
    }
    if (Object.hasOwn(values, pair[1])) problems.push(`frontmatter key "${pair[1]}" appears twice`);
    values[pair[1]] = readScalar((pair[2] ?? '').trim(), children, pair[1], problems);
  }
  return { values, problems };
}

function readScalar(raw, children, key, problems) {
  if (/^[|>][+-]?\d*$/.test(raw)) return children.join(raw[0] === '|' ? '\n' : ' ').trim();
  const whole = [raw, ...children].join(' ').trim();
  if (raw === '' || raw[0] === '[' || raw[0] === '{') return whole;
  if (raw[0] === '"' || raw[0] === "'") {
    if (whole.length < 2 || whole.at(-1) !== raw[0]) {
      problems.push(`frontmatter "${key}" has a quote that is not closed`);
      return whole;
    }
    const inner = whole.slice(1, -1);
    return raw[0] === "'" ? inner.replaceAll("''", "'") : inner.replaceAll('\\"', '"');
  }
  if (/:(\s|$)/.test(whole)) {
    problems.push(`frontmatter "${key}" holds ": " without quotes, which is not valid YAML`);
  }
  if (/\s#/.test(whole)) {
    problems.push(`frontmatter "${key}" holds " #" without quotes, so YAML cuts the text there`);
  }
  if (/^[&*!%@`]/.test(raw)) problems.push(`frontmatter "${key}" starts with "${raw[0]}" and needs quotes`);
  return whole;
}

/** What is wrong with the frontmatter of an agent definition, one line for each problem. */
export function agentProblems(text, expectedName) {
  const { values, problems } = readFrontmatter(text);
  if (!values) return problems;
  const found = [...problems];
  if (!values.name) found.push('frontmatter has no "name"');
  else if (values.name !== expectedName) found.push(`"name" is ${values.name}, the file says ${expectedName}`);
  if (!values.description) found.push('frontmatter has no "description"');
  for (const key of ['model', 'effort']) {
    if (Object.hasOwn(values, key)) found.push(`sets "${key}"; agents use the session's, so take the line out`);
  }
  return found;
}
