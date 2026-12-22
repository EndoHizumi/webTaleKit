// Drawer.drawText のページ送り：窓に入りきらない文は、いっぱいになったところで待ち、窓を消して続きを出す
// jest には画面の寸法が無いので、「あふれたか」（textOverflows）と「行頭はどこか」（findLineStart）は差し替えて確かめる
import { Drawer } from './drawer'
import { Core } from './index'
import { EventBus } from '../utils/eventBus'

class FakeText {
  nodeType = 3
  textContent = ''
  parent: FakeEl | null = null
}

class FakeEl {
  nodeType = 1
  childNodes: any[] = []
  dataset: Record<string, string> = {}
  style: Record<string, string> = {}
  parentElement: FakeEl | null = null
  private ownText = ''
  constructor(public tagName: string) {}
  appendChild(node: any) {
    node.parent = this
    node.parentElement = this
    this.childNodes.push(node)
    return node
  }
  remove() {
    const list = this.parentElement?.childNodes
    if (list) list.splice(list.indexOf(this), 1)
  }
  cloneNode() {
    const copy = new FakeEl(this.tagName)
    copy.dataset = { ...this.dataset }
    copy.style = { ...this.style }
    return copy
  }
  set innerHTML(value: string) {
    if (value === '') this.childNodes = []
  }
  set textContent(value: string) {
    this.childNodes = []
    this.ownText = value
  }
  get textContent(): string {
    return this.ownText + this.childNodes.map((n) => n.textContent).join('')
  }
  getBoundingClientRect() {
    return { height: 100, bottom: 100 }
  }
}

// 見えている本文（ルビの読みは除く）
const visible = (node: any): string =>
  node.nodeType === 3 ? node.textContent : node.tagName === 'RT' ? '' : node.childNodes.map(visible).join('')

;(global as any).document = {
  createTextNode: () => new FakeText(),
  createElement: (tag: string) => new FakeEl(tag.toUpperCase()),
  createRange: () => ({}),
}

// capacity 文字（コードポイント）までしか入らない窓
const setup = (capacity = 5) => {
  const drawer: any = Object.create(Drawer.prototype)
  const win = new FakeEl('DIV')
  const view = new FakeEl('P')
  win.appendChild(view)
  drawer.messageText = view
  drawer.isSkip = false
  drawer.readySkip = false
  drawer.pageGaveUp = false
  const pages: string[] = []
  drawer.pageWait = jest.fn(async () => void pages.push(visible(view)))
  drawer.textOverflows = () => Array.from(visible(view)).length > capacity
  drawer.findLineStart = (_node: any, shown: string[]) => shown.length - 1
  return { drawer, win, view, pages }
}

