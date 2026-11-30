/**
 * 刹车点采集器（方案 B）：挂在覆盖层**渲染进程根**上，由 telemetry.ts 的样本分发驱动，
 * 所以**与「刹车点」组件是否启用无关** —— 组件禁用/隐藏后，只要还有别的遥测窗在，
 * 样本就一直在来，这里就一直在记（用户要求）。
 *
 * 采集规则（与组件里的原实现一致）：
 *   · 本圈内 brake 从 5% 以下升到 5% 以上 = 一次刹车点，记 spline 位置
 *   · 与上一个点相距 < 50m 视为同一次刹车，忽略
 *   · carLocation >= 2（维修区/站内）期间不采
 *   · 圈数增加时用**上一圈**的圈速提交；更快才覆盖（recordLap 内部判断）
 */
import { ref } from 'vue'
import { onTelemetrySample, useTelemetry } from '@/overlay/telemetry'
import {
  BRAKE_ON_THRESHOLD,
  MIN_POINT_GAP_M,
  brakeKey,
  recordLap,
  type BrakeStore,
} from '@/overlay/brakePoint'

const MIRROR_KEY = 'cc.brakePoints.v1'

/** 采集结果（组件可直接读，不必自己再采）*/
export const brakeStore = ref<BrakeStore>({})

/** 本圈正在采集的点（spline 0..1）*/
let lapPoints: number[] = []
/** 上一帧刹车开度（检测"踩下去"那一下）*/
let prevBrake = 0
/** 上一个记下的 spline（算 50m 间距）*/
let lastSpline: number | null = null
/** 本圈是否被标记无效（整圈累计；起步 3 秒内不采信，避开过线瞬间抖动）*/
let lapInvalid = false
/** 本圈期间是否真的进过维修区车道（carLocation === 2）*/
let wasInPitLane = false
/** 下一圈是出站圈（从维修区回到赛道后的那一圈，不记录）*/
let nextLapIsOut = false

function loadMirror(): BrakeStore {
  try {
    const raw = localStorage.getItem(MIRROR_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as BrakeStore
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function saveMirror(next: BrakeStore) {
  try {
    localStorage.setItem(MIRROR_KEY, JSON.stringify(next))
  } catch {
    /* 隐私模式/配额：忽略 */
  }
}

/** 提交一圈：写镜像 + 走 IPC 落盘 */
function commitLap(key: string, lapMs: number, points: number[]) {
  const next = recordLap(brakeStore.value, key, lapMs, points)
  brakeStore.value = next
  saveMirror(next)
  // 与其它组件一致：覆盖层窗口的 IPC 走 window.ipcRenderer.invoke
  const ipc = (
    window as unknown as {
      ipcRenderer?: { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> }
    }
  ).ipcRenderer
  try {
    void ipc?.invoke('brakePoints:record', key, lapMs, [...points])
  } catch {
    /* 忽略：镜像已存，下次挂载会对齐 IPC */
  }
}

let started = false

/** 启动采集（幂等）*/
export function startBrakeRecorder(): void {
  if (started) return
  started = true
  brakeStore.value = loadMirror()
  const tm = useTelemetry()
  void tm
  let lastLaps = -1
  let lastLapMs: number | null = null
  onTelemetrySample(s => {
    // ---- 有效圈 / 出站圈的维护（用户要求：只有**最快且有效**的圈才记录）----
    const loc = s.carLocation
    if (loc != null) {
      if (loc === 2) {
        wasInPitLane = true
      } else if (loc === 1 && wasInPitLane) {
        // 从维修区车道回到赛道 → 接下来跑完的这圈是出站圈，不记录
        nextLapIsOut = true
        wasInPitLane = false
      }
    }
    // 本圈内出现过"无效"标记 → 整圈作废（起步 3 秒内不采信）
    if (s.isValidLap != null && s.isValidLap === 0) {
      const lapClock = s.iCurrentTime
      if (lapClock == null || !Number.isFinite(lapClock) || lapClock > 3000) lapInvalid = true
    }
    if (!s.active) return
    // 圈数增加 → 结算上一圈
    // 结算上一圈：
    //   · 圈速优先用 `iLastTime`（上一圈圈速），但**首圈**时它可能还没有值，
    //     这时用 `iCurrentTime`（本圈计时）兜底 —— 否则首圈会被整圈丢掉。
    //   · 用错圈速会让后面"只记录更快圈"的判断失准（最快圈反而不刷新），所以这里必须准。
    const crossingMs = s.iCurrentTime
    const lapMsForCommit =
      lastLapMs ??
      (crossingMs != null && Number.isFinite(crossingMs) && crossingMs > 30000 && crossingMs < 600000
        ? Math.round(crossingMs)
        : null)
    if (lastLaps >= 0 && s.completedLaps > lastLaps && lapPoints.length > 0 && lapMsForCommit != null) {
      const key = brakeKey(Number(s.trackId ?? 0), String(s.carModel ?? ''))
      if (key != null && !lapInvalid && !nextLapIsOut) commitLap(key, lapMsForCommit, lapPoints)
      lapPoints = []
      lapInvalid = false
      nextLapIsOut = false
      lastSpline = null
    }
    if (s.completedLaps !== lastLaps) lastLaps = s.completedLaps
    // 过线这一帧的 iLastTime 就是刚跑完那圈的圈速（比上一帧更可信），优先采用
    if (
      s.completedLaps !== lastLaps &&
      s.iLastTime != null &&
      Number.isFinite(s.iLastTime) &&
      s.iLastTime > 30000 &&
      s.iLastTime < 600000
    ) {
      lastLapMs = s.iLastTime
    }
    const il = s.iLastTime
    if (il != null && Number.isFinite(il) && il > 30000 && il < 600000) lastLapMs = il

    const brake = Number.isFinite(s.brake) ? s.brake : 0
    const wasOn = prevBrake >= BRAKE_ON_THRESHOLD
    const isOn = brake >= BRAKE_ON_THRESHOLD
    prevBrake = brake
    if (s.carLocation != null && s.carLocation >= 2) return
    if (wasOn || !isOn) return
    const spline = s.splinePosition
    if (spline == null || !Number.isFinite(spline) || spline <= 0) return
    const meters = s.trackMeters != null && Number.isFinite(s.trackMeters) ? s.trackMeters : 0
    if (lastSpline != null && meters > 0) {
      const gapM = Math.abs(spline - lastSpline) * meters
      const wrapped = Math.min(gapM, meters - gapM)
      if (wrapped < MIN_POINT_GAP_M) return
    }
    lapPoints.push(spline)
    lastSpline = spline
  })
}
