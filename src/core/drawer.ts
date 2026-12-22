import { ImageObject } from '../resource/ImageObject'
import { sleep } from '../utils/waitUtil'
import { gsap } from 'gsap'

const getImageLayerOrder = (imageData: any) => {
  const zIndex = Number(imageData?.['z-index'])
  if (Number.isFinite(zIndex)) return zIndex
  return 0
}

/**
 * 選択肢（<item color>）の文字色を、通常・hover・select の 3 つにそろえる。
 * 文字列（color="green"）はその色を 3 つすべてに使う。以前は文字列だと .default が undefined になり、色が変わらなかった。
 * オブジェクト（{ default, hover, select }）は従来どおり。hover・select を省いたら default を使う。指定なしは黒
 */
export function choiceColors(color: any): { default: string; hover: string; select: string } {
  if (typeof color === 'string' && color.trim() !== '') {
    return { default: color, hover: color, select: color }
  }
  if (color && typeof color === 'object') {
    const base = color.default ?? 'black'
    return { default: base, hover: color.hover ?? base, select: color.select ?? base }
  }
  return { default: 'black', hover: 'black', select: 'black' }
}

export const sortDisplayedImageEntries = (displayedImages: any): Array<[string, any]> => {
  return Object.entries(displayedImages)
    .map((entry, index) => ({
      entry,
      index,
      layerOrder: getImageLayerOrder(entry[1]),
    }))
    .sort((a, b) => {
      if (a.layerOrder === b.layerOrder) {
        return a.index - b.index
      }
      return a.layerOrder - b.layerOrder
    })
    .map((item) => item.entry)
}

/*
 drawerの目的
  UIのHTMLとcanvasを描画する。
*/
export class Drawer {
  private gameScreen: HTMLElement
  private nameView!: HTMLElement
  private messageText!: HTMLElement
  private interactiveView!: HTMLElement
  private ctx!: CanvasRenderingContext2D
  private screenHtml!: HTMLElement
  private config: any
  private fadeCanvas!: HTMLCanvasElement
  private fadeCtx!: CanvasRenderingContext2D
  isSkip: boolean = false
  readySkip: boolean = false
  // 文字送りの途中のクリックで「残りを一気に出す」ことになったら true。
  // 1 つの文は <br> や色・ルビの区切りごとに drawText を呼び直すので、次の区切りにも持ち越す。
  // 窓を消す（clearText：次の文・ページ送り）か、文の中の <wait> で戻す
  flushRest: boolean = false

  constructor(gameContainer: HTMLElement) {
    this.gameScreen = gameContainer
    // ウィンドウのリサイズ時にスケールを調整
    window.addEventListener('resize', () => this.adjustScale(this.gameScreen))
    // 初期ロード時にもスケールを調整
    this.adjustScale(this.gameScreen)
  }

  setScreen(screenHtml: HTMLElement, resolution: { width: number; height: number }) {
    this.screenHtml = screenHtml
    this.nameView = screenHtml.querySelector('#nameView') as HTMLElement
    this.messageText = screenHtml.querySelector('#messageView') as HTMLElement
    this.interactiveView = screenHtml.querySelector('#interactiveView') as HTMLElement
    // 選択肢が出ていない空の欄が、下の要素や文字送りのクリックを奪わないようにする
    this.syncChoicePointer()

    // canvasをDOMに追加する
    const canvas = document.createElement('canvas')
    // 背景とキャラを描く canvas。拡張（3D の層・演出）が探せるように印を付ける
    canvas.className = 'backgroundCanvas'
    canvas.width = resolution.width || 1280
    canvas.height = resolution.height || 720
    // canvasのコンテキストを取得する
    this.gameScreen.appendChild(canvas)
    this.ctx = canvas.getContext('2d') as CanvasRenderingContext2D
    // 黒で塗りつぶす
    this.ctx.fillStyle = 'black'
    this.ctx.fillRect(0, 0, this.ctx.canvas.width, this.ctx.canvas.height)
    // 初期ロード時にもスケールを調整
    this.adjustScale(this.gameScreen)

    // フェード用キャンバスをDOMに追加する
    this.fadeCanvas = document.createElement('canvas')
    this.fadeCanvas.className = 'fadeCanvas'
    this.fadeCanvas.style.position = 'absolute'
    this.fadeCanvas.style.top = '0'
    this.fadeCanvas.style.left = '0'
    this.fadeCanvas.style.pointerEvents = 'none' // クリックイベントを通過させる
    this.gameScreen.insertBefore(this.fadeCanvas, document.getElementById('messageWindow'))
    this.fadeCtx = this.fadeCanvas.getContext('2d')!
    // フェード用キャンバスのサイズを設定
    this.fadeCanvas.width = resolution.width
    this.fadeCanvas.height = resolution.height
  }

