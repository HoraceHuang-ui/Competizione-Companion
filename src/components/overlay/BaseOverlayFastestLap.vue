<script setup lang="ts">
/**
 * 全场最快圈：显示当前服务器最快圈是谁跑的。
 *
 * 设置项「仅在刷新最快圈时显示」(props.onlyOnNewFastest，默认**关**)：
 *   · 关（默认）：一直显示当前最快圈信息；有人刷新最快圈时，用紫色**整块覆盖**一次，然后 0.5s 淡出回原样
 *   · 开：平时整块不显示（连背景都不画）；有人刷新时淡入显示该车手，5s 后淡出并整体消失
 *
 * 数据来源：排行榜行（每辆车带 bestLapMs / raceNumber / driverName / carId / isMe）。
 * 背景透明度可调（交给基座的 background 层）。
 */
import { computed, nextTick, onBeforeUnmount, onMounted, ref, useAttrs, watch } from 'vue'
import BaseOverlayTemplate from './BaseOverlayTemplate.vue'
import type { OverlayItem } from '@/overlay/types'
import { useTelemetry } from '@/overlay/telemetry'
import { logoOf } from '@/overlay/carLogo'
import { formatLapShort } from '@/overlay/lapFormat'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ item: OverlayItem }>()
const tm = useTelemetry()

/** 刷新后保持显示的时长（用户定 5s） */
const HOLD_MS = 5000
/** 淡出时长（用户定 0.5s），与样式里的 transition 保持一致 */
const FADE_MS = 500

const onlyOnNew = computed(
  () => (props.item?.props as { onlyOnNewFastest?: boolean } | undefined)?.onlyOnNewFastest === true,
)

/** 当前全场最快的那一行（取排行榜里 bestLapMs 最小的） */
const fastestRow = computed(() => {
  let best: { bestLapMs: number | null } | null = null
  let bestMs: number | null = null
  for (const r of tm.leaderboard ?? []) {
    const v = r.bestLapMs
    if (v == null || !Number.isFinite(v) || v <= 0) continue
    if (bestMs == null || v < bestMs) {
      best = r
      bestMs = v
    }
  }
  return best
})
const fastestMs = computed(() => fastestRow.value?.bestLapMs ?? null)

/** 仅刷新模式：定格住"刚刷新那一刻"的车手，避免显示过程中被别人顶掉 */
const frozenRow = ref<{ bestLapMs: number | null } | null>(null)
/** idle = 整块不显示；shown = 显示中；fading = 淡出中 */
const phase = ref<'idle' | 'shown' | 'fading'>('idle')
/** 常显模式下的紫色覆盖 */
const flash = ref(false)
let t1: ReturnType<typeof setTimeout> | null = null
let t2: ReturnType<typeof setTimeout> | null = null
function clearTimers() {
  if (t1) { clearTimeout(t1); t1 = null }
  if (t2) { clearTimeout(t2); t2 = null }
}
onBeforeUnmount(clearTimers)

/** 有人刷新了全场最快圈 */
function onNewFastest() {
  if (onlyOnNew.value) {
    frozenRow.value = fastestRow.value
    clearTimers()
    phase.value = 'shown'
    t1 = setTimeout(() => { phase.value = 'fading' }, HOLD_MS)
    t2 = setTimeout(() => { phase.value = 'idle'; frozenRow.value = null }, HOLD_MS + FADE_MS)
  } else {
    // 常显模式：紫色整块覆盖一次，然后 0.5s 淡出（transition 负责动画）
    flash.value = true
    requestAnimationFrame(() => requestAnimationFrame(() => { flash.value = false }))
  }
}

/** 最快圈变快 = 有人刷新（首次拿到数据只对齐、不提示） */
watch(fastestMs, (v, old) => {
  if (v == null || old == null) return
  if (v < old) onNewFastest()
})
/** 设置项切换：从"开"切回"关"时恢复常显 */
watch(onlyOnNew, v => {
  clearTimers()
  phase.value = v ? 'idle' : 'shown'
  frozenRow.value = null
})

/** 常显 → 永远用最新的；仅刷新 → 显示定格的那一个（还没有就用最新的兜底） */
const row = computed(() => (onlyOnNew.value ? (frozenRow.value ?? fastestRow.value) : fastestRow.value))
/** 内容是否可见：仅刷新模式跟 phase 走 */
const rowVisible = computed(() => (onlyOnNew.value ? phase.value !== 'idle' : true))
/** 背景层：仅刷新模式跟着显示窗口（消失时连背景一起没） */
const bgVisible = computed(() => (onlyOnNew.value ? phase.value !== 'idle' : true))

