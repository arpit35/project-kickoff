// Reads how this project works, for the Process sheet: its own process file and its own settings.
// The page has no words of its own about the process, so it cannot disagree with either.
import { join } from 'node:path'

import { readText } from '../../plan/lib/cli.mjs'
import { unlink } from './records.mjs'

export const PROCESS_FILE = 'research/plan/delivery-process.md'
export const CONFIG_FILE = 'research/delivery/delivery.config.json'

const isPlain = (value) => ['string', 'number', 'boolean'].includes(typeof value)

/** The Markdown before the first `##`, and each `##` section with its title. */
export function splitSections(markdown) {
  const sections = []
  const intro = []
  let fence = false
  for (const line of markdown.split('\n')) {
    if (/^\s*```/.test(line)) fence = !fence
    const heading = !fence && /^##\s+(.+)$/.exec(line)
    if (heading) sections.push({ title: heading[1].trim(), lines: [] })
    else if (fence || !/^#\s/.test(line)) (sections.at(-1)?.lines ?? intro).push(line)
  }
  const text = (lines) => unlink(lines.join('\n').trim())
  return { intro: text(intro), sections: sections.map((s) => ({ title: s.title, text: text(s.lines) })) }
}

/** The first sentence that says what a term is, from the list of the intro: "- A **slice** is a …". */
export const termsOf = (intro) =>
  Object.fromEntries([...intro.matchAll(/^[-*] (An? \*\*([\w-]+)\*\* is [^]*?\.)(?=\s|$)/gm)].map(([, text, term]) => [term, text.replace(/\*\*/g, '').replace(/\s+/g, ' ')]))

/** `{ file, intro, terms, sections, settings: [[name, value]] }`; what is missing is empty. */
export function readProcess(root, problems) {
  const markdown = readText(join(root, PROCESS_FILE))
  const settings = []
  try {
    const config = JSON.parse(readText(join(root, CONFIG_FILE)) ?? '{}')
    for (const key of ['maxAgents', 'lanes']) if (isPlain(config[key])) settings.push([key, config[key]])
    // proofRuns is one number, or one for a slice and one for a milestone.
    for (const [key, value] of Object.entries(config.verify ?? {})) if (isPlain(value) || (key === 'proofRuns' && value)) settings.push([key, value])
  } catch (error) {
    problems.push(`${CONFIG_FILE}: is not valid JSON (${error.message})`)
  }
  const parts = splitSections(markdown ?? '')
  return { file: PROCESS_FILE, config: CONFIG_FILE, ...parts, terms: termsOf(parts.intro), settings }
}