  // 話者名は文字として入れる（HTML として解釈しない）。
  // <say name="{{…}}"> で変数の値が入るので、プレイヤーが入力した名前や外から取ってきた文字がタグとして働かないように
  drawName(name: string) {
    this.nameView.textContent = name ?? ''
  }

  async drawText(text: string, wait: number, containerElement?: HTMLElement) {
    let element: HTMLElement = this.messageText
    // テキストを表示するコンテナ要素を指定した場合は、その要素に追加する
    if (containerElement) {
      this.messageText.appendChild(containerElement)
      element = containerElement
    }

    // パフォーマンス最適化: テキストノードを使用してDOM再構築を回避
    let textNode = document.createTextNode('')
    element.appendChild(textNode)
    // ruby要素の場合、ルビテキスト(<rt>)をベーステキストの後に追加する
    const addRubyText = (el: HTMLElement) => {
      if (el.tagName === 'RUBY' && el.dataset.rubyText) {
        const rt = document.createElement('rt')
        rt.textContent = el.dataset.rubyText
        el.appendChild(rt)
      }
    }
    addRubyText(element)

    // 文字（コードポイント）ごとに出す。絵文字などのサロゲートペアを途中で割らない
    const chars = Array.from(text)
    // このページに入るのは何文字目の手前までか（-1：まだ調べていない。ページの頭で一度だけ調べる）
    let pageEnd = -1
    // このテキストノードに入っている最初の文字の位置（ページを送ると進む）
    let nodeStart = 0
    // クリックで「残りを一気に出す」ことになったか
    let flush = this.flushRest
    let i = 0
    while (i < chars.length) {
      //prettier-ignore
      setTimeout(() => { this.readySkip = true, wait });
      // スキップボタンが押されたら、残りを待たずに表示する
      if (!flush && this.isSkip && this.readySkip) {
        flush = true
        this.flushRest = true
        this.readySkip = false
        this.isSkip = false
      }
      const paging = this.canPage()
      if (flush && !paging) {
        // 窓の高さを測れないときは、今までどおり残りをまとめて出す
        textNode.textContent += chars.slice(i).join('')
        break
      }

      if (paging && pageEnd < 0) pageEnd = this.findPageEnd(textNode, chars, i, element.tagName === 'RUBY')
      textNode.textContent += chars[i]
      // ふつうは pageEnd で送る。textOverflows は、途中で窓の大きさや書体が変わったときの備え
      if (paging && (i === pageEnd || this.textOverflows())) {
        // 窓に入りきらなくなった。あふれた行の頭（ルビは丸ごと）から先を次のページへ送る
        const shown = chars.slice(nodeStart, i + 1)
        const isRuby = element.tagName === 'RUBY'
        const keep = isRuby
          ? 0
          : i === pageEnd
            ? shown.length - 1
            : Math.max(0, Math.min(this.findLineStart(textNode, shown), shown.length - 1))
        textNode.textContent = shown.slice(0, keep).join('')
        if (containerElement && keep === 0) element.remove()
        if (!this.hasPageText()) {
          // 1 文字も残らない（1 行ぶんも入らない窓）。送っても同じなので、このページでは測るのをやめる
          if (containerElement && keep === 0) this.messageText.appendChild(element)
          textNode.textContent = shown.join('')
          this.pageGaveUp = true
        } else {
          await this.pageWait!()
          this.clearText()
          // 色つき・ルビの入れ物は、次のページで同じものを作り直して続ける
          if (containerElement) {
            element = containerElement.cloneNode(false) as HTMLElement
            this.messageText.appendChild(element)
          }
          textNode = document.createTextNode('')
          element.appendChild(textNode)
          addRubyText(element)
          nodeStart += keep
          // 英文の折り返しで行末に残っていた半角スペースを、ページの頭に持ち越さない（ルビの中は触らない）
          if (!isRuby) while (chars[nodeStart] === ' ' && nodeStart < chars.length - 1) nodeStart++
          i = nodeStart
          pageEnd = -1
          // ページを送ったクリックで、次のページまで一気に出さない
          flush = false
          this.isSkip = false
          continue
        }
      }
      i++
      if (!flush) await sleep(wait)
    }
  }