describe('Drawer.drawText のページ送り', () => {
  test('窓がいっぱいになったら待ち、窓を消して続きを出す', async () => {
    const { drawer, view, pages } = setup(5)
    await drawer.drawText('あいうえおかきくけこさ', 0)
    expect(pages).toEqual(['あいうえお', 'かきくけこ'])
    expect(visible(view)).toBe('さ')
  })

  test('入りきる文では待たない', async () => {
    const { drawer, view } = setup(5)
    await drawer.drawText('あいうえお', 0)
    expect(drawer.pageWait).not.toHaveBeenCalled()
    expect(visible(view)).toBe('あいうえお')
  })

  test('pageWait が入っていなければ送らない（Drawer だけで使う場合）', async () => {
    const { drawer, view } = setup(5)
    drawer.pageWait = null
    await drawer.drawText('あいうえおかきく', 0)
    expect(visible(view)).toBe('あいうえおかきく')
  })

  test('窓に data-wtk-overflow="scroll" があれば送らない', async () => {
    const { drawer, win, view } = setup(5)
    win.dataset.wtkOverflow = 'scroll'
    await drawer.drawText('あいうえおかきく', 0)
    expect(drawer.pageWait).not.toHaveBeenCalled()
    expect(visible(view)).toBe('あいうえおかきく')
  })

  test('あふれた行の頭が前の文字なら、その文字から次のページへ送る（禁則・英単語の折り返し）', async () => {
    const { drawer, view, pages } = setup(5)
    // 最後の 2 文字が同じ行にある（前の文字ごと次の行へ落ちた）
    drawer.findLineStart = (_node: any, shown: string[]) => shown.length - 2
    await drawer.drawText('あいうえお。', 0)
    expect(pages).toEqual(['あいうえ'])
    expect(visible(view)).toBe('お。')
  })

  test('次のページへ送る文字は、送る前のページに一度も見せない（ちらつき）', async () => {
    const { drawer, view } = setup(5)
    // あふれたら、手前の 1 文字も一緒に次の行へ落ちる
    drawer.findLineStart = (_node: any, shown: string[]) => shown.length - 2
    // 文字送りの待ち（sleep）のあいだに見えている本文を拾う
    const seen: string[] = []
    let turned = false
    drawer.pageWait = jest.fn(async () => void (turned = true))
    const timer = setInterval(() => !turned && seen.push(visible(view)), 1)
    await drawer.drawText('あいうえおかき', 20)
    clearInterval(timer)
    expect(seen.length).toBeGreaterThan(0)
    expect(seen).toContain('あいうえ')
    expect(seen).not.toContain('あいうえお')
    expect(visible(view)).toBe('おかき')
  })

  test('英文の折り返しで、ページの頭に半角スペースを持ち越さない', async () => {
    const { drawer, view, pages } = setup(5)
    await drawer.drawText('abcde fgh', 0)
    expect(pages).toEqual(['abcde'])
    expect(visible(view)).toBe('fgh')
  })

  test('前の区切りの文字が残っていれば、区切りの頭で送る', async () => {
    const { drawer, view, pages } = setup(5)
    await drawer.drawText('あいうえお', 0)
    await drawer.drawText('かき', 0)
    expect(pages).toEqual(['あいうえお'])
    expect(visible(view)).toBe('かき')
  })

  test('色つきの入れ物は、次のページで同じものを作り直して続ける', async () => {
    const { drawer, view, pages } = setup(5)
    const span = new FakeEl('SPAN')
    span.style.color = 'red'
    await drawer.drawText('あいうえおかき', 0, span as any)
    expect(pages).toEqual(['あいうえお'])
    expect(view.childNodes).toHaveLength(1)
    const next = view.childNodes[0]
    expect(next).not.toBe(span)
    expect(next.tagName).toBe('SPAN')
    expect(next.style.color).toBe('red')
    expect(visible(next)).toBe('かき')
  })

  test('ルビは途中で割らず、読みごと次のページへ送る', async () => {
    const { drawer, view, pages } = setup(5)
    await drawer.drawText('あいう', 0)
    const ruby = new FakeEl('RUBY')
    ruby.dataset.rubyText = 'よみ'
    await drawer.drawText('漢字読', 0, ruby as any)
    expect(pages).toEqual(['あいう'])
    expect(view.childNodes).toHaveLength(1)
    const next = view.childNodes[0]
    expect(next.tagName).toBe('RUBY')
    expect(visible(next)).toBe('漢字読')
    expect(next.childNodes.filter((n: any) => n.tagName === 'RT').map((n: any) => n.textContent)).toEqual(['よみ'])
  })

  test('クリックで残りを一気に出しても、ページの終わりで止まる。送ったあとは一気に出さない', async () => {
    const { drawer, view, pages } = setup(5)
    drawer.isSkip = true
    drawer.readySkip = true
    await drawer.drawText('あいうえおかきくけこさ', 0)
    expect(pages).toEqual(['あいうえお', 'かきくけこ'])
    expect(visible(view)).toBe('さ')
    expect(drawer.isSkip).toBe(false)
  })

  test('1 文字も入らない窓では待たずに全部出す（送り続けない）', async () => {
    const { drawer, view } = setup(0)
    await drawer.drawText('あいうえお', 0)
    expect(drawer.pageWait).not.toHaveBeenCalled()
    expect(visible(view)).toBe('あいうえお')
    // 窓を消すと、また測るようになる
    drawer.clearText()
    expect(drawer.pageGaveUp).toBe(false)
  })

  test('絵文字（サロゲートペア）を途中で割らない', async () => {
    const { drawer, view, pages } = setup(2)
    await drawer.drawText('😀😁😂', 0)
    expect(pages).toEqual(['😀😁'])
    expect(visible(view)).toBe('😂')
  })
})

