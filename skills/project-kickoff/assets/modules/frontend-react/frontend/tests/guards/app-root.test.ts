// A build that starts in a folder with another spelling holds React twice and shows a blank page. See the head of
// scripts/lib/app-root.ts.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, describe, expect, it } from 'vitest'

import { APP_ROOT, onDisk } from '../../scripts/lib/app-root'
import app from '../../vite.config'

describe('the folder that the bundler starts in', () => {
  const place = onDisk(mkdtempSync(join(tmpdir(), 'app-root-')))
  afterAll(() => {
    rmSync(place, { recursive: true, force: true })
  })

  it('is the one in vite.config.ts', () => {
    expect(app.root, "vite.config.ts needs `root: APP_ROOT` from './scripts/lib/app-root.ts'").toBe(APP_ROOT)
  })

  it('has one name, whatever way leads to it', () => {
    mkdirSync(join(place, 'app'))
    symlinkSync(join(place, 'app'), join(place, 'way'), 'junction')
    expect(onDisk(join(place, 'way'))).toBe(join(place, 'app'))
  })

  it.runIf(process.platform === 'win32')('has one letter for its drive (only Windows has drives)', () => {
    expect(onDisk(APP_ROOT.replace(/^[A-Z]/, (letter) => letter.toLowerCase()))).toBe(APP_ROOT)
  })
})
