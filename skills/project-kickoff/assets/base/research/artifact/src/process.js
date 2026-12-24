// Sheet 06: how this project is built, in the words of its own process file, and every step of the
// ledger.
const PROCESS = (R && R.process) || {}
const SETTING = {
  maxAgents: 'Agents at once, at most',
  lanes: 'Slices at once',
  coverage: 'Code covered by tests, at least, in percent',
  repeats: 'Times a new test is run',
  proofRuns: 'Times a repaired test is run',
  maxReruns: 'Times one red step may run again while nothing changed',
  wideFailure: 'Failed main flows that ask for one complete run',
  hubLimit: 'Tests that may use a file before it counts as shared code',
  parallel: 'Steps at once',
}
function viewProcess() {
  const parts = arr(PROCESS.sections)
  const settings = arr(PROCESS.settings)
  const steps = [...new Set(REC.ledger.map((r) => r.section))]
  const table = (rows) =>
    `<div class="sheetbox tbl-wrap" role="region" aria-label="Tasks" tabindex="0"><table class="tbl"><thead><tr><th scope="col">Task</th><th scope="col">What</th><th scope="col">Status</th><th scope="col">Waits for</th><th scope="col">Result</th></tr></thead><tbody>${rows.map((r) => `<tr><td class="mono" style="white-space: nowrap">${esc(r.id)}</td><td class="wide">${inl(r.step)}</td><td>${statusPill(r.status)}</td><td>${inl(r.dependsOn)}</td><td class="wide small muted">${inl(r.output)}</td></tr>`).join('')}</tbody></table></div>`
  return `${pageHead('process', 'How it gets built and checked', 'The rules this project works by, as its own files state them, and every task so far. You can judge the plan without them.')}
    ${
      PROCESS.intro || parts.length
        ? `<div class="sheetbox pad stack">${md(PROCESS.intro)}<div class="xps">${parts.map((s) => xp(esc(s.title), 0, md(s.text))).join('')}</div><p class="small muted">From <code>${esc(PROCESS.file)}</code></p></div>`
        : empty('The process is not written down yet.', `It is read from <code>${esc(PROCESS.file || 'research/plan/delivery-process.md')}</code>.`)
    }
    ${settings.length ? section('process-settings', 'Settings', `<code>${esc(PROCESS.config)}</code>`, `<div class="sheetbox pad">${kv(settings.map(([k, v]) => [SETTING[k] || k, esc(String(v))]))}</div>`) : ''}
    ${section(
      'process-ledger',
      'Every task',
      '<code>research/PROGRESS.md</code>',
      REC.ledger.length
        ? steps
            .map((g) => `<div class="stack" style="--gap: 8px">${g ? `<h3 class="h3">${esc(g)}</h3>` : ''}${table(REC.ledger.filter((r) => r.section === g))}</div>`)
            .join('')
        : empty('No tasks yet.', P ? 'The list fills as the work starts.' : NO_PROGRESS),
    )}`
}
