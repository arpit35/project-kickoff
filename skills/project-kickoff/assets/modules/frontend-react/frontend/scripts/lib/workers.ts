/**
 * How many browser tests run at once, or nothing where Playwright may take half of the processors. Firefox needs several
 * times the processor of Chromium, and WebKit on Windows draws without the graphics card. With too many of them side by
 * side each page takes ten times as long, good tests run out of time, and all of them together last longer than with a few.
 *
 * It is one limit for the whole run. A project's own `workers` counts for its size alone, and a run of the matrix has many
 * sizes. `words` are those of the command: only they say which browsers a run has.
 */
export function workersHere(
  words: readonly string[],
  platform: NodeJS.Platform,
  processors: number,
): number | undefined {
  const hasSlowBrowser = words.some((word) => /^(--project=)?\*|firefox|webkit/.test(word))
  return platform === 'win32' && hasSlowBrowser ? Math.max(1, Math.floor(processors / 4)) : undefined
}
