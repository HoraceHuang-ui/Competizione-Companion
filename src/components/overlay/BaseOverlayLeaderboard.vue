<script setup lang="ts">
import { onBeforeUnmount, computed, onMounted, ref, useAttrs, watch } from 'vue'
import BaseOverlayTemplate from './BaseOverlayTemplate.vue'
import type { OverlayItem } from '@/overlay/types'
import { useTelemetry } from '@/overlay/telemetry'
import { formatLapShort } from '@/overlay/lapFormat'
import {
  DEFAULT_AHEAD_ROWS,
  DEFAULT_BEHIND_ROWS,
  ROWS_MAX,
  ROWS_MIN,
  selectLeaderboardRows,
} from '@/overlay/leaderboard'
import { logoOf } from '@/overlay/carLogo'

// ---------------------------------------------------------------------------
// 排行榜：每行一个车手，按名次排列；第一名固定置顶，其余是"用户 ±2 名"（不够往另一边补位）。
// 行内从左到右：排名(加粗) / 车号(加粗，灰底圆角矩形；**本人白底黑字**) / 车型 logo /
//              车手名(全称) / 最快圈 / 上一圈 / 秒差
//   · **所有要素同字号**（只有排名与车号加粗）
//   · 秒差：正赛 = 距前一名的估算值，其他节 = 与第一名最快圈的差；**第一名显示 --**
//   · **全场最快圈**那位车手的最快圈数字用**紫色**
// ---------------------------------------------------------------------------

defineOptions({ inheritAttrs: false })
const props = defineProps<{ item: OverlayItem }>()

const tm = useTelemetry()
const hasData = computed(() => tm.active)


/** 展示行数（组件设置页可调 1~5）：靠前 = 服务器最靠前的第 1~N 名；前后 = 我前后各 N 名 */
const aheadRows = computed(() => clampRows(props.item.props?.aheadRows, DEFAULT_AHEAD_ROWS))
const behindRows = computed(() => clampRows(props.item.props?.behindRows, DEFAULT_BEHIND_ROWS))
function clampRows(value: unknown, fallback: number): number {
  const n = Math.round(Number(value))
  if (!Number.isFinite(n)) return fallback
  return Math.min(ROWS_MAX, Math.max(ROWS_MIN, n))
}
/** 诊断：把组件**真正读到**的设置打出来（排查设置页写入与组件读取不一致） */
const LEADERBOARD_DIAG_MS = 800
let lastDiagAt = 0
watch(
  () => [aheadRows.value, behindRows.value, props.item.props] as const,
  () => {
    const now = Date.now()
    if (now - lastDiagAt < LEADERBOARD_DIAG_MS) return
    lastDiagAt = now
    const list = tm.leaderboard ?? []
    const meIndex = list.findIndex(r => r.isMe)
    console.log('[leaderboard] ahead=' + aheadRows.value + ' behind=' + behindRows.value +
      ' meIndex=' + meIndex + ' total=' + list.length + ' rows=' + rows.value.length,
      ' rawProps=' + JSON.stringify(props.item.props ?? {}))
  },
)

const rows = computed(() =>
  hasData.value
    ? selectLeaderboardRows(tm.leaderboard ?? [], { top: aheadRows.value, span: behindRows.value })
    : [],
)

/**
 * 该车手是否在维修区。主进程 `getLeaderboard()` 每行都会给 `inPit`（广播 carLocation ≥ 2），
 * 但渲染侧那份快照类型在别处维护、不一定带上它 —— 所以这里用宽松判据，不依赖类型声明。
 */
function isInPit(row: unknown): boolean {
  return (row as { inPit?: boolean } | null)?.inPit === true
}

/** 显示出来的这些行里，最快圈最快的那位（它的最快圈数字用紫色） */
const fastestEntryId = computed(() => {
  let best: { id: number; ms: number } | null = null
  for (const row of rows.value) {
    if (row.bestLapMs == null || !Number.isFinite(row.bestLapMs) || row.bestLapMs <= 0) continue
    if (!best || row.bestLapMs < best.ms) best = { id: row.carEntryId, ms: row.bestLapMs }
  }
  return best?.id ?? null
})

function lapText(ms: number | null | undefined): string {
  return ms != null && Number.isFinite(ms) && ms > 0 ? formatLapShort(ms) : '--'
}

