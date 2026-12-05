import { ImageObject } from "../resource/ImageObject"

export interface ScenarioSnapshot {
  scenario: any[]
  index: number
  sceneName: string
  progress: any
  history: any[]
}

export class ScenarioManager {
  private backlist: any
  private saveDataList: any
  private progress: any
  private ctx: any
  // 生成はsetBackgroundまで遅らせる（DOMの無い環境でもScenarioManagerを作れるように）
  private background: ImageObject | null = null
  private scenarioData: any

  constructor () {
    this.backlist = []
    this.saveDataList = []
    this.progress = {
      currentBackground: '',
      currentScene: '',
      currentIndex: 0,
      selected: {
        // '{scene名}'：[id]
      }
    }
  }

  setScenario (scenario: any, sceneName: string=''): void {
    const normalizedScenario = scenario ?? []
    this.scenarioData = JSON.parse(JSON.stringify(normalizedScenario))
    this.progress.currentScene = sceneName
    this.progress.currentIndex = 0
  }

  addScenario (scenario: any, index?: number): void {
    // 区別にsub=trueを追加
    const _scenario =  scenario.map((item: any) => ({ ...item, sub: true }))
    // この行を消すと動く(原因があまりにも単純でまぬけすぎたので、残しておく)
    // ('call','debug', {scenario, index})
    // index指定がある場合はその値に挿入する
    if(index !== undefined) {
      this.scenarioData.splice(index, 0, ..._scenario)
    } else {
      // 現在の位置に挿入する
      this.scenarioData.splice(this.progress.currentIndex, 0, ..._scenario)
    }
  }

  getScenario (): any {
    return this.scenarioData
  }

  next(): any {
    if (!Array.isArray(this.scenarioData)) {
      return null
    }
    if (this.progress.currentIndex >= this.scenarioData.length) {
      return null
    }

    const nextScenario = this.scenarioData[this.progress.currentIndex]
    this.progress.currentIndex += 1
    return nextScenario
  }

  hasNext(): boolean {
    if (!Array.isArray(this.scenarioData)) {
      return false
    }
    return this.progress.currentIndex < this.scenarioData.length
  }

  getIndex(): number {
    return this.progress.currentIndex
  }

  setIndex(index: number): void {
    this.progress.currentIndex = index
  }

  setSceneName(sceneName: string): void {
    this.progress.currentScene = sceneName
  }

  getSceneName(): string {
    return this.progress.currentScene
  }

  setHistory (text: any): void {
    this.backlist.push(text)
  }

  getHistory (): any[] {
    return this.backlist
  }

  snapshot(): ScenarioSnapshot {
    return {
      scenario: JSON.parse(JSON.stringify(this.scenarioData ?? [])),
      index: this.getIndex(),
      sceneName: this.getSceneName(),
      progress: JSON.parse(JSON.stringify(this.progress)),
      history: [...this.getHistory()],
    }
  }

  restore(snap: ScenarioSnapshot): void {
    this.scenarioData = JSON.parse(JSON.stringify(snap.scenario))
    this.progress = JSON.parse(JSON.stringify(snap.progress))
    this.progress.currentIndex = snap.index
    this.progress.currentScene = snap.sceneName
    this.backlist = [...snap.history]
  }

  setSelectedChoice (prompt:string, id:number):void {
    this.progress.selected[this.progress.currentScene] = {prompt, id}
  }

  setBackground(image: ImageObject): void {
   this.background = image
  }

  getBackground():ImageObject | null{
    return this.background;
  }
}
