/**
 * 覆盖层的 rAF 频率上限（「遥测窗流畅度」的一部分）：
 *   · 1.0x = **60Hz**（用户指定）；0.5x = 30Hz；0.3x = 18Hz
 * 做法：模块加载时包一层 requestAnimationFrame，把回调攒起来、按额度节流后再执行；
 * 额度没到时**不执行也不丢弃**，下一个额度一起跑。只影响覆盖层（本模块仅被 src/overlay/ 引用）。
 */
let factor = 0.5
let minGapMs = 1000 / (60 * factor)

const nativeRaf = window.requestAnimationFrame.bind(window)
const nativeCancel = window.cancelAnimationFrame.bind(window)
const pending = new Map<number, FrameRequestCallback>()
let nextId = 1
let lastRunAt = 0
let scheduled = false

function schedule() {
  if (scheduled) return
  scheduled = true
  nativeRaf(() => {
    scheduled = false
    const now = performance.now()
    if (now - lastRunAt < minGapMs) {
      schedule()
      return
    }
    lastRunAt = now
    const batch = Array.from(pending.entries())
    pending.clear()
    for (const pair of batch) {
      try {
        pair[1](now)
      } catch (e) {
        console.error('[overlay:raf] 回调异常', e)
      }
    }
    if (pending.size) schedule()
  })
}

window.requestAnimationFrame = ((cb: FrameRequestCallback): number => {
  const id = nextId++
  pending.set(id, cb)
  schedule()
  return id
}) as typeof window.requestAnimationFrame

window.cancelAnimationFrame = ((id: number): void => {
  if (pending.delete(id)) return
  nativeCancel(id)
}) as typeof window.cancelAnimationFrame

/** 由遥测快照驱动（0.3~1.0）；非法值忽略 */
export function setRafFactor(next: number) {
  if (!Number.isFinite(next) || next <= 0) return
  if (next === factor) return
  factor = next
  minGapMs = 1000 / (60 * factor)
}
