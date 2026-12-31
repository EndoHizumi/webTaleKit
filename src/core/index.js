import { Drawer } from './drawer'
import { ScenarioManager } from './scenarioManager'
import { ImageObject } from '../resource/ImageObject'
import { ResourceManager } from './resourceManager'
import { SoundObject } from '../resource/soundObject'
import engineConfig from '../../engineConfig.json'
import { sleep } from '../utils/waitUtil'
import { mergeSceneConfig } from '../utils/sceneConfig'
import { generateStore } from '../utils/store'
import { listSaveSlots, summarizeSave } from '../utils/saveSlots'
import { EventBus } from '../utils/eventBus'
import { DefaultUIHandler } from './defaultUIHandler'
import { DomElementHandler } from './domElementHandler'
import { logError } from '../utils/logger'
import { UI_ACTIONS, normalizeSlotCount } from './uiActions'
import { CommandRegistry } from './CommandRegistry'
import { registerBuiltinCommands } from '../commands'
import { createSceneBinding, pullSceneVariables, pushSceneVariables, assignSceneVariable } from './sceneBinding'

export class Core {
  constructor(options = {}) {
    // プロパティの初期化
    this.bgm = null
    this.isAuto = false
    this.isNext = false
    this.isSkip = false
    this.isClickWaiting = false
    // 窓に入りきらない文のページ送りで待っているあいだ true
    this.isPageWaiting = false
    // runScenario がタグを実行しているあいだ true（currentCommand はそのタグ）。画面のセーブ・ロードの窓が見る
    this.isRunningCommand = false
    this.currentCommand = null
    // 画面のボタンからロード・タイトルへ戻るたびに 1 増える。古いループと、その待ちを止めるため
    this.loopGeneration = 0
    this.isJumping = false
    this.onNextHandler = null
    this.sceneFile = {}
    this.sceneConfig = {}
    // 画面の要素の id と挙動の対応（bindUi で登録する）
    this.uiBindings = new Map()
    this.engineConfig = engineConfig
    // CommandRegistryの初期化（タグ→ハンドラのマッピングを登録制で管理する）
    this.commandRegistry = new CommandRegistry()
    const builtinHandlers = registerBuiltinCommands(this.commandRegistry)
    // triggerハンドラはシーン遷移時の全解除のために参照を保持する
    this.triggerHandler = builtinHandlers.trigger
    // gameContainerの初期化（HTMLのgameContainerを取得する）
    this.gameContainer = document.getElementById('gameContainer')
    // Drawerの初期化（canvasタグのサイズを設定する)
    this.drawer = new Drawer(this.gameContainer)
    // 文が窓に入りきらないときのページ送りの待ち（Drawer.drawText から呼ばれる）
    this.drawer.pageWait = () => this.waitPage()
    // ScenarioManagerの初期化（変数の初期値設定）
    this.scenarioManager = new ScenarioManager()
    // DomElementHandlerの初期化
    this.domElementHandler = new DomElementHandler(this.gameContainer, (content) => this.scenarioManager.addScenario(content))
    // ResourceManagerの初期化（引数にconfigを渡して、リソース管理配列を作る）
    this.resourceManager = new ResourceManager(import(/* webpackIgnore: true */ '/src/resource/config.js')) //  webpackIgnoreでバンドルを無視する
    this.displayedImages = {}
    this.tempImages = {}
    this.usedSounds = {}
    // ストレージの初期化
    this.store = generateStore()
    // EventBusの初期化
    this.eventBus = new EventBus()
    // DefaultUIHandlerの登録（customUI: trueの場合はスキップ）
    if (!options.customUI) {
      DefaultUIHandler.register(this.eventBus, this.drawer, this.gameContainer, () => this.engineConfig.resolution)
    }
  }

  setConfig(config) {
    // ゲームの設定情報をセットする
    this.engineConfig = config
  }

  // ハンドラに渡す実行コンテキスト（依存注入）を生成する
  getExecutionContext() {
    return {
      eventBus: this.eventBus,
      scenarioManager: this.scenarioManager,
      drawer: this.drawer,
      core: this,
    }
  }

  // タグ名を指定してCommandRegistry経由でハンドラを実行する（内部ディスパッチ用）
  dispatch(type, line = {}) {
    return this.commandRegistry.execute({ ...line, type }, this.getExecutionContext())
  }

  // カスタムタグの公式登録API
  registerCommand(tagName, handler) {
    this.commandRegistry.register(tagName, handler)
  }

