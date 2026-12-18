import {
  bindUiActions,
  renderBacklogHtml,
  renderSaveLoadHtml,
  formatSaveDate,
  normalizeSlotCount,
  syncActionButtons,
  isActionKey,
  findBound,
  UiBindings,
  UiActionHost,
} from './uiActions'
import type { SaveSlotSummary } from '../utils/saveSlots'

// ---- テスト用の小さな DOM（このテストで使うセレクタだけを解釈する） ----
type Listener = { fn: (e: any) => void; capture: boolean }
class FakeEl {
  id = ''
  attrs: Record<string, string> = {}
  // 本物の DOM と同じく、インラインの visibility は最初は空文字
  style: Record<string, string> = { visibility: '' }
  children: FakeEl[] = []
  parent: FakeEl | null = null
  get parentElement() {
    return this.parent
  }
  listeners: Record<string, Listener[]> = {}
  innerHTMLValue = ''
  scrollTop = 0
  scrollHeight = 100
  ownerDocument: any = null
  classList = {
    set: new Set<string>(),
    add: (c: string) => this.classList.set.add(c),
    remove: (c: string) => this.classList.set.delete(c),
    contains: (c: string) => this.classList.set.has(c),
    toggle: (c: string, on?: boolean) => {
      const v = on ?? !this.classList.set.has(c)
      if (v) this.classList.set.add(c)
      else this.classList.set.delete(c)
      return v
    },
  }
  constructor(opts: { id?: string; cls?: string[]; attrs?: Record<string, string> } = {}) {
    this.id = opts.id || ''
    for (const c of opts.cls || []) this.classList.add(c)
    this.attrs = { ...(opts.attrs || {}) }
  }
  // className に入れたら classList にも入る（本物の DOM と同じ）
  set className(v: string) {
    this.classList.set = new Set(v.split(/\s+/).filter(Boolean))
  }
  get className() {
    return Array.from(this.classList.set).join(' ')
  }
  set innerHTML(v: string) {
    this.innerHTMLValue = v
    // 読み返しの窓の中身から、テストで使う要素だけを作る
    this.children = []
    if (v.includes('wtk-backlog-list')) this.append(new FakeEl({ cls: ['wtk-backlog-list'] }))
    if (v.includes('wtk-backlog-close')) this.append(new FakeEl({ cls: ['wtk-backlog-close'] }))
    // セーブ・ロードの窓：枠のボタン（data-slot・disabled・クラス）と閉じるボタン
    for (const m of Array.from(v.matchAll(/<button type="button" class="([^"]*)" data-slot="([^"]*)"( disabled)?>/g))) {
      const attrs: Record<string, string> = { 'data-slot': m[2] }
      if (m[3]) attrs.disabled = ''
      this.append(new FakeEl({ cls: m[1].split(' '), attrs }))
    }
    if (v.includes('wtk-saveload-close')) this.append(new FakeEl({ cls: ['wtk-saveload-close'] }))
  }
  hasAttribute(k: string) {
    return k in this.attrs
  }
  get disabled() {
    return 'disabled' in this.attrs
  }
  focused = false
  focus() {
    this.focused = true
  }
  get innerHTML() {
    return this.innerHTMLValue
  }
  append(c: FakeEl) {
    c.parent = this
    this.children.push(c)
    return c
  }
  appendChild(c: FakeEl) {
    return this.append(c)
  }
  remove() {
    if (this.parent) this.parent.children = this.parent.children.filter((x) => x !== this)
    this.parent = null
  }
  getAttribute(k: string) {
    return this.attrs[k] ?? null
  }
  setAttribute(k: string, v: string) {
    this.attrs[k] = v
  }
  matches(sel: string): boolean {
    return sel.split(',').some((part) => {
      const s = part.trim()
      if (s === '*') return true
      if (s.startsWith('#')) return this.id === s.slice(1)
      if (s.startsWith('.')) return s.slice(1).split('.').every((c) => this.classList.contains(c))
      const m = s.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/)
      if (m) return m[2] === undefined ? m[1] in this.attrs : this.attrs[m[1]] === m[2]
      return false
    })
  }
  all(): FakeEl[] {
    return this.children.flatMap((c) => [c, ...c.all()])
  }
  querySelectorAll(sel: string) {
    return this.all().filter((e) => e.matches(sel))
  }
  querySelector(sel: string) {
    return this.querySelectorAll(sel)[0] || null
  }
  closest(sel: string): FakeEl | null {
    let n: FakeEl | null = this
    while (n) {
      if (n.matches(sel)) return n
      n = n.parent
    }
    return null
  }
  contains(n: FakeEl): boolean {
    let p: FakeEl | null = n
    while (p) {
      if (p === this) return true
      p = p.parent
    }
    return false
  }
  addEventListener(t: string, fn: any, opt?: any) {
    const capture = opt === true || !!opt?.capture
    ;(this.listeners[t] ||= []).push({ fn, capture })
  }
  removeEventListener(t: string, fn: any) {
    this.listeners[t] = (this.listeners[t] || []).filter((l) => l.fn !== fn)
  }
}
// capture（外→内）と bubble（内→外）の順で呼ぶ。stopPropagation でそこから先には届かない
function dispatch(target: FakeEl, type: string, extra: Record<string, any> = {}) {
  const path: FakeEl[] = []
  for (let n: FakeEl | null = target; n; n = n.parent) path.unshift(n)
  let stopped = false
  const e = { type, target, ...extra, stopPropagation: () => (stopped = true), preventDefault: () => {} }
  for (const n of path) {
    for (const l of [...(n.listeners[type] || [])]) if (l.capture) l.fn(e)
    if (stopped) return
  }
  for (const n of [...path].reverse()) {
    for (const l of [...(n.listeners[type] || [])]) if (!l.capture) l.fn(e)
    if (stopped) return
  }
}

