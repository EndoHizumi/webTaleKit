/**
 * 画面テンプレートのボタン（data-wtk-action）を、エンジンの操作につなぐ。
 * 要素の id に挙動を結ぶ口（core.bindUi）もここで受ける。
 *
 *   <button data-wtk-action="auto">オート</button>
 *   <button data-wtk-action="skip">スキップ</button>
 *   <button data-wtk-action="hide">隠す</button>
 *   <button data-wtk-action="log">ログ</button>
 *   <button data-wtk-action="save">セーブ</button>
 *   <button data-wtk-action="load">ロード</button>
 *   <button data-wtk-action="title">タイトルへ</button>
 *
 * - クリックはゲームコンテナの capture で受け取り、文を進めるクリックには届かせない
 * - オート・スキップが入っているボタンには is-active クラスと aria-pressed="true" を付ける
 * - hide：メッセージ窓・選択肢と、data-wtk-hide を付けた要素を隠し、次のクリックで戻す（そのクリックでは文を進めない）
 * - log：読み返しの窓（<dialog class="wtk-backlog">、showModal）を開く。Esc・枠の外・閉じるボタンで閉じる。見た目はテンプレートの CSS で変えられる
 * - save・load：セーブ・ロードの窓（<dialog class="wtk-saveload wtk-save">・wtk-load）を開く。閉じ方と見た目はログと同じ
 * - title：確認なしでタイトルのシーン（engineConfig の titleScene）へ戻る。いまタイトルにいるときは何もしない
 */
import type { BacklogEntry } from './scenarioManager'
import type { SaveSlotSummary } from '../utils/saveSlots'

export const UI_ACTIONS = ['auto', 'skip', 'hide', 'log', 'save', 'load', 'title'] as const
export type UiAction = (typeof UI_ACTIONS)[number]

/**
 * 要素の id に結ぶ挙動。エンジンの操作の名前（auto・skip・hide・log・save・load・title）か、ゲームが書いた関数。
 * core.bindUi('saveButton', () => game.save(1)) のように登録する
 */
export type UiBehavior = UiAction | ((ctx: { element: HTMLElement; event: Event }) => void)
export type UiBindings = Map<string, UiBehavior>

export interface UiActionHost {
  getState(): { auto: boolean; skip: boolean }
  setAuto(on: boolean): void
  setSkip(on: boolean): void
  getBacklog(): BacklogEntry[]
  /** id と挙動の対応（core.bindUi で登録したもの）。押されるたびに読むので、あとから足した分も効く */
  getBindings?(): UiBindings
  // ここから下は save・load・title 用。無いとき（古い呼び出し元やテスト）は、そのボタンを押しても何もしない
  /** セーブ・ロードの窓に並べる枠の数（engineConfig の saveSlots） */
  slotCount?(): number
  /** 枠の要約。セーブが無ければ null（枠の名前は "1"・"2"…・"quick"） */
  getSlot?(slot: string): SaveSlotSummary | null
  /** その枠へセーブする（<save slot="…"> と同じ道を通る） */
  save?(slot: string): unknown
  /** その枠をロードする（<load slot="…"> と同じ道を通る） */
  load?(slot: string): unknown
  /** タイトルのシーンへ戻る（いまタイトルにいるときは何もしない） */
  goTitle?(): unknown
}

/**
 * 押された場所から外へたどり、id が結ばれている最初の要素を返す（ボタンの中の <span> を押しても、ボタンが見つかる）。
 * container の外までは探さない
 */
export function findBound(container: any, target: any, bindings?: UiBindings): { element: any; behavior: UiBehavior } | null {
  if (!bindings || !bindings.size) return null
  for (let n = target; n; n = n.parentElement) {
    if (n.id && bindings.has(n.id)) return { element: n, behavior: bindings.get(n.id) as UiBehavior }
    if (n === container) break
  }
  return null
}

/** 隠す対象（エンジンがインラインで visibility を書く要素もあるので、インラインで上書きして戻す） */
export const HIDE_TARGETS = '#messageWindow, #interactiveView, [data-wtk-hide]'

const esc = (t: string) =>
  String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string)