  // タグの前後に処理を足す公式API（組み込みタグを包むために、ハンドラを差し替えなくてよい）
  //   const off = game.hookCommand('say', { before(cmd) { … }, after(cmd) { … } })
  // after はタグの処理が例外で止まっても呼ばれる。<say> は中で <text> の処理を通るので、text のフックも呼ばれる
  hookCommand(tagName, hook) {
    return this.commandRegistry.hook(tagName, hook)
  }

  // 全トリガーを解除する（<route>によるシーン遷移時に呼ばれる）
  clearAllTriggers() {
    if (this.triggerHandler) {
      this.triggerHandler.removeAll()
    }
  }

  async start(initScene) {
    try {
      // TODO: ブラウザ用のビルドの場合は、最初にクリックしてもらう
      // titleタグの内容を書き換える（setConfig で渡したゲームの設定を使う）
      document.title = this.engineConfig?.title ?? engineConfig.title
      // sceneファイルを読み込む
      await this.loadScene(initScene || this.getTitleScene())
      // 画面を表示する
      await this.loadScreen(this.sceneConfig)
      // 入力イベントを設定する（DefaultUIHandlerに委譲）
      await this.eventBus.emit('input:bind', {
        onNext: () => {
          if (this.onNextHandler) this.onNextHandler()
        },
        setSkip: (drawerSkip, coreNext) => {
          this.drawer.isSkip = drawerSkip
          this.isNext = coreNext
        },
        toggleAuto: () => {
          this.isAuto = !this.isAuto
        },
        toggleSkip: () => {
          this.isSkip = !this.isSkip
        },
        // 画面テンプレートの data-wtk-action ボタン用
        getState: () => ({ auto: !!this.isAuto, skip: !!this.isSkip }),
        setAuto: (on) => {
          this.isAuto = !!on
        },
        setSkipMode: (on) => {
          this.isSkip = !!on
        },
        getBacklog: () => this.getBacklog(),
        // core.bindUi で id に結んだ挙動
        getUiBindings: () => this.uiBindings,
        // セーブ・ロードの窓と「タイトルへ」
        slotCount: () => this.getSlotCount(),
        getSlot: (slot) => this.getSaveSlot(slot),
        saveToSlot: (slot) => this.saveFromUi(slot),
        loadFromSlot: (slot) => this.loadFromUi(slot),
        goTitle: () => this.goTitle(),
      })

      await this.textHandler({ content: ['タップでスタート'], log: false })
      // BGMを再生する
      await this.soundHandler({
        mode: 'bgm',
        src: this.sceneConfig.bgm,
        loop: true,
        play: true,
      })
      // シナリオを実行する
      await this.runScenarioLoop()
    } catch (error) {
      // エラーをログに記録（スタックトレース付き）
      await logError(error, 'Error in runScenario')
      // エラーをアラートで表示
      alert(`システムエラーが発生しました。\n詳細はコンソールで確認してください。:\n${error.message}`)
      throw error
    }
  }

  async loadScene(sceneFileName) {
    // sceneファイルを読み込む
    // ESモジュールの名前空間オブジェクトは外部から書き込み不可なため、プレーンオブジェクトにコピーする
    const moduleNamespace = await import(/* webpackChunkName: "[request]" */ `/src/js/${sceneFileName}.js`)
    // 読み込んだシーンファイルの名前（<route to> に書く名前）。sceneConfig.name とは違うことがあるので、セーブにはこちらも残す
    this.sceneFileName = sceneFileName
    this.sceneFile = { ...moduleNamespace }
    // タグとスクリプトの関数で、同じ変数の値が見えるようにする（#230）
    this.sceneBinding = createSceneBinding(moduleNamespace)
    // sceneファイルの初期化処理を実行
    if (this.sceneFile.init) {
      this.sceneFile.init(this.getAPIForScript())
    }
    // シナリオの進行状況を初期化
    this.scenarioManager.setScenario(this.sceneFile.scenario, sceneFileName)
    this.sceneConfig = mergeSceneConfig(this.sceneConfig, this.sceneFile.sceneConfig)
  }

  // ファイルの存在確認を行う関数
  // 一度あると分かったファイルは、問い合わせ直さない（画面の切り替えのたびに、テンプレート・背景・BGM へ
  // 1 往復ずつ増える。遠くのサーバーから開いたとき（VPN・回線の遅い端末）に、切り替えが目に見えて遅くなるため）
  async checkResourceExists(url) {
    this.knownResources ??= new Set()
    if (this.knownResources.has(url)) return true
    try {
      const response = await fetch(url, { method: 'HEAD' })
      if (response.ok) this.knownResources.add(url)
      return response.ok
    } catch (error) {
      return false
    }
  }

