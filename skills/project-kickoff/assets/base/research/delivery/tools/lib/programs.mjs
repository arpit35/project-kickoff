// The programs that steps start, and what to do about one that this machine does not have. The doctor of the set-up, a
// slice's run and a milestone's run all ask here, so that they name the same programs and the same ways out.
import { short } from './cli.mjs'
import { findProgram } from './spawn.mjs'

/** The program a step cannot do without: its first word, or the one it names because the first word only wraps it. */
export const programOf = (step) => step.program ?? (step.command ?? step.scoped)[0]

/** Whether a program is here. One that is given as a path belongs to the project: a step before it installs it. */
export const isHere = (name) => name === 'node' || /[\\/{]/.test(name) || findProgram(name) !== null

/** The programs that are not here, by name: `[{ program, steps: [ids], isNoted }]`. `isNoted`: a slice goes on without. */
export function missingPrograms(steps, isThere = isHere) {
  const found = new Map()
  for (const step of steps) {
    const program = programOf(step)
    if (step.off || isThere(program)) continue
    const { steps: ids, isNoted } = found.get(program) ?? { steps: [], isNoted: true }
    found.set(program, { program, steps: [...ids, step.id], isNoted: isNoted && step.ifMissing === 'note' })
  }
  return [...found.values()].sort((a, b) => a.program.localeCompare(b.program))
}

/** "gitleaks (secrets)": a program and the steps that wait for it. */
export const named = ({ program, steps }) => `${program} (${short(steps).join(', ')})`

/** What to do about these, in words. A scanner can come in a container; Docker itself and a package manager cannot. */
export function waysOut(missing, isThere = isHere) {
  const image = isThere('docker') ? 'run a scanner from its container image, because Docker is here' : null
  const ways = ['install it', ...(missing.some((m) => m.isNoted && m.program !== 'docker') && image ? [image] : [])]
  return `Ask the owner once, for all of them, and do one of these for each: ${ways.join('; ')}; or take its steps out, with a decision of the owner ("off"). How: research/delivery/tools/README.md, "Scanners"`
}
