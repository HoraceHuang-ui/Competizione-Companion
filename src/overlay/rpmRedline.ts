/**
 * 红线转速的**唯一真源**（按车型存）。
 *
 * 背景：红线原先存在每个实例的 `props.redlineByCar` 里 —— 仪表和转速是两个实例，
 * 面板只写"当前选中那个"，所以两边不通用；仪表读 localStorage 又用了 computed，
 * 而 localStorage 不是响应式的 → 改了红线仪表也不变（只有换车型才会重算）。踩过。
 *
 * 现在：
 *   · 本模块持有响应式 `redlineMap`（初值来自 localStorage `cc.rpmRedlineByCar`）
 *   · 仪表 / 转速窗都读 `redlineFor(车型)` → 同窗口内改一个另一个立刻跟着变
 *   · 跨窗口（不同显示器各一个覆盖层窗口）靠 `storage` 事件同步
 */
import { ref } from 'vue'
import carData from '@/utils/carData'

const STORAGE_KEY = 'cc.rpmRedlineByCar'
/** 默认红线（与 rpmLamps.ts 的 DEFAULT_REDLINE 一致）*/
export const REDLINE_FALLBACK = 8000

function readStorage(): Record<string, number> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as Record<string, number>
    if (!parsed || typeof parsed !== 'object') return {}
    const out: Record<string, number> = {}
    for (const [k, v] of Object.entries(parsed)) {
      const n = Number(v)
      if (k && Number.isFinite(n) && n > 0) out[k] = n
    }
    return out
  } catch {
    return {}
  }
}

/** 车型 → 红线（响应式）*/
export const redlineMap = ref<Record<string, number>>(readStorage())

/** 取某车型的红线（没配置就是默认值）*/
/** 车型 → carData 里的默认红线（redRpm）；查不到返回 null */
function defaultRedlineOf(carModel: string): number | null {
  for (const group of Object.values(carData as Record<string, Record<string, unknown>>)) {
    const car = group?.[carModel] as { redRpm?: number } | undefined
    if (!car) continue
    const v = Number(car.redRpm)
    return Number.isFinite(v) && v > 0 ? v : null
  }
  return null
}

/**
 * 取某车型的红线，优先级：
 *   1. 用户在面板里设过的值（`cc.rpmRedlineByCar`，按车型存）
 *   2. `src/utils/carData.js` 里该车型的 `redRpm`（车辆出厂红线）
 *   3. 兜底 8000
 */
export function redlineFor(carModel: string | null | undefined): number {
  if (!carModel) return REDLINE_FALLBACK
  const user = Number(redlineMap.value[carModel])
  if (Number.isFinite(user) && user > 0) return user
  return defaultRedlineOf(carModel) ?? REDLINE_FALLBACK
}

/** 设置某车型的红线：写内存 + localStorage（其它窗口靠 storage 事件跟上）*/
export function setRedline(carModel: string | null | undefined, rpm: number): void {
  if (!carModel) return
  const v = Math.round(Number(rpm))
  if (!Number.isFinite(v) || v <= 0) return
  redlineMap.value = { ...redlineMap.value, [carModel]: v }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(redlineMap.value))
  } catch {
    /* 隐私模式/配额：忽略 */
  }
}

// 其它窗口（或面板窗口）改了 localStorage → 同步过来
if (typeof window !== 'undefined') {
  window.addEventListener('storage', e => {
    if (e.key != null && e.key !== STORAGE_KEY) return
    redlineMap.value = readStorage()
  })
}
