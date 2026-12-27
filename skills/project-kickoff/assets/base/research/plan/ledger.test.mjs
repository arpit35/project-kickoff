// Runs the command in a project that holds nothing but the files it says it needs.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const LEDGER = `# Ledger

## Next step

K0: write the brief.

## Kickoff

| ID | Step | Status | Depends on | Agent ID | Output |
| --- | --- | --- | --- | --- | --- |
| K1 | Scaffold | done | — | main session | — |
| K2 | Research | pending | K1 | — | \`research/research_notes/\` |
| K3 | Gaps | pending | K2 | — | — |
| GATE | Direction | GATE | K3 | owner | — |
| K4 | Decisions | pending | GATE | main session | — |
`

function project(t, ledger = LEDGER) {
  const root = mkdtempSync(join(tmpdir(), 'ledger-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const put = (path, content) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
  put('research/PROGRESS.md', ledger)
  put('research/kickoff.json', '{ "maxAgents": 1 }')
  for (const file of ['ledger.mjs', 'lib/cli.mjs', 'lib/ledger.mjs', 'lib/table.mjs']) {
    mkdirSync(dirname(join(root, 'research/plan', file)), { recursive: true })
    copyFileSync(join(HERE, file), join(root, 'research/plan', file))
  }
  const run = (...args) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [join(root, 'research/plan/ledger.mjs'), ...args], { encoding: 'utf8' })
    return { code: status, said: stdout + stderr }
  }
  const good = (...args) => {
    const { code, said } = run(...args)
    assert.equal(code, 0, `${args.join(' ')}: ${said}`)
    return said
  }
  /** Refused with these words, and the ledger is as it was. */
  const refused = (expected, ...args) => {
    const before = text()
    const { code, said } = run(...args)
    assert.deepEqual([code, expected.test(said)], [2, true], `${args.join(' ')}: ${said}`)
    assert.equal(text(), before)
  }
  const text = () => readFileSync(join(root, 'research/PROGRESS.md'), 'utf8')
  /** The events in the log of the runs. */
  const times = () => {
    const file = join(root, 'research/delivery/logs/records/runs.jsonl')
    return existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : []
  }
  const rowOf = (id) => text().split(/\r?\n/).find((line) => line.startsWith(`| ${id} |`))
  return { put, run, good, refused, text, rowOf, times }
}

