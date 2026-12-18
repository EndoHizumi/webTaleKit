import { CommandHandler, ExecutionContext, ScenarioCommand } from '../core/CommandRegistry'
import { isFalseAttr } from '../utils/attr'
import { restoreImages, restoreBackground } from '../utils/imageState'
import { ImageObject } from '../resource/ImageObject'
import { restoreSceneVariables } from '../utils/sceneVariables'

export class LoadHandler implements CommandHandler {
  async execute(command: ScenarioCommand, context: ExecutionContext): Promise<void> {
    const { core, scenarioManager, drawer } = context
    const line: any = command
    const slot = line.slot || 'auto'

    const saveDataRaw = core.store.get(`save_${slot}`)
    if (!saveDataRaw) {
      throw new Error(`セーブデータが見つかりません: スロット${slot}`)
    }

    // ディープコピーで循環参照を回避
    const saveData = JSON.parse(JSON.stringify(saveDataRaw))

    const sceneName = saveData.scenarioManager.sceneName || saveData.sceneConfig.name
    // 読み直すファイルは、セーブしたときのシーンファイルの名前（古いセーブには無いので、そのときは sceneName）
    const sceneFile = saveData.sceneFile || sceneName
    if (!sceneFile) {
      throw new Error('Scene name not found in save data')
    }

    // シーンとプログレスを復元
    await core.loadScene(sceneFile)
    // シーン変数を保存したときの値に戻す（loadScene で初期値に戻っているため、その後で）。
    // sceneVariables のない古いセーブでは何もしない
    restoreSceneVariables(core.sceneFile, saveData.sceneVariables, core.sceneBinding)
    await core.loadScreen(saveData.sceneConfig, { skipBackground: true, skipBgm: true })

    // 読んだところまで復元
    // 選択肢の分岐の途中でセーブしたときも同じ位置に戻れるよう、差し込まれた分岐ごとシナリオを戻す。
    // scenario のない古いセーブでは、loadScene で読み直した元のシナリオのまま
    if (Array.isArray(saveData.scenarioManager.scenario)) {
      scenarioManager.setScenario(saveData.scenarioManager.scenario, sceneName)
    }
    scenarioManager.setSceneName(saveData.scenarioManager.sceneName)
    scenarioManager.setIndex(saveData.scenarioManager.currentIndex)
    scenarioManager.replaceHistory(saveData.scenarioManager.history || [])
    // ログ（古いセーブには無いので、そのときは空にする）
    if (scenarioManager.replaceBacklog) scenarioManager.replaceBacklog(saveData.scenarioManager.backlog)
    ;(scenarioManager as any).progress = { ...(scenarioManager as any).progress, ...saveData.scenarioManager.progress }

    // 画面の復元
    const loadImage = (src: string) => new ImageObject().setImageAsync(src)
    const screenSize = () => ({
      width: core.gameContainer.clientWidth,
      height: core.gameContainer.clientHeight,
    })
    core.displayedImages = {}
    if (saveData.backgroundImage) {
      core.displayedImages['background'] = {
        // 効果（sepia など）も掛け直す。古いセーブには無いので、そのときは効果なし
        ...(await restoreBackground(saveData.backgroundImage, saveData.backgroundEffects, loadImage)),
        src: saveData.backgroundImage,
        size: screenSize(),
        // CG を出したままセーブしたときは 'cg'（古いセーブには無い）
        mode: saveData.backgroundMode || '',
      }
    }
    // 立ち絵・カットインなど（重ね順と、どの mode で出したかも戻す）
    Object.assign(core.displayedImages, await restoreImages(saveData.displayedImages, loadImage))
    // CG の前の画面の控え。<hide mode="cg"> で元の背景と立ち絵に戻せるようにする（古いセーブには無いので、そのときは空）
    core.tempImages = await restoreImages(saveData.tempImages, loadImage)
    if (core.tempImages.background && !core.tempImages.background.size) {
      core.tempImages.background.size = screenSize()
    }

    // BGMの復元
    if (saveData.bgmSrc) {
      core.soundHandler({ mode: 'bgm', src: saveData.bgmSrc, loop: true, play: true })
    }

    drawer.show(core.displayedImages)

    if (!isFalseAttr(line.message)) {
      await core.textHandler({ content: [`ゲームをロードしました: ${saveData.name}`], log: false })
    }
  }
}
