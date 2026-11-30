<script setup lang="ts">
/**
 * 「仪表」（用户需求）：三排 + 中央挡位区。
 *
 *   第一排（矮、小字）：车号 | 转速条 | 旗语（留三面旗宽）
 *   第二排（≈两倍高）：Fuel/Lap、Fuel | 中央（时速 + 挡位）| Fuel Left、Target
 *   第三排（同第二排）：MAP、TC2、TC | 中央（占两排）| ABS、BB、BRAKE
 *
 * 所有标题小字不加粗、主内容大字加粗；除第一排外都用 2px 描边圆角矩形。
 * Fuel Left / Target 的算法与「燃油」窗**完全一致**（同一批纯函数），Target 的公式改在 fuel.ts 里。
 * BRAKE 显示"距下一个刹车点"（150/70/4m 三档配色），数据来自「刹车点」窗存的历史（localStorage 镜像 + 主进程）。
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import BaseOverlayTemplate from './BaseOverlayTemplate.vue'
import type { OverlayItem } from '@/overlay/types'
import { onTelemetrySample, useTelemetry } from '@/overlay/telemetry'
import { onBeforeUnmount as onBeforeUnmountLamp, onMounted as onMountedLamp, ref as refLamp } from 'vue'
import {
  RPM_LAMP_COUNT,
  RPM_BLINK_MS,
  RPM_PIT_BLINK_MS,
  lampStates,
  pitLimitStates,
  type LampState,
} from '@/overlay/rpmLamps'
import { redlineFor } from '@/overlay/rpmRedline'
import carData from '@/utils/carData'
import { flagChips } from '@/overlay/flags'
import {
  advanceFuelLaps,
  averageLapMs,
  createFuelLapState,
  formatFuelLiters,
  formatRemainingTime,
  formatTargetLiters,
  fuelPerLapOf,
  maxLapMsForTrack,
  remainingDriveMs,
  targetFuelByTime,
  type FuelLapState,
} from '@/overlay/fuel'
import {
  BRAKE_M,
  COUNTDOWN_M,
  GET_READY_M,
  brakeKey,
  distanceToNextPoint,
  type BrakeStore,
} from '@/overlay/brakePoint'
import { brakeStore } from '@/overlay/brakeRecorder'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ item: OverlayItem }>()

const tm = useTelemetry()

const hasData = computed(() => tm.active)

// ---------------------------------------------------------------------------
// 燃油：与「燃油」窗同一套算法
// ---------------------------------------------------------------------------
const lapState = ref<FuelLapState>(createFuelLapState())
const unsubSample = onTelemetrySample(s => {
  if (!s.active) return
  lapState.value = advanceFuelLaps(lapState.value, {
    completedLaps: s.completedLaps,
    lastLapMs: s.iLastTime,
    carLocation: s.carLocation,
    maxLapMs: maxLapMsForTrack(s.trackMeters),
  })
})

const fuel = computed(() => (hasData.value ? tm.fuel : null))
const perLap = computed(() =>
  hasData.value ? fuelPerLapOf(tm.fuelXLap, tm.usedFuel, tm.completedLaps) : null,
)
const avgLap = computed(() => averageLapMs(lapState.value))
/** 上一圈圈速（合理性：>0 且 < 8 分钟）—— 给 target 兜底用 */
const lastLapForTarget = computed(() => {
  const v = tm.iLastTime
  if (v == null || !Number.isFinite(v) || v <= 0 || v >= 8 * 60 * 1000) return null
  return v
})
/**
 * target 用的圈速：优先本组件累计的**平均圈速**；
 * 组件是中途挂上的（还没完整跑过一圈）时平均值是空的 → 用上一圈圈速兜底，
 * 否则 target 会一直显示 --（用户反馈过）。
 */