function setup(backlog = [{ name: 'コルネイユ', text: '遅いぞ。' }], bindings: UiBindings = new Map(), extra: Partial<UiActionHost> = {}) {
  const docListeners: any[] = []
  const doc: any = {
    head: new FakeEl(),
    getElementById: () => null,
    createElement: () => new FakeEl(),
    addEventListener: (_t: string, fn: any) => docListeners.push(fn),
    removeEventListener: () => {},
  }
  const container = new FakeEl({ id: 'gameContainer' })
  container.ownerDocument = doc
  const msg = container.append(new FakeEl({ id: 'messageWindow' }))
  msg.style.visibility = 'visible' // エンジンがインラインで書いている
  const choices = container.append(new FakeEl({ id: 'interactiveView' }))
  const menu = container.append(new FakeEl({ attrs: { 'data-wtk-hide': '' } }))
  const btn = (a: string) => menu.append(new FakeEl({ attrs: { 'data-wtk-action': a } }))
  const auto = btn('auto')
  const skip = btn('skip')
  const hide = btn('hide')
  const log = btn('log')
  const save = btn('save')
  const load = btn('load')
  const title = btn('title')
  const state = { auto: false, skip: false }
  const host = {
    getState: () => ({ ...state }),
    setAuto: (on: boolean) => (state.auto = on),
    setSkip: (on: boolean) => (state.skip = on),
    getBacklog: () => backlog,
    getBindings: () => bindings,
    ...extra,
  }
  // 文を進めるクリック（エンジンの input:bind と同じく、コンテナの bubble）
  const onNext = jest.fn()
  container.addEventListener('click', onNext)
  const ui = bindUiActions(container as any, host)
  return { container, msg, choices, menu, auto, skip, hide, log, save, load, title, state, onNext, ui, bindings }
}