/** 読み返しの窓の中身（HTML）。名前と本文はエスケープし、改行は <br> にする */
export function renderBacklogHtml(entries: BacklogEntry[], labels = { title: 'ログ', close: '閉じる', empty: 'まだ何もありません' }): string {
  const items = entries.length
    ? entries
        .map(
          (e) =>
            `<div class="wtk-backlog-item">${e.name ? `<div class="wtk-backlog-name">${esc(e.name)}</div>` : ''}<div class="wtk-backlog-text">${esc(e.text).replace(/\n/g, '<br>')}</div></div>`,
        )
        .join('')
    : `<div class="wtk-backlog-empty">${esc(labels.empty)}</div>`
  return `<div class="wtk-backlog-panel"><div class="wtk-backlog-title">${esc(labels.title)}</div><div class="wtk-backlog-list">${items}</div><button type="button" class="wtk-backlog-close">${esc(labels.close)}</button></div>`
}

export interface SaveLoadLabels {
  save: string
  load: string
  close: string
  empty: string
  quick: string
}
const SAVELOAD_LABELS: SaveLoadLabels = { save: 'セーブ', load: 'ロード', close: '閉じる', empty: '空き', quick: 'クイック' }

/** セーブの時刻を「2026/12/19 14:30」の形にする（その端末の時刻で）。読めなければ空 */
export function formatSaveDate(timestamp: string): string {
  const d = new Date(timestamp)
  if (!timestamp || isNaN(d.getTime())) return ''
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/**
 * 枠に出す要約。summary（文字列か数）→ セーブの名前 → シーン名 の順に、あるものを使う。
 * 名前を付けずにセーブしたときに SaveHandler が付ける「セーブ1」のような名前は、付けていないものとしてシーン名を出す
 */
export function slotSummaryText(s: SaveSlotSummary): string {
  if (typeof s.summary === 'string' || typeof s.summary === 'number') return String(s.summary)
  const name = s.name && s.name !== `セーブ${s.slot}` ? s.name : ''
  return name || s.sceneName || ''
}

/**
 * セーブ・ロードの窓の中身（HTML）。枠は 1〜count。文字はすべてエスケープする。
 * - ロードの窓：quick にセーブがあれば先頭に「クイック」の枠を足す。空いている枠は押せない（disabled）
 * - セーブの窓：空いている枠も押せる（そこへセーブする）
 */
export function renderSaveLoadHtml(
  mode: 'save' | 'load',
  count: number,
  getSlot: (slot: string) => SaveSlotSummary | null,
  labels: SaveLoadLabels = SAVELOAD_LABELS,
): string {
  const slot = (key: string, no: string, extra = '') => {
    const s = getSlot(key)
    if (!s) {
      const disabled = mode === 'load' ? ' disabled' : ''
      return `<button type="button" class="wtk-slot is-empty${extra}" data-slot="${esc(key)}"${disabled}><span class="wtk-slot-no">${esc(no)}</span><span class="wtk-slot-empty">${esc(labels.empty)}</span></button>`
    }
    return `<button type="button" class="wtk-slot${extra}" data-slot="${esc(key)}"><span class="wtk-slot-no">${esc(no)}</span><span class="wtk-slot-date">${esc(formatSaveDate(s.timestamp))}</span><span class="wtk-slot-summary">${esc(slotSummaryText(s))}</span></button>`
  }
  const items: string[] = []
  if (mode === 'load' && getSlot('quick')) items.push(slot('quick', labels.quick, ' is-quick'))
  for (let i = 1; i <= count; i++) items.push(slot(String(i), `No.${i}`))
  return `<div class="wtk-saveload-panel"><div class="wtk-saveload-title">${esc(mode === 'save' ? labels.save : labels.load)}</div><div class="wtk-saveload-list">${items.join('')}</div><button type="button" class="wtk-saveload-close">${esc(labels.close)}</button></div>`
}

/** 枠の数（engineConfig の saveSlots）。1 以上の整数でなければ 6 */
export function normalizeSlotCount(n: any): number {
  const v = Math.floor(Number(n))
  return Number.isFinite(v) && v >= 1 ? v : 6
}

/** テンプレートに CSS が無くても読めるようにする最低限の見た目（テンプレートの CSS が後から勝つよう、:where で詳細度 0） */
const DEFAULT_STYLE = `
:where(.wtk-backlog){position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;background:transparent;align-items:center;justify-content:center}
:where(.wtk-backlog[open]){display:flex}
:where(.wtk-backlog)::backdrop{background:rgba(0,0,0,.6)}
:where(.wtk-backlog-panel){width:80%;height:80%;display:flex;flex-direction:column;padding:16px 24px;box-sizing:border-box;background:rgba(10,10,20,.95);color:#fff;border-radius:8px}
:where(.wtk-backlog-title){text-align:center;font-weight:bold;margin-bottom:8px}
:where(.wtk-backlog-list){flex:1;overflow-y:auto;line-height:1.6}
:where(.wtk-backlog-item){padding:6px 0;border-bottom:1px solid rgba(255,255,255,.15)}
:where(.wtk-backlog-name){font-weight:bold;opacity:.85}
:where(.wtk-backlog-close){align-self:center;margin-top:10px;padding:6px 24px;cursor:pointer}
:where(.wtk-saveload){position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;margin:0;padding:0;border:0;background:transparent;align-items:center;justify-content:center}
:where(.wtk-saveload[open]){display:flex}
:where(.wtk-saveload)::backdrop{background:rgba(0,0,0,.6)}
:where(.wtk-saveload-panel){width:80%;height:80%;display:flex;flex-direction:column;padding:16px 24px;box-sizing:border-box;background:rgba(10,10,20,.95);color:#fff;border-radius:8px}
:where(.wtk-saveload-title){text-align:center;font-weight:bold;margin-bottom:8px}
:where(.wtk-saveload-list){flex:1;overflow-y:auto;display:grid;grid-template-columns:repeat(2,minmax(0,1fr));grid-auto-rows:min-content;gap:8px;align-content:start}
:where(.wtk-slot){display:flex;flex-direction:column;align-items:flex-start;gap:2px;min-height:4.5em;padding:8px 12px;box-sizing:border-box;text-align:left;font:inherit;color:inherit;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.3);border-radius:6px;cursor:pointer}
:where(.wtk-slot:hover,.wtk-slot:focus-visible){background:rgba(255,255,255,.22);outline:2px solid rgba(255,255,255,.8);outline-offset:0}
:where(.wtk-slot.is-empty){opacity:.5}
:where(.wtk-slot:disabled){cursor:default}
:where(.wtk-slot:disabled:hover){background:rgba(255,255,255,.08);outline:0}
:where(.wtk-slot-no){font-weight:bold}
:where(.wtk-slot-date){font-size:.85em;opacity:.8}
:where(.wtk-slot-summary){overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}
:where(.wtk-saveload-close){align-self:center;margin-top:10px;padding:6px 24px;cursor:pointer}`

/**
 * そのキー操作が、data-wtk-action のボタンを押すためのものか。
 * Tab でボタンに合わせて Enter を押すと、ブラウザがボタンの click を出す。同じ Enter の keydown は
 * ゲームコンテナにも届くので、文を進める側はこれが true のとき何もしない（ボタンが働き、文も 1 つ進む、を防ぐ）。
 * スクリプトが送ったキー（isTrusted が false。padNav の A ボタンなど）はブラウザが click を出さないので、対象にしない
 */
export function isActionKey(e: { isTrusted?: boolean; target?: any }, container?: any, bindings?: UiBindings): boolean {
  if (!e.isTrusted) return false
  return !!e.target?.closest?.('[data-wtk-action]') || !!findBound(container, e.target, bindings)
}

/** オート・スキップのボタンの札を、今の状態に合わせる（id で auto・skip に結んだ要素も） */
export function syncActionButtons(container: ParentNode, state: { auto: boolean; skip: boolean }, bindings?: UiBindings): void {
  const mark = (el: any, on: boolean) => {
    el.classList?.toggle('is-active', !!on)
    el.setAttribute?.('aria-pressed', String(!!on))
  }
  for (const [action, on] of [['auto', state.auto], ['skip', state.skip]] as const) {
    container.querySelectorAll(`[data-wtk-action="${action}"]`).forEach((el: any) => mark(el, on))
  }
  bindings?.forEach((behavior, id) => {
    if (behavior !== 'auto' && behavior !== 'skip') return
    // id は 1 つのはずだが、セレクタに書けない文字が入っていても落ちないよう、全要素から id で探す
    container.querySelectorAll('*').forEach((el: any) => {
      if (el.id === id) mark(el, behavior === 'auto' ? state.auto : state.skip)
    })
  })
}

// 窓の上の操作を、ゲーム（文を進めるクリックやキー）に届かせない
const SHIELD_EVENTS = ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup', 'touchstart', 'touchend', 'keydown', 'keyup', 'wheel']

/**
 * data-wtk-action のクリックをつなぐ。戻り値の sync() で、オート・スキップの札を今の状態に合わせ直せる
 * （画面テンプレートが入れ替わったときやキー操作のあとに呼ぶ）
 */
export function bindUiActions(container: HTMLElement, host: UiActionHost, signal?: AbortSignal): { sync: () => void; run: (a: UiAction) => void } {
  const doc = container.ownerDocument || (globalThis as any).document
  const sync = () => syncActionButtons(container, host.getState(), host.getBindings?.())

  // ログや隠すのあいだはオートを止め、閉じたら戻す
  let resumeAuto = false
  const pause = () => {
    const s = host.getState()
    resumeAuto = s.auto
    if (s.auto) host.setAuto(false)
    if (s.skip) host.setSkip(false)
    sync()
  }
  const resume = () => {
    if (resumeAuto) host.setAuto(true)
    resumeAuto = false
    sync()
  }

  /**
   * エンジンの窓（ログ・セーブ・ロード）を <dialog> で開く。開いているあいだはオート・スキップを止め、閉じたら戻す。
   * onClick は窓の中のクリック（閉じるボタンと枠の外のほか）を受け、close を渡す。
   * refocus：閉じたときにフォーカスをゲームへ戻すか（マウス・タッチで開いたとき）
   */
  function openDialog(className: string, html: string, closeSelector: string, refocus: boolean, onClick?: (target: any, close: () => void) => void) {
    // エンジンの窓は一度に 1 つだけ
    if (container.querySelector('.wtk-backlog, .wtk-saveload')) return null
    if (doc && !doc.getElementById?.('wtk-ui-style')) {
      const st = doc.createElement('style')
      st.id = 'wtk-ui-style'
      st.textContent = DEFAULT_STYLE
      doc.head?.appendChild(st)
    }
    pause()
    // <dialog> を showModal で開く（ブラウザが手前に出し、Esc で閉じ、後ろのボタンを押せなくする）
    const el = doc.createElement('dialog')
    el.className = className
    el.innerHTML = html
    // <dialog> もゲームコンテナの中に置くので、クリックやキーが文を進めないように止める
    for (const t of SHIELD_EVENTS) el.addEventListener(t, (e: Event) => e.stopPropagation())
    let done = false
    const finish = () => {
      if (done) return
      done = true
      el.remove()
      resume()
      // <dialog> は閉じると、開く前にフォーカスがあった要素（ログのボタン）へフォーカスを返す。
      // マウスで開いたときにそのままだと、次の Enter が文を進めずログを開き直すので、ゲームへ戻す
      if (refocus) container.focus?.()
    }
    // 閉じるボタン・枠の外・Esc（ブラウザが close を出す）のどれで閉じても、ここで片付ける
    el.addEventListener('close', finish)
    const close = () => (typeof el.close === 'function' && el.open ? el.close() : finish())
    el.addEventListener('click', (e: Event) => {
      const t = e.target as any
      // 枠の外（::backdrop）を押すと、target は <dialog> そのものになる
      if (t === el || t?.closest?.(closeSelector)) close()
      else onClick?.(t, close)
    })
    container.appendChild(el)
    if (typeof el.showModal === 'function') el.showModal()
    else el.setAttribute('open', '')
    return el
  }

  function openBacklog(refocus = false) {
    const el = openDialog('wtk-backlog', renderBacklogHtml(host.getBacklog()), '.wtk-backlog-close', refocus)
    const list = el?.querySelector?.('.wtk-backlog-list') as any
    if (list) list.scrollTop = list.scrollHeight
  }

  // セーブ・ロードの窓。枠を押すと、閉じてからセーブ・ロードする（窓を開く前の状態のまま記録するため。
  // オートも閉じたときに戻るので、セーブには窓で止めたオートが入らない。セーブデータにはオートの状態も窓も入らない）
  function openSaveLoad(mode: 'save' | 'load', refocus = false) {
    const getSlot = host.getSlot
    const act = mode === 'save' ? host.save : host.load
    if (!getSlot || !act) return
    const count = normalizeSlotCount(host.slotCount?.())
    const html = renderSaveLoadHtml(mode, count, (slot) => getSlot.call(host, slot))
    const el = openDialog(`wtk-saveload wtk-${mode}`, html, '.wtk-saveload-close', refocus, (t, close) => {
      const slotEl = t?.closest?.('.wtk-slot')
      if (!slotEl || slotEl.disabled || slotEl.hasAttribute?.('disabled')) return
      const slot = slotEl.getAttribute('data-slot')
      if (!slot) return
      // ロードは空いている枠を選べない
      if (mode === 'load' && !getSlot.call(host, slot)) return
      close()
      // 失敗しても、ほかのボタンや文送りを巻き込まない
      Promise.resolve()
        .then(() => act.call(host, slot))
        .catch((err) => console.warn(`[WebTaleKit] ${mode === 'save' ? 'セーブ' : 'ロード'}（枠 ${slot}）に失敗しました`, err))
    })
    // キーボードで開いたときは、最初の押せる枠にフォーカスを合わせる（矢印キー・Tab で選べるように）
    if (el && !refocus) {
      const slots: any[] = Array.from(el.querySelectorAll?.('.wtk-slot') ?? [])
      const first = slots.find((b) => !b.disabled && !b.hasAttribute?.('disabled'))
      first?.focus?.()
    }
  }

  function goTitle() {
    if (!host.goTitle) return
    Promise.resolve()
      .then(() => host.goTitle!())
      .catch((err) => console.warn('[WebTaleKit] タイトルへ戻れませんでした', err))
  }

  function hide() {
    if (container.classList.contains('wtk-hidden')) return
    pause()
    const saved: Array<[HTMLElement, string]> = []
    container.querySelectorAll(HIDE_TARGETS).forEach((el: any) => {
      saved.push([el, el.style.visibility])
      el.style.visibility = 'hidden'
    })
    container.classList.add('wtk-hidden')
    // 次のクリックで戻す（隠したクリックそのものは拾わない）
    const back = (e: Event) => {
      e.stopPropagation()
      e.preventDefault?.()
      for (const [el, v] of saved) el.style.visibility = v
      container.classList.remove('wtk-hidden')
      container.removeEventListener('click', back, true)
      resume()
    }
    setTimeout(() => container.addEventListener('click', back, { capture: true, signal } as any), 0)
  }

  const run = (action: UiAction, byPointer = false) => {
    const s = host.getState()
    if (action === 'auto') {
      host.setAuto(!s.auto)
      if (!s.auto && s.skip) host.setSkip(false)
    } else if (action === 'skip') {
      host.setSkip(!s.skip)
      if (!s.skip && s.auto) host.setAuto(false)
    } else if (action === 'hide') hide()
    else if (action === 'log') openBacklog(byPointer)
    else if (action === 'save' || action === 'load') openSaveLoad(action, byPointer)
    else if (action === 'title') goTitle()
    sync()
  }

  const onPress = (e: Event) => {
    // id に結んだ挙動（core.bindUi）を先に見る。無ければ data-wtk-action
    const bound = findBound(container, e.target, host.getBindings?.())
    const btn = bound ? bound.element : (e.target as any)?.closest?.('[data-wtk-action]')
    if (!btn || !container.contains(btn)) return
    const behavior: UiBehavior = bound ? bound.behavior : (btn.getAttribute('data-wtk-action') as UiAction)
    if (typeof behavior !== 'function' && !UI_ACTIONS.includes(behavior)) return
    // 文を進めるクリック（ゲームコンテナの bubble）に届かせない
    e.stopPropagation()
    if (e.type === 'click') {
      if (typeof behavior === 'function') {
        // ゲームが書いた関数。ここで落ちても、ほかのボタンや文送りを巻き込まない
        try {
          behavior({ element: btn, event: e })
        } catch (err) {
          console.error(`[WebTaleKit] bindUi("${btn.id}") の処理でエラーが起きました`, err)
        }
        sync()
        if ((e as any).detail > 0) container.focus?.()
        return
      }
      const action = behavior
      run(action, (e as any).detail > 0)
      // マウス・タッチで押したときは、フォーカスをゲームへ戻す（ボタンに残ると、次の Enter が文を進めずボタンを押し直す）。
      // キーボードで押したとき（detail が 0）は、続けて押せるようボタンに残す
      // （ログ・セーブ・ロードは開いた窓がフォーカスを持つので、ここでは触らず、閉じたときに戻す）
      if ((e as any).detail > 0 && action !== 'log' && action !== 'save' && action !== 'load') container.focus?.()
    }
  }
  for (const t of ['click', 'pointerdown', 'mousedown', 'touchstart']) {
    container.addEventListener(t, onPress, { capture: true, signal } as any)
  }
  sync()
  return { sync, run }
}
