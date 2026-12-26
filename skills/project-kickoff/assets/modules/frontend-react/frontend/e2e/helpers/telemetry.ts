import type { Page } from '@playwright/test'

// What the app really sends about its users: the body of every request to the address that telemetry goes to. A masking rule
// that is only read can be wrong. Here a test types words into the app that exist nowhere else, does what a user does,
// and then looks for them in what left the browser:
//
//   const sent = await captureTelemetry(page, '/telemetry')    // before the page opens
//   …type "Zanzibar quarterly" into the name of an item, search for it, make the page throw an error…
//   await expect.poll(() => sent.length).toBeGreaterThan(0)
//   expect(leaksIn(sent, ['Zanzibar quarterly'])).toEqual([])

/** Answers the telemetry of the page itself, so that nothing goes out, and keeps each body. */
export async function captureTelemetry(page: Page, address: string): Promise<string[]> {
  const sent: string[] = []
  await page.route(
    (url) => url.href.startsWith(new URL(address, url).href),
    async (route) => {
      sent.push(route.request().postData() ?? '')
      await route.fulfill({ status: 202, contentType: 'application/json', body: '{}' })
    },
  )
  return sent
}

const textsIn = (value: unknown): string[] => {
  if (typeof value === 'string') return [value]
  if (typeof value !== 'object' || value === null) return []
  return Object.entries(value).flatMap(([key, inner]) => [key, ...textsIn(inner)])
}
const bodyOf = (body: string): unknown => {
  try {
    return JSON.parse(body)
  } catch {
    return body
  }
}
// An address in the text writes a space as %20 or +.
const plain = (text: string) =>
  text
    .replace(/%[0-9a-f]{2}|\+/gi, ' ')
    .replace(/\s+/g, ' ')
    .toLowerCase()

/** The words of a person that are in what was sent, each with the text round it. */
export function leaksIn(sent: readonly string[], words: readonly string[]): string[] {
  const texts = sent.flatMap((body) => textsIn(bodyOf(body)))
  return words.flatMap((word) =>
    texts.filter((text) => plain(text).includes(plain(word))).map((text) => `"${word}" is in "${text.slice(0, 120)}"`),
  )
}
