// Which modules each file of the build holds, and who imports them, in node_modules/.vite/built-modules.json: from it the
// step `first-load` says which import made the first load grow. It is written beside the build, never into `dist/`, which
// goes to the web server. In vite.config.ts: `plugins: [builtModules(), …]`.
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

import type { Plugin } from 'vite'

export interface BuiltModules {
  /** The modules in each built file, with their length before packing. */
  files: Record<string, Record<string, number>>
  importers: Record<string, string[]>
}

/** An own module by its path from the app's folder, one of a package by the package's name. */
export function moduleName(id: string, root: string): string {
  const path = id.replace(/\?.*$/, '').replaceAll('\\', '/')
  const [, name] = /.*\/node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(path) ?? []
  return name ?? relative(root, path).replaceAll('\\', '/')
}

export function builtModules(): Plugin {
  let root = ''
  return {
    name: 'built-modules',
    apply: 'build',
    configResolved: (config) => {
      root = config.root
    },
    generateBundle(_, bundle) {
      const { files, importers }: BuiltModules = { files: {}, importers: {} }
      for (const file of Object.values(bundle)) {
        if (file.type !== 'chunk') continue
        const held: Record<string, number> = {}
        for (const [id, { renderedLength }] of Object.entries(file.modules)) {
          // What the bundler made up itself has no path, and a module without code of its own weighs nothing.
          if (id.startsWith('\0') || renderedLength === 0) continue
          const name = moduleName(id, root)
          held[name] = (held[name] ?? 0) + renderedLength
        }
        files[file.fileName] = held
      }
      for (const id of this.getModuleIds()) {
        const name = moduleName(id, root)
        const by = (this.getModuleInfo(id)?.importers ?? []).map((other) => moduleName(other, root))
        importers[name] = [...new Set([...(importers[name] ?? []), ...by])].filter((other) => other !== name)
      }
      const folder = join(root, 'node_modules/.vite')
      mkdirSync(folder, { recursive: true })
      writeFileSync(join(folder, 'built-modules.json'), JSON.stringify({ files, importers }))
    },
  }
}
