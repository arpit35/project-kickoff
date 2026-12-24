// node --test research/plan/check-research.test.mjs
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { checkRepository, checkResearch, isHttps } from './check-research.mjs'

const SCRIPT = fileURLToPath(new URL('./check-research.mjs', import.meta.url))
const LINK = 'https://example.com/a'

/** A small research result that is right in every respect; a test breaks one thing in it. */
function valid() {
  return {
    digest: {
      headline: { whiteSpace: 'w', positioning: 'p', simple: 's', topChanges: [{ area: 'a', ownerPlan: 'o', recommended: 'r', why: 'w' }] },
      topics: [
        {
          id: 'users',
          title: 'Users',
          notesFile: 'research/research_notes/users.md',
          verdict: 'feasible',
          simple: 's',
          summary: 's',
          recommendation: 'r',
          keyFindings: [{ finding: 'f', confidence: 'verified', source: LINK }],
          risks: [],
          openQuestions: [],
        },
      ],
      competitors: [
        { id: 'one', name: 'One', category: 'c', status: 'active', whatItDoes: 'w', pricing: 'free', strengths: [], weaknesses: [], lesson: 'l', url: LINK },
      ],
    },
    matrix: {
      asOf: '2026-01-15',
      method: 'Read from product pages.',
      levels: ['full', 'partial', 'none', 'unknown'].map((id) => ({ id, name: id, meaning: id })),
      groups: [{ id: 'daily', name: 'Daily' }],
      capabilities: [
        { id: 'fast', name: 'Fast', group: 'daily', definition: 'd' },
        { id: 'calm', name: 'Calm', group: 'daily', definition: 'd' },
      ],
      competitors: [
        { id: 'one', ratings: { fast: { level: 'full', note: 'n', source: LINK }, calm: { level: 'unknown', note: 'n', source: '' } } },
      ],
      ours: { fast: { featureIds: ['HAB-01'], note: 'n' }, calm: { featureIds: [], note: 'n' } },
    },
    gaps: { gaps: [gap()] },
    featureIds: new Set(['HAB-01']),
    decisionIds: new Set(['D01']),
    hasFile: (path) => path === 'research/research_notes/users.md',
  }
}

const gap = (changes = {}) => ({
  id: 'G01',
  title: 't',
  kind: 'market',
  evidence: [
    { claim: 'c', source: LINK, confidence: 'verified' },
    { claim: 'c', source: 'https://example.com/b', confidence: 'reported' },
  ],
  whoFeelsIt: 'w',
  whoServesItToday: 'nobody',
  size: 'large',
  confidence: 'high',
  recommendation: 'r',
  alternatives: ['do nothing'],
  costOfIgnoring: 'c',
  critic: { verdict: 'upheld', note: 'n' },
  becomes: { featureIds: ['HAB-01'], decisionIds: ['D01'] },
  ...changes,
})

/** Breaks the valid result and expects exactly one problem that matches. */
function expectProblem(breakIt, pattern) {
  const data = valid()
  breakIt(data)
  const { errors } = checkResearch(data)
  assert.equal(errors.length, 1, errors.join('\n') || 'no problem was reported')
  assert.match(errors[0], pattern)
}

test('a complete result passes and is counted', () => {
  const { errors, warnings, counts } = checkResearch(valid())
  assert.deepEqual(errors, [])
  assert.deepEqual(warnings, [])
  assert.deepEqual(counts, {
    topics: 1,
    known: 1,
    competitors: 1,
    capabilities: 2,
    gaps: 1,
    verdicts: { upheld: 1, narrowed: 0, refuted: 0, waiting: 0 },
  })
})

test('the empty files of a fresh project pass', () => {
  const { levels } = valid().matrix
  const { errors, warnings } = checkResearch({
    digest: { headline: { whiteSpace: '', positioning: '', simple: '', topChanges: [] }, topics: [], competitors: [] },
    matrix: { asOf: null, method: '', levels, groups: [], capabilities: [], competitors: [], ours: {} },
    gaps: { gaps: [] },
    hasFile: () => false,
  })
  assert.deepEqual([errors, warnings], [[], []])
})

