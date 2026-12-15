import { loadTemplate, loadTemplateOrEmpty, clearTemplateCache } from './templateLoader'

const respond = (ok: boolean, body = '') => ({ ok, text: async () => body })

describe('画面テンプレートの取得', () => {
  let fetchMock: jest.Mock
  beforeEach(() => {
    clearTemplateCache()
    fetchMock = jest.fn()
    ;(globalThis as any).fetch = fetchMock
  })

  test('同じ URL は一度しか取りに行かない', async () => {
    fetchMock.mockResolvedValue(respond(true, '<div id="main"></div>'))
    expect(await loadTemplate('./a.html')).toBe('<div id="main"></div>')
    expect(await loadTemplate('./a.html')).toBe('<div id="main"></div>')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  test('無いテンプレートは例外。失敗は覚えず、次は取り直す', async () => {
    fetchMock.mockResolvedValueOnce(respond(false)).mockResolvedValueOnce(respond(true, 'ok'))
    await expect(loadTemplate('./b.html')).rejects.toThrow('Template file not found: ./b.html')
    expect(await loadTemplate('./b.html')).toBe('ok')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  test('予備のある画面（template を書かない <dialog>）では、404 でも通信の失敗でも空の HTML を返す', async () => {
    fetchMock.mockResolvedValueOnce(respond(false)).mockRejectedValueOnce(new Error('offline'))
    expect(await loadTemplateOrEmpty('undefined')).toBe('')
    expect(await loadTemplateOrEmpty('./c.html')).toBe('')
  })
})
