/**
 * The native platform: what Core needs (src/core/platform.ts), implemented on
 * top of wtk-fb's drawing module and quickjs-libc (files, timers, keyboard).
 *
 * Rendering is retained-mode: Core keeps `displayedImages` as before, and
 * NativeDrawer turns it into a layer list for the C side; the message window
 * and choice list are drawn by the C side as well (no HTML templates).
 */
import * as fb from 'wtk:fb'
import * as os from 'qjs:os'
import * as std from 'qjs:std'
import { sortDisplayedImageEntries } from '../../src/core/drawer'
import { decodeUtf8 } from './utf8'

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/** Resolves a game path ('./src/resource/a.png', '/src/js/x.js') against the game folder. */
export const makeResolver = (gameDir) => (p) => {
  if (!p) return p
  if (p.startsWith('./')) return `${gameDir}/${p.slice(2)}`
  if (p.startsWith('/')) return `${gameDir}${p}`
  return `${gameDir}/${p}`
}

const fileExists = (path) => {
  const [st, err] = os.stat(path)
  return !err && st && (st.mode & os.S_IFMT) === os.S_IFREG
}

/** Image handle: the parts of ImageObject that commands use. */
class NativeImage {
  constructor(src, info) {
    this.src = src
    this.id = info.id
    this.width = info.width
    this.height = info.height
    this.opacity = 1
  }
  getSize() {
    return { width: this.width, height: this.height }
  }
  setOpacity(v) {
    this.opacity = v > 1 ? v / 100 : v
    return this
  }
  // filters are not drawn on the framebuffer yet
  setSepia() { return this }
  setMonochrome() { return this }
  setBlur() { return this }
  clearFilter() { return this }
}

/** No audio on the framebuffer yet: every sound call succeeds silently. */
class NullSound {
  async setAudioAsync() { return this }
  play() {}
  stop() {}
  pause() {}
  get playing() { return false }
  get isPlaying() { return false }
}

/** Save data as JSON in the game folder (save.json), same API as utils/store. */
const createFileStore = (path) => {
  let data = {}
  try {
    const text = std.loadFile(path)
    if (text) data = JSON.parse(text)
  } catch (e) {
    data = {}
  }
  const persist = () => {
    const f = std.open(path, 'w')
    if (f) {
      f.puts(JSON.stringify(data))
      f.close()
    }
  }
  const store = {
    ...data,
    set(key, value) {
      data[key] = value
      this[key] = value
      persist()
    },
    get(key) {
      return data[key]
    },
    remove(key) {
      delete data[key]
      delete this[key]
      persist()
    },
  }
  return store
}

/**
 * The screen: the C drawing module plus the state of the message window,
 * choices and keyboard. One instance per game.
 */
export class Screen {
  constructor(resolution) {
    this.resolution = resolution
    this.win = { name: '', text: '', status: '', wait: 0, input: null, hint: '' }
    this.keyHandlers = []
    this.bindings = null
    this.choosing = null
    this.pendingClicks = 0 // Core.clickWait calls in progress (see main.js)
    this.animating = 0 // text being typed out
    this.chatActive = false
  }

  /** The game waits for Enter (and is not typing text out). */
  get awaitingNext() {
    return this.pendingClicks > 0 && this.animating === 0 && !this.choosing && !this.chatActive
  }

  setWindow(patch) {
    Object.assign(this.win, patch)
    fb.setWindow(patch)
    fb.render(false)
  }

  layers(displayedImages) {
    const { width, height } = this.resolution
    const list = []
    for (const [, d] of sortDisplayedImageEntries(displayedImages)) {
      const img = d && d.image
      if (!img || img.id === undefined) continue
      const size = d.size || { width, height }
      const pos = d.pos || { x: 0, y: 0 }
      const alpha = d.alpha !== undefined ? d.alpha : img.opacity
      list.push({
        id: img.id,
        x: pos.x,
        y: pos.y,
        w: size.width || img.width,
        h: size.height || img.height,
        reverse: d.look ? 1 : 0,
        alpha: Math.round(255 * Math.max(0, Math.min(1, alpha === undefined ? 1 : alpha))),
      })
    }
    fb.setLayers(list)
    fb.render(true)
  }

