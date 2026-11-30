<script setup lang="ts">
/**
 * 「刹车点」提示（用户需求）：圆形、黑底（透明度可调）、4px 描边。
 *
 * 数据：按（赛道, 车型）维护"该组合最快**有效圈**里第一次踩刹车的位置"。
 *   · 没有历史 → NO DATA
 *   · 有历史 → 按"距刹车点还有多少米"分相位：>150m PUSH / 150m GET READY /
 *     70m READY xx m（橙色填充从中心扩散）/ 4m BRAKE NOW（整块红，保持到 2s 或刹车<5%）
 *   · 保持期结束后**按实时距离重新判定**，不会无脑回到 PUSH
 *
 * 记录规则：该组合没记录就写入；有记录则**只被更快圈覆盖**。无效圈与**出站圈**不记录。
 * 存储：主进程 JSON（`brakePoints:list` / `brakePoints:record` 两个 IPC）。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import BaseOverlayTemplate from './BaseOverlayTemplate.vue'
import type { OverlayItem } from '@/overlay/types'
import { onTelemetrySample, useTelemetry } from '@/overlay/telemetry'
import {
  MIN_POINT_GAP_M,
  BRAKE_ON_THRESHOLD,
  BRAKE_RELEASE_THRESHOLD,
  brakeKey,
  brakeState,
  beepIntervalMs,
  distanceToNextPoint,
  isContinuousBeep,
  phaseText,
  recordLap,
  type BrakeStore,
} from '@/overlay/brakePoint'
import { brakeStore } from '@/overlay/brakeRecorder'
import { beepShort, disposeBeep, startContinuousBeep, stopContinuousBeep } from '@/overlay/beep'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ item: OverlayItem }>()
const tm = useTelemetry()

/** BRAKE NOW 最多保持这么久（用户定 2s），或刹车踏板松开就提前结束 */
const HOLD_MS = 2000

const propsOfItem = computed(() => (props.item?.props ?? {}) as { soundEnabled?: boolean })
/** 设置项「声音提示」，默认开 */
const soundOn = computed(() => propsOfItem.value.soundEnabled !== false)

interface IpcBridge { invoke: (channel: string, ...args: unknown[]) => Promise<unknown> }
const bridge = (): IpcBridge | null =>
  ((window as unknown as { ipcRenderer?: IpcBridge }).ipcRenderer ?? null)

/** localStorage 镜像的键：主进程 JSON 是权威，这里只是缓存 ——
 *  覆盖层窗口在暂停时会被销毁重建，光靠 IPC 拉一次的话中途失败就会变回 NO DATA。*/
const MIRROR_KEY = 'cc.brakePoints.v1'
/** 把当前记录写进 localStorage 镜像（失败无所谓）*/
function saveMirror(next: BrakeStore) {
  try {
    localStorage.setItem(MIRROR_KEY, JSON.stringify(next))
  } catch {
    /* 隐私模式/超配额：忽略 */
  }
}
/** 从镜像读（读不到就是空表）*/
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

/** 全部历史记录（键 = 赛道id|车型）*/
// 记录表由 brakeRecorder 统一维护（组件只读）：采集/落盘都在那边
const records = brakeStore

/** 当前（赛道 + 车型）组合的键；以及该组合的历史记录（没有 → null）*/
const key = computed(() => brakeKey(tm.trackId, tm.carModel))
const rec = computed(() => {
  const k = key.value
  return k == null ? null : (records.value[k] ?? null)
})

/** 距刹车点还有多少米 */
const distM = computed(() =>
  rec.value == null ? null : distanceToNextPoint(rec.value.points, tm.splinePosition, tm.trackMeters),
)

/** BRAKE NOW 保持期 */
const holding = ref(false)
let holdTimer: ReturnType<typeof setTimeout> | null = null
function beginHold() {
  holding.value = true
  if (holdTimer) clearTimeout(holdTimer)
  holdTimer = setTimeout(() => {
    holdTimer = null
    holding.value = false
  }, HOLD_MS)
}
function endHold() {
  if (holdTimer) {
    clearTimeout(holdTimer)
    holdTimer = null
  }
  holding.value = false
}

const state = computed(() =>
  brakeState({ hasData: rec.value != null, distM: distM.value, holdingNow: holding.value }),
)
const text = computed(() => phaseText(state.value))
/** 橙色/红色填充的直径占比（0..1）*/
const fillPct = computed(() => Math.round(state.value.fill * 1000) / 10 + '%')
/** 黑底透明度沿用管理面板的「背景不透明度」*/
const rootStyle = computed(() => ({
  background: 'rgba(0, 0, 0, ' + (typeof props.item?.opacity === 'number' ? props.item.opacity : 0.55) + ')',
}))

// ---------------------------------------------------------------------------
// 记录：本圈第一次踩刹车的位置 + 该圈圈速（无效圈 / 出站圈不记）
// ---------------------------------------------------------------------------

