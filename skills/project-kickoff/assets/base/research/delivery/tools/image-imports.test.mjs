import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'

import { copiedBy, ignoredBy } from './image-imports.mjs'
import { makeRepo } from './lib/testing.mjs'

const DOCKERFILE = `# COPY nothing ./
ARG IMAGE=node:26
FROM \${IMAGE} AS build
ARG APP_DIR=web
COPY \${APP_DIR}/package.json \\
  $APP_DIR/lock.yaml* ./
COPY share[d] /src/shared/
COPY --chmod=0755 ["tools/a b.sh", "/x/"]
COPY \${APP_DIR} ./
COPY --from=build /out /html
`
let repo
before(() => {
  repo = makeRepo({
    files: {
      'web.Dockerfile': DOCKERFILE, '.dockerignore': '*\n!web\n!shared\n**/*.secret.ts\nweb/tests\n', '.gitignore': 'web/reports/\n**/.cache/\n', 'web/package.json': '{}\n',
      'web/src/main.ts': "import { a } from '@/a'\nimport { t } from '../../shared/tokens'\n", 'web/src/a.ts': 'export const a = 1\n', 'shared/tokens.ts': 'export const t = 1\n',
      'web/index.html': '<p>\n', 'web/tests/a.test.ts': "import x from '../../plan/x'\n", 'plan/x.ts': 'export default 1\n',
    },
    config: { project: { name: 'Tidepool', slug: 'tidepool' }, maxAgents: 1, lanes: 'single', verify: { steps: [{ id: 'unit', kind: 'unit', tests: ['**/*.test.ts'], command: ['node', '{test}'] }], imports: { code: ['**/*.ts'], aliases: { '@/': 'web/src/' } } } },
  })
})
after(() => repo.remove())
const check = (...files) => repo.run('image-imports', ['--dockerfile', 'web.Dockerfile', '--files', ...files])

describe('what an image gets', () => {
  it('is read from the Dockerfile: folders, letters in brackets, values, and nothing of another stage', () => {
    assert.deepEqual(copiedBy(DOCKERFILE), ['web/package.json', 'web/lock.yaml*', 'share[d]', 'tools/a b.sh', 'web'])
  })

  it('is less what .dockerignore keeps out, where the last line that names a path decides', () => {
    const isIgnored = ignoredBy('# why\n*\n!web\n**/node_modules\nweb/a?.ts\n')
    const kept = { 'web/src/x.ts': false, 'web/node_modules/y/z.js': true, 'api/x.py': true, 'web/ab.ts': true, 'web/abc.ts': false }
    for (const [path, is] of Object.entries(kept)) assert.equal(isIgnored(path), is, path)
  })
})

describe('the check', () => {
  it('names an import of a file that stays outside, and passes when every one is there', async () => {
    const good = await check('web/src/**')
    assert.equal(good.code, 0, good.out + good.err)
    assert.match(good.out, /the image has its 2 files and what they import, and no test/)
    repo.write('web/src/a.ts', "export { default as a } from '../../plan/x'\nimport '../b.secret'\n")
    repo.write('web/b.secret.ts', 'x\n')
    const bad = await check('web/src/**')
    assert.equal(bad.code, 1)
    assert.match(bad.out, /error: web\/src\/a\.ts imports plan\/x\.ts, which web\.Dockerfile does not copy/)
    assert.match(bad.out, /imports web\/b\.secret\.ts/)
    assert.match(bad.out, /2 import\(s\) are missing/)
  })

  it('names a file that the build needs and .dockerignore leaves out', async () => {
    repo.write('web/src/a.ts', 'export const a = 1\n')
    repo.write('.dockerignore', '*\n!web\n!shared\nweb/tests\n**/*.html\n')
    const r = await check('web/src/**', 'web/*.html')
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /error: web\/index\.html is left out by \.dockerignore, and the build needs it/)
    const [{ out }] = [await check('web/src/**')]
    assert.match(out, /the image has its 2 files/, 'what nobody names is nobody’s need')
  })

  it('names the tests, and what a run writes, that a build would copy: each one that changes builds the image again', async () => {
    repo.write('.dockerignore', '*\n!web\n!shared\n**/.cache\n')
    for (const file of ['web/reports/junit.xml', 'web/.cache/x', 'other/.cache/x']) repo.write(file, 'x\n')
    const r = await check('web/src/**')
    assert.equal(r.code, 1, r.out)
    assert.match(r.out, /error: 1 test file\(s\) go into the build of web\.Dockerfile: web\/tests\/a\.test\.ts/)
    assert.match(r.out, /error: git ignores web\/reports\/, which is on this computer alone, and it goes into the build of web\.Dockerfile/)
    assert.doesNotMatch(r.out, /\.cache/)
    repo.write('.dockerignore', '*\n!web\n!shared\nweb/tests\nweb/reports\n**/.cache\n')
    assert.equal((await check('web/src/**')).code, 0)
  })

  it('is no green check of nothing', async () => {
    for (const r of [await check('api/**'), await repo.run('image-imports', ['--dockerfile', 'no.Dockerfile', '--files', 'web/**']), await repo.run('image-imports', ['web'])])
      assert.equal(r.code, 2, r.out)
  })
})