test('a link counts only when it is https with a real host', () => {
  for (const good of ['https://example.com', 'https://docs.example.co.uk/a?b=c#d']) assert.ok(isHttps(good), good)
  for (const bad of ['http://example.com', 'https://…', 'https://localhost', 'example.com', 'see https://example.com', '', null, undefined])
    assert.ok(!isHttps(bad), String(bad))
})

test('every rating is cited, unless it is unknown', () => {
  expectProblem((d) => (d.matrix.competitors[0].ratings.fast.source = ''), /competitor-matrix\.json: one: fast: a rating needs an https link/)
  expectProblem((d) => (d.matrix.competitors[0].ratings.fast.source = 'http://example.com/a'), /one: fast: .*http:/)
  expectProblem((d) => (d.matrix.competitors[0].ratings.calm.source = 'a forum'), /one: calm: /)
})

test('a capability nobody rated is named, and so is one that does not exist', () => {
  expectProblem((d) => delete d.matrix.competitors[0].ratings.calm, /one: not rated on calm/)
  expectProblem((d) => (d.matrix.competitors[0].ratings.loud = { level: 'none', note: 'n', source: LINK }), /one: loud: there is no such capability/)
  expectProblem((d) => (d.matrix.ours.loud = { featureIds: [], note: 'n' }), /ours: loud: there is no such capability/)
  expectProblem((d) => (d.matrix.competitors[0].ratings.fast.level = 'yes'), /"level" must be one of full, partial, none, unknown, it is "yes"/)
})

test('ids are unique, and rated competitors are known to the digest', () => {
  expectProblem((d) => d.gaps.gaps.push(gap()), /gaps\.json: G01: the id "G01" is used twice/)
  expectProblem((d) => d.digest.topics.push({ ...d.digest.topics[0] }), /the id "users" is used twice/)
  expectProblem((d) => (d.matrix.competitors[0].id = 'two'), /two: is not among the competitors of/)
  expectProblem((d) => (d.gaps.gaps[0].id = 'GAP-1'), /an id looks like G01/)
})

test('a gap points only to features and decisions that exist', () => {
  expectProblem((d) => (d.gaps.gaps[0].becomes.featureIds = ['HAB-99']), /G01: "featureIds" names "HAB-99", and there is no such feature/)
  expectProblem((d) => (d.gaps.gaps[0].becomes.decisionIds = ['D77']), /G01: "decisionIds" names "D77", and there is no such decision/)
  expectProblem((d) => (d.matrix.ours.fast.featureIds = ['HAB-99']), /ours: fast: "featureIds" names "HAB-99"/)
})

test('before the plan exists the ids are not looked up', () => {
  const data = { ...valid(), featureIds: null, decisionIds: null }
  data.gaps.gaps[0].becomes = { featureIds: [], decisionIds: [] }
  const { errors, warnings } = checkResearch(data)
  assert.deepEqual([errors, warnings], [[], []])
})

test('a gap that nobody took into the plan is a note, not a problem', () => {
  const data = valid()
  data.gaps.gaps[0].becomes = { featureIds: [], decisionIds: [] }
  const { errors, warnings } = checkResearch(data)
  assert.deepEqual(errors, [])
  assert.match(warnings[0], /G01: not taken into any feature or decision/)
})

test('the critic has the last word', () => {
  expectProblem((d) => (d.gaps.gaps[0].critic = null), /G01: has no verdict of the critic yet/)
  expectProblem((d) => (d.gaps.gaps[0].critic.verdict = 'fine'), /critic: "verdict" must be one of upheld, narrowed, refuted/)
  expectProblem((d) => (d.gaps.gaps[0].critic.verdict = 'refuted'), /was refuted, so it may not become HAB-01, D01/)
  const waiting = valid()
  waiting.gaps.gaps[0].critic = null
  assert.deepEqual(checkResearch({ ...waiting, beforeCritic: true }).errors, [])
})

