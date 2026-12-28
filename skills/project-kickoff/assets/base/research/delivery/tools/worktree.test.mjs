import assert from 'node:assert/strict'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { after, before, describe, it } from 'node:test'

import { fake } from './lib/testing-sample.mjs'
import { makeRepo } from './lib/testing.mjs'

const REPORT = 'research/delivery/reports/S-002-implementation.md'
const LANE = '.claude/worktrees/S-002'
const CONFIG = {
  project: { name: 'Tidepool', slug: 'tidepool' }, maxAgents: 2, lanes: 'paired', defaultBranch: 'main',
  worktrees: { portBase: 30000, portStep: 10, ports: ['WEB_PORT', 'API_PORT'], remade: ['.fake'] },
  verify: { steps: [{ id: 'lint', kind: 'static', modes: ['own', 'check'], scoped: fake('lint', '{file}'), files: ['src/**'], inputs: ['src/**'] }] },
}
const NEXT = { leftOut: [{ id: 'S-004', reason: 'waits for S-002 (planned)' }], ready: [], group: ['S-002'], inWork: [] }
const FILES = {
  '.gitignore': '.env\n.fake/\n.claude/worktrees/\nresearch/delivery/logs/\n',
  'CHANGELOG.md': '# Changelog\n', 'src/habits.txt': 'one\n', 'src/team.txt': 'one\n', 'src/other.txt': 'one\n',
  'docs/design/calm/screens.json': { screens: [] },
  'research/plan/slices.json': { slices: [{ id: 'S-002', writeSet: ['src/team*'] }, { id: 'S-003', writeSet: ['src/other.txt'] }, { id: 'S-004' }, { id: 'S-005' }] },
  'research/delivery/briefs/S-002.md': '# S-002\n\n## Write set\n\n- `src/extra/**`\n\n## Notes\n\n`src/not-in-it.txt`\n',
  // The real one needs a whole plan; here only its exit code and its lines matter.
  'research/delivery/tools/check-records.mjs': "import { existsSync } from 'node:fs'\nif (existsSync('incomplete')) { console.error('no evidence for AC-2'); process.exit(1) }\n",
  'research/plan/next-slices.mjs': `console.log(JSON.stringify(${JSON.stringify(NEXT)}))\n`,
}

let repo
before(() => (repo = makeRepo({ files: FILES, config: CONFIG })))
after(() => repo.remove())
const inLane = (path) => join(repo.root, LANE, path)
const write = (path, text) => {
  mkdirSync(dirname(inLane(path)), { recursive: true })
  writeFileSync(inLane(path), text)
}
const git = (...args) => repo.git('-C', inLane('.'), ...args)
const commitLane = () => {
  git('add', '-A')
  git('commit', '-q', '-m', 'S-002')
}
const worktree = async (...args) => {
  const r = await repo.run('worktree', args)
  return { ...r, json: r.out.trim().startsWith('{') ? JSON.parse(r.out) : null }
}

