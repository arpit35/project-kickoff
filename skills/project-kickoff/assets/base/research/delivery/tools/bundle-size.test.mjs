import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { makeRepo } from './lib/testing.mjs'

describe('the size of the first load', () => {
  it('counts what the page names at once, packed, and fails over the limit', async () => {
    const noise = (n) => Array.from({ length: n }, (_, i) => Math.sin(i + 1).toString(36).slice(3)).join('')
    const repo = makeRepo({
      files: {
        'web/dist/index.html': '<script type="module" src="./app.js?v=1"></script><link rel="modulepreload" href="lib.js"><link rel=stylesheet href="/a.css"><link rel="icon" href="gone.ico"><script src="https://example.com/x.js"></script>',
        'web/dist/app.js': noise(2_000), 'web/dist/lib.js': 'x\n', 'web/dist/later.js': noise(9_000), 'web/dist/a.css': 'a{}\n',
      },
      config: {},
    })
    try {
      const size = (...args) => repo.run('bundle-size', args)
      const fine = await size('--html', 'web/dist/index.html', '--max-js', '100', '--max-css', '1')
      assert.equal(fine.code, 0, fine.out + fine.err)
      assert.match(fine.out, /js: \d+\.\d kB in 2 file\(s\), limit 100 kB/)
      const over = await size('--html', 'web/dist/index.html', '--max-js', '1')
      assert.equal(over.code, 1)
      assert.match(over.out, /error: +\d+\.\d kB \.\/app\.js/)
      const first = await size('--html', 'web/dist/index.html')
      assert.equal(first.code, 0)
      assert.match(first.out, /no limit is set yet: a little above these sizes, --max-js \d+ --max-css 1/)
      for (const [args, words] of [[['--max-js', '1'], /--html <built index\.html> is needed/], [['--html', 'web/x.html', '--max-js', '1'], /build first/], [['--html', 'fake.mjs', '--max-js', '1'], /loads no script/]]) {
        const r = await size(...args)
        assert.equal(r.code, 2)
        assert.match(r.err, words)
      }
    } finally {
      repo.remove()
    }
  })

  it('counts a page that is loaded lazily with all it needs at once, each file once, and holds the largest to the limit', async () => {
    const noise = (n, seed) => Array.from({ length: n }, (_, i) => Math.sin((i + 1) * seed).toString(36).slice(3)).join('')
    const chunk = (name, more = {}) => ({ file: `assets/${name}.js`, ...more })
    const manifest = {
      'index.html': chunk('app', { isEntry: true, imports: ['_lib.js'], dynamicImports: ['src/pages/Home.tsx', 'src/pages/Report.tsx'], css: ['assets/app.css'] }),
      '_lib.js': chunk('lib'), '_chart.js': chunk('chart', { imports: ['_lib.js'], css: ['assets/chart.css'] }), '_map.js': chunk('map'),
      'src/pages/Home.tsx': chunk('home', { imports: ['_lib.js'], isDynamicEntry: true }),
      'src/pages/Report.tsx': chunk('report', { imports: ['_chart.js', 'index.html'], dynamicImports: ['_map.js'], isDynamicEntry: true }),
      'src/pages/plan.svg': { file: 'assets/plan.svg' },
    }
    const js = Object.fromEntries(['app', 'lib', 'chart', 'map', 'home', 'report'].map((name, i) => [`web/dist/assets/${name}.js`, noise(name === 'map' ? 9_000 : 500, i + 1)]))
    const html = '<script type="module" src="/assets/app.js"></script><link rel="modulepreload" href="/assets/lib.js"><script src="/theme.js"></script><link rel="stylesheet" href="/assets/app.css">'
    const repo = makeRepo({ files: { ...js, 'web/dist/index.html': html, 'web/dist/theme.js': 'x\n', 'web/dist/assets/app.css': 'a{}\n', 'web/dist/assets/chart.css': 'b{}\n', 'web/dist/.vite/manifest.json': manifest }, config: {} })
    try {
      const size = (...args) => repo.run('bundle-size', ['--html', 'web/dist/index.html', ...args])
      const total = (r, kind) => Number(new RegExp(`${kind}: ([\\d.]+) kB`).exec(r.out)?.[1])
      const PAGES = ['--manifest', 'web/dist/.vite/manifest.json', '--pages', 'src/pages/']
      const alone = await size()
      const pages = await size(...PAGES)
      assert.equal(pages.code, 0, pages.err)
      assert.match(pages.out, /js: [\d.]+ kB in 5 file\(s\), the largest of 2 page\(s\) is src\/pages\/Report\.tsx/)
      assert.match(pages.out, /css: [\d.]+ kB in 2 file\(s\)/)
      assert.ok(total(pages, 'js') > total(alone, 'js') * 1.7, `${pages.out}${alone.out}`)
      const limit = String(Math.ceil(total(alone, 'js')) + 1)
      assert.equal((await size('--max-js', limit)).code, 0, 'what index.html names is within')
      const over = await size('--max-js', limit, ...PAGES)
      assert.equal(over.code, 1)
      assert.match(over.out, /error: +[\d.]+ kB assets\/(?:chart|report)\.js/)
      assert.match((await size('--manifest', PAGES[1], '--pages', 'src/screens/')).out, /no page of src\/screens\/ is loaded lazily/)
      for (const [args, words] of [[['--pages', 'src/pages/'], /--manifest and --pages go together/], [['--manifest', 'web/dist/manifest.json', '--pages', 'src/pages/'], /set "build\.manifest": true/]]) {
        const r = await size(...args)
        assert.equal(r.code, 2)
        assert.match(r.err, words)
      }
    } finally {
      repo.remove()
    }
  })

  it('names what made it grow since the record that is committed, largest first', async () => {
    const noise = (n) => Array.from({ length: n }, (_, i) => Math.sin(i + 1).toString(36).slice(3)).join('')
    const built = (files, importers) => ({ files, importers })
    const before = built({ 'assets/app.js': { 'src/main.tsx': 900, 'react-dom': 130_000 }, 'assets/late.js': { 'src/late.ts': 4_000 } }, { 'react-dom': ['src/main.tsx'] })
    const after = built(
      { 'assets/app.js': { 'src/main.tsx': 950, 'react-dom': 134_200, 'src/chart/index.ts': 2_000, 'src/chart/axis.ts': 30_000, d3: 9_000, 'src/late.ts': 4_000 } },
      { 'react-dom': ['src/main.tsx'], 'src/chart/index.ts': ['src/other.ts', 'src/main.tsx'], 'src/chart/axis.ts': ['src/chart/index.ts'], d3: ['d3', 'src/chart/axis.ts'], 'src/late.ts': ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts'] },
    )
    const repo = makeRepo({ files: { 'web/dist/index.html': '<script type="module" src="/assets/app.js"></script>', 'web/dist/assets/app.js': noise(2_000), 'web/modules.json': before }, config: {} })
    try {
      const size = (...args) => repo.run('bundle-size', ['--html', 'web/dist/index.html', '--modules', 'web/modules.json', '--record', 'web/first-load.json', ...args])
      assert.match((await size('--max-js', '1')).out, /error: +there is no record yet of what the first load holds: --keep writes web\/first-load\.json, once it is within its limit/)
      const kept = await size('--keep')
      assert.equal(kept.code, 0, kept.err)
      assert.deepEqual(JSON.parse(repo.read('web/first-load.json')), { modules: { 'react-dom': 130, 'src/main.tsx': 0.9 } }, 'in kB before packing')
      const same = await size('--max-js', '1')
      assert.match(same.out, /error: +no module is new or larger since web\/first-load\.json: the build divides its files in another way/)
      repo.write('web/modules.json', after)
      const over = await size('--max-js', '1')
      assert.equal(over.code, 1)
      const why = over.out.split('\n').filter((line) => line.includes(' + '))
      assert.deepEqual(why.map((line) => line.replace('error: ', '').trim()), [
        '+ 41 kB src/chart/index.ts with 2 module(s) that it brings, the largest src/chart/axis.ts with 30 kB, imported by src/main.tsx, src/other.ts',
        '+ 4.2 kB react-dom, which had 130 kB',
        '+ 4 kB src/late.ts, imported by src/a.ts, src/b.ts, src/c.ts and 1 more',
      ])
      assert.doesNotMatch((await size('--max-js', '100')).out, / \+ /, 'within its limit it says nothing')
      const refused = await size('--max-js', '1', '--keep')
      assert.deepEqual([refused.code, JSON.parse(repo.read('web/first-load.json')).modules.d3], [1, undefined], 'a load over its limit is not the one to keep')
      const none = ['--html', 'web/dist/index.html', '--modules', 'web/none.json', '--record', 'web/first-load.json']
      assert.equal((await repo.run('bundle-size', none)).code, 0, 'nothing is asked of a load within its limit')
      assert.match((await repo.run('bundle-size', [...none, '--max-js', '1'])).out, /error: +web\/none\.json is not there, so nothing says why: the build has to write it/)
      for (const [args, words] of [[none.concat('--keep'), /web\/none\.json is not there/], [['--html', 'web/dist/index.html', '--modules', 'web/modules.json'], /--modules and --record go together/], [['--html', 'web/dist/index.html', '--keep'], /--keep needs --modules and --record/]]) {
        const r = await repo.run('bundle-size', args)
        assert.equal(r.code, 2, r.out)
        assert.match(r.err, words)
      }
    } finally {
      repo.remove()
    }
  })
})
