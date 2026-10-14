/**
 * 排行榜的**行选择**规则（纯函数，可单测）—— 用户要求：
 *   · 第 1 名**固定置顶**；
 *   · 再展示**用户当前名次及前后各两名**（共 5 行）；
 *   · 一边不够就**往另一边补位**（例：用户最后一名 → 第一名 + 用户的前 4 名 + 用户）；
 *   · 两边都不够就**减少行数**（小车场）。
 */
export interface RowLike {
  position: number
  isMe: boolean
  /** 是否在维修区（广播 carLocation ≥ 2）；预览样例可以不给 */
  inPit?: boolean
}

/**
 * 渲染侧的排行榜行类型（与主进程 `electron/main/acc-broadcast.ts` 的 `LeaderboardRow` 一一对应；
 * 渲染侧不能 import 主进程模块，所以这里再声明一份，改任一边记得同步）。
 */
export interface LeaderboardRow {
  carEntryId: number
  carId: number
  raceNumber: number | null
  driverName: string
  position: number
  bestLapMs: number | null
  lastLapMs: number | null
  /**
   * 秒差（正赛 = 分段跨线实测，段表还没数据时退回"进度差 × 参考圈速"的估算；
   * 其他节 = 与第一名最快圈之差）；第一名 / 不同圈 / 无法计算为 null
   */
  gapMs: number | null
  /** 秒差来源：`segments` = 分段跨线（实测）/ `ahead` = 进度差估算 / `bestLap` = 圈速之差 */
  gapKind: 'segments' | 'ahead' | 'bestLap' | null
  /**
   * **有符号圈差**：正 = 对方领先我 N 圈（他套我）；负 = 我领先对方 N 圈（我套他）；0 = 同一圈。
   * 非 0 时界面显示 `+N L` / `-N L`（**不显示秒差**）。
   */
  lapsDelta: number
  isMe: boolean
  /** 是否在维修区（`carLocation >= 2`）——进站预测用它忽略站内车 */
  /** 组别（GT3/GT4/GTC/TCX/GT2）；没有报名条目时为 null */
  group?: string | null
  inPit?: boolean
}

/** 用户窗口的行数（前后各两名 = 5） */
/** 默认「展示靠前排名」：显示服务器最靠前的第 1~N 名（默认 2） */
export const DEFAULT_AHEAD_ROWS = 2
/** 默认「展示前后排名」：显示我前后各 N 名（±N，默认 3） */
export const DEFAULT_BEHIND_ROWS = 3
/** 两个设置的取值范围（组件设置页的 slider 也是 1~5） */
export const ROWS_MIN = 1
export const ROWS_MAX = 5

export interface RowWindowOptions {
  /** 「展示靠前排名」：服务器最靠前的第 1~N 名（1~5，默认 2） */
  top?: number
  /** 「展示前后排名」：我前后各 N 名（±N，1~5，默认 3） */
  span?: number
}

function clampRows(value: unknown, fallback: number): number {
  const n = Math.round(Number(value))
  if (!Number.isFinite(n)) return fallback
  return Math.min(ROWS_MAX, Math.max(ROWS_MIN, n))
}

// 旧的固定窗口常量保留（仅作向后兼容，不再参与窗口计算）
export const WINDOW_SIZE = 5

export function selectLeaderboardRows<T extends RowLike>(rows: T[], opts: RowWindowOptions = {}): T[] {
  if (rows.length === 0) return []
  const sorted = [...rows].sort((a, b) => a.position - b.position)
  const leader = sorted[0]
  const hasMe = sorted.some(r => r.isMe)
  const top = clampRows(opts.top, DEFAULT_AHEAD_ROWS)
  const span = clampRows(opts.span, DEFAULT_BEHIND_ROWS)
  /** 头部固定展示的最靠前若干名 */
  const head = sorted.slice(0, top)

  // 认不到本人 → 只显示最前面的（含第一名）
  if (!hasMe) return sorted.slice(0, Math.max(1, top + span * 2 + 1))

  const meIndex = sorted.findIndex(r => r.isMe) // 0 基
  const n = sorted.length
  /**
   * 我这附近"**前后各 span 名**"，某一侧到底了就**把缺口补到另一侧**（用户 2026-10 要求）：
   *   · span=5 我在 P3（前面只有 2 名）→ 后面显示 8 名（2 + 8 = 2×span）
   *   · span=5 我在倒数第二名        → 前面显示 9 名（9 + 1 = 2×span）
   * ⚠️ 补位只作用于"前后"这一块；「靠前排名」(`head`) 是**独立的一块**，两者取并集，
   *    中间**允许空档**（例：span=5、top=3、我在 P11 → 显示 1-3 与 6-16，4/5 不显示）。
   * ⚠️ 两侧都补不动（榜单本身不够长）时自然收窄，不要死循环。
   */
  let before = Math.min(span, meIndex)
  let after = Math.min(span, n - 1 - meIndex)
  const short = span - before + (span - after)
  if (short > 0) {
    // 先往"后面"补（能补多少补多少），剩下的再往"前面"补
    const addAfter = Math.min(short, n - 1 - meIndex - after)
    after += addAfter
    const addBefore = Math.min(short - addAfter, meIndex - before)
    before += addBefore
  }
  /** 我这附近的连续一段（含我） */
  const nearby = sorted.slice(meIndex - before, meIndex + after + 1)

  /** 并集去重（同一行对象引用一致，Set 可直接按引用去重），再按名次排序 */
  const merged = new Set<T>([...head, ...nearby])
  return [...merged].sort((a, b) => a.position - b.position)
}
