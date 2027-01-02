// 画像の代わり。src を入れると、少しあとで onload が呼ばれる（ImageObject.setImageAsync が待つ）
class MockImage {
  private _src = ''
  width = 100
  height = 200
  onload: (() => void) | null = null
  onerror: (() => void) | null = null
  get src() {
    return this._src
  }
  set src(value: string) {
    this._src = value
    setTimeout(() => this.onload?.(), 0)
  }
}
;(global as any).Image = MockImage
;(global as any).document = {
  // canvas の代わり。掛かっているフィルタ（ctx.filter）と透明度（ctx.globalAlpha）だけ覚える
  createElement: () => {
    const ctx = { filter: 'none', globalAlpha: 1, clearRect() {}, drawImage() {}, save() {}, restore() {}, scale() {} }
    return { getContext: () => ctx }
  },
}

import { SaveHandler } from './SaveHandler'
import { LoadHandler } from './LoadHandler'
import { ShowHandler } from './ShowHandler'
import { HideHandler } from './HideHandler'
import { ScenarioManager } from '../core/scenarioManager'
import { ExecutionContext } from '../core/CommandRegistry'
import { Core } from '../core/index'
import { ImageObject } from '../resource/ImageObject'

/** セーブ・ロードと <show>・<hide> に必要な分だけの Core の代わり */
async function makeGame() {
  const sm = new ScenarioManager()
  sm.setScenario([{ type: 'text', content: ['a'] }], 'scene1')
  sm.setSceneName('scene1')
  const saved = new Map<string, any>()
  const core: any = {
    store: {
      set: (k: string, v: any) => saved.set(k, JSON.parse(JSON.stringify(v))),
      get: (k: string) => saved.get(k),
    },
    engineConfig: { resolution: { width: 1280, height: 720 } },
    sceneConfig: { name: 'scene1' },
    displayedImages: {},
    tempImages: {},
    usedSounds: {},
    bgm: null,
    gameContainer: { clientWidth: 1280, clientHeight: 720 },
    expandVariable: (v: any) => v,
    checkResourceExists: async () => true,
    getImageObject: Core.prototype.getImageObject,
    loadScene: jest.fn(async () => {}),
    loadScreen: jest.fn(async () => {}),
    soundHandler: jest.fn(),
    textHandler: jest.fn(async () => {}),
  }
  // シーンの背景（loadScreen が入れる形。src は持たない）
  core.displayedImages.background = {
    image: await new ImageObject().setImageAsync('bg/room.jpg'),
    size: { width: 1280, height: 720 },
  }
  const drawer: any = { show: jest.fn(), fadeImageIn: jest.fn(async () => {}), fadeImageOut: jest.fn(async () => {}) }
  const context = { core, drawer, scenarioManager: sm } as unknown as ExecutionContext
  return {
    core,
    saved,
    show: (line: any) => new ShowHandler().execute({ type: 'show', ...line }, context),
    hide: (line: any) => new HideHandler().execute({ type: 'hide', ...line }, context),
    save: () => new SaveHandler().execute({ type: 'save', slot: 1, message: 'false' } as any, context),
    load: () => new LoadHandler().execute({ type: 'load', slot: 1, message: 'false' } as any, context),
  }
}

const srcOf = (entry: any) => entry.image.getImage().src
const ctxOf = (entry: any) => entry.image.ctx