const lapForTarget = computed(() => avgLap.value ?? lastLapForTarget.value)
const target = computed(() =>
  hasData.value
    ? targetFuelByTime(tm.sessionTimeLeft, tm.driverStintTimeLeft, lapForTarget.value, perLap.value)
    : null,
)
const remainMs = computed(() =>
  hasData.value ? remainingDriveMs(fuel.value, perLap.value, avgLap.value) : null,
)
/** 数字两位小数、不带单位（用户要求）；未知显示 -- */
function num2(v: number | null | undefined): string {
  return v == null || !Number.isFinite(v) ? '--' : v.toFixed(2)
}
const perLapText = computed(() => num2(perLap.value))
const fuelText = computed(() => num2(fuel.value))
/** Fuel Left：没有圈速数据时显示 --:--（用户要求）*/
const remainText = computed(() => (remainMs.value == null ? '--:--' : formatRemainingTime(remainMs.value)))
const targetText = computed(() => num2(target.value))

/** Fuel / Fuel Left 的配色：≤5 分钟红、≤15 分钟黄，其余绿（用户要求）*/
const fuelCls = computed(() => {
  const v = remainMs.value
  if (v == null || !Number.isFinite(v)) return 'is-green'
  if (v <= 5 * 60_000) return 'is-red'
  if (v <= 15 * 60_000) return 'is-yellow'
  return 'is-green'
})

// ---------------------------------------------------------------------------
// 第一排：车号 / 转速 / 旗语
// ---------------------------------------------------------------------------
const numberText = computed(() => {
  const n = tm.raceNumber
  return n == null || n <= 0 ? '--' : String(n)
})
/** 转速低于 1000 转 → ENGINE OFF（红底白字闪烁）*/
const engineOff = computed(() => hasData.value && tm.rpms < 1000)
/** 进站限速开启 → PIT LIMIT（黄底黑字闪烁）*/
const pitLimit = computed(() => hasData.value && tm.pitLimiterOn === 1)
/**
 * 红线转速：跟「转速灯」窗共用 —— 那个组件把 `item.props.redlineByCar[车型]` 镜像到
 * localStorage `cc.rpmRedlineByCar`，这里读同一份；都没有就用默认 8000。
 */
const RPM_REDLINE_DEFAULT = 8000
/** 红线：走共享模块（面板/转速窗改了这里立刻跟着变，灯也一起变）*/
const redlineRpm = computed(() => redlineFor(tm.carModel))
/** 满槽 = 红线 + 800rpm（用户要求）*/
const rpmFullScale = computed(() => redlineRpm.value + 800)

/** 「显示转速灯」开关（默认关；打开后第一排的转速条换成转速灯，逻辑完全复用转速窗）*/
const showRpmLamps = computed(
  () => (props.item?.props as { rpmLamps?: boolean } | undefined)?.rpmLamps === true,
)
/** 维修区限速（与转速窗完全一致：pitLimiterOn === 1 时优先，不看转速）*/
const lampPitLimit = computed(() => hasData.value && tm.active && tm.pitLimiterOn === 1)
/** 到红线（灯组闪烁）*/
const lampRedline = computed(() => hasData.value && tm.active && tm.rpms >= redlineRpm.value)
/** 节拍：限速 0.5s，到红线 0.1s（与转速窗同一套常量）*/
const lampBlinkPeriod = computed(() => (lampPitLimit.value ? RPM_PIT_BLINK_MS : RPM_BLINK_MS))
/** 100ms 心跳：所有闪烁相位都从 Date.now() 推出来，避免多个定时器 */
const lampTick = refLamp(0)
let lampTimer: ReturnType<typeof setInterval> | null = null
onMountedLamp(() => {
  lampTimer = setInterval(() => {
    lampTick.value++
  }, 100)
})
onBeforeUnmountLamp(() => {
  if (lampTimer) clearInterval(lampTimer)
  lampTimer = null
})
/** 灯组的闪烁相位（硬切换）*/
const lampBlinkOn = computed(() => {
  void lampTick.value
  return Math.floor(Date.now() / lampBlinkPeriod.value) % 2 === 0
})
/** 14 个灯的状态：限速优先用 pitLimitStates，其余走 lampStates（与转速窗一致）*/
const lampStateList = computed<LampState[]>(() => {
  if (!showRpmLamps.value) return []
  if (!hasData.value || !tm.active) return new Array(RPM_LAMP_COUNT).fill('off') as LampState[]
  if (lampPitLimit.value) return pitLimitStates(lampBlinkOn.value)
  return lampStates(tm.rpms, redlineRpm.value, lampBlinkOn.value)
})
/** 转速低于 1000 → 中央悬浮红色圆角矩形 ENGINE OFF */
const lampEngineOff = computed(
  () => showRpmLamps.value && hasData.value && tm.active && tm.rpms < 1000,
)
/** ENGINE OFF 字样 0.5s 闪烁（硬切换）*/
const lampEngineTextOn = computed(() => {
  void lampTick.value
  return Math.floor(Date.now() / 500) % 2 === 0
})
const LAMP_COLOR: Record<LampState, string> = {
  off: '#3f3f46',
  green: '#22c55e',
  yellow: '#facc15',
  red: '#ef4444',
  blue: '#3b82f6',
}
/**
 * 点亮时的发光。转速窗是 16px 灯 + `0 0 8px 2px`；这里整条高度必须等于第一排的 20px，
 * 所以按比例缩小：灯 9px + `0 0 4px 1px`（9 + 2×5 ≈ 19px，视觉上与 20px 一致）。
 */
