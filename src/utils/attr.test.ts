import { isFalseAttr } from './attr'

describe('isFalseAttr', () => {
  test('文字列の "false" と boolean の false を偽とみなす', () => {
    expect(isFalseAttr('false')).toBe(true)
    expect(isFalseAttr(false)).toBe(true)
  })

  test('書いていない・それ以外の値は偽ではない', () => {
    expect(isFalseAttr(undefined)).toBe(false)
    expect(isFalseAttr('true')).toBe(false)
    expect(isFalseAttr('')).toBe(false)
    expect(isFalseAttr(0)).toBe(false)
  })
})