test('a research row goes from its plan to its end', (t) => {
  const { put, good, refused, text, rowOf } = project(t)
  good('row', 'R1', '--step', 'Users | pains', '--depends', 'K1', '--output', 'research/research_notes/users.md')
  assert.equal(rowOf('R1'), '| R1 | Users \\| pains | pending | K1 | — | research/research_notes/users.md |')
  assert.ok(text().indexOf('| R1 |') < text().indexOf('| K3 |'), 'below its phase')
  assert.match(good('start', 'R1'), /give R1 its agent/)
  good('start', 'R1', '--agent', 'a1b2c3d4')
  assert.match(rowOf('R1'), /\| in_progress \| K1 \| a1b2c3d4 \|/)
  put('research/research_notes/users.md', 'Status: in progress\n')
  refused(/users\.md begins with "Status: in progress": the agent has not finished/, 'done', 'R1')
  put('research/research_notes/users.md', 'Status: complete\n\n# Users\n')
  good('done', 'R1')
  assert.match(rowOf('R1'), /\| done \| K1 \| a1b2c3d4 \| research\/research_notes\/users\.md \|/)
  good('done', 'K2')
  good('next', 'K3: start G1')
  assert.match(text(), /## Next step\n\nK3: start G1\n\n## Kickoff\n/)
})

test('the times of the research agents are kept for the day when the delivery tools measure them', (t) => {
  const { put, good, refused, times } = project(t)
  good('row', 'R1', '--step', 'Users')
  assert.deepEqual(times(), [], 'a row is no run')
  good('start', 'R1')
  good('start', 'R1', '--agent', 'agent001')
  refused(/runs with agent agent001/, 'start', 'R1', '--agent', 'agent002')
  good('start', 'R1', '--agent', 'agent002', '--replace')
  put('research/r1.md', 'Status: complete\n')
  good('done', 'R1', '--output', 'research/r1.md')
  good('done', 'K2')
  assert.deepEqual(
    times().map(({ id, event, agent, verdict }) => [id, event, agent, verdict].filter(Boolean).join(' ')),
    ['R1 start', 'R1 agent agent001', 'R1 finish agent001 partial', 'R1 start agent002', 'R1 finish agent002 done', 'K2 finish done'],
  )
  assert.ok(times().every(({ at, by }) => by === 'ledger' && !Number.isNaN(Date.parse(at))))
})

test('an agent that is blocked, lost, or one too many', (t) => {
  const { put, good, refused, rowOf } = project(t)
  good('start', 'R1', '--step', 'Market', '--agent', 'agent001', '--output', 'research/a.md')
  assert.match(good('start', 'R2', '--step', 'Rules', '--agent', 'agent002'), /2 agents are in progress, more than maxAgents \(1\)/)
  refused(/R1 runs with agent agent001: continue that one, or say --replace/, 'start', 'R1', '--agent', 'agent003')
  good('start', 'R1', '--agent', 'agent003', '--replace')
  assert.match(rowOf('R1'), /agent003/)
  put('research/a.md', 'Status: blocked, the search tool refuses\n')
  assert.match(good('done', 'R1'), /R1 is blocked: the search tool refuses/)
  assert.match(rowOf('R1'), /\| blocked \|/)
  refused(/--agent takes the agent's id/, 'start', 'R3', '--step', 'x', '--agent', 'the new one')
  refused(/no row R9: say what it is with --step/, 'start', 'R9')
})

test('nothing passes a gate, and only a step that runs can end', (t) => {
  const { good, refused } = project(t)
  refused(/GATE "Direction" in research\/PROGRESS\.md is not open: only the owner/, 'start', 'K4')
  refused(/GATE "Direction"/, 'done', 'K4')
  refused(/a gate is not started/, 'start', 'GATE')
  good('row', 'R1', '--step', 'Market')
  refused(/R1 is pending: only a step that is in_progress or paused can end/, 'done', 'R1')
  refused(/R1 is there already, and nothing to change was given/, 'row', 'R1')
  refused(/"S-001" is not a step of the research/, 'start', 'S-001')
  refused(/"finish" is not a command: row, start, done, next/, 'finish', 'R1')
  refused(/the next step is missing/, 'next')
})

test('the owner\'s answer opens the first gate that is still shut, and only when everything above it has ended', (t) => {
  const { good, refused, text, rowOf } = project(t)
  refused(/K2 is pending, K3 is pending.*above the GATE "Direction"/, 'done', 'GATE', '--output', '2030-01-31: "go on"')
  good('done', 'K2')
  good('done', 'K3')
  refused(/--output, the owner's answer in their own words, is missing/, 'done', 'GATE')
  assert.match(good('done', 'GATE', '--output', '2030-01-31: "go on | now"'), /GATE "Direction" is open/)
  assert.equal(rowOf('GATE'), '| GATE | Direction | done | K3 | owner | 2030-01-31: "go on \\| now" |')
  good('start', 'K4')
  refused(/no gate is waiting/, 'done', 'GATE', '--output', '2030-01-31: "yes"')

  // A second gate, as the ledger gets one after the first: the command finds it by itself.
  good('row', 'GATE', '--step', 'Plan', '--depends', 'K4')
  assert.match(text(), /\| K4 \| Decisions [^\n]*\n\| GATE \| Plan \| GATE \| K4 \| owner \| — \|\n$/)
  refused(/a gate has only --step, --depends and --after/, 'row', 'GATE', '--step', 'x', '--output', 'y')
  refused(/K4 is in_progress/, 'done', 'GATE', '--output', '"yes"')
  good('done', 'K4')
  good('done', 'GATE', '--output', '"yes"')
  assert.match(text(), /\| Plan \| done \| K4 \| owner \| \d{4}-\d\d-\d\d: "yes" \|/, 'a missing date is the one of today')
})

test('the owner ends the project at its gate: everything below is closed, and the ledger and the last words name what is still to write', (t) => {
  const { good, refused, text, rowOf } = project(t, `${LEDGER}| K5 | Plan | pending | K4 | — | \`research/plan/\` |\n| GATE | Plan | GATE | K5 | owner | — |\n`)
  for (const id of ['K2', 'K3']) good('done', id)
  refused(/--ended is for a gate/, 'done', 'K4', '--ended')
  const said = good('done', 'GATE', '--ended', '--output', 'Ended: 2030-01-31, "a tool does it already"')
  assert.equal(rowOf('GATE'), '| GATE | Direction | done | K3 | owner | Ended: 2030-01-31, "a tool does it already" |')
  assert.match(rowOf('K4'), /\| done \| GATE \| main session \| not needed, ended at the gate \|$/)
  assert.match(text(), /\| GATE \| Plan \| done \| K5 \| owner \| not needed, ended at the gate \|\n$/)
  // Whoever follows the program alone, or comes after a crash in this moment, still leaves the owner with their page.
  const next = /## Next step\n\n(.*)\n/.exec(text())[1]
  for (const words of [said, next])
    for (const file of ['## Decided', 'research/reports/gaps-and-recommendations.md', 'research/reports/first-steps.html', 'README.md'])
      assert.ok(words.includes(file), `${file} is not in: ${words}`)
  assert.match(next, /^The owner ended the project at its gate\./)
  assert.doesNotMatch(said, /nothing else is to do/)
})

test('a step that nobody will do is closed with the reason', (t) => {
  const { good, refused, rowOf } = project(t)
  good('row', 'R1', '--step', 'Market', '--status', 'blocked')
  refused(/R1 is blocked: only a step that is in_progress or paused can end, or one with --output "not needed: <why>"/, 'done', 'R1')
  good('done', 'R1', '--output', 'not needed: the owner sells there already')
  assert.match(rowOf('R1'), /\| done \|.*\| not needed: the owner sells there already \|/)
})

test('line ends stay as they are', (t) => {
  const { good, text } = project(t, LEDGER.replaceAll('\n', '\r\n'))
  good('row', 'R1', '--step', 'Market')
  good('next', 'K2')
  assert.equal(text().replaceAll('\r\n', '').includes('\n'), false)
})

test('once record.mjs is there, it does the work', (t) => {
  const { put, run, text } = project(t)
  put('research/delivery/tools/record.mjs', 'console.log(JSON.stringify(process.argv.slice(2)))\nprocess.exit(1)\n')
  const { code, said } = run('start', 'R1', '--agent', 'a b')
  assert.deepEqual([code, JSON.parse(said)], [1, ['start', 'R1', '--agent', 'a b']])
  assert.equal(text(), LEDGER)
})