const LAMP_GLOW: Record<LampState, string> = {
  off: 'none',
  green: '0 0 4px 1px rgba(34, 197, 94, 0.75)',
  yellow: '0 0 4px 1px rgba(250, 204, 21, 0.75)',
  red: '0 0 4px 1px rgba(239, 68, 68, 0.8)',
  blue: '0 0 5px 2px rgba(59, 130, 246, 0.85)',
}
/** 转速条状态：normal 白 / warn 黄（红线-1000）/ redline 红黄闪 / off、limit 见文字 */
const rpmState = computed<'normal' | 'warn' | 'redline'>(() => {
  const v = tm.rpms
  if (!hasData.value || !Number.isFinite(v)) return 'normal'
  if (v >= redlineRpm.value) return 'redline'
  if (v >= redlineRpm.value - 1000) return 'warn'
  return 'normal'
})
/** 转速条填充（0..1，满槽 = 红线 + 800）*/
const rpmPct = computed(() => {
  const v = tm.rpms
  if (!hasData.value || !Number.isFinite(v) || v <= 0) return '0%'
  return Math.min(1, v / rpmFullScale.value) * 100 + '%'
})
const flagsShown = computed(() =>
  flagChips({
    flag: tm.flag,
    globalYellow: tm.globalYellow,
    globalYellow1: tm.globalYellow1,
    globalYellow2: tm.globalYellow2,
    globalYellow3: tm.globalYellow3,
    globalWhite: tm.globalWhite,
    globalGreen: tm.globalGreen,
    globalChequered: tm.globalChequered,
    globalRed: tm.globalRed,
  }).slice(0, 3),
)

// ---------------------------------------------------------------------------
// 中央：时速（标题位）+ 挡位（主内容）
// ---------------------------------------------------------------------------
const speedText = computed(() => {
  const v = tm.speedKmh
  return hasData.value && Number.isFinite(v) ? String(Math.round(v)) : '--'
})
/** 油门 / 刹车开度（0..1 → 百分比，与「输入」窗同一口径）*/
function inputPct(v: number | null | undefined): number {
  if (v == null || !Number.isFinite(v)) return 0
  return Math.round(Math.min(1, Math.max(0, v)) * 100)
}
const gasPct = computed(() => (hasData.value ? inputPct(tm.gas) : 0))
const brakePct = computed(() => (hasData.value ? inputPct(tm.brake) : 0))
/** gear：AC 惯例 0=R、1=N、2..=1 挡.. */
const gearText = computed(() => {
  const g = tm.gear
  if (!hasData.value) return '-'
  if (g === 0) return 'R'
  if (g === 1) return 'N'
  if (g >= 2) return String(g - 1)
  return '-'
})

