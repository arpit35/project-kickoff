// How long a test waits before it counts as hung. Every test of the app takes its limits from here, whatever its kind:
// vitest.config.ts, tests/setup.ts and playwright.config.ts hand them on, and the linter refuses a limit of a test's own.
//
// A wait ends the moment what it waits for is there. So a long limit costs nothing until something is broken, and a short
// one says only how busy the computer is: beside other work, good tests run out of it by the dozen. Suites that measure
// time (tests/perf/, e2e/perf/) are the exception. They keep limits of their own and run alone, in a quiet step.
//
// A test that is truly red costs its whole wait. Whoever expects red, or looks for a cause, starts the file by hand with
// SHORT_WAITS=1 and knows in seconds. A red test under it proves nothing by itself, because a busy computer fails short
// waits too; run it again without. A green one is as good as any. The checks of the project and CI ignore the variable.
const isShort = process.env.SHORT_WAITS === '1'

/** A program that a test or a setting starts and waits for: a build, the app's server, a command. */
export const PROGRAM_MS = 600_000

/** Unit, component and guard tests: a whole test or hook, and one wait inside it (`findBy…`, `waitFor`, `expect.poll`). */
export const UNIT = { test: isShort ? 30_000 : 300_000, wait: isShort ? 5_000 : 60_000 }

/** Browser tests: a whole test with its fixtures, and one wait inside it (a click, a navigation, an `expect`). */
export const BROWSER = { test: isShort ? 60_000 : 600_000, wait: isShort ? 10_000 : 180_000 }