describe('data-wtk-action のボタン', () => {
  test('オート：押すと切り替わり、札（is-active・aria-pressed）が付く。文は進まない', () => {
    const t = setup()
    dispatch(t.auto, 'click')
    expect(t.state.auto).toBe(true)
    expect(t.auto.classList.contains('is-active')).toBe(true)
    expect(t.auto.getAttribute('aria-pressed')).toBe('true')
    expect(t.onNext).not.toHaveBeenCalled()
    dispatch(t.auto, 'click')
    expect(t.state.auto).toBe(false)
    expect(t.auto.classList.contains('is-active')).toBe(false)
  })

  test('オートとスキップは同時に入らない', () => {
    const t = setup()
    dispatch(t.auto, 'click')
    dispatch(t.skip, 'click')
    expect(t.state).toEqual({ auto: false, skip: true })
    expect(t.skip.classList.contains('is-active')).toBe(true)
    expect(t.auto.classList.contains('is-active')).toBe(false)
  })

  test('ボタン以外のクリックは、今までどおり文を進める', () => {
    const t = setup()
    dispatch(t.msg, 'click')
    expect(t.onNext).toHaveBeenCalledTimes(1)
  })

  test('隠す：メッセージ窓・選択肢・data-wtk-hide をインラインで隠し、次のクリックで元に戻す（そのクリックで文は進まない）', () => {
    jest.useFakeTimers()
    const t = setup()
    dispatch(t.hide, 'click')
    expect(t.msg.style.visibility).toBe('hidden')
    expect(t.choices.style.visibility).toBe('hidden')
    expect(t.menu.style.visibility).toBe('hidden')
    jest.runAllTimers()
    dispatch(t.container, 'click')
    expect(t.msg.style.visibility).toBe('visible')
    expect(t.menu.style.visibility).toBe('')
    expect(t.onNext).not.toHaveBeenCalled()
    dispatch(t.container, 'click')
    expect(t.onNext).toHaveBeenCalledTimes(1)
    jest.useRealTimers()
  })

  test('ログ：読み返しの窓を開き、オートを止める。閉じると窓が消えてオートが戻る', () => {
    const t = setup()
    dispatch(t.auto, 'click')
    dispatch(t.log, 'click')
    const panel = t.container.querySelector('.wtk-backlog')
    expect(panel).not.toBeNull()
    expect(panel!.innerHTML).toContain('遅いぞ。')
    expect(t.state.auto).toBe(false)
    dispatch(panel!.querySelector('.wtk-backlog-close')!, 'click')
    expect(t.container.querySelector('.wtk-backlog')).toBeNull()
    expect(t.state.auto).toBe(true)
    expect(t.onNext).not.toHaveBeenCalled()
  })

  test('ログは <dialog> を showModal で開き、Esc など（ブラウザの close）で閉じても片付く', () => {
    const t = setup()
    dispatch(t.auto, 'click')
    dispatch(t.log, 'click')
    // テスト用の DOM には showModal が無いので、開いた <dialog> に close を送って、ブラウザが閉じたときを再現する
    const panel = t.container.querySelector('.wtk-backlog')!
    expect(panel.getAttribute('open')).toBe('')
    dispatch(panel, 'close')
    expect(t.container.querySelector('.wtk-backlog')).toBeNull()
    expect(t.state.auto).toBe(true)
  })

  test('ログの枠の外（<dialog> そのもの）を押しても閉じ、文は進まない', () => {
    const t = setup()
    dispatch(t.log, 'click')
    dispatch(t.container.querySelector('.wtk-backlog')!, 'click')
    expect(t.container.querySelector('.wtk-backlog')).toBeNull()
    expect(t.onNext).not.toHaveBeenCalled()
  })

  test('sync()：画面が入れ替わったあとのボタンにも、今の状態を写す', () => {
    const t = setup()
    t.state.skip = true
    const fresh = t.menu.append(new FakeEl({ attrs: { 'data-wtk-action': 'skip' } }))
    t.ui.sync()
    expect(fresh.classList.contains('is-active')).toBe(true)
  })
})

describe('renderBacklogHtml / syncActionButtons', () => {
  test('名前と本文をエスケープし、改行は <br> にする。空なら案内を出す', () => {
    const html = renderBacklogHtml([{ name: '<A>', text: '1行目\n<b>2行目</b>' }])
    expect(html).toContain('&lt;A&gt;')
    expect(html).toContain('1行目<br>&lt;b&gt;2行目&lt;/b&gt;')
    expect(renderBacklogHtml([])).toContain('まだ何もありません')
  })

  test('auto・skip 以外のボタンには札を付けない', () => {
    const root = new FakeEl()
    const h = root.append(new FakeEl({ attrs: { 'data-wtk-action': 'hide' } }))
    syncActionButtons(root as any, { auto: true, skip: true })
    expect(h.classList.contains('is-active')).toBe(false)
  })
})

