// executeCode() が例外を投げても、例外より前の代入は残る（#243）
;(global as any).Image = class {}
;(global as any).document = { createElement: () => ({ getContext: () => null }) }

import { Core } from './index'

function makeCore(sceneFile: Record<string, any>) {
  const core: any = Object.create(Core.prototype)
  core.sceneFile = sceneFile
  core.sceneBinding = undefined
  return core
}

test('例外の前に代入したプリミティブとオブジェクトの変更が両方残り、例外は伝わる', () => {
  const core = makeCore({ count: 0, obj: { value: 0 } })
  expect(() => core.executeCode('count = 1; obj.value = 1; throw new Error("boom")')).toThrow('Error executing code: boom')
  expect(core.sceneFile.count).toBe(1)
  expect(core.sceneFile.obj.value).toBe(1)
})