  async fade(from, to, duration) {
    const start = Date.now()
    for (;;) {
      const t = Math.min(1, (Date.now() - start) / Math.max(1, duration))
      fb.setFade(Math.round(255 * (from + (to - from) * t)))
      fb.render(true)
      if (t >= 1) break
      await sleep(40)
    }
  }

  /** Shows the choices and resolves with the chosen index. */
  choose(labels) {
    return new Promise((resolve) => {
      this.choosing = { labels, sel: 0, resolve }
      fb.setChoices(labels, 0)
      fb.render(true)
    })
  }

  finishChoice(index) {
    const c = this.choosing
    if (!c || index < 0 || index >= c.labels.length) return
    this.choosing = null
    fb.setChoices(null, -1)
    fb.render(true)
    c.resolve(index)
  }

  /** Keyboard bytes from the terminal. */
  onKeys(bytes) {
    // a handler that returns true takes the keys (e.g. the chat input line)
    for (const h of this.keyHandlers) if (h(bytes)) return
    let i = 0
    while (i < bytes.length) {
      const b = bytes[i]
      if (b === 0x1b && bytes[i + 1] === 0x5b) { // ESC [ x : arrows
        const k = bytes[i + 2]
        if (this.choosing) {
          const c = this.choosing
          if (k === 0x41) c.sel = (c.sel + c.labels.length - 1) % c.labels.length
          if (k === 0x42) c.sel = (c.sel + 1) % c.labels.length
          fb.setChoices(c.labels, c.sel)
          fb.render(true)
        }
        i += 3
        continue
      }
      if (b === 16 && this.onShot) { // Ctrl+P: screenshot
        this.onShot()
        i++
        continue
      }
      if (b === 0x1b || b === 3) { // Esc / Ctrl+C
        quit(0)
        return
      }
      if (this.choosing) {
        if (b === 13 || b === 10 || b === 32) this.finishChoice(this.choosing.sel)
        else if (b >= 0x31 && b <= 0x39) this.finishChoice(b - 0x31)
      } else if (this.bindings) {
        if (b === 13 || b === 10 || b === 32) this.bindings.onNext()
        else if (b === 0x61) this.bindings.toggleAuto() // a
        else if (b === 0x73) this.bindings.toggleSkip() // s
      }
      i++
    }
  }
}

let screenRef = null
export const quit = (code) => {
  fb.ttyRaw(false)
  if (screenRef && screenRef.onQuit) screenRef.onQuit()
  std.exit(code)
}

/** Drawer replacement: the methods Core, commands and scripts call. */
class NativeDrawer {
  constructor(screen) {
    this.screen = screen
    this.isSkip = false
  }
  setScreen() {}
  adjustScale() {}
  clear() {}
  show(displayedImages) {
    this.screen.layers(displayedImages)
  }
  drawName(name) {
    this.screen.setWindow({ name: name || '' })
  }
  async drawText(text, wait) {
    const chars = Array.from(String(text))
    this.screen.animating++
    try {
      for (let i = 0; i < chars.length; i++) {
        if (this.isSkip) {
          this.screen.setWindow({ text: this.screen.win.text + chars.slice(i).join('') })
          this.isSkip = false
          break
        }
        this.screen.setWindow({ text: this.screen.win.text + chars[i] })
        await sleep(wait)
      }
    } finally {
      this.screen.animating--
    }
  }
  drawLineBreak() {
    this.screen.setWindow({ text: this.screen.win.text + '\n' })
  }
  clearText() {
    this.screen.setWindow({ text: '' })
  }
  async drawChoices(choices) {
    const items = choices.content
    const index = await this.screen.choose(items.map((c) => c.label))
    return { selectId: items[index].id, onSelect: items[index].content }
  }
  fadeIn(duration = 1000) {
    return this.screen.fade(0, 1, duration)
  }
  fadeOut(duration = 1000) {
    return this.screen.fade(1, 0, duration)
  }
  async fadeImageIn(name, displayedImages, duration = 1000) {
    const d = displayedImages[name]
    if (!d) return
    const start = Date.now()
    for (;;) {
      const t = Math.min(1, (Date.now() - start) / Math.max(1, duration))
      d.alpha = t
      this.screen.layers(displayedImages)
      if (t >= 1) break
      await sleep(40)
    }
    delete d.alpha
  }
  async fadeImageOut(name, displayedImages, duration = 1000) {
    const d = displayedImages[name]
    if (!d) return
    const start = Date.now()
    for (;;) {
      const t = Math.min(1, (Date.now() - start) / Math.max(1, duration))
      d.alpha = 1 - t
      this.screen.layers(displayedImages)
      if (t >= 1) break
      await sleep(40)
    }
  }
  async moveTo(name, displayedImages, pos, duration) {
    const d = displayedImages[name]
    if (!d) return
    const from = { ...(d.pos || { x: 0, y: 0 }) }
    const start = Date.now()
    const ms = Number(duration) || 0
    for (;;) {
      const t = ms > 0 ? Math.min(1, (Date.now() - start) / ms) : 1
      d.pos = { x: from.x + (pos.x - from.x) * t, y: from.y + (pos.y - from.y) * t }
      this.screen.layers(displayedImages)
      if (t >= 1) break
      await sleep(40)
    }
  }
  setVisibility(selector, visible) {
    if (selector === '#waitCircle') this.screen.setWindow({ wait: visible ? 1 : 0 })
  }
}