// ---------- 尺寸自适应（挂载贴合 + 运行中只增不减） ----------
const contentRef = ref<HTMLElement | null>(null)
const attrs = useAttrs()
function fitToContent(mode: 'snap' | 'grow' = 'grow') {
  const el = contentRef.value
  if (!el) return
  const width = Math.ceil(el.offsetWidth)
  const height = Math.ceil(el.offsetHeight)
  if (width <= 0 || height <= 0) return
  let changed = false
  const applyW = mode === 'snap' ? width !== props.item.baseWidth : width > props.item.baseWidth
  const applyH = mode === 'snap' ? height !== props.item.baseHeight : height > props.item.baseHeight
  if (applyW) {
    props.item.baseWidth = width
    changed = true
  }
  if (applyH) {
    props.item.baseHeight = height
    changed = true
  }
  if (changed) (attrs.onCommit as (() => void) | undefined)?.()
}
onMounted(() => {
  requestAnimationFrame(() => fitToContent('snap'))
  if (document.fonts?.ready) document.fonts.ready.then(() => fitToContent('snap'))
})
/**
 * 行数 / 结构变化 → 精确贴合内容（**可增可减**）。
 * 用户要的是"显示车辆数变少时组件也要缩小"，所以这里不能用 grow。
 * ⚠️ 手动缩放走的是 item.scale（基座控制条），不是 baseWidth/baseHeight，所以精确贴合并不会跟手动缩放打架。
 */
watch(
  () => rows.value.map(r => `${r.position}|${r.driverName}|${r.raceNumber}`).join('~'),
  () => fitToContent('snap'),
  { flush: 'post' },
)

watch(
  () => rows.value.map(r => `${r.position}|${r.raceNumber}|${r.driverName}|${r.bestLapMs}`).join(','),
  () => fitToContent('grow'),
  { flush: 'post' },
)

/**
 * 组别 → 左侧标记的样式类。规则（用户）：**GT3 不画**（保持现状）；GT4 深蓝、GTC 橙、TCX 浅蓝；
 * 未知组别同样不画。颜色由样式表按类给出（竖线与渐变同色）。
 */
const CLASS_MARK: Record<string, string> = { GT2: 'is-gt2', GT4: 'is-gt4', GTC: 'is-gtc', TCX: 'is-tcx' }
function classMarkOf(row: { group?: string | null }): string {
  const g = String(row.group ?? '').toUpperCase()
  return CLASS_MARK[g] ?? ''
}
/** 覆盖显示时长（用户定 5s）*/
const DIFF_SHOW_MS = 5000
/** carEntryId → 该行"改显示与我的差值"的截止时刻 */
const diffUntil = ref<Record<number, number>>({})
/** 上一次看到的每车 lastLapMs（判断"刚冲线"）*/
const prevLastLap = new Map<number, number | null>()

function markDiff(carEntryId: number) {
  diffUntil.value = { ...diffUntil.value, [carEntryId]: Date.now() + DIFF_SHOW_MS }
}
function diffActive(row: { carEntryId: number }): boolean {
  const until = diffUntil.value[row.carEntryId]
  return until != null && until > Date.now()
}
/**
 * 该行上一圈与我上一圈的差（用户要求）：
 *   · 比我快 → 橙色、带负号（-0.15s）；比我慢 → 绿色、带正号（+0.15s）
 *   · 我还在第一圈 / 我自己那一行 → 不显示
 */
function lastDiffOf(row: { isMe: boolean; lastLapMs: number | null }): { text: string; cls: string } | null {
  if (row.isMe) return null
  if (!tm.active) return null
  if (!(tm.completedLaps > 0)) return null
  const mine = tm.iLastTime
  const theirs = row.lastLapMs
  if (mine == null || !Number.isFinite(mine) || mine <= 0) return null
  if (theirs == null || !Number.isFinite(theirs) || theirs <= 0) return null
  const diffMs = theirs - mine
  const secs = (Math.abs(diffMs) / 1000).toFixed(2)
  return diffMs < 0 ? { text: '-' + secs + 's', cls: 'is-quicker' } : { text: '+' + secs + 's', cls: 'is-slower' }
}

