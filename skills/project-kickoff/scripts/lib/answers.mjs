// The answers of the intake (kickoff.json): what they are, their defaults and their checks.
import { readFileSync } from 'node:fs';
import { UsageError } from './cli.mjs';
import { FORMS, PARTS } from './parts.mjs';

export const ANSWERS_FILE = 'research/kickoff.json';

const oneLine = (max) => (value) => {
  if (typeof value !== 'string' || value.trim() === '') return 'must be a text';
  if (value !== value.trim()) return 'has a space at the start or the end';
  if (value.length > max) return `is longer than ${max} characters`;
  // These characters would break a quoted value in YAML, JSON, HTML or a script.
  if (/["\\<>{}`\p{Cc}]/u.test(value)) return 'may not hold a line break or any of " \\ < > { } `';
  return null;
};

const matching = (pattern, what) => (value) =>
  typeof value === 'string' && pattern.test(value) ? null : `must be ${what}`;

const name = (value) => {
  const problem = oneLine(60)(value);
  if (problem) return problem;
  if (!/^[\p{L}\p{N}]/u.test(value)) return 'must start with a letter or a digit';
  return /: | #/.test(value) ? 'may not hold ": " or " #"; put the rest in the tagline' : null;
};

const version = matching(/^\d+(\.\d+){0,2}$/, 'a version such as 24 or 3.14');

const modules = (value) =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')
    ? null
    : 'must be a list of module names, or []';

const isPath = (value) => typeof value === 'string' && /^(?!\.{0,2}\/|.*\/\.\.?(\/|$))[^\\]+$/.test(value);
const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

const leftOut = (value) =>
  Array.isArray(value) &&
  value.every((item) => isPath(item) || (isObject(item) && isPath(item.path) && oneLine(200)(item.why) === null))
    ? null
    : 'must be a list of paths from the project folder, a folder with "/" at its end, each alone or as { "path", "why" }';

const later = (value) =>
  isObject(value) && Object.entries(value).every(([file, until]) => isPath(file) && oneLine(60)(until) === null)
    ? null
    : 'must be an object such as { "docs/x.md": "S-004" }: a path from the project folder, and the slice or milestone it waits for';

const pieces = (value) =>
  Array.isArray(value) && value.every((item) => typeof item === 'string')
    ? null
    : 'must be a list of names from assets/pieces.json, or [] for none of them';

const parts = (value) =>
  Array.isArray(value) && value.every((item) => PARTS.includes(item))
    ? null
    : `must be a list with any of ${PARTS.map((part) => `"${part}"`).join(', ')}, or []`;

/** What the files say as long as the GitHub account is not known. It is no answer, so it is never saved. */
export const NO_OWNER = 'OWNER';

/** The keys in the order they are saved. `ask` tells the reader how to get a missing answer; `onlyWith`
 *  names the module that needs the exact form, so that another host's accounts are not refused. */
const FIELDS = {
  projectName: { check: name, ask: 'the name people see, for example "Tidepool"' },
  projectSlug: {
    check: matching(
      /^(?=.{1,40}$)[a-z][a-z0-9]*(-[a-z0-9]+)*$/,
      'lowercase-with-hyphens, at most 40 characters, starting with a letter',
    ),
    ask: 'the name for folders and packages, for example "tidepool"',
  },
  tagline: { check: oneLine(160), ask: 'one line that says what the product does' },
  defaultBranch: {
    check: matching(/^(?!.*(\/\/|\.\.|\.lock$|\/$|\.$))[A-Za-z0-9][A-Za-z0-9._/-]*$/, 'a git branch name'),
    fallback: 'main',
  },
  maxAgents: {
    check: (value) => (Number.isInteger(value) && value >= 1 ? null : 'must be a whole number of 1 or more'),
    fallback: 3,
  },
  modules: { check: modules, fallback: [] },
  parts: {
    check: parts,
    ask:
      'what the product consists of: "screens" for something people look at in a browser or an app, "server" for ' +
      'something that runs and answers others, "remote" for a repository online with checks there; [] for a command ' +
      'line tool or a library without one',
  },
  // The pieces of Docker and CI. Without this answer the project gets all of them (pieces.mjs).
  pieces: { check: pieces },
  form: { check: (value) => (FORMS.includes(value) ? null : 'must be "whole" or "lean"') },
  nodeVersion: {
    check: version,
    ask:
      "the Node that runs the project's own scripts, here and in CI, whatever the product is written in: " +
      'the current long-term-support version, looked up and not remembered',
  },
  pythonVersion: { check: version, ask: 'the Python version of the backend, looked up and not remembered' },
  githubOwner: {
    onlyWith: 'github',
    check: matching(
      /^(?=.{1,39}$)[A-Za-z0-9]+(-[A-Za-z0-9]+)*$/,
      'a GitHub user or organisation name; when it is not known yet, leave the module github out for now and add it later',
    ),
    fallback: NO_OWNER,
  },
  leftOut: { check: leftOut },
  later: { check: later },
  date: { check: matching(/^\d{4}-\d{2}-\d{2}$/, 'a date as YYYY-MM-DD') },
};

const quoted = (keys) => keys.map((key) => `"${key}"`).join(', ');
const isMissing = (value) => value === undefined || value === null || value === '';

/** The local date as YYYY-MM-DD. */
export function today(now = new Date()) {
  const two = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export function readAnswersFile(file) {
  let text;
  try {
    text = readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  } catch (error) {
    throw new UsageError(`cannot read the answers in ${file} (${error.code ?? error.message})`);
  }
  try {
    const value = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch (error) {
    throw new UsageError(`${file} is not valid JSON: ${error.message}`);
  }
  throw new UsageError(`${file} must hold one JSON object with the answers`);
}

/**
 * Fills the defaults and checks every answer, for the modules that are chosen. Returns
 * `{ answers, problems, warnings, missing }`; `missing` holds the answers that have no default (each is an error only when a chosen template
 * needs it, except the three that every project has).
 */
export function checkAnswers(raw, chosen = Array.isArray(raw.modules) ? raw.modules : []) {
  const answers = {};
  const problems = [];
  const missing = new Map();
  for (const [key, field] of Object.entries(FIELDS)) {
    if (isMissing(raw[key])) {
      if (field.fallback !== undefined) answers[key] = structuredClone(field.fallback);
      else if (field.ask) missing.set(key, field.ask);
      continue;
    }
    const check = field.onlyWith && !chosen.includes(field.onlyWith) ? oneLine(100) : field.check;
    const problem = check(raw[key]);
    if (problem) problems.push(`answer "${key}" ${problem} (it is ${JSON.stringify(raw[key])})`);
    else answers[key] = raw[key];
  }
  for (const key of ['projectName', 'projectSlug', 'tagline']) {
    if (missing.has(key)) problems.push(`answer "${key}" is missing: ${missing.get(key)}`);
  }
  const unknown = Object.keys(raw).filter((key) => !Object.hasOwn(FIELDS, key));
  const keys = Object.keys(FIELDS).join(', ');
  const warnings =
    unknown.length === 0 ? [] : [`${quoted(unknown)} is not known and is not saved; the answers are ${keys}`];
  return { answers, problems, warnings, missing };
}

/** The answers in their fixed order, ready to save. */
export const orderAnswers = (answers) =>
  Object.fromEntries(
    Object.keys(FIELDS)
      .filter((key) => !isMissing(answers[key]) && !(key === 'githubOwner' && answers[key] === NO_OWNER))
      .map((key) => [key, answers[key]]),
  );
