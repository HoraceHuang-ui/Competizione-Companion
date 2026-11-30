/**
 * 拖动吸附时的"屏幕中线"指示。
 *
 * 遥测窗各自在基座（BaseOverlayTemplate）里判断是否吸附，但那条线要**贯穿整个屏幕高度**，
 * 画在组件内部会被内容层的 overflow:hidden 裁掉，所以用一个模块级的响应式开关，
 * 由覆盖层根组件（OverlayApp）在最上层画一条虚线。
 */
import { ref } from 'vue'

/** 是否显示中线指示 */
export const snapGuideOn = ref(false)
