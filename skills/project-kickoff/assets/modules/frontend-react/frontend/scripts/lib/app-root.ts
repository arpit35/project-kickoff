// This app's folder under the one name that the disk has for it. The bundler starts here, in vite.config.ts
// (`root: APP_ROOT`, and the alias `@/` from there) and under the browser tests, never in the folder of the terminal.
//
// Windows does not mind `c:\…` where the disk says `C:\…`, and an editor's terminal often starts there. The bundler takes
// the two for two folders: React comes into the app twice, the build is green, and the page stays blank.
import { realpathSync } from 'node:fs'
import { resolve } from 'node:path'

/** A folder as the disk spells it. The plain `realpathSync` keeps the letter of the drive as it got it. */
export const onDisk = (folder: string) => realpathSync.native(folder)

export const APP_ROOT = onDisk(resolve(import.meta.dirname, '../..'))
