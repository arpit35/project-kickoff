import type { Page } from '@playwright/test'

import { expectAccessible } from './helpers/axe'
import { movingOn, walkFaults, walkWithTab } from './helpers/keyboard'
import { doubleText, layoutFaults, type LayoutOptions } from './helpers/layout'
import { type Rule, RULES } from './helpers/layout-rules'
import { expect, test } from './helpers/test'

// A check that sees nothing is green for ever. So the checks of this folder are tried on small pages here: each fault that
// they are for, planted once, and a page with everything that looks like a fault and is none. Whoever changes a check
// adds the case that made the change necessary.

test.use({ viewport: { width: 1000, height: 700 } })

const show = (page: Page, body: string) =>
  page.setContent(`<!doctype html><html lang="en"><head><title>Planted</title>
    <meta name="viewport" content="width=device-width">
    <style>
      body { margin: 1rem; font: 1rem/1.5 sans-serif }
      button, .link { font: inherit; min-width: 44px; min-height: 44px; margin: 6px }
      .link { display: inline-block }
      :focus-visible { outline: 2px solid black; outline-offset: 2px }
      .only-read { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; white-space: nowrap }
      .short { overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
      .over { position: absolute; inset: 0 }
      @keyframes turn { to { rotate: 1turn } }
    </style></head><body>${body}</body></html>`)

const layout = async (page: Page, options: LayoutOptions = {}) =>
  layoutFaults(page, { touch: false, exceptions: [], ...options })

const LONG = 'A sentence that is a good deal longer than the place it was given'

/** Each of these was once called a fault, on a page that had none. */
const CLEAN = `
  <a href="#main" class="link" style="position: absolute; left: -999px">A skip link, outside until it has the focus</a>
  <header style="position: sticky; top: 0; background: white; z-index: 1"><button>Menu</button></header>
  <main id="main">
    <h1 style="font-size: 2.5rem; line-height: 1; overflow: hidden">Tight lines, jagged</h1>
    <button><svg width="16" height="16"></svg><span class="only-read">A name for a screen reader</span></button>
    <span style="display: inline-block; animation: turn 1s linear infinite">◌</span>
    <pre tabindex="0" style="width: 200px; overflow-x: auto">${LONG}, in a part that scrolls</pre>
    <p style="width: 260px">Words before <a href="#main">a link that is so long that it has to wrap</a> and words behind it.</p>
    <input type="checkbox" id="box" class="only-read">
    <label for="box" style="display: inline-block; padding: 10px; border: 1px solid">Drawn by its label</label>
    <p class="short" style="width: 150px" title="${LONG}">${LONG}</p>
    <p><span class="short">On an inline element these styles do nothing</span></p>
    <div style="position: relative; width: 240px">
      <input aria-label="Search" style="box-sizing: border-box; width: 240px; height: 52px; padding-right: 60px">
      <button aria-label="Clear" style="position: absolute; right: 4px; top: 4px; margin: 0">×</button>
    </div>
    <div style="display: flex"><button style="margin: 0">Side</button><button style="margin: 0">by side</button></div>
    <button style="border-radius: 99px; width: 160px">Round corners</button>
    <div inert><button style="min-width: 0; min-height: 0; width: 8px; height: 8px"></button></div>
    <div style="height: 0; overflow: hidden"><p>In a panel that is closed</p></div>
    <div style="width: 120px; overflow: hidden; white-space: nowrap"><p style="width: 120px; display: inline-block">First slide</p
      ><p style="width: 120px; display: inline-block">Next slide</p></div>
    <div role="tablist">
      <button role="tab" aria-selected="true">One</button>
      <button role="tab" aria-selected="false" onfocus="document.querySelector('#panel').remove()">Two</button>
    </div>
    <div id="panel"><button>In the first panel</button></div>
    <div style="overflow: hidden; height: 80px">
      <button style="margin: 0" onfocus="requestAnimationFrame(() => { this.style.translate = '9px 9px' })">Comes into view</button>
    </div>
    <div style="position: relative; height: 200px">
      <button>Half under the menu</button>
      <div role="menu" style="position: absolute; left: 60px; top: 0; background: white; border: 1px solid">
        <button role="menuitem">Rename</button><button role="menuitem">Remove</button>
      </div>
    </div>
  </main>`

test('a page without a fault has none, whatever it looks like', async ({ page }) => {
  await show(page, CLEAN)
  const { faults, controls, rings } = await layout(page, { touch: true })
  expect(faults).toEqual([])
  expect(controls).toBeGreaterThan(12)
  expect(rings).toBeGreaterThan(12)
  await expect(page.locator('#panel'), 'a tab that opens its panel on focus was left alone').toBeVisible()
})

