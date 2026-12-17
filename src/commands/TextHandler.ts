import { CommandHandler, ExecutionContext, ScenarioCommand } from '../core/CommandRegistry'
import { isFalseAttr } from '../utils/attr'
import { expandContent } from '../utils/expandContent'
import { toPlainText } from '../utils/plainText'

export class TextHandler implements CommandHandler {
  async execute(command: ScenarioCommand, context: ExecutionContext): Promise<void> {
    const { core, eventBus, drawer, scenarioManager } = context
    // 文章だけの場合は、contentプロパティに配列として設定する
    let scenarioObject: any = command
    if (typeof scenarioObject === 'string') scenarioObject = { content: [scenarioObject] }
    // httpレスポンスがある場合は、list.contentに追加して、表示対象に加える
    if (scenarioObject.then || scenarioObject.error) {
      scenarioObject.content = scenarioObject.content.concat(scenarioObject.then || scenarioObject.error)
    }

    //prettier-ignore
    core.onNextHandler = () => { drawer.isSkip = true }

    // text:clearイベントを発行してテキスト表示領域をクリアする
    await eventBus.emit('text:clear')

    // 話者名も、本文と同じように {{…}} を展開する（<say name="{{heroName()}}"> のような書き方のため）
    const speaker = core.expandVariable?.(scenarioObject.name || '') ?? (scenarioObject.name || '')

    // {{…}} は、ここで一度だけ展開する。表示とログ（読み返し）で、同じ写しを使うため。
    // 別々に展開すると、1 行につき中の関数が 2 回呼ばれる（副作用のある関数だと、二重に効く）
    const content = expandContent(scenarioObject.content, core.expandVariable?.bind(core))

    // ログ（読み返し）：地の文も台詞も、出し始める前に名前つきで残す（文字送りの途中やクリック待ちで読み返しを開いても、今の文が入るように）。エンジン自身の案内（log: false）は残さない
    if (!isFalseAttr(scenarioObject.log) && scenarioManager.addBacklog) {
      scenarioManager.addBacklog({
        name: speaker,
        text: toPlainText(content),
      })
    }

    // text:showイベントを発行してテキスト表示をDefaultUIHandlerに委譲する
    // content は展開済みなので、UI 側では展開しない（差し替えた UI ハンドラのために、同じ形の関数は渡す）
    await eventBus.emit('text:show', {
      name: speaker,
      content,
      speed: core.isSkip ? 1 : scenarioObject.speed || 25,
      expandVariable: (text: any) => text,
      waitFn: core.waitHandler.bind(core),
    })

    // wait: 0 が指定された場合(httpのprogress表示など)はクリック待ちせずに進む
    await core.waitHandler({ wait: scenarioObject.wait ?? scenarioObject.time })
    drawer.isSkip = false
    scenarioManager.setHistory(scenarioObject.content)
  }
}
