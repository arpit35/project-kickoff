// Puts the page of index.html and src/ into one file: styles, scripts and fonts inside it.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { UsageError, readText } from '../../plan/lib/cli.mjs'
import { withAccent } from './accent.mjs'

const html = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])

/** JSON that is safe inside a script element: no "</script>", no comment opener, no odd line ends. */
export const scriptJson = (value) =>
  JSON.stringify(value).replace(/[<\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)

function part(dir, name) {
  const text = readText(join(dir, name))
  if (text === null) throw new UsageError(`research/artifact/${name} is missing, and index.html names it`)
  return text.trimEnd()
}

/** The whole page, which still loads data.js and progress.js from beside it. */
export function buildPage(dir, { name, summary }) {
  const withFonts = (css) =>
    css.replace(/url\('(fonts\/[\w.-]+)'\)/g, (_, file) => `url('data:font/woff2;base64,${readFileSync(join(dir, 'src', file)).toString('base64')}')`)
  // Replacements are functions, because a "$&" in the inserted text must stay as it is.
  const page = part(dir, 'index.html')
    .replace(/<title>([^<]*)<\/title>/, (_, word) => `<title>${html(name)} ${word}</title>`)
    .replace(/(<meta\s+name="claude:search"\s+content=")[^"]*"/, (_, start) => `${start}${html(summary)}"`)
    .replace(/<link rel="stylesheet" href="(src\/[\w.-]+)" \/>/g, (_, file) => `<style>\n${withFonts(withAccent(part(dir, file)).css)}\n</style>`)
    .replace(/<script src="(src\/[\w.-]+)"><\/script>/g, (_, file) => {
      const js = part(dir, file)
      if (/<\/script/i.test(js)) throw new UsageError(`research/artifact/${file} holds "</script", which would end the script inside the page`)
      return `<script>\n${js}\n</script>`
    })
  const left = /(?:src|href)="(src\/[^"]+)"/.exec(page) ?? /url\('(fonts\/[^']+)'\)/.exec(page)
  if (left) throw new UsageError(`research/artifact/index.html: "${left[1]}" was not put into the page; write its tag like the others`)
  return `${page}\n`
}

/** The page with its data inside, and with `pictures`, when there are any: one file that opens anywhere. */
export const standalone = (page, { pictures = {}, ...scripts }) =>
  page.replace(/<script src="(data|progress)\.js"><\/script>/g, (_, name) => {
    const own = name === 'data' && Object.keys(pictures).length ? `<script>\nwindow.PICTURES = ${scriptJson(pictures)};\n</script>\n` : ''
    return `${own}<script>\n${scripts[name]}</script>`
  })
