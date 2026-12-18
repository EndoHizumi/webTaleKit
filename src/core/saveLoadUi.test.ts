// 画面のセーブ・ロードの窓と「タイトルへ」から呼ばれる、Core の側（押したときの窓の動きは uiActions.test.ts）
;(global as any).Image = class {}
;(global as any).document = { createElement: () => ({ getContext: () => null }) }

import { Core } from './index'
import { ScenarioManager } from './scenarioManager'
import { EventBus } from '../utils/eventBus'
import { CommandRegistry } from './CommandRegistry'
import { registerBuiltinCommands } from '../commands'

// store の代わり（save_<枠> にセーブデータが入る。本物と同じく、キーはオブジェクトのプロパティにもなる）
function fakeStore() {
  const store: any = {
    set(k: string, v: any) {
      this[k] = JSON.parse(JSON.stringify(v))
    },
    get(k: string) {
      return this[k]
    },
    remove(k: string) {
      delete this[k]
    },
  }
  Object.defineProperties(store, {
    set: { enumerable: false },
    get: { enumerable: false },
    remove: { enumerable: false },
  })
  return store
}

// 組み込みのタグを差し替える（上書きの警告は出さない）
function override(core: any, tag: string, handler: any) {
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
  core.commandRegistry.register(tag, handler)
  warn.mockRestore()
}

function createCore(engineConfig: any = {}) {
  const core: any = Object.create(Core.prototype)
  core.engineConfig = engineConfig
  core.eventBus = new EventBus()
  core.commandRegistry = new CommandRegistry()
  registerBuiltinCommands(core.commandRegistry)
  core.drawer = { setVisibility: jest.fn(), isSkip: false }
  core.isNext = false
  core.isAuto = false
  core.isSkip = false
  core.loopGeneration = 0
  core.sceneFile = {}
  core.sceneConfig = { name: 'cafe' }
  core.displayedImages = {}
  core.usedSounds = {}
  core.bgm = null
  core.store = fakeStore()
  core.scenarioManager = new ScenarioManager()
  return core
}

describe('engineConfig の saveSlots・titleScene', () => {
  test('枠の数は saveSlots（無い・おかしいときは 6）', () => {
    expect(createCore().getSlotCount()).toBe(6)
    expect(createCore({ saveSlots: 8 }).getSlotCount()).toBe(8)
    expect(createCore({ saveSlots: 0 }).getSlotCount()).toBe(6)
  })

  test('タイトルのシーンは titleScene（無ければ title）', () => {
    expect(createCore().getTitleScene()).toBe('title')
    expect(createCore({ titleScene: 'menu' }).getTitleScene()).toBe('menu')
  })
})

describe('saveFromUi', () => {
  test('枠の名前（数でも文字列でも）で save_<枠> に入り、hasSave・getSaveSlot は 1 と "1" で同じものを見る。セーブしましたの文は出さない', async () => {
    const core = createCore()
    core.textHandler = jest.fn()
    core.scenarioManager.setScenario([{ type: 'text', content: ['a'] }], 'cafe')
    await core.saveFromUi(1)
    expect(core.store.save_1.slot).toBe('1')
    expect(core.hasSave(1)).toBe(true)
    expect(core.hasSave('1')).toBe(true)
    expect(core.getSaveSlot(1)).toEqual(core.getSaveSlot('1'))
    expect(core.getSaveSlot('1').sceneName).toBe('cafe')
    expect(core.textHandler).not.toHaveBeenCalled()
  })

  test('文のクリック待ちのあいだにセーブすると、その文からやり直せる位置を記録し、ログからその文を外す', async () => {
    const core = createCore()
    core.scenarioManager.setScenario(
      [
        { type: 'text', content: ['1行目'] },
        { type: 'say', name: 'A', content: ['2行目'] },
        { type: 'text', content: ['3行目'] },
      ],
      'cafe',
    )
    core.scenarioManager.addBacklog({ name: '', text: '1行目' })
    core.scenarioManager.addBacklog({ name: 'A', text: '2行目' })
    // runScenario が 2 行目を next() で取り出し、クリック待ちになっているところ
    core.scenarioManager.setIndex(2)
    core.isRunningCommand = true
    await core.saveFromUi('2')
    const data = core.store.save_2
    expect(data.scenarioManager.currentIndex).toBe(1)
    expect(data.scenarioManager.progress.currentIndex).toBe(1)
    expect(data.scenarioManager.backlog).toEqual([{ name: '', text: '1行目' }])
  })

  test('選択肢を選んでいるあいだにセーブすると、選択肢からやり直せる位置になる（ログはそのまま）', async () => {
    const core = createCore()
    core.scenarioManager.setScenario([{ type: 'text', content: ['a'] }, { type: 'choice', content: [] }], 'cafe')
    core.scenarioManager.addBacklog({ name: '', text: 'a' })
    core.scenarioManager.setIndex(2)
    core.isRunningCommand = true
    await core.saveFromUi(3)
    expect(core.store.save_3.scenarioManager.currentIndex).toBe(1)
    expect(core.store.save_3.scenarioManager.backlog).toEqual([{ name: '', text: 'a' }])
  })

  test('タグを実行していないとき（シナリオの終わりなど）は、今の位置のまま', async () => {
    const core = createCore()
    core.scenarioManager.setScenario([{ type: 'text', content: ['a'] }], 'cafe')
    core.scenarioManager.setIndex(1)
    core.isRunningCommand = false
    await core.saveFromUi(1)
    expect(core.store.save_1.scenarioManager.currentIndex).toBe(1)
  })
})

