// Reads what Claude Code keeps of an agent's session on this machine: when it worked, on what, and how large its
// context was. The files are Claude Code's own and their form may change, so whatever cannot be read is left out
// and never guessed. Reading only; nothing of a transcript's text leaves this module but short labels.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

import { shownCommand } from '../spawn.mjs'

const listDir = (dir) => {
  try {
    return readdirSync(dir, { withFileTypes: true })
  } catch {
    return []
  }
}
const configDir = (env = process.env) => env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude')

/** The transcript of an agent, in whichever session of whichever folder it ran, or null. */
export function findTranscript(agentId, { base = configDir() } = {}) {
  if (!/^[A-Za-z0-9_-]+$/.test(agentId ?? '')) return null
  const projects = join(base, 'projects')
  for (const project of listDir(projects).filter((d) => d.isDirectory()))
    for (const session of listDir(join(projects, project.name)).filter((d) => d.isDirectory())) {
      const file = join(projects, project.name, session.name, 'subagents', `agent-${agentId}.jsonl`)
      if (existsSync(file)) return file
    }
  return null
}

/** The events of a transcript that carry a time, oldest first. */
export function readTranscript(file) {
  const events = []
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim()) continue
    try {
      const event = JSON.parse(line)
      const at = Date.parse(event.timestamp)
      if (Number.isFinite(at)) events.push({ ...event, at })
    } catch {
      // The last line of a session that is still being written.
    }
  }
  return events.sort((a, b) => a.at - b.at)
}

const parts = (event) => (Array.isArray(event.message?.content) ? event.message.content : [])
const isCompaction = (event) => event.subtype === 'compact_boundary'
const within = (events, from, to) =>
  events.filter((e) => (!from || e.at >= Date.parse(from)) && (!to || e.at <= Date.parse(to)))

/**
 * The figures of one run: `{ startedAt, finishedAt, tokens, largest, toolUses, compactions }`, or null without events.
 * `tokens` is the context after the last step, the number Claude Code gives when an agent finishes.
 */
export function usageOf(allEvents, { from, to } = {}) {
  const events = within(allEvents, from, to)
  if (!events.length) return null
  const tools = new Set()
  let tokens = 0
  let largest = 0
  for (const event of events) {
    const u = event.message?.usage
    if (event.type !== 'assistant') continue
    for (const part of parts(event)) if (part.type === 'tool_use') tools.add(part.id)
    if (!u) continue
    tokens = [u.input_tokens, u.cache_read_input_tokens, u.cache_creation_input_tokens, u.output_tokens].reduce(
      (sum, n) => sum + (n ?? 0),
      0,
    )
    largest = Math.max(largest, tokens)
  }
  return {
    startedAt: new Date(events[0].at).toISOString(),
    finishedAt: new Date(events.at(-1).at).toISOString(),
    tokens,
    largest,
    toolUses: tools.size,
    compactions: events.filter(isCompaction).length,
  }
}

/** Does this tool call change the file of that name? Reading it again, days later, is no work on it. */
function changes(name, input, file) {
  if (['Read', 'Grep', 'Glob'].includes(name) || !JSON.stringify(input ?? {}).includes(file)) return false
  return !['Bash', 'PowerShell'].includes(name) || kindOf(name, input) !== 'reading' || /(^|[^0-9&=])>>?\s*[^&\s]|\btee\b|\bsed -i/.test(input.command)
}
const isNotice = (event) => event.isCompactSummary || JSON.stringify(event.message?.content ?? '').includes('<task-notification>')
const isMessage = (event) => event.type === 'user' && !parts(event).some((p) => p.type === 'tool_result') && !isNotice(event)

/**
 * When the work on a report ended: the end of the turn in which it was changed last, or null when nothing changed it. A
 * question that somebody asks the agent afterwards is another turn, and the answer is no work on the step.
 */
export function endOfWork(allEvents, { report, from, to }) {
  const events = within(allEvents, from, to)
  const file = report.split('/').at(-1)
  const last = events.findLastIndex((e) => e.type === 'assistant' && parts(e).some((p) => p.type === 'tool_use' && changes(p.name, p.input, file)))
  if (last < 0) return null
  const next = events.findIndex((e, i) => i > last && isMessage(e))
  return new Date(events.at(next < 0 ? -1 : next - 1).at).toISOString()
}

const COMMANDS = [
  ['verify runs', /\b(verify|prove)\.mjs\b/],
  ['tests by hand', /\b(playwright|vitest|jest|pytest|mocha|node --test|(go|cargo|dotnet|gradle|mvn|rake) test|(pnpm|npm|yarn|bun)( run)? test)/],
  ['containers', /\b(docker|podman|compose)\b/],
  ['installing', /\b((pnpm|npm|yarn|bun) (add|install|i|ci)|uv (sync|add|lock)|pip install|cargo fetch)\b/],
  ['types, lint, build', /\b(typecheck|tsc|eslint|lint|prettier|format|ruff|pyright|mypy|clippy|build)\b/],
  ['reading', /^\s*(cd [^;&]+(&&|;)\s*)?(git|cat|sed|head|tail|grep|rg|ls|find|wc|awk|jq|Get-Content|Select-String|Get-ChildItem)\b/],
]
const [TESTS, CONTAINERS, BUILDS] = ['tests by hand', 'containers', 'types, lint, build']
/** The same kinds for the steps of `verify.steps`, so that a project's own programs count as what they are. */
const STEP_KINDS = {
  static: BUILDS, build: BUILDS, docker: CONTAINERS, parity: TESTS,
  guards: TESTS, 'own-tests': TESTS, 'e2e-own': TESTS, 'related-unit': TESTS, unit: TESTS, e2e: TESTS,
}
const RUNNER = /^(npx|bunx|(pnpm|npm|yarn|bun) (exec|run|dlx)|(uv|poetry|pipenv) run) /
/** The words by which a command is known: "flutter test", "phpunit", "python tools/check.py". */
const NAMED = /^((node|python3?|bash|sh|ruby|php) \S+|\S+( [a-z][\w:-]*)?)/

