/**
 * 画面に出ている画像（core.displayedImages の 1 件）を、セーブデータに入れる形にする・戻す。
 */

/** 画像に掛けた効果 1 つ。[種類, 値]。掛けた順に並べる（同じ画像に重ねて掛かるので、順番ごと覚える） */
export type ImageEffect = [kind: 'sepia' | 'mono' | 'blur' | 'opacity', value: any]

/** 画像（ImageObject）に効果を 1 つ掛ける。<show> と、ロードでの掛け直しの両方で使う */
export function applyEffect(image: any, effect: ImageEffect): void {
  const [kind, value] = effect
  if (kind === 'sepia') image.setSepia(value)
  else if (kind === 'mono') image.setMonochrome(value)
  else if (kind === 'blur') image.setBlur(value)
  else if (kind === 'opacity') image.setOpacity(value)
}

/** 画像を読み込み、セーブしたときの効果を同じ順で掛け直す */
async function loadWithEffects(src: string, effects: ImageEffect[] | undefined, loadImage: (src: string) => Promise<any>) {
  const image = await loadImage(src)
  ;(effects || []).forEach((effect) => applyEffect(image, effect))
  return image
}

/** セーブデータに入る画像 1 件 */
export interface SavedImage {
  src: string | null
  pos?: any
  size?: any
  look?: any
  entry?: any
  'z-index'?: any
  /** <show> のどの mode で出したか（cutin・cg など） */
  mode?: string
  /** 掛けている効果（sepia・mono・blur・opacity） */
  effects?: ImageEffect[]
}

/**
 * 画像の読み込み元を返す。
 * <show> は entry.src に書いたままのパスを入れる。シーンの背景のように src を持たないものは、画像の要素から取る。
 * entry.image は ImageObject（包み）なので、image.src は無い。getImage() で中の要素を取る（#321）
 */
export function imageSrc(entry: any): string | null {
  return entry?.src || entry?.image?.getImage?.()?.src || null
}

export function serializeImage(entry: any): SavedImage {
  return {
    src: imageSrc(entry),
    pos: entry?.pos,
    size: entry?.size,
    look: entry?.look,
    entry: entry?.entry,
    'z-index': entry?.['z-index'],
    mode: entry?.mode,
    effects: entry?.effects || [],
  }
}

/** まとめて直す。skip に入れたキー（'background' など）は入れない */
export function serializeImages(images: Record<string, any> | undefined, skip: string[] = []): Record<string, SavedImage> {
  const result: Record<string, SavedImage> = {}
  Object.keys(images || {}).forEach((key) => {
    if (!skip.includes(key)) result[key] = serializeImage(images![key])
  })
  return result
}

/**
 * セーブデータの画像を読み込み直して、displayedImages の形に戻す。src の無いものは飛ばす。
 * @param loadImage - src から画像（ImageObject）を作る関数
 */
export async function restoreImages(
  saved: Record<string, SavedImage> | undefined,
  loadImage: (src: string) => Promise<any>,
): Promise<Record<string, any>> {
  const result: Record<string, any> = {}
  for (const key of Object.keys(saved || {})) {
    const data = saved![key]
    if (!data?.src) continue
    result[key] = {
      image: await loadWithEffects(data.src, data.effects, loadImage),
      src: data.src,
      pos: data.pos,
      size: data.size,
      look: data.look,
      entry: data.entry,
      'z-index': data['z-index'] ?? 0,
      mode: data.mode || '',
      effects: data.effects || [],
    }
  }
  return result
}

/** 背景 1 枚を読み込み直す（背景はセーブデータの中で別の項目に分かれている） */
export async function restoreBackground(
  src: string,
  effects: ImageEffect[] | undefined,
  loadImage: (src: string) => Promise<any>,
): Promise<{ image: any; effects: ImageEffect[] }> {
  return { image: await loadWithEffects(src, effects, loadImage), effects: effects || [] }
}
