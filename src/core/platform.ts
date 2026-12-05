/**
 * Platform — what the engine needs from its host.
 *
 * Core used to reach for the browser directly (document, fetch, Image, Audio,
 * localStorage, dynamic import). Those calls now go through this object so the
 * same Core can run outside a browser, e.g. on a Linux framebuffer under
 * QuickJS (see native/). In the browser nothing changes: `browserPlatform`
 * does exactly what Core did before.
 *
 * Pass a partial platform to override pieces:
 *   new Core({ platform: { importScene: (name) => import(`./scenes/${name}.js`) } })
 */
import { Drawer } from './drawer'
import { DefaultUIHandler } from './defaultUIHandler'
import { ImageObject } from '../resource/ImageObject'
import { SoundObject } from '../resource/soundObject'
import { generateStore, Store } from '../utils/store'
import { EventBus } from '../utils/eventBus'

export interface ScreenSize {
  width: number
  height: number
}

export interface Platform {
  /** The element the game is drawn in (browser), or null when there is no DOM. */
  getGameContainer(): any
  /** The object handlers call as `drawer` (show / drawText / drawChoices / ...). */
  createDrawer(gameContainer: any): any
  /** Default UI event handlers (screen:load, text:show, choice:show, ...). Skipped with customUI. */
  registerUI(eventBus: EventBus, drawer: any, gameContainer: any, resolution: ScreenSize, core: any): void
  /** Size of the game screen in logical pixels (background layer size). */
  getScreenSize(core: any): ScreenSize
  /** Loads a compiled scene module (`src/js/<name>.js`). */
  importScene(name: string): Promise<any>
  /** Whether a resource (template, image, sound) exists. */
  resourceExists(url: string): Promise<boolean>
  /** An image object: getSize(), setOpacity(), setSepia(), setMonochrome(), setBlur(). */
  loadImage(src: string): Promise<any>
  /** A new, empty sound object (setAudioAsync(src) is called on it). */
  createSound(): any
  /** Persistent key-value store used for save data. */
  createStore(): Store
  /** Optional resource definitions (`/src/resource/config.js`). */
  loadResourceConfig(): Promise<any>
  setTitle(title: string): void
  alert(message: string): void
}

const isBrowser = typeof document !== 'undefined'

export const browserPlatform: Platform = {
  getGameContainer: () => (isBrowser ? document.getElementById('gameContainer') : null),
  createDrawer: (gameContainer) => new Drawer(gameContainer),
  registerUI: (eventBus, drawer, gameContainer, resolution) =>
    DefaultUIHandler.register(eventBus, drawer, gameContainer, resolution),
  getScreenSize: (core) => ({
    width: core.gameContainer.clientWidth,
    height: core.gameContainer.clientHeight,
  }),
  // Dynamic imports stay in core/index.js so that bundlers see them exactly as before
  // (webpackChunkName / webpackIgnore); see browserImports there.
  importScene: (name) => Promise.reject(new Error(`platform.importScene is not set (scene: ${name})`)),
  resourceExists: async (url) => {
    try {
      const response = await fetch(url, { method: 'HEAD' })
      return response.ok
    } catch (error) {
      return false
    }
  },
  loadImage: (src) => new ImageObject().setImageAsync(src),
  createSound: () => new SoundObject(),
  createStore: () => generateStore(),
  loadResourceConfig: () => Promise.resolve({}),
  setTitle: (title) => {
    if (isBrowser) document.title = title
  },
  alert: (message) => alert(message),
}

/** browserPlatform with the given pieces replaced. */
export const resolvePlatform = (overrides: Partial<Platform> = {}): Platform => ({
  ...browserPlatform,
  ...overrides,
})