// ---------------------------------------------------------------------------
// 电控：MAP / TC2 / TC / ABS / BB
// ---------------------------------------------------------------------------
/** 档位数字：0 是合法值（代表关闭），null/负数显示 -- */
function levelText(v: number | null | undefined): string {
  if (v == null || !Number.isFinite(v) || v < 0) return '--'
  return String(Math.round(v))
}
/** MAP：游戏返回的是 **0 基**，显示时 +1（用户要求）*/
const mapText = computed(() => {
  const v = tm.engineMap
  if (v == null || !Number.isFinite(v)) return '--'
  return String(Math.round(v) + 1)
})
const tc2Text = computed(() => levelText(tm.tcCut))
const tcText = computed(() => levelText(tm.tcLevel))
const absText = computed(() => levelText(tm.absLevel))
/**
 * 刹车比：ACC 的原始值本身是 0..1（不是百分比），但**实测被垫高了 0.14** ——
 * 实测对照（用户提供的四组）：真实 50.0% → 0.64、50.6% → 0.65、51.6% → 0.66、60.8% → 0.75，
 * 斜率正好 1、偏移恒定 +0.14，所以这里减掉偏移再乘 100 显示成百分比（不带 % 号）。
 * ⚠️ 这个 0.14 是实测标定值：如果换车/换赛道后发现整体偏了一个固定量，改这一个常量即可。
 */
/**
 * 刹车比（BB）显示。
 * ⚠️ ACC 返回的 `brakeBias` 是**相对于该车最小刹车比的增量**，不是绝对值 ——
 * 不同车的最小刹车比不同（`src/utils/carData.js` 里每辆车的 `brakeBiasMin`），
 * 所以显示值 = 该车 `brakeBiasMin` + 返回的增量；查不到数据按 50.0 处理（用户要求）。
 */
const BB_MIN_DEFAULT = 50.0
/** f() 的映射参数：与原实现完全一致，别动 */
const BB_OFFSET = 0.14
/** f() 拟合时那台车的最小刹车比（实测 min=50 的车 f(v) 与游戏完全一致）*/
const BB_BASE_CAR_MIN = 50.0
/** 车型 → 最小刹车比（懒建表，只算一次）*/
let brakeBiasMinMap: Record<string, number> | null = null
function brakeBiasMinOf(model: string | null | undefined): number {
  if (!model) return BB_MIN_DEFAULT
  if (brakeBiasMinMap == null) {
    const map: Record<string, number> = {}
    for (const group of Object.values(carData as Record<string, Record<string, unknown>>)) {
      for (const [key, car] of Object.entries(group ?? {})) {
        const v = Number((car as { brakeBiasMin?: number } | null)?.brakeBiasMin)
        if (Number.isFinite(v) && v > 0) map[key] = v
      }
    }
    brakeBiasMinMap = map
  }
  const v = Number(brakeBiasMinMap[model])
  return Number.isFinite(v) && v > 0 ? v : BB_MIN_DEFAULT
}
const bbText = computed(() => {
  const v = tm.brakeBias
  if (v == null || !Number.isFinite(v)) return '--'
  const min = brakeBiasMinOf(tm.carModel)
  // f(v) 本身是绝对值（实测：min=50 的车 → 61.4 与游戏一致），
  // 所以对不同 min 的车只需按 (该车 min − 拟合基准 50) 平移
  const shown = (v - BB_OFFSET) * 100 + (min - BB_BASE_CAR_MIN)
  if (!Number.isFinite(shown)) return '--'
  return shown.toFixed(1)
})
/** 介入标志（Physics 204/252，实测只出现 0/1）——只决定配色 */
const tcActive = computed(() => hasData.value && tm.tc > 0)
const absActive = computed(() => hasData.value && tm.abs > 0)

