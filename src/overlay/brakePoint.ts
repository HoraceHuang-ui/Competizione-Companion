/**
 * 「刹车点」的**纯逻辑**（无副作用、可单测）：
 *   ① 按（赛道 + 车型）维护历史数据：一条记录 = 该组合最快**有效圈**的圈速 + **该圈所有刹车点**
 *   ② 根据"距下一个刹车点还有多少米"算显示相位（PUSH / GET READY / READY xx m / BRAKE NOW）
 *   ③ 提示音节奏
 *
 * ⚠️ 一条记录里是**一串点**，不是"本圈第一次刹车"那一个 —— 用户实测反馈："只有第一个弯记录到数据"，
 * 正确模型是每个刹车区各一个点（一圈通常 8~15 个）。
 *
 * 位置用**赛道进度**（0..1，来自广播的 splinePosition），距离按环形算，天然支持跨起终点线。
 */

/** 一个（赛道, 车型）组合的历史记录 */
export interface BrakeRecord {
  /** 该组合最快**有效圈**的圈速（ms）*/
  lapMs: number
  /** 该圈**所有刹车点**的赛道进度（0..1，升序）*/
  points: number[]
}

export type BrakeStore = Record<string, BrakeRecord>

/** 距下一个刹车点还有这么多米 → GET READY（用户定 150m）*/
export const GET_READY_M = 150
/** 进入倒计时（READY xx m，开始扩散填充）的距离（用户定 70m）*/
export const COUNTDOWN_M = 70
/** 到这个距离就 BRAKE NOW（用户定 4m）*/
export const BRAKE_M = 4
/**
 * 结束 BRAKE NOW（以及持续"嘟"）的踏板开度阈值：**松开到 10% 以下**才算松开（用户定 10%）。
 * 与上面的"开始刹车"阈值（5%，用来采刹车点）**故意分开** —— 一个管记录、一个管提示退出。
 */
export const BRAKE_RELEASE_THRESHOLD = 0.1
/** 判定"开始刹车"的踏板开度阈值（用户定 5%）*/
export const BRAKE_ON_THRESHOLD = 0.05
/** 同一个刹车区里相邻两次"踩下"至少隔这么远（米），防止点刹/ABS 把一条刹车区拆成多个点 */
export const MIN_POINT_GAP_M = 50

/** 存储键：赛道 id + 车型名（任一缺失 → null）*/
export function brakeKey(
  trackId: number | null | undefined,
  carModel: string | null | undefined,
): string | null {
  if (trackId == null || !Number.isFinite(trackId) || trackId < 0) return null
  if (carModel == null || carModel === '') return null
  return String(trackId) + '|' + carModel
}

/**
 * 规整一组刹车点：只留 0..1 的有限数，升序，去掉几乎重合的点。
 * 主进程与渲染侧都用这一份规则（两边各有一份实现，改的时候要一起改）。
 */
export function normalizePoints(raw: unknown, epsilon = 1e-6): number[] {
  if (!Array.isArray(raw)) return []
  const nums: number[] = []
  for (const v of raw) {
    const n = Number(v)
    if (!Number.isFinite(n) || n < 0 || n > 1) continue
    nums.push(Math.min(0.999999, n))
  }
  nums.sort((a, b) => a - b)
  const out: number[] = []
  for (const n of nums) {
    if (out.length === 0 || n - out[out.length - 1] > epsilon) out.push(n)
  }
  return out
}

/**
 * 记录一圈（纯函数）：
 *   · 该组合**没有**历史 → 写入本圈
 *   · 有历史且**本圈更快** → 覆盖（连同整串刹车点一起换掉）
 *   · 其它情况（更慢 / 空点集）→ 原样返回（引用不变）
 */
export function recordLap(
  store: BrakeStore,
  key: string | null,
  lapMs: number | null | undefined,
  points: unknown,
): BrakeStore {
  if (key == null) return store
  if (lapMs == null || !Number.isFinite(lapMs) || lapMs <= 0) return store
  const clean = normalizePoints(points)
  if (clean.length === 0) return store
  const prev = store[key]
  if (prev != null && prev.lapMs <= lapMs) return store
  return { ...store, [key]: { lapMs, points: clean } }
}

/**
 * 距**下一个**刹车点还有多少米：对每个点算环形距离，取最小的那个。
 * 刚过一个点时它自己的环形距离接近整圈长度，于是"下一个点"自然接管。
 */
export function distanceToNextPoint(
  points: number[] | null | undefined,
  mySpline: number | null | undefined,
  trackMeters: number | null | undefined,
): number | null {
  if (points == null || points.length === 0) return null
  if (mySpline == null || !Number.isFinite(mySpline)) return null
  if (trackMeters == null || !Number.isFinite(trackMeters) || trackMeters <= 0) return null
  let best: number | null = null
  for (const p of points) {
    let d = p - mySpline
    if (d < 0) d += 1
    const meters = d * trackMeters
    if (best == null || meters < best) best = meters
  }
  return best
}

/** 显示相位 */
export type BrakePhase = 'nodata' | 'push' | 'getReady' | 'countdown' | 'brake'

export interface BrakeState {
  phase: BrakePhase
  /** 距刹车点的米数（nodata 时为 null）*/
  distM: number | null
  /** 倒计时阶段的填充比例 0..1（70m = 0 → 4m = 1，线性）*/
  fill: number
}

/**
 * 算相位。保持期结束后**不能无脑回 PUSH**：调用方传实时 distM，
 * 若此刻已不足 300m 就会直接落到 getReady / countdown / brake。
 */
export function brakeState(input: {
  hasData: boolean
  distM: number | null
  holdingNow: boolean
}): BrakeState {
  // **没有历史数据**才是 NO DATA（用户定义）
  if (!input.hasData) {
  return { phase: 'nodata', distM: null, fill: 0 }
  }
  // 有历史但此刻量不出距离（赛道长度/自车进度还没到）→ 退回 PUSH，别误报"没数据"
  if (input.distM == null || !Number.isFinite(input.distM)) {
  return { phase: 'push', distM: null, fill: 0 }
  }
  const d = input.distM
  if (input.holdingNow || d <= BRAKE_M) {
    return { phase: 'brake', distM: d, fill: 1 }
  }
  if (d > GET_READY_M) return { phase: 'push', distM: d, fill: 0 }
  if (d > COUNTDOWN_M) return { phase: 'getReady', distM: d, fill: 0 }
  const span = COUNTDOWN_M - BRAKE_M
  const fill = span > 0 ? Math.min(1, Math.max(0, (COUNTDOWN_M - d) / span)) : 1
  return { phase: 'countdown', distM: d, fill }
}

/** 提示音间隔（ms）：0 = 不发声。用户定：**150-70m 不出声**（只保留视觉）、70-4m 每 0.5s 一声 */
export function beepIntervalMs(phase: BrakePhase): number {
  // 150-70m（GET READY）按用户要求**不出声**，只保留视觉
  if (phase === 'getReady') return 0
  if (phase === 'countdown') return 500
  return 0
}

/** brake 相位是**持续音** */
export function isContinuousBeep(phase: BrakePhase): boolean {
  return phase === 'brake'
}

/** 中间显示的文字 */
export function phaseText(state: BrakeState): string {
  switch (state.phase) {
    case 'nodata': return 'NO\nDATA'
    case 'push': return 'PUSH'
    case 'getReady': return 'GET\nREADY'
    case 'countdown': return 'READY\n' + Math.max(BRAKE_M, Math.ceil(state.distM ?? 0)) + 'm'
    case 'brake': return 'BRAKE\nNOW'
  }
}