/** 对手冲线（lastLapMs 变化）→ 那一行 5s 内改显示差值 */
watch(
  () => rows.value.map(r => r.carEntryId + ':' + (r.lastLapMs ?? '')).join('|'),
  () => {
    for (const r of rows.value) {
      const prev = prevLastLap.get(r.carEntryId)
      const nowMs = r.lastLapMs
      const valid = nowMs != null && Number.isFinite(nowMs) && nowMs > 0
      if (prev !== undefined && prev !== nowMs && valid && !r.isMe) markDiff(r.carEntryId)
      prevLastLap.set(r.carEntryId, nowMs)
    }
  },
  { flush: 'post' },
)
/** 我冲线 → 我前后那两行各显示 5s */
watch(
  () => tm.completedLaps,
  (v, old) => {
    if (v == null || old == null || v <= old) return
    const list = rows.value
    const meIdx = list.findIndex(r => r.isMe)
    if (meIdx < 0) return
    for (const j of [meIdx - 1, meIdx + 1]) {
      const r = list[j]
      if (r && !r.isMe) markDiff(r.carEntryId)
    }
  },
)
/** 到期清理（250ms 扫一次）*/
const diffSweep = setInterval(() => {
  const nowMs = Date.now()
  const cur = diffUntil.value
  const next: Record<number, number> = {}
  let changed = false
  for (const key of Object.keys(cur)) {
    const v = cur[Number(key)]
    if (v > nowMs) next[Number(key)] = v
    else changed = true
  }
  if (changed) diffUntil.value = next
}, 250)
onBeforeUnmount(() => clearInterval(diffSweep))
/**
 * 秒差列文本（用户规则，以本人为基准）：
 *   · 差整圈 → ±N L（不看秒差）
 *   · 本人 / 算不出来 → --
 *   · 其余 → +xx.xx（对方领先我，橙）/ -xx.xx（我领先对方，绿）
 */
function gapText(row: { isMe: boolean; gapMs: number | null; lapsDelta: number }): string {
  if (row.isMe) return '--'
  if (row.lapsDelta !== 0) return (row.lapsDelta > 0 ? '+' : '-') + Math.abs(row.lapsDelta) + ' L'
  if (row.gapMs == null || !Number.isFinite(row.gapMs)) return '--'
  const sign = row.gapMs >= 0 ? '+' : '-'
  return sign + (Math.abs(row.gapMs) / 1000).toFixed(2)
}
function gapClass(row: { isMe: boolean; gapMs: number | null; lapsDelta: number }): string {
  if (row.isMe) return 'is-me'
  if (row.lapsDelta !== 0) return row.lapsDelta > 0 ? 'is-ahead' : 'is-behind'
  if (row.gapMs == null || !Number.isFinite(row.gapMs)) return 'is-me'
  return row.gapMs >= 0 ? 'is-ahead' : 'is-behind'
}
</script>

<template>
  <BaseOverlayTemplate v-bind="$attrs" :item="item">
    <!-- 整块用一个栅格：7 列由**所有行共用**，这样列才能竖向对齐、秒差也能贴住右边缘 -->
    <div ref="contentRef" class="board">
      <template v-for="row in rows" :key="row.carEntryId">
        <span class="pos" :class="classMarkOf(row)">
          {{ row.position >= 9999 ? '--' : row.position }}
          <!-- 组别标记：2px 竖线（贴组件左边缘）+ 80px 右向渐变；GT3 与未知组别不画 -->
          <span v-if="classMarkOf(row)" class="class-mark" :class="classMarkOf(row)"></span>
        </span>
        <span class="num" :class="{ 'is-me': row.isMe }">{{ row.raceNumber ?? '--' }}</span>
        <span class="logo">
          <img v-if="logoOf(row.carId)" :src="logoOf(row.carId)!" alt="" />
          <span v-else class="logo-fallback">?</span>
        </span>
        <span class="name" :class="{ 'is-me': row.isMe }">{{ row.driverName }}</span>
        <span class="best" :class="{ 'is-fastest': row.carEntryId === fastestEntryId, 'is-me': row.isMe }">{{ lapText(row.bestLapMs) }}</span>
        <span class="last" :class="{ 'is-me': row.isMe }">
          <!-- 刚冲线 → 5s 内**改显示**与我的差值；之后恢复上一圈圈速 -->
          <span v-if="diffActive(row) && lastDiffOf(row)" class="lap-diff" :class="lastDiffOf(row)!.cls">{{ lastDiffOf(row)!.text }}</span>
          <template v-else>{{ lapText(row.lastLapMs) }}</template>
        </span>
        <span class="gap" :class="gapClass(row)">{{ gapText(row) }}</span>
        <span class="pit-cell">
          <span v-if="isInPit(row)" class="pit-mark">P</span>
        </span>
      </template>
      <div v-if="rows.length === 0" class="empty">--</div>
    </div>
  </BaseOverlayTemplate>
</template>