// ---------------------------------------------------------------------------
// BRAKE：距下一个刹车点（与「刹车点」窗同一份历史数据）
// ---------------------------------------------------------------------------
const MIRROR_KEY = 'cc.brakePoints.v1'
// 记录表由 brakeRecorder 统一维护（采集与落盘都在那边）→ 这里直接读，实时更新
const records = brakeStore
interface IpcBridge {
  invoke: (channel: string, ...args: unknown[]) => Promise<unknown>
}
const bridge = (): IpcBridge | null =>
  ((window as unknown as { ipcRenderer?: IpcBridge }).ipcRenderer ?? null)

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

/** 距下一个刹车点的米数（没有该组合的历史 → null）*/
const brakeDistM = computed(() => {
  const k = brakeKey(tm.trackId, tm.carModel)
  if (k == null) return null
  const rec = records.value[k]
  if (rec == null) return null
  return distanceToNextPoint(rec.points, tm.splinePosition, tm.trackMeters)
})
/**
 * BRAKE 的 "NOW" 保持期（用户要求）：到刹车点后**一直显示 NOW**，直到
 *   ① 满 2 秒，或 ② 刹车开度 < 10% —— 先到者为准；之后恢复显示到下一个刹车点的距离。
 */
const BRAKE_HOLD_MS = 2000
const BRAKE_RELEASE_INPUT = 0.1
const brakeHold = ref(false)
let brakeHoldTimer: ReturnType<typeof setTimeout> | null = null

function startBrakeHold() {
  brakeHold.value = true
  if (brakeHoldTimer) clearTimeout(brakeHoldTimer)
  brakeHoldTimer = setTimeout(() => {
    brakeHoldTimer = null
    brakeHold.value = false
  }, BRAKE_HOLD_MS)
}
function endBrakeHold() {
  if (brakeHoldTimer) {
    clearTimeout(brakeHoldTimer)
    brakeHoldTimer = null
  }
  brakeHold.value = false
}
/** 到点（<4m）就进入保持期 */
watch(brakeDistM, d => {
  if (d == null || !Number.isFinite(d)) return
  if (d <= BRAKE_M && !brakeHold.value) startBrakeHold()
})
/** 刹车开度一松（<10%）提前结束保持期 */
watch(
  () => tm.brake,
  v => {
    if (brakeHold.value && Number.isFinite(v) && v < BRAKE_RELEASE_INPUT) endBrakeHold()
  },
)

/** BRAKE 的显示：保持期内固定 NOW；否则 >150m 灰、150-70m 黄、70-4m 橙、<4m 红 NOW */
const brakeInfo = computed(() => {
  // 保持期优先：不管此刻距离多少，都显示 NOW
  if (brakeHold.value) return { text: 'NOW', cls: 'is-now' }
  const d = brakeDistM.value
  if (d == null || !Number.isFinite(d)) return { text: '--', cls: 'is-grey' }
  if (d <= BRAKE_M) return { text: 'NOW', cls: 'is-now' }
  if (d <= COUNTDOWN_M) return { text: String(Math.round(d)), cls: 'is-orange' }
  if (d <= GET_READY_M) return { text: String(Math.round(d)), cls: 'is-yellow' }
  // 距离下一个刹车点还远（>150m）→ 显示 PUSH，不再显示米数（用户要求）
  return { text: 'PUSH', cls: 'is-grey' }
})
const brakeText = computed(() => brakeInfo.value.text)
const brakeCls = computed(() => brakeInfo.value.cls)

onMounted(async () => {
  records.value = loadMirror()
  const api = bridge()
  if (!api) return
  try {
    const all = await api.invoke('brakePoints:list')
    if (all && typeof all === 'object') records.value = { ...records.value, ...(all as BrakeStore) }
  } catch {
    /* 拿不到就用镜像 */
  }
})
onBeforeUnmount(() => {
  unsubSample?.()
  if (brakeHoldTimer) {
    clearTimeout(brakeHoldTimer)
    brakeHoldTimer = null
  }
})
</script>

