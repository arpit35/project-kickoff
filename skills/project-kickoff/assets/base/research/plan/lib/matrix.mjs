// Where a milestone is tested: its `matrix` against `plan.testMatrix` in delivery.config.json.
import { isLive } from './plan.mjs'

const list = (value) => (Array.isArray(value) ? value : [])
const filled = (value) => typeof value === 'string' && value.trim() !== ''

/** A milestone is tested everywhere the project's `testMatrix` says, or its matrix gives the reason why not. */
export function checkMatrix(ctx, where, m) {
  const { os, browsers, viewports, leftOut } = m.matrix ?? {}
  if (!list(os).length) ctx.gap(where, 'its matrix names no operating system')
  if (m.status === 'done') return
  const wanted = ctx.plan.config.plan.testMatrix
  const sizes = list(wanted.viewports).map((v) => v.name)
  const screens = list(browsers).length > 0 || list(viewports).length > 0
  if (!screens && sizes.length && list(m.sliceIds).some((id) => isLive(ctx.slices.get(id) ?? {}) && ctx.slices.get(id)?.uiTooling))
    ctx.gap(where, 'has slices with a user interface, but its matrix names no browser and no screen size')
  const all = [...list(wanted.systems), ...list(wanted.browsers), ...sizes]
  const out = new Set()
  for (const { what, on, why } of list(leftOut)) {
    const pair = on === undefined ? what : `${what} on ${on}`
    if (!all.includes(what)) ctx.error(where, `its matrix leaves out ${JSON.stringify(what)}, which plan.testMatrix does not name`)
    if (!filled(why)) ctx.gap(where, `its matrix leaves out ${pair} without a reason`)
    if (on === undefined) out.add(what)
    else if (!list(wanted.browsers).includes(what) || !list(wanted.systems).includes(on))
      ctx.error(where, `its matrix leaves out ${pair}: that takes a browser and a system of plan.testMatrix`)
  }
  const missing = [
    ...(list(os).length ? list(wanted.systems).filter((system) => !os.some((name) => isSystem(name, system))) : []),
    ...(screens ? list(wanted.browsers).filter((browser) => !list(browsers).includes(browser)) : []),
    ...(screens ? sizes.filter((size) => !list(viewports).some((v) => v.name === size)) : []),
  ].filter((name) => !out.has(name))
  if (missing.length) ctx.gap(where, `its matrix lacks ${missing.join(', ')}: add them, or give the reason for each under "leftOut"`)
}

/** "windows (Python 3.13)" is windows: an entry begins with the system's name. */
const isSystem = (name, system) => new RegExp(`^${system}\\b`, 'i').test(name)
