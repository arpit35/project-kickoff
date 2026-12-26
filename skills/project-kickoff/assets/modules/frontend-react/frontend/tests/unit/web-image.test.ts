import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { createServer, preview, type InlineConfig } from 'vite'
import { afterEach, describe, expect, it } from 'vitest'

import { filled, headersOf, imageValues, webImage } from '../../scripts/lib/web-image'

const dockerfile = `
ENV NGINX_ENVSUBST_FILTER=^WEB_ \\
    WEB_ENVIRONMENT=production \\
    WEB_API_URL=/api \\
    WEB_SIGN_IN_URL= \\
    WEB_CSP="'self' https://a.example"
`
const conf = `
# add_header X-Old "a line that is off" always;
add_header Content-Security-Policy "default-src 'none'; connect-src \${WEB_CSP}" always;
add_header Strict-Transport-Security "\${WEB_SIGN_IN_URL}" always;
`

describe('the values of the image', () => {
  it('are read from its Dockerfile, empty and quoted ones too', () => {
    expect(imageValues(dockerfile)).toEqual({
      WEB_ENVIRONMENT: 'production',
      WEB_API_URL: '/api',
      WEB_SIGN_IN_URL: '',
      WEB_CSP: "'self' https://a.example",
    })
  })

  it('fill a template, and one that nobody sets stops the server', () => {
    expect(filled('{ "apiUrl": "${WEB_API_URL}" }', { WEB_API_URL: '/api' })).toBe('{ "apiUrl": "/api" }')
    expect(() => filled('${WEB_NEW}', {})).toThrow(/Nothing sets WEB_NEW/)
  })

  it('give the headers, without the empty ones and the comments', () => {
    expect(headersOf(filled(conf, imageValues(dockerfile)))).toEqual([
      { name: 'Content-Security-Policy', value: "default-src 'none'; connect-src 'self' https://a.example" },
    ])
  })
})

describe('the servers', () => {
  const close: (() => Promise<unknown>)[] = []
  afterEach(async () => {
    for (const end of close.splice(0).reverse()) await end()
  })

  /** A small app with an image beside it, and the settings that serve it at any free port. */
  function app(): InlineConfig {
    const root = mkdtempSync(join(tmpdir(), 'web-image-'))
    close.push(() => Promise.resolve(rmSync(root, { recursive: true, force: true })))
    const write = (file: string, text: string) => writeFileSync(join(root, file), text)
    mkdirSync(join(root, 'web/templates'), { recursive: true })
    mkdirSync(join(root, 'dist'))
    write('dist/index.html', '<title>app</title>')
    write('web.Dockerfile', dockerfile)
    write('web/templates/runtime.json.template', '{ "environment": "${WEB_ENVIRONMENT}" }')
    write('web/templates/security-headers.conf.template', conf)
    const server = { host: '127.0.0.1', port: 0 }
    return { root, configFile: false, logLevel: 'silent', plugins: [webImage(root)], server, preview: server }
  }
  const addressOf = (server: { address: () => unknown } | null) => {
    const { port } = server?.address() as { port: number }
    return `http://127.0.0.1:${port}`
  }

  it('of the built app sends the headers with every answer, and the settings of this computer', async () => {
    const { httpServer, close: end } = await preview(app())
    close.push(end)
    const base = addressOf(httpServer)
    for (const path of ['/', '/a/deep/link', '/config/runtime.json']) {
      const answer = await fetch(base + path)
      expect(answer.headers.get('content-security-policy'), path).toMatch(/default-src 'none'/)
    }
    expect(await (await fetch(`${base}/config/runtime.json`)).json()).toEqual({ environment: 'local' })
  })

  it('for developing sends the settings alone', async () => {
    const server = await createServer({ ...app(), optimizeDeps: { noDiscovery: true } })
    close.push(() => server.close())
    await server.listen()
    const answer = await fetch(`${addressOf(server.httpServer)}/config/runtime.json`)
    expect(answer.headers.get('content-security-policy')).toBeNull()
    expect(await answer.json()).toEqual({ environment: 'local' })
  })

  it('go without it when there is no image', () => {
    const { apply } = webImage(join(tmpdir(), 'there-is-no-such-folder'))
    expect(typeof apply === 'function' && apply({}, { command: 'serve', mode: 'test' })).toBe(false)
  })
})
