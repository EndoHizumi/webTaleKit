/**
 * 画面テンプレートの HTML を取ってくる。
 * - 同じ URL は取り直さない（同じテンプレートの画面へ切り替えるたびに 1 往復ふえるのを避ける）
 * - 失敗したものは覚えない（次に開くときに取り直す）
 */
const templateCache = new Map<string, Promise<string>>()

export function loadTemplate(url: string): Promise<string> {
  let p = templateCache.get(url)
  if (!p) {
    p = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`Template file not found: ${url}`)
      return r.text()
    })
    p.catch(() => templateCache.get(url) === p && templateCache.delete(url))
    templateCache.set(url, p)
  }
  return p
}

/**
 * 予備のテンプレート（fallback）がある画面用。取れなかったら空の HTML を返し、呼び出し側が予備に切り替える。
 * template を書かない <dialog> は、存在しない URL を取りに行って 404 になる。これを例外にすると、
 * 既定のダイアログが出せずにゲームが止まる
 */
export async function loadTemplateOrEmpty(url: string): Promise<string> {
  try {
    return await loadTemplate(url)
  } catch {
    return ''
  }
}

/** テスト用：覚えた HTML を捨てる */
export function clearTemplateCache(): void {
  templateCache.clear()
}