describe('ボタンの上の Enter とフォーカス', () => {
  test('isActionKey：本物のキー操作で、data-wtk-action のボタン（とその中身）の上のときだけ true', () => {
    const t = setup()
    const inner = t.auto.append(new FakeEl())
    expect(isActionKey({ isTrusted: true, target: t.auto })).toBe(true)
    expect(isActionKey({ isTrusted: true, target: inner })).toBe(true)
    expect(isActionKey({ isTrusted: true, target: t.msg })).toBe(false)
    // スクリプトが送ったキー（padNav の A ボタン）は、ブラウザがボタンを押さないので対象にしない
    expect(isActionKey({ isTrusted: false, target: t.auto })).toBe(false)
    expect(isActionKey({ isTrusted: true, target: null })).toBe(false)
  })

  test('マウスで押したら、フォーカスをゲームへ戻す。キーボードで押したとき（detail が 0）は戻さない', () => {
    const t = setup()
    const focus = jest.fn()
    ;(t.container as any).focus = focus
    dispatch(t.auto, 'click', { detail: 1 })
    expect(focus).toHaveBeenCalledTimes(1)
    dispatch(t.auto, 'click', { detail: 0 })
    expect(focus).toHaveBeenCalledTimes(1)
    expect(t.state.auto).toBe(false) // 2 回押したので元に戻っている
  })
})

describe('id に結んだ挙動（core.bindUi）', () => {
  test('関数を結んだ要素を押すと、その関数が呼ばれる。文は進まない', () => {
    const t = setup()
    const save = t.menu.append(new FakeEl({ id: 'saveButton' }))
    const fn = jest.fn()
    t.bindings.set('saveButton', fn)
    dispatch(save, 'click', { detail: 1 })
    expect(fn).toHaveBeenCalledTimes(1)
    expect(fn.mock.calls[0][0].element).toBe(save)
    expect(t.onNext).not.toHaveBeenCalled()
  })

  test('ボタンの中身（<span> など）を押しても、結んだ要素の挙動が動く', () => {
    const t = setup()
    const save = t.menu.append(new FakeEl({ id: 'saveButton' }))
    const inner = save.append(new FakeEl())
    const fn = jest.fn()
    t.bindings.set('saveButton', fn)
    dispatch(inner, 'click')
    expect(fn).toHaveBeenCalledTimes(1)
    expect(fn.mock.calls[0][0].element).toBe(save)
  })

  test('エンジンの操作の名前を結ぶと、data-wtk-action と同じに動き、札も付く', () => {
    const t = setup()
    const myAuto = t.menu.append(new FakeEl({ id: 'myAuto' }))
    t.bindings.set('myAuto', 'auto')
    dispatch(myAuto, 'click')
    expect(t.state.auto).toBe(true)
    expect(myAuto.classList.contains('is-active')).toBe(true)
    expect(myAuto.getAttribute('aria-pressed')).toBe('true')
    // data-wtk-action のボタンにも同じ札が付く
    expect(t.auto.classList.contains('is-active')).toBe(true)
    expect(t.onNext).not.toHaveBeenCalled()
  })

  test('あとから結んだ分も、結び直さずに効く。外すと、ただのクリック（文が進む）に戻る', () => {
    const t = setup()
    const btn = t.menu.append(new FakeEl({ id: 'later' }))
    dispatch(btn, 'click')
    expect(t.onNext).toHaveBeenCalledTimes(1)
    const fn = jest.fn()
    t.bindings.set('later', fn)
    dispatch(btn, 'click')
    expect(fn).toHaveBeenCalledTimes(1)
    expect(t.onNext).toHaveBeenCalledTimes(1)
    t.bindings.delete('later')
    dispatch(btn, 'click')
    expect(t.onNext).toHaveBeenCalledTimes(2)
  })

  test('結んだ関数が落ちても、ほかのボタンは動き続ける', () => {
    const t = setup()
    const bad = t.menu.append(new FakeEl({ id: 'bad' }))
    t.bindings.set('bad', () => {
      throw new Error('boom')
    })
    const err = jest.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => dispatch(bad, 'click')).not.toThrow()
    expect(err).toHaveBeenCalled()
    err.mockRestore()
    dispatch(t.auto, 'click')
    expect(t.state.auto).toBe(true)
  })

  test('id と data-wtk-action の両方があれば、id に結んだほうが勝つ', () => {
    const t = setup()
    t.auto.id = 'autoButton'
    const fn = jest.fn()
    t.bindings.set('autoButton', fn)
    dispatch(t.auto, 'click')
    expect(fn).toHaveBeenCalledTimes(1)
    expect(t.state.auto).toBe(false)
  })

  test('findBound はコンテナの外までは探さない。isActionKey は結んだ要素の上でも true', () => {
    const t = setup()
    const outer = new FakeEl({ id: 'page' })
    outer.append(t.container)
    const save = t.menu.append(new FakeEl({ id: 'saveButton' }))
    const bindings: UiBindings = new Map([
      ['page', jest.fn()],
      ['saveButton', jest.fn()],
    ])
    expect(findBound(t.container, t.msg, bindings)).toBeNull()
    expect(findBound(t.container, save, bindings)?.element).toBe(save)
    expect(isActionKey({ isTrusted: true, target: save }, t.container, bindings)).toBe(true)
    expect(isActionKey({ isTrusted: true, target: t.msg }, t.container, bindings)).toBe(false)
    expect(isActionKey({ isTrusted: false, target: save }, t.container, bindings)).toBe(false)
  })
})

