// For the tests of this folder: a file of the module as a project gets it.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { ROOT } from './init-env.mjs'

/**
 * The text of a file, by its path from the root. At the source of the templates it ends in .tmpl and has marks around
 * what only some projects get; they go, so the same test runs in both places on the file with everything in it.
 */
export function shipped(path) {
  const file = join(ROOT, path)
  if (existsSync(file)) return readFileSync(file, 'utf8')
  return readFileSync(`${file}.tmpl`, 'utf8').replace(/^\s*<!-- (only: .*|\/only) -->\r?\n/gm, '')
}
