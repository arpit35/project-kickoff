import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'

import { fromNpm, fromPip, fromPnpm, fromTrivy, fromUv, holderOf, lockedPackages } from './lib/audit-formats.mjs'
import { makeRepo } from './lib/testing.mjs'

const lock = (...packages) => `lockfileVersion: '9.0'\n\npackages:\n\n${packages.map((p) => `  ${/^@/.test(p) ? `'${p}'` : p}:\n    resolution: {integrity: x}\n`).join('\n')}\nsnapshots:\n\n  a@1.0.0: {}\n`
const found = (name, version, severity = 'HIGH') => ({ PkgName: name, InstalledVersion: version, VulnerabilityID: `CVE-${name}`, Severity: severity, FixedVersion: '9.9.9', Title: 'a | hole' })
const trivy = (vulnerabilities, more = []) => ({ SchemaVersion: 2, Results: [{ Class: 'lang-pkgs', Type: 'pnpm', Vulnerabilities: vulnerabilities }, ...more] })

let repo
before(() => {
  repo = makeRepo({ files: { 'web/pnpm-lock.yaml': lock('old@1.0.0'), 'web/Dockerfile': 'FROM x\n' }, config: {} })
  repo.write('web/pnpm-lock.yaml', lock('old@1.0.0', 'new@2.0.0'))
})
after(() => repo.remove())
const audit = (report, ...args) => {
  repo.write('.fake/report.json', report)
  return repo.run('advisories', ['--format', 'trivy', '--input', '.fake/report.json', '--lockfile', 'web/pnpm-lock.yaml', '--notes', '.fake/advisories.md', ...args])
}

describe('advisories', () => {
  it('block for a package the slice brought in, and are written down for one that was there', async () => {
    const r = await audit(trivy([found('old', '1.0.0'), found('new', '2.0.0'), found('small', '1.0.0', 'LOW')]), '--base', 'HEAD')
    assert.equal(r.code, 1, r.err)
    assert.match(r.out, /^error: new@2\.0\.0 CVE-new \(high\), fixed in 9\.9\.9/m)
    assert.match(r.out, /advisories: 1 block, 1 noted, 1 below "high"/)
    const notes = repo.read('.fake/advisories.md')
    assert.match(notes, /old@1\.0\.0 \| CVE-old/)
    assert.match(notes, /a \\\| hole/)
    const settled = await audit(trivy([]), '--base', 'HEAD')
    assert.equal(settled.code, 0)
    assert.doesNotMatch(repo.read('.fake/advisories.md'), /old@1\.0\.0/)
  })

  it('all block in a milestone’s run', async () => {
    const empty = repo.git('hash-object', '-t', 'tree', '--stdin')
    assert.match((await audit(trivy([found('old', '1.0.0')]), '--base', empty)).out, /1 block, 0 noted/)
  })

  it('of an image’s own system block only when the slice changed the image', async () => {
    const os = trivy([], [{ Class: 'os-pkgs', Type: 'debian', Vulnerabilities: [found('openssl', '3.0')] }])
    assert.equal((await audit(os, '--base', 'HEAD', '--image', 'web/Dockerfile')).code, 0)
    repo.write('web/Dockerfile', 'FROM y\n')
    assert.equal((await audit(os, '--base', 'HEAD', '--image', 'web/Dockerfile')).code, 1)
  })

  it('never takes a report it cannot read for a clean one', async () => {
    for (const [args, words] of [
      [['--format', 'trivy', '--base', 'HEAD', '--input', 'web/Dockerfile'], /not JSON/],
      [['--format', 'npm', '--base', 'HEAD', '--input', '.fake/report.json'], /not the report of npm audit/],
      [['--format', 'trivy', '--base', 'HEAD', '--', 'node', '-e', 'console.error("no network"); process.exit(3)'], /node gave no report: no network/],
      [['--format', 'yarn', '--base', 'HEAD'], /--format takes/],
    ]) {
      const r = await repo.run('advisories', args)
      assert.equal(r.code, 2, args.join(' '))
      assert.match(r.err, words)
    }
  })
})