<template>
  <BaseOverlayTemplate v-bind="$attrs" :item="item">
    <div class="dash">
      <!-- 第一排：车号 | 转速条 | 旗语 -->
      <div class="row1">
        <div class="num">{{ numberText }}</div>
                <!-- 转速灯（设置里打开「显示转速灯」时替换转速条；横向居中、不铺满）-->
        <div v-if="showRpmLamps" class="rpm-lamps">
          <div
            v-if="lampEngineOff"
            class="rpm-engine-off"
            :class="{ 'is-blink-off': !lampEngineTextOn }"
          >
            ENGINE OFF
          </div>
          <span
            v-for="(st, i) in lampStateList"
            :key="i"
            class="lamp"
            :style="{ backgroundColor: LAMP_COLOR[st], boxShadow: LAMP_GLOW[st] }"
          ></span>
        </div>
        <div v-else class="rpm" :class="{ 'is-off': engineOff, 'is-limit': pitLimit && !engineOff, 'is-warn': rpmState === 'warn', 'is-redline': rpmState === 'redline' }">
          <div class="rpm-fill" :style="{ width: rpmPct }"></div>
          <div v-if="engineOff || pitLimit" class="rpm-text">
            {{ engineOff ? 'ENGINE OFF' : 'PIT LIMIT' }}
          </div>
        </div>
        <div class="flags">
          <div v-for="(f, i) in flagsShown" :key="i" class="flag" :class="'is-' + f.kind">
            <span v-if="f.sector != null" class="sector">S{{ f.sector }}</span>
          </div>
        </div>
      </div>

      <!-- 第二、三排 -->
      <div class="rest">
        <div class="side is-left">
          <div class="line is-tall">
            <div class="cell is-teal">
              <div class="t">Fuel/Lap</div>
              <div class="v">{{ perLapText }}</div>
            </div>
            <div class="cell" :class="fuelCls">
              <div class="t">Fuel</div>
              <div class="v">{{ fuelText }}</div>
            </div>
          </div>
          <div class="line">
            <div class="cell is-blue">
              <div class="t">MAP</div>
              <div class="v">{{ mapText }}</div>
            </div>
            <div class="cell is-yellow">
              <div class="t">TC2</div>
              <div class="v">{{ tc2Text }}</div>
            </div>
            <div class="cell" :class="tcActive ? 'is-on-yellow' : 'is-green'">
              <div class="t">TC</div>
              <div class="v">{{ tcText }}</div>
            </div>
          </div>
        </div>

        <div class="center">
          <div class="c-title">{{ speedText }}</div>
          <div class="c-gear">{{ gearText }}</div>
          <!-- 油门 / 刹车开度（用户要求：横向、占满中央宽度、各约 10px 高）-->
          <div class="inputs">
            <div class="bar">
              <div class="bar-fill is-gas" :style="{ width: gasPct + '%' }"></div>
            </div>
            <div class="bar">
              <div class="bar-fill is-brake" :style="{ width: brakePct + '%' }"></div>
            </div>
          </div>
        </div>

        <div class="side is-right">
          <div class="line is-tall">
            <div class="cell" :class="fuelCls">
              <div class="t">Fuel Left</div>
              <div class="v">{{ remainText }}</div>
            </div>
            <div class="cell is-teal">
              <div class="t">Target</div>
              <div class="v">{{ targetText }}</div>
            </div>
          </div>
          <div class="line">
            <div class="cell" :class="absActive ? 'is-on-blue' : 'is-red'">
              <div class="t">ABS</div>
              <div class="v">{{ absText }}</div>
            </div>
            <div class="cell is-green">
              <div class="t">BB</div>
              <div class="v">{{ bbText }}</div>
            </div>
            <div class="cell" :class="brakeCls">
              <div class="t">BRAKE</div>
              <div class="v">{{ brakeText }}</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </BaseOverlayTemplate>
</template>

