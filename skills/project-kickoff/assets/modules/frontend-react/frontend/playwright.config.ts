// The browser tests in e2e/. The projects are each browser at each size of `plan.testMatrix` in
// research/delivery/delivery.config.json, named <browser>-<size> (e2e/helpers/matrix.ts), and there is no other list.
//
//   pnpm test:e2e                                      chromium-desktop alone
//   pnpm test:e2e --project='webkit-*'                 one browser at every size
//   E2E_BASE_URL=http://127.0.0.1:8080 pnpm test:e2e   the same tests against a server that runs already: the image, the
//                                                      local stack, a released address
//   pnpm test:visual                                   the pictures, in one pinned Linux (scripts/playwright-docker.ts)
//
// Expects the package @playwright/test, "type": "module" and the script "test:e2e": "playwright test" in package.json.
import { availableParallelism } from 'node:os'
import { join } from 'node:path'

import { defineConfig, devices, type Project } from '@playwright/test'

import { type Browser, type Cell, EVERYDAY, projectsOf, readMatrix, type Size, testsAt } from './e2e/helpers/matrix'
import { BROWSER, PROGRAM_MS } from './limits'
import { e2ePort } from './ports'

const address = process.env.E2E_BASE_URL
const port = address ? 0 : e2ePort()
const baseURL = address ?? `http://127.0.0.1:${port}`

/** What each browser is on a desk and in a hand. Playwright knows no phone with Firefox: it gets the size and touch. */
const DEVICES = {
  chromium: { desktop: devices['Desktop Chrome'], tablet: devices['Galaxy Tab S9'], phone: devices['Pixel 10'] },
  firefox: {
    desktop: devices['Desktop Firefox'],
    tablet: devices['Desktop Firefox'],
    phone: devices['Desktop Firefox'],
  },
  webkit: { desktop: devices['Desktop Safari'], tablet: devices['iPad Pro 11'], phone: devices['iPhone 17'] },
}

/**
 * Firefox 157 writes a cache for its next start to the disk, two seconds after each start and at the lowest priority, and
 * its main thread waits for that. On Windows nothing in the browser moves for one to six seconds then, in the middle of a
 * test. Each run has a new profile, so nobody ever reads that cache. In a folder that is not there the writing ends at once.
 */
const FIREFOX = {
  launchOptions: {
    env: { ...process.env, MOZ_STARTUP_CACHE: join(import.meta.dirname, 'no-such-folder', 'startupCache') },
  },
}

const kindOf = ({ width, height, touch }: Size) =>
  !touch ? 'desktop' : Math.min(width, height) < 600 ? 'phone' : 'tablet'

/**
 * How many tests a browser takes at once. Firefox needs several times the processor of Chromium, and WebKit on Windows
 * draws without the graphics card: with more of them each test waits for its turn, and good ones run out of time.
 */
const workersOf = (browser: Browser): Pick<Project, 'workers'> => {
  if (browser === 'firefox') return { workers: 1 }
  const isSlow = browser === 'webkit' && process.platform === 'win32'
  return isSlow ? { workers: Math.max(1, Math.floor(availableParallelism() / 4)) } : {}
}

/** Fonts differ between systems, so pictures are compared in the one Linux that made them, and nowhere else. */
const filesAt = ({ tests }: Size): Pick<Project, 'testMatch' | 'testIgnore'> => {
  const pictures = '**/*.visual.spec.ts'
  if (!process.env.E2E_PICTURES) return { testIgnore: pictures }
  return tests === 'all' ? { testMatch: pictures } : { testIgnore: '**' }
}

const project = ({ name, browser, size }: Cell): Project => ({
  name,
  default: name === EVERYDAY,
  ...workersOf(browser),
  ...testsAt(size),
  ...filesAt(size),
  use: {
    ...DEVICES[browser][kindOf(size)],
    ...(browser === 'firefox' ? FIREFOX : {}),
    viewport: { width: size.width, height: size.height },
    hasTouch: size.touch,
    // One dot for one pixel, or the same page has pictures of another size on another screen.
    deviceScaleFactor: 1,
  },
})

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  // No second try: a test that passes only then has a defect, and trying again hides it.
  retries: 0,
  reporter: process.env.GITHUB_ACTIONS
    ? [['github'], ['html', { open: 'never' }], ['junit', { outputFile: 'test-results/junit.xml' }]]
    : 'list',
  timeout: BROWSER.test,
  use: {
    baseURL,
    actionTimeout: BROWSER.wait,
    navigationTimeout: BROWSER.wait,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  snapshotPathTemplate: '{testDir}/__screenshots__/{platform}/{projectName}/{testFileName}/{arg}{ext}',
  expect: {
    timeout: BROWSER.wait,
    toPass: { timeout: BROWSER.wait },
    // The same page in the same image is the same picture to the last pixel. A tolerance in percent hides a lost button.
    toHaveScreenshot: { maxDiffPixels: 0 },
  },
  projects: projectsOf(readMatrix()).map(project),
  ...(address
    ? {}
    : {
        webServer: {
          command: `node scripts/serve-e2e.ts ${port}`,
          url: baseURL,
          // A server that is there already may be an older build. To test one on purpose, set E2E_BASE_URL.
          reuseExistingServer: false,
          // It builds first. A build that fails ends at once and does not wait for this.
          timeout: PROGRAM_MS,
          stderr: 'pipe',
        },
      }),
})
