// スキップ中の <wait>→<jump> の待ちのループ：ブラウザに制御を返し、固まらない
;(global as any).Image = class {}
;(global as any).document = { createElement: () => ({ getContext: () => null }) }

import { Core } from './index'
import { ScenarioManager } from './scenarioManager'
import { EventBus } from '../utils/eventBus'
import { CommandRegistry } from './CommandRegistry'
import { registerBuiltinCommands } from '../commands'

// <label name="loop"/> <wait time="500"/> <jump to="loop" if="!done"/> <text>抜けた</text>
const loopScenario = () => [
  { type: 'label', name: 'loop' },
  { type: 'wait', time: '500' },
  { type: 'jump', to: 'loop', if: '!done' },
  { type: 'text', content: ['抜けた'] },
]


describe('スキップ中の待ちのループ', () => {
  test('スキップ中でも、ループの途中でイベントループ（setTimeout）に制御が返る', async () => {
    // wait・jump・label は本物のハンドラで動かす
    const core: any = Object.create(Core.prototype)
    core.eventBus = new EventBus()
    core.commandRegistry = new CommandRegistry()
    registerBuiltinCommands(core.commandRegistry)
    core.drawer = { setVisibility: jest.fn() }
    core.isNext = false
    core.isAuto = false
    core.isSkip = true
    core.sceneFile = { done: false }
    core.sceneBinding = undefined
    core.scenarioManager = new ScenarioManager()
    core.scenarioManager.setScenario(loopScenario(), 'scene1')
    // 最後の text だけは数えるだけにする
    core.commandRegistry.register('text', { execute: jest.fn(async () => {}) })
    // 画面のクリックの代わり：タイマー（マクロタスク）で、ループを抜ける条件を立てる
    let timerFired = false
    setTimeout(() => {
      timerFired = true
      core.sceneFile.done = true
    }, 0)
    // 譲らなければタイマーが動かず抜けられないので、行数で打ち切って確かめる
    let steps = 0
    const hasNext = core.scenarioManager.hasNext.bind(core.scenarioManager)
    core.scenarioManager.hasNext = () => steps++ < 200000 && hasNext()
    await core.runScenarioLoop()
    expect(timerFired).toBe(true)
    expect(steps).toBeLessThan(200000)
  })
})

describe('yieldToBrowser', () => {
  afterEach(() => jest.restoreAllMocks())

  test('続けて動いた時間が短いうちは譲らない（スキップを遅くしない）', async () => {
    const core: any = Object.create(Core.prototype)
    let now = 1000
    jest.spyOn(Date, 'now').mockImplementation(() => now)
    const timeout = jest.spyOn(global, 'setTimeout')
    await core.yieldToBrowser()
    now += 5
    await core.yieldToBrowser()
    expect(timeout).not.toHaveBeenCalled()
    now += 20
    await core.yieldToBrowser()
    expect(timeout).toHaveBeenCalledTimes(1)
  })
})