/** Event handlers that the browser's DefaultUIHandler registers, for the framebuffer. */
const registerNativeUI = (screen) => (eventBus, drawer) => {
  eventBus.on('screen:load', () => {}) // HTML templates are not used; the window is built in
  eventBus.on('text:clear', () => drawer.clearText())
  eventBus.on('text:show', async ({ name, content, speed, expandVariable, waitFn }) => {
    drawer.drawName(name)
    for (const text of content) {
      if (typeof text === 'string') {
        await drawer.drawText(expandVariable(text), speed)
      } else if (text.type === 'br') {
        drawer.drawLineBreak()
      } else if (text.type === 'wait') {
        if (!text.nw) await waitFn({ wait: text.time })
      } else if (text.content && text.content.length) {
        // decorated text (color, ruby, ...): drawn as plain text for now
        await drawer.drawText(expandVariable(text.content[0]), text.speed || speed)
      }
    }
  })
  eventBus.on('choice:show', (data) => drawer.drawChoices(data))
  eventBus.on('dialog:show', async ({ content, expandVariable, addScenario }) => {
    // a dialog becomes a prompt in the window and its actions a choice list
    const prompt = content.find((c) => c.type === 'prompt')
    const actions = content.find((c) => c.type === 'actions')
    if (prompt) screen.setWindow({ text: prompt.content.map((t) => expandVariable(t)).join('\n') })
    if (!actions) return null
    const items = actions.content
    const index = await screen.choose(items.map((a) => expandVariable(a.label)))
    addScenario(items[index].content)
    return items[index].id
  })
  eventBus.on('input:bind', (bindings) => {
    screen.bindings = bindings
  })
}

/** Starts reading the keyboard (raw mode on the terminal). */
export const bindKeyboard = (screen) => {
  fb.ttyRaw(true)
  const buf = new ArrayBuffer(256)
  os.setReadHandler(0, () => {
    const n = os.read(0, buf, 0, buf.byteLength)
    if (n <= 0) return
    screen.onKeys(new Uint8Array(buf, 0, n).slice())
  })
}

export const keysToText = (bytes) => decodeUtf8(bytes)

/** The platform object for `new Core({ platform })`. */
export const createNativePlatform = ({ gameDir, screen, resolution }) => {
  screenRef = screen
  const resolve = makeResolver(gameDir)
  const drawer = new NativeDrawer(screen)
  return {
    // not a DOM element: it stands for the screen (Core checks that a container exists)
    getGameContainer: () => ({ native: true, clientWidth: resolution.width, clientHeight: resolution.height }),
    createDrawer: () => drawer,
    registerUI: registerNativeUI(screen),
    getScreenSize: () => ({ width: resolution.width, height: resolution.height }),
    importScene: (name) => import(resolve(`/src/js/${name}.js`)),
    resourceExists: async (url) => !url || fileExists(resolve(url)),
    loadImage: async (src) => {
      const info = fb.loadImage(resolve(src))
      if (!info) throw new Error(`Image file not found or unreadable: ${src}`)
      return new NativeImage(src, info)
    },
    createSound: () => new NullSound(),
    createStore: () => createFileStore(`${gameDir}/save.json`),
    loadResourceConfig: () => Promise.resolve({}),
    setTitle: () => {},
    alert: (message) => {
      screen.setWindow({ name: 'エラー', text: message, status: '' })
      console.log(message)
    },
  }
}
