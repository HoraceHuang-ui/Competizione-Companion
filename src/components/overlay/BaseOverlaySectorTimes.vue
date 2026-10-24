<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import BaseOverlayTemplate from './BaseOverlayTemplate.vue'
import type { OverlayItem } from '@/overlay/types'
import { onTelemetrySample, useTelemetry } from '@/overlay/telemetry'
import { TIME_SENTINEL, formatLapShort } from '@/overlay/lapFormat'

// ---------------------------------------------------------------------------
// 分段计时（两行 × 三个深灰圆角矩形）：
//   · 第一行 = 最快圈的各段用时（绿色底边）—— 广播尾部 bestSessionLap 的 splits，
//     共享内存里没有分段数据
//   · 第二行 = 本圈各段用时（浅灰底边）：未开始 `--:--`；进行中显示实时计时
//     （iCurrentTime − 已完成段合计）；已完成与上排对应段比较，快或相等 → 绿字、
//   · 段结算口径**与 Delta 组件的 Sector 模式一致**（用户要求）：
//     跨段那一刻取**上一帧**的整圈计时做基准（`该段用时 = 上一帧 iCurrentTime − 已完成段合计`），
//     而不是当前帧 —— 当前帧已经越过段界一个采样间隔了。
//   · 三段的分界都用共享内存 Graphic 的 `currentSectorIndex`(164) 判断：
//     1→2 结算 S1、2→3 结算 S2；**S3 是在 3→1 跨过终点线那一刻结算的**（旧实现漏了这条，S3 永远是 --:--）。
//   · 过线后先保留上一圈的三段成绩（这时候最想看），等新一圈的 S1 完成时再整体换成新的一圈。
// ---------------------------------------------------------------------------

defineOptions({ inheritAttrs: false })
defineProps<{ item: OverlayItem }>()

const tm = useTelemetry()

/** 有效的圈速毫秒（>0 且不是 INT_MAX 哨兵），否则 null（口径同 lapFormat） */
function validMs(ms: number | null | undefined): number | null {
  if (ms == null || !Number.isFinite(ms) || ms <= 0) return null
  if (ms >= TIME_SENTINEL - 1) return null
  return ms
}

/** 盒子里用的分段格式：无效 → '--:--'，有效 → M:ss.mmm（与圈速同一格式） */
function sectorText(ms: number | null | undefined): string {
  const v = validMs(ms)
  return v == null ? '--:--' : formatLapShort(v)
}

// ---------- 第一行：最快圈各段（广播 splits） ----------

const bestSplits = computed<number[] | null>(() => tm.sectorBest)
const bestBoxes = computed(() => [0, 1, 2].map(i => ({ text: sectorText(bestSplits.value?.[i]) })))

// ---------- 第二行：本圈各段（组件内按 sectorIndex 跨段自行累计） ----------

/** 本圈已完成各段用时（ms）：按样本盯 sectorIndex，跨段那一刻用**上一帧**的圈时结算 */
const derivedSplits = ref<number[]>([])
/** 上一帧的三个量（与 Delta 组件 Sector 模式同一套"上一帧基准"口径）*/
let prevSectorIndex = -1
let prevCurrentTime: number | null = null
let prevCompletedLaps = -1
/** 刚跨过终点线：等新一圈的 S1 完成时再把成绩换成新的一圈 */
let lapTurned = false
let unsubSample: (() => void) | undefined

/** 结算一段：`lapTimeAtBoundary` 必须是**段界线那一刻之前**的整圈计时 */
/**
 * 结算一段：`lapTimeAtBoundary` 必须是**段界线之前**那一帧的整圈计时。
 * ⚠️ `resetFirst` 时必须把"已完成段合计"当 0 —— 否则会减掉上一圈遗留的三段（≈整圈），
 * 算出来是负数被丢弃，表现就是"第二圈开始再也不刷新"（踩过）。
 */
function pushSegment(lapTimeAtBoundary: number | null, resetFirst: boolean): void {
  if (lapTimeAtBoundary == null) return
  const done = resetFirst ? 0 : derivedSplits.value.reduce((a, b) => a + b, 0)
  const seg = lapTimeAtBoundary - done
  // 合理性：段用时应在 0~5 分钟内（挡掉换圈/传送造成的垃圾值）
  if (!(seg > 0 && seg < 300_000)) return
  const next = resetFirst ? [seg] : [...derivedSplits.value, seg]
  // 一圈最多三段：多了说明采样有抖动，只保留前三段
  derivedSplits.value = next.slice(0, 3)
}

