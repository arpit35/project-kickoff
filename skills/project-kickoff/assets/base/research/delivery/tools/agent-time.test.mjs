import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, beforeEach, test } from 'node:test'

import { main } from './agent-time.mjs'
import { COMPACTING, IDLE, THINKING, endOfWork, findTranscript, kindOf, kindsOf, readTranscript, timeByKind, usageOf } from './lib/records/transcript.mjs'
import { UsageError } from './lib/repo.mjs'
import { main as record } from './record.mjs'

// The session files here are made up in the form Claude Code writes them today. If a new version changes that form,
// the tools say that there is no figure; they never invent one.
const root = mkdtempSync(join(tmpdir(), 'agent-time-'))
const claude = join(root, 'claude')
after(() => rmSync(root, { recursive: true, force: true }))

const T0 = Date.parse('2030-01-31T09:00:00Z')
const silentMs = 15 * 60_000
const time = (minutes) => new Date(T0 + minutes * 60_000).toISOString()
const put = (path, content) => {
  const file = join(root, ...path.split('/'))
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, content)
}
const usage = (input, output) => ({ input_tokens: 1, cache_read_input_tokens: input - 1, cache_creation_input_tokens: 0, output_tokens: output })
/** The agent calls a tool. */
const call = (minute, id, name, input, tokens = 1000) => ({
  timestamp: time(minute),
  type: 'assistant',
  message: { stop_reason: 'tool_use', usage: usage(tokens, 10), content: [{ type: 'tool_use', id, name, input }] },
})
const result = (minute, id, content = 'fine', isError = false) => ({
  timestamp: time(minute),
  type: 'user',
  message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error: isError }] },
})
const says = (minute, text, tokens = 1000) => ({
  timestamp: time(minute),
  type: 'assistant',
  message: { stop_reason: 'end_turn', usage: usage(tokens, 10), content: [{ type: 'text', text }] },
})
const notice = (minute, task) => ({
  timestamp: time(minute),
  type: 'user',
  message: { content: `<task-notification><task-id>${task}</task-id> <status>completed</status></task-notification>` },
})
const session = (agent, events, end = '') =>
  put(`claude/projects/some-project/some-session/subagents/agent-${agent}.jsonl`, events.map((e) => JSON.stringify(e)).join('\n') + end)
const read = (agent) => readTranscript(findTranscript(agent, { base: claude }))
const minutes = (spent) => Object.fromEntries(Object.entries(spent).map(([kind, ms]) => [kind, Math.round(ms / 60_000)]))

const RUN = [
  call(0, 'a', 'Read', { file_path: 'x' }),
  result(1, 'a'),
  call(3, 'b', 'Bash', { command: 'node research/delivery/tools/verify.mjs --slice S-001 --own', run_in_background: true }, 5000),
  result(3, 'b', 'Command running in background with ID: task9'),
  says(4, 'I wait for the run.', 6000),
  notice(24, 'task9'),
  { timestamp: time(25), type: 'system', subtype: 'compact_boundary' },
  call(26, 'c', 'Bash', { command: 'pnpm lint' }, 2000),
  result(28, 'c', 'broken', true),
  says(30, 'Done.', 2500),
]

beforeEach(() => {
  process.env.DELIVERY_STATE_DIR = join(root, 'state')
  session('builder01', RUN, '\n{"timestamp": "2030-01-31T09:3') // the last line is still being written
})

test('the research agents, whose times the small ledger tool kept, get their lines with the first command after it', () => {
  for (const [file, content] of [
    ['research/PROGRESS.md', '| ID | Step | Status | Depends on | Agent ID | Output |\n| --- | --- | --- | --- | --- | --- |\n| R1 | Users | done | — | builder01 | — |\n| T1 | A tool | pending | — | — | — |\n'],
    ['research/delivery/actuals.csv', 'slice,role,agentId,startedAt,finishedAt,durationMin,totalTokens,toolUses,verdict,compactions\n'],
    ['research/delivery/logs/records/runs.jsonl', [
      { at: time(0), id: 'R1', event: 'start', agent: 'builder01', by: 'ledger' },
      { at: time(30), id: 'R1', event: 'finish', agent: 'builder01', by: 'ledger', verdict: 'done' },
      { at: time(30), id: 'R2', event: 'start', agent: null, by: 'ledger' },
      { at: time(31), id: 'R2', event: 'finish', agent: null, by: 'ledger', verdict: 'done' },
      { at: time(31), id: 'R3', event: 'start', agent: 'gone0001', by: 'ledger' },
      { at: time(35), id: 'R3', event: 'finish', agent: 'gone0001', by: 'ledger', verdict: 'partial' },
    ].map((e) => `${JSON.stringify(e)}\n`).join('')],
  ]) put(file, content)
  const io = { root, claudeDir: claude, say: () => {} }
  const lines = () => readFileSync(join(root, 'research/delivery/actuals.csv'), 'utf8').trim().split('\n').slice(1)
  const warned = []
  const warn = (line) => warned.push(line)
  record(['start', 'T1', '--agent', 'toolsmith1'], { ...io, warn, now: time(100) })
  const wanted = [
    'R1,kickoff,builder01,2030-01-31T09:00:00Z,2030-01-31T09:30:00Z,30,2510,3,done,1',
    'R3,kickoff,gone0001,2030-01-31T09:31:00Z,2030-01-31T09:35:00Z,4,,,partial,',
  ]
  assert.deepEqual(lines(), wanted)
  assert.match(warned.join(), /2 runs of the research stand in .*actuals\.csv now; no session file here of gone0001/)
  record(['pause', 'T1'], { ...io, warn, now: time(101) })
  assert.deepEqual(lines(), wanted, 'once is enough')
  rmSync(join(root, 'research'), { recursive: true })
})