<style scoped>
.dash {
  width: max-content;
  display: flex;
  flex-direction: column;
  gap: 6px;
  /* 上下左右内边距一致（用户要求；右侧同样 10px，不再被内容顶满）*/
  padding: 10px;
  box-sizing: border-box;
}

/* ---------- 第一排（矮、小字）---------- */
.row1 {
  display: flex;
  align-items: stretch;
  gap: 6px;
  /* 高度与车号字号一致（用户要求：再低一些）*/
  height: 20px;
}
/* 车号：**无背景**，宽度预留最宽 "1000"（用户要求），与右侧旗语同宽 */
.num {
  width: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 15px;
  font-weight: 700;
  background: none;
  border-radius: 0;
}
/* 转速条 */
/* 转速灯：占满第一排剩余宽度，但灯组**横向居中**（不铺满）*/
.rpm-lamps {
  position: relative;
  flex: 1;
  min-width: 120px;
  display: flex;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  /* 间距：与转速窗一致（6px）*/
  gap: 6px;
  overflow: visible;
}

/* 圆形灯：18px（用户要求直径 = 转速窗同尺寸；注意 14 盏 + 间距约 330px）*/
/* ENGINE OFF：中央悬浮的红色圆角矩形（红底白字，字样 0.5s 硬闪）*/
.rpm-engine-off {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  padding: 2px 8px;
  border-radius: 6px;
  background: #ef4444;
  color: #fff;
  font-size: 11px;
  font-weight: 700;
  line-height: 1.2;
  letter-spacing: 0.5px;
  white-space: nowrap;
  z-index: 2;
}
/* 闪烁的"灭"相：把字变透明，矩形保持不动（避免抖动）*/
.rpm-engine-off.is-blink-off {
  color: transparent;
}

.lamp {
  flex: none;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  display: inline-block;
  transition: background-color 60ms linear, box-shadow 60ms linear;
}

