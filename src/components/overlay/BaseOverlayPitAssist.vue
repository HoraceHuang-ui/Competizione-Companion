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
const show = computed(
  () =>
    !!box.value &&
    !!me.value &&
    me.value.carLocation === 2 &&
    // 停好车开始驶出后直接隐藏（用户要求：不必等越过出口白线）
    !(pa.value?.leftBox ?? false),
)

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

/**
 * 车位框在**画面里的旋转角**（度）：车位朝向 dir 与车头朝向 heading 的夹角。
 * ⚠️ dir 与 heading 都来自"位置"（同一套世界坐标），所以夹角可信；
 *    广播的 yaw 与位置不是同一套约定，不要用（实测差 99°）。
 * MIRROR 是坐标系手性开关：若进站时看到车位旋转方向反了，把它改成 true。
 */
const boxAngleDeg = computed(() => {
  if (!dir.value || !heading.value) return 0
  const a = Math.atan2(dir.value.y, dir.value.x) - Math.atan2(heading.value.y, heading.value.x)
  return ((MIRROR ? -a : a) * 180) / Math.PI
})

const boxStyle = computed(() => {
  const l = local.value
  if (!l) return { display: 'none' }
  // 以 pad 中心（= 车的位置）为基准的像素偏移
  const x = l.v * scale.value
  const y = -l.u * scale.value
  const w = BOX_WID_M * scale.value
  const h = BOX_LEN_M * scale.value
  return {
    left: '50%',
    top: '50%',
    width: w + 'px',
    height: h + 'px',
    marginLeft: x + 'px',
    marginTop: y + 'px',
    transform: `translate(-50%, -50%) rotate(${boxAngleDeg.value.toFixed(1)}deg)`,
  }
})

/**
 * 车位**左右边界的延长线**：从车位框里独立出来，所以**一进维修区就能看到**（不再受 11m 视野限制）。
 * 几何：以 pad 中心为原点，车位中心 (v, -u)·scale；车位"右"方向 = CSS rotate 顺时针下的 (cosθ, sinθ)。
 */
const edgeLines = computed(() => {
  const l = local.value
  // 没有车位位置就没法画（方向还没学出来时**也要画**：退化成"与车头平行"，见下面）
  if (!l) return []
  // boxAngleDeg 在 dir 未知时就是 0，即"线与我平行"，正好当兜底
  const th = (boxAngleDeg.value * Math.PI) / 180
  /** 线方向（屏幕坐标，y 向下）：竖直元素绕 θ 顺时针旋转后的长轴方向 */
  const dx = Math.sin(th)
  const dy = -Math.cos(th)
  /** 线的"右"方向（用来把两条边界线分开 ±半车宽） */
  const rx = Math.cos(th)
  const ry = Math.sin(th)
  const halfW = (BOX_WID_M / 2) * scale.value
  const cx = l.v * scale.value
  const cy = -l.u * scale.value
  // ⚠️ 必须足够长：这两条是"无限长直线"的一段，短了会整段落在视野外被 .pa-pad 裁掉
  const len = Math.max(4000, Math.max(props.item.baseWidth || 1, props.item.baseHeight || 1) * 10)
  const out: Array<{ key: string; x: number; y: number; deg: number; len: number }> = []
  for (const s of [-1, 1]) {
    /** 这条边界线上的一点：车位中心 ± 半车宽 */
    const ax = cx + s * rx * halfW
    const ay = cy + s * ry * halfW
    // ⚠️ 把"画出来的那一段"挪到**离我最近的那一点**上（原来是围绕车位中心画的）：
    //    车位在几百米外时，围绕车位画的那一段会整体落在视野之外 → 看起来就是"线没显示"。
    const t = ax * dx + ay * dy
    out.push({ key: s < 0 ? 'left' : 'right', x: ax - t * dx, y: ay - t * dy, deg: (th * 180) / Math.PI, len })
  }
  return out
})

/** 进站时速（跨进维修区入口白线那一刻的瞬时速度，km/h） */
const entrySpeed = computed(() => pa.value?.pitEntrySpeedKmh ?? null)
const entrySpeedText = computed(() =>
  entrySpeed.value == null ? '--' : entrySpeed.value.toFixed(1) + ' km/h',
)
/** 用户判据：≤50 绿、>50 红；没记录到用中性灰 */
const entrySpeedClass = computed(() => {
  const v = entrySpeed.value
  if (v == null) return 'is-none'
  return v <= 50 ? 'is-ok' : 'is-bad'
})
</script>

