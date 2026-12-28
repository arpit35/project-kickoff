// Sheet 06: how this project is built, in the words of its own process file, and every step of the
// ledger.
const PROCESS = (R && R.process) || {}
const times = (n) => (Number(n) === 1 ? 'once' : Number(n) ? `${fmt(n)} times` : 'never')
/** What a setting is called and what its value means. The first list is what an owner may want to know or change. */
const SETTINGS = {
  maxAgents: ['Agents at once', (n) => `${n} at most`],
  lanes: ['Slices at once', (v) => ({ single: 'one', paired: 'two: one is checked while the next is built', parallel: 'several, each in a copy of its own' })[v] || v],
  sliceTests: ['Tests run for a slice', (v) => ({ own: 'the ones it added or changed', reached: 'the ones it added or changed, and the older ones of the code it changed' })[v] || v],
  checkpointEvery: ['All tests run', (n) => `${Number(n) ? `after every ${plural(n, 'finished slice')}, and ` : ''}once at the end of each milestone`],
  repeats: ['A new test that uses a browser or a real service runs', (n) => `${times(n)}${Number(n) > 1 ? ', to see that it holds' : ''}`],
  // Two numbers, or one that counts for both.
  proofRuns: ['A repaired test runs', (v) => (typeof v === 'object' ? [v?.slice && `${times(v.slice)} in a slice`, v?.milestone && `${times(v.milestone)} at the end of a milestone`].filter(Boolean).join(', ') : times(v))],
  coverage: ['Code the tests must reach', (n) => `at least ${n} percent`],
}
const FOR_AGENTS = {
  wideFailure: ['One shared cause is looked for', (n) => `when ${n} or more main flows fail in one slice`],
  maxReruns: ['A red check runs again on the same files', times],
  hubLimit: ['Shared code', (n) => `a file that more than ${plural(n, 'test')} depend on`],
  parallel: ['Checks at the same time', (n) => `${n} at most`],
}
/** The settings in the order of the lists above; one the page does not know is shown as the project wrote it. */
function settingsSection() {
  const given = new Map(arr(PROCESS.settings))
  if (!given.size) return ''
  const rows = (known) => Object.entries(known).filter(([key]) => given.has(key)).map(([key, [label, say]]) => [label, esc(w(String(say(given.get(key)))))])
  const own = [...given].filter(([key]) => !SETTINGS[key] && !FOR_AGENTS[key]).map(([key, value]) => [key, esc(String(value))])
  const folded = [...rows(FOR_AGENTS), ...own]
  return section('process-settings', 'Settings', `<code>${esc(PROCESS.config)}</code>`, `<div class="sheetbox pad stack">${kv(rows(SETTINGS))}${xp('Only the agents need these', folded.length, folded.length ? kv(folded) : '')}</div>`)
}
function viewProcess() {
  const parts = arr(PROCESS.sections)
  const steps = [...new Set(REC.ledger.map((r) => r.section))]
  const table = (rows) =>
    `<div class="sheetbox tbl-wrap" role="region" aria-label="Tasks" tabindex="0"><table class="tbl"><thead><tr><th scope="col">Task</th><th scope="col">What</th><th scope="col">Status</th><th scope="col">Waits for</th><th scope="col">Result</th></tr></thead><tbody>${rows.map((r) => `<tr><td class="mono" style="white-space: nowrap">${esc(r.id)}</td><td class="wide">${inl(r.step)}</td><td>${statusPill(r.status)}</td><td>${inl(r.dependsOn)}</td><td class="wide small muted">${inl(r.output)}</td></tr>`).join('')}</tbody></table></div>`
  return `${pageHead('process', 'How it gets built and checked', 'The rules this project works by, as its own files state them, and every task so far. You can judge the plan without them.')}
    ${
      PROCESS.intro || parts.length
        ? `<div class="sheetbox pad stack">${md(PROCESS.intro)}<div class="xps">${parts.map((s) => xp(esc(s.title), 0, md(s.text))).join('')}</div><p class="small muted">From <code>${esc(PROCESS.file)}</code></p></div>`
        : empty('The process is not written down yet.', `It is read from <code>${esc(PROCESS.file || 'research/plan/delivery-process.md')}</code>.`)
    }
    ${sliceWay()}${systemSection()}
    ${settingsSection()}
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