test('a run ends with the turn in which its report was closed, whatever the agent is asked later', () => {
  const report = 'research/delivery/reports/S-001-implementation.md'
  const write = (minute, id, name = 'Edit') => call(minute, id, name, { file_path: `C:\\\\work\\\\${report.replaceAll('/', '\\\\')}` })
  const asks = (minute, content) => ({ timestamp: time(minute), type: 'user', message: { content } })
  const events = [write(10, 'a'), result(11, 'a'), notice(12, 'task9'), says(14, 'Handed back.'), asks(200, 'Which port was it?'), write(201, 'b', 'Read'), result(201, 'b'), says(202, 'Port 1.')]
  session('builder02', events)
  assert.equal(endOfWork(read('builder02'), { report }), time(14))
  session('builder03', [...events, asks(300, 'One more criterion.'), call(301, 'c', 'Bash', { command: `cat >> ${report}` }), result(302, 'c'), says(303, 'Done.')])
  assert.equal(endOfWork(read('builder03'), { report }), time(303), 'work that changed the report counts')
  assert.equal(endOfWork(read('builder03'), { report, to: time(250) }), time(14))
  assert.equal(endOfWork(read('builder01'), { report }), null, 'nobody knows, and nothing is guessed')
})

test('the time of a run is divided by what ran, and a background command counts while the agent waits for it', () => {
  assert.deepEqual(minutes(timeByKind(read('builder01'), { silentMs })), {
    reading: 1,
    [THINKING]: 6,
    'verify runs': 20,
    [COMPACTING]: 1,
    'types, lint, build': 2,
  })
})

test('the figures are those of the context after the last step, with each tool use counted once', () => {
  session('twice0001', [...RUN, { ...RUN[7], timestamp: time(26.1) }, says(31, 'Really done.', 2500)])
  const { tokens, largest, toolUses, compactions, startedAt, finishedAt } = usageOf(read('twice0001'))
  assert.deepEqual([tokens, largest, toolUses, compactions, startedAt, finishedAt], [2510, 6010, 3, 1, time(0), time(31)])
  assert.equal(usageOf([]), null)
})

test('a long silence is nobody’s work, and a recorded pause is not counted at all', () => {
  session('sleeper01', [call(0, 'a', 'Read', {}), result(1, 'a'), call(121, 'b', 'Read', {}), result(122, 'b'), says(123, 'Done.')])
  assert.deepEqual(minutes(timeByKind(read('sleeper01'), { silentMs })), { reading: 2, [IDLE]: 120, [THINKING]: 1 })
  assert.deepEqual(minutes(timeByKind(read('sleeper01'), { silentMs, skip: [[time(1), time(121)]] })), { reading: 2, [THINKING]: 1 })
})

test('kinds of work come from the command, also under the machine lock', () => {
  for (const [name, command, kind] of [
    ['Bash', 'node research/delivery/tools/machine-lock.mjs run -- docker compose up -d', 'containers'],
    ['Bash', 'cd app && git diff --stat', 'reading'],
    ['PowerShell', 'uv run pytest tests/unit', 'tests by hand'],
    ['Bash', 'pnpm install --frozen-lockfile', 'installing'],
    ['Bash', 'node scripts/seed.mjs', 'other commands'],
    ['Edit', undefined, 'editing'],
    ['WebFetch', undefined, 'the web'],
    ['Skill', undefined, 'other tools'],
  ])
    assert.equal(kindOf(name, { command }), kind, command ?? name)
})

test('a project’s own programs count as what its steps say they are', () => {
  const own = kindsOf([
    { kind: 'unit', command: ['flutter', 'test', '{file}'] },
    { kind: 'related-unit', command: ['npx', 'c++unit', '--all'] },
    { kind: 'docker', command: ['nerdctl', 'build', '.'] },
    { kind: 'static', command: ['node', 'tools/words.mjs', '--strict'] },
    { kind: 'scan', command: ['semgrep', 'scan'] },
    { kind: 'static', command: ['git', 'diff', '--check'] },
    { kind: 'static', scoped: ['cat'] },
  ])
  for (const [command, kind] of [
    ['cd app && flutter test test/board_test.dart', 'tests by hand'],
    ['c++unit tests/', 'tests by hand'],
    ['nerdctl build -t x .', 'containers'],
    ['node tools/words.mjs docs', 'types, lint, build'],
    ['node tools/other.mjs', 'other commands'],
    ['flutter testing', 'other commands'],
    ['git diff', 'reading'],
  ])
    assert.equal(kindOf('Bash', { command }, own), kind, command)
})

