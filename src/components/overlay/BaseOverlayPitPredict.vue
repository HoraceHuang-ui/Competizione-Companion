<script setup lang="ts">
/**
 * 进站预测：本圈如果进站，出站后会掉到第几名 + 出站时的出口拥堵。
 *
 * 四行 = 四种进站方案（DT / 只换胎 / 只修车 / 换胎+修车）：
 *   左侧：预测名次 + 拥堵等级（Clear 绿 / Moderate 黄 / Crowded 红）
 *   右侧：该方案的总损失时间标签（灰字小号不加粗）
 * 被推荐的那一行：左侧**加粗**（颜色不变）、右侧**变白不加粗**。
 *
 * 规则（用户定）：
 *   · 只在**正赛**显示；练习/排位不显示
 *   · 停站损失 = 每赛道表（pitLoss.ts）+ 该方案的额外耗时（换胎 30s、停车+起步 5s、车损时长）
 *   · 推荐：DT/SG30 有判罚时强制推荐对应行；否则按"车损大小 × 距上次出维修区是否超过 30 分钟"选
 *   · 数据不全（刚发车秒差全是 --）→ 整块只显示一个 --
 */
import { computed } from 'vue'
import BaseOverlayTemplate from './BaseOverlayTemplate.vue'
import type { OverlayItem } from '@/overlay/types'
import { useTelemetry } from '@/overlay/telemetry'
import { pitPredict } from '@/overlay/pitPredict'
import { pitLossSeconds, PIT_STOP_ACCEL_SECONDS, TYRE_CHANGE_SECONDS } from '@/overlay/pitLoss'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ item: OverlayItem }>()
const tm = useTelemetry()

/** Graphic ACC_SESSION_TYPE：2 = 正赛（组件只在这时显示） */
const RACE_SESSION = 2
/** 距上次出维修区多久算"新一轮"（用户定 30 分钟） */
const PIT_CYCLE_MS = 30 * 60 * 1000
/**
 * 判罚码 → DT / SG30。
 * ⚠️ 码表来源是 src/overlay/penalty.ts（唯一权威），改动那边记得同步这里。
 */
const DT_CODES: number[] = [1, 7, 19]
const SG30_CODES: number[] = [4, 10]

const show = computed(() => tm.active && tm.session === RACE_SESSION)

/** 我的总车损（秒）= carDamage[4]（centre，车身四处之和）+ 悬挂四轮之和 */
const suspensionSeconds = computed(() => {
  const arr = tm.suspensionDamage
  if (!Array.isArray(arr)) return 0
  return arr.filter(v => Number.isFinite(v)).reduce((a, b) => a + b, 0)
})
const damageSeconds = computed(() => {
  const body = Array.isArray(tm.carDamage) && tm.carDamage.length === 5 ? tm.carDamage[4] : 0
  const b = Number.isFinite(body) ? body : 0
  return b + suspensionSeconds.value
})

/** 距上次驶出维修区是否超过 30 分钟（本次会话还没出过站 → 视为超过） */
const overThirtyMin = computed(() => {
  const at = tm.pitAssist?.lastPitExitAt ?? null
  if (at == null || !Number.isFinite(at)) return true
  return Date.now() - at > PIT_CYCLE_MS
})
const hasDt = computed(() => DT_CODES.indexOf(tm.penalty) >= 0)
const hasSg30 = computed(() => SG30_CODES.indexOf(tm.penalty) >= 0)
/** 车损是否"大"（推荐机制用）：总车损 ≥ 20s 或 悬挂 > 0 */
const bigDamage = computed(() => damageSeconds.value >= 20 || suspensionSeconds.value > 0)
/** 本赛道进站损失时间（秒） */
const loss = computed(() => pitLossSeconds(tm.trackId))

