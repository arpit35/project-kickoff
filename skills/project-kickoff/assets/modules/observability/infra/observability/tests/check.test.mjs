import { deepEqual, equal, match, throws } from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'

import {
  alertProblems,
  dashboardProblems,
  dollarProblems,
  gather,
  imageOf,
  main,
  queriesOf,
  ROOT,
  rulesOf,
  runbookProblem,
} from '../check.mjs'

// In the template this folder was made from, a runbook can lie in the folder of another part, end in .tmpl, and have marks
// around what only some projects get. They are gathered in a folder of their own then, as a project has them.
const parts = join(ROOT, '..')
const inTemplate = existsSync(join(parts, 'observability', 'infra', 'observability', 'check.mjs'))
const roots = inTemplate
  ? [runbooksOf(readdirSync(parts).map((name) => join(parts, name, 'docs', 'runbooks')))]
  : [ROOT]

function runbooksOf(folders) {
  const root = mkdtempSync(join(tmpdir(), 'runbooks-'))
  after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'docs', 'runbooks'), { recursive: true })
  for (const folder of folders.filter(existsSync))
    for (const name of readdirSync(folder)) {
      const text = readFileSync(join(folder, name), 'utf8').replace(/^\s*<!-- (only: .*|\/only) -->\r?\n/gm, '')
      writeFileSync(join(root, 'docs', 'runbooks', name.replace(/\.tmpl$/, '')), text)
    }
  return root
}

const RULES = `
groups:
  - name: product
    rules:
      # A comment.
      - uid: too-many-errors
        title: TooManyErrors
        data:
          - refId: share
            datasourceUid: prometheus
            model:
              expr: >-
                sum(errors)
                / sum(all)
          - refId: limit
            datasourceUid: __expr__
        noDataState: OK
        execErrState: Error
        labels: { severity: page }
        annotations:
          summary: Too many errors
          description: >-
            People see
            failures.
          runbook_url: docs/runbooks/api.md#too-many-errors
`
const [good] = rulesOf(RULES, 'rules.yaml')
const find = (path) =>
  path === 'docs/runbooks/api.md' ? '# API\n\n```bash\n# not a heading\n```\n\n## Too many errors\n' : undefined
const alerts = (...changes) =>
  alertProblems(
    changes.map((change) => ({ ...good, ...change })),
    ['prometheus'],
    find,
  )

test('the alerts and dashboards of this project are in order', () => {
  const { rules, dashboards, problems } = gather(undefined, roots)
  deepEqual(problems, [])
  equal(rules.length > 0 && dashboards.length > 0, true)
})

