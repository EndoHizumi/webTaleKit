import { CommandHandler, ExecutionContext, ScenarioCommand } from '../core/CommandRegistry'
import { applyEffect, ImageEffect } from '../utils/imageState'

export class ShowHandler implements CommandHandler {
  async execute(command: ScenarioCommand, context: ExecutionContext): Promise<void> {
    const { core, drawer } = context
    const line: any = command
    const engineConfig = core.engineConfig
    // ムスタッシュ構文があるときは、変数の展開
    Object.keys(line).forEach((item) => {
      line[item] = core.expandVariable(line[item])
    })
    // 表示する画像の情報を管理オブジェクトに追加
    // bg・cg・effect は決まったキーに入れる。cutin・chara・mode なしは name（無ければファイル名）で持つ。
    // 以前は cutin・chara を空文字のキーで持っていたので、<hide name="…"> で消せなかった（#321）
    const fixedKeys: Record<string, string> = { bg: 'background', cg: 'background', effect: 'effect' }
    const key = fixedKeys[line.mode] || line.name || (line.src ? String(line.src).split('/').pop() : '')
    // 画像の表示位置を設定するための画面上の基準点を定義
    const baseLine = engineConfig.resolution.height / 2
    const centerPoint: Record<string, { x: number; y: number }> = {
      left: { x: engineConfig.resolution.width * 0.25, y: baseLine },
      center: { x: engineConfig.resolution.width * 0.5, y: baseLine },
      right: { x: engineConfig.resolution.width * 0.75, y: baseLine },
    }
    line.src = core.expandVariable(line.src)

    const sourceImage = core.displayedImages[key]
    const activeImage = sourceImage
      ? { ...sourceImage, pos: { ...sourceImage.pos }, size: { ...sourceImage.size } }
      : { image: null, pos: { x: 0, y: 0 }, size: { width: 0, height: 0 }, look: '', entry: '', 'z-index': 0, mode: '' }
    // srcが指定されておらず既存画像がある場合はそのまま再利用し、srcが変わった場合のみ読み込み直す
    const resolvedSrc = line.src || activeImage.src
    if (!activeImage.image || (line.src && activeImage.src !== line.src)) {
      if (!resolvedSrc) {
        throw new Error(`[ShowHandler] src is required: no src specified and no existing image found for key "${key}"`)
      }
      activeImage.image = await core.getImageObject({ ...line, src: resolvedSrc })
      // 画像を読み直したので、前の画像に掛けていた効果は引き継がない
      activeImage.effects = []
    }
    // 掛けた効果を順に覚えておく（セーブに入れて、ロードで掛け直す）。元の配列は書き換えない
    activeImage.effects = [...(activeImage.effects || [])]
    activeImage.src = resolvedSrc
    // 画像の表示位置を設定（座標指定がある場合はそれを優先、ない場合はdisplayImages.posの値を参照して設定）
    activeImage.pos.x = line.x || activeImage.pos.x || 0
    activeImage.pos.y = line.y || activeImage.pos.y || 0
    activeImage.size.width = line.width || activeImage.size.width || activeImage.image.getSize().width
    activeImage.size.height = line.height || activeImage.size.height || activeImage.image.getSize().height

    // charaモード（modeが未指定の場合も含む、bg/cg/cutin/effect以外）でwidth/heightが未指定の場合、
    // 解像度に収まるようアスペクト比を保って自動縮小する（拡大はしない）
    const isCharaLikeMode = !['bg', 'cg', 'cutin', 'effect'].includes(line.mode)
    if (isCharaLikeMode && !line.width && !line.height) {
      const naturalSize = activeImage.image.getSize()
      const fitScale = Math.min(
        engineConfig.resolution.width / naturalSize.width,
        engineConfig.resolution.height / naturalSize.height,
        1
      )
      activeImage.size.width = naturalSize.width * fitScale
      activeImage.size.height = naturalSize.height * fitScale
    }

    activeImage.look = line.look || activeImage.look || ''
    activeImage.entry = line.entry || activeImage.entry || ''
    activeImage['z-index'] = line['z-index'] || activeImage['z-index'] || 0
    // どの mode で出したかを覚えておく（<hide mode="cutin"> と、CG を重ねて出したときの判定に使う）
    activeImage.mode = line.mode || activeImage.mode || ''

    // line.modeが'cutin'の場合、center:middleのエイリアスを強制する
    if (line.mode === 'cutin') {
      line.pos = 'center:middle'
    }

    // line.modeが'cg'の場合、表示済み画像を一時的に保存して、表示する画像を背景画像として設定する
    if (line.mode === 'cg') {
      // CG を出している間にもう一度 CG を出したときは、控えを上書きしない（戻す先が CG 自身になってしまう）
      if (sourceImage?.mode !== 'cg') {
        core.tempImages = { ...core.displayedImages }
      }
      core.displayedImages = {}
      activeImage.size = { width: engineConfig.resolution.width, height: engineConfig.resolution.height }
    }

    if (line.pos) {
      const pos = line.pos.split(':')
      // top/middle/bottomは、画像の中心をどのY座標に合わせるかを示す基準点
      // （topを指定すると画像中心が画面上端に来るため、上半身が画面からはみ出す構図になる）
      const baseLines: Record<string, number> = {
        top: 0,
        middle: engineConfig.resolution.height / 2,
        bottom: engineConfig.resolution.height,
      }
      // エイリアスが設定されている場合、画像の中心点を求めて、画像の表示位置を設定する
      activeImage.pos.x = centerPoint[pos[0]].x - activeImage.size.width / 2
      activeImage.pos.y = baseLines[pos[1] || 'middle'] - activeImage.size.height / 2
    }

    const effects: ImageEffect[] = [
      ['sepia', line.sepia],
      ['mono', line.mono],
      ['blur', line.blur],
      ['opacity', line.opacity],
    ]
    effects
      .filter(([, value]) => value)
      .forEach((effect) => {
        applyEffect(activeImage.image, effect)
        activeImage.effects.push(effect)
      })

    core.displayedImages[key] = activeImage

    if (line.transition === 'fade') {
      // フェードイン効果で表示（他の画像とのz-index順を保ったまま対象画像だけをフェードさせる）
      // 同じキーに既存表示があった場合は、それを下地にクロスフェードさせ、切り替え中に画面が
      // 何も表示されない状態（黒画面）になることを防ぐ
      await drawer.fadeImageIn(key, core.displayedImages, line.duration || 2000, sourceImage)
    } else {
      // 通常の表示処理
      drawer.show(core.displayedImages)
    }
  }
}