describe('ログを閉じたあとのフォーカス', () => {
  test('マウスで開いたログを閉じたら、フォーカスをゲームへ戻す（次の Enter がログを開き直さないように）', () => {
    const t = setup()
    const focus = jest.fn()
    ;(t.container as any).focus = focus
    dispatch(t.log, 'click', { detail: 1 })
    // 開いている間は触らない（窓がフォーカスを持つ）
    expect(focus).not.toHaveBeenCalled()
    dispatch(t.container.querySelector('.wtk-backlog')!.querySelector('.wtk-backlog-close')!, 'click')
    expect(focus).toHaveBeenCalledTimes(1)
  })

  test('Esc など（ブラウザの close）で閉じたときも戻す', () => {
    const t = setup()
    const focus = jest.fn()
    ;(t.container as any).focus = focus
    dispatch(t.log, 'click', { detail: 1 })
    dispatch(t.container.querySelector('.wtk-backlog')!, 'close')
    expect(focus).toHaveBeenCalledTimes(1)
  })

  test('キーボードで開いたとき（detail が 0）は戻さない（フォーカスはログのボタンに返る）', () => {
    const t = setup()
    const focus = jest.fn()
    ;(t.container as any).focus = focus
    dispatch(t.log, 'click', { detail: 0 })
    dispatch(t.container.querySelector('.wtk-backlog')!.querySelector('.wtk-backlog-close')!, 'click')
    expect(focus).not.toHaveBeenCalled()
  })

  test('id に log を結んだボタンでも同じ', () => {
    const t = setup()
    const myLog = t.menu.append(new FakeEl({ id: 'myLog' }))
    t.bindings.set('myLog', 'log')
    const focus = jest.fn()
    ;(t.container as any).focus = focus
    dispatch(myLog, 'click', { detail: 1 })
    dispatch(t.container.querySelector('.wtk-backlog')!, 'close')
    expect(focus).toHaveBeenCalledTimes(1)
  })
})

// ---- セーブ・ロードの窓と「タイトルへ」 ----
const summary = (slot: string, over: Partial<SaveSlotSummary> = {}): SaveSlotSummary => ({
  slot,
  name: `セーブ${slot}`,
  timestamp: new Date(2026, 11, 19, 14, 30).toISOString(),
  sceneName: 'cafe',
  summary: null,
  ...over,
})

// store の代わり。枠の名前 → 要約
function saveHost(saved: Record<string, SaveSlotSummary> = {}, count?: number) {
  const host = {
    slotCount: jest.fn(() => count as number),
    getSlot: jest.fn((slot: string) => saved[slot] ?? null),
    save: jest.fn(async (slot: string) => {
      saved[slot] = summary(slot)
    }),
    load: jest.fn(async (_slot: string) => {}),
    goTitle: jest.fn(async () => {}),
  }
  return host
}
const flush = () => new Promise((r) => setTimeout(r, 0))
const slotsOf = (dialog: FakeEl) => dialog.querySelectorAll('.wtk-slot')

