<script setup lang="ts">
/**
 * 旗语：把当前所有在亮的旗子并排画出来（圆角正方形 + 发光，参考转速灯的灯珠做法）。
 *   · 不画黑底（:background="false"）→ 背景透明度设置对这个组件没有视觉效果（用户要求"不支持调整透明度"）
 *   · 无旗时整块不渲染
 *   · 黄旗：中央黑字 S1/S2/S3；无赛段信息就不写字
 *   · 黑旗：黑底 + 2px 灰描边；白旗：纯白；格子旗：黑白格
 *   · 橙旗：黑底 + 橙描边 + 正中一个发光橙圆
 *   · 判罚旗（flag=6）不展示
 */
import { computed } from 'vue'
import BaseOverlayTemplate from './BaseOverlayTemplate.vue'
import type { OverlayItem } from '@/overlay/types'
import { useTelemetry } from '@/overlay/telemetry'
import { flagChips } from '@/overlay/flags'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ item: OverlayItem }>()

const tm = useTelemetry()

/** 当前要显示的旗子（无旗为空数组 → 整块不渲染） */
const chips = computed(() =>
  tm.active
    ? flagChips({
        flag: tm.flag,
        globalYellow: tm.globalYellow,
        globalYellow1: tm.globalYellow1,
        globalYellow2: tm.globalYellow2,
        globalYellow3: tm.globalYellow3,
        globalWhite: tm.globalWhite,
        globalGreen: tm.globalGreen,
        globalChequered: tm.globalChequered,
        globalRed: tm.globalRed,
      })
    : [],
)
</script>

<template>
  <BaseOverlayTemplate v-bind="$attrs" :item="item" :background="false">
    <div v-if="chips.length > 0" class="flags">
      <div
        v-for="(chip, i) in chips"
        :key="i"
        class="flag"
        :class="'is-' + chip.kind"
      >
        <span v-if="chip.kind === 'yellow' && chip.sector" class="sector">S{{ chip.sector }}</span>
        <span v-if="chip.kind === 'orange'" class="dot"></span>
      </div>
    </div>
  </BaseOverlayTemplate>
</template>

<style scoped>
/* 旗子整体居中于组件框中央（无黑底，所以框大一点也看不出来） */
.flags {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 5px;
}

/* 单面旗：圆角正方形 + 发光（做法参考转速灯灯珠） */
.flag {
  position: relative;
  width: 26px;
  height: 26px;
  border-radius: 6px;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  justify-content: center;
  flex: none;
}

/* 红旗 */
.flag.is-red {
  background: #ef4444;
  box-shadow: 0 0 8px 2px rgba(239, 68, 68, 0.75);
}

/* 黑旗：黑底 + 2px 灰描边 */
.flag.is-black {
  background: #111827;
  border: 2px solid #9ca3af;
  box-shadow: 0 0 8px 2px rgba(156, 163, 175, 0.5);
}

/* 橙旗：黑底 + 橙描边 + 正中发光橙圆 */
.flag.is-orange {
  background: #000;
  border: 2px solid #f97316;
  box-shadow: 0 0 8px 2px rgba(249, 115, 22, 0.55);
}
.flag.is-orange .dot {
  width: 11px;
  height: 11px;
  border-radius: 999px;
  background: #f97316;
  box-shadow: 0 0 8px 2px rgba(249, 115, 22, 0.95);
}

/* 黄旗 + 中央黑字赛段 */
.flag.is-yellow {
  background: #facc15;
  box-shadow: 0 0 8px 2px rgba(250, 204, 21, 0.8);
}
.flag.is-yellow .sector {
  color: #000;
  font-size: 11px;
  font-weight: 800;
  line-height: 1;
  letter-spacing: -0.02em;
}

/* 白旗 */
.flag.is-white {
  background: #fff;
  box-shadow: 0 0 8px 2px rgba(255, 255, 255, 0.8);
}

/* 蓝旗 */
.flag.is-blue {
  background: #3b82f6;
  box-shadow: 0 0 8px 2px rgba(59, 130, 246, 0.8);
}

/* 绿旗 */
.flag.is-green {
  background: #22c55e;
  box-shadow: 0 0 8px 2px rgba(34, 197, 94, 0.8);
}

/* 格子旗：黑白格 */
.flag.is-chequered {
  background-color: #fff;
  background-image:
    linear-gradient(45deg, #111 25%, transparent 25%, transparent 75%, #111 75%),
    linear-gradient(45deg, #111 25%, transparent 25%, transparent 75%, #111 75%);
  background-size: 13px 13px;
  background-position: 0 0, 6.5px 6.5px;
  overflow: hidden;
  box-shadow: 0 0 8px 2px rgba(255, 255, 255, 0.6);
}
</style>