<template>
  <!-- 背景层由基座负责：rgba(0,0,0, item.opacity) —— 管理面板里那个「背景不透明度」滑杆调的就是它。
       不在维修区时 :background="show" 让黑底也不画，内容层同时 v-if 掉（同「判罚」组件的做法）。 -->
  <BaseOverlayTemplate v-bind="$attrs" :item="item" :background="show">
    <div v-if="show" class="pa-root">
      <!-- 俯视图：**车固定居中朝上**；车位框（含左右边界白色延长线）按 位移+旋转 画 -->
      <div class="pa-pad">
        <div class="pa-ring"></div>
        <div v-if="near" class="pa-box" :style="boxStyle">
          <!-- 进站引导带（车位框的子元素，跟随框旋转）："下方" = 车驶来的一侧（−dir）。
               框高正好 5m（BOX_LEN_M），所以每条 height:100% = 5m，top:100/200/300% = 框边下方 0/5/10m 起。
               由近到远：红（贴框，宽 3 倍车位）→ 黄（宽 2 倍）→ 绿（宽 1 倍），各 5m。 -->
          <div class="pa-zone is-red"></div>
          <div class="pa-zone is-yellow"></div>
          <div class="pa-zone is-green"></div>
        </div>
        <!-- 车位左右边界的延长线：独立元素，一进维修区就显示 -->
        <span
          v-for="line in edgeLines"
          :key="line.key"
          class="edge"
          :style="{
            left: '50%',
            top: '50%',
            marginLeft: line.x + 'px',
            marginTop: line.y + 'px',
            height: line.len + 'px',
            transform: `translate(-50%, -50%) rotate(${line.deg.toFixed(1)}deg)`,
          }"
        ></span>
        <div class="pa-car"></div>
      </div>
      <!-- 底部：剩余距离 + 进站时速（不加粗；≤50 绿、>50 红） -->
      <div class="pa-bottom">
        <div class="pa-dist">{{ distText }}</div>
        <div class="pa-speed" :class="entrySpeedClass">{{ entrySpeedText }}</div>
      </div>
    </div>
  </BaseOverlayTemplate>
</template>

<style scoped>
.pa-root {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.pa-pad {
  position: relative;
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
  /* 延长线会画到视野外，这里裁掉，免得盖到底部文字上 */
  overflow: hidden;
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
/* 进站引导带：挂在车位框下方（框局部坐标的"下" = 车驶来的一侧），跟随框一起旋转。
   宽度按车位宽的倍数（红 3 倍 / 黄 2 倍 / 绿 1 倍），长度各 5m（= 框高，见模板注释）。 */
/* 三个缓冲区（红/黄/绿）宽度统一 100%：与车位同宽，不再做成梯形 */
.pa-zone {
  position: absolute;
  left: 50%;
  height: 100%;
  transform: translateX(-50%);
  box-sizing: border-box;
}
.pa-zone.is-red {
  top: 100%;
  width: 100%;
  background: rgba(239, 68, 68, 0.32);
  box-shadow: inset 0 0 0 1px rgba(239, 68, 68, 0.55);
}
.pa-zone.is-yellow {
  top: 200%;
  width: 100%;
  background: rgba(250, 204, 21, 0.32);
  box-shadow: inset 0 0 0 1px rgba(250, 204, 21, 0.55);
}
.pa-zone.is-green {
  top: 300%;
  width: 100%;
  background: rgba(34, 197, 94, 0.32);
  box-shadow: inset 0 0 0 1px rgba(34, 197, 94, 0.55);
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
/* 底部：剩余距离 + 进站时速（这一块贴组件最下方） */
.pa-bottom {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1px;
  padding-bottom: 2px;
}
.pa-dist {
  font-size: 15px;
  font-weight: 600;
  color: rgba(250, 204, 21, 0.98);
  font-variant-numeric: tabular-nums;
}
/* 进站时速：**不加粗** */
.pa-speed {
  font-size: 13px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
}
.pa-speed.is-ok { color: #22c55e; }
.pa-speed.is-bad { color: #ef4444; }
.pa-speed.is-none { color: rgba(203, 213, 225, 0.75); }

/* 车位左右边界的延长线（独立元素，不再挂在车位框上） */
.edge {
  position: absolute;
  width: 2px;
  /* 用户要求：两条边界延长线用**灰色** */
  background: rgba(203, 213, 225, 0.92);
  box-shadow: 0 0 6px rgba(203, 213, 225, 0.5);
  pointer-events: none;
}

.pa-dist {
  font-size: 24px;
  font-weight: 800;
  color: rgba(250, 204, 21, 0.98);
  font-variant-numeric: tabular-nums;
}
</style>