  async loadScreen(sceneConfig, options = {}) {
    const {
      isDialog = false, // ダイアログモードかどうか
      fallbackTemplate = null, // フォールバック用テンプレート
      skipBackground = false, // 背景画像の読み込みをスキップ
    } = options

    // 画面名を設定する。<dialog> はシーンの上に重ねるだけなので変えない
    // （変えると、ダイアログのボタンから <save> したとき、シーンではなくダイアログの name が記録され、ロードで読めない）
    if (!isDialog) {
      this.scenarioManager.progress.currentScene = sceneConfig.name
      this.scenarioManager.setSceneName(sceneConfig.name)
    }
    // テンプレートの存在確認（ダイアログ以外のみ）
    if (!isDialog && !(await this.checkResourceExists(sceneConfig.template))) {
      console.error(`Template file not found: ${sceneConfig.template}`)
      throw new Error(`Template file not found: ${sceneConfig.template}`)
    }

    if (!this.gameContainer) {
      throw new Error('Game container not found.')
    }

    // 画面の入れ直しの前後に合図を出す。通常画面の screen:load は #gameContainer の中身を置き換えるため、
    // registerCommand で足した層（3D の描画面など）も外れる。拡張は screen:beforeLoad で後片付けをし、
    // screen:loaded で新しい画面に付け直す（data.isDialog が true のときは中身を置き換えない）
    const screenEvent = { template: sceneConfig.template, sceneName: sceneConfig.name, isDialog }
    await this.eventBus.emit('screen:beforeLoad', screenEvent)

    // screen:loadイベントを発行してHTMLの読み込み・パース・DOM注入をDefaultUIHandlerに委譲する
    // テンプレートURLとフォールバック関数を渡すことで、UIフレームワークが独自のfetch/描画処理を実装できる
    await this.eventBus.emit('screen:load', {
      template: sceneConfig.template,
      isDialog,
      fallbackTemplate,
    })

    if (!skipBackground) {
      // 背景画像の存在確認
      if (!(await this.checkResourceExists(sceneConfig.background))) {
        throw new Error(`Background image not found: ${sceneConfig.background}`)
      } else {
        // 背景画像を表示する
        const background = await new ImageObject().setImageAsync(sceneConfig.background)
        this.displayedImages['background'] = {
          image: background,
          size: {
            width: this.gameContainer.clientWidth,
            height: this.gameContainer.clientHeight,
          },
        }
      }
      this.drawer.show(this.displayedImages)
    }

    // 新しい画面の要素と背景がそろった後
    await this.eventBus.emit('screen:loaded', screenEvent)
  }

  // シナリオを最後まで実行する。
  // 画面のボタンからロード・タイトルへ戻ったとき（jumpFromUi）は loopGeneration が変わり、それまでのループはそこで抜ける
  async runScenarioLoop() {
    const generation = this.loopGeneration
    while (generation === this.loopGeneration && this.scenarioManager.hasNext()) {
      await this.runScenario()
      await this.yieldToBrowser()
    }
  }

  // ループの外（画面のボタン）から、シナリオを回し直す。落ちたときは start() と同じく知らせる
  async restartScenarioLoop() {
    try {
      await this.runScenarioLoop()
    } catch (error) {
      await logError(error, 'Error in runScenario')
      alert(`システムエラーが発生しました。\n詳細はコンソールで確認してください。:\n${error.message}`)
    }
  }

  /**
   * 画面のボタン（ロードの窓・タイトルへ）から、シーンを読み替える。
   * 今のタグの続き（文のクリック待ち・選択肢を選んでいるところ）は捨てて、<load>・<route> と同じ処理で読み替え、
   * そこから新しくシナリオを回す。捨てた待ちは、もう進まない（clickWait・autoWait が loopGeneration を見る）
   */
  async jumpFromUi(type, line) {
    if (this.isJumping) return
    this.isJumping = true
    try {
      await this.settleText()
      this.loopGeneration = (this.loopGeneration ?? 0) + 1
      this.isNext = false
      this.isClickWaiting = false
      this.isRunningCommand = false
      this.currentCommand = null
      if (this.drawer) this.drawer.isSkip = false
      try {
        await this.dispatch(type, line)
      } catch (error) {
        console.warn(`[WebTaleKit] ${type === 'load' ? 'ロード' : 'タイトルへの移動'}に失敗しました`, error)
      }
    } finally {
      this.isJumping = false
    }
    await this.restartScenarioLoop()
  }