/**
 * 本圈是否被标记无效（**整圈累计**）。
 * 不能在"过线那一刻"直接读 isValidLap —— 那时它可能已经指向刚起步的新一圈（值为 0），
 * 会把刚跑完的有效圈误判成无效（踩过）。起步 3 秒内也不采信，避开过线瞬间抖动。
 */
let unsubSample: (() => void) | undefined

// 本圈期间是否真的进过**维修区车道**（carLocation === 2）：
// 3=入口、4=出口这两个区域在赛道上开着也会经过，不能算进站，
// 否则每路过一次就把下一圈当成出站圈丢掉（踩过）。

// ---------------------------------------------------------------------------
// BRAKE NOW 保持期：进入 brake 相位开始计时；刹车踏板 < 10% 立刻结束
// ---------------------------------------------------------------------------
watch(
  () => state.value.phase,
  phase => {
    if (phase === 'brake' && !holding.value) beginHold()
  },
)
watch(
  () => tm.brake,
  brake => {
    // 松开到 10% 以下才结束 BRAKE NOW（持续音也随之停）
    if (holding.value && brake < BRAKE_RELEASE_THRESHOLD) endHold()
  },
)

// ---------------------------------------------------------------------------
// 提示音：相位变化时切换节奏（短音按间隔重复；BRAKE NOW 是持续音）
// ---------------------------------------------------------------------------
let beepTimer: ReturnType<typeof setInterval> | null = null
function stopAllBeeps() {
  if (beepTimer) {
    clearInterval(beepTimer)
    beepTimer = null
  }
  stopContinuousBeep()
}
watch(
  () => state.value.phase,
  phase => {
    stopAllBeeps()
    if (!soundOn.value) return
    if (phase === 'nodata') return
    if (isContinuousBeep(phase)) {
      startContinuousBeep()
      return
    }
    const interval = beepIntervalMs(phase)
    if (interval > 0) {
      beepShort()
      beepTimer = setInterval(() => beepShort(), interval)
    }
  },
)
watch(soundOn, on => {
  if (!on) stopAllBeeps()
})

// ---------------------------------------------------------------------------
// 生命周期：拉历史数据 / 清理定时器与长音
// ---------------------------------------------------------------------------
onMounted(async () => {
  // 先用镜像把界面点亮（暂停重开后窗口是新建的，镜像在这里救命）
  records.value = loadMirror()
  const api = bridge()
  if (!api) return
  try {
    const all = await api.invoke('brakePoints:list')
    if (all && typeof all === 'object') {
      const fromMain = all as BrakeStore
      // 主进程是权威：合并（同键取主进程的）
      const merged: BrakeStore = { ...records.value, ...fromMain }
      records.value = merged
      saveMirror(merged)
    }
  } catch (err) {
  }
})

onBeforeUnmount(() => {
  unsubSample?.()
  stopAllBeeps()
  disposeBeep()
  if (holdTimer) {
    clearTimeout(holdTimer)
    holdTimer = null
  }
})
</script>

<template>
  <!-- 背景自己画成圆形（基座的背景是矩形，这里必须关掉）-->
  <BaseOverlayTemplate v-bind="$attrs" :item="item" :background="false">
    <div class="bp-root" :class="'is-' + state.phase" :style="rootStyle">
      <!-- 从正中央扩散的填充（70m 直径 0 → 4m 铺满）-->
      <div class="bp-fill" :style="{ width: fillPct, height: fillPct }"></div>
      <div class="bp-text">{{ text }}</div>
    </div>
  </BaseOverlayTemplate>
</template>

<style scoped>
.bp-root {
  position: relative;
  width: 100%;
  height: 100%;
  border-radius: 50%;
  border: 4px solid #6b7280;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
/* 描边颜色（用户指定）*/
.bp-root.is-nodata { border-color: #6b7280; }
.bp-root.is-push { border-color: #6b7280; }
.bp-root.is-getReady { border-color: #facc15; }
.bp-root.is-countdown { border-color: #f97316; }
.bp-root.is-brake { border-color: #ef4444; }

/* 中心扩散的填充：70m 时直径 0，4m 时铺满；颜色随相位（倒计时橙、BRAKE 红）*/
.bp-fill {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  border-radius: 50%;
  background: #f97316;
  transition: width 60ms linear, height 60ms linear;
  pointer-events: none;
}
.bp-root.is-brake .bp-fill { background: #ef4444; }
.bp-root.is-nodata .bp-fill,
.bp-root.is-push .bp-fill,
.bp-root.is-getReady .bp-fill {
  display: none;
}

/* 中间文字：支持多行、白色或黄色粗体 */
.bp-text {
  position: relative;
  z-index: 1;
  white-space: pre-line;
  text-align: center;
  font-weight: 700;
  line-height: 1.15;
  color: #fff;
}
.bp-root.is-getReady .bp-text { color: #facc15; }
</style>