// Path patterns, as delivery.config.json writes them. Paths are repository paths with forward slashes.
//
//   *            anything but a slash          **           any folders, or none
//   ?            one character but a slash     {ts,tsx}     one of these
//   {name}       one word (letters, digits, _ and -) kept under that name; the same name again must be the same word
//   folder/      everything under the folder   !pattern     in a list: leave these out

/** A text as a pattern that matches exactly it. */
export const escapeRegExp = (text) => String(text).replace(/[.+^$()|[\]\\*?{}]/g, '\\$&')

const cache = new Map()

/** The regular expression of one pattern. `words` fills in named words that are already known. */
export function globToRegExp(glob, words = {}) {
  const key = `${glob}\0${JSON.stringify(words)}`
  if (cache.has(key)) return cache.get(key)
  const text = glob.endsWith('/') ? `${glob}**` : glob
  const seen = new Set()
  let out = ''
  for (let i = 0; i < text.length; i++) {
    const rest = text.slice(i)
    if (rest.startsWith('**/')) {
      out += '(?:[^/]+/)*'
      i += 2
    } else if (rest.startsWith('**')) {
      out += '.*'
      i += 1
    } else if (text[i] === '*') out += '[^/]*'
    else if (text[i] === '?') out += '[^/]'
    else if (text[i] === '{') {
      const end = text.indexOf('}', i)
      if (end < 0) throw new Error(`the pattern ${glob} opens a { that it does not close`)
      const inner = text.slice(i + 1, end)
      if (inner.includes(',')) {
        const parts = inner.split(',').map((p) => escapeRegExp(p).replaceAll('\\*', '[^/]*'))
        out += `(?:${parts.join('|')})`
      } else if (Object.hasOwn(words, inner)) out += escapeRegExp(words[inner])
      else if (seen.has(inner)) out += `\\k<${inner}>`
      else if (/^[a-zA-Z]\w*$/.test(inner)) {
        out += `(?<${inner}>[\\w-]+)`
        seen.add(inner)
      } else throw new Error(`the pattern ${glob} has a {${inner}} it cannot read`)
      i = end
    } else out += escapeRegExp(text[i])
  }
  const regExp = new RegExp(`^${out}$`)
  cache.set(key, regExp)
  return regExp
}

/** The words a path gives a pattern's names, `{}` for a match without names, null for no match. */
export function captures(glob, path) {
  const m = globToRegExp(glob).exec(path)
  return m ? { ...(m.groups ?? {}) } : null
}

/** A test of paths against a list of patterns: one matches, and no `!pattern` does. */
export function matcher(globs = [], words = {}) {
  const yes = globs.filter((g) => !g.startsWith('!')).map((g) => globToRegExp(g, words))
  const no = globs.filter((g) => g.startsWith('!')).map((g) => globToRegExp(g.slice(1), words))
  return (path) => yes.some((r) => r.test(path)) && !no.some((r) => r.test(path))
}

/** Whether a path is inside a write set, whose entries are files, folders (with or without a slash) or patterns. */
export function inWriteSet(writeSet, path) {
  return writeSet.some((entry) => {
    const e = entry.trim().replace(/^\.\//, '')
    return e !== '' && (path.startsWith(`${e.replace(/\/$/, '')}/`) || globToRegExp(e).test(path))
  })
}
