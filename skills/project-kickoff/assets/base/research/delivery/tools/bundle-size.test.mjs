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
})
