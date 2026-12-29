import type { Box, Control, Frame, Hit, Ring, Snapshot, Words } from './layout-rules'

// Measures a page for the layout check. It decides nothing: layout-rules.ts does. The one function here runs in the
// page, so everything it uses is inside it. Most of its conditions are there because a page with nothing wrong was
// called wrong without them; planted.spec.ts holds a page with one of each.

export type Look = {
  /** Only this part of the page, as a CSS selector. */
  within: string | null
  /** What people press or type into. */
  controls: string
  /** What opens over the page for a while. It is measured against itself, never against the page under it. */
  layers: string
  /** The size that a control needs, in CSS pixels. */
  size: number
  exceptions: { id: string; selector: string }[]
  /** Measures the focus rings and nothing else: all of them, or these, after the page has answered the focus. */
  rings: 'none' | 'all' | number[]
}

export async function lookAtPage(look: Look): Promise<Snapshot> {
  const root = look.within === null ? document.body : document.querySelector(look.within)
  if (root === null) throw new Error(`nothing on the page matches ${look.within}`)
  const page = document.documentElement
  const nobody = { name: 'the page', excused: [] as string[] }
  const px = (value: string) => Number.parseFloat(value) || 0

  // --- What shows, and what a person would call it ---

  const isClipped = (overflow: string) => overflow === 'hidden' || overflow === 'clip'
  const isScrolled = (overflow: string) => overflow === 'auto' || overflow === 'scroll'

  /** Drawn for people: not hidden, not behind a dialog, not for a screen reader alone, not parked outside the page. */
  const modal = [...document.querySelectorAll('dialog:modal')].at(-1)
  const isShown = (el: Element): boolean => {
    if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false
    // The page behind an open dialog. A browser's own dialog leaves no mark on it, a library's leaves one of these.
    if (modal?.contains(el) === false || el.closest('[inert], [aria-hidden="true"]') !== null) return false
    const { right, bottom } = el.getBoundingClientRect()
    if (right + scrollX <= 0 || bottom + scrollY <= 0) return false // a skip link, before it has the focus
    for (let at: Element | null = el; at !== null; at = at.parentElement) {
      const { clip, clipPath, overflowX, overflowY } = getComputedStyle(at)
      if (clipPath === 'inset(50%)' || clip === 'rect(0px, 0px, 0px, 0px)') return false
      const { width, height } = at.getBoundingClientRect()
      // A label for a screen reader is one pixel large. A closed panel has no height.
      if ((isClipped(overflowX) && width <= 1) || (isClipped(overflowY) && height <= 1)) return false
    }
    return true
  }

  const nameOf = (el: Element): string => {
    const role = el.getAttribute('role')
    const kind = `${el.tagName.toLowerCase()}${role === null ? '' : `[${role}]`}`
    const label = el instanceof HTMLInputElement ? el.labels?.[0]?.textContent : null
    const [said] = [el.getAttribute('aria-label'), label, el.textContent, el.getAttribute('placeholder')].flatMap(
      (one) => one?.replace(/\s+/g, ' ').trim() || [],
    )
    if (said !== undefined) return `${kind} "${said.length > 40 ? `${said.slice(0, 40)}…` : said}"`
    return el.id === '' ? kind : `${kind}#${el.id}`
  }
  const excusedOf = (el: Element) =>
    look.exceptions.filter(({ selector }) => el.closest(selector) !== null).map(({ id }) => id)

  // --- What cuts it off ---

  /** Whether an element holds even what is positioned: Tailwind moves things with `translate`, not with `transform`. */
  const isHolder = (style: CSSStyleDeclaration) =>
    ['transform', 'translate', 'scale', 'rotate', 'filter', 'backdrop-filter', 'perspective'].some(
      (name) => !['', 'none'].includes(style.getPropertyValue(name)),
    ) || /paint|layout|strict|content/.test(style.contain)

  /** The elements that cut or scroll an element, nearest first, as far as its position lets them. */
  const holdersOf = (el: Element, from: Element | null): Element[] => {
    const found: Element[] = []
    let { position } = getComputedStyle(el)
    for (let at = from; at !== null && at !== document.body; at = at.parentElement) {
      const style = getComputedStyle(at)
      if (at !== el && !isHolder(style)) {
        if (position === 'fixed') continue
        if (position === 'absolute' && style.position === 'static') continue
      }
      if (at !== el) position = style.position
      // `overflow` does nothing to an inline element, although its style says "hidden".
      if (style.display === 'inline') continue
      if (style.overflowX !== 'visible' || style.overflowY !== 'visible') found.push(at)
    }
    return found
  }
  const isFixed = (el: Element): boolean => {
    for (let at: Element | null = el; at !== null; at = at.parentElement)
      if (getComputedStyle(at).position === 'fixed') return true
    return false
  }
  const way = (overflow: string): Frame['x'] => (isClipped(overflow) ? 'cut' : isScrolled(overflow) ? 'scroll' : 'open')

  const frameOf = (at: Element): Frame => {
    const style = getComputedStyle(at)
    const rect = at.getBoundingClientRect()
    const [x, y] = [way(style.overflowX), way(style.overflowY)]
    const margin = style.overflowX === 'clip' ? px(style.overflowClipMargin) : 0
    /** Where it begins and ends in one direction. */
    const ends = (kind: Frame['x'], start: number, shown: number, scrolled: number, whole: number) => {
      if (kind === 'open') return [-Infinity, Infinity] as const
      return kind === 'cut'
        ? ([start - margin, start + shown + margin] as const)
        : ([start - scrolled, start - scrolled + whole] as const)
    }
    const [left, right] = ends(x, rect.left + at.clientLeft, at.clientWidth, at.scrollLeft, at.scrollWidth)
    const [top, bottom] = ends(y, rect.top + at.clientTop, at.clientHeight, at.scrollTop, at.scrollHeight)
    const isShort = style.textOverflow === 'ellipsis' || !['', 'none'].includes(style.webkitLineClamp)
    return { name: nameOf(at), x, y, box: { left, top, right, bottom }, isShort }
  }
  /** The window. Nobody can scroll to what is fixed, nor in a page that hides its own overflow. */
  const windowFrame = (el: Element): Frame => {
    const isStuck = isFixed(el)
    const roots = [page, document.body].map((at) => getComputedStyle(at))
    const isShutAcross = isStuck || roots.some((style) => isClipped(style.overflowX))
    const isShutDown = isStuck || roots.some((style) => isClipped(style.overflowY))
    const [left, right] = isShutAcross ? [0, page.clientWidth] : [-Infinity, Infinity]
    const [top, bottom] = isShutDown ? [0, page.clientHeight] : [-Infinity, Infinity]
    const [x, y] = [isShutAcross, isShutDown].map((isShut): Frame['x'] => (isShut ? 'cut' : 'scroll')) as [
      Frame['x'],
      Frame['y'],
    ]
    return { name: 'the window', x, y, box: { left, top, right, bottom }, isShort: false }
  }

  const boxOf = ({ left, top, right, bottom }: DOMRect): Box => ({ left, top, right, bottom })
  const isPainted = (el: Element): boolean => {
    const style = getComputedStyle(el)
    const alpha = (colour: string) => Number(/(?:^rgba\(.*,|\/)\s*([\d.]+)\)$/.exec(colour)?.[1] ?? 1)
    const hasLine = (['Top', 'Right', 'Bottom', 'Left'] as const).every(
      (side) => px(style[`border${side}Width`]) > 0 && alpha(style[`border${side}Color`]) > 0.05,
    )
    return hasLine || alpha(style.backgroundColor) > 0.05 || style.backgroundImage !== 'none'
  }

  // --- The words, as wide as they are drawn ---

  const isWhole = (el: Element, text: string): boolean => {
    let at: Element | null = el
    for (let level = 0; at !== null && level < 6; level += 1, at = at.parentElement) {
      if (at.matches('[data-slot="tooltip-trigger"]')) return true
      const said = [at.getAttribute('title'), at.getAttribute('aria-label')]
      if (said.some((one) => one?.replace(/\s+/g, ' ').includes(text))) return true
    }
    return false
  }
  const groundOf = (el: Element): Words['ground'] => {
    for (let at: Element | null = el; at !== null && at !== document.body; at = at.parentElement) {
      const { display, position, overflowX, overflowY } = getComputedStyle(at)
      const [x, y] = [isScrolled(overflowX), isScrolled(overflowY)]
      if (isPainted(at) || (at.matches(look.controls) && display !== 'inline')) {
        const { left, top, right, bottom } = at.getBoundingClientRect()
        // What scrolls holds more than its box shows.
        const across = x ? { left: -Infinity, right: Infinity } : { left, right }
        return { name: nameOf(at), box: { ...across, ...(y ? { top: -Infinity, bottom: Infinity } : { top, bottom }) } }
      }
      if (x || y || position === 'absolute' || position === 'fixed') return null
    }
    return null
  }
  const wordsIn = (part: Element): Words[] => {
    const found: Words[] = []
    const texts = document.createTreeWalker(part, NodeFilter.SHOW_TEXT)
    while (texts.nextNode()) {
      const node = texts.currentNode
      const el = node.parentElement
      const text = (node.nodeValue ?? '').replace(/\s+/g, ' ').trim()
      if (el === null || text === '' || el.closest('svg, script, style, noscript, option, textarea') !== null) continue
      if (!isShown(el)) continue
      const range = document.createRange()
      range.selectNodeContents(node)
      const line = px(getComputedStyle(el).lineHeight)
      const lines = [...range.getClientRects()].flatMap((rect) => {
        if (rect.width < 0.5 || rect.height < 0.5) return []
        // The box of a letter is taller than a line that is set tight. What people see is the line.
        const spare = line === 0 ? 0 : Math.max(0, rect.height - line) / 2
        return [{ ...boxOf(rect), top: rect.top + spare, bottom: rect.bottom - spare }]
      })
      if (lines.length === 0) continue
      const most = (side: keyof Box, pick: (...values: number[]) => number) => pick(...lines.map((one) => one[side]))
      found.push({
        name: `${el.tagName.toLowerCase()} "${text.slice(0, 40)}"`,
        excused: excusedOf(el),
        box: {
          left: most('left', Math.min),
          top: most('top', Math.min),
          right: most('right', Math.max),
          bottom: most('bottom', Math.max),
        },
        frames: [...holdersOf(el, el).map(frameOf), windowFrame(el)],
        isWhole: isWhole(el, text),
        ground: groundOf(el),
      })
    }
    return found
  }

  // --- The controls: what answers a press on them ---

  /** What people see of a control: itself, or the label of a native one that is drawn by its label. */
  const drawnOf = (control: Element): Element | null => {
    if (isShown(control)) return control
    const labels = control instanceof HTMLInputElement ? [...(control.labels ?? [])] : []
    return labels.find(isShown) ?? null
  }
  /** The control that a press on an element reaches. The words of a label belong to its control. */
  const controlAt = (el: Element): Element | null => el.closest(look.controls) ?? el.closest('label')?.control ?? null
  const layerOf = (el: Element) => el.closest(look.layers)

  /** A link with other words of its own line beside it. */
  const isInSentence = (el: Element): boolean => {
    if (!el.matches('a, [role="link"]') || getComputedStyle(el).display !== 'inline') return false
    let line = el.parentElement
    while (line !== null && getComputedStyle(line).display === 'inline') line = line.parentElement
    return (line?.textContent ?? '').trim().length > el.textContent.trim().length
  }

  const measure = (control: Element, el: Element): Pick<Control, 'hits' | 'reach'> => {
    const style = getComputedStyle(el)
    // Switched off, it takes no press, and what answers is whatever lies behind it.
    if (style.pointerEvents === 'none') return { hits: [], reach: null }
    // The middle of the window, where nothing that sticks to an edge lies over it. A hidden overflow stays where it is:
    // a script can scroll it, a person cannot.
    const held = holdersOf(el, el.parentElement)
    const places = held.map((at) => ({ at, left: at.scrollLeft, top: at.scrollTop }))
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
    for (const { at, left, top } of places) {
      const { overflowX, overflowY } = getComputedStyle(at)
      if (!isScrolled(overflowX) && !isScrolled(overflowY)) at.scrollTo({ left, top, behavior: 'instant' })
    }

    // A field keeps its padding free for the icon or the button that stands in it.
    const isField = el.matches('input, select, textarea')
    const [before, after] = isField ? [px(style.paddingLeft), px(style.paddingRight)] : [0, 0]
    const edges = [
      ...held.map((at) => at.getBoundingClientRect()),
      new DOMRect(0, 0, page.clientWidth, page.clientHeight),
    ]
    // A link that wraps is a box for each of its lines. One box round all of them would hold the words beside it.
    const rects = style.display === 'inline' ? [...el.getClientRects()] : [el.getBoundingClientRect()]

    const hits = new Map<string, Hit>()
    const own: { x: number; y: number }[] = []
    let ground: Element | null = null
    let isUnderLayer = false
    const ask = (x: number, y: number) => {
      const hit = document.elementFromPoint(x, y)
      if (hit === null) return
      const other = controlAt(hit)
      if (other === control) own.push({ x, y })
      if (el.contains(hit) || other === control) hits.set('own', { is: 'own', name: '' })
      // What it stands on shows at a round corner.
      else if (hit.contains(el)) ground = hit
      // A menu that is open over it goes away again. How far a press reaches cannot be told until then.
      else if (layerOf(hit) !== layerOf(el)) isUnderLayer = true
      else {
        const isOther = other !== null && !other.contains(el)
        const is = isOther ? 'control' : isPainted(hit) || hit.matches('img, canvas, video') ? 'painted' : 'clear'
        const name = nameOf(isOther ? other : hit)
        hits.set(`${is} ${name}`, { is, name })
      }
    }
    for (const rect of rects) {
      const [left, right] = [
        Math.max(rect.left + before, ...edges.map((e) => e.left)),
        Math.min(rect.right - after, ...edges.map((e) => e.right)),
      ]
      const [top, bottom] = [
        Math.max(rect.top, ...edges.map((e) => e.top)),
        Math.min(rect.bottom, ...edges.map((e) => e.bottom)),
      ]
      const [across, down] = [Math.max(6, (right - left) / 40), Math.max(6, (bottom - top) / 12)]
      // Two pixels inside, so that two controls side by side are never one over the other.
      for (let x = left + 2; x <= right - 2; x += across) for (let y = top + 2; y <= bottom - 2; y += down) ask(x, y)
    }
    // What it stands on answers everywhere: something without a name of its own, such as `::after`, lies over it.
    if (hits.size === 0 && ground !== null) hits.set('', { is: 'clear', name: `something of ${nameOf(ground)}` })

    // From the point of its own that is nearest to its middle, as far as a press still reaches it. So the larger area of
    // a small icon button counts, whether it comes from a pseudo-element, from padding or from a label.
    const { left, top, width, height } = el.getBoundingClientRect()
    const off = ({ x, y }: { x: number; y: number }) => Math.hypot(x - left - width / 2, y - top - height / 2)
    const middle = { x: left + width / 2, y: top + height / 2 }
    const reaches = (x: number, y: number) => {
      const hit = document.elementFromPoint(x, y)
      return hit !== null && controlAt(hit) === control
    }
    const start = reaches(middle.x, middle.y) ? middle : own.sort((a, b) => off(a) - off(b))[0]
    if (start === undefined || isUnderLayer) return { hits: [...hits.values()], reach: null }
    const along = (dx: number, dy: number) => {
      let steps = 0
      while (steps < look.size && reaches(start.x + dx * (steps + 1), start.y + dy * (steps + 1))) steps += 1
      return steps
    }
    return {
      hits: [...hits.values()],
      reach: { across: along(-1, 0) + along(1, 0) + 1, down: along(0, -1) + along(0, 1) + 1 },
    }
  }

  const controlsIn = (all: Element[]): Control[] => {
    const places = new Map(
      [...document.querySelectorAll('*')].map((el) => [el, { left: el.scrollLeft, top: el.scrollTop }]),
    )
    const shown = all.flatMap((control) => {
      const el = drawnOf(control)
      if (el === null) return []
      // Before anything is scrolled: this is the page as a person has it.
      const frames = [...holdersOf(el, el.parentElement).map(frameOf), windowFrame(el)]
      return [{ control, el, frames, box: boxOf(el.getBoundingClientRect()) }]
    })
    const found = shown.map(({ control, el, frames, box }) => ({
      name: nameOf(control),
      excused: excusedOf(control),
      box,
      frames,
      isInSentence: isInSentence(control),
      ...measure(control, el),
    }))
    for (const [el, { left, top }] of places)
      if (el.scrollLeft !== left || el.scrollTop !== top) el.scrollTo({ left, top, behavior: 'instant' })
    return found
  }

  // --- Sideways: the page itself ---

  const sidewaysOf = (words: Words[]): Snapshot['sideways'] => {
    // Not how far one can scroll: a phone shrinks a page that is too wide until it fits, and that is the same fault.
    const over = page.scrollWidth - page.clientWidth
    // A page that hides what is too wide does not scroll. Words that are lost there are found as words.
    if (over <= 0 || windowFrame(page).x === 'cut') return { over: 0, ...nobody }
    // What reaches furthest, the innermost of several, unless something round it cuts or scrolls it. A long word can
    // run out of an element that is narrow enough itself.
    const free = [...document.body.querySelectorAll('*')].filter((el) => holdersOf(el, el.parentElement).length === 0)
    const all = [
      ...free.map((el) => ({ name: nameOf(el), excused: excusedOf(el), right: el.getBoundingClientRect().right })),
      ...words.flatMap(({ name, excused, box, frames }) =>
        frames.length === 1 ? [{ name, excused, right: box.right }] : [],
      ),
    ]
    const { name, excused } = all.reduce((most, one) => (one.right >= most.right ? one : most), { ...nobody, right: 0 })
    return { over, name, excused }
  }

  // --- The focus rings, drawn as the keyboard draws them ---

  const ringsOf = async (all: Element[], only: number[] | null): Promise<Ring[]> => {
    /** How far an element's outline and shadows reach past its edge. */
    const drawnRound = (el: Element) => {
      const style = getComputedStyle(el)
      const isClear = (colour: string) => /transparent|(?:rgba\([^)]*,|\/)\s*0\)/.test(colour)
      const hasOutline = style.outlineStyle !== 'none' && !isClear(style.outlineColor)
      const shadows = style.boxShadow === 'none' ? [] : style.boxShadow.split(/,(?![^(]*\))/)
      return [
        hasOutline ? px(style.outlineWidth) + px(style.outlineOffset) : 0,
        ...shadows.map((shadow) => {
          if (shadow.includes('inset') || isClear(shadow)) return 0
          const [x = 0, y = 0, blur = 0, spread = 0] = [...shadow.matchAll(/(-?[\d.]+)px/g)].map(([, n]) => Number(n))
          return Math.max(Math.abs(x), Math.abs(y)) + blur + spread
        }),
      ]
    }
    /**
     * Waits until the page has answered the focus, for example by bringing the control into view: it stands still for two
     * frames. Only drawn frames tell that. A busy computer may draw nothing for more than a second, and until then nothing
     * has moved, so ticks of a clock would say "still". The clock here is for a browser that has stopped drawing.
     */
    const answered = async (el: Element) => {
      const end = performance.now() + 5_000
      const frame = () =>
        new Promise<void>((done) => {
          requestAnimationFrame(() => done())
          // eslint-disable-next-line no-restricted-syntax -- the end of the wait, where no frame ever comes
          setTimeout(done, end - performance.now())
        })
      let was = el.getBoundingClientRect()
      for (let frames = 0, still = 0; frames < 60 && still < 2 && performance.now() < end; frames += 1) {
        await frame()
        const now = el.getBoundingClientRect()
        still = now.x === was.x && now.y === was.y ? still + 1 : 0
        was = now
      }
    }

    // The ring as it stands, not on its way in.
    const still = new CSSStyleSheet()
    still.replaceSync('*, *::before, *::after { transition: none !important }')
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, still]
    const had = document.activeElement
    const blur = () => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    }
    // TypeScript's own type of the options does not know `focusVisible` everywhere yet.
    const byKeyboard: FocusOptions & { focusVisible: boolean } = { preventScroll: true, focusVisible: true }

    const rings: Ring[] = []
    for (const [index, control] of all.entries()) {
      if (only !== null && !only.includes(index)) continue
      const el = drawnOf(control)
      if (el === null || !(control instanceof HTMLElement)) continue
      // A tab may open its panel as it takes the focus. Then the controls that are measured next are gone.
      if (control.matches('[role="tab"][aria-selected="false"]')) continue
      // The ring may be drawn on something in the control, beside it or round it.
      const round: Element[] = [el, ...[...el.querySelectorAll('*')].slice(0, 8)]
      if (el.nextElementSibling !== null) round.push(el.nextElementSibling)
      for (let at = el.parentElement, level = 0; at !== null && level < 4; at = at.parentElement, level += 1)
        round.push(at)
      blur()
      const before = round.map(drawnRound)
      control.focus(byKeyboard)
      if (document.activeElement !== control) continue
      if (only !== null) await answered(control)
      for (const [i, part] of round.entries()) {
        const was = before[i] ?? []
        const reach = Math.max(0, ...drawnRound(part).filter((value, n) => value !== was[n]))
        if (reach === 0) continue
        const { left, top, right, bottom } = part.getBoundingClientRect()
        rings.push({
          index,
          name: nameOf(control),
          excused: excusedOf(control),
          box: { left: left - reach, top: top - reach, right: right + reach, bottom: bottom + reach },
          frames: holdersOf(part, part.parentElement).map(frameOf),
        })
        break
      }
    }
    blur()
    if (had instanceof HTMLElement && had !== document.body) had.focus({ preventScroll: true })
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== still)
    return rings
  }

  const all = [...root.querySelectorAll(look.controls)]
  if (look.rings !== 'none') {
    const rings = await ringsOf(all, look.rings === 'all' ? null : look.rings)
    return { words: [], controls: [], rings, sideways: { over: 0, ...nobody } }
  }
  const words = wordsIn(root)
  return { words, controls: controlsIn(all), rings: [], sideways: sidewaysOf(words) }
}
