// Core.waitHandler：オートで待っているあいだにオートが切れたら、時間が来ても進めない
;(global as any).Image = class {}
;(global as any).document = { createElement: () => ({ getContext: () => null }) }

import { Core } from './index'
import { EventBus } from '../utils/eventBus'

const makeCore = () => {
  const core: any = Object.create(Core.prototype)
  core.eventBus = new EventBus()
  core.drawer = { setVisibility: jest.fn() }
  core.isNext = false
  core.isAuto = true
  core.isSkip = false
  return core
}

describe('オートの待ち', () => {
  beforeEach(() => jest.useFakeTimers())
  afterEach(() => jest.useRealTimers())

  test('オートのままなら、1.5 秒で次へ進む', async () => {
    const core = makeCore()
    let done = false
    core.waitHandler({}).then(() => (done = true))
    await jest.advanceTimersByTimeAsync(1400)
    expect(done).toBe(false)
    await jest.advanceTimersByTimeAsync(100)
    expect(done).toBe(true)
  })

  test('待っているあいだにオートを切る（ログを開く）と、時間が来ても進まない。オートが戻ると進む', async () => {
    const core = makeCore()
    let done = false
    core.waitHandler({}).then(() => (done = true))
    await jest.advanceTimersByTimeAsync(500)
    core.isAuto = false // ログ・隠すを開いた
    await jest.advanceTimersByTimeAsync(5000)
    expect(done).toBe(false)
    expect(core.isClickWaiting).toBe(true)
    core.isAuto = true // 閉じて、オートが戻った
    await jest.advanceTimersByTimeAsync(500)
    expect(done).toBe(true)
  })

  test('オートを切ったあとは、クリックで進む', async () => {
    const core = makeCore()
    let done = false
    core.waitHandler({}).then(() => (done = true))
    await jest.advanceTimersByTimeAsync(100)
    core.isAuto = false
    await jest.advanceTimersByTimeAsync(2000)
    expect(done).toBe(false)
    core.isNext = true
    await jest.advanceTimersByTimeAsync(500)
    expect(done).toBe(true)
  })

  test('待っているあいだにスキップが入ったら、すぐ進む', async () => {
    const core = makeCore()
    let done = false
    core.waitHandler({}).then(() => (done = true))
    await jest.advanceTimersByTimeAsync(100)
    core.isSkip = true
    await jest.advanceTimersByTimeAsync(50)
    expect(done).toBe(true)
  })

  test('時間を指定した待ち（wait="800"）は、これまでどおりその時間だけ待つ', async () => {
    const core = makeCore()
    let done = false
    core.waitHandler({ wait: '800' }).then(() => (done = true))
    await jest.advanceTimersByTimeAsync(799)
    expect(done).toBe(false)
    await jest.advanceTimersByTimeAsync(1)
    expect(done).toBe(true)
  })
})