describe('goTitle・loadFromUi', () => {
  test('goTitle は titleScene へ <route> と同じ処理で移り、そこからシナリオを回し直す', async () => {
    const core = createCore({ titleScene: 'menu' })
    core.scenarioManager.setScenario([], 'cafe')
    const route = jest.fn(async (cmd: any) => core.scenarioManager.setScenario([], cmd.to))
    override(core, 'route', { execute: route })
    const loop = jest.spyOn(core, 'runScenarioLoop').mockResolvedValue(undefined)
    await core.goTitle()
    expect(route).toHaveBeenCalledTimes(1)
    expect(route.mock.calls[0][0]).toMatchObject({ type: 'route', to: 'menu' })
    expect(loop).toHaveBeenCalledTimes(1)
  })

  test('いまタイトルのシーンにいるときは、何もしない', async () => {
    const core = createCore()
    core.scenarioManager.setScenario([], 'title')
    const route = jest.fn(async () => {})
    override(core, 'route', { execute: route })
    await core.goTitle()
    expect(route).not.toHaveBeenCalled()
  })

  test('loadFromUi は <load> と同じ処理でロードする。セーブの無い枠では何もしない', async () => {
    const core = createCore()
    const load = jest.fn(async () => {})
    override(core, 'load', { execute: load })
    jest.spyOn(core, 'runScenarioLoop').mockResolvedValue(undefined)
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    await core.loadFromUi(2)
    expect(load).not.toHaveBeenCalled()
    core.store.set('save_2', { slot: '2' })
    await core.loadFromUi(2)
    expect(load).toHaveBeenCalledTimes(1)
    expect((load.mock.calls[0] as any[])[0]).toMatchObject({ type: 'load', slot: '2' })
    warn.mockRestore()
  })

  test('ロードが失敗しても console.warn に出し、シナリオは回し直す', async () => {
    const core = createCore()
    core.store.set('save_1', { slot: '1' })
    override(core, 'load', {
      execute: async () => {
        throw new Error('boom')
      },
    })
    const loop = jest.spyOn(core, 'runScenarioLoop').mockResolvedValue(undefined)
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    await core.loadFromUi(1)
    expect(warn).toHaveBeenCalled()
    expect(loop).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  test('前のシーンのクリック待ちは捨て、新しいループのクリックを横取りしない', async () => {
    jest.useFakeTimers()
    const core = createCore()
    core.eventBus = { emit: jest.fn(async () => []) }
    // 前のシーンのクリック待ち
    let oldDone = false
    core.clickWait().then(() => (oldDone = true))
    await Promise.resolve()
    core.loopGeneration += 1 // jumpFromUi が進める
    // 新しいループのクリック待ち
    let newDone = false
    core.clickWait().then(() => (newDone = true))
    await Promise.resolve()
    core.isNext = true
    await jest.advanceTimersByTimeAsync(600)
    expect(newDone).toBe(true)
    expect(oldDone).toBe(false)
    jest.useRealTimers()
  })

  test('前のループは、ロードのあと次のタグへ進まない', async () => {
    const core = createCore()
    core.scenarioManager.setScenario([{ type: 'a' }, { type: 'b' }], 'cafe')
    const ran: string[] = []
    let release: () => void = () => {}
    core.commandRegistry.register('a', {
      execute: () => {
        ran.push('a')
        return new Promise<void>((r) => (release = r))
      },
    })
    core.commandRegistry.register('b', { execute: async () => void ran.push('b') })
    const oldLoop = core.runScenarioLoop()
    await Promise.resolve()
    core.loopGeneration += 1
    release()
    await oldLoop
    expect(ran).toEqual(['a'])
  })
})
