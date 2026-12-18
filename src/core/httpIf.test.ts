// HTTP 属性（get・post・put・delete）と if 属性：if が偽のタグはリクエストを送らない。子要素の無いタグでも落ちない
;(global as any).Image = class {}
;(global as any).document = { createElement: () => ({ getContext: () => null }) }

import { Core } from './index'

function makeCore(sceneFile: Record<string, any> = {}) {
  const core: any = Object.create(Core.prototype)
  core.sceneFile = sceneFile
  core.sceneBinding = undefined
  const queue: any[] = []
  core.scenarioManager = { next: () => queue.shift() }
  core.commandRegistry = { has: () => true, execute: jest.fn(async () => {}) }
  core.getExecutionContext = () => ({})
  core.textHandler = jest.fn(async () => {})
  const run = async (line: any) => {
    queue.push(line)
    await core.runScenario()
  }
  return { core, run }
}

const okResponse = (body: any) => ({ ok: true, json: async () => body })

let fetchMock: jest.Mock
beforeEach(() => {
  fetchMock = jest.fn(async () => okResponse({ message: 'hi' }))
  ;(global as any).fetch = fetchMock
})

describe('HTTP 属性と if 属性の順番', () => {
  test('if が偽なら、リクエストを送らず、タグも実行しない', async () => {
    const { core, run } = makeCore({ online: false })
    await run({ type: 'call', get: '/api/hello', if: 'online', content: [] })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(core.commandRegistry.execute).not.toHaveBeenCalled()
  })

  test('if が真なら、リクエストを送ってからタグを実行する', async () => {
    const { core, run } = makeCore({ online: true })
    await run({ type: 'call', get: '/api/hello', if: 'online', content: [] })
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('/api/hello', expect.objectContaining({ method: 'GET' }))
    expect(core.commandRegistry.execute).toHaveBeenCalledTimes(1)
  })

  test('if の無い HTTP 属性は、これまでどおり送る', async () => {
    const { run } = makeCore()
    await run({ type: 'call', post: '/api/save', content: [] })
    expect(fetchMock).toHaveBeenCalledWith('/api/save', expect.objectContaining({ method: 'POST', body: '{}' }))
  })
})

describe('子要素の無いタグの HTTP 属性', () => {
  test('content が無くても落ちず、リクエストを送って res に入れる', async () => {
    const { core, run } = makeCore({ res: null })
    await expect(run({ type: 'call', get: '/api/hello' })).resolves.toBeUndefined()
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(core.sceneFile.res).toEqual({ message: 'hi' })
    expect(core.commandRegistry.execute).toHaveBeenCalledTimes(1)
  })

  test('通信に失敗しても、content が無いタグで落ちない', async () => {
    fetchMock.mockImplementation(async () => {
      throw new Error('offline')
    })
    jest.spyOn(console, 'error').mockImplementation(() => {})
    const { core, run } = makeCore({ res: null })
    await expect(run({ type: 'call', delete: '/api/item/1' })).resolves.toBeUndefined()
    expect(core.sceneFile.res).toEqual({ error: 'offline' })
  })
})