  // 文字送りの途中なら、残りを一気に出させてクリック待ちまで進める（捨てる文が、新しい画面のメッセージ窓に書き込み続けないように）
  async settleText(limit = 2000) {
    const isText = () => ['text', 'say'].includes(String(this.currentCommand?.type || 'text').toLowerCase())
    for (let t = 0; t < limit; t += 16) {
      if (!this.isRunningCommand || this.isClickWaiting || !isText()) return
      if (this.drawer) this.drawer.isSkip = true
      await sleep(16)
    }
  }

  // タイトルのシーン（engineConfig の titleScene。無ければ title）
  getTitleScene() {
    return this.engineConfig?.titleScene || 'title'
  }

  // セーブ・ロードの窓の枠の数（engineConfig の saveSlots。無ければ 6）
  getSlotCount() {
    return normalizeSlotCount(this.engineConfig?.saveSlots)
  }

  /**
   * セーブの窓から、その枠へセーブする（<save slot="…" message="false"> と同じ）。
   * タグの途中（文のクリック待ちなど）なら、ロードしたときにそのタグからやり直せる位置を記録する
   */
  async saveFromUi(slot) {
    return this.dispatch('save', { slot: String(slot), message: false, resumeCurrent: this.isRunningCommand === true })
  }

  /** ロードの窓から、その枠をロードする（<load slot="…"> と同じ） */
  async loadFromUi(slot) {
    if (!this.hasSave(slot)) {
      console.warn(`[WebTaleKit] 枠 ${slot} にセーブがありません`)
      return
    }
    return this.jumpFromUi('load', { slot: String(slot) })
  }

  /** タイトルのシーンへ戻る（<route to="…"> と同じ）。いまタイトルにいるときは何もしない */
  async goTitle() {
    const to = this.getTitleScene()
    if ((this.sceneFileName ?? this.scenarioManager.getSceneName()) === to) return
    return this.jumpFromUi('route', { to })
  }

  // 続けて動いた時間が budget ミリ秒を超えたら、一度ブラウザに制御を返す（描画・クリック・キーを処理させる）。
  // スキップ中の <wait> はすぐ戻るので、<wait>→<jump> の待ちのループに入ると、マイクロタスクだけで回り続けて
  // 一度もイベントループに戻らず、画面が固まり、スキップを切るクリックも届かなかった。
  // 毎行で譲るとスキップが遅くなる（setTimeout(0) は 4ms ほど掛かる）ので、時間で区切る
  async yieldToBrowser(budget = 16) {
    const now = Date.now()
    if (this.lastYieldAt === undefined) {
      this.lastYieldAt = now
      return
    }
    if (now - this.lastYieldAt < budget) return
    await sleep(0)
    this.lastYieldAt = Date.now()
  }

  async runScenario() {
    let scenarioObject = this.scenarioManager.next()
    if (!scenarioObject) {
      return
    }
    // シナリオオブジェクトのtypeプロパティに応じて、対応するハンドラをCommandRegistryから実行する
    const commandType = (scenarioObject.type || 'text').toLowerCase()

    // コマンドが存在しない場合のエラーハンドリング
    if (!this.commandRegistry.has(commandType)) {
      const errorMessage = `Error: Command type "${commandType}" is not defined`
      throw new Error(errorMessage)
    }

    // ifグローバル属性の処理
    // HTTP属性（get・post・put・delete）より先に見る。条件がfalseのタグは、リクエストも送らない
    if (scenarioObject.if !== undefined) {
      const condition = this.executeCode(`return ${scenarioObject.if}`)

      // 条件がfalseの場合、このタグの処理をスキップ
      if (!condition) {
        return
      }
    }

    // 今どのタグの途中か（画面のセーブの窓・ロードの窓が見る）
    this.isRunningCommand = true
    this.currentCommand = scenarioObject
    const generation = this.loopGeneration
    try {
      scenarioObject = await this.httpHandler(scenarioObject)

      await this.commandRegistry.execute(scenarioObject, this.getExecutionContext())
    } finally {
      // jumpFromUi で捨てたループのタグが、あとから終わっても、新しいループの印を消さない
      if (generation === this.loopGeneration) {
        this.isRunningCommand = false
        this.currentCommand = null
      }
    }
  }

  // 以下のxxxHandlerは、src/commands/ 配下の各CommandHandlerへ委譲する薄いラッパー。
  // getAPIForScript()やハンドラ間の相互呼び出しの互換性のために残している。
  async textHandler(scenarioObject) {
    // 文章だけの場合は、contentプロパティに配列として設定する
    if (typeof scenarioObject === 'string') scenarioObject = { content: [scenarioObject] }
    return this.dispatch('text', scenarioObject)
  }

