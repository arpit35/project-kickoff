import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import { describe, expect, it } from 'vitest'

import {
  imageVersion,
  inContainer,
  packageFolders,
  runArguments,
  versionProblem,
  workersFor,
} from '../../scripts/lib/playwright-image'

const digest = `sha256:${'a'.repeat(64)}`
const dockerfile = `# A line about it\nFROM mcr.microsoft.com/playwright:v1.2.3-noble@${digest}\nRUN true\n`

describe('the image and the package', () => {
  it('are one version', () => {
    expect(versionProblem(dockerfile, '1.2.3')).toBeNull()
    expect(versionProblem(dockerfile, '1.3.0')).toMatch(/has 1\.2\.3, and package\.json installs .* 1\.3\.0/)
  })

  it('need a digest, or the same name is another image next month', () => {
    expect(versionProblem(dockerfile.replace(`@${digest}`, ''), '1.2.3')).toMatch(/names no Playwright image/)
  })

  it('and the shipped Dockerfile can be read', () => {
    const shipped = readFileSync(resolve(import.meta.dirname, '../../playwright.Dockerfile'), 'utf8')
    expect(imageVersion(shipped)).toMatch(/^\d+\.\d+\.\d+$/)
  })
})

describe('a path of this computer', () => {
  it('is the one of the container, wherever it stands', () => {
    expect(inContainer('--output=C:/Code/shop/research/x', 'c:\\code\\shop', true)).toBe('--output=/work/research/x')
    expect(inContainer('e2e\\shop.visual.spec.ts', 'c:\\code\\shop', true)).toBe('e2e\\shop.visual.spec.ts')
    expect(inContainer('/srv/a/shop', '/srv/a/shop', false)).toBe('/work')
    expect(inContainer('/srv/a/shop-old/x', '/srv/a/shop', false)).toBe('/srv/a/shop-old/x')
  })
})

describe('the run', () => {
  it('takes no more tests at once than the memory carries, and at least one', () => {
    expect([workersFor(6, 32), workersFor(6, 4), workersFor(2, 8)]).toEqual([4, 2, 1])
  })

  it('has no swap, packages of its own, and the words at the end', () => {
    const run = runArguments({
      ...{ image: 'shop-playwright', name: 'shop-a', root: '/srv/a/shop', memoryGb: 6 },
      folders: ['node_modules', 'frontend/node_modules'],
      env: { PLAYWRIGHT_JUNIT_OUTPUT_FILE: '/srv/a/shop/research/x.xml' },
      words: ['test', '--workers=4'],
    })
    expect(run.join(' ')).toContain('--memory 6g --memory-swap 6g --volume /srv/a/shop:/work')
    expect(run.join(' ')).toContain('--volume /work/node_modules --volume /work/frontend/node_modules --workdir')
    expect(run).toContain('PLAYWRIGHT_JUNIT_OUTPUT_FILE=/work/research/x.xml')
    expect(run.slice(-3)).toEqual(['playwright', 'test', '--workers=4'])
  })

  it('leaves no folder of the computer to an installation for Linux, also when one workspace holds the repository', () => {
    const manifests = ['frontend/package.json', 'packages/tokens/package.json']
    expect(packageFolders(false, manifests)).toEqual(['frontend/node_modules'])
    expect(packageFolders(true, manifests)).toEqual([
      'node_modules',
      'frontend/node_modules',
      'packages/tokens/node_modules',
    ])
  })

  it('writes as the person on Linux, and as the ordinary user of the image elsewhere', () => {
    const some = {
      image: 'shop-playwright',
      name: 'shop-a',
      root: '/srv/a/shop',
      memoryGb: 6,
      folders: [],
      env: {},
      words: ['test'],
    }
    expect(runArguments({ ...some, user: '1000:1000' }).join(' ')).toContain('--name shop-a --user 1000:1000 ')
    expect(runArguments(some)).not.toContain('--user')
    const shipped = readFileSync(resolve(import.meta.dirname, '../../playwright.Dockerfile'), 'utf8')
    expect(shipped.trim().split('\n').at(-1)).toBe('USER pwuser')
  })
})
