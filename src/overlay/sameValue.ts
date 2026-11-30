/**
 * 结构相等比较（主进程与渲染侧共用）：基本类型按值、数组逐项、普通对象逐键递归。
 * 同一引用直接判等，所以排行榜这类"缓存着不变的大数组"几乎零开销。
 * 用来替代 `JSON.stringify(a) === JSON.stringify(b)`：不分配字符串，也不受键顺序影响。
 */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a === 'number' && typeof b === 'number') return Number.isNaN(a) && Number.isNaN(b)
  if (a == null || b == null || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
      if (!sameValue(a[i], b[i])) return false
    }
    return true
  }
  if (Array.isArray(b)) return false
  const ra = a as Record<string, unknown>
  const rb = b as Record<string, unknown>
  let count = 0
  for (const key in ra) {
    if (!sameValue(ra[key], rb[key])) return false
    count++
  }
  for (const _key in rb) count--
  return count === 0
}
