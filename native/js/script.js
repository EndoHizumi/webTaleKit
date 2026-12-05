/**
 * Test driver: runs a game without a keyboard and saves screenshots.
 * One action per line:
 *   next          press Enter when the game waits for a click
 *   choose N      pick choice N (1 = first) when choices are shown
 *   say TEXT      type TEXT into <chat> and send it
 *   shot NAME     save the screen as SHOTS/NAME.ppm once the game waits for input
 *   wait MS       pause
 * Lines starting with # are comments. The game quits when the script ends.
 */
import * as std from 'qjs:std'

export const createScript = ({ file, shots, screen, fb }) => {
  const queue = (std.loadFile(file) || '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
  let chatWaiter = null
  let waitUntil = 0
  const started = Date.now()
  // waiting for the player: Enter, a choice, or a line in <chat>
  const idle = () => (screen.chatActive ? !!chatWaiter : screen.awaitingNext || !!screen.choosing)
  const s = {
    waitForInput(cb) {
      chatWaiter = cb
    },
    attach(core) {
      const poll = () => {
        if (Date.now() - started > 15 * 60 * 1000) {
          console.log('script: timeout')
          std.exit(3)
        }
        if (Date.now() < waitUntil) return
        const line = queue[0]
        if (line === undefined) {
          if (idle()) s.finish()
          return
        }
        const [cmd, ...rest] = line.split(' ')
        const arg = rest.join(' ')
        if (cmd === 'wait') {
          waitUntil = Date.now() + Number(arg)
          queue.shift()
        } else if (cmd === 'shot') {
          if (!idle()) return
          fb.shot(`${shots}/${arg}.ppm`)
          console.log(`shot ${arg}`)
          queue.shift()
        } else if (cmd === 'next') {
          if (!screen.awaitingNext || !screen.bindings) return
          queue.shift()
          screen.bindings.onNext()
          waitUntil = Date.now() + 600 // let clickWait notice (it polls every 500 ms)
        } else if (cmd === 'choose') {
          if (!screen.choosing) return
          queue.shift()
          screen.finishChoice(Number(arg) - 1)
        } else if (cmd === 'say') {
          if (!chatWaiter) return
          const w = chatWaiter
          chatWaiter = null
          queue.shift()
          w(arg)
        } else {
          console.log(`script: unknown action ${line}`)
          queue.shift()
        }
      }
      setInterval(poll, 50)
    },
    finish() {
      console.log('script: done')
      std.exit(0)
    },
  }
  return s
}
