// <dialog> の <action if="…">：条件が false のボタンは出さない。元のシナリオは書き換えない
import { DialogHandler } from './DialogHandler'
import { EventBus } from '../utils/eventBus'

const run = async (line: any, vars: Record<string, any>) => {
  const eventBus = new EventBus()
  let shown: any = null
  eventBus.on('dialog:show', (data: any) => void (shown = data))
  const core: any = {
    loadScreen: async () => {},
    expandVariable: (t: any) => t,
    executeCode: (code: string) => new Function(...Object.keys(vars), code)(...Object.values(vars)),
  }
  await new DialogHandler().execute(line, { core, eventBus, scenarioManager: { addScenario: () => {} } } as any)
  return shown
}

const line = () => ({
  type: 'dialog',
  name: 'day',
  template: './day.html',
  content: [
    { type: 'prompt', content: ['今日はどうする？'] },
    {
      type: 'actions',
      content: [
        { type: 'action', id: 'guild', label: 'ギルド', content: [] },
        { type: 'action', id: 'inn', label: '宿', if: 'fallen', content: [] },
        { type: 'action', id: 'gift', label: '贈り物', if: 'gifts > 0', content: [] },
      ],
    },
  ],
})

describe('DialogHandler の <action if>', () => {
  test('条件が false の action は渡さず、元の行はそのまま残す', async () => {
    const l = line()
    const shown = await run(l, { fallen: false, gifts: 1 })
    expect(shown.content[1].content.map((a: any) => a.id)).toEqual(['guild', 'gift'])
    expect(l.content[1].content.map((a: any) => a.id)).toEqual(['guild', 'inn', 'gift'])
  })

  test('開き直すたびに、そのときの条件で選び直す', async () => {
    const l = line()
    expect((await run(l, { fallen: true, gifts: 0 })).content[1].content.map((a: any) => a.id)).toEqual(['guild', 'inn'])
    expect((await run(l, { fallen: false, gifts: 2 })).content[1].content.map((a: any) => a.id)).toEqual(['guild', 'gift'])
  })
})

describe('出さない action の id', () => {
  test('hiddenIds に入れて渡す（テンプレートにあらかじめ書いたボタンを、表示側が取り除けるように）', async () => {
    const shown = await run(line(), { fallen: false, gifts: 0 })
    expect(shown.content[1].hiddenIds).toEqual(['inn', 'gift'])
  })

  test('全部出すときは hiddenIds を付けない。条件の式は 1 つにつき一度だけ評価する', async () => {
    const shown = await run(line(), { fallen: true, gifts: 1 })
    expect('hiddenIds' in shown.content[1]).toBe(false)

    let calls = 0
    const l = line()
    l.content[1].content = [{ type: 'action', id: 'once', label: 'x', if: 'count()', content: [] }] as any
    await run(l, { count: () => (calls++, false) })
    expect(calls).toBe(1)
  })
})