const numberText = computed(() => {
  const n = (row.value as { raceNumber?: number } | null)?.raceNumber
  return n == null || n <= 0 ? '--' : String(n)
})
const nameText = computed(() => (row.value as { driverName?: string } | null)?.driverName ?? '--')
const lapText = computed(() => formatLapShort(row.value?.bestLapMs ?? null))
const isMe = computed(() => (row.value as { isMe?: boolean } | null)?.isMe === true)
const logoUrl = computed(() => logoOf((row.value as { carId?: number } | null)?.carId ?? null))

// ---------------------------------------------------------------------------
// 尺寸自适应：**内容多宽组件就多宽**（用户要求）。
// 与「赛节信息」同一套做法：内容层 width/height 用 max-content，量到 offsetWidth/offsetHeight
// 后回写 item.baseWidth/baseHeight，真的变了才调一次 onCommit 落盘。
// 用户手动缩放改的是 item.scale，所以这里按内容贴合不会跟手动缩放打架。
// ---------------------------------------------------------------------------
const contentRef = ref<HTMLElement | null>(null)
const attrs = useAttrs()
function fitToContent() {
  const el = contentRef.value
  if (!el) return
  const w = Math.ceil(el.offsetWidth)
  const h = Math.ceil(el.offsetHeight)
  if (w <= 0 || h <= 0) return
  let changed = false
  if (props.item.baseWidth !== w) {
    props.item.baseWidth = w
    changed = true
  }
  if (props.item.baseHeight !== h) {
    props.item.baseHeight = h
    changed = true
  }
  if (changed) (attrs.onCommit as (() => void) | undefined)?.()
}
onMounted(() => {
  requestAnimationFrame(fitToContent)
  // 字体加载完宽度会变（等宽数字），再贴合一次
  if (document.fonts?.ready) document.fonts.ready.then(fitToContent)
})
/** 内容变化（换了最快圈车手、圈速位数变化、显示/隐藏状态切换）→ 重新贴合 */
watch([numberText, nameText, lapText, rowVisible], () => nextTick(fitToContent), { flush: 'post' })
</script>

<template>
  <BaseOverlayTemplate v-bind="$attrs" :item="item" :background="bgVisible">
    <div ref="contentRef" class="fl-root" :class="{ 'is-hidden': !rowVisible }">
      <div v-if="row" class="fl-row">
        <span class="fl-num" :class="{ 'is-me': isMe }">{{ numberText }}</span>
        <span class="fl-logo">
          <img v-if="logoUrl" :src="logoUrl" alt="" />
          <span v-else class="fl-logo-fallback">?</span>
        </span>
        <span class="fl-name">{{ nameText }}</span>
        <span class="fl-time">{{ lapText }}</span>
      </div>
      <div v-else class="fl-empty">--</div>
      <!-- 常显模式：刷新最快圈时紫色整块覆盖，0.5s 淡出 -->
      <div class="fl-purple" :class="{ 'is-on': flash }"></div>
    </div>
  </BaseOverlayTemplate>
</template>

<style scoped>
.fl-root {
  position: relative;
  width: max-content; /* 内容多宽就多宽 */
  height: max-content;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 4px 10px;
  box-sizing: border-box;
  transition: opacity 0.5s ease;
}
.fl-root.is-hidden { opacity: 0; }
.fl-row {
  display: flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
/* 车号：非本人 = 灰底白字；本人 = 白底黑字（用户要求） */
/* 车号：与「排行榜」的车号格**完全一致**（固定宽度、灰底圆角矩形；本人白底黑字）*/
.fl-num {
  font-weight: 700;
  font-size: 15px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 2.6em;
  padding: 1px 6px;
  box-sizing: border-box;
  border-radius: 4px;
  background: #6b7280;
  color: #fff;
}
.fl-num.is-me {
  background: #ffffff;
  color: #111111;
}
.fl-logo { display: inline-flex; align-items: center; }
.fl-logo img { width: 26px; height: auto; display: block; }
.fl-logo-fallback { opacity: 0.6; }
.fl-name { font-size: 14px; }
/* 最快圈速：紫色加粗（用户要求） */
.fl-time {
  font-size: 15px;
  font-weight: 700;
  color: #a855f7;
  font-variant-numeric: tabular-nums;
}
.fl-empty { opacity: 0.7; }
/* 紫色整块覆盖：常显模式下闪一次 */
.fl-purple {
  position: absolute;
  inset: 0;
  background: #7c3aed;
  opacity: 0;
  transition: opacity 0.5s ease;
  pointer-events: none;
}
.fl-purple.is-on { opacity: 1; transition: none; }
</style>