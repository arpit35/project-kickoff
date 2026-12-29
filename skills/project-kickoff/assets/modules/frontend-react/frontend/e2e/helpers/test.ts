import { type BrowserContext, expect, type Page, type Request, test as base } from '@playwright/test'

import { BROWSER } from '../../limits'
import { ALSO_ALLOWED, API_URL, callProblem, readOperations } from './api-guard'
import { noteWebKit } from './webkit-leftovers'

// Every browser test takes `test` and `expect` from here, never from @playwright/test
// (tests/guards/e2e-fixture.test.ts). Then it also fails on what a person does not see at once:
//
// - something that the Content Security Policy refused. Mend the code, do not open the policy. It needs a server that
//   sends the headers of the web image; security-headers.spec.ts says when it does not;
// - an error that nobody caught;
// - a call that the API's own document does not have (api-guard.ts).
//
// A test that provokes one of them says so: `await faults.expected(/script-src-elem refused inline/)`.

export type Faults = {
  /** Waits for a fault that this test provokes, and lets every one like it pass. */
  expected: (pattern: RegExp) => Promise<void>
}

/**
 * What the app keeps in localStorage for somebody who has been here before: the tour seen, the tips off, the consent notice
 * answered. Each test starts as this person. Otherwise the first tour stands in the way of all older tests at once.
 */
const RETURNING_VISITOR: Readonly<Record<string, string>> = {}

const REPORT = '__reportPolicyViolation'
const operations = readOperations()

// On Windows a helper process of WebKit can hold a finished run open for hours.
noteWebKit()

const beHereAgain = (context: BrowserContext) =>
  context.addInitScript((kept) => {
    try {
      for (const [key, value] of Object.entries(kept))
        if (localStorage.getItem(key) === null) localStorage.setItem(key, value)
    } catch {
      // A blank page has no storage, and a test can block it.
    }
  }, RETURNING_VISITOR)

/** A binding and an init script do not belong to the page, so its policy cannot stop them, and they come before it. */
const hearPolicy = (context: BrowserContext, tell: (fault: string) => void) => [
  context.exposeBinding(REPORT, (_source, fault: unknown) => tell(String(fault))),
  context.addInitScript((name) => {
    document.addEventListener('securitypolicyviolation', (event) => {
      const { effectiveDirective, blockedURI, sourceFile, lineNumber } = event
      const report: unknown = Reflect.get(window, name)
      if (typeof report === 'function')
        report(`${effectiveDirective} refused ${blockedURI} (${sourceFile || document.URL}, line ${lineNumber})`)
    })
  }, REPORT),
]

type Fixtures = {
  /** `test.use({ firstVisit: true })` for a test about the first visit, the tips or the consent notice. */
  firstVisit: boolean
  faults: Faults
}

export const test = base.extend<Fixtures, { awake: undefined }>({
  /**
   * The browser has opened a page before the first test of a worker begins. In a fresh container all of it has still to be
   * read from the disk: WebKit once needed 25 seconds for that, and they were missing in the first tests.
   */
  awake: [
    async ({ browser }, provide) => {
      const page = await browser.newPage()
      await page.close()
      await provide(undefined)
    },
    { scope: 'worker', auto: true, timeout: BROWSER.test },
  ],
  firstVisit: [false, { option: true }],
  faults: [
    async ({ browser, context, baseURL, javaScriptEnabled, firstVisit }, provide, info) => {
      const seen: string[] = []
      const lost: string[] = []
      const allowed: RegExp[] = []
      const judge = (method: string, url: string, type: string) => {
        if (operations === null || baseURL === undefined || !/^(https?|wss?):/.test(url)) return
        const served = { page: baseURL, api: API_URL, operations, allowed: ALSO_ALLOWED }
        const problem = callProblem({ method, url, type }, served)
        if (problem !== null) seen.push(problem)
      }
      const onPage = (page: Page) => page.on('websocket', (socket) => judge('GET', socket.url(), 'websocket'))
      const onLost = (request: Request) =>
        lost.push(`${request.method()} ${request.url()} ${request.failure()?.errorText ?? ''}`)
      const prepare = async (opened: BrowserContext) => {
        opened.on('weberror', (problem) => seen.push(`an error that nobody caught: ${String(problem.error())}`))
        opened.on('request', (request) => judge(request.method(), request.url(), request.resourceType()))
        opened.on('requestfailed', onLost)
        opened.on('page', onPage)
        // All at once: the test goes on with a context of its own, and its first page must not come before them.
        await Promise.all([
          ...hearPolicy(opened, (fault) => seen.push(fault)),
          ...(firstVisit ? [] : [beHereAgain(opened)]),
        ])
      }
      // A test with two people opens a second context itself. That one is prepared like the first.
      const prepareToo = (opened: BrowserContext) => void prepare(opened).catch(() => undefined)
      browser.on('context', prepareToo)
      await prepare(context)
      if (operations === null) {
        const description = 'the calls to the API: there is no OpenAPI document yet'
        info.annotations.push({ type: 'not checked', description })
      }

      await provide({
        expected: async (pattern) => {
          const message = `a fault like ${pattern} was expected`
          await expect.poll(() => seen.some((fault) => pattern.test(fault)), { message }).toBe(true)
          allowed.push(pattern)
        },
      })

      browser.off('context', prepareToo)
      // A violation is told in the page's next turn, so each page gets one more. Without JavaScript it would never come.
      const turn = (page: Page) => page.evaluate(() => new Promise((done) => setTimeout(done, 0))).catch(() => null)
      if (javaScriptEnabled !== false) await Promise.all(context.pages().map(turn))
      if (info.status !== info.expectedStatus && lost.length > 0)
        await info.attach('requests that failed', { body: lost.slice(0, 200).join('\n'), contentType: 'text/plain' })
      expect(
        seen.filter((fault) => !allowed.some((pattern) => pattern.test(fault))),
        'The page did something that nobody sees on it. e2e/README.md says what to do.',
      ).toEqual([])
    },
    { auto: true },
  ],
})

export { expect }