test('a narrowed gap says what it said before, and no longer says it', () => {
  const narrow = (changes, was) => (d) => (d.gaps.gaps[0] = gap({ ...changes, critic: { verdict: 'narrowed', note: 'n', was } }))
  // Only the verdict was written: the plan would be built on the old claim, and nobody would see it.
  expectProblem(narrow({}, undefined), /G01: is narrowed, but "was" in its critic field does not say what it said before/)
  expectProblem(narrow({}, {}), /does not say what it said before/)
  expectProblem(narrow({}, { size: 'large' }), /G01: was narrowed, but its "size" still says "large"/)
  expectProblem(narrow({}, { evidence: ['c'] }), /its "evidence" still says "c"/)
  expectProblem(narrow({}, { alternatives: ['do nothing'] }), /its "alternatives" still says "do nothing"/)
  expectProblem(narrow({}, { price: 'free' }), /"was" names "price", and a gap has no such field/)
  expectProblem(narrow({}, { title: '' }), /"was" holds no old text for "title"/)

  const data = valid()
  narrow({ size: 'medium', recommendation: 'r, for teams', simple: 'For teams.' }, { size: 'large', recommendation: 'r', simple: 'For everybody.', evidence: ['a claim that was struck out'] })(data)
  assert.deepEqual(checkResearch(data).errors, [])
})

test('confidence follows from the evidence', () => {
  expectProblem((d) => d.gaps.gaps[0].evidence.pop(), /high confidence needs two different sources/)
  expectProblem((d) => (d.gaps.gaps[0].evidence[1].source = LINK), /high confidence needs two different sources/)
  expectProblem((d) => {
    d.gaps.gaps[0].confidence = 'medium'
    for (const item of d.gaps.gaps[0].evidence) item.confidence = 'inferred'
  }, /all of its evidence is inferred/)
  expectProblem((d) => {
    d.gaps.gaps[0].confidence = 'low'
    d.gaps.gaps[0].evidence = []
  }, /G01: "evidence" is empty/)
})

test('a recommendation without research is refused', () => {
  expectProblem((d) => (d.digest.topics = []), /no recommendation before its research/)
})

test('evidence may be a file of this repository, but not one that is missing', () => {
  const data = valid()
  data.gaps.gaps[0].evidence[1].source = 'research/research_notes/users.md §2'
  assert.deepEqual(checkResearch(data).errors, [])
  expectProblem((d) => (d.gaps.gaps[0].evidence[1].source = 'research/nowhere.md'), /evidence 2: "source" is neither an https link nor a file/)
  expectProblem((d) => (d.gaps.gaps[0].evidence[1].source = 'http://example.com'), /evidence 2: "source" is not an https link/)
  expectProblem((d) => (d.digest.topics[0].notesFile = 'users.md'), /"notesFile" must name a note/)
})