describe('セーブ → ロードで画像が戻る（#321）', () => {
  test('立ち絵の src がセーブに入り、ロードで戻る。<hide name> で消せる', async () => {
    const g = await makeGame()
    await g.show({ src: 'chara/guide.png', name: 'Guide', 'z-index': 3 })
    await g.save()
    expect(g.saved.get('save_1').displayedImages.Guide.src).toBe('chara/guide.png')

    await g.hide({ name: 'Guide' })
    await g.load()
    expect(Object.keys(g.core.displayedImages).sort()).toEqual(['Guide', 'background'])
    expect(srcOf(g.core.displayedImages.Guide)).toBe('chara/guide.png')
    expect(g.core.displayedImages.Guide['z-index']).toBe(3)
    expect(srcOf(g.core.displayedImages.background)).toBe('bg/room.jpg')

    await g.hide({ name: 'Guide' })
    expect(Object.keys(g.core.displayedImages)).toEqual(['background'])
  })

  test('カットインを出したままセーブしても、ロード後に <hide mode="cutin"> で消せる', async () => {
    const g = await makeGame()
    await g.show({ src: 'chara/guide.png', name: 'Guide' })
    await g.show({ src: 'cutin/flash.png', mode: 'cutin' })
    await g.save()
    await g.hide({ mode: 'cutin' })
    await g.load()
    expect(Object.keys(g.core.displayedImages).sort()).toEqual(['Guide', 'background', 'flash.png'])
    await g.hide({ mode: 'cutin' })
    expect(Object.keys(g.core.displayedImages).sort()).toEqual(['Guide', 'background'])
  })

  test('CG を出したままセーブしても、ロード後に <hide mode="cg"> で元の背景と立ち絵に戻る', async () => {
    const g = await makeGame()
    await g.show({ src: 'chara/guide.png', name: 'Guide' })
    await g.show({ src: 'cg/event.png', mode: 'cg' })
    await g.save()
    const data = g.saved.get('save_1')
    expect(data.backgroundMode).toBe('cg')
    expect(Object.keys(data.tempImages).sort()).toEqual(['Guide', 'background'])
    expect(data.tempImages.background.src).toBe('bg/room.jpg')

    await g.hide({ mode: 'cg' })
    await g.load()
    // ロード直後は CG だけ
    expect(Object.keys(g.core.displayedImages)).toEqual(['background'])
    expect(srcOf(g.core.displayedImages.background)).toBe('cg/event.png')

    await g.hide({ mode: 'cg' })
    expect(Object.keys(g.core.displayedImages).sort()).toEqual(['Guide', 'background'])
    expect(srcOf(g.core.displayedImages.background)).toBe('bg/room.jpg')
    expect(g.core.displayedImages.background.size).toEqual({ width: 1280, height: 720 })
    expect(srcOf(g.core.displayedImages.Guide)).toBe('chara/guide.png')
  })

  test('ロード後にもう一度 CG を出しても、控えが CG で上書きされない', async () => {
    const g = await makeGame()
    await g.show({ src: 'cg/event1.png', mode: 'cg' })
    await g.save()
    await g.load()
    await g.show({ src: 'cg/event2.png', mode: 'cg' })
    await g.hide({ mode: 'cg' })
    expect(srcOf(g.core.displayedImages.background)).toBe('bg/room.jpg')
  })

  test('CG を出していないときのセーブには、控えを入れない。ロードすると前の控えは消える', async () => {
    const g = await makeGame()
    await g.show({ src: 'chara/guide.png', name: 'Guide' })
    await g.save()
    expect(g.saved.get('save_1').tempImages).toEqual({})
    g.core.tempImages = { stale: {} }
    await g.load()
    expect(g.core.tempImages).toEqual({})
  })

  test('立ち絵に掛けた効果（sepia・blur・opacity）がセーブに入り、ロードで同じ順に掛け直される', async () => {
    const g = await makeGame()
    await g.show({ src: 'chara/guide.png', name: 'Guide', sepia: '80', blur: '5', opacity: '0.5' })
    const before = { ...ctxOf(g.core.displayedImages.Guide) }
    await g.save()
    expect(g.saved.get('save_1').displayedImages.Guide.effects).toEqual([
      ['sepia', '80'],
      ['blur', '5'],
      ['opacity', '0.5'],
    ])
    await g.hide({ name: 'Guide' })
    await g.load()
    const after = ctxOf(g.core.displayedImages.Guide)
    expect(after.filter).toBe('sepia(80%) blur(5px)')
    expect(after.filter).toBe(before.filter)
    expect(after.globalAlpha).toBe(0.5)
    // もう一度セーブしても、効果が増えたり消えたりしない
    await g.save()
    expect(g.saved.get('save_1').displayedImages.Guide.effects).toHaveLength(3)
  })

  test('同じ画像に重ねて掛けた効果は、重ねた順のまま戻る', async () => {
    const g = await makeGame()
    await g.show({ src: 'chara/guide.png', name: 'Guide', sepia: '80' })
    await g.show({ name: 'Guide', mono: '100' })
    expect(ctxOf(g.core.displayedImages.Guide).filter).toBe('sepia(80%) grayscale(100%)')
    await g.save()
    await g.load()
    expect(ctxOf(g.core.displayedImages.Guide).filter).toBe('sepia(80%) grayscale(100%)')
  })

  test('同じ name で src を変えると、絵が切り替わり、前の効果は絵にもセーブにも残らない（#326）', async () => {
    const g = await makeGame()
    await g.show({ src: 'chara/guide.png', name: 'Guide', sepia: '80' })
    const before = g.core.displayedImages.Guide
    expect(await g.core.getImageObject({ src: 'chara/guide.png', name: 'Guide' })).toBe(before.image)
    await g.show({ src: 'chara/guide_smile.png', name: 'Guide' })
    const after = g.core.displayedImages.Guide
    expect(srcOf(after)).toBe('chara/guide_smile.png')
    expect(ctxOf(after).filter).toBe('none')
    expect(srcOf(before)).toBe('chara/guide.png')
    expect(ctxOf(before).filter).toBe('sepia(80%)')
    await g.save()
    expect(g.saved.get('save_1').displayedImages.Guide.src).toBe('chara/guide_smile.png')
    expect(g.saved.get('save_1').displayedImages.Guide.effects).toEqual([])
  })

  test('name がなくファイル名が同じでも、フォルダが違えば絵を切り替える', async () => {
    const g = await makeGame()
    await g.show({ src: 'normal/guide.png' })
    await g.show({ src: 'smile/guide.png', transition: 'fade' })
    expect(srcOf(g.core.displayedImages['guide.png'])).toBe('smile/guide.png')
  })

  test('背景（<show mode="bg">）と CG に掛けた効果も戻る。CG の前の背景の効果は <hide mode="cg"> で戻る', async () => {
    const g = await makeGame()
    await g.show({ src: 'bg/street.jpg', mode: 'bg', mono: '100' })
    await g.show({ src: 'cg/event.png', mode: 'cg', sepia: '60' })
    await g.save()
    const data = g.saved.get('save_1')
    expect(data.backgroundEffects).toEqual([['sepia', '60']])
    expect(data.tempImages.background.effects).toEqual([['mono', '100']])
    await g.load()
    expect(ctxOf(g.core.displayedImages.background).filter).toBe('sepia(60%)')
    await g.hide({ mode: 'cg' })
    expect(srcOf(g.core.displayedImages.background)).toBe('bg/street.jpg')
    expect(ctxOf(g.core.displayedImages.background).filter).toBe('grayscale(100%)')
  })

  test('古いセーブ（src が null・控えなし）は、これまでどおり背景だけ戻る', async () => {
    const g = await makeGame()
    await g.save()
    const data = g.saved.get('save_1')
    data.displayedImages = { Guide: { src: null, pos: { x: 0, y: 0 }, size: { width: 1, height: 1 } } }
    delete data.tempImages
    delete data.backgroundMode
    await g.load()
    expect(Object.keys(g.core.displayedImages)).toEqual(['background'])
    expect(g.core.tempImages).toEqual({})
  })
})
