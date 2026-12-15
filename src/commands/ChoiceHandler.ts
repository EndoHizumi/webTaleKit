import { CommandHandler, ExecutionContext, ScenarioCommand } from '../core/CommandRegistry'

export class ChoiceHandler implements CommandHandler {
  async execute(command: ScenarioCommand, context: ExecutionContext): Promise<void> {
    const { core, eventBus, scenarioManager } = context
    const line: any = command
    // <item if="…"> の条件が false の項目は表示しない。
    // 元の line は書き換えず、写しを渡す（同じ選択肢へ戻ったとき、そのときの条件で選び直すため）。
    // 選んだ結果は choice.id で返るので、項目を除いても履歴の selectId はずれない
    // ムスタッシュ構文があるときは、変数を展開する。これも写しに入れ、元の label（{{…}} のまま）は残す
    // （書き換えると、同じ選択肢へ戻ったときに最初の値のまま表示される）
    const visible = line.content
      .filter((choice: any) => choice.if === undefined || core.executeCode(`return ${choice.if}`))
      .map((choice: any) => ({ ...choice, label: core.expandVariable(choice.label) }))
    // 出せる項目がひとつも無いときは、選択肢を出さずに次へ進む。
    // 空のまま出すと、押せるボタンが無いまま選ばれるのを待ち続けて、ゲームが止まる
    if (visible.length === 0) {
      console.warn('<choice>: 条件に合う <item> がひとつも無いので、選択肢を飛ばしました', line)
      core.isNext = false
      return
    }
    if (line.prompt) core.textHandler(line.prompt)
    // choice:showイベントを発行して選択肢の表示と選択結果の取得をDefaultUIHandlerに委譲する
    const [result] = await eventBus.emit('choice:show', { ...line, content: visible })
    const { selectId, onSelect: selectHandler } = result || {}
    if (selectHandler !== undefined) {
      scenarioManager.addScenario(selectHandler)
    }
    scenarioManager.setHistory({ line, ...selectId })
    core.isNext = false
  }
}