<style scoped>
.board {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: max-content;
  height: max-content;
  box-sizing: border-box;
  /* 左侧收紧：排名离组件左边太远（用户反馈） */
  padding: 8px 12px 8px 6px;
  color: #fff;
  font-variant-numeric: tabular-nums;
  display: grid;
  /* 排名 | 车号 | logo | 车手名 | 最快圈 | 上一圈 | 秒差 —— 全部行共用同一套列 */
  grid-template-columns: max-content max-content max-content max-content max-content max-content max-content max-content;
  align-items: center;
  column-gap: 8px;
  row-gap: 3px;
  /* 所有要素同字号（用户要求），只有排名/车号加粗 */
  font-size: 15px;
  font-weight: 400;
  line-height: 1.2;
  white-space: nowrap;
}
.pos {
  font-weight: 700;
  text-align: right;
  justify-self: end;
  min-width: 1.6em;

  display: flex;
  align-items: center;
  justify-content: flex-end;
  /* 让单元格撑满整行高度，标记才能覆盖整行 */
  align-self: stretch;
  /* ⚠️ 必须定位：否则下面的绝对定位标记会以 .board 为包含块 → 占满整个组件高度 */
  position: relative;}
/* 车号：灰底圆角矩形；**本人白底黑字** */
.num {
  font-weight: 700;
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
.num.is-me {
  background: #ffffff;
  color: #111111;
}
.name.is-me {
  font-weight: 700;
}
.logo {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 15px;
  justify-self: center;
}
.logo img {
  max-width: 22px;
  max-height: 15px;
  object-fit: contain;
}
.logo-fallback {
  opacity: 0.5;
}
.name {
  min-width: 5em;
}
.best,
.last {
  text-align: right;
  justify-self: end;
  min-width: 4.2em;
}
/* 全场最快圈：紫色 */
.best.is-fastest {
  color: #c084fc;
}
/* 秒差：贴住组件右边缘；前面橙、后面绿、本人白
   min-width 决定"上一圈"和秒差之间的空隙 —— 4.6em 太宽（用户反馈离得太远），收到 3.2em 刚够 -12.34 */
.gap {
  text-align: right;
  justify-self: end;
  min-width: 3.2em;
}
.gap.is-ahead {
  color: #f97316;
}
.gap.is-behind {
  color: #22c55e;
}
.gap.is-me {
  color: #ffffff;
}
/* 行末 P 标：白底黑字、竖向细长圆角矩形；不在站内时留同宽空位，保证各列对齐 */
.pit-cell {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  min-width: 1.1em;
  justify-self: end;
}
.pit-mark {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 1.1em;
  padding: 2px 0;
  background: #ffffff;
  color: #111111;
  border-radius: 4px;
  font-weight: 700;
}
.empty {
  opacity: 0.6;
}

/* 组别标记：竖线贴组件左边缘（抵消 .board 的 6px 左内边距），宽度 = 2px 线 + 80px 渐变 */
.pos .class-mark {
  position: absolute;
  left: -6px;
  top: 0;
  bottom: 0;
  width: 84px; /* 4px 竖线 + 80px 渐变 */
  border-left: 4px solid transparent;
  /* 放到本行内容**下方**（绝对定位元素默认会盖住行内文字） */
  z-index: -1;
  pointer-events: none;
}
/* GT4：深蓝 */
.pos .class-mark.is-gt4 {
  border-left-color: #1e3a8a;
  background: linear-gradient(to right, rgba(30, 58, 138, 0.5), rgba(30, 58, 138, 0));
}
/* GTC：橙 */
.pos .class-mark.is-gtc {
  border-left-color: #f97316;
  background: linear-gradient(to right, rgba(249, 115, 22, 0.5), rgba(249, 115, 22, 0));
}
/* TCX：浅蓝 */
.pos .class-mark.is-tcx {
  border-left-color: #3b82f6;
  background: linear-gradient(to right, rgba(59, 130, 246, 0.5), rgba(59, 130, 246, 0));
}

/* GT2：深红（车型库里没有的车就是 GT2） */
.pos .class-mark.is-gt2 {
  border-left-color: #991b1b;
  background: linear-gradient(to right, rgba(153, 27, 27, 0.5), rgba(153, 27, 27, 0));
}

/* 我自己的最快圈 / 上一圈：加粗（用户要求，显示 -- 时同样加粗 —— 样式挂在单元格上） */
.board .best.is-me,
.board .last.is-me {
  font-weight: 700;
}
/* 上一圈与我的差：快=橙、慢=绿（用户要求），小字、跟在圈速后面 */
/* 差值：顶替上一圈圈速显示（只换颜色）*/
.last .lap-diff {
  font-size: inherit;
  font-weight: inherit;
}
.last .lap-diff.is-quicker { color: #f97316; }
.last .lap-diff.is-slower { color: #22c55e; }

</style>