/** `[[kind, pattern]]` for the programs of a project's own steps. One that starts like a look at files (`git diff`) stays that. */
export const kindsOf = (steps) =>
  steps.flatMap(({ kind, command }) => {
    const words = STEP_KINDS[kind] && Array.isArray(command) && NAMED.exec(command.join(' ').replace(RUNNER, ''))?.[0]
    if (!words || COMMANDS.at(-1)[1].test(words)) return []
    const literal = words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return [[STEP_KINDS[kind], new RegExp(`(^|[\\s;&|/])${literal}(?![\\w-])`)]]
  })

/** What kind of work a tool call is. */
export function kindOf(name, input = {}, own = []) {
  if (name === 'Bash' || name === 'PowerShell') {
    const command = String(input.command ?? '').replace(/^.*machine-lock\.mjs\s+run\s+(--\s+)?/s, '')
    return [COMMANDS[0], ...own, ...COMMANDS.slice(1)].find(([, pattern]) => pattern.test(command))?.[0] ?? 'other commands'
  }
  if (['Read', 'Grep', 'Glob'].includes(name)) return 'reading'
  if (['Edit', 'Write', 'NotebookEdit'].includes(name)) return 'editing'
  if (/^Web(Fetch|Search)$/.test(name)) return 'the web'
  return 'other tools'
}

export const THINKING = 'thinking and writing'
export const IDLE = 'nothing running'
export const COMPACTING = 'compaction'

/**
 * Where the time went: `{ kind: milliseconds }`. While an agent waits for a command it started in the background,
 * the time is that command's. `skip` are pauses, `[[from, to]]`, that count as nothing. A model step never takes as long
 * as `silentMs`: a longer silence is a limit, a restart or a wait for a person.
 */
export function timeByKind(allEvents, { from, to, skip = [], silentMs, kinds = [] }) {
  const events = within(allEvents, from, to)
  const paused = skip.map(([a, b]) => [Date.parse(a), b ? Date.parse(b) : Infinity])
  const spent = {}
  const add = (kind, start, end) => {
    const away = paused.reduce((sum, [a, b]) => sum + Math.max(0, Math.min(end, b) - Math.max(start, a)), 0)
    if (end - start > away) spent[kind] = (spent[kind] ?? 0) + end - start - away
  }
  const open = new Map() // calls whose result is not there yet
  const starting = new Map() // background calls, until their result names the task
  const background = new Map() // running background tasks
  let hasEnded = false
  events.forEach((event, i) => {
    const words = JSON.stringify(event.message?.content ?? '')
    if (event.type === 'assistant') {
      const calls = parts(event).filter((p) => p.type === 'tool_use')
      for (const call of calls) {
        const kind = kindOf(call.name, call.input, kinds)
        open.set(call.id, kind)
        if (call.input?.run_in_background) starting.set(call.id, kind)
      }
      hasEnded = !calls.length && ['end_turn', 'stop_sequence'].includes(event.message?.stop_reason)
    } else if (event.type === 'user') {
      hasEnded = false
      for (const result of parts(event).filter((p) => p.type === 'tool_result')) {
        open.delete(result.tool_use_id)
        const task = /background with ID: ([\w-]+)/.exec(JSON.stringify(result.content))?.[1]
        if (task && starting.has(result.tool_use_id)) background.set(task, starting.get(result.tool_use_id))
        starting.delete(result.tool_use_id)
      }
      for (const [, task, status] of words.matchAll(/<task-id>([\w-]+)<\/task-id>.*?<status>(\w+)<\/status>/gs))
        if (status !== 'running') background.delete(task)
    }
    const next = events[i + 1]
    if (!next) return
    const kind = isCompaction(next)
      ? COMPACTING
      : open.size
        ? [...open.values()][0]
        : hasEnded
          ? ([...background.values()].at(-1) ?? IDLE)
          : next.at - event.at > silentMs
            ? IDLE
            : THINKING
    add(kind, event.at, next.at)
  })
  return spent
}

/** One short line for each thing the agent did: `[{ at, failed, text }]`. */
export function timeline(allEvents, { from, to } = {}) {
  const events = within(allEvents, from, to)
  const failed = new Set(
    events.flatMap(parts).filter((p) => p.type === 'tool_result' && p.is_error).map((p) => p.tool_use_id),
  )
  const short = (text, max) => shownCommand(text, max)
  return events.flatMap((event) => {
    if (isCompaction(event)) return [{ at: event.at, failed: false, text: '=== the context was compacted ===' }]
    if (event.type !== 'assistant') return []
    return parts(event).flatMap((part) => {
      if (part.type === 'text' && part.text.trim()) return [{ at: event.at, failed: false, text: `says: ${short(part.text, 160)}` }]
      if (part.type !== 'tool_use') return []
      const input = part.input ?? {}
      const what = input.command ?? input.file_path ?? input.pattern ?? input.url ?? input.description ?? ''
      return [{ at: event.at, failed: failed.has(part.id), text: `${part.name} ${short(what, 140)}` }]
    })
  })
}
