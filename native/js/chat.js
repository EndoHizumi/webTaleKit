/**
 * <chat> — free conversation with a local language model inside a scenario.
 *
 *   <chat name="brain-ai" target="robot" exit="またね"
 *         normal="./src/resource/chara/robot.png" think="./src/resource/chara/robot_think.png"
 *         happy="..." sorry="..." greet="なんでも聞いてね"
 *         examples="東京タワーってどこにあるの？|12×34は？" />
 *
 * The player types (romaji becomes hiragana), Enter sends, Tab puts the next
 * of the example questions on the line (kanji cannot be typed on a console
 * without an input method); typing the exit word or Esc ends the chat and
 * the scenario continues.
 * The model runs as a child process speaking JSON lines (brainai --json):
 * {"t":"text","s":...} pieces of the reply, {"t":"tool",...} when it looks
 * something up or calculates, {"t":"end"} when the reply is complete.
 * While it reads a search result (slow on small machines) the status line
 * says what it is looking up and the character shows the "think" face.
 */
import * as os from 'qjs:os'
import * as std from 'qjs:std'
import { romajiToKana, romajiToKanaFinal } from './romaji'
import { keysToText } from './platform'

/** The model process (started once, kept for the whole game). */
export class ChatEngine {
  constructor(command) {
    this.command = command // [bin, ...args]
    this.listener = null
    this.ready = false
    this.readyWaiters = []
  }

  start() {
    if (this.pid) return
    const [toChildR, toChildW] = os.pipe()
    const [fromChildR, fromChildW] = os.pipe()
    const devnull = os.open('/dev/null', os.O_WRONLY)
    this.pid = os.exec(this.command, {
      block: false,
      stdin: toChildR,
      stdout: fromChildW,
      stderr: devnull,
    })
    os.close(toChildR)
    os.close(fromChildW)
    os.close(devnull)
    this.out = std.fdopen(toChildW, 'w')
    this.in = std.fdopen(fromChildR, 'r')
    os.setReadHandler(fromChildR, () => {
      const line = this.in.getline()
      if (line === null) {
        os.setReadHandler(fromChildR, null)
        this.dead = true
        if (this.listener) this.listener({ t: 'end', dead: true })
        return
      }
      let ev
      try {
        ev = JSON.parse(line)
      } catch (e) {
        return
      }
      if (ev.t === 'ready') {
        this.ready = true
        this.readyWaiters.splice(0).forEach((r) => r())
        return
      }
      if (this.listener) this.listener(ev)
    })
  }

  whenReady() {
    if (this.ready) return Promise.resolve()
    return new Promise((resolve) => this.readyWaiters.push(resolve))
  }

  /** Sends one message; onEvent gets the reply's events until {t:'end'}. */
  ask(message, onEvent) {
    return new Promise((resolve) => {
      this.listener = (ev) => {
        onEvent(ev)
        if (ev.t === 'end') {
          this.listener = null
          resolve()
        }
      }
      this.out.puts(message.replace(/\n/g, ' ') + '\n')
      this.out.flush()
    })
  }

  reset() {
    if (!this.out) return
    this.out.puts('/reset\n')
    this.out.flush()
  }

  stop() {
    if (this.pid) os.kill(this.pid, os.SIGTERM)
  }
}

