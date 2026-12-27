<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { requestOverlayFrame, cancelOverlayFrame } from '@/overlay/raf'
import BaseOverlayTemplate from './BaseOverlayTemplate.vue'
import type { OverlayItem } from '@/overlay/types'
import { useTelemetry } from '@/overlay/telemetry'
import { OVERLAY_ITEMS_KEY } from '@/overlay/overlayItems'
import { DEFAULT_REDLINE } from '@/overlay/rpmLamps'

// ---------------------------------------------------------------------------
// 挡位：圆形仪表。
//   · 圆盘黑底（透明度 = 基座透明度滑杆，走 item.opacity，所以基座背景关掉不重复画），
//     圆盘直径 = 组件盒的短边（整个盒子就是圆）；
//   · 正中白色加粗大字 = 挡位（R/N/1..），挡位上方白色小字 = 车速（只有数字）；
//   · 转速弧画在圆盘**内侧**、紧贴圆边不留间距：8 点钟（0 rpm）→ 12 点 → 4 点钟的
//     240° 优弧，灰底 10px，白色按 rpm/(红线+800) 比例从 8 点钟延伸；红线−1000 起
//     进度弧变黄；到红线后红黄交替闪烁；
//   · 红线与「转速灯」**共用同一份按车配置**（设置页里改）：读「转速灯」实例的
//     redlineByCar → 自己实例的（没有转速灯实例时设置写到挡位实例上）→ 默认 8000，
//     经宿主 provide 的实例列表读（见 overlayItems.ts），预览态退回默认值；
//   · 维修区限速：整个圆盘黄色覆盖，黑字 PIT/LIMIT，0.3s 闪烁（限速优先，与转速灯一致）；
//   · 转速 < 1300：整个圆盘红色覆盖，白字 ENGINE/OFF，0.3s 闪烁。
//     两种覆盖只要条件满足就保持，只有文字闪、底色不闪。
// ---------------------------------------------------------------------------

defineOptions({ inheritAttrs: false })
const props = defineProps<{ item: OverlayItem }>()

const tm = useTelemetry()
const allItems = inject(OVERLAY_ITEMS_KEY, null)

/**
 * 当前车的红线（与「转速灯」共用同一份数据）：
 * 「转速灯」实例 redlineByCar[车型] → 自己实例的（没有转速灯实例时，设置页把表写在挡位实例上）
 * → rpmRedline（兜底）→ 默认 8000
 */
const redline = computed(() => {
  const bags = [
    allItems?.value.find(i => i.widget === 'rpm')?.props,
    props.item?.props,
  ] as Array<{ redlineByCar?: Record<string, number>; rpmRedline?: number } | undefined>
  const car = tm.carModel
  for (const bag of bags) {
    const perCar = car && bag?.redlineByCar ? Number(bag.redlineByCar[car]) : NaN
    if (Number.isFinite(perCar) && perCar > 0) return perCar
  }
  for (const bag of bags) {
    const flat = Number(bag?.rpmRedline)
    if (Number.isFinite(flat) && flat > 0) return flat
  }
  return DEFAULT_REDLINE
})

// ---------- 几何（都按设计尺寸算，整体再由基座等比缩放） ----------

/** 转速弧线宽（用户要求 10px） */
const ARC_WIDTH = 10
/** 弧的扫过角度：8 点钟起、顺时针经 12 点到 4 点钟（正上方为中心的优弧） */
const ARC_START_RAD = (150 * Math.PI) / 180 // 8 点钟（画布坐标：0 = 3 点钟、顺时针为正）
const ARC_SPAN_RAD = (240 * Math.PI) / 180

/** 圆盘直径 = 组件盒短边（弧画在圆内侧贴边，不留任何余量） */
const discSize = computed(() =>
  Math.max(40, Math.min(props.item.baseWidth, props.item.baseHeight)),
)
const gearFontPx = computed(() => Math.round(discSize.value * 0.52))
const speedFontPx = computed(() => Math.round(discSize.value * 0.17))
const coverFontPx = computed(() => Math.round(discSize.value * 0.185))

// ---------- 状态 ----------

