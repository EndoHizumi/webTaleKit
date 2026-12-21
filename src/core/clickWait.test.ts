// Core.clickWait：待っているあいだ isClickWaiting が true になり、clickWait:start / clickWait:end を出す
;(global as any).Image = class {}
;(global as any).document = { createElement: () => ({ getContext: () => null }) }

import { Core } from './index'
import { EventBus } from '../utils/eventBus'

describe('Core.clickWait', () => {
  test('入るときに clickWait:start、クリックで抜けるときに clickWait:end を出す', async () => {
    jest.useFakeTimers()
    const core: any = Object.create(Core.prototype)
    core.eventBus = new EventBus()
    core.drawer = { setVisibility: jest.fn() }
    core.isNext = false
    core.isAuto = false
    core.isSkip = false
    const seen: string[] = []
    core.eventBus.on('clickWait:start', () => void seen.push(`start:${core.isClickWaiting}`))
    core.eventBus.on('clickWait:end', () => void seen.push(`end:${core.isClickWaiting}`))

    const done = core.clickWait()
    await Promise.resolve()
    await Promise.resolve()
    expect(core.isClickWaiting).toBe(true)
    expect(seen).toEqual(['start:true'])

    core.isNext = true
    await jest.advanceTimersByTimeAsync(500)
    await done
    expect(seen).toEqual(['start:true', 'end:false'])
    expect(core.isNext).toBe(false)
    expect(core.drawer.setVisibility).toHaveBeenLastCalledWith('#waitCircle', false)
    jest.useRealTimers()
  })

  test('待ちに入る前のクリック（背景のフェード中など）では、次のクリック待ちを抜けない', async () => {
    jest.useFakeTimers()
    const core: any = Object.create(Core.prototype)
    core.eventBus = new EventBus()
    core.drawer = { setVisibility: jest.fn() }
    core.isAuto = false
    core.isSkip = false
    // 前の文のクリック待ちのあと、<show transition="fade"> の最中に押されたクリック
    core.isNext = true

    let resolved = false
    const done = core.clickWait().then(() => {
      resolved = true
    })
    await jest.advanceTimersByTimeAsync(1500)
    expect(resolved).toBe(false)
    expect(core.isClickWaiting).toBe(true)

    // 待ちに入ってからのクリックでは抜ける
    core.isNext = true
    await jest.advanceTimersByTimeAsync(500)
    await done
    expect(resolved).toBe(true)
    jest.useRealTimers()
  })
})
