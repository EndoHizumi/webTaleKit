import { CommandHandler, ExecutionContext, ScenarioCommand } from '../core/CommandRegistry'

export class HideHandler implements CommandHandler {
  async execute(command: ScenarioCommand, context: ExecutionContext): Promise<void> {
    const { core, drawer } = context
    const line: any = command
    const isCg = line.mode === 'cg'
    const hasName = line.name !== undefined && line.name !== null && line.name !== ''
    const keys = this.resolveKeys(line, core.displayedImages, isCg, hasName)
    if (line.transition === 'fade') {
      // フェードアウト効果で非表示（他の画像とのz-index順を保ったまま対象画像だけをフェードさせる）
      for (const key of keys) {
        await drawer.fadeImageOut(key, core.displayedImages, line.duration || 1000)
      }
    }
    if (isCg) {
      core.displayedImages = { ...core.tempImages }
      core.tempImages = {}
    } else {
      keys.forEach((key) => delete core.displayedImages[key])
    }
    drawer.show(core.displayedImages)
  }

  /**
   * 消す画像のキーを決める。
   * - mode="cg"：<show mode="cg"> が入れる 'background'。name は要らない（書いてあっても無視する）
   * - name あり：その名前
   * - mode="cutin" で name なし：出ているカットインをすべて
   */
  private resolveKeys(line: any, images: Record<string, any>, isCg: boolean, hasName: boolean): string[] {
    if (isCg) {
      if (!images.background) throw new Error('Image not found: background (mode="cg")')
      return ['background']
    }
    if (hasName) {
      if (!images[line.name]) throw new Error(`Image not found: ${line.name}`)
      return [line.name]
    }
    if (line.mode === 'cutin') {
      const keys = Object.keys(images).filter((key) => images[key]?.mode === 'cutin')
      if (keys.length === 0) throw new Error('Image not found: no cutin is shown (mode="cutin")')
      return keys
    }
    throw new Error('<hide> requires "name" (it can be omitted only with mode="cg" or mode="cutin")')
  }
}