test('a wave of refusals has an alert, because no other one sees a 401 or a 403', () => {
  const rule = gather(undefined, roots).rules.find((r) => r.title === 'RefusalsSpike')
  match(rule.expr, /http_response_status_code=~"401[|]403"/)
  match(rule.runbook_url, /#refusalsspike$/)
})

test('a rule is read with its texts over several lines', () => {
  equal(good.expr, 'sum(errors) / sum(all)')
  equal(good.description, 'People see failures.')
  deepEqual([good.severity, good.noDataState, good.stores], ['page', 'OK', ['prometheus', '__expr__']])
  deepEqual(alerts({}), [])
})

test('a file whose rules cannot be counted stops the check, instead of passing without them', () => {
  throws(
    () =>
      rulesOf(
        RULES.replace('- uid: too-many-errors\n        title: TooManyErrors', '- title: TooManyErrors\n        uid: x'),
        'a.yaml',
      ),
    /a\.yaml: its rules/,
  )
  throws(() => rulesOf('    rules:\n', 'a.yaml'), /cannot be read/)
  deepEqual(rulesOf('contactPoints:\n  - name: mail\n', 'mail.yaml'), [])
})

test('an alert without a runbook that exists is refused', () => {
  match(alerts({ runbook_url: undefined })[0], /^TooManyErrors: runbook_url is missing/)
  match(alerts({ runbook_url: 'see the README' })[0], /has to end in docs\/runbooks/)
  match(alerts({ runbook_url: 'docs/runbooks/gone.md#x' })[0], /gone\.md does not exist/)
  match(alerts({ runbook_url: 'docs/runbooks/api.md#not-a-heading' })[0], /no section #not-a-heading/)
  equal(runbookProblem('https://example.com/shop/blob/main/docs/runbooks/api.md#too-many-errors', find), undefined)
})

test('an alert that leaves something open is refused', () => {
  match(alerts({ noDataState: undefined })[0], /is silence fine here/)
  match(alerts({ execErrState: undefined })[0], /execErrState/)
  match(alerts({ description: undefined })[0], /what do people notice/)
  match(alerts({ severity: 'critical' })[0], /page, ticket/)
  match(alerts({ stores: ['prometeus'] })[0], /no data source prometeus/)
  match(alerts({ stores: ['__expr__'] })[0], /asks no data source/)
  equal(alerts({}, {}).length, 2, 'the same uid and the same title')
})

test('a dashboard that shows nothing, or can be changed by hand, is refused', () => {
  const store = { uid: 'prometheus' }
  const panel = {
    id: 1,
    title: 'Errors',
    type: 'stat',
    datasource: store,
    targets: [{ datasource: store, expr: 'sum(errors)' }],
  }
  const dashboard = { uid: 'a', editable: false, panels: [panel] }
  const problems = (change) =>
    dashboardProblems([{ file: 'a.json', dashboard: { ...dashboard, ...change } }], ['prometheus'])
  deepEqual(problems({}), [])
  match(problems({ editable: true })[0], /by hand is lost/)
  match(problems({ panels: [] })[0], /no panel/)
  match(problems({ panels: [panel, panel] })[0], /same id/)
  match(problems({ panels: [{ ...panel, targets: [] }] })[0], /"Errors" asks nothing/)
  match(problems({ panels: [{ ...panel, datasource: { uid: 'loki' } }] })[0], /no data source loki/)
  match(
    dashboardProblems(
      [
        { file: 'a.json', dashboard },
        { file: 'b.json', dashboard },
      ],
      ['prometheus'],
    )[0],
    /^b\.json: its uid/,
  )
})

test('a dollar sign that Grafana would replace is found', () => {
  deepEqual(dollarProblems("# costs $5\nurl: '$${__value.raw}'\nsummary: more than $5\n", 'a.yaml'), [
    'a.yaml:3: write $$ for one dollar sign',
  ])
})

test('every query is handed to the program that reads it, with something in place of the variables', () => {
  const panel = {
    title: 'Rate',
    targets: [{ datasource: { uid: 'prometheus' }, expr: 'rate(a{b=~"$service"}[$__rate_interval])' }],
  }
  const logs = { title: 'Logs', targets: [{ datasource: { uid: 'loki' }, expr: '{a="b"}' }] }
  const { groups } = JSON.parse(
    queriesOf({ rules: [good], dashboards: [{ file: 'a.json', dashboard: { panels: [panel, logs] } }] }),
  )
  deepEqual(
    groups[0].rules.map(({ alert, expr }) => [alert, expr]),
    [
      ['TooManyErrors', 'sum(errors) / sum(all)'],
      ['a.json: Rate', 'rate(a{b=~".+"}[5m])'],
    ],
  )
})

test('the programs run in the images of compose.yaml, and their complaint is the answer', () => {
  const compose = readFileSync(new URL('../compose.yaml', import.meta.url), 'utf8')
  match(imageOf(compose, 'alloy'), /^grafana\/alloy:v[\d.]+@sha256:[0-9a-f]{64}$/)
  throws(() => imageOf(compose, 'nothing'), /no image for nothing/)
  const asked = []
  const answer = (status) => (_, args) => (
    asked.push(args.join(' ')),
    { status, stdout: '', stderr: 'line 3 is wrong' }
  )
  const { error, log } = console
  const said = []
  Object.assign(console, { error: (text) => said.push(text), log: () => {} })
  try {
    deepEqual(
      [0, 1, 125].map((status) => main(['--images'], { roots, run: answer(status) })),
      [0, 1, 2],
    )
    equal(main(['--image'], { roots }), 2)
  } finally {
    Object.assign(console, { error, log })
  }
  match(asked[0], /grafana\/alloy:.* validate \/etc\/alloy$/)
  equal(said[0], 'Alloy, its files: line 3 is wrong')
})