test('an agent id is looked up as a name and never as a path', () => {
  assert.equal(findTranscript('../../secret', { base: claude }), null)
  assert.equal(findTranscript('nobody123', { base: claude }), null)
  assert.equal(findTranscript('builder01', { base: join(root, 'not-there') }), null)
})

const run = (...argv) => {
  const said = []
  const code = main(argv, { root, base: claude, say: (line) => said.push(line) })
  return { code, text: said.join('\n') }
}

test('the command shows one agent, a slice, and everything together', () => {
  put(
    'research/delivery/actuals.csv',
    'slice,role,agentId,startedAt,finishedAt,durationMin,totalTokens,toolUses,verdict,compactions\r\n' +
      `S-001,implement,builder01,${time(0)},${time(30)},30,2510,3,implemented,1\r\n` +
      `S-001,validate,elsewhere1,${time(40)},${time(50)},10,,,PASS,\r\n`,
  )
  const one = run('builder01', '--timeline')
  assert.equal(one.code, 0)
  assert.match(one.text, /3 tool uses, 1 compactions, context 3k at the end, 6k at most/)
  assert.match(one.text, /20 min\s+67%\s+verify runs/)
  assert.match(one.text, /09:26:00 FAILED Bash pnpm lint/)
  assert.match(one.text, /09:25:00 === the context was compacted ===/)
  assert.match(run('--slice', 'S-001').text, /S-001 implement, agent builder01[\s\S]*no session file on this machine for elsewhere1/)
  assert.equal(JSON.parse(run('--all', '--json').text).runs[0].toolUses, 3)
  assert.equal(run('elsewhere1').code, 2)
})

test('the project says how long a silence is, and which programs are its tests', () => {
  session('sleeper01', [call(0, 'a', 'Bash', { command: 'phpunit' }), result(1, 'a'), call(121, 'b', 'Read', {}), result(122, 'b')])
  assert.match(run('sleeper01').text, /120 min .*nothing running/)
  assert.match(run('sleeper01', '--silent', '150').text, /120 min .*thinking and writing/)
  put('research/delivery/delivery.config.json', JSON.stringify({ verify: { watch: { silentMinutes: 130 } } }))
  put('research/delivery/steps/php.json', JSON.stringify({ module: 'php', steps: [{ id: 'php', kind: 'unit', command: ['phpunit'] }] }))
  const { text } = run('sleeper01')
  rmSync(join(root, 'research/delivery/delivery.config.json'))
  rmSync(join(root, 'research/delivery/steps'), { recursive: true })
  assert.match(text, /120 min .*thinking and writing/)
  assert.match(text, /1 min .*tests by hand/)
})

test('wrong use is one line', () => {
  for (const [expected, ...argv] of [
    [/name one or more agent ids/],
    [/name one or more agent ids/, 'builder01', '--all'],
    [/has no run of S-404/, '--slice', 'S-404'],
    [/Unknown option/, '--every'],
    [/--silent takes minutes/, 'builder01', '--silent', 'long'],
  ])
    assert.throws(() => run(...argv), (e) => e instanceof UsageError && expected.test(e.message) && !e.message.includes('\n'))
})

test('record.mjs takes the figures of a finished run from the session, and names a silence nobody recorded', () => {
  session('toolsmith1', [call(0, 'a', 'Read', {}), result(1, 'a'), says(2, 'Waiting.'), call(62, 'b', 'Read', {}, 7000), result(63, 'b'), says(64, 'Done.', 8000)])
  const HEAD = '| ID | Step | Status | Depends on | Agent ID | Output |\n| --- | --- | --- | --- | --- | --- |\n'
  put('research/PROGRESS.md', `${HEAD}| T1 | A tool | pending | — | — | — |\n`)
  put('research/delivery/reports/T1.md', 'Status: done\n')
  put('research/delivery/actuals.csv', 'slice,role,agentId,startedAt,finishedAt,durationMin,totalTokens,toolUses,verdict,compactions\n')
  const noted = []
  const io = { root, claudeDir: claude, say: () => {}, warn: (line) => noted.push(line) }
  record(['start', 'T1', '--agent', 'toolsmith1'], { ...io, now: time(0) })
  record(['done', 'T1', '--dry-run'], { ...io, now: time(90) })
  assert.match(noted.join('\n'), /for 60 minutes nothing ran and no pause is recorded.*--minus 60/)
  record(['done', 'T1', '--minus', '60'], { ...io, now: time(90) })
  const [, line] = readFileSync(join(root, 'research/delivery/actuals.csv'), 'utf8').split('\n')
  assert.equal(line, 'T1,tooling,toolsmith1,2030-01-31T09:00:00Z,2030-01-31T10:04:00Z,4,8010,2,done,0')
})
