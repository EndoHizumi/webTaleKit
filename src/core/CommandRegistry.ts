import { EventBus } from '../utils/eventBus'
import { ScenarioManager } from './scenarioManager'
import { Drawer } from './drawer'
import type { DomElementHandler } from './domElementHandler'

/** パーサーが生成するシナリオオブジェクト1件。エンジンはこれを逐次実行する */
export interface ScenarioCommand {
  type?: string // タグ名（省略時は 'text' 扱い）
  content?: (string | ScenarioCommand)[] // 子要素・テキスト
  [attr: string]: any // タグの属性（src, name, if 等）
}

/**
 * ハンドラから参照できるCoreの公開サーフェス。
 * expandVariable / executeCode / waitHandler 等の共通ユーティリティと、
 * StateManager導入までの暫定としてエンジン状態へのアクセスを提供する。
 */
export interface CoreFacade {
  // 共通ユーティリティ
  expandVariable(text: any): any
  executeCode(code: string): any
  waitHandler(line: any): Promise<void>
  clickWait(): Promise<void>
  checkResourceExists(url: string): Promise<boolean>
  getImageObject(line: any): Promise<any>
  getSoundObject(line: any): Promise<any>
  // タグディスパッチ用の薄いラッパー（ハンドラ間の相互呼び出しに使用）
  textHandler(scenarioObject: any): Promise<void>
  soundHandler(line: any): Promise<void>
  newpageHandler(line?: any): Promise<void> | void
  // シーン読み込み
  loadScene(sceneFileName: string): Promise<void>
  loadScreen(sceneConfig: any, options?: any): Promise<void>
  // エンジン状態（StateManager導入までの暫定アクセス）
  engineConfig: any
  sceneFile: any
  /** 読み込んだシーンファイルの名前（<route to> に書く名前。sceneConfig.name とは違うことがある）。古い作りのコアには無い */
  sceneFileName?: string
  /** タグとシーンのモジュールで変数をそろえるための対応表（src/core/sceneBinding.ts）。古い作りのコアには無い */
  sceneBinding?: any
  sceneConfig: any
  displayedImages: Record<string, any>
  tempImages: Record<string, any>
  usedSounds: Record<string, any>
  bgm: any
  store: any
  gameContainer: HTMLElement
  domElementHandler: DomElementHandler
  isAuto: boolean
  isNext: boolean
  isSkip: boolean
  isClickWaiting?: boolean // clickWait() でクリックを待っているあいだ true
  onNextHandler: (() => void) | null
  setBackground(image: any): void
  getBackground(): any
  clearAllTriggers(): void
}

/** ハンドラに渡す実行コンテキスト（依存注入） */
export interface ExecutionContext {
  eventBus: EventBus // UI/描画への通知
  scenarioManager: ScenarioManager // 進行状況・履歴・jump/call
  stateManager?: unknown // ゲーム状態（StateManager導入までは core 経由でアクセス）
  drawer: Drawer // Canvas層（IRenderBackend抽象化までの暫定）
  core: CoreFacade // 共通ユーティリティ
}

/** タグハンドラが実装すべきインターフェース */
export interface CommandHandler {
  execute(command: ScenarioCommand, context: ExecutionContext): Promise<void> | void
}

/**
 * 組み込みタグ（や登録済みのタグ）の前後に処理を足すためのフック。
 * ハンドラを差し替えずに済むので、元の処理（エンジンの更新で変わるもの）をそのまま使える。
 * after はハンドラが例外を投げても呼ばれる。
 */
export interface CommandHook {
  before?(command: ScenarioCommand, context: ExecutionContext): Promise<void> | void
  after?(command: ScenarioCommand, context: ExecutionContext): Promise<void> | void
}

/**
 * タグ名→ハンドラのマッピングを管理する純粋なディスパッチャ。
 * httpHandler解決・ifグローバル属性の評価・シナリオ進行は呼び出し側の責務。
 */
export class CommandRegistry {
  private handlers = new Map<string, CommandHandler>()
  private hooks = new Map<string, CommandHook[]>()

  /** ハンドラ登録。既存タグへの登録は上書きとなり、警告を出す */
  register(tagName: string, handler: CommandHandler): void {
    // WTSタグは大文字小文字非区別のため小文字に正規化する
    const normalized = tagName.toLowerCase()
    if (this.handlers.has(normalized)) {
      console.warn(`[CommandRegistry] Overriding existing handler for tag: "${normalized}"`)
    }
    this.handlers.set(normalized, handler)
  }

  /** 複数まとめて登録（組み込みタグのバルク登録用） */
  registerAll(handlers: Record<string, CommandHandler>): void {
    Object.keys(handlers).forEach((tagName) => {
      this.register(tagName, handlers[tagName])
    })
  }

  /** 登録解除。組み込みタグも解除可能（自己責任） */
  unregister(tagName: string): boolean {
    return this.handlers.delete(tagName.toLowerCase())
  }

  /**
   * タグの前後に処理を足す。複数足すと、before は足した順、after はその逆順に呼ぶ。
   * 戻り値の関数を呼ぶと外れる。ハンドラの上書き（register）をしても、フックは残る
   */
  hook(tagName: string, hook: CommandHook): () => void {
    const normalized = tagName.toLowerCase()
    const list = this.hooks.get(normalized) ?? []
    list.push(hook)
    this.hooks.set(normalized, list)
    return () => {
      const cur = this.hooks.get(normalized)
      const i = cur ? cur.indexOf(hook) : -1
      if (i >= 0) cur!.splice(i, 1)
    }
  }

  /** ディスパッチ実行 */
  async execute(command: ScenarioCommand, context: ExecutionContext): Promise<void> {
    const tagName = (command.type || 'text').toLowerCase()
    const handler = this.handlers.get(tagName)
    if (!handler) {
      throw new Error(`Error: Command type "${tagName}" is not defined`)
    }
    // 実行中にフックが外れても順番が崩れないよう、写しを使う
    const hooks = [...(this.hooks.get(tagName) ?? [])]
    for (const h of hooks) await h.before?.(command, context)
    try {
      await handler.execute(command, context)
    } finally {
      for (const h of hooks.reverse()) await h.after?.(command, context)
    }
  }

  /** 登録確認（validateScenario / Linter用） */
  has(tagName: string): boolean {
    return this.handlers.has(tagName.toLowerCase())
  }

  /** 登録済みタグ一覧（Linter / VSCode拡張用） */
  getRegisteredTags(): string[] {
    return Array.from(this.handlers.keys())
  }
}