  expandVariable(text) {
    if (typeof text !== 'string') return text
    return text.replace(/{{([^{}]+)}}/g, (match) => {
      const expr = match.slice(2, -2)
      const returnValue = this.executeCode(`return ${expr}`)
      return typeof returnValue == 'object' ? JSON.stringify(returnValue) : returnValue
    })
  }

  async waitHandler(line) {
    // line.timeがある場合、line.waitに代入する
    if (line.time) line.wait = line.time
    //prettier-ignore
    this.onNextHandler = () => { this.isNext = true }

    // line.waitが数値に変換可能な文字列の場合、数値に変換
    if (typeof line.wait === 'string' && !isNaN(Number(line.wait))) {
      line.wait = Number(line.wait)
    }

    // スキップモードが有効な場合は全ての待機をスキップする
    if (this.isSkip) {
      return
    }

    if (typeof line.wait === 'number') {
      if (line.wait > 0) {
        // 指定された時間だけ待機
        await sleep(line.wait)
      } else if (this.isAuto) {
        await this.autoWait(1500)
      }
    } else {
      if (this.isAuto) {
        // オートモードが有効な場合はデフォルト時間後に自動進行する。
        // 待っているあいだにオートが切れたら（ログ・隠す・オートのボタン）、進めずにクリック待ちへ移る。
        // ログや隠すを閉じてオートが戻れば、クリック待ちはそこで抜ける
        if (!(await this.autoWait(1500))) await this.clickWait()
      } else {
        // 改行ごとに入力待ち
        await this.clickWait()
      }
    }
  }

  // オートの待ち。ms 経つかスキップが入ったら true、途中でオートが切れたら false。
  // ひとつの長い sleep だと、待ち始めたあとにオートを切っても時間が来れば進んでしまうので、細かく刻んで見直す
  async autoWait(ms, step = 50) {
    const generation = this.loopGeneration
    for (let left = ms; left > 0; left -= step) {
      await sleep(Math.min(step, left))
      // jumpFromUi で捨てたループの待ちは、もう進めない
      if (generation !== this.loopGeneration) return new Promise(() => {})
      if (this.isSkip) return true
      if (!this.isAuto) return false
    }
    return true
  }

  // 窓に入りきらない文のページ送りの待ち。普段のクリック待ちと同じ道を通す（オートは時間で進み、スキップは止まらない）。
  // 文字送りの途中で呼ばれるので、クリックの受け口（押すと残りを一気に出す）は、待ったあとで元に戻す
  async waitPage() {
    const onNext = this.onNextHandler
    this.isNext = false
    this.isPageWaiting = true
    try {
      await this.waitHandler({})
    } finally {
      this.isPageWaiting = false
      this.onNextHandler = onNext
      this.isNext = false
    }
  }

  // クリック待ち処理
  // 待っているあいだは isClickWaiting が true。入るときに clickWait:start、抜けるときに clickWait:end を出す
  // （文字送りが終わってクリックを待っていることを、拡張が #waitCircle の見え方を調べずに知れるように）
  async clickWait() {
    // 待ちに入る前に押されたクリックは捨てる。前の待ちを抜けたあとも受け口は isNext を立てる形のままなので、
    // <show transition="fade"> や <wait time> の最中のクリックが残り、次の文が出たとたんに読まずに進んでいた
    this.isNext = false
    this.drawer.setVisibility('#waitCircle', true)
    this.isClickWaiting = true
    // page は、文の途中のページ送りの待ちなら true（文の終わりの待ちと見た目を変えたい画面のため）
    await this.eventBus.emit('clickWait:start', { page: this.isPageWaiting === true })
    const generation = this.loopGeneration
    await new Promise((resolve) => {
      const intervalId = setInterval(() => {
        // jumpFromUi で捨てたループの待ちは、もう進めない（新しいループのクリックを横取りしないように）
        if (generation !== this.loopGeneration) {
          clearInterval(intervalId)
          return
        }
        if (this.isNext || this.isAuto || this.isSkip) {
          this.drawer.setVisibility('#waitCircle', false)
          clearInterval(intervalId)
          this.isNext = false
          resolve(null)
        }
      }, 500)
    })
    this.isClickWaiting = false
    await this.eventBus.emit('clickWait:end')
  }

  async sayHandler(line) {
    return this.dispatch('say', line)
  }

  async choiceHandler(line) {
    return this.dispatch('choice', line)
  }

