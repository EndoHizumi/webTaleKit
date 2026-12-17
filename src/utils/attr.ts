/**
 * 属性の値が「偽」と書かれているか。
 * .scene の属性は文字列で届くので、message="false" は 'false' になる。
 * スクリプトから組み立てたシナリオでは boolean の false のこともある。
 */
export function isFalseAttr(value: unknown): boolean {
  return value === false || value === 'false'
}