onMounted(() => {
  unsubSample = onTelemetrySample(s => {
    if (!s.active) return
    const cur = validMs(s.iCurrentTime)
    const si = s.sectorIndex
    const laps = s.completedLaps

    // 段界线：**任何** sectorIndex 的变化都算（不假设它从 1 开始、也不假设到 3 结束）
    // —— 这样无论 ACC 用 0 基还是 1 基，一圈里的三次变化都能对上 S1/S2/S3。
    const sectorChanged = prevSectorIndex >= 0 && Number.isFinite(si) && si !== prevSectorIndex
    const lapChanged = prevCompletedLaps >= 0 && laps !== prevCompletedLaps
    
    if (lapChanged) {
      // 跨过终点线：把上一圈最后一段结算掉（用上一帧的圈时），并标记下一段要重开
      pushSegment(prevCurrentTime, false)
      lapTurned = true
    } else if (sectorChanged) {
      // 圈内分界：同样用上一帧的圈时（与 Delta 组件的 Sector 模式一致）
      pushSegment(prevCurrentTime, lapTurned)
      lapTurned = false
    }
    
    prevSectorIndex = si
    prevCurrentTime = cur
    prevCompletedLaps = laps
  })
})

onBeforeUnmount(() => {
  unsubSample?.()
})

/** 已完成段：优先用组件自己捕获的（逐帧、可靠）；还没捕获到时退回广播/预览给的 */
const completedSplits = computed<number[]>(() => {
  const derived = derivedSplits.value
  return derived.length > 0 ? derived : (tm.sectorCurrent ?? [])
})

/** 本圈这一段实时计时 = 当前圈时 − 已完成段合计 */
const runningSectorMs = computed(() => {
  const cur = validMs(tm.iCurrentTime)
  if (cur == null) return null
  const done = completedSplits.value.reduce((a, b) => a + (b > 0 ? b : 0), 0)
  const ms = cur - done
  return ms > 0 ? ms : null
})

const lapRunning = computed(() => validMs(tm.iCurrentTime) != null)

const currentBoxes = computed(() =>
  [0, 1, 2].map(i => {
    const v = completedSplits.value[i]
    if (validMs(v) != null) {
      // 已完成：与最快圈对应段比，快或相等绿、慢红；最快段未知 → 白
      const best = validMs(bestSplits.value?.[i])
      const cls = best == null ? 'is-none' : v <= best ? 'is-green' : 'is-red'
      return { text: sectorText(v), cls }
    }
    if (i === completedSplits.value.length && lapRunning.value && runningSectorMs.value != null) {
      // 正在进行：实时计时，白字
      return { text: formatLapShort(runningSectorMs.value), cls: 'is-none' }
    }
    return { text: '--:--', cls: 'is-none' }
  }),
)
</script>

<template>
  <BaseOverlayTemplate v-bind="$attrs" :item="item">
    <div class="sector-times">
      <!-- 第一行：各 Sector 最快圈分段用时（绿底边） -->
      <div class="row is-boxes">
        <div v-for="(b, i) in bestBoxes" :key="'b' + i" class="box is-best">
          {{ b.text }}
        </div>
      </div>

      <!-- 第二行：本圈各 Sector 用时（灰底边；未开始 --:-- / 进行中实时 / 完成后红绿） -->
      <div class="row is-boxes">
        <div
          v-for="(b, i) in currentBoxes"
          :key="'c' + i"
          class="box is-current"
          :class="b.cls"
        >
          {{ b.text }}
        </div>
      </div>
    </div>
  </BaseOverlayTemplate>
</template>

<style scoped>
.sector-times {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 12px;
  padding: 8px 10px;
  box-sizing: border-box;
  color: #fff;
  font-variant-numeric: tabular-nums;
  -webkit-font-smoothing: antialiased;
}

.row {
  display: flex;
  width: 100%;
}
.is-boxes {
  gap: 12px;
}

/* 分段盒：深灰圆角矩形，内容留内边距；上行绿底边、下行浅灰底边；文字白色不加粗 */
.box {
  flex: 1;
  min-width: 0;
  padding: 5px 10px;
  border-radius: 6px;
  background: rgba(63, 63, 70, 0.9);
  font-size: 15px;
  font-weight: 400;
  text-align: center;
  white-space: nowrap;
  overflow: hidden;
}
.box.is-best {
  border-bottom: 2px solid #22c55e;
  color: #fff;
}
.box.is-current {
  border-bottom: 2px solid rgba(203, 213, 225, 0.55);
  color: #fff;
}
.box.is-current.is-green { color: #22c55e; }
.box.is-current.is-red { color: #ef4444; }
</style>
