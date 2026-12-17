import { CommandHandler, ExecutionContext, ScenarioCommand } from '../core/CommandRegistry'
import { captureSceneVariables } from '../utils/sceneVariables'
import { pullSceneVariables } from '../core/sceneBinding'
import { resolveSaveSummary } from '../utils/saveSlots'
import { isFalseAttr } from '../utils/attr'
import { serializeImages } from '../utils/imageState'

export class SaveHandler implements CommandHandler {
  async execute(command: ScenarioCommand, context: ExecutionContext): Promise<void> {
    const { core, scenarioManager } = context
    const line: any = command
    const slot = line.slot || 'auto'
    const name = line.name || `セーブ${slot}`

    // init() やボタンのコールバックなど、<script> の関数が変えたモジュールの変数を先に取り込む。
    // 取り込まないと、次に {{…}} や if を通るまでの古い値がセーブに入る
    if (core.sceneBinding && core.sceneFile) pullSceneVariables(core.sceneBinding, core.sceneFile)

    const saveData = {
      slot: slot,
      name: name,
      timestamp: new Date().toISOString(),
      // 一覧に出す要約（<save summary="…"> か、シーンの saveSummary()）
      summary: resolveSaveSummary(line, core.sceneFile, core.expandVariable?.bind(core)),
      scenarioManager: {
        progress: JSON.parse(JSON.stringify((scenarioManager as any).progress)),
        sceneName: scenarioManager.getSceneName() || core.sceneConfig.name,
        currentIndex: scenarioManager.getIndex(),
        history: scenarioManager.getHistory ? [...scenarioManager.getHistory()] : [],
        // 選択肢で差し込まれた分岐（sub: true）を含む、今のシナリオ。currentIndex はこの配列の位置を指す
        scenario: JSON.parse(JSON.stringify(scenarioManager.getScenario() ?? [])),
        backlog: scenarioManager.getBacklog ? scenarioManager.getBacklog() : [],
      },
      sceneConfig: core.sceneConfig,
      // シーン変数（<script> から export した値のうち、JSON にできるもの）
      sceneVariables: captureSceneVariables(core.sceneFile),
      // 背景は backgroundImage に分けて入れる（前からの形）
      displayedImages: serializeImages(core.displayedImages, ['background']),
      backgroundImage: core.displayedImages.background?.image?.getImage()?.src || null,
      // 背景を <show mode="cg"> で出しているか。ロード後も <hide mode="cg"> で戻せるように
      backgroundMode: core.displayedImages.background?.mode || '',
      // 背景に掛けている効果（sepia など）
      backgroundEffects: core.displayedImages.background?.effects || [],
      // CG を出している間の、CG の前の画面の控え（背景と立ち絵）。CG を出していないときは空
      tempImages: core.displayedImages.background?.mode === 'cg' ? serializeImages(core.tempImages) : {},
      usedSounds: Object.keys(core.usedSounds).reduce((acc: Record<string, any>, key) => {
        acc[key] = {
          src: core.usedSounds[key].audio?.src || null,
        }
        return acc
      }, {}),
      bgmSrc: core.bgm?.src || null,
    }

    core.store.set(`save_${slot}`, saveData)

    if (!isFalseAttr(line.message)) {
      await core.textHandler({ content: [`ゲームをセーブしました: ${name}`], log: false })
    }
  }
}
