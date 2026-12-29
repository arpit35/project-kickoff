// Which part of a module a change is in. A file is split into its statements, each with the names it gives; two texts of
// one file then differ in names, and only who uses such a name has a test to run (named.mjs follows them).
//
// The rule for every doubt: the choice gets wider, never narrower. Cut in one place too many, a statement is a piece
// without a name, and a changed piece without a name concerns everybody who loads the file. A text that cannot be read to
// its end is not split at all. Another language needs a splitter of its own under SPLITTERS; until then its files are
// followed as a whole.
import { splitScript } from './parts-script.mjs'
import { splitPython } from './parts-python.mjs'

const SPLITTERS = [
  { files: /\.(?:[cm]?[jt]s|[jt]sx)$/, split: splitScript },
  { files: /\.py$/, split: splitPython },
]
const kept = new Map()

/**
 * The statements of a file, or null when nobody can split it. Each has
 * - `text`: its code without comments; `names`: what it gives the rest of the file; `isType`: gone before anything runs;
 * - `runs`: it does something as the file is loaded, beyond giving its names a value;
 * - `takes`: imports for the whole file, `{ from, name, as }` with the name `*` for all of a module (`path`: its words in
 *   the code, where the import has no name of its own); `inner`: the same for an import inside the statement;
 * - `gives`: what it hands on from another file, `{ from, name, as }`; `exports`: `[name here, name outside]`;
 * - `loads`: files it loads only for what they do; `specs`: every file it names in an import, also for types alone;
 * - `calls`: what it calls as the file is loaded, `[name, method or null]`; `bases` and `touches`: Python's classes and
 *   decorators whose maker may keep a list of what it made.
 */
export function split(path, text) {
  const splitter = SPLITTERS.find((s) => s.files.test(path))
  if (!splitter || typeof text !== 'string') return null
  const key = `${path.slice(path.lastIndexOf('.'))}\0${text}`
  if (!kept.has(key)) kept.set(key, splitter.split(text.replaceAll('\r', ''), path))
  return kept.get(key)
}

/** An own statement, with what is not said about it. */
export const part = (text, more = {}) => ({
  text, names: [], exports: [], takes: [], inner: [], gives: [], loads: [], specs: [], calls: [], bases: [], touches: [], runs: false, isType: false, ...more,
})

const WORD = /[\p{L}_$][\p{L}\p{N}_$]*/gu
/** Every word of a statement, those in its strings too: one too many is safe, one too few is not. */
export const wordsOf = (part) => (part.words ??= new Set(part.text.match(WORD) ?? []))

/** A comment that a program reads: it is code. */
export const isRead = (comment) => /@|ignore|pragma|webpack|cover|coding[:=]|^#!/.test(comment)
