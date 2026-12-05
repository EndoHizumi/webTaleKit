/* Browser globals that the engine uses, on top of quickjs-libc. */
import * as os from 'qjs:os'

const g = globalThis
if (typeof g.setTimeout !== 'function') {
  g.setTimeout = (fn, ms = 0, ...args) => os.setTimeout(() => fn(...args), ms)
  g.clearTimeout = (t) => t && os.clearTimeout(t)
}
if (typeof g.setInterval !== 'function') {
  // a handle object so that clearInterval works across re-armed timers
  g.setInterval = (fn, ms = 0, ...args) => {
    const h = { t: null, on: true }
    const tick = () => {
      if (!h.on) return
      h.t = os.setTimeout(tick, ms)
      fn(...args)
    }
    h.t = os.setTimeout(tick, ms)
    return h
  }
  g.clearInterval = (h) => {
    if (h) {
      h.on = false
      if (h.t) os.clearTimeout(h.t)
    }
  }
}
if (typeof g.performance === 'undefined') g.performance = { now: () => Date.now() }
if (typeof g.requestAnimationFrame !== 'function') {
  g.requestAnimationFrame = (fn) => g.setTimeout(() => fn(Date.now()), 33)
}
const log = g.console && g.console.log ? g.console.log.bind(g.console) : () => {}
g.console = g.console || {}
for (const k of ['error', 'warn', 'info', 'debug']) if (!g.console[k]) g.console[k] = log
if (typeof g.alert !== 'function') g.alert = log