export const createChatCommand = ({ engine, screen, resolve, script }) => ({
  async execute(command, context) {
    const { core } = context
    const name = command.name || 'brain-ai'
    const exitWord = command.exit || 'またね'
    const faces = {}
    for (const f of ['normal', 'think', 'happy', 'sorry']) {
      if (command[f]) faces[f] = await core.platform.loadImage(command[f])
    }
    const setFace = (f) => {
      const d = command.target && core.displayedImages[command.target]
      const img = faces[f] || faces.normal
      if (!d || !img || d.image === img) return
      d.image = img
      core.drawer.show(core.displayedImages)
    }
    const examples = (command.examples || '').split('|').map((e) => e.trim()).filter(Boolean)
    const hint = `${examples.length ? 'Tab: 質問例  ' : ''}Enter: 送る  「${exitWord}」で終わる`

    screen.chatActive = true
    engine.start()
    if (!engine.ready) {
      screen.setWindow({ name, text: '', status: 'よみこみ中…', input: null })
      await engine.whenReady()
    }
    screen.setWindow({ name, text: command.greet || '', status: '', hint, input: '▶ ', wait: 0 })
    setFace('normal')

    for (;;) {
      const line = await readLine(screen, script, examples)
      if (line === null || line === exitWord || line === '') {
        if (line === '' ) continue
        break
      }
      screen.setWindow({ text: '', status: 'かんがえ中…', input: '…' })
      setFace('think')
      let text = ''
      let glad = false // a calculation or a memo: keep the happy face
      await engine.ask(line, (ev) => {
        if (ev.t === 'tool') {
          const status = {
            search: `「${ev.arg}」をしらべています…`,
            calc: `けいさん中… ${ev.arg}`,
            time: '時計を見ています…',
            memo: 'メモ帳をひらいています…',
          }[ev.name] || ''
          screen.setWindow({ status })
          if (ev.name === 'search') setFace(/見つかりませんでした/.test(ev.result) ? 'sorry' : 'think')
          else if (ev.name === 'calc' || ev.name === 'memo') {
            glad = true
            setFace('happy')
          }
        } else if (ev.t === 'text') {
          text += ev.s
          if (screen.win.status) screen.setWindow({ status: '' })
          screen.setWindow({ text })
        } else if (ev.t === 'end') {
          if (ev.dead) text = text || '（モデルが止まりました）'
          const sorry = /見つかりません|わかりません|ごめん|載っていません|書かれていません/.test(text)
          setFace(sorry ? 'sorry' : glad ? 'happy' : 'normal')
          screen.setWindow({ text, status: '', input: '▶ ' })
        }
      })
      if (script && script.afterReply) script.afterReply()
    }
    screen.setWindow({ input: null, status: '', hint: '', text: '' })
    setFace('normal')
    screen.chatActive = false
  },
})

/** One line from the keyboard (or from the test script), shown in the window as it is typed. */
let nextExample = 0
const readLine = (screen, script, examples = []) =>
  new Promise((resolveLine) => {
    if (script) {
      script.waitForInput((text) => resolveLine(text))
      return
    }
    let raw = '' // typed romaji (converted when shown and sent)
    let fixed = '' // an example question put in with Tab (shown as is)
    const show = () => screen.setWindow({ input: `▶ ${fixed}${romajiToKana(raw)}_` })
    show()
    const handler = (bytes) => {
      for (let i = 0; i < bytes.length; i++) {
        const b = bytes[i]
        if (b === 13 || b === 10) {
          screen.keyHandlers = screen.keyHandlers.filter((h) => h !== handler)
          resolveLine((fixed + romajiToKanaFinal(raw)).trim())
          return true
        }
        if (b === 16 && screen.onShot) { // Ctrl+P: screenshot
          screen.onShot()
          continue
        }
        if (b === 0x1b) { // Esc: leave the chat
          screen.keyHandlers = screen.keyHandlers.filter((h) => h !== handler)
          resolveLine(null)
          return true
        }
        if (b === 9 && examples.length) { // Tab: an example question
          fixed = examples[nextExample++ % examples.length]
          raw = ''
          continue
        }
        if (b === 127 || b === 8) {
          if (raw) raw = Array.from(raw).slice(0, -1).join('')
          else fixed = Array.from(fixed).slice(0, -1).join('')
        } else if (b >= 0x20) {
          // printable ASCII or UTF-8 text typed through an input method / SSH
          let j = i
          while (j < bytes.length && bytes[j] >= 0x20 && bytes[j] !== 127) j++
          raw += keysToText(bytes.slice(i, j))
          i = j - 1
        }
      }
      show()
      return true
    }
    screen.keyHandlers.unshift(handler)
  })
