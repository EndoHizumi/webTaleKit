// <say voice>：ボイスが鳴り、ゲームが止まらない。BGM は止めず、次のセリフのボイスで前のボイスは止まる
;(global as any).Image = class {}
;(global as any).document = { createElement: () => ({ getContext: () => null }) }

// Web Audio の代わり。鳴らした音（source）を順に覚える
const sources: any[] = []
class MockAudioContext {
  destination = {}
  createBufferSource() {
    const source: any = { buffer: null, loop: false, connect: jest.fn(), disconnect: jest.fn(), start: jest.fn(), stop: jest.fn() }
    sources.push(source)
    return source
  }
  async decodeAudioData(data: any) {
    return { decoded: data }
  }
}
;(global as any).AudioContext = MockAudioContext
;(global as any).fetch = jest.fn(async (src: string) => ({ arrayBuffer: async () => src }))

import { Core } from '../core/index'
import { SayHandler, SAY_VOICE_NAME } from './SayHandler'
import { SoundHandler } from './SoundHandler'
import { ExecutionContext } from '../core/CommandRegistry'

function makeGame() {
  const core: any = Object.create(Core.prototype)
  core.usedSounds = {}
  core.bgm = null
  core.checkResourceExists = jest.fn(async () => true)
  core.textHandler = jest.fn(async () => {})
  const context = { core, scenarioManager: { setHistory: jest.fn() } } as unknown as ExecutionContext
  core.soundHandler = (line: any) => new SoundHandler().execute(line, context)
  const say = (line: any) => new SayHandler().execute({ type: 'say', content: ['「こんにちは」'], ...line }, context)
  return { core, say }
}

beforeEach(() => {
  sources.length = 0
})

describe('<say voice>', () => {
  test('ボイスを読み込んで鳴らし、セリフも出す（エラーで止まらない）', async () => {
    const { core, say } = makeGame()
    await expect(say({ name: '燈火', voice: './voice/touka_01.mp3' })).resolves.toBeUndefined()
    expect(core.checkResourceExists).toHaveBeenCalledWith('./voice/touka_01.mp3')
    expect(global.fetch).toHaveBeenCalledWith('./voice/touka_01.mp3')
    const voice = core.usedSounds[SAY_VOICE_NAME].audio
    expect(voice.src).toBe('./voice/touka_01.mp3')
    expect(sources.some((s) => s.start.mock.calls.length === 1)).toBe(true)
    expect(core.textHandler).toHaveBeenCalledWith(expect.objectContaining({ name: '燈火', content: ['「こんにちは」'] }))
  })

  test('流れている BGM は止めない', async () => {
    const { core, say } = makeGame()
    const bgm = { isPlaying: true, stop: jest.fn() }
    core.bgm = bgm
    await say({ name: '燈火', voice: './voice/touka_01.mp3' })
    expect(bgm.stop).not.toHaveBeenCalled()
    expect(core.bgm).toBe(bgm)
  })

  test('次のセリフのボイスが鳴ると、前のボイスは止まる（重ならない）', async () => {
    const { core, say } = makeGame()
    await say({ name: '燈火', voice: './voice/touka_01.mp3' })
    const first = sources.find((s) => s.start.mock.calls.length === 1)
    await say({ name: '燈火', voice: './voice/touka_02.mp3' })
    expect(first.stop).toHaveBeenCalled()
    expect(core.usedSounds[SAY_VOICE_NAME].audio.src).toBe('./voice/touka_02.mp3')
  })

  test('voice が無いときは、音に触らない', async () => {
    const { core, say } = makeGame()
    await say({ name: '燈火' })
    expect(core.checkResourceExists).not.toHaveBeenCalled()
    expect(core.usedSounds).toEqual({})
  })
})

describe('getSoundObject', () => {
  test('src が無く path・voice だけでも読み込める（undefined.split で落ちない）', async () => {
    const { core } = makeGame()
    await expect(core.getSoundObject({ path: './se/door.mp3' })).resolves.toMatchObject({ src: './se/door.mp3' })
    await expect(core.getSoundObject({ voice: './voice/a.mp3' })).resolves.toMatchObject({ src: './voice/a.mp3' })
  })
})