  // ---- 窓に入りきらない文のページ送り ----
  // 窓（#messageWindow）がいっぱいになったら pageWait() を待ち、窓を消して続きを出す。
  // pageWait は Core が入れる（クリック待ち。オート・スキップ・ログ・隠すも普段の待ちと同じ）。入っていなければ送らない。
  // 窓に data-wtk-overflow="scroll" と書いてあれば送らない（自前でスクロールさせる画面のため）
  pageWait: (() => Promise<void>) | null = null
  // 1 行も入らない窓で送り続けないための印。窓を消すと戻る
  private pageGaveUp: boolean = false

  private getMessageWindow(): HTMLElement | null {
    const view: any = this.messageText
    if (!view) return null
    return view.closest?.('#messageWindow') || view.parentElement || null
  }

  private canPage(): boolean {
    if (!this.pageWait || this.pageGaveUp) return false
    const win: any = this.getMessageWindow()
    if (!win || typeof win.getBoundingClientRect !== 'function') return false
    if (typeof document.createRange !== 'function') return false
    return win.dataset?.wtkOverflow !== 'scroll'
  }

  // 本文の下端が、窓の内側（padding と枠を除いたところ）の下端を越えているか
  // 画面は transform で拡縮されているので、padding は見た目の倍率に直してから比べる
  textOverflows(): boolean {
    const win = this.getMessageWindow()
    if (!win) return false
    const box = win.getBoundingClientRect()
    if (!box.height || !win.offsetHeight) return false
    const style = getComputedStyle(win)
    const scale = box.height / win.offsetHeight
    const inset = (parseFloat(style.paddingBottom) || 0) + (parseFloat(style.borderBottomWidth) || 0)
    const range = document.createRange()
    range.selectNodeContents(this.messageText)
    const text = range.getBoundingClientRect()
    if (!text.height) return false
    return text.bottom > box.bottom - inset * scale + 0.5
  }

  // chars の from 文字目から textNode に足していくと、何文字目の手前でページが終わるか（入りきるなら Infinity）。
  // 1 文字ずつ見せながら測ると、禁則や英単語の折り返しで次のページへ落ちる文字が、いったん見えてから消える。
  // 同期のまま仮に入れて測り、元に戻すので、画面には出ない
  private findPageEnd(textNode: Text, chars: string[], from: number, isRuby: boolean): number {
    const before = textNode.textContent || ''
    const overflows = (end: number) => {
      textNode.textContent = before + chars.slice(from, end).join('')
      return this.textOverflows()
    }
    let result = Infinity
    if (overflows(chars.length)) {
      // あふれる最小の文字数を二分探索で探す
      let fits = from
      let over = chars.length
      while (over - fits > 1) {
        const mid = Math.floor((fits + over) / 2)
        if (overflows(mid)) over = mid
        else fits = mid
      }
      overflows(over)
      const shown = [...Array.from(before), ...chars.slice(from, over)]
      const keep = isRuby ? 0 : Math.max(0, Math.min(this.findLineStart(textNode, shown), shown.length - 1))
      result = Math.max(from, from - Array.from(before).length + keep)
    }
    textNode.textContent = before
    return result
  }

  // textNode の最後の文字がある行の、行頭の文字の位置（shown の何文字目か）を返す。
  // 禁則や英単語の折り返しで、前の文字ごと次の行へ落ちていることがあるので、足した 1 文字だけでは決めない
  findLineStart(textNode: Text, shown: string[]): number {
    const range = document.createRange()
    const topOf = (index: number, offset: number) => {
      range.setStart(textNode, offset)
      range.setEnd(textNode, offset + shown[index].length)
      const rects = range.getClientRects()
      return rects.length ? rects[rects.length - 1].top : null
    }
    let offset = shown.join('').length
    let start = shown.length - 1
    offset -= shown[start].length
    const lineTop = topOf(start, offset)
    if (lineTop === null) return start
    for (let index = start - 1; index >= 0; index--) {
      offset -= shown[index].length
      const top = topOf(index, offset)
      if (top !== null && top < lineTop - 1) break
      start = index
    }
    return start
  }

  // このページに、もう出ている文字があるか（ルビの読みは数えない）
  private hasPageText(): boolean {
    const walk = (node: any): boolean => {
      if (node.nodeType === 3) return !!node.textContent
      if (node.tagName === 'RT') return false
      return Array.from(node.childNodes || []).some(walk)
    }
    return walk(this.messageText)
  }

