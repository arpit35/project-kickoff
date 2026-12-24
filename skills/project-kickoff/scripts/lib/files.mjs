// Files and paths, the same on Windows, macOS and Linux.
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

const foldCase = process.platform === 'win32' || process.platform === 'darwin';
const fold = (value) => (foldCase ? value.toLowerCase() : value);

/** The real path of the nearest part of `target` that exists, with the rest added to it. */
export function realPathOf(target) {
  let existing = path.resolve(target);
  const rest = [];
  while (!existsSync(existing)) {
    const parent = path.dirname(existing);
    if (parent === existing) break;
    rest.unshift(path.basename(existing));
    existing = parent;
  }
  const real = existsSync(existing) ? realpathSync.native(existing) : existing;
  return path.join(real, ...rest);
}

/** True when `child` is `parent` itself or lies inside it. */
export function isInside(parent, child) {
  const relative = path.relative(fold(parent), fold(child));
  return relative === '' || (!path.isAbsolute(relative) && relative.split(path.sep)[0] !== '..');
}

/**
 * Lists the files under `root` as sorted relative paths with forward slashes.
 * `skipDir(relativePath, name)` leaves a folder out. Symbolic links are never followed; they are
 * returned apart, because a template tree may not hold any and a project may.
 */
export function listTree(root, { skipDir = () => false } = {}) {
  const files = [];
  const emptyDirs = [];
  const links = [];
  const visit = (dir, relative) => {
    const entries = readdirSync(dir, { withFileTypes: true });
    if (entries.length === 0 && relative) emptyDirs.push(relative);
    for (const entry of entries) {
      const childRelative = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) links.push(childRelative);
      else if (entry.isDirectory()) {
        if (!skipDir(childRelative, entry.name)) visit(path.join(dir, entry.name), childRelative);
      } else if (entry.isFile()) files.push(childRelative);
    }
  };
  if (existsSync(root) && lstatSync(root).isDirectory()) visit(root, '');
  return { files: files.sort(), emptyDirs: emptyDirs.sort(), links: links.sort() };
}

export const isBinary = (buffer) => buffer.subarray(0, 8000).includes(0);

/** The text of a file, or null when it is binary or cannot be read. */
export function readText(file) {
  let buffer;
  try {
    buffer = readFileSync(file);
  } catch {
    return null;
  }
  return isBinary(buffer) ? null : buffer.toString('utf8');
}

/**
 * Writes a file beside its place and then puts it there, so that a crash or a full disk never leaves
 * half a file. `isNew` refuses a place that is taken; `mode` is for a file that is not there yet.
 */
export function writeSafely(file, content, { isNew = false, mode = 0o644 } = {}) {
  const half = `${file}.${process.pid}.tmp`;
  mkdirSync(path.dirname(file), { recursive: true });
  try {
    const earlier = statSync(file, { throwIfNoEntry: false });
    if (isNew && earlier) throw new Error(`${file} exists now, so it was not written`);
    writeFileSync(half, content, { mode: earlier?.mode ?? mode });
    putInPlace(half, file);
  } catch (error) {
    rmSync(half, { force: true });
    throw error;
  }
}

/** On Windows a file that a virus scanner or an editor is reading cannot be replaced for a moment. */
function putInPlace(from, to, tries = 10) {
  try {
    renameSync(from, to);
  } catch (error) {
    if (tries <= 1 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    putInPlace(from, to, tries - 1);
  }
}

/** Lines as an editor counts them: a final newline does not start another line. */
export function countLines(text) {
  if (text === '') return 0;
  const lines = text.split('\n').length;
  return text.endsWith('\n') ? lines - 1 : lines;
}

/** The 1-based line number of a position in a text. */
export const lineAt = (text, index) => text.slice(0, index).split('\n').length;