describe('data-wtk-action="save"・"load"', () => {
  test('セーブ：<dialog class="wtk-saveload wtk-save"> を開き、枠は saveSlots の数だけ。空いている枠も押せる', () => {
    const h = saveHost({ '2': summary('2', { summary: '3日目' }) }, 4)
    const t = setup(undefined, undefined, h)
    dispatch(t.save, 'click')
    const dialog = t.container.querySelector('.wtk-saveload')!
    expect(dialog.classList.contains('wtk-save')).toBe(true)
    expect(dialog.classList.contains('wtk-load')).toBe(false)
    expect(dialog.getAttribute('open')).toBe('')
    expect(dialog.innerHTML).toContain('<div class="wtk-saveload-title">セーブ</div>')
    const slots = slotsOf(dialog)
    expect(slots.map((b) => b.getAttribute('data-slot'))).toEqual(['1', '2', '3', '4'])
    expect(slots.map((b) => b.classList.contains('is-empty'))).toEqual([true, false, true, true])
    expect(slots.some((b) => b.disabled)).toBe(false)
    expect(t.onNext).not.toHaveBeenCalled()
  })

  test('ロード：wtk-load で開く。空いている枠は disabled。quick があれば「クイック」の枠が先頭', () => {
    const h = saveHost({ quick: summary('quick'), '1': summary('1') }, 3)
    const t = setup(undefined, undefined, h)
    dispatch(t.load, 'click')
    const dialog = t.container.querySelector('.wtk-saveload')!
    expect(dialog.classList.contains('wtk-load')).toBe(true)
    expect(dialog.innerHTML).toContain('<div class="wtk-saveload-title">ロード</div>')
    const slots = slotsOf(dialog)
    expect(slots.map((b) => b.getAttribute('data-slot'))).toEqual(['quick', '1', '2', '3'])
    expect(slots[0].classList.contains('is-quick')).toBe(true)
    expect(dialog.innerHTML).toContain('<span class="wtk-slot-no">クイック</span>')
    expect(slots.map((b) => b.disabled)).toEqual([false, false, true, true])
  })

  test('ロード：quick が無ければ「クイック」の枠は出さない。セーブの窓には quick を出さない', () => {
    const t = setup(undefined, undefined, saveHost({}, 2))
    dispatch(t.load, 'click')
    expect(slotsOf(t.container.querySelector('.wtk-saveload')!).map((b) => b.getAttribute('data-slot'))).toEqual(['1', '2'])
    const t2 = setup(undefined, undefined, saveHost({ quick: summary('quick') }, 2))
    dispatch(t2.save, 'click')
    expect(slotsOf(t2.container.querySelector('.wtk-saveload')!).map((b) => b.getAttribute('data-slot'))).toEqual(['1', '2'])
  })

  test('枠を押すと、その枠へセーブして閉じる。開いているあいだ止めたオートは、閉じると戻る', async () => {
    const h = saveHost({}, 6)
    const t = setup(undefined, undefined, h)
    dispatch(t.auto, 'click')
    dispatch(t.save, 'click')
    expect(t.state.auto).toBe(false)
    const dialog = t.container.querySelector('.wtk-saveload')!
    dispatch(slotsOf(dialog)[2], 'click')
    // 閉じてからセーブする（窓とオートを止めた状態は記録しない）
    expect(t.container.querySelector('.wtk-saveload')).toBeNull()
    expect(t.state.auto).toBe(true)
    await flush()
    expect(h.save).toHaveBeenCalledWith('3')
    expect(t.onNext).not.toHaveBeenCalled()
  })

  test('ロード：セーブのある枠を押すと、閉じてからロードする。空いている枠は押しても何もしない', async () => {
    const h = saveHost({ '2': summary('2') }, 3)
    const t = setup(undefined, undefined, h)
    dispatch(t.load, 'click')
    const dialog = t.container.querySelector('.wtk-saveload')!
    dispatch(slotsOf(dialog)[0], 'click')
    await flush()
    expect(h.load).not.toHaveBeenCalled()
    expect(t.container.querySelector('.wtk-saveload')).not.toBeNull()
    dispatch(slotsOf(dialog)[1], 'click')
    expect(t.container.querySelector('.wtk-saveload')).toBeNull()
    await flush()
    expect(h.load).toHaveBeenCalledWith('2')
  })

  test('ロードに失敗しても、console.warn に出すだけで止まらない', async () => {
    const h = saveHost({ '1': summary('1') }, 1)
    h.load.mockRejectedValueOnce(new Error('boom'))
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const t = setup(undefined, undefined, h)
    dispatch(t.load, 'click')
    dispatch(slotsOf(t.container.querySelector('.wtk-saveload')!)[0], 'click')
    await flush()
    await flush()
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
    dispatch(t.auto, 'click')
    expect(t.state.auto).toBe(true)
  })

  test('閉じるボタン・枠の外・Esc（close）で、何もせずに閉じる', async () => {
    const h = saveHost({}, 2)
    const t = setup(undefined, undefined, h)
    dispatch(t.save, 'click')
    dispatch(t.container.querySelector('.wtk-saveload-close')!, 'click')
    expect(t.container.querySelector('.wtk-saveload')).toBeNull()
    dispatch(t.save, 'click')
    dispatch(t.container.querySelector('.wtk-saveload')!, 'click')
    expect(t.container.querySelector('.wtk-saveload')).toBeNull()
    dispatch(t.load, 'click')
    dispatch(t.container.querySelector('.wtk-saveload')!, 'close')
    expect(t.container.querySelector('.wtk-saveload')).toBeNull()
    await flush()
    expect(h.save).not.toHaveBeenCalled()
    expect(h.load).not.toHaveBeenCalled()
    expect(t.onNext).not.toHaveBeenCalled()
  })

  test('窓の中のキーは、文を進める側へ届かない', () => {
    const t = setup(undefined, undefined, saveHost({}, 2))
    const keydown = jest.fn()
    t.container.addEventListener('keydown', keydown)
    dispatch(t.save, 'click')
    dispatch(slotsOf(t.container.querySelector('.wtk-saveload')!)[0], 'keydown', { key: 'Enter' })
    expect(keydown).not.toHaveBeenCalled()
  })

  test('キーボードで開いたら最初の押せる枠にフォーカスし、閉じてもゲームへは戻さない。マウスで開いたら閉じたときゲームへ戻す', () => {
    const t = setup(undefined, undefined, saveHost({ '2': summary('2') }, 3))
    const focus = jest.fn()
    ;(t.container as any).focus = focus
    dispatch(t.load, 'click', { detail: 0 })
    const slots = slotsOf(t.container.querySelector('.wtk-saveload')!)
    expect(slots.map((b) => b.focused)).toEqual([false, true, false])
    dispatch(t.container.querySelector('.wtk-saveload-close')!, 'click')
    expect(focus).not.toHaveBeenCalled()
    dispatch(t.save, 'click', { detail: 1 })
    expect(focus).not.toHaveBeenCalled()
    dispatch(t.container.querySelector('.wtk-saveload')!, 'close')
    expect(focus).toHaveBeenCalledTimes(1)
  })

  test('ログとセーブの窓は同時に開かない', () => {
    const t = setup(undefined, undefined, saveHost({}, 2))
    dispatch(t.log, 'click')
    dispatch(t.save, 'click')
    expect(t.container.querySelector('.wtk-saveload')).toBeNull()
  })

  test('id に save・load・title を結んだボタンでも同じに動く', async () => {
    const h = saveHost({}, 2)
    const t = setup(undefined, undefined, h)
    const mySave = t.menu.append(new FakeEl({ id: 'mySave' }))
    const myTitle = t.menu.append(new FakeEl({ id: 'myTitle' }))
    t.bindings.set('mySave', 'save')
    t.bindings.set('myTitle', 'title')
    dispatch(mySave, 'click')
    expect(t.container.querySelector('.wtk-saveload.wtk-save')).not.toBeNull()
    dispatch(t.container.querySelector('.wtk-saveload-close')!, 'click')
    dispatch(myTitle, 'click')
    await flush()
    expect(h.goTitle).toHaveBeenCalledTimes(1)
  })
})