  async drawLineBreak() {
    // パフォーマンス最適化: createElement を使用
    const br = document.createElement('br')
    this.messageText.appendChild(br)
  } 

  clearText() {
    this.pageGaveUp = false
    this.flushRest = false
    if (this.messageText) {
      this.messageText.innerHTML = ''
    }
  }

  static createDecoratedElement(element: any): HTMLElement {
    switch (element.type) {
      case 'color':
        const span = document.createElement('span')
        span.style.color = element.value
        return span
      case 'ruby':
        const ruby = document.createElement('ruby')
        ruby.dataset.rubyText = element.text
        return ruby
      case 'b':
        return document.createElement('strong')
      case 'i':
        return document.createElement('i')
      default:
        return document.createElement('span')
    }
  }

  // 選択肢の欄（#interactiveView）は、中に要素があるときだけクリックを受け取る。
  // 空のときは pointer-events: none にして、クリックを下の要素（ゲームの画面・文字送り）へ通す
  syncChoicePointer() {
    const view = this.interactiveView
    if (!view) return
    view.style.pointerEvents = view.childElementCount > 0 ? '' : 'none'
  }

  async drawChoices(choices: any): Promise<{ selectId: number; onSelect: any }> {
    let isSelect = false
    let selectId = 0
    let onSelect = 0

    // 選択肢ボタンの配置を設定する
    const interactiveView = document.querySelector('#interactiveView') as HTMLElement
    const CHOICE_HEIGHT = 50 // 1つの選択肢の高さ（px） - button.style.heightと一致させる必要がある
    const TWO_COLUMN_THRESHOLD = 6 // 2列レイアウトに切り替える選択肢の数

    if (choices.position == 'auto' || choices.position === undefined) {
      interactiveView.className = 'auto'
      
      // 選択肢の数に応じてレイアウトを調整
      const choiceCount = choices.content.length
      
      if (choiceCount >= TWO_COLUMN_THRESHOLD) {
        // 6つ以上の選択肢がある場合、2列レイアウトに切り替え
        interactiveView.style.flexWrap = 'wrap'
        interactiveView.style.columnGap = '20px' // 列間の余白を減らす
        interactiveView.style.alignContent = 'center'
      } else {
        // 少数の選択肢の場合、通常通り表示
        interactiveView.style.flexWrap = 'wrap'
        interactiveView.style.columnGap = ''
        interactiveView.style.alignContent = 'center'
      }
    } else {
      interactiveView.className = 'manual'
    }
    // 選択肢を表示
    const choiceCount = choices.content.length
    const useTwoColumns = choiceCount >= TWO_COLUMN_THRESHOLD
    
    for (const choice of choices.content) {
      const defaultImage =
        choice.default !== undefined ? choice.default : './src/resource/system/systemPicture/02_button/button.png'
      const hoverImage =
        choice.hover !== undefined ? choice.hover : './src/resource/system/systemPicture/02_button/button2.png'
      const selectImage =
        choice.select !== undefined ? choice.select : './src/resource/system/systemPicture/02_button/button3.png'
      const button = document.createElement('div')
      button.className = 'choice'
      if (interactiveView.className == 'manual') {
        button.style.position = 'absolute'
        button.style.top = choice.position?.y || 0
        button.style.left = choice.position?.x || 0
      }
      const colors = choiceColors(choice.color)
      button.style.color = colors.default
      // 2列レイアウトの場合は幅を調整
      button.style.width = useTwoColumns ? 'calc(50% - 10px)' : '100%'
      button.style.height = '50px'
      button.style.backgroundImage = `url(${defaultImage})`
      button.style.textAlign = 'center'
      button.style.backgroundRepeat = 'no-repeat'
      button.style.backgroundPosition = 'center'
      button.style.paddingTop = '20px'
      button.addEventListener('mouseenter', function () {
        // マウスが要素の上にあるときの背景色
        this.style.backgroundImage = `url(${hoverImage})`
        this.style.color = colors.hover
      })
      button.addEventListener('mouseleave', function () {
        // マウスが要素から離れたときの背景色
        this.style.backgroundImage = `url(${defaultImage})`
        this.style.color = colors.default
      })
      button.addEventListener('mousedown', function () {
        // マウスが要素を選択したときの背景色
        this.style.backgroundImage = `url(${selectImage})`
        this.style.color = colors.select
      })
      button.innerHTML = choice.label
      button.onclick = () => {
        this.interactiveView.querySelectorAll('.choice').forEach((element) => {
          element.parentNode?.removeChild(element)
        })
        this.syncChoicePointer()
        selectId = choice.id
        onSelect = choice.content
        isSelect = true
      }
      this.interactiveView.appendChild(button)
    }
    this.syncChoicePointer()

    // 選択待ち
    return new Promise((resolve) => {
      const intervalId = setInterval(() => {
        if (isSelect) {
          clearInterval(intervalId)
          resolve({ selectId, onSelect })
        }
      }, 100)
    })
  }

