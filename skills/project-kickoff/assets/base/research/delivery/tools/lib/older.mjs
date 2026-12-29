// The text of a file before a change: before the slice, from its base in git; before a repair, from what the run before it
// kept, or from git when it was committed.
import { textsAt } from './repo.mjs'
import { keptText } from './state.mjs'

/** `before(change)` for makeSelector: the text, or null when the file is new or nobody has it. Git is asked once for a slice. */
export function olderTexts({ slice, base, changed, isCode }) {
  const names = ({ path, id }) => (id === undefined ? `${base}:${path}` : id)
  const texts = new Map()
  const load = (list) => {
    const missing = list.map(names).filter((name) => name && !texts.has(name))
    for (const [name, text] of missing.length ? textsAt(missing) : []) texts.set(name, text)
  }
  return (change) => {
    const name = names(change)
    if (!name) return null
    if (!texts.has(name) && change.id !== undefined) {
      const kept = keptText(slice, change.id)
      if (kept !== null) texts.set(name, kept)
    }
    if (!texts.has(name)) load(change.id === undefined ? [change, ...changed.filter((c) => !c.noFile && isCode(c.path))] : [change])
    return texts.get(name)
  }
}
