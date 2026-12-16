import { mergeSceneConfig } from './sceneConfig'

describe('mergeSceneConfig（シーンを切り替えたときの sceneConfig）', () => {
  const town = { name: 'town', template: './ui.html', background: './town.png', bgm: './town.mp3' }

  test('bgm を省いたシーンは、前のシーンの bgm を引き継がない（無音になる）', () => {
    const merged = mergeSceneConfig(town, { name: 'night', background: './night.png' })
    expect(merged.bgm).toBeUndefined()
    expect('bgm' in merged).toBe(false)
  })

  test('bgm を書いたシーンは、その曲になる', () => {
    expect(mergeSceneConfig(town, { name: 'inn', bgm: './inn.mp3' }).bgm).toBe('./inn.mp3')
  })

  test('ほかの省いた項目（template など）は、これまでどおり前のシーンの値を引き継ぐ', () => {
    const merged = mergeSceneConfig(town, { name: 'night' })
    expect(merged).toEqual({ name: 'night', template: './ui.html', background: './town.png' })
  })

  test('sceneConfig の無いシーンでも落ちない', () => {
    expect(mergeSceneConfig(town, undefined)).toEqual({ name: 'town', template: './ui.html', background: './town.png' })
    expect(mergeSceneConfig(undefined, { name: 'a' })).toEqual({ name: 'a' })
  })
})
