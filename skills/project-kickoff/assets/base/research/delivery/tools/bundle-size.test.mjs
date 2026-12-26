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
})