describe('data-wtk-action="title"', () => {
  test('押すと goTitle を呼ぶ。確認の窓は出さず、文も進まない', async () => {
    const h = saveHost()
    const t = setup(undefined, undefined, h)
    dispatch(t.title, 'click')
    await flush()
    expect(h.goTitle).toHaveBeenCalledTimes(1)
    expect(t.container.querySelector('dialog, .wtk-saveload')).toBeNull()
    expect(t.onNext).not.toHaveBeenCalled()
  })
})

describe('セーブ・ロード・タイトルの口が無い呼び出し元', () => {
  test('save・load・title を押しても何もしない（窓も開かず、落ちず、文も進まない）', async () => {
    const t = setup()
    dispatch(t.save, 'click')
    dispatch(t.load, 'click')
    dispatch(t.title, 'click')
    await flush()
    expect(t.container.querySelector('.wtk-saveload')).toBeNull()
    expect(t.onNext).not.toHaveBeenCalled()
    // ほかのボタンは今までどおり
    dispatch(t.auto, 'click')
    expect(t.state.auto).toBe(true)
  })
})

describe('renderSaveLoadHtml', () => {
  test('要約は summary（文字列・数）→ 名前 → シーン名 の順。文字はエスケープする', () => {
    const saved: Record<string, SaveSlotSummary> = {
      '1': summary('1', { summary: '<b>3日目</b>' }),
      '2': summary('2', { summary: 120 }),
      '3': summary('3', { summary: { day: 3 }, name: 'A&B' }),
      '4': summary('4', { summary: null, name: '', sceneName: 'cafe"counter' }),
      // 名前を付けずにセーブしたとき（SaveHandler が「セーブ5」と付ける）は、シーン名を出す
      '5': summary('5', { summary: null, name: 'セーブ5', sceneName: 'opening' }),
    }
    const html = renderSaveLoadHtml('load', 5, (s) => saved[s] ?? null)
    expect(html).toContain('<span class="wtk-slot-summary">&lt;b&gt;3日目&lt;/b&gt;</span>')
    expect(html).toContain('<span class="wtk-slot-summary">120</span>')
    expect(html).toContain('<span class="wtk-slot-summary">A&amp;B</span>')
    expect(html).toContain('<span class="wtk-slot-summary">cafe&quot;counter</span>')
    expect(html).toContain('<span class="wtk-slot-summary">opening</span>')
  })

  test('枠の形（番号・日時・要約、空き）と閉じるボタン', () => {
    const html = renderSaveLoadHtml('save', 2, (s) => (s === '1' ? summary('1', { summary: 'カフェ' }) : null))
    expect(html).toBe(
      '<div class="wtk-saveload-panel"><div class="wtk-saveload-title">セーブ</div><div class="wtk-saveload-list">' +
        '<button type="button" class="wtk-slot" data-slot="1"><span class="wtk-slot-no">No.1</span><span class="wtk-slot-date">2026/12/19 14:30</span><span class="wtk-slot-summary">カフェ</span></button>' +
        '<button type="button" class="wtk-slot is-empty" data-slot="2"><span class="wtk-slot-no">No.2</span><span class="wtk-slot-empty">空き</span></button>' +
        '</div><button type="button" class="wtk-saveload-close">閉じる</button></div>',
    )
  })

  test('formatSaveDate・normalizeSlotCount', () => {
    expect(formatSaveDate(new Date(2026, 0, 2, 3, 4).toISOString())).toBe('2026/01/02 03:04')
    expect(formatSaveDate('')).toBe('')
    expect(formatSaveDate('not a date')).toBe('')
    expect(normalizeSlotCount(8)).toBe(8)
    expect(normalizeSlotCount('4')).toBe(4)
    expect(normalizeSlotCount(undefined)).toBe(6)
    expect(normalizeSlotCount(0)).toBe(6)
    expect(normalizeSlotCount('x')).toBe(6)
  })
})
