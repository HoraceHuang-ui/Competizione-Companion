import type { InjectionKey, Ref } from 'vue'
import type { OverlayItem } from './types'

/**
 * 覆盖层宿主（OverlayApp）把「本显示器的全部组件实例」provide 下来。
 * 用途：「挡位」组件要读「转速灯」实例上按车配置的红线（item.props.redlineByCar），
 * 而组件 props 只会拿到自己的那条实例；管理面板预览没有宿主，inject 得到 null，
 * 组件会退回默认红线 8000。
 */
export const OVERLAY_ITEMS_KEY: InjectionKey<Ref<OverlayItem[]>> = Symbol('cc-overlay-items')