test('a list of texts holds texts, because the review page prints them as they are', () => {
  const other = { name: 'do nothing', why: 'people leave' }
  expectProblem((d) => d.gaps.gaps[0].alternatives.push(other), /gaps\.json: G01: "alternatives" 2 must be a text, it is \{"name"/)
  expectProblem((d) => (d.gaps.gaps[0].alternatives = ['']), /G01: "alternatives" 1 must be a text/)
  expectProblem((d) => d.digest.topics[0].risks.push(other), /users: "risks" 1 must be a text/)
  expectProblem((d) => d.digest.topics[0].openQuestions.push(null), /users: "openQuestions" 1 must be a text/)
  expectProblem((d) => d.digest.competitors[0].strengths.push(other), /one: "strengths" 1 must be a text/)
  expectProblem((d) => d.digest.competitors[0].weaknesses.push(7), /one: "weaknesses" 1 must be a text/)
})

test('ids are texts too, also before the plan exists', () => {
  const data = { ...valid(), featureIds: null, decisionIds: null }
  data.gaps.gaps[0].becomes = { featureIds: [{ id: 'HAB-01' }], decisionIds: [] }
  assert.match(checkResearch(data).errors.join('\n'), /G01: "featureIds" 1 must be a text/)
})

test('evidence that is not an object is reported, not passed over', () => {
  expectProblem((d) => d.gaps.gaps[0].evidence.push('everybody knows'), /G01: evidence 3 must be an object/)
  const data = valid()
  data.gaps.gaps[0].evidence.unshift(null)
  data.gaps.gaps[0].evidence[1].source = ''
  assert.match(checkResearch(data).errors.join('\n'), /G01: evidence 2: no "source"/)
})

test('broken shapes are reported and never crash the check', () => {
  expectProblem((d) => (d.digest = []), /research-digest\.json: must hold one object/)
  for (const breakIt of [
    (d) => (d.digest.topics = null),
    (d) => (d.digest.headline = 'x'),
    (d) => (d.digest.topics[0].keyFindings = [null]),
    (d) => (d.matrix.competitors = [null, 3]),
    (d) => (d.matrix.competitors[0].ratings = null),
    (d) => (d.matrix.levels = {}),
    (d) => (d.matrix.ours = []),
    (d) => (d.gaps.gaps = [null, { id: 'G02' }]),
    (d) => (d.gaps.gaps[0].becomes = 'x'),
  ]) {
    const data = valid()
    breakIt(data)
    assert.ok(checkResearch(data).errors.length > 0, String(breakIt))
  }
})

/** A repository on disk with the valid files, features and decisions. */
function repository(t) {
  const root = mkdtempSync(join(tmpdir(), 'check-research-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3 }))
  const put = (path, content) => {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), typeof content === 'string' ? content : JSON.stringify(content))
  }
  const { digest, matrix, gaps } = valid()
  put('research/plan/research-digest.json', digest)
  put('research/plan/competitor-matrix.json', matrix)
  put('research/plan/gaps.json', gaps)
  put('research/plan/features/HAB.json', { area: 'HAB', features: [{ id: 'HAB-01' }] })
  put('research/plan/decisions.json', { decisions: [{ id: 'D01' }] })
  put('research/research_notes/users.md', '# Users\n')
  return { root, put }
}

test('reads a repository, with its features and decisions', (t) => {
  const { root, put } = repository(t)
  assert.deepEqual(checkRepository(root).errors, [])
  put('research/plan/features/HAB.json', { area: 'HAB', features: [] })
  assert.match(checkRepository(root).errors.join('\n'), /there is no such feature/)
  put('research/plan/gaps.json', '{ "gaps": [ }')
  assert.match(checkRepository(root).errors.join('\n'), /gaps\.json: not valid JSON/)
})

test('a note outside the repository is not accepted', (t) => {
  const { root, put } = repository(t)
  const { digest } = valid()
  digest.topics[0].notesFile = '../outside.md'
  put('research/plan/research-digest.json', digest)
  assert.match(checkRepository(root).errors.join('\n'), /"notesFile" must name a note/)
})

test('the command line: 0 fine, 1 problems, 2 wrong use', (t) => {
  const { root, put } = repository(t)
  const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' })
  const fine = run('--root', root)
  assert.equal(fine.status, 0, fine.stderr)
  assert.match(fine.stdout, /check-research: ok, 1 topic; 1 competitor, 1 rated on 2 capabilities; 1 gap \(1 upheld\)/)
  put('research/plan/gaps.json', { gaps: [gap({ critic: null })] })
  assert.equal(run('--root', root).status, 1)
  assert.equal(run('--root', root, '--before-critic').status, 0)
  assert.equal(run('--help').status, 0)
  assert.equal(run('--strict').status, 2)
  assert.equal(run('--root').status, 2)
  assert.equal(run('--root', join(root, 'research')).status, 2)
})
