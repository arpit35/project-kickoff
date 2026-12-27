// Builds the app and serves it for one run of the browser tests: `node scripts/serve-e2e.ts <port>`. playwright.config.ts
// starts it, never the dev server, because people get the built app: another bundle, other stylesheets, other timing.
//
// Each run has a folder of its own. In `dist/` a second build would empty the folder while the tests of the first one
// still load pages from it, and they would fail by the dozen for no reason that anybody could see.
//
// Expects the package vite, and in vite.config.ts what the web image does, for the preview server too: the security
// headers and /config/runtime.json. Otherwise a policy that breaks the app shows only in the container.
import { existsSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

import { build, preview } from 'vite'

import { APP_ROOT } from './lib/app-root.ts'

const folders = join(APP_ROOT, 'node_modules', '.cache', 'e2e')

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // A program of somebody else runs too.
    return error instanceof Error && 'code' in error && error.code === 'EPERM'
  }
}

// Playwright ends this program by force, so no run can remove its own folder. The next one does it.
for (const name of existsSync(folders) ? readdirSync(folders) : [])
  if (!isAlive(Number(name))) rmSync(join(folders, name), { recursive: true, force: true, maxRetries: 5 })

const outDir = join(folders, String(process.pid))
await build({ root: APP_ROOT, logLevel: 'warn', build: { outDir, emptyOutDir: true } })
// The address by number: `localhost` can be ::1 on Windows, and Playwright looks at 127.0.0.1.
await preview({
  root: APP_ROOT,
  build: { outDir },
  preview: { host: '127.0.0.1', port: Number(process.argv[2]), strictPort: true },
})
