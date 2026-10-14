/**
 * 「进站预测」的**纯逻辑**（无副作用、可单测）。
 *
 * 用途：给定当前排行榜 + 一次假想的进站损失时间，算出两件事：
 *   ① 出站后**预测名次**（以及名次变化）
 *   ② 出站瞬间的**拥堵等级** Clear / Moderate / Crowded
 *
 * ## 与用户确认过的规则
 *   · **忽略所有在维修区里的车**（`inPit`；不知道它们何时出站，且出站也大概率不影响我的名次）
 *   · **秒差不可用的车（`gapMs == null`）单独忽略**
 *   · 若**所有**其它车的秒差都不可用（刚发车那种）→ 整体返回 `null` → 界面只显示一个 `--`
 *   · 出站瞬间的判定窗口 **±4 秒**；窗口内车数 **0~1 = Clear、2~4 = Moderate、≥5 = Crowded**
 *   · 停站期间"别人净赚我 `lossSeconds` 秒"是唯一的时间模型（各车按自己节奏跑，不做插值预测）
 *   · **整圈差优先**：`lapsDelta ≠ 0` 时按整圈判定前后，不让秒差掩盖套圈
 *
 * ## 秒差符号约定（与排行榜/排名组件一致，见 AGENTS）
 *   `gapMs > 0` = **对方领先我**（界面显示 `+xx.xx` 橙色）
 *   `gapMs < 0` = **我领先对方**（界面显示 `-xx.xx` 绿色）
 *   `lapsDelta > 0` = 对方套我；`< 0` = 我套对方
 */
import type { LeaderboardRow } from './leaderboard'

export type PitRating = 'clear' | 'moderate' | 'crowded'

/** 出站瞬间的判定窗口（秒）——用户定 ±4s */
export const PIT_WINDOW_SECONDS = 4
/** 窗口内车数达到这个值 → Moderate（用户定：2~4） */
export const PIT_RATING_MODERATE_MIN = 2
/** 窗口内车数达到这个值 → Crowded（用户定：≥5） */
export const PIT_RATING_CROWDED_MIN = 5

export interface PitPredictOptions {
  /** 这一次进站的**总损失时间**（秒）＝ 赛道进站损失 + 该情况下的额外耗时 */
  lossSeconds: number
  /** 判定窗口（秒），默认 4 */
  windowSeconds?: number
}

export interface PitPredictResult {
  /** 出站后预测名次；null = 无法判断（界面显示 --） */
  position: number | null
  /** 名次变化：负 = 上升、正 = 下降；null = 无法判断 */
  positionDelta: number | null
  /** 出站瞬间拥堵等级；null = 无法判断 */
  rating: PitRating | null
  /** 诊断：出站瞬间落在 ±窗口 内的车数 */
  nearbyCount: number | null
}

const EMPTY: PitPredictResult = { position: null, positionDelta: null, rating: null, nearbyCount: null }

/** 拥堵等级：0~1 Clear / 2~4 Moderate / ≥5 Crowded */
export function ratingOf(nearbyCount: number): PitRating {
  if (nearbyCount >= PIT_RATING_CROWDED_MIN) return 'crowded'
  if (nearbyCount >= PIT_RATING_MODERATE_MIN) return 'moderate'
  return 'clear'
}

/**
 * 预测一次进站的结果。
 * @param rows 当前排行榜（含我那一行；`isMe` 标记）
 * @param opts 损失时间等
 */
export function pitPredict(rows: LeaderboardRow[], opts: PitPredictOptions): PitPredictResult {
  const me = rows.find(r => r.isMe)
  if (!me || !Number.isFinite(opts.lossSeconds)) return EMPTY

  // 忽略站内车；剩下的是"赛道上能影响我名次的车"
  const others = rows.filter(r => !r.isMe && !r.inPit)
  if (others.length === 0) return EMPTY // 兜底：没有别人可判 → 全部 --（含单机/发车瞬间）

  // 秒差可用的车；全都不可用 = 刚发车那种 → 整体 --
  const usable = others.filter(r => r.gapMs != null && Number.isFinite(r.gapMs))
  if (usable.length === 0) return EMPTY

  const gainSec = opts.lossSeconds // 停站期间别人净赚我这么多秒
  const win = opts.windowSeconds ?? PIT_WINDOW_SECONDS

  let ahead = 0
  let nearby = 0
  for (const r of usable) {
    const gapSec = (r.gapMs as number) / 1000 // 正 = 他领先我
    const lap = Number.isFinite(r.lapsDelta) ? r.lapsDelta : 0

    // ① 名次：整圈差优先，其次看"他净赚我 gainSec 之后是否仍在我前面"
    if (lap > 0) {
      ahead++
    } else if (lap < 0) {
      // 我套他一圈：他不可能因为这次进站跑到我前面
    } else if (gapSec + gainSec > 0) {
      ahead++
    }

    // ② 拥堵：整圈差的车不算"出站瞬间挤在出口附近"；同圈看 ±win 窗口
    if (lap === 0 && Math.abs(gapSec + gainSec) <= win) nearby++
  }

  const position = ahead + 1
  const myPosition = Number.isFinite(me.position) ? me.position : null
  return {
    position,
    positionDelta: myPosition == null ? null : position - myPosition,
    rating: ratingOf(nearby),
    nearbyCount: nearby,
  }
}