  jumpHandler(line) {
    return this.dispatch('jump', line)
  }

  async showHandler(line) {
    return this.dispatch('show', line)
  }

  async hideHandler(line) {
    return this.dispatch('hide', line)
  }

  async moveToHandler(line) {
    return this.dispatch('moveto', line)
  }

  async getImageObject(line) {
    const name = line.name || line.src.split('/').pop()
    let image

    // ファイルの存在確認
    if (!(await this.checkResourceExists(line.src))) {
      throw new Error(`Image file not found: ${line.src}`)
    }

    // 既にインスタンスがある場合は、それを使う
    if (Object.hasOwn(this.displayedImages, name) && this.displayedImages[name].image) {
      image = this.displayedImages[name].image
    } else {
      image = await new ImageObject().setImageAsync(line.src)
    }
    return image
  }

  async soundHandler(line) {
    return this.dispatch('sound', line)
  }

  async getSoundObject(line) {
    // 読み込み元は src（voice・path も受け付ける）。どれも無いときは、name で前に鳴らした音を探す
    const soundObjectPath = line.src || line.voice || line.path
    const name = line.name || (soundObjectPath ? String(soundObjectPath).split('/').pop() : undefined)
    let resource

    // ファイルの存在確認
    if (soundObjectPath) {
      if (!(await this.checkResourceExists(soundObjectPath))) {
        throw new Error(`Sound file not found: ${soundObjectPath}`)
      }
    }

    // 既にインスタンスがある場合は、それを使う
    if (Object.hasOwn(this.usedSounds, name)) {
      const targetResource = this.usedSounds[name]
      const soundObject = targetResource ? targetResource.audio : new SoundObject()
      resource = await soundObject.setAudioAsync(soundObjectPath)
    } else {
      resource = await new SoundObject().setAudioAsync(soundObjectPath)
    }
    return resource
  }

  newpageHandler(line) {
    return this.dispatch('newpage', line)
  }

  async ifHandler(line) {
    return this.dispatch('if', line)
  }

  async routeHandler(line) {
    return this.dispatch('route', line)
  }

  async callHandler(line) {
    return this.dispatch('call', line)
  }

  async httpHandler(line) {
    if (!(line.get || line.post || line.put || line.delete)) {
      return line
    }
    // 子要素の無いタグ（<call get="…"/> など）は content が無い
    const children = Array.isArray(line.content) ? line.content : []
    // progress属性を処理する
    // prettier-ignore
    const progressText = children.filter((content) => content.type === 'progress')[0]
    if (progressText) {
      await this.textHandler({ content: progressText.content, name: line.name, wait: 0, log: false })
    }
    // get,post,put,delete属性を処理する
    // header,dataタグは省略可能。子要素を{タグ名: 値}のオブジェクトに変換し、値はmustache記法で変数展開する
    const toObject = (type) =>
      (children.filter((content) => content.type === type)[0]?.content || [])
        .filter((item) => item.type)
        .reduce(
          (acc, item) => ({
            ...acc,
            [item.type]: this.expandVariable([].concat(item.content).join('')),
          }),
          {},
        )
    const headers = toObject('header')
    const body = toObject('data')
    const method = line.get ? 'GET' : line.post ? 'POST' : line.put ? 'PUT' : 'DELETE'
    const url = this.expandVariable(line.get || line.post || line.put || line.delete)
    const fetchOptions = {
      method,
      headers: headers,
    }
    if (method !== 'GET' && method !== 'HEAD') {
      fetchOptions.body = JSON.stringify(body)
    }
    const findContent = (type) => children.filter((content) => content.type === type)[0]?.content || []
    try {
      const response = await fetch(url, fetchOptions)
      // sceneFile にだけ書くと、シーンが export let res を持つとき、次の取り込みで元の値に戻ってしまう
      assignSceneVariable(this.sceneBinding, this.sceneFile, 'res', await response.json().catch(() => null))
      if (response.ok) {
        line.then = findContent('then')
      } else {
        line.error = findContent('error')
      }
    } catch (error) {
      // ネットワークエラー(オフライン・CORS拒否など)もerrorタグで扱う
      console.error(`HTTP request failed: ${url}`, error)
      assignSceneVariable(this.sceneBinding, this.sceneFile, 'res', { error: error.message })
      line.error = findContent('error')
    }
    if (Array.isArray(line.content)) {
      line.content = line.content.filter(
        (content) =>
          !(
            content.type &&
            (content.type === 'header' ||
              content.type === 'data' ||
              content.type === 'then' ||
              content.type === 'error' ||
              content.type === 'progress')
          ),
      )
    }
    return line
  }

