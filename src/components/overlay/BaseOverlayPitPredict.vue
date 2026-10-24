<script setup lang="ts">
/**
 * 进站预测：本圈如果进站，四种方案各自要**多花多少秒**。
 *
 * 四行 = 四种进站方案，**左侧 = 该方案总耗时（秒）**，右侧 = 方案名：
 *   · DT            = 进站损失时间本身
 *   · Tyre          = 进站损失 + 换胎 30s + 停车/起步 5s
 *   · Repair        = 进站损失 + 车损时长 + 停车/起步 5s
 *   · Tyre+Repair   = 进站损失 + 车损时长 + 换胎 30s + 停车/起步 5s
 * 被推荐的那一行：左侧**加粗**（颜色不变）、右侧**变白不加粗**。
 *
 * 规则（用户定）：
 *   · 只在**正赛**显示；练习/排位不显示
 *   · 停站损失 = 每赛道表（pitLoss.ts）+ 该方案的额外耗时
 *   · 推荐：DT/SG30 有判罚时强制推荐对应行；否则按"车损大小 × 距上次出维修区是否超过 30 分钟"选
 *
 * ⚠️ 左侧原先显示的是"预测名次 + 出口拥堵等级"，那需要**秒差**才能算；
 *    而分段跨线秒差机制已按用户要求整体移除（见 AGENTS.md），所以左侧改成直接显示秒数。
 */
import { ref, watch, nextTick, onMounted, useAttrs, computed } from 'vue'
import BaseOverlayTemplate from './BaseOverlayTemplate.vue'
import type { OverlayItem } from '@/overlay/types'
import { useTelemetry } from '@/overlay/telemetry'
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

/** 该方案要加上的秒数（一位小数 + s）*/
const secondsText = (i: number) => {
  const v = rows.value[i]?.lossSeconds
  return v == null || !Number.isFinite(v) ? '--' : v.toFixed(1) + 's'
}


// ---------------------------------------------------------------------------
// 尺寸自适应：**内容多宽组件就多宽**（用户要求：组件宽度小一点、左右间距别那么大）。
// 与「赛节信息 / 全场最快圈」同一套做法：内容层 max-content，量 offsetWidth/offsetHeight
// 后回写 item.baseWidth/baseHeight，真的变了才调一次 onCommit。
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
  if (document.fonts?.ready) document.fonts.ready.then(fitToContent)
})
/** 内容变化（推荐行切换会改字重、数字位数会变）→ 重新贴合 */
watch(
  () => rows.value.map(r => r.key + (r.rec ? '*' : '')).join('|') + '#' + secondsText(0).length,
  () => nextTick(fitToContent),
  { flush: 'post' },
)
watch(() => show.value, v => { if (v) nextTick(fitToContent) })
</script>

<template>
  <!-- 背景层交给基座（管理面板的「背景不透明度」调的就是它）；不在正赛时连黑底也不画 -->
  <BaseOverlayTemplate v-bind="$attrs" :item="item" :background="show">
    <div v-if="show" ref="contentRef" class="pp-root">
      <div class="pp-head">After PIT this lap</div>
        <div v-for="(row, i) in rows" :key="row.key" class="pp-row">
          <div class="pp-left" :class="{ 'is-rec': row.rec }">
            <span class="pp-secs">{{ secondsText(i) }}</span>
          </div>
          <div class="pp-right" :class="{ 'is-rec': row.rec }">{{ row.right }}</div>
        </div>
    </div>
  </BaseOverlayTemplate>
</template>

<style scoped>
.pp-root {
  /* 内容多宽就多宽（用户要求：组件窄一点、左右内容别隔那么远）*/
  width: max-content;
  height: max-content;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 2px;
  /* 上下内边距加大（用户要求）*/
  padding: 16px 10px;
  box-sizing: border-box;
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
  gap: 10px; /* 左右内容的最小间距 */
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
/* 数据不全：整块只有一个 --（居中，稍大） */
/* 左侧：该方案要加上的秒数（推荐行靠 .pp-left.is-rec 加粗）*/
.pp-secs {
  font-size: 13px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
  color: #fff;
}

/* 右侧：秒数（白）+ 方案名（灰），都不加粗；推荐行的方案名也变白 */
.pp-right { display: flex; align-items: baseline; gap: 5px; }
.pp-secs {
  color: #fff;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
}
.pp-label {
  color: rgba(148, 163, 184, 0.95);
  font-weight: 400;
}
.pp-right.is-rec .pp-label { color: #fff; }
/* 左侧：名次 + 拥堵等级（推荐行加粗靠 .pp-left.is-rec）*/
.pp-rating.is-clear { color: #22c55e; }
.pp-rating.is-moderate { color: #facc15; }
.pp-rating.is-crowded { color: #ef4444; }
.pp-rating.is-none { color: rgba(148, 163, 184, 0.95); }

</style>