import { FrameClock } from './frameClock'

// 只调度 HUD 动画，主窗口与组件布局测量继续使用浏览器原生 rAF。
const clock = new FrameClock()
let factor = 1
let nextId = 1
let scheduled: number | null = null
const pending = new Map<number, FrameRequestCallback>()

function schedule() {
  if (scheduled == null && pending.size) scheduled = window.requestAnimationFrame(run)
}

function run(now: number) {
  scheduled = null
  if (clock.due(now, 60 * factor)) {
    // 本轮新增的任务留给下一帧，同一批中被取消的任务不再执行。
    for (const id of Array.from(pending.keys())) {
      const callback = pending.get(id)
      if (!callback) continue
      pending.delete(id)
      try {
        callback(now)
      } catch { /* 单个组件出错不影响其余组件 */ }
    }
  }
  schedule()
}

export function requestOverlayFrame(callback: FrameRequestCallback): number {
  const id = nextId++
  pending.set(id, callback)
  schedule()
  return id
}

export function cancelOverlayFrame(id: number) {
  pending.delete(id)
  if (!pending.size && scheduled != null) {
    window.cancelAnimationFrame(scheduled)
    scheduled = null
  }
}

export function setRafFactor(next: number) {
  if (!Number.isFinite(next) || next <= 0 || next === factor) return
  factor = next
  clock.reset()
}
