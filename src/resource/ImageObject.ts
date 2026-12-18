export class ImageObject {
  // 表示済みの画像を管理するクラス
  private image: HTMLImageElement 
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private filter: string[] = []
  private opacity = 1

  constructor() {
    // 画像の読み込みと表示処理
    this.image = new Image()
    this.canvas = document.createElement('canvas')
    this.ctx = this.canvas.getContext('2d') as CanvasRenderingContext2D
  }

  getImage() {
    return this.image
  }

  setImage(img: HTMLImageElement) {
    // 画像の読み込みと表示処理
    this.image = img
    return this
  }

  getCanvas() {  
    return this.canvas
  }

  setCanvas(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    return this
  }

  getSize(){
    return {width: this.image ? this.image.width : 0, height: this.image ? this.image.height : 0}
  }

  async setImageAsync(src: string): Promise<ImageObject> {
    if (!src || src.length == 0) {
      return this
    }
    // 画像の読み込みと表示処理
    this.image.src = src
    return new Promise((resolve, reject) => {
      this.image.onload = () => {
        this.canvas.width = this.image.width
        this.canvas.height = this.image.height
        resolve(this)
      }
      this.image.onerror = () => {
        reject(new Error('画像の読み込みに失敗しました'));
      }
    })
  }

  // 自分のキャンバスを描き直す。前の絵の上に重ねないよう、毎回消してから、
  // いま掛かっている効果（filter）と不透明度（opacity）で 1 回だけ描く。
  // 以前は消さずに重ね描きしていたので、opacity を下げても下の不透明な絵が残り、半透明にならなかった
  draw(reverse = false): ImageObject {
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height)
    this.ctx.filter = this.filter.length > 0 ? this.filter.join(' ') : 'none'
    this.ctx.globalAlpha = this.opacity
    if (reverse) {
      this.ctx.save();
      this.ctx.scale(-1, 1);
      this.ctx.drawImage(this.image, -this.image.width,0);
      this.ctx.restore();
    } else {
      this.ctx.drawImage(this.image, 0, 0); 
    }
    return this
  }

  getOpacity(): number {
    return this.opacity
  }

  // 画像の透明度を変更（0〜1）。描き先（drawer）の globalAlpha とは掛け合わさるので、フェードとも両立する
  setOpacity(opacity: number): ImageObject {
    const value = Number(opacity)
    this.opacity = Number.isFinite(value) ? Math.min(Math.max(value, 0), 1) : 1
    return this.draw()
  }

  // アニメーション(フェードイン/フェードアウト)

  // セピア化
  setSepia(num = 100): ImageObject {
    this.filter.push(`sepia(${num}%)`)
    return this.draw()
  }

  // モノクロ化
  setMonochrome(num = 100): ImageObject {
    this.filter.push(`grayscale(${num}%)`)
    return this.draw()
  }

  // ぼかし
  setBlur(num = 2): ImageObject {
    this.filter.push(`blur(${num}px)`)
    return this.draw()
  }

  // フィルターの解除（不透明度はそのまま）
  clearFilter(): ImageObject {
    this.filter = []
    return this.draw()
  }
}