/** gear：AC 惯例 0=R、1=N、2..=1 挡.. */
const gearText = computed(() => {
  if (!tm.active) return '--'
  const gear = tm.gear
  if (gear === 0) return 'R'
  if (gear === 1) return 'N'
  if (gear >= 2) return String(gear - 1)
  return '--'
})
/** 车速：只有数字，不带单位（用户要求） */
const speedText = computed(() =>
  tm.active && Number.isFinite(tm.speedKmh) ? String(Math.round(tm.speedKmh)) : '--',
)

const ENGINE_OFF_RPM = 1300
/** 限速优先于熄灯（与「转速灯」的优先级约定一致）；弧在圆盘内侧，覆盖期间连弧一起盖掉 */
const cover = computed<'none' | 'pit' | 'engine'>(() => {
  if (tm.active && tm.pitLimiterOn === 1) return 'pit'
  if (tm.active && tm.rpms < ENGINE_OFF_RPM) return 'engine'
  return 'none'
})

/** 圆盘底色：平时黑（跟透明度滑杆），覆盖态换成实心黄/红（"覆盖完全"） */
const discBg = computed(() => {
  if (cover.value === 'pit') return '#facc15'
  if (cover.value === 'engine') return '#ef4444'
  return `rgba(0, 0, 0, ${props.item.opacity})`
})

// 转速弧按需重绘，覆盖文字闪烁不触发 Canvas 更新。
const coverBlinkOn = ref(true)
const ARC_GRAY = '#63636e'
const YELLOW_RGB: [number, number, number] = [250, 204, 21] // #facc15
const RED_RGB: [number, number, number] = [239, 68, 68] // #ef4444
const WHITE = '#ffffff'
/**
 * 每个颜色停留多久。**100ms** → 红 0.1s / 黄 0.1s，一个完整周期 0.2s，
 * 与「仪表」窗的转速条闪烁（0.2s 一个周期）保持一致（用户要求"同样硬闪"）。
 * 注意：颜色切换本身是**硬切换**（见 redlineColor），这里只决定节奏。
 */
const BLINK_LEG_MS = 100

function mixRgb(from: [number, number, number], to: [number, number, number], k: number) {
  const t = Math.min(1, Math.max(0, k))
  const c = from.map((v, i) => Math.round(v + (to[i] - v) * t))
  return `rgb(${c[0]}, ${c[1]}, ${c[2]})`
}

/**
 * 到红线后的红黄颜色：**硬切换、不做渐变**（用户要求）——
 * 每 `BLINK_LEG_MS` 直接换一次颜色（红 ↔ 黄），而不是按三角波插值。
 * 这样看起来是"闪"，不是"呼吸"。
 */
function redlineColor(now: number) {
  const leg = Math.floor((now % (BLINK_LEG_MS * 2)) / BLINK_LEG_MS) // 0 或 1
  return mixRgb(RED_RGB, YELLOW_RGB, leg === 0 ? 0 : 1)
}

const canvasRef = ref<HTMLCanvasElement | null>(null)
let rafId = 0

function drawArc() {
  rafId = 0
  const now = performance.now()
  const canvas = canvasRef.value
  if (canvas) {
    const ctx = canvas.getContext('2d')
    if (ctx) {
      const dpr = window.devicePixelRatio || 1
      const w = canvas.clientWidth
      const h = canvas.clientHeight
      if (w && h) {
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
          canvas.width = Math.round(w * dpr)
          canvas.height = Math.round(h * dpr)
        }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        ctx.clearRect(0, 0, w, h)

        const cx = w / 2
        const cy = h / 2
        // 弧贴圆盘内侧边缘：半径 = 半径 − 半个线宽（圆盘直径 = 盒子短边）
        const radius = Math.min(w, h) / 2 - ARC_WIDTH / 2

        // 限速/熄灯覆盖期间不画弧（弧在圆内侧，画了会浮在纯色圆盘上）
        if (cover.value === 'none') {
          ctx.lineWidth = ARC_WIDTH
          ctx.lineCap = 'butt'
          // 灰色底弧（全量程）
          ctx.strokeStyle = ARC_GRAY
          ctx.beginPath()
          ctx.arc(cx, cy, radius, ARC_START_RAD, ARC_START_RAD + ARC_SPAN_RAD)
          ctx.stroke()

          // 进度弧：rpm / (红线 + 800)，从 8 点钟往 12 点方向延伸
          const rpm = tm.active && Number.isFinite(tm.rpms) ? tm.rpms : 0
          const rl = redline.value
          const p = Math.min(1, Math.max(0, rpm / (rl + 800)))
          if (p > 0.001) {
            ctx.strokeStyle = rpm >= rl ? redlineColor(now) : rpm >= rl - 1000 ? '#facc15' : WHITE
            ctx.beginPath()
            ctx.arc(cx, cy, radius, ARC_START_RAD, ARC_START_RAD + ARC_SPAN_RAD * p)
            ctx.stroke()
          }
        }
      }
    }
  }
}

