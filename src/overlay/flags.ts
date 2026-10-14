/**
 * 「旗语」的**纯逻辑**：把共享内存里的旗帜字段翻译成"要画哪几面旗"。
 * 数据来源（Graphic，见 ACC-遥测数据参考.md §1.2.3 / §1.3）：
 *   · flag(1224)        = ACC_FLAG_TYPE（个人旗：1 蓝 / 2 黄 / 3 黑 / 4 白 / 5 格子 / 6 判罚 / 7 绿 / 8 橙）
 *   · globalYellow(1500) + globalYellow1..3(1504..1512) = 全场黄旗 / 各赛段黄旗
 *   · globalWhite(1516) / globalGreen(1520) / globalChequered(1524) / globalRed(1528)
 */

export type FlagKind = 'red' | 'black' | 'orange' | 'yellow' | 'white' | 'blue' | 'green' | 'chequered'

export interface FlagChip {
  kind: FlagKind
  /** 黄旗的赛段号（1/2/3）；没有赛段信息时为 null（不写字） */
  sector: number | null
}

export interface FlagInput {
  flag: number
  globalYellow: number
  globalYellow1: number
  globalYellow2: number
  globalYellow3: number
  globalWhite: number
  globalGreen: number
  globalChequered: number
  globalRed: number
}

const FLAG_BLUE = 1
const FLAG_YELLOW = 2
const FLAG_BLACK = 3
const FLAG_WHITE = 4
const FLAG_CHECKERED = 5
const FLAG_PENALTY = 6 // 用户要求：判罚旗不展示
const FLAG_GREEN = 7
const FLAG_ORANGE = 8

/**
 * 当前应该显示的旗子（**同时亮的全部**，按严重程度排序：红 > 黑 > 橙 > 黄 > 白 > 蓝 > 绿 > 格子）。
 * 黄旗按赛段逐个生成（S1/S2/S3 可以同时亮）；一个赛段信息都没有时给一面不带字的黄旗。
 */
export function flagChips(t: FlagInput): FlagChip[] {
  const out: FlagChip[] = []
  if (t.globalRed !== 0) out.push({ kind: 'red', sector: null })
  if (t.flag === FLAG_BLACK) out.push({ kind: 'black', sector: null })
  if (t.flag === FLAG_ORANGE) out.push({ kind: 'orange', sector: null })

  // 黄旗：优先按赛段展开
  const sectors = [1, 2, 3].filter(s => [t.globalYellow1, t.globalYellow2, t.globalYellow3][s - 1] !== 0)
  if (sectors.length > 0) {
    for (const s of sectors) out.push({ kind: 'yellow', sector: s })
  } else if (t.globalYellow !== 0 || t.flag === FLAG_YELLOW) {
    out.push({ kind: 'yellow', sector: null })
  }

  if (t.globalWhite !== 0 || t.flag === FLAG_WHITE) out.push({ kind: 'white', sector: null })
  if (t.flag === FLAG_BLUE) out.push({ kind: 'blue', sector: null })
  if (t.globalGreen !== 0 || t.flag === FLAG_GREEN) out.push({ kind: 'green', sector: null })
  if (t.globalChequered !== 0 || t.flag === FLAG_CHECKERED) out.push({ kind: 'chequered', sector: null })
  // flag === FLAG_PENALTY(6) → 按用户要求不展示
  return out
}