// On a busy computer the next frame can take a second. The control has not moved until then, and is not in its place yet.
test('a page that answers the focus late has no fault either', async ({ page }) => {
  await show(page, CLEAN)
  await page.evaluate(() => {
    const draw = window.requestAnimationFrame.bind(window)
    // eslint-disable-next-line no-restricted-syntax -- the late frame that this test is about
    window.requestAnimationFrame = (then) => window.setTimeout(() => draw(then), 150)
  })
  expect((await layout(page, { touch: true })).faults).toEqual([])
})

type Plant = [name: string, rule: Rule, body: string, says: RegExp, options?: LayoutOptions]
const PLANTS: Plant[] = [
  [
    'a line that is cut',
    'text-cut',
    `<p style="width: 120px; overflow: hidden; white-space: nowrap">${LONG}</p>`,
    /at the side, by p/,
  ],
  [
    'lines cut below',
    'text-cut',
    `<p style="width: 120px; height: 36px; overflow: hidden">${LONG}</p>`,
    /above or below, by p/,
  ],
  ['a text that nothing gives whole', 'text-cut', `<p class="short" style="width: 120px">${LONG}</p>`, /ends in "…"/],
  [
    'words that leave their button',
    'text-cut',
    '<button style="width: 60px; white-space: nowrap">Save all changes</button>',
    /runs out of button "Save all changes"/,
  ],
  [
    'words outside a page that hides what is too wide',
    'text-cut',
    `<style>body { overflow-x: hidden }</style><p style="white-space: nowrap">${`${LONG} `.repeat(4)}</p>`,
    /by the window/,
  ],
  [
    'something painted over a control',
    'covered',
    '<div style="position: relative"><button>Save</button><div class="over" style="background: silver; width: 30px"></div></div>',
    /lies under div/,
  ],
  [
    'something that nobody sees over a whole control',
    'covered',
    '<div style="position: relative"><button>Save</button><div class="over"></div></div>',
    /lies under div/,
  ],
  [
    'a pseudo-element over a whole control',
    'covered',
    '<style>.card::after { content: ""; position: absolute; inset: 0 }</style><div class="card" style="position: relative"><button>Save</button></div>',
    /lies under something of div/,
  ],
  [
    'a control that Tab reaches and nobody can see',
    'covered',
    '<div style="position: relative; overflow: hidden; width: 100px; height: 60px"><button style="position: absolute; left: 200px">Gone</button></div>',
    /can take the focus, but div .* hides all of it/,
  ],
  [
    'two controls, one over the other',
    'overlap',
    '<button style="width: 80px">One</button><button style="width: 80px; margin-left: -30px; position: relative">Two</button>',
    /button "One" lies under button "Two"/,
  ],
  [
    'a page one pixel too wide',
    'sideways-scroll',
    '<p style="width: calc(100% + 1rem + 1px)">Wide</p>',
    /p "Wide" makes the page scroll 1 px sideways/,
  ],
  [
    'a button too small for a mouse',
    'target-size',
    '<button aria-label="Close" style="min-width: 0; min-height: 0; width: 16px; height: 16px; padding: 0"></button>',
    /takes a press on 1[567] × 1[567] px, it needs 24/,
  ],
  [
    'a button too small for a finger',
    'target-size',
    '<button aria-label="Close" style="min-width: 0; min-height: 0; width: 36px; height: 36px"></button>',
    /it needs 44/,
    { touch: true },
  ],
  [
    'a ring cut off by a panel',
    'focus-ring',
    '<div style="overflow: hidden; width: 200px"><button style="margin: 0">Save</button></div>',
    /its focus ring is cut off, 4 px at the side, by div/,
  ],
  [
    'a ring that no scrolling brings into view',
    'focus-ring',
    '<div style="overflow: auto; width: 200px; height: 90px"><button style="margin: 0">Save</button></div>',
    /its focus ring is cut off/,
  ],
]

test('every rule has a planted fault', () => {
  expect(new Set(PLANTS.map(([, rule]) => rule))).toEqual(new Set(RULES))
})

for (const [name, rule, body, says, options] of PLANTS)
  test(`the layout check sees ${name}`, async ({ page }) => {
    await show(page, body)
    const { faults } = await layout(page, options)
    expect(faults).toHaveLength(1)
    expect(faults[0]).toMatch(new RegExp(`^${rule}: `))
    expect(faults[0]).toMatch(says)
  })

test('a ring is seen as the keyboard draws it, also when a mouse was used before', async ({ page }) => {
  await show(
    page,
    '<button>First</button><div style="overflow: hidden; width: 200px"><button style="margin: 0">Save</button></div>',
  )
  await page.getByRole('button', { name: 'First' }).click()
  const { faults, rings } = await layout(page)
  expect(rings).toBe(2)
  expect(faults).toEqual([expect.stringMatching(/^focus-ring: button "Save"/)])
})