function invalidateArc() {
  if (!rafId) rafId = requestOverlayFrame(drawArc)
}

const shownRpm = computed(() => cover.value === 'none' && tm.active ? tm.rpms : 0)
const flashing = computed(() => cover.value === 'none' && shownRpm.value >= redline.value)
watch([shownRpm, redline, cover], invalidateArc, { flush: 'post' })
watch([cover, flashing], ([mode, blink], _, onCleanup) => {
  coverBlinkOn.value = true
  if (mode === 'none' && !blink) return
  const timer = window.setInterval(() => {
    if (mode === 'none') invalidateArc()
    else coverBlinkOn.value = !coverBlinkOn.value
  }, mode === 'none' ? BLINK_LEG_MS : 300)
  onCleanup(() => window.clearInterval(timer))
}, { immediate: true })

let observer: ResizeObserver | undefined
onMounted(() => {
  observer = new ResizeObserver(invalidateArc)
  if (canvasRef.value) observer.observe(canvasRef.value)
  window.addEventListener('resize', invalidateArc)
  invalidateArc()
})

onBeforeUnmount(() => {
  observer?.disconnect()
  window.removeEventListener('resize', invalidateArc)
  if (rafId) cancelOverlayFrame(rafId)
})
</script>

<template>
  <BaseOverlayTemplate v-bind="$attrs" :item="item" :background="false">
    <div class="gear-dial">
      <!-- 三层：圆盘底色 → 转速弧（贴圆内侧） → 文字 -->
      <div
        class="disc"
        :style="{
          width: `${discSize}px`,
          height: `${discSize}px`,
          backgroundColor: discBg,
        }"
      ></div>
      <canvas ref="canvasRef" class="arc"></canvas>
      <div class="texts">
        <template v-if="cover === 'none'">
          <div class="speed" :style="{ fontSize: `${speedFontPx}px` }">{{ speedText }}</div>
          <div class="gear" :style="{ fontSize: `${gearFontPx}px` }">{{ gearText }}</div>
        </template>
        <div
          v-else
          v-show="coverBlinkOn"
          class="cover-text"
          :class="`is-${cover}`"
          :style="{ fontSize: `${coverFontPx}px` }"
        >
          {{ cover === 'pit' ? 'PIT' : 'ENGINE' }}<br />
          {{ cover === 'pit' ? 'LIMIT' : 'OFF' }}
        </div>
      </div>
    </div>
  </BaseOverlayTemplate>
</template>

<style scoped>
.gear-dial {
  position: absolute;
  inset: 0;
}

/* 转速弧画布：铺满组件盒（弧贴圆盘内侧边缘） */
.arc {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
}

/* 文字层：盖在弧之上，居中列排（车速小字在挡位大字上方） */
.texts {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: #fff;
  -webkit-font-smoothing: antialiased;
}

/* 圆盘底色：直径 = 组件盒短边（discBg 由脚本给） */
.disc {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  border-radius: 50%;
}

/* 车速：白色不加粗小字，在挡位上方 */
.speed {
  font-weight: 400;
  line-height: 1;
  font-variant-numeric: tabular-nums;
}

/* 挡位：白色加粗大字 */
.gear {
  font-weight: 800;
  line-height: 1.05;
}

/* 覆盖文字：PIT/LIMIT 黑字（黄底）、ENGINE/OFF 白字（红底），闪烁由 v-show 方波控制 */
.cover-text {
  font-weight: 800;
  line-height: 1.15;
  text-align: center;
  letter-spacing: 0.04em;
}
.cover-text.is-pit {
  color: #000;
}
.cover-text.is-engine {
  color: #fff;
}
</style>
