/// <reference types="vite/client" />

declare module '*.vue' {
  import type { DefineComponent } from 'vue'
  const component: DefineComponent<{}, {}, any>
  export default component
}

declare module '@/utils/carData' {
  const value: any
  export default value
}

interface Window {
  // expose in the `electron/preload/index.ts`
  ipcRenderer: import('electron').IpcRenderer
  // 主进程转发请求（无 CORS 限制），见 electron/main/index.ts 的 axios:post / axios:get
  axios: {
    post: (url: string, body: any, config?: any) => Promise<any>
    get: (url: string, config?: any) => Promise<any>
  }
  fs?: {
    setupList: (car: string, track: string) => Promise<any>
    setupFile: (
      car: string,
      track: string,
      fileName: string,
      writeVal: string,
      overwrite?: boolean,
    ) => Promise<any>
    presetList: (exePath: string) => Promise<any>
    presetFile: (
      exePath: string,
      presetName: string,
      writeVal: string,
    ) => Promise<any>
    bopJsonFile: (
      exePath: string,
      writeVal: string,
      overwrite: boolean,
    ) => Promise<any>
    saveUserDataFile: (
      relativePath: string,
      data: string | ArrayBuffer | Uint8Array,
    ) => Promise<any>
    clearUserDataDirectory: (relativeDir: string) => Promise<any>
    saveFileToPath: (
      pathToFile: string,
      data: string | ArrayBuffer | Uint8Array,
    ) => Promise<any>
  }
  shell?: {
    openDirectory: (directoryPath: string) => Promise<any>
  }
  // 自定义 AI 提供商（BYOK），见 electron/preload/index.ts
  aiStream?: {
    start: (payload: {
      id: string
      apiType: 'chatCompletions' | 'responses' | 'anthropic'
      baseUrl: string
      apiKey: string
      model: string
      messages: Array<{ role: string; content: string }>
      maxTokens?: number
    }) => Promise<{ ok: boolean; canceled?: boolean; error?: string }>
    abort: (id: string) => void
    onEvent: (
      callback: (data: {
        id: string
        type: 'content' | 'reasoning' | 'usage'
        value: string | number
      }) => void,
    ) => () => void
  }
  dialog?: {
    show: (options: any) => Promise<string[]>
    showAndCopy: (options: any) => Promise<string>
  }
  accConnector?: {
    setServers: (
      servers: Array<{ name: string; hostname: string; port: number }>,
    ) => Promise<void>
    getStatus: () => Promise<{
      supported: boolean
      dllAvailable: boolean
      accPath: string | null
      accPathValid: boolean
      hookInstalled: boolean
      hookMatches: boolean
      hookConflict: boolean
      accRunning: boolean
      hookActive: boolean
      pipeRunning: boolean
      version: string
    }>
    installHook: () => Promise<any>
    removeHook: () => Promise<any>
    discoverAccPath: () => Promise<{ path: string | null }>
    selectAccPath: () => Promise<any>
    onStatus: (callback: (status: any) => void) => () => void
  }
  // 遥测窗（Overlays），见 electron/main/overlay.ts 与 electron/preload/index.ts
  overlay?: {
    getState: () => Promise<
      | {
          scope: 'main'
          enabled: boolean
          /** 游戏暂停/无数据时是否隐藏全部遥测窗（默认开启） */
          hideWhenPaused: boolean
          /** 常显模式（默认关闭） */
          displacement: boolean
          /** 当前是否判定为"游戏暂停/无数据" */
          paused: boolean
          items: import('./overlay/types').OverlayItem[]
          displays: import('./overlay/types').OverlayDisplayInfo[]
        }
      | {
          scope: 'overlay'
          displayId: number
          displayWidth: number
          displayHeight: number
          enabled: boolean
          /** 常显模式：组件渲染成占位样式 */
          displacement: boolean
          items: import('./overlay/types').OverlayItem[]
        }
    >
    getDisplays: () => Promise<import('./overlay/types').OverlayDisplayInfo[]>
    addItem: (payload: {
      widget: string
      displayId?: number
      baseWidth?: number
      baseHeight?: number
      /** 初始不透明度（0..1）；被强制设置的组件（全屏刹车）会按自己的范围夹取 */
      opacity?: number
      props?: Record<string, unknown>
    }) => Promise<any>
    removeItem: (id: string) => Promise<any>
    updateItems: (
      patches: Array<{ id: string; patch: Record<string, unknown> }>,
    ) => Promise<any>
    setEnabled: (enabled: boolean) => Promise<any>
    /** 游戏暂停 / 无数据时是否隐藏全部遥测窗（默认开启） */
    setHideWhenPaused: (hide: boolean) => Promise<any>
    /** 常显模式：所有遥测窗渲染成"黑底 + 黄描边 + 组件名"占位样式（默认关闭） */
    setDisplacement: (on: boolean) => Promise<any>
    /** 遥测窗流畅度（0.3~1.0）：同时缩放读取/推送/rAF 频率 */
    setSmoothness: (value: number) => Promise<{ smoothness: number }>
    setAllLocked: (locked: boolean) => Promise<any>
    clear: () => Promise<any>
    /** 拖动 / 缩放期间告知主进程保持可交互（false = 该覆盖层窗口完全穿透） */
    setBusy: (busy: boolean) => void
    /** 主进程的光标命中检测结果 */
    onHover: (
      callback: (hover: {
        activeId: string | null
        hintId: string | null
      }) => void,
    ) => () => void
    /** ACC 遥测增量（只含和上一次相比变了的字段，~30Hz），见 electron/main/telemetry.ts */
    onTelemetry: (
      callback: (data: Partial<import('./overlay/telemetry').TelemetryState>) => void,
    ) => () => void
    /** 排行榜（独立通道，主进程 0.5s 重建、内容变了才推） */
    onLeaderboard: (
      callback: (rows: import('./overlay/telemetry').TelemetryState['leaderboard']) => void,
    ) => () => void
    /** 订阅好之后请求一次全量（此后只收增量） */
    requestTelemetrySync: () => void
    onState: (callback: (payload: any) => void) => () => void
    onRender: (callback: (payload: any) => void) => () => void
  }
}
