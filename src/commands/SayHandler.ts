import { CommandHandler, ExecutionContext, ScenarioCommand } from '../core/CommandRegistry'

/** <say voice> のボイスを入れておく core.usedSounds のキー */
export const SAY_VOICE_NAME = 'say:voice'

export class SayHandler implements CommandHandler {
  async execute(command: ScenarioCommand, context: ExecutionContext): Promise<void> {
    const { core, scenarioManager } = context
    const line: any = command
    // say(name:string, pattern: string, voice: ボイスのパス,  ...text)
    // ボイスは BGM を止めず、効果音と同じく重ねて鳴らす（mode を付けない <sound> と同じ扱い）。
    // 名前を決まった 1 つにして同じ音の入れ物を使い回すので、次のセリフのボイスが鳴ると前のボイスは止まる。
    // 以前は path で渡していて、getSoundObject が src も voice も無いので落ち、ゲームが止まっていた
    if (line.voice) await core.soundHandler({ name: SAY_VOICE_NAME, src: line.voice, play: true })
    // httpレスポンス(then/error)はtextHandler側でcontentに結合される
    await core.textHandler({
      content: line.content,
      name: line.name,
      speed: line.speed || 25,
      then: line.then,
      error: line.error,
    })
    scenarioManager.setHistory(line)
  }
}
