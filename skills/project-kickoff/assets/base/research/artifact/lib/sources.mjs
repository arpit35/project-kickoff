// What the page reads from the plan's own files, because roadmap.json leaves it out: it is for a reader
// and in no count, and no slice is built from it.
import { join } from 'node:path'

import { readText } from '../../plan/lib/cli.mjs'
import { tableRows, unlink } from './records.mjs'

const list = (value) => (Array.isArray(value) ? value : [])

/** `plan` is what loadPlan gives, `read` reads one JSON file of the project. */
export function readOwn(plan, read) {
  const flow = read('research/plan/recommended-flow.json') ?? {}
  return {
    parked: plan.featureDocs.flatMap(({ code, doc }) => list(doc.parked).map((item) => ({ ...item, area: code }))),
    ownerFlow: flow.ownerFlow ?? [],
    changes: flow.changes ?? [],
    system: read('research/plan/areas.json')?.system ?? [],
  }
}

/** The files that a topic or a competitor names as its notes: file name -> text, for the page to open in a fold. */
export function readNotes(root, digest, notes) {
  const found = {}
  for (const { id, notesFile } of [...list(digest?.topics), ...list(digest?.competitors)]) {
    if (typeof notesFile !== 'string' || !notesFile || found[notesFile]) continue
    const text = /^research\/(?!.*\.\.).+\.md$/.test(notesFile) ? readText(join(root, notesFile)) : null
    if (text === null) notes.push(`research/plan/research-digest.json: ${id} names the notes ${notesFile}, which are no .md file under research/ that is there`)
    else found[notesFile] = unlink(text.trim())
  }
  return found
}

/** The words of the project with their meaning: the table "Word | Meaning" of the vision brief, when it has one. */
export function readWords(root, problems) {
  const file = 'research/00-vision-brief.md'
  const text = readText(join(root, file))
  if (!/^\|\s*Word\s*\|\s*Meaning\s*\|/im.test(text ?? '')) return []
  return tableRows(text, file, ['Word', 'Meaning'], problems).map(({ cells: [word, meaning] }) => ({ word, meaning }))
}