  async dialogHandler(scenarioObject) {
    return this.dispatch('dialog', scenarioObject)
  }

  setBackground(image) {
    this.displayedImages['background'] = image
  }

  getBackground() {
    return this.displayedImages['background'].image
  }

  executeCode(code) {
    try {
      const binding = this.sceneBinding ?? createSceneBinding(null)
      // <script> の関数が書き換えたモジュールの変数を、先に取り込む（#230）
      pullSceneVariables(binding, this.sceneFile)
      const keys = Object.keys(this.sceneFile).filter((key) => /^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(key))
      const before = {}
      keys.forEach((key) => (before[key] = this.sceneFile[key]))
      const declarations = keys.map((key) => `let ${key} = _ctx[${JSON.stringify(key)}];`).join('\n')
      const writeBacks = keys.map((key) => `_ctx[${JSON.stringify(key)}] = ${key};`).join('\n')
      // finally：コードが途中で throw しても、そこまでの代入を残す（#243）
      const wrappedCode = `${declarations}\ntry {\nreturn (function() { ${code} })();\n} finally {\n${writeBacks}\n}`
      const func = new Function('_ctx', wrappedCode)
      try {
        return func(this.sceneFile)
      } finally {
        // このコードで代入した変数をモジュールにも戻し、関数の中で変わった値を取り込み直す
        pushSceneVariables(binding, this.sceneFile, before)
        pullSceneVariables(binding, this.sceneFile)
      }
    } catch (error) {
      throw new Error(`Error executing code: ${error.message}`)
    }
  }

  async executeScenario(scenarioObjects) {
    const snap = this.scenarioManager.snapshot()
    try {
      this.scenarioManager.setScenario(scenarioObjects)
      await this.runScenario()
      return { success: true }
    } catch (error) {
      console.error('scenario error:', error)
      return {
        success: false,
        error: error.message || 'Unknown error',
      }
    } finally {
      this.scenarioManager.restore(snap)
    }
  }

  // Scriptから安全にアクセスできるメソッドを定義
  getAPIForScript() {
    return {
      eventBus: this.eventBus,
      drawer: {
        drawName: this.drawer.drawName.bind(this.drawer),
        drawText: this.drawer.drawText.bind(this.drawer),
        drawChoices: this.drawer.drawChoices.bind(this.drawer),
        clearText: this.drawer.clearText.bind(this.drawer),
        show: this.drawer.show.bind(this.drawer),
        moveTo: this.drawer.moveTo.bind(this.drawer),
        fadeIn: this.drawer.fadeIn.bind(this.drawer),
        fadeOut: this.drawer.fadeOut.bind(this.drawer),
      },
      sound: {
        play: this.soundHandler.bind(this),
        stop: (name) => this.soundHandler({ name, stop: true }),
        pause: (name) => this.soundHandler({ name, pause: true }),
      },
      scenario: {
        jump: this.jumpHandler.bind(this),
        addScene: this.scenarioManager.addScenario.bind(this.scenarioManager),
        getProgress: () => this.scenarioManager.progress,
        setProgress: (progress) => (this.scenarioManager.progress = progress),
        getIndex: () => this.scenarioManager.getIndex(),
        setIndex: (index) => this.scenarioManager.setIndex(index),
        hasNext: () => this.scenarioManager.hasNext(),
        next: () => this.scenarioManager.next(),
        getHistory: () => this.scenarioManager.getHistory(),
        setHistory: (history) => this.scenarioManager.setHistory(history),
        setScenario: (scenario) => this.scenarioManager.setScenario(scenario),
        getScenario: () => this.scenarioManager.getScenario(),
        getSceneName: () => this.scenarioManager.progress.currentScene,
        setScreenName: (name) => (this.sceneConfig.name = name),
      },
      images: {
        get: this.getImageObject.bind(this),
        getAll: () => this.displayedImages,
        set: (name, image) => (this.displayedImages[name] = image),
        delete: (name) => delete this.displayedImages[name],
      },
      sounds: {
        get: (name) => this.usedSounds[name],
        getAll: () => this.usedSounds,
        set: (name, sound) => (this.usedSounds[name] = sound),
        delete: (name) => delete this.usedSounds[name],
        load: this.getSoundObject.bind(this),
      },
      background: {
        set: this.setBackground.bind(this),
        get: this.getBackground.bind(this),
      },
      wait: this.waitHandler.bind(this),
      clickWait: this.clickWait.bind(this),
      core: {
        text: this.textHandler.bind(this),
        choice: this.choiceHandler.bind(this),
        show: this.showHandler.bind(this),
        newpage: this.newpageHandler.bind(this),
        hide: this.hideHandler.bind(this),
        jump: this.jumpHandler.bind(this),
        sound: this.soundHandler.bind(this),
        say: this.sayHandler.bind(this),
        if: this.ifHandler.bind(this),
        moveto: this.moveToHandler.bind(this),
        route: this.routeHandler.bind(this),
        wait: this.waitHandler.bind(this),
        save: this.saveHandler.bind(this),
        load: this.loadHandler.bind(this),
      },
      save: {
        save: this.saveHandler.bind(this),
        load: this.loadHandler.bind(this),
        getSaveData: () => this.getSaveData(),
        setSaveData: (data) => this.setSaveData(data),
        getSaveList: () => this.getSaveList(),
        deleteSave: (slot) => this.deleteSave(slot),
        getSlots: () => this.getSaveSlots(),
        getSlot: (slot) => this.getSaveSlot(slot),
        hasSave: (slot) => this.hasSave(slot),
      },
      store: this.store,
      playback: {
        toggleAuto: () => {
          this.isAuto = !this.isAuto
        },
        setAuto: (value) => {
          this.isAuto = value
        },
        getAuto: () => this.isAuto,
        toggleSkip: () => {
          this.isSkip = !this.isSkip
        },
        setSkip: (value) => {
          this.isSkip = value
        },
        getSkip: () => this.isSkip,
      },
      sandbox: {
        execute: this.executeScenario.bind(this),
      },
    }
  }

