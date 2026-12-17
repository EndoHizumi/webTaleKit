import { ShowHandler } from './ShowHandler'
import { HideHandler } from './HideHandler'
import { ExecutionContext } from '../core/CommandRegistry'

// 画像の代わり。大きさだけ返す
const fakeImage = (src: string) => ({
  src,
  getSize: () => ({ width: 100, height: 200 }),
  setSepia: jest.fn(),
  setMonochrome: jest.fn(),
  setBlur: jest.fn(),
  setOpacity: jest.fn(),
})

function setup() {
  const core: any = {
    engineConfig: { resolution: { width: 1280, height: 720 } },
    displayedImages: {},
    tempImages: {},
    expandVariable: (v: any) => v,
    getImageObject: jest.fn(async (line: any) => fakeImage(line.src)),
  }
  const drawer: any = {
    show: jest.fn(),
    fadeImageIn: jest.fn(async () => {}),
    fadeImageOut: jest.fn(async () => {}),
  }
  const context = { core, drawer } as unknown as ExecutionContext
  const show = (line: any) => new ShowHandler().execute({ type: 'show', ...line }, context)
  const hide = (line: any) => new HideHandler().execute({ type: 'hide', ...line }, context)
  return { core, drawer, show, hide }
}

describe('<show> が画像を持つときのキー（#321）', () => {
  test('mode="cutin" は name で持つ。<hide name> で消せる', async () => {
    const { core, show, hide } = setup()
    await show({ src: 'img/flash.png', mode: 'cutin', name: 'flash' })
    expect(Object.keys(core.displayedImages)).toEqual(['flash'])
    await hide({ name: 'flash' })
    expect(core.displayedImages).toEqual({})
  })

  test('mode="chara" を 2 人出しても、互いを上書きしない', async () => {
    const { core, show } = setup()
    await show({ src: 'a.png', mode: 'chara', name: 'a' })
    await show({ src: 'b.png', mode: 'chara', name: 'b' })
    expect(Object.keys(core.displayedImages).sort()).toEqual(['a', 'b'])
  })

  test('name が無いときは、ファイル名で持つ', async () => {
    const { core, show } = setup()
    await show({ src: 'img/flash.png', mode: 'cutin' })
    expect(Object.keys(core.displayedImages)).toEqual(['flash.png'])
  })

  test('bg・cg は background、effect は effect のキーで持つ（前からの動き）', async () => {
    const { core, show } = setup()
    await show({ src: 'room.jpg', mode: 'bg', name: 'x' })
    await show({ src: 'rain.png', mode: 'effect' })
    expect(Object.keys(core.displayedImages).sort()).toEqual(['background', 'effect'])
  })
})

describe('<hide>（#321）', () => {
  test('mode="cutin" で name を省くと、出ているカットインをすべて消す。立ち絵は残る', async () => {
    const { core, show, hide } = setup()
    await show({ src: 'hero.png', name: 'hero' })
    await show({ src: 'c1.png', mode: 'cutin' })
    await show({ src: 'c2.png', mode: 'cutin', name: 'second' })
    await hide({ mode: 'cutin' })
    expect(Object.keys(core.displayedImages)).toEqual(['hero'])
  })

  test('mode="cg" は name が無くても消せて、元の背景と立ち絵に戻る', async () => {
    const { core, show, hide } = setup()
    await show({ src: 'room.jpg', mode: 'bg' })
    await show({ src: 'hero.png', name: 'hero' })
    await show({ src: 'event.png', mode: 'cg' })
    expect(Object.keys(core.displayedImages)).toEqual(['background'])
    expect(core.displayedImages.background.src).toBe('event.png')
    await hide({ mode: 'cg' })
    expect(Object.keys(core.displayedImages).sort()).toEqual(['background', 'hero'])
    expect(core.displayedImages.background.src).toBe('room.jpg')
  })

  test('mode="cg" は、資料どおり name を書いてあっても消せる', async () => {
    const { core, show, hide } = setup()
    await show({ src: 'room.jpg', mode: 'bg' })
    await show({ src: 'event.png', mode: 'cg', name: 'cg_event' })
    await hide({ name: 'cg_event', mode: 'cg' })
    expect(core.displayedImages.background.src).toBe('room.jpg')
  })

  test('CG を続けて 2 回出しても、hide で最初の画面に戻る', async () => {
    const { core, show, hide } = setup()
    await show({ src: 'room.jpg', mode: 'bg' })
    await show({ src: 'hero.png', name: 'hero' })
    await show({ src: 'event1.png', mode: 'cg' })
    await show({ src: 'event2.png', mode: 'cg' })
    expect(core.displayedImages.background.src).toBe('event2.png')
    await hide({ mode: 'cg' })
    expect(Object.keys(core.displayedImages).sort()).toEqual(['background', 'hero'])
    expect(core.displayedImages.background.src).toBe('room.jpg')
  })

  test('CG を消したあとの背景は、次の CG でまた控えられる', async () => {
    const { core, show, hide } = setup()
    await show({ src: 'room.jpg', mode: 'bg' })
    await show({ src: 'event1.png', mode: 'cg' })
    await hide({ mode: 'cg' })
    await show({ src: 'event2.png', mode: 'cg' })
    await hide({ mode: 'cg' })
    expect(core.displayedImages.background.src).toBe('room.jpg')
  })

  test('transition="fade" は、消す画像ごとにフェードを呼ぶ', async () => {
    const { drawer, show, hide } = setup()
    await show({ src: 'c1.png', mode: 'cutin' })
    await hide({ mode: 'cutin', transition: 'fade', duration: 300 })
    expect(drawer.fadeImageOut).toHaveBeenCalledWith('c1.png', expect.anything(), 300)
  })

  test('name も mode も無いときは、何が足りないかを言って止まる', async () => {
    const { hide } = setup()
    await expect(hide({})).rejects.toThrow('requires "name"')
  })

  test('出ていない名前は Image not found', async () => {
    const { hide } = setup()
    await expect(hide({ name: 'nobody' })).rejects.toThrow('Image not found: nobody')
  })

  test('カットインが出ていないのに mode="cutin" で消そうとしたら止まる', async () => {
    const { hide } = setup()
    await expect(hide({ mode: 'cutin' })).rejects.toThrow('no cutin is shown')
  })
})
