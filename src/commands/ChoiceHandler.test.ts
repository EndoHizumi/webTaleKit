import { ChoiceHandler } from './ChoiceHandler'
import { ExecutionContext } from '../core/CommandRegistry'

/** シーン変数 vars を見て if 式を評価する、最小限の Core の代わり */
function makeContext(vars: Record<string, any>, pick: (shown: any) => any) {
  const shownList: any[] = []
  const history: any[] = []
  const added: any[] = []
  const core: any = {
    textHandler: jest.fn(),
    expandVariable: (text: any) => text,
    executeCode: (code: string) => new Function(...Object.keys(vars), code)(...Object.values(vars)),
    isNext: true,
  }
  const eventBus: any = {
    emit: async (_event: string, data: any) => {
      shownList.push(data)
      return [pick(data)]
    },
  }
  const scenarioManager: any = {
    addScenario: (s: any) => added.push(s),
    setHistory: (h: any) => history.push(h),
  }
  const context = { core, eventBus, scenarioManager } as unknown as ExecutionContext
  return { context, shownList, history, added }
}

const choiceLine = () => ({
  type: 'choice',
  content: [
    { type: 'item', id: 0, label: 'アイテムを使う', if: 'hasItem', content: [{ type: 'text', content: ['使った'] }] },
    { type: 'item', id: 1, label: '魔法を使う', if: 'mp >= 10', content: [{ type: 'text', content: ['唱えた'] }] },
    { type: 'item', id: 2, label: 'やめる', content: [{ type: 'text', content: ['やめた'] }] },
  ],
})

describe('ChoiceHandler の <item if>', () => {
  it('条件が false の項目は表示しない', async () => {
    const line = choiceLine()
    const { context, shownList } = makeContext({ hasItem: false, mp: 12 }, (shown) => ({ selectId: shown.content[0].id, onSelect: shown.content[0].content }))
    await new ChoiceHandler().execute(line as any, context)
    expect(shownList[0].content.map((c: any) => c.label)).toEqual(['魔法を使う', 'やめる'])
  })

  it('if のない項目と、条件が true の項目はすべて表示する', async () => {
    const { context, shownList } = makeContext({ hasItem: true, mp: 20 }, (shown) => ({ selectId: shown.content[0].id, onSelect: shown.content[0].content }))
    await new ChoiceHandler().execute(choiceLine() as any, context)
    expect(shownList[0].content).toHaveLength(3)
  })

  it('元の選択肢は書き換えず、次に実行したときはそのときの条件で選び直す', async () => {
    const line = choiceLine()
    const vars = { hasItem: false, mp: 0 }
    const first = makeContext(vars, (shown) => ({ selectId: shown.content[0].id, onSelect: shown.content[0].content }))
    await new ChoiceHandler().execute(line as any, first.context)
    expect(first.shownList[0].content.map((c: any) => c.label)).toEqual(['やめる'])
    expect(line.content).toHaveLength(3)

    vars.hasItem = true
    const second = makeContext(vars, (shown) => ({ selectId: shown.content[0].id, onSelect: shown.content[0].content }))
    await new ChoiceHandler().execute(line as any, second.context)
    expect(second.shownList[0].content.map((c: any) => c.label)).toEqual(['アイテムを使う', 'やめる'])
  })

  it('項目を除いても、選んだ項目の中身と id を返す', async () => {
    const { context, history, added } = makeContext({ hasItem: false, mp: 0 }, (shown) => {
      const item = shown.content.find((c: any) => c.label === 'やめる')
      return { selectId: item.id, onSelect: item.content }
    })
    const line = choiceLine()
    await new ChoiceHandler().execute(line as any, context)
    expect(added[0]).toEqual([{ type: 'text', content: ['やめた'] }])
    expect(history[0].line).toBe(line)
  })
})

describe('ChoiceHandler の label の変数展開', () => {
  it('元の label は {{…}} のまま残し、実行するたびにそのときの値で展開する', async () => {
    const vars = { sp: 4 }
    const line = { type: 'choice', content: [{ type: 'item', id: 0, label: '技（気力 {{sp}}）', content: [] }] }
    const run = async () => {
      const ctx = makeContext(vars, (shown) => ({ selectId: shown.content[0].id, onSelect: shown.content[0].content }))
      ctx.context.core.expandVariable = (text: string) => text.replace(/\{\{(\w+)\}\}/g, (_m, k) => String((vars as any)[k]))
      await new ChoiceHandler().execute(line as any, ctx.context)
      return ctx.shownList[0].content[0].label
    }
    expect(await run()).toBe('技（気力 4）')
    vars.sp = 1
    expect(await run()).toBe('技（気力 1）')
    expect(line.content[0].label).toBe('技（気力 {{sp}}）')
  })
})

describe('出せる項目が無い選択肢', () => {
  it('全部の条件が false なら、選択肢を出さずに次へ進む（止まらない）。元の行は残す', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {})
    const line: any = {
      type: 'choice',
      prompt: { content: ['どうする？'] },
      content: [
        { type: 'item', id: 0, label: 'アイテムを使う', if: 'hasItem', content: [] },
        { type: 'item', id: 1, label: '魔法を使う', if: 'mp >= 10', content: [] },
      ],
    }
    const { context, shownList, history, added } = makeContext({ hasItem: false, mp: 0 }, () => {
      throw new Error('選択肢を出してはいけない')
    })
    await new ChoiceHandler().execute(line, context)
    expect(shownList).toEqual([])
    expect(added).toEqual([])
    expect(history).toEqual([])
    expect((context.core as any).textHandler).not.toHaveBeenCalled() // 問いかけの文も出さない
    expect((context.core as any).isNext).toBe(false)
    expect(warn).toHaveBeenCalled()
    expect(line.content).toHaveLength(2)
    warn.mockRestore()
  })
})