describe('Core.waitPage', () => {
  const makeCore = () => {
    const core: any = Object.create(Core.prototype)
    core.eventBus = new EventBus()
    core.drawer = { setVisibility: jest.fn() }
    core.isNext = false
    core.isAuto = false
    core.isSkip = false
    core.isPageWaiting = false
    return core
  }

  test('クリックで抜け、クリックの受け口を元に戻す。clickWait:start に page: true が付く', async () => {
    jest.useFakeTimers()
    const core = makeCore()
    const flushText = () => {}
    core.onNextHandler = flushText
    // 前のクリックが残っていても、それでは進まない
    core.isNext = true
    const seen: any[] = []
    core.eventBus.on('clickWait:start', (data: any) => void seen.push(data))

    let done = false
    const waiting = core.waitPage().then(() => (done = true))
    await jest.advanceTimersByTimeAsync(600)
    expect(done).toBe(false)
    expect(core.isPageWaiting).toBe(true)
    expect(seen).toEqual([{ page: true }])

    core.onNextHandler()
    await jest.advanceTimersByTimeAsync(500)
    await waiting
    expect(core.isPageWaiting).toBe(false)
    expect(core.onNextHandler).toBe(flushText)
    expect(core.isNext).toBe(false)
    jest.useRealTimers()
  })

  test('スキップ中は待たない', async () => {
    const core = makeCore()
    core.isSkip = true
    await core.waitPage()
    expect(core.drawer.setVisibility).not.toHaveBeenCalled()
  })

  test('文の終わりのクリック待ちは page: false', async () => {
    jest.useFakeTimers()
    const core = makeCore()
    const seen: any[] = []
    core.eventBus.on('clickWait:start', (data: any) => void seen.push(data))
    const waiting = core.clickWait()
    core.isNext = true
    await jest.advanceTimersByTimeAsync(500)
    await waiting
    expect(seen).toEqual([{ page: false }])
    jest.useRealTimers()
  })
})

describe('Drawer.drawText の「残りを一気に出す」', () => {
  // 約束が、タイマーを進めずに（文字送りを待たずに）終わったか
  const settledWithoutTimers = async (promise: Promise<void>) => {
    let done = false
    promise.then(() => {
      done = true
    })
    for (let n = 0; n < 50; n++) await Promise.resolve()
    return done
  }

  test('文字送り中のクリックで、<br> や色の区切りの先も一気に出す', async () => {
    jest.useFakeTimers()
    const { drawer, view } = setup(100)
    // 1 つめの区切りを出している途中でクリックされた
    drawer.isSkip = true
    drawer.readySkip = true
    expect(await settledWithoutTimers(drawer.drawText('あいうえお', 1000))).toBe(true)
    // <br> の先の区切り・色つきの区切りも、待たずに出る
    expect(await settledWithoutTimers(drawer.drawText('かきくけこ', 1000))).toBe(true)
    const span = new FakeEl('SPAN')
    expect(await settledWithoutTimers(drawer.drawText('さしす', 1000, span as any))).toBe(true)
    expect(visible(view)).toBe('あいうえおかきくけこさしす')
    jest.useRealTimers()
  })

  test('次の文（clearText）では、また 1 文字ずつ出す', async () => {
    jest.useFakeTimers()
    const { drawer, view } = setup(100)
    drawer.isSkip = true
    drawer.readySkip = true
    await settledWithoutTimers(drawer.drawText('あいうえお', 1000))
    drawer.clearText()
    const next = drawer.drawText('かきく', 1000)
    expect(await settledWithoutTimers(next)).toBe(false)
    expect(visible(view)).toBe('か')
    await jest.advanceTimersByTimeAsync(3000)
    await next
    expect(visible(view)).toBe('かきく')
    jest.useRealTimers()
  })
})