describe('lanes, from open to close', () => {
  it('opens a lane from the local branch, with its own ports, and only as many as the setting allows', async () => {
    repo.write('src/other.txt', 'two\n')
    const tip = repo.commit('S-001, not pushed')
    repo.write('src/open.txt', 'not committed\n')
    const notReady = await worktree('open', 'S-004')
    assert.equal(notReady.code, 2)
    assert.match(notReady.err, /S-004 is not next: waits for S-002 \(planned\); --anyway opens it all the same/)
    assert.match((await worktree('open', 'S-005')).err, /S-005 is not next: it belongs to another milestone/)
    const r = await worktree('open', 'S-002')
    assert.equal(r.code, 0, r.err)
    assert.equal(repo.git('rev-parse', 'slice/s-002'), tip)
    assert.equal(existsSync(inLane('src/other.txt')), true)
    assert.deepEqual(r.json.ports, { WEB_PORT: 30010, API_PORT: 30011 })
    assert.match(r.json.notes.join('\n'), /1 uncommitted file.*src\/open\.txt/)
    const second = await worktree('open', 'S-003')
    assert.equal(second.code, 2)
    assert.match(second.err, /lanes "paired" allows 1: merge and close one first/)
    repo.git('clean', '-fdq', 'src')
  })

  it('gives commands in the lane its ports, and never shows the lane’s files to the main tree', async () => {
    write('src/team.txt', 'two\n')
    const lane = await repo.run('verify', ['--slice', 'S-002', '--own'], { cwd: join(repo.root, LANE) })
    assert.equal(lane.last.final, true, lane.out + lane.err)
    assert.equal(lane.lines[0].lane, 'S-002')
    const [call] = repo.calls({ from: join(repo.root, LANE) })
    assert.deepEqual([call.args, call.port, call.compose], [['src/team.txt'], '30010', 'tidepool-s-002'])
    const main = await repo.run('verify', ['--slice', 'S-001', '--check', '--list-steps'])
    assert.equal(main.last.changed, 0)
    assert.deepEqual((await worktree('status')).json.lanes.map((l) => [l.id, l.uncommitted, l.commitsToMerge, l.behind]), [['S-002', 1, 0, 0]])
  })

  it('is not ready while something is uncommitted, or its report is missing or incomplete', async () => {
    const early = await worktree('check', 'S-002')
    assert.equal(early.code, 1)
    assert.match(early.json.problems.join('\n'), /1 file\(s\) are not committed[\s\S]*has no commit that main lacks[\s\S]*there is no research\/delivery\/reports/)
    write(REPORT, 'Status: implemented\n')
    write('src/extra/new.txt', 'x\n')
    write('src/habits.txt', 'from the lane\n')
    write('CHANGELOG.md', 'x\n')
    write('docs/design/calm/screens.json', '{ "screens": [{ "screen": "ONE/list" }] }\n')
    write('incomplete', '')
    commitLane()
    const r = await worktree('check', 'S-002')
    assert.deepEqual(r.json.problems, ['the report: no evidence for AC-2', 'outside its write set and not explained in the report: incomplete, src/habits.txt'])
    assert.deepEqual(r.json.outsideWriteSet, ['incomplete', 'src/habits.txt'], 'every slice may add to the changelog, and to the list of the drawn screens')
    git('rm', '-q', 'incomplete')
    write(REPORT, 'Status: implemented\n\n`src/habits.txt`: the list had to name the team.\n')
    commitLane()
  })

  it('counts only the lane’s own changes, before and after the default branch was merged into it', async () => {
    repo.write('src/other.txt', 'three\n')
    repo.write('src/habits.txt', 'from main\n')
    repo.commit('S-001 validated')
    const behind = await worktree('check', 'S-002')
    if (behind.json.wouldConflict) assert.match(behind.json.problems.join(), /a merge would stop at src\/habits\.txt/)
    assert.equal(behind.code, behind.json.wouldConflict ? 1 : 0, behind.out)
    assert.deepEqual(behind.json.outsideWriteSet, ['src/habits.txt'])
    assert.deepEqual(behind.json.alsoChangedOnTheDefaultBranch, ['src/habits.txt'])
    if (behind.json.wouldConflict) assert.deepEqual(behind.json.wouldConflict, ['src/habits.txt'])
    assert.match(behind.json.next, /main has 1 commit\(s\) it lacks/)

    assert.throws(() => git('merge', '-q', 'main'))
    const half = await worktree('check', 'S-002')
    assert.match(half.json.problems[0], /a merge into slice\/s-002 is not finished/)
    assert.equal(half.json.outsideWriteSet.includes('src/other.txt'), false)

    write('src/habits.txt', 'from both\n')
    write('CHANGELOG.md', '# Changelog\n\n- S-002\n')
    write('docs/data-map.md', 'a file this project does without\n')
    commitLane()
    assert.deepEqual((await worktree('check', 'S-002')).json.outsideWriteSet, ['docs/data-map.md', 'src/habits.txt'])
    git('rm', '-q', 'docs/data-map.md')
    commitLane()
    const merged = await worktree('check', 'S-002')
    assert.equal(merged.json.ready, true, merged.out)
    assert.deepEqual(merged.json.outsideWriteSet, ['src/habits.txt'])
    assert.equal(merged.json.next, undefined)
  })

  it('closes only what is merged and clean, and keeps the logs', async () => {
    const early = await worktree('close', 'S-002')
    assert.equal(early.code, 1)
    assert.match(early.json.refused[0], /commit\(s\) that are not in main/)
    repo.git('merge', '-q', '--no-ff', '--no-edit', 'slice/s-002')
    write('src/team.txt', 'late\n')
    assert.match((await worktree('close', 'S-002')).json.refused[0], /1 uncommitted file\(s\): src\/team\.txt/)
    git('checkout', '-q', '--', 'src/team.txt')
    // Work that no branch holds, and files that git does not know, would be gone with the folder.
    git('checkout', '-q', '--detach')
    write('src/team.txt', 'on no branch\n')
    commitLane()
    assert.match((await worktree('check', 'S-002')).json.problems.join(), /its folder stands on commit \w+, which neither slice\/s-002 nor main holds/)
    assert.match((await worktree('close', 'S-002')).json.refused[0], /its folder stands on commit \w+/)
    git('checkout', '-q', 'slice/s-002')
    repo.write('.env', 'A=1\n')
    write('.env', 'A=1\n')
    write('.fake/x', '')
    write('src/.env', 'KEY=only here\n')
    const kept = await worktree('close', 'S-002')
    assert.deepEqual([kept.code, kept.json.refused.length, kept.json.ignoredFiles], [1, 1, ['src/.env']])
    const r = await worktree('close', 'S-002', '--discard-ignored')
    assert.equal(r.code, 0, r.out + r.err)
    assert.equal(r.json.branch, 'deleted')
    assert.equal(repo.has('research/delivery/logs/S-002/summary-own.json'), true)
    assert.equal(existsSync(inLane('.')), false)
    assert.deepEqual((await worktree('status')).json.lanes, [])
  })
})

describe('wrong use', () => {
  it('is refused with one line and changes nothing', async () => {
    repo.git('update-ref', 'refs/remotes/origin/main', 'HEAD')
    repo.git('worktree', 'add', '-q', '--detach', '.claude/worktrees/by-hand')
    const inside = await repo.run('worktree', ['open', 'S-002'], { cwd: join(repo.root, '.claude/worktrees/by-hand') })
    assert.match(inside.err, /run this from the main tree/)
    assert.equal((await worktree('status')).json.otherWorktrees.length, 1)
    for (const [args, words] of [
      [['open', 'S-002', '--base', 'origin/main'], /remote branch, which lacks the commits that are not pushed/],
      [['open', 'S-009'], /slices\.json has no slice S-009/],
      [['open', '../S-002'], /needs one slice id/],
      [['open', 'S-002', '--discard-ignored'], /--discard-ignored belongs to "close"/],
      [['close', 'S-003'], /S-003 has no open lane/],
      [['merge', 'S-002'], /unknown command merge/],
    ]) {
      const r = await worktree(...args)
      assert.equal(r.code, 2, args.join(' '))
      assert.match(r.err, words)
      assert.equal(r.err.trim().split('\n').length, 1)
    }
    repo.write('research/delivery/delivery.config.json', { ...CONFIG, lanes: 'single' })
    assert.match((await worktree('open', 'S-002')).err, /lanes is "single": one slice at a time/)
    assert.equal(repo.git('branch', '--list', 'slice/*'), '')
  })
})