test('only the open dialog is measured, not the page behind it', async ({ page }) => {
  await show(
    page,
    `<p style="width: 120px; overflow: hidden; white-space: nowrap">${LONG}</p>
     <dialog><p>Delete it?</p><button>Delete</button></dialog><script>document.querySelector('dialog').showModal()</script>`,
  )
  const { faults, controls } = await layout(page)
  expect(faults).toEqual([])
  expect(controls).toBe(1)
})

test('an exception lets one fault be, with a reason, and nothing else', async ({ page }) => {
  await show(
    page,
    `<p class="short" id="a" style="width: 90px">${LONG}</p><p class="short" style="width: 91px">Another long sentence</p>`,
  )
  const one = { id: 'a', rules: ['text-cut'] as const, selector: '#a', reason: 'The list beside it shows it whole.' }
  expect((await layout(page, { exceptions: [one] })).faults).toHaveLength(1)
  await expect(layout(page, { exceptions: [{ ...one, reason: 'later' }] })).rejects.toThrow(/needs a reason/)
})

test('a page on which there is nothing is no page without faults', async ({ page }) => {
  await show(page, '')
  await expect(layout(page)).rejects.toThrow(/found nothing to measure/)
})

test('text at 200% shows what was built for one size, and refuses text in pixels', async ({ page }) => {
  await show(page, '<p style="height: 24px; overflow: hidden">One line, in a box as high as one line</p>')
  expect((await layout(page)).faults).toEqual([])
  await doubleText(page)
  expect((await layout(page)).faults).toEqual([expect.stringMatching(/^text-cut: .*above or below/)])

  await show(page, '<style>body { font-size: 16px }</style><p>In pixels</p>')
  await expect(doubleText(page)).rejects.toThrow(/set font sizes in rem/)
})

test.describe('the walk with the keyboard', () => {
  const THREE = '<button>One</button><button>Two</button><button>Three</button>'
  const walk = async (page: Page, body: string, most?: number) => {
    await show(page, body)
    const walked = await walkWithTab(page, most)
    return { stops: walked.stops.length, faults: walkFaults(walked) }
  }

  test('finds nothing wrong where every control shows its focus', async ({ page }) => {
    expect(await walk(page, THREE)).toEqual({ stops: 3, faults: [] })
  })

  test('sees a control that does not show its focus', async ({ page }) => {
    const { faults } = await walk(page, `${THREE}<style>button:nth-child(2) { outline: none }</style>`)
    expect(faults).toEqual(['button "Two" looks the same with the focus and without it'])
  })

  test('sees a focus that something covers', async ({ page }) => {
    const bar = '<div style="position: fixed; inset: 0 0 auto; height: 200px; background: white"></div>'
    const { faults } = await walk(page, `<button>Under it</button>${bar}`)
    expect(faults).toEqual(['the focus is at button "Under it", under div'])
  })

  test('sees a place that the keyboard cannot leave, and a page that it cannot reach', async ({ page }) => {
    const trap = `<script>
      const [, two, three] = document.querySelectorAll('button')
      three.onkeydown = (event) => { event.preventDefault(); two.focus() }
    </script>`
    expect((await walk(page, THREE + trap, 6)).faults).toEqual([expect.stringMatching(/^Tab never comes round/)])
    expect((await walk(page, '<p>Only words</p>')).faults).toEqual(['Tab reaches nothing on this page'])
  })

  test('sees a ring that forced colours take away', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' })
    const ring = 'button:focus-visible { outline: none; box-shadow: 0 0 0 3px black }'
    const { faults } = await walk(page, `<style>${ring}</style><button>One</button>`)
    const isForced = await page.evaluate(() => matchMedia('(forced-colors: active)').matches)
    expect(faults).toHaveLength(isForced ? 1 : 0)
  })
})

test('what moves is seen', async ({ page }) => {
  await show(page, '<p style="animation: turn 1s linear infinite">Round and round</p><p>Still</p>')
  expect(await movingOn(page)).toEqual(['turn on p "Round and round"'])
})

test('axe is asked', async ({ page }) => {
  await show(page, '<main><h1>A picture</h1><img src="data:," width="9" height="9"></main>')
  await expect(expectAccessible(page)).rejects.toThrow(/image-alt/)
})

test.describe('the fixture', () => {
  test('hears an error that nobody caught', async ({ page, faults }) => {
    await show(page, `<script>setTimeout(() => { throw new Error('planted') })</script>`)
    await faults.expected(/nobody caught: .*planted/)
  })

  test('fails a test in which nobody expected it', async ({ page }) => {
    test.fail()
    await show(page, `<script>throw new Error('planted')</script>`)
  })
})
