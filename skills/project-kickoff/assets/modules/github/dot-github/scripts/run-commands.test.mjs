import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'

import { ownWorkflows } from './testing.mjs'
import { parseYaml } from './workflow-yaml.mjs'

const script = fileURLToPath(new URL('run-commands.sh', import.meta.url))
// On Windows, `bash` started from another program can be the one of WSL, which sees neither these files nor this PATH.
const skip = process.platform === 'win32' && 'needs the bash of the runner'

describe('the commands of a step', { skip }, () => {
  const run = (mode, commands, env = {}) => {
    // By its full path, because one test takes the PATH away.
    const { status, stdout } = spawnSync('/bin/bash', [script, mode], {
      encoding: 'utf8',
      env: { ...process.env, COMMANDS: commands, ...env },
    })
    return [status, stdout.split('\n').filter((line) => line && !/^::(end)?group::/.test(line))]
  }

  it('all run, also after one that failed, and the step is red', () => {
    const commands = ['echo one', 'false | cat', 'read x; echo "[$x]"', 'echo last']
    const [status, lines] = run('all', JSON.stringify(commands))
    assert.equal(status, 1)
    assert.deepEqual([lines[0], lines.at(-1)], ['one', 'last'])
    assert.deepEqual(run('all', '["echo a","echo b"]'), [0, ['a', 'b']])
  })

  it('stop at the first failure when every one is needed', () => {
    assert.deepEqual(run('each', '["echo one","exit 3","echo never"]'), [1, ['one', '::error::failed: exit 3']])
    assert.deepEqual(run('each', '[]'), [0, []])
  })

  it('keep the long waits of a test, whatever the job or the runner sets, and say so', () => {
    const [status, lines] = run('all', JSON.stringify(['echo "[${SHORT_WAITS-}]"']), { SHORT_WAITS: '1' })
    assert.equal(status, 0)
    assert.match(lines[0], /^::notice::SHORT_WAITS is set and ignored/)
    assert.equal(lines[1], '[]')
    assert.deepEqual(run('all', '["echo a"]', { SHORT_WAITS: '' }), [0, ['a']])
  })

  it('never pass when none ran: an empty check, a broken list, a runner without jq', () => {
    for (const [commands, env] of [['[]'], ['nonsense'], ['["true"]', { PATH: '/nowhere' }]])
      assert.notEqual(run('all', commands, env)[0], 0)
  })
})

describe("this repository's workflows", () => {
  const flows = Object.entries(ownWorkflows()).map(([file, text]) => ({ file, ...parseYaml(text) }))
  const steps = flows.flatMap(({ file, jobs }) =>
    Object.values(jobs).flatMap((job) => (job.steps ?? []).map((step) => ({ at: `${file}: ${step.name}`, ...step }))),
  )

  it('run in bash on every system, also in a job whose own defaults take the place of those at the top', () => {
    for (const { file, defaults, jobs } of flows)
      for (const [name, job] of Object.entries(jobs))
        if (job.steps?.some((step) => step.run && !step.shell))
          assert.equal((job.defaults?.run ?? defaults?.run)?.shell, 'bash', `${file}: ${name}`)
  })

  it('hide no exit code: what fails inside `< <(…)` is not seen by the shell', () => {
    assert.deepEqual(
      steps.filter((step) => /<\s*<\(/.test(step.run ?? '')).map((step) => step.at),
      [],
    )
  })

  it('leave every list of commands to the script', () => {
    const lists = steps.filter((step) => step.env?.COMMANDS)
    assert.notEqual(lists.length, 0)
    for (const { at, run } of lists)
      assert.match(run, /^bash "\$GITHUB_WORKSPACE\/\.github\/scripts\/run-commands\.sh" (all|each)$/, at)
  })
})
