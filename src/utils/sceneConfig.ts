/**
 * 次のシーンの sceneConfig を、今の設定に重ねる。
 * 省いた項目（template など）は前のシーンの値を引き継ぐが、bgm だけは引き継がない。
 * bgm を省いたシーンは「無音」の意味（docs/api/sound.md）。引き継ぐと、前のシーンの曲が鳴り直す
 */
export function mergeSceneConfig(prev: Record<string, any> | null | undefined, next: Record<string, any> | null | undefined): Record<string, any> {
  const merged = { ...(prev || {}), ...(next || {}) }
  if (!next || next.bgm === undefined) delete merged.bgm
  return merged
}
