import { browserPlatform, resolvePlatform } from './platform'
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore core/index.js is plain JavaScript
import { Core } from './index'

// a platform that needs no DOM (like native/js/platform.js)
const headlessPlatform = (log: string[]) => ({
  getGameContainer: () => ({ clientWidth: 800, clientHeight: 600 }),
  createDrawer: () => ({ isSkip: false, show: () => log.push('show') }),
  registerUI: () => log.push('registerUI'),
  getScreenSize: () => ({ width: 800, height: 600 }),
  importScene: async (name: string) => {
    log.push(`import:${name}`)
    return { scenario: [], sceneConfig: { name } }
  },
  resourceExists: async () => true,
  loadImage: async (src: string) => ({ src, getSize: () => ({ width: 1, height: 1 }) }),
  createSound: () => ({ setAudioAsync: async function () { return this } }),
  createStore: () => ({ set() {}, get() {}, remove() {} }),
  loadResourceConfig: () => Promise.resolve({}),
  setTitle: (t: string) => log.push(`title:${t}`),
  alert: () => {},
})

describe('Platform', () => {
  test('resolvePlatform keeps the browser defaults for pieces that are not given', () => {
    const p = resolvePlatform({ setTitle: () => {} })
    expect(p.createDrawer).toBe(browserPlatform.createDrawer)
    expect(p.setTitle).not.toBe(browserPlatform.setTitle)
  })

  test('Core can be built without a DOM through the platform', async () => {
    const log: string[] = []
    const core = new Core({ platform: headlessPlatform(log) })
    expect(log).toContain('registerUI')
    expect(core.getScreenSize()).toEqual({ width: 800, height: 600 })
    await core.loadScene('title')
    expect(log).toContain('import:title')
    expect((core.sceneConfig as any).name).toBe('title')
  })

  test('customUI skips the platform UI handlers', () => {
    const log: string[] = []
    new Core({ customUI: true, platform: headlessPlatform(log) })
    expect(log).not.toContain('registerUI')
  })
})