  async saveHandler(line) {
    return this.dispatch('save', line)
  }

  async loadHandler(line) {
    return this.dispatch('load', line)
  }

  /**
   * ログ（読み返し）の写し。表示した文を古い順に { name, text } で返す。
   * text は {{…}} を展開し、タグを除いた素の文字列。エンジン自身の案内（セーブの通知など）は含まない
   */
  getBacklog() {
    return this.scenarioManager.getBacklog()
  }

  /**
   * 画面テンプレートの要素の id に、挙動を結ぶ。押しても文は進まない。
   *   game.bindUi('saveButton', () => game.save(1))   // ゲームが書いた関数（{ element, event } を受け取る）
   *   game.bindUi('autoButton', 'auto')               // エンジンの操作（auto・skip・hide・log・save・load・title）
   * 対応は id で覚えるので、start() の前でも、画面テンプレートが入れ替わったあとでも効く。
   * 同じ id にもう一度結ぶと、あとの挙動に置き換わる
   */
  bindUi(id, behavior) {
    if (typeof id !== 'string' || !id) throw new Error('bindUi: id は空でない文字列で指定してください')
    if (typeof behavior !== 'function' && !UI_ACTIONS.includes(behavior)) {
      throw new Error(`bindUi("${id}"): 挙動は関数か、${UI_ACTIONS.join('・')} のどれかで指定してください`)
    }
    this.uiBindings.set(id.replace(/^#/, ''), behavior)
    // auto・skip に結んだボタンへ、今の状態の札（aria-pressed・is-active）をすぐ付ける（何か押すまで付かなかった）
    this.eventBus?.emit('ui:sync')
    return this
  }

  /** bindUi で結んだ挙動を外す */
  unbindUi(id) {
    this.uiBindings.delete(String(id).replace(/^#/, ''))
    this.eventBus?.emit('ui:sync')
    return this
  }

  getSaveData() {
    const saveKeys = Object.keys(this.store).filter((key) => key.startsWith('save_'))
    return saveKeys
      .map((key) => this.store[key])
      .sort((a, b) => {
        return new Date(b.timestamp) - new Date(a.timestamp)
      })
  }

  setSaveData(data) {
    this.store.set(`save_${data.slot}`, data)
  }

  getSaveList() {
    return this.getSaveData()
  }

  /**
   * セーブ枠の一覧（新しい順）。{ slot, name, timestamp, sceneName, summary } だけを返す。
   * summary は <save summary="…"> か、セーブしたシーンの saveSummary() が返したもの
   */
  getSaveSlots() {
    return listSaveSlots(this.store)
  }

  /** 1 つの枠の要約。無ければ null */
  getSaveSlot(slot) {
    return summarizeSave(this.store.get(`save_${slot}`))
  }

  /** その枠にセーブがあるか */
  hasSave(slot) {
    return !!this.store.get(`save_${slot}`)
  }

  deleteSave(slot) {
    this.store.remove(`save_${slot}`)
  }
}