  async fadeIn(duration: number = 1000, img?: ImageObject, option?: object): Promise<void> {
    return this.fade(0, 1, duration, img, option)
  }

  async fadeOut(duration: number = 1000, img?: ImageObject, option?: object): Promise<void> {
    return this.fade(1, 0, duration, img, option)
  }

  private fade(start: number, end: number, duration: number, img?: ImageObject, option?: any): Promise<void> {
    return new Promise<void>((resolve) => {
      const startTime = performance.now()
      const pos: { x: number; y: number } = option?.pos || {
        x: 0,
        y: 0,
      }
      const size: { width: number; height: number } = option?.size || { width: this.fadeCanvas.width, height: this.fadeCanvas.height }
      const reverse: boolean = option?.look || false

      const animate = (currentTime: number) => {
        const elapsedTime = currentTime - startTime
        // 0〜1 に切り詰める（animateImageAlpha と同じ。#324）
        const progress = Math.min(Math.max(elapsedTime / duration, 0), 1)
        const currentAlpha = start + (end - start) * progress

        this.fadeCtx.clearRect(0, 0, this.fadeCanvas.width, this.fadeCanvas.height)
        this.fadeCtx.globalAlpha = currentAlpha
        if (img) {
          this.drawCanvas(
            img,
            pos,
            size,
            reverse,
            this.fadeCtx,
          )
        } else {
          this.fadeCtx.fillRect(0, 0, this.fadeCanvas.width, this.fadeCanvas.height)
        }

        if (progress < 1) {
          requestAnimationFrame(animate)
        } else {
          this.clear(this.fadeCtx)
          resolve()
        }
      }

      requestAnimationFrame(animate)
    })
  }

  show(displayedImages: any) {
    this.ctx.clearRect(0, 0, this.ctx.canvas.width, this.ctx.canvas.height)
    for (const [, imageData] of sortDisplayedImageEntries(displayedImages)) {
      const img: ImageObject = imageData.image
      const pos: { x: number; y: number } = imageData.pos || {
        x: 0,
        y: 0,
      }
      const size: { width: number; height: number } = imageData.size
      const reverse: boolean = imageData.look || false
      const entry: { time: number; wait: boolean } = imageData.entry || { time: 1, wait: false }
      if (entry.wait) {
        // 表示開始までの遅延処理
        setTimeout(() => {
          this.drawCanvas(img, pos, size, reverse)
        }, entry.time * 1000)
      } else {
        this.drawCanvas(img, pos, size, reverse)
      }
    }
    this.adjustScale(this.gameScreen)
  }

  // previousImage: 同じキーに既存表示があった場合の差し替え前の画像。フェードイン中はこれを下地として
  // 常時全不透明で描画し、新しい画像をその上にクロスフェードさせることで、切り替え中に何も表示されない
  // (黒画面になる)瞬間が生じないようにする。
  async fadeImageIn(
    name: string,
    displayedImages: any,
    duration: number = 1000,
    previousImage?: { image: any; pos: any; size: any; look?: any }
  ): Promise<void> {
    return this.animateImageAlpha(name, displayedImages, 0, 1, duration, previousImage)
  }

  async fadeImageOut(name: string, displayedImages: any, duration: number = 1000): Promise<void> {
    return this.animateImageAlpha(name, displayedImages, 1, 0, duration)
  }