.rpm {
  position: relative;
  flex: 1;
  min-width: 120px;
  overflow: hidden;
  border-radius: 6px;
  background: #27272a;
  display: flex;
  align-items: center;
  justify-content: center;
}
.rpm-fill {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  /* 正常白色；红线-1000 黄；到红线红黄闪（用户要求）*/
  background: #fff;
  transition: width 80ms linear;
}
.rpm.is-warn .rpm-fill { background: #facc15; }
.rpm.is-redline .rpm-fill { animation: rpmBlink 0.2s steps(1, end) infinite; }
@keyframes rpmBlink {
  0% { background: #ef4444; }
  50% { background: #facc15; }
  100% { background: #ef4444; }
}
.rpm.is-off { background: #b91c1c; }
.rpm.is-off .rpm-fill { display: none; }
.rpm.is-limit { background: #eab308; }
.rpm.is-limit .rpm-fill { display: none; }
.rpm-text {
  position: relative;
  z-index: 1;
  font-size: 12px;
  font-weight: 700;
  color: #fff;
  animation: blink 1s steps(1, end) infinite;
}
.rpm.is-limit .rpm-text { color: #111; }
@keyframes blink { 50% { opacity: 0; } }

/* 旗语：固定留三面旗宽 */
.flags {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 44px;
  height: 20px;
}
.flag {
  width: 100%;
  height: 100%;
  border-radius: 4px;
  background: #3f3f46;
  display: flex;
  align-items: center;
  justify-content: center;
  /* 字大一点但高度不变（用户要求）*/
  font-size: 14px;
  font-weight: 700;
  line-height: 1;
  color: #111;
}
.flag.is-red { background: #ef4444; }
.flag.is-black { background: #111; color: #fff; }
.flag.is-orange { background: #f97316; }
.flag.is-yellow { background: #facc15; }
.flag.is-white { background: #f4f4f5; }
.flag.is-blue { background: #3b82f6; color: #fff; }
.flag.is-green { background: #22c55e; }
.flag.is-chequered { background: #e5e7eb; }

/* ---------- 第二、三排 ---------- */
.rest {
  display: flex;
  align-items: stretch;
  gap: 6px;
}
/*
 * 左右两侧：竖着两排，每排自己是**6 列网格** —— 宽度关系硬算出来：
 *   第二排每格 `span 3`（2 格填满 6 列，彼此等宽）
 *   第三排每格 `span 2`（3 格填满 6 列，彼此等宽，每格 ≈ 第二排的 2/3）
 * 两侧总宽都是 268px，所以左右对称。
 */
.side {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 268px;
}
.line {
  display: grid;
  grid-template-columns: repeat(6, 1fr);
  gap: 6px;
  height: 66px;
}
/* 第二排 ≈ 第一排两倍高，第三排同高 */
/* 第二排：每格跨 3 列（共 2 格填满 6 列）= 约 3/2 个第三排格子的宽度 */
.line.is-tall .cell { grid-column: span 3; }

/* 单元格：2px 描边圆角矩形；标题小字不加粗，主内容大字加粗 */
.cell {
  /* 第三排：每格跨 2 列（共 3 格填满 6 列）*/
  grid-column: span 2;
  /* 允许缩到比内容更窄，避免长标题把格子撑宽（那样同排就不等宽了）*/
  min-width: 0;
  padding: 2px 6px;
  text-align: center;
  border: 2px solid #3f3f46;
  border-radius: 8px;
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: #fff;
}
.t {
  font-size: 14px;
  white-space: nowrap;
  overflow: hidden;
  max-width: 100%;
  font-weight: 400;
  line-height: 1.1;
}
.v {
  font-size: 30px;
  font-weight: 700;
  line-height: 1.05;
}

/* 配色（用户指定）*/
.cell.is-teal { border-color: #22d3ee; }
.cell.is-blue { border-color: #3b82f6; }
.cell.is-red { border-color: #ef4444; }
.cell.is-grey { border-color: #6b7280; }
.cell.is-green { border-color: #22c55e; color: #22c55e; }
.cell.is-yellow { border-color: #facc15; }
.cell.is-orange { border-color: #f97316; color: #f97316; }
/* Fuel/Fuel Left 到 15min 变黄、5min 变红，框和字都变 */
.cell.is-yellow.is-yellow,
.cell.is-yellow { color: inherit; }
.cell.is-yellow:not(.is-on-yellow) { border-color: #facc15; color: #facc15; }
.cell.is-red:not(.is-on-blue) { border-color: #ef4444; color: #ef4444; }
/* 介入时整块反色（黄底黑字 / 蓝底黑字）*/
.cell.is-on-yellow { background: #facc15; border-color: #facc15; color: #111; }
.cell.is-on-blue { background: #3b82f6; border-color: #3b82f6; color: #111; }
/* BRAKE 到点（NOW）：**红色背景 + 白字**（用户要求）*/
.cell.is-now { background: #ef4444; border-color: #ef4444; color: #fff; }

/* 中央：时速 + 挡位（用户要求：**不加框**、字更大）*/
.center {
  min-width: 96px;
  box-sizing: border-box;
  /* 左右不留内边距：底下的油门/刹车条要占满中央宽度 */
  /* 上内边距让时速+挡位整体下移；左右 0 是为了让底部横条占满中央宽度 */
  padding: 18px 0 2px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: #fff;
}
.c-title {
  font-size: 22px;
  font-weight: 700;
  line-height: 1.05;
}
.c-gear {
  font-size: 54px;
  font-weight: 700;
  line-height: 1;
}
/* 油门 / 刹车条：横向、圆角、各 10px 高，贴在中下方 */
.inputs {
  width: 100%;
  margin-top: auto;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding-top: 4px;
}
.bar {
  height: 10px;
  border-radius: 5px;
  background: rgba(255, 255, 255, 0.16);
  overflow: hidden;
}
.bar-fill {
  height: 100%;
  border-radius: 5px;
  transition: width 60ms linear;
}
.bar-fill.is-gas { background: #22c55e; }
.bar-fill.is-brake { background: #ef4444; }
</style>