// Core.bindUi / unbindUi が、id と挙動の対応を覚えることを確かめる（押したときの動きは uiActions.test.ts）
;(global as any).Image = class {
  src = ''
  onload: (() => void) | null = null
}
;(global as any).document = { createElement: () => ({ getContext: () => null }) }

import { Core } from './index'

const createCore = () => {
  const core: any = Object.create(Core.prototype)
  core.uiBindings = new Map()
  return core
}

describe('Core.bindUi', () => {
  test('id に関数やエンジンの操作の名前を結ぶ。# 付きでも同じ id として覚える', () => {
    const core = createCore()
    const fn = () => {}
    expect(core.bindUi('saveButton', fn)).toBe(core)
    core.bindUi('#autoButton', 'auto')
    expect(core.uiBindings.get('saveButton')).toBe(fn)
    expect(core.uiBindings.get('autoButton')).toBe('auto')
  })

  test('同じ id に結び直すと、あとの挙動に置き換わる。unbindUi で外れる', () => {
    const core = createCore()
    const a = () => {}
    const b = () => {}
    core.bindUi('menu', a).bindUi('menu', b)
    expect(core.uiBindings.get('menu')).toBe(b)
    core.unbindUi('#menu')
    expect(core.uiBindings.has('menu')).toBe(false)
  })

  test('id が空、挙動が関数でも決まった名前でもないときは、その場でエラーにする', () => {
    const core = createCore()
    expect(() => core.bindUi('', () => {})).toThrow('bindUi')
    expect(() => core.bindUi('x', 'quicksave')).toThrow('bindUi("x")')
    expect(() => core.bindUi('x', undefined)).toThrow('bindUi("x")')
    expect(core.uiBindings.size).toBe(0)
  })

  test('save・load・title も結べる。知らない名前のエラーには、使える名前が並ぶ', () => {
    const core = createCore()
    core.bindUi('saveButton', 'save').bindUi('loadButton', 'load').bindUi('titleButton', 'title')
    expect(core.uiBindings.get('saveButton')).toBe('save')
    expect(core.uiBindings.get('loadButton')).toBe('load')
    expect(core.uiBindings.get('titleButton')).toBe('title')
    expect(() => core.bindUi('x', 'menu')).toThrow('auto・skip・hide・log・save・load・title')
  })
})