  // displayedImagesをz-index順に描画しつつ、対象(name)の画像だけ透明度をアニメーションさせる。
  // fade()の別キャンバス合成と異なり同一キャンバスに描くため、対象画像が常に最前面になってしまう問題を避けられる。
  private animateImageAlpha(
    name: string,
    displayedImages: any,
    start: number,
    end: number,
    duration: number,
    previousImage?: { image: any; pos: any; size: any; look?: any }
  ): Promise<void> {
    return new Promise<void>((resolve) => {
      const startTime = performance.now()

      const animate = (currentTime: number) => {
        const elapsedTime = currentTime - startTime
        // requestAnimationFrame が渡す時刻は、そのフレームの始まりなので、startTime より前のことがある。
        // 負のままだと globalAlpha も負になり、Canvas はそれを無視して前の値（1）で描く（最初の 1 コマだけ不透明になる。#324）
        const progress = Math.min(Math.max(elapsedTime / duration, 0), 1)
        const currentAlpha = start + (end - start) * progress

        this.ctx.clearRect(0, 0, this.ctx.canvas.width, this.ctx.canvas.height)
        for (const [key, imageData] of sortDisplayedImageEntries(displayedImages)) {
          if (!imageData?.image) continue
          if (key === name && previousImage?.image) {
            this.ctx.globalAlpha = 1
            this.drawCanvas(previousImage.image, previousImage.pos || { x: 0, y: 0 }, previousImage.size, previousImage.look)
          }
          const pos = imageData.pos || { x: 0, y: 0 }
          this.ctx.globalAlpha = key === name ? currentAlpha : 1
          this.drawCanvas(imageData.image, pos, imageData.size, imageData.look)
        }
        this.ctx.globalAlpha = 1

        if (progress < 1) {
          requestAnimationFrame(animate)
        } else {
          resolve()
        }
      }

      requestAnimationFrame(animate)
    })
  }

  moveTo(name: string, displayedImages: any, pos: { x: number; y: number }, durning: number) {
    return new Promise((resolve) => {
      const target = displayedImages[name]
      const dest = { x: target.pos.x + Number(pos.x), y: target.pos.y + Number(pos.y) }

      gsap.to(target.pos, {
        x: dest.x,
        y: dest.y,
        duration: durning,
        ease: 'power2.out',
        onUpdate: () => {
          this.show(displayedImages)
        },
        onComplete: () => {
          resolve(null)
        },
      })
    })
  }

  clear(ctx?: CanvasRenderingContext2D) {
    if (ctx === undefined) {
      ctx = this.ctx
    }
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
  }

  drawCanvas(img: ImageObject, pos: any, size: any, reverse: any, ctx?: CanvasRenderingContext2D) {
    if (ctx === undefined) {
      ctx = this.ctx
    }
    const canvas = img.draw(reverse).getCanvas()
    // canvasから画像を取得して、this.ctxに描画（sizeを描画先サイズとして使用し、解像度に合わせて拡縮する）
    // sizeが未指定の場合はcanvas自体のサイズにフォールバックして後方互換を保つ
    const destWidth = size?.width ?? canvas.width
    const destHeight = size?.height ?? canvas.height
    ctx.drawImage(canvas, 0, 0, canvas.width, canvas.height, pos.x, pos.y, destWidth, destHeight)
  }

  adjustScale(targetElement: HTMLElement) {
    // ターゲット要素の元の幅と高さ
    const originalWidth = targetElement.scrollWidth // 例: 1280px
    const originalHeight = targetElement.scrollHeight // 例: 720px

    // ビューポートの幅と高さを取得
    const viewportWidth = window.innerWidth
    const viewportHeight = window.innerHeight

    // 幅と高さのスケールを計算
    const scaleX = viewportWidth / originalWidth
    const scaleY = viewportHeight / originalHeight

    // 幅と高さのうち、小さい方のスケールを選択（アスペクト比を維持）
    const scale = Math.min(scaleX, scaleY)

    // スケール後のサイズを計算
    const scaledWidth = originalWidth * scale
    const scaledHeight = originalHeight * scale

    // 中央配置のための位置を計算
    const offsetX = (viewportWidth - scaledWidth) / 2
    const offsetY = (viewportHeight - scaledHeight) / 2

    // ターゲット要素にスケールと位置を適用する。
    // transform ではなく個別の CSS プロパティ（translate / scale）を使い、transform を演出（揺れ・回転など）に空けておく。
    // 合成の順は translate → scale → transform なので、演出の transform は論理解像度の px のまま効く
    targetElement.style.transformOrigin = 'top left'
    targetElement.style.setProperty('translate', `${offsetX}px ${offsetY}px`)
    targetElement.style.setProperty('scale', `${scale}`)
    // 拡張（3D の描画面の画素数合わせなど）が倍率を読めるように、CSS 変数にも置く
    targetElement.style.setProperty('--wtk-scale', `${scale}`)
  }

  setVisibility(name: string, isVisible: boolean) {
    const target = this.screenHtml.querySelector(name) as HTMLElement
    if (target) {
      target.style.visibility = isVisible ? 'visible' : 'hidden'
    }
  }
}
