<script setup lang="ts">
/**
 * 停车辅助（Pit Assist）
 *   · 只在维修区（carLocation == 2 = Pitlane）显示；其它时候整块不渲染（连背景也不画）
 *   · 车位在视野内（VIEW_RANGE_M 以内）→ 俯视图：**车固定朝上**，车位按"位移 + 旋转"画
 *   · 车位在视野外 → 距离数字 + 指向车位的箭头
 * 数据来自主进程 pit-assist 模块（经遥测快照透传）：box=车位坐标、heading=车头朝向、dir=车位朝向。
 */
import { computed } from 'vue'
import BaseOverlayTemplate from './BaseOverlayTemplate.vue'
import type { OverlayItem } from '@/overlay/types'
import { useTelemetry } from '@/overlay/telemetry'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ item: OverlayItem }>()

const tm = useTelemetry()

/** 俯视图视野半径（米）：车位超出这个距离就只显示距离 + 箭头 */
const VIEW_RANGE_M = 11
/** ⚠️ 手性开关：如果进站时看到车位旋转方向反了，把这里改成 true（一行即可，不用改别处） */
const MIRROR = false
/** 车位框尺寸（米）——ACC 不提供，用常量；以后可做成设置项 */
const BOX_LEN_M = 5.0
const BOX_WID_M = 2.4

const pa = computed(() => tm.pitAssist)
const me = computed(() => pa.value?.last ?? null)
const box = computed(() => pa.value?.box ?? null)
const heading = computed(() => pa.value?.heading ?? null)
const dir = computed(() => pa.value?.dir ?? null)

/** 只在维修区 + 车位已知 + 自身位置已知时显示 */
const show = computed(() => !!box.value && !!me.value && me.value.carLocation === 2)

/** 世界位移（车位相对我） */
const delta = computed(() => {
  if (!box.value || !me.value) return null
  return { x: box.value.x - me.value.x, y: box.value.y - me.value.y }
})

const distM = computed(() => {
  const d = delta.value
  return d ? Math.sqrt(d.x * d.x + d.y * d.y) : null
})
const distText = computed(() => (distM.value == null ? '--' : distM.value.toFixed(1) + ' m'))
// ⚠️ 必须同时"距离够近"**且**"朝向已知"：俯视图要把车位放到车的方位上，没有朝向就只能画出一辆孤零零的车
const near = computed(
  () => distM.value != null && distM.value <= VIEW_RANGE_M && heading.value != null,
)

/**
 * 世界 → 车体坐标：u = 前向分量、v = 侧向分量。
 * 用的是**运动推出来的 heading**（不是广播 yaw —— 实测 yaw 与位置不是同一套坐标约定）。
 * 侧向分量的正负号由 MIRROR 决定（坐标系手性无法从数据推断，故留开关）。
 */
const local = computed(() => {
  const d = delta.value
  const h = heading.value
  if (!d || !h) return null
  const u = d.x * h.x + d.y * h.y
  const v = MIRROR ? h.x * d.y - h.y * d.x : h.y * d.x - h.x * d.y
  return { u, v }
})

/** 像素/米：让 VIEW_RANGE_M 正好落在方框边缘 */
const scale = computed(() => {
  const half = Math.max(60, Math.min(props.item.baseWidth, props.item.baseHeight) / 2 - 10)
  return half / VIEW_RANGE_M
})

const boxStyle = computed(() => {
  const l = local.value
  if (!l) return { display: 'none' }
  const cx = 50 + (l.v * scale.value * 100) / (props.item.baseWidth || 1)
  const cy = 50 - (l.u * scale.value * 100) / (props.item.baseHeight || 1)
  const w = BOX_WID_M * scale.value
  const h = BOX_LEN_M * scale.value
  // 车位朝向：相对车头（dir 与 heading 都来自位置，同一套约定，夹角可信）
  let angle = 0
  if (dir.value && heading.value) {
    const a = Math.atan2(dir.value.y, dir.value.x) - Math.atan2(heading.value.y, heading.value.x)
    angle = ((MIRROR ? -a : a) * 180) / Math.PI
  }
  return {
    left: cx + '%',
    top: cy + '%',
    width: w + 'px',
    height: h + 'px',
    transform: `translate(-50%, -50%) rotate(${angle.toFixed(1)}deg)`,
  }
})

const arrowStyle = computed(() => {
  const l = local.value
  if (!l) return { display: 'none' }
  const deg = (Math.atan2(l.v, l.u) * 180) / Math.PI
  return { transform: `rotate(${(-deg).toFixed(1)}deg)` }
})
</script>

<template>
  <!-- 背景层由基座负责：rgba(0,0,0, item.opacity) —— 管理面板里那个「背景不透明度」滑杆调的就是它。
       不在维修区时 :background="show" 让黑底也不画，内容层同时 v-if 掉（同「判罚」组件的做法）。 -->
  <BaseOverlayTemplate v-bind="$attrs" :item="item" :background="show">
    <div v-if="show" class="pa-root">
      <!-- 车位在视野内：俯视图（车固定朝上，车位按位移 + 旋转画） -->
      <div v-if="near" class="pa-pad">
        <div class="pa-ring"></div>
        <div class="pa-box" :style="boxStyle"></div>
        <div class="pa-car"></div>
      </div>
      <!-- 车位在视野外：距离 + 指向车位的箭头 -->
      <div v-else class="pa-far">
        <div class="pa-arrow" :style="arrowStyle"></div>
        <div class="pa-dist">{{ distText }}</div>
      </div>
    </div>
  </BaseOverlayTemplate>
</template>

<style scoped>
.pa-root {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}
.pa-pad {
  position: relative;
  width: min(100%, 100%);
  height: 100%;
}
/* 5m 参考圈 */
.pa-ring {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 62px;
  height: 62px;
  margin: -31px 0 0 -31px;
  border-radius: 999px;
  border: 1px dashed rgba(203, 213, 225, 0.35);
}
/* 车位框：正向由 style 里的 rotate 决定（长边沿维修区通道） */
.pa-box {
  position: absolute;
  border: 2px solid rgba(250, 204, 21, 0.95);
  border-radius: 4px;
  background: rgba(250, 204, 21, 0.14);
  box-shadow: 0 0 8px rgba(250, 204, 21, 0.35);
}
/* 车：固定在正中、朝上 */
.pa-car {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 18px;
  height: 37px;
  margin: -18px 0 0 -9px;
  border-radius: 6px;
  background: rgba(59, 130, 246, 0.9);
  box-shadow: 0 0 8px rgba(59, 130, 246, 0.55);
}
.pa-car::after {
  content: '';
  position: absolute;
  left: 50%;
  top: -5px;
  width: 0;
  height: 0;
  margin-left: -5px;
  border-left: 5px solid transparent;
  border-right: 5px solid transparent;
  border-bottom: 6px solid rgba(59, 130, 246, 0.95);
}
.pa-far {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}
.pa-arrow {
  width: 0;
  height: 0;
  border-left: 11px solid transparent;
  border-right: 11px solid transparent;
  border-bottom: 20px solid rgba(250, 204, 21, 0.95);
  transform-origin: 50% 60%;
}
.pa-dist {
  font-size: 24px;
  font-weight: 800;
  color: rgba(250, 204, 21, 0.98);
  font-variant-numeric: tabular-nums;
}
</style>
