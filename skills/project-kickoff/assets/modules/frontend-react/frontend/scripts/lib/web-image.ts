// What the web image adds to the built files, for the dev and the preview server too: the settings of the environment in
// /config/runtime.json, and the security headers. It reads the image's own templates, so there is no second policy, and one
// that breaks the app fails a browser test and not the first container. In vite.config.ts: `plugins: [webImage(), …]`.
//
// The values are the ones in web.Dockerfile. A WEB_* variable in the environment or in .env.local takes their place.
// Without infra/docker/ the plugin does nothing.
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { type Connect, loadEnv, type Plugin } from 'vite'

type Values = Record<string, string | undefined>

/** The WEB_* values that a Dockerfile sets. */
export const imageValues = (dockerfile: string): Values =>
  Object.fromEntries(
    [...dockerfile.matchAll(/\b(WEB_[A-Z_]+)=(?:"([^"]*)"|(\S*))/g)].map(([, name, quoted, bare]) => [
      name,
      quoted ?? bare,
    ]),
  )

/** A template with its values, as nginx's image fills it when the container starts. */
export const filled = (template: string, values: Values) =>
  template.replace(/\$\{(WEB_[A-Z_]+)\}/g, (_, name: string) => {
    const value = values[name]
    if (value === undefined) throw new Error(`Nothing sets ${name}: give it a value in infra/docker/web.Dockerfile`)
    return value
  })

/** The headers of nginx's `add_header` lines. As there, one with an empty value is not sent. */
export const headersOf = (conf: string) =>
  [...conf.matchAll(/^\s*add_header\s+([\w-]+)\s+"([^"]*)"/gm)].flatMap(([, name = '', value = '']) =>
    value ? [{ name, value }] : [],
  )

export function webImage(images = resolve(import.meta.dirname, '../../../infra/docker')): Plugin {
  const read = (file: string) => readFileSync(resolve(images, file), 'utf8')
  let values: Values = {}
  const settings: Connect.SimpleHandleFunction = (_, answer) => {
    answer.setHeader('Content-Type', 'application/json')
    answer.setHeader('Cache-Control', 'no-store')
    answer.end(filled(read('web/templates/runtime.json.template'), values))
  }
  return {
    name: 'web-image',
    apply: (_, { command }) =>
      command === 'serve' && existsSync(resolve(images, 'web/templates/runtime.json.template')),
    configResolved({ mode, envDir, root }) {
      const own = { WEB_ENVIRONMENT: 'local', ...loadEnv(mode, envDir || root, 'WEB_') }
      values = { ...imageValues(read('web.Dockerfile')), ...own }
    },
    // Without the headers: while developing, Vite puts scripts of its own into the page, and the policy refuses them.
    configureServer({ middlewares }) {
      middlewares.use('/config/runtime.json', settings)
    },
    configurePreviewServer({ middlewares }) {
      const headers = headersOf(filled(read('web/templates/security-headers.conf.template'), values))
      // First of all, so that every answer has them, an error too.
      middlewares.use((_, answer, next) => {
        for (const { name, value } of headers) answer.setHeader(name, value)
        next()
      })
      middlewares.use('/config/runtime.json', settings)
    },
  }
}