/** 四行：右侧标签 + 该方案总损失 + 是否被推荐 */
const rows = computed(() => {
  const l = loss.value
  const d = damageSeconds.value
  const tyre = TYRE_CHANGE_SECONDS + PIT_STOP_ACCEL_SECONDS
  const stop = PIT_STOP_ACCEL_SECONDS
  const small = !bigDamage.value
  const old = overThirtyMin.value
  return [
    { key: 'dt', right: 'DT', lossSeconds: l, rec: hasDt.value || (small && !old) },
    { key: 'tyre', right: 'Tyre', lossSeconds: l + tyre, rec: hasSg30.value || (small && old) },
    { key: 'repair', right: 'Repair', lossSeconds: l + d + stop, rec: !small && !old },
    { key: 'tyreRepair', right: 'Tyre+Repair', lossSeconds: l + d + tyre, rec: !small && old },
  ]
})

/** 四种方案的预测结果 */
const results = computed(() =>
  rows.value.map(r => pitPredict(tm.leaderboard ?? [], { lossSeconds: r.lossSeconds })),
)
/** 整体是否不可判断（四种方案的不可判条件相同，任一为 null 即整块 --） */
const unavailable = computed(() =>
  results.value.some(r => r.position == null || r.rating == null),
)

const RATING_TEXT: Record<string, string> = { clear: 'Clear', moderate: 'Moderate', crowded: 'Crowded' }
const RATING_CLASS: Record<string, string> = { clear: 'is-clear', moderate: 'is-moderate', crowded: 'is-crowded' }
const positionText = (i: number) => {
  const p = results.value[i]?.position
  return p == null ? '--' : 'P' + p
}
const ratingText = (i: number) => {
  const r = results.value[i]?.rating
  return r ? (RATING_TEXT[r] ?? '--') : '--'
}
const ratingClass = (i: number) => {
  const r = results.value[i]?.rating
  return r ? (RATING_CLASS[r] ?? 'is-none') : 'is-none'
}
</script>

<template>
  <!-- 背景层交给基座（管理面板的「背景不透明度」调的就是它）；不在正赛时连黑底也不画 -->
  <BaseOverlayTemplate v-bind="$attrs" :item="item" :background="show">
    <div v-if="show" class="pp-root">
      <div v-if="unavailable" class="pp-none">--</div>
      <template v-else>
        <div class="pp-head">After PIT this lap</div>
        <div v-for="(row, i) in rows" :key="row.key" class="pp-row">
          <div class="pp-left" :class="{ 'is-rec': row.rec }">
            <span class="pp-pos">{{ positionText(i) }}</span>
            <span class="pp-rating" :class="ratingClass(i)">{{ ratingText(i) }}</span>
          </div>
          <div class="pp-right" :class="{ 'is-rec': row.rec }">{{ row.right }}</div>
        </div>
      </template>
    </div>
  </BaseOverlayTemplate>
</template>

<style scoped>
.pp-root {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  /* 上下边距（用户要求大一点） */
  padding: 10px 8px;
  box-sizing: border-box;
  overflow: hidden;
}
/* 第一行：灰色居中 */
.pp-head {
  text-align: center;
  color: rgba(148, 163, 184, 0.95);
  font-size: 11px;
  font-weight: 400;
  margin-bottom: 2px;
  white-space: nowrap;
}
.pp-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  white-space: nowrap;
}
/* 左侧：名次（白）+ 拥堵等级（带色） */
.pp-left {
  display: flex;
  align-items: baseline;
  gap: 4px;
  font-size: 13px;
  font-weight: 400;
  color: #fff;
}
/* 右侧：灰字小号 */
.pp-right {
  font-size: 11px;
  font-weight: 400;
  color: rgba(148, 163, 184, 0.95);
}
/* 推荐行：左侧加粗（颜色不变） */
.pp-left.is-rec { font-weight: 700; }
/* 推荐行：右侧变白（仍不加粗） */
.pp-right.is-rec { color: #fff; }
.pp-rating.is-clear { color: #22c55e; }
.pp-rating.is-moderate { color: #facc15; }
.pp-rating.is-crowded { color: #ef4444; }
.pp-rating.is-none { color: rgba(148, 163, 184, 0.95); }
/* 数据不全：整块只有一个 --（居中，稍大） */
.pp-none {
  text-align: center;
  color: rgba(203, 213, 225, 0.85);
  font-size: 18px;
  font-weight: 600;
}
</style>