// ImageObject：<show opacity> などの効果が、描いた絵に反映されるか
// canvas の代わり。clearRect と drawImage を、そのときの filter・globalAlpha とともに順に記録する
type Op = { op: 'clear' } | { op: 'draw'; alpha: number; filter: string }

class MockImage {
  width = 100
  height = 200
  src = ''
}

function makeCtx() {
  const ops: Op[] = []
  const ctx: any = {
    filter: 'none',
    globalAlpha: 1,
    clearRect: () => ops.push({ op: 'clear' }),
    drawImage: () => ops.push({ op: 'draw', alpha: Number(ctx.globalAlpha), filter: ctx.filter }),
    save() {},
    restore() {},
    scale() {},
  }
  return { ctx, ops }
}

let current: ReturnType<typeof makeCtx>
;(global as any).Image = MockImage
;(global as any).document = {
  createElement: () => {
    current = makeCtx()
    return { width: 100, height: 200, getContext: () => current.ctx }
  },
}

import { ImageObject } from './ImageObject'

/** 最後に消したあとに描いたもの（= いまキャンバスに残っている絵） */
const visibleDraws = (ops: Op[]) => {
  const lastClear = ops.map((o) => o.op).lastIndexOf('clear')
  return ops.slice(lastClear + 1).filter((o): o is Extract<Op, { op: 'draw' }> => o.op === 'draw')
}

describe('ImageObject の不透明度', () => {
  test('setOpacity(0.5) のあと描くと、半透明の絵 1 枚だけが残る（不透明な絵が下に残らない）', () => {
    const image = new ImageObject()
    const { ops } = current
    image.setOpacity(0.5)
    image.draw() // drawer が毎フレーム呼ぶ
    const draws = visibleDraws(ops)
    expect(draws).toHaveLength(1)
    expect(draws[0].alpha).toBe(0.5)
  })

  test('文字列の値（属性のまま）でも効き、0〜1 に収める', () => {
    const image = new ImageObject()
    image.setOpacity('0.3' as any)
    expect(image.getOpacity()).toBe(0.3)
    image.setOpacity(5)
    expect(image.getOpacity()).toBe(1)
    image.setOpacity(-1)
    expect(image.getOpacity()).toBe(0)
  })

  test('左右反転して描いても、不透明度が掛かる', () => {
    const image = new ImageObject()
    const { ops } = current
    image.setOpacity(0.4)
    image.draw(true)
    const draws = visibleDraws(ops)
    expect(draws).toHaveLength(1)
    expect(draws[0].alpha).toBe(0.4)
  })
})

describe('ImageObject の効果の重ね掛け', () => {
  test('sepia・blur・opacity を重ねると、フィルタと不透明度が両方掛かった絵 1 枚になる', () => {
    const image = new ImageObject()
    const { ops } = current
    image.setSepia(80).setBlur(5).setOpacity(0.5)
    image.draw()
    const draws = visibleDraws(ops)
    expect(draws).toEqual([{ op: 'draw', alpha: 0.5, filter: 'sepia(80%) blur(5px)' }])
  })

  test('opacity を先に掛けてからフィルタを足しても、不透明度は残る', () => {
    const image = new ImageObject()
    const { ops } = current
    image.setOpacity(0.5).setMonochrome(100)
    const draws = visibleDraws(ops)
    expect(draws).toEqual([{ op: 'draw', alpha: 0.5, filter: 'grayscale(100%)' }])
  })

  test('clearFilter でフィルタは外れ、不透明度はそのまま', () => {
    const image = new ImageObject()
    const { ops } = current
    image.setSepia(100).setOpacity(0.5).clearFilter()
    expect(visibleDraws(ops)).toEqual([{ op: 'draw', alpha: 0.5, filter: 'none' }])
    // 外したあとに足したフィルタに、前のフィルタが混ざらない
    image.setBlur(2)
    expect(visibleDraws(ops)).toEqual([{ op: 'draw', alpha: 0.5, filter: 'blur(2px)' }])
  })

  test('効果を掛けていない画像は、不透明のまま描く', () => {
    const image = new ImageObject()
    const { ops } = current
    image.draw()
    expect(visibleDraws(ops)).toEqual([{ op: 'draw', alpha: 1, filter: 'none' }])
  })
})
