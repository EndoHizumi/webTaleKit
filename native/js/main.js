/**
 * Entry point of the framebuffer runtime (bundled into wtk-native.js and run
 * by wtk-fb). Usage:
 *
 *   wtk-fb wtk-native.js GAME_DIR [--scene title] [--font FILE] [--fb /dev/fb0]
 *          [--chat "BIN -d DATA"] [--script FILE --shots DIR] [--size 1600x768]
 *
 * GAME_DIR is a WebTaleKit game folder: engineConfig.json, src/js/*.js (scenes
 * compiled with wtc) and src/resource/. --fb none draws off-screen (with
 * --script for tests: no keyboard, screenshots as PPM).
 */
import './polyfill'
import * as std from 'qjs:std'
import * as os from 'qjs:os'
import * as fb from 'wtk:fb'
import { Core } from '../../src/core/index.js'
import { Screen, bindKeyboard, createNativePlatform, makeResolver, quit } from './platform'
import { ChatEngine, createChatCommand } from './chat'
import { createScript } from './script'

const FONTS = [
  '/usr/share/fonts/truetype/vlgothic/VL-Gothic-Regular.ttf',
  '/usr/share/fonts/truetype/fonts-japanese-gothic.ttf',
  '/usr/share/fonts/truetype/takao-gothic/TakaoPGothic.ttf',
  '/usr/share/fonts/opentype/ipafont-gothic/ipagp.ttf',
  '/usr/share/fonts/opentype/ipafont-gothic/ipag.ttf',
  '/usr/share/fonts/truetype/droid/DroidSansFallbackFull.ttf',
  '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
  '/usr/share/fonts/noto-cjk/NotoSansCJK-Regular.ttc',
]

const parseArgs = (argv) => {
  const a = { gameDir: null, scene: 'title', fbdev: '/dev/fb0', font: null, chat: null, script: null, shots: null, size: null }
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i]
    const v = () => argv[++i]
    if (k === '--scene') a.scene = v()
    else if (k === '--font') a.font = v()
    else if (k === '--fb') a.fbdev = v()
    else if (k === '--chat') a.chat = v()
    else if (k === '--script') a.script = v()
    else if (k === '--shots') a.shots = v()
    else if (k === '--size') a.size = v()
    else if (!a.gameDir) a.gameDir = k
  }
  return a
}

const findFont = (want, gameDir) => {
  const list = [want, `${gameDir}/font.ttf`, `${gameDir}/font.ttc`, ...FONTS].filter(Boolean)
  for (const f of list) {
    const [st, err] = os.stat(f)
    if (!err && st) return f
  }
  return null
}

const main = async () => {
  const args = parseArgs(scriptArgs.slice(1))
  if (!args.gameDir) {
    console.log('usage: wtk-fb wtk-native.js GAME_DIR [--scene NAME] [--font FILE] [--fb DEV|none] [--chat "BIN ARGS"]')
    std.exit(2)
  }
  const gameDir = args.gameDir.replace(/\/$/, '')
  const config = JSON.parse(std.loadFile(`${gameDir}/engineConfig.json`) || '{}')
  const resolution = config.resolution || { width: 1280, height: 720 }
  const font = findFont(args.font, gameDir)
  if (!font) {
    console.log('wtk-fb: no Japanese font found; pass one with --font')
    std.exit(1)
  }
  const [sw, sh] = (args.size || '').split('x').map(Number)
  fb.init({
    fbdev: args.fbdev,
    font,
    logicalWidth: resolution.width,
    logicalHeight: resolution.height,
    width: sw || resolution.width,
    height: sh || resolution.height,
  })

  const screen = new Screen(resolution)
  const script = args.script ? createScript({ file: args.script, shots: args.shots, screen, fb }) : null
  const platform = createNativePlatform({ gameDir, screen, resolution })
  const core = new Core({ platform })
  core.setConfig({ ...core.engineConfig, ...config })

  if (args.chat) {
    const engine = new ChatEngine(args.chat.split(/\s+/).filter(Boolean).concat(['--json', '--keep-context']))
    screen.onQuit = () => engine.stop()
    core.registerCommand('chat', createChatCommand({ engine, screen, resolve: makeResolver(gameDir), script }))
  } else {
    core.registerCommand('chat', {
      execute: () => core.textHandler('（<chat> には --chat でモデルの指定が必要です）'),
    })
  }

  // count the click waits in progress: a <choice prompt> starts one without
  // awaiting it, so the wait mark alone does not say whether Enter is expected
  const clickWait = core.clickWait.bind(core)
  core.clickWait = async () => {
    screen.pendingClicks++
    try {
      return await clickWait()
    } finally {
      screen.pendingClicks--
    }
  }

  if (script) {
    script.attach(core)
  } else {
    // Ctrl+P saves the screen (PPM) in --shots, or in the game folder
    let n = 0
    screen.onShot = () => fb.shot(`${args.shots || gameDir}/screen-${String(++n).padStart(2, '0')}.ppm`)
    bindKeyboard(screen)
  }

  await core.start(args.scene)
  if (script) script.finish()
  quit(0)
}

main().catch((e) => {
  fb.ttyRaw(false)
  console.log(`wtk-fb: ${e && e.stack ? e.stack : e}`)
  std.exit(1)
})