describe('the forms of reports and lockfiles', () => {
  it('give the same findings, whichever tool wrote them', () => {
    const short = (list) => list.map((f) => [f.package, f.version, f.ids[0], f.severity])
    assert.deepEqual(short(fromPnpm({ metadata: {}, advisories: { 1: { module_name: 'a', github_advisory_id: 'GHSA-1', severity: 'high', findings: [{ version: '1.0.0' }, { version: '1.0.0' }] } } })), [['a', '1.0.0', 'GHSA-1', 'high']])
    const npm = { auditReportVersion: 2, vulnerabilities: { a: { nodes: ['node_modules/a'], via: ['b', { url: 'https://example.com/GHSA-1-2', severity: 'moderate' }] } } }
    assert.deepEqual(short(fromNpm(npm, { lockText: '{"packages":{"node_modules/a":{"version":"1.0.0"}}}' })), [['a', '1.0.0', 'GHSA-1-2', 'moderate']])
    assert.deepEqual(short(fromPip({ dependencies: [{ name: 'My_Lib', version: '1', vulns: [{ id: 'PYSEC-1' }] }, { name: 'ok', version: '2' }] })), [['my-lib', '1', 'PYSEC-1', null]])
    const same = (id, aliases) => ({ id, aliases, dependency: { name: 'a', version: '1' } })
    assert.equal(fromUv({ summary: {}, vulnerabilities: [same('PYSEC-1', ['CVE-1']), same('GHSA-1', ['CVE-1'])] }).length, 1)
    assert.equal(fromTrivy({ SchemaVersion: 2, Results: null }).length, 0)
  })

  it('give every locked version, and null for a form nobody knows', () => {
    assert.deepEqual([...lockedPackages('web/pnpm-lock.yaml', lock('a@1.0.0', '@x/b@2.0.0(react@19.0.0)'))], ['a@1.0.0', '@x/b@2.0.0'])
    assert.deepEqual([...lockedPackages('package-lock.json', '{"packages":{"":{},"node_modules/a/node_modules/@x/b":{"version":"2.0.0"}}}')], ['@x/b@2.0.0'])
    assert.deepEqual([...lockedPackages('api/uv.lock', 'version = 1\n\n[[package]]\nname = "My.Lib"\nversion = "1.2"\n')], ['my-lib@1.2'])
    assert.deepEqual([...lockedPackages('requirements-dev.txt', 'a[x]==1.0 ; python_version > "3"\n# b==2\n')], ['a@1.0'])
    assert.equal(lockedPackages('web/pnpm-lock.yaml', "lockfileVersion: '5.4'\n"), null)
    assert.deepEqual([...lockedPackages('Cargo.lock', 'version = 4\n\n[[package]]\nname = "serde_json"\nversion = "1.0.1"\n')], ['serde_json@1.0.1'])
    assert.deepEqual([...lockedPackages('api/poetry.lock', '[[package]]\nname = "My_Lib"\nversion = "1.2"\n')], ['my-lib@1.2'])
    assert.equal(lockedPackages('yarn.lock', 'x'), null)
  })

  it('are compared as text where nobody reads them, so that an old advisory does not stop every slice', () => {
    const files = {
      'yarn.lock': '"@x/b@^2.0.0":\n  version "2.0.1"\n  resolved "x"\n\nb@^1:\n  version "1.0.0"\n',
      'go.sum': 'example.com/x/b v2.0.1 h1:x=\nexample.com/x/b v2.0.1/go.mod h1:x=\n',
      'Gemfile.lock': 'GEM\n  specs:\n    b (2.0.1)\n    b-test (3.0.0)\n    other (4.0.0)\n',
      'pubspec.lock': 'packages:\n  b:\n    dependency: "direct main"\n    version: "2.0.1"\n  c:\n    version: "4.0.0"\n',
      'composer.lock': '    {\n        "name": "x/b",\n        "version": "v2.0.1",\n    },\n',
      'gradle.lockfile': 'org.x:b:2.0.1=runtimeClasspath\n',
    }
    const nameIn = { 'yarn.lock': '@x/b', 'go.sum': 'example.com/x/b', 'composer.lock': 'x/b', 'gradle.lockfile': 'org.x:b' }
    for (const [path, text] of Object.entries(files)) {
      const holds = holderOf(path, text)
      const name = nameIn[path] ?? 'b'
      assert.equal(holds(name, '2.0.1'), true, path)
      for (const other of ['2.0', '2.0.10', '3.0.0', '4.0.0', '1.0.0']) assert.equal(holds(name, other), false, `${path} ${other}`)
      assert.equal(holds('gone', '2.0.1'), false, path)
    }
  })
})
