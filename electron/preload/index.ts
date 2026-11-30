import { ipcRenderer, contextBridge } from 'electron'

// --------- Expose some API to the Renderer process ---------
contextBridge.exposeInMainWorld('ipcRenderer', {
  on(...args: Parameters<typeof ipcRenderer.on>) {
    const [channel, listener] = args
    return ipcRenderer.on(channel, (event, ...args) => listener(event, ...args))
  },
  off(...args: Parameters<typeof ipcRenderer.off>) {
    const [channel, ...omit] = args
    return ipcRenderer.off(channel, ...omit)
  },
  send(...args: Parameters<typeof ipcRenderer.send>) {
    const [channel, ...omit] = args
    return ipcRenderer.send(channel, ...omit)
  },
  invoke(...args: Parameters<typeof ipcRenderer.invoke>) {
    const [channel, ...omit] = args
    return ipcRenderer.invoke(channel, ...omit)
  },

  // You can expose other APTs you need here.
  // ...
})

contextBridge.exposeInMainWorld('steam', {
  launch: (id: string) => {
    ipcRenderer.send('steam:launch', id)
  },
})

contextBridge.exposeInMainWorld('win', {
  close: (force = false) => {
    ipcRenderer.send('win:close', force)
  },
  min: () => {
    ipcRenderer.send('win:min')
  },
  tray: () => {
    ipcRenderer.send('win:tray')
  },
  max: () => {
    ipcRenderer.send('win:max')
  },
  relaunch: () => {
    ipcRenderer.send('win:relaunch')
  },
})

contextBridge.exposeInMainWorld('axios', {
  post: async (url: string, body: any, config?: any) => {
    return await ipcRenderer.invoke('axios:post', url, body, config)
  },
  get: async (url: string, config?: any) => {
    return await ipcRenderer.invoke('axios:get', url, config)
  },
})

contextBridge.exposeInMainWorld('electron', {
  openExtLink: (url: string) => {
    ipcRenderer.send('elec:openExtLink', url)
  },
})

contextBridge.exposeInMainWorld('fs', {
  setupList: (car: string, track: string) => {
    return ipcRenderer.invoke('fs:setupList', car, track)
  },
  setupFile: (
    car: string,
    track: string,
    fileName: string,
    writeVal: string,
    overwrite = false,
  ) => {
    return ipcRenderer.invoke(
      'fs:setupFile',
      car,
      track,
      fileName,
      writeVal,
      overwrite,
    )
  },
  presetList: (exePath: string) => {
    return ipcRenderer.invoke('fs:presetList', exePath)
  },
  presetFile: (exePath: string, presetName: string, writeVal: string) => {
    return ipcRenderer.invoke('fs:presetFile', exePath, presetName, writeVal)
  },
  bopJsonFile: (exePath: string, writeVal: string, overwrite: boolean) => {
    return ipcRenderer.invoke('fs:bopJsonFile', exePath, writeVal, overwrite)
  },
  saveUserDataFile: (
    relativePath: string,
    data: string | ArrayBuffer | Uint8Array,
  ) => {
    return ipcRenderer.invoke('fs:saveUserDataFile', relativePath, data)
  },
  clearUserDataDirectory: (relativeDir: string) => {
    return ipcRenderer.invoke('fs:clearUserDataDirectory', relativeDir)
  },
  saveFileToPath: (
    pathToFile: string,
    data: string | ArrayBuffer | Uint8Array,
  ) => {
    return ipcRenderer.invoke('fs:saveFileToPath', pathToFile, data)
  },
})

contextBridge.exposeInMainWorld('shell', {
  openDirectory: (directoryPath: string) => {
    return ipcRenderer.invoke('shell:openDirectory', directoryPath)
  },
})

contextBridge.exposeInMainWorld('accConnector', {
  setServers: (servers: Array<{ name: string; hostname: string; port: number }>) => {
    return ipcRenderer.invoke('accConnector:setServers', servers)
  },
  getStatus: () => {
    return ipcRenderer.invoke('accConnector:getStatus')
  },
  installHook: () => {
    return ipcRenderer.invoke('accConnector:installHook')
  },
  removeHook: () => {
    return ipcRenderer.invoke('accConnector:removeHook')
  },
  discoverAccPath: () => {
    return ipcRenderer.invoke('accConnector:discoverAccPath')
  },
  selectAccPath: () => {
    return ipcRenderer.invoke('accConnector:selectAccPath')
  },
  onStatus: (callback: (status: any) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, status: any) => {
      callback(status)
    }
    ipcRenderer.on('accConnector:status', listener)
    return () => {
      ipcRenderer.off('accConnector:status', listener)
    }
  },
})

// 自定义 AI 提供商（BYOK）：请求在主进程发起，增量内容通过事件推回渲染进程
contextBridge.exposeInMainWorld('aiStream', {
  start: (payload: any) => {
    return ipcRenderer.invoke('ai:stream:start', payload)
  },
  abort: (id: string) => {
    ipcRenderer.send('ai:stream:abort', id)
  },
  onEvent: (callback: (data: any) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, data: any) => {
      callback(data)
    }
    ipcRenderer.on('ai:stream:event', listener)
    return () => {
      ipcRenderer.off('ai:stream:event', listener)
    }
  },
})

contextBridge.exposeInMainWorld('brotli', {
  compress: (input: string) => {
    return ipcRenderer.invoke('brotli:compress', input)
  },
  decompress: (input: string) => {
    return ipcRenderer.invoke('brotli:decompress', input)
  },
})

contextBridge.exposeInMainWorld('dialog', {
  show: async options => {
    return await ipcRenderer.invoke('dialog:show', options)
  },
  showAndCopy: async options => {
    return await ipcRenderer.invoke('dialog:showAndCopy', options)
  },
})

contextBridge.exposeInMainWorld('img', {
  base64ToImg: async (base64Str: string) => {
    return await ipcRenderer.invoke('img:base64ToImg', base64Str)
  },
  getBgBase64: () => {
    return ipcRenderer.invoke('img:getBgBase64')
  },
})

contextBridge.exposeInMainWorld('os', {
  platform: () => {
    return ipcRenderer.invoke('os:platform')
  },
})

// 桌面遥测窗（Overlay）：见 electron/main/overlay.ts
// 主窗口与覆盖层窗口共用这份 preload，用载荷里的 scope 字段区分两种形态。
contextBridge.exposeInMainWorld('overlay', {
  getState: () => {
    return ipcRenderer.invoke('overlay:getState')
  },
  getDisplays: () => {
    return ipcRenderer.invoke('overlay:getDisplays')
  },
  addItem: (payload: {
    widget: string
    displayId?: number
    baseWidth?: number
    baseHeight?: number
    props?: Record<string, unknown>
  }) => {
    return ipcRenderer.invoke('overlay:addItem', payload)
  },
  removeItem: (id: string) => {
    return ipcRenderer.invoke('overlay:removeItem', id)
  },
  updateItems: (
    patches: Array<{ id: string; patch: Record<string, unknown> }>,
  ) => {
    return ipcRenderer.invoke('overlay:updateItems', patches)
  },
  setEnabled: (enabled: boolean) => {
    return ipcRenderer.invoke('overlay:setEnabled', enabled)
  },
  /** 游戏暂停 / 无数据时是否隐藏全部遥测窗（默认开启） */
  setHideWhenPaused: (hide: boolean) => {
    return ipcRenderer.invoke('overlay:setHideWhenPaused', hide)
  },

  /** 常显模式：所有遥测窗渲染成"黑底 + 黄描边 + 组件名"占位样式（默认关闭） */
  setDisplacement: (on: boolean) => {
    return ipcRenderer.invoke('overlay:setDisplacement', on)
  },

  /** 遥测窗流畅度（0.3~1.0）：越高采样/更新越快，可能影响游戏帧率 */
  setSmoothness: (value: number) => {
    return ipcRenderer.invoke('overlay:setSmoothness', value)
  },
  setAllLocked: (locked: boolean) => {
    return ipcRenderer.invoke('overlay:setAllLocked', locked)
  },
  clear: () => {
    return ipcRenderer.invoke('overlay:clear')
  },
  // 拖动 / 缩放期间告知主进程保持可交互（false = 该覆盖层窗口完全穿透）
  setBusy: (busy: boolean) => {
    ipcRenderer.send('overlay:setBusy', busy)
  },
  // 主进程的光标命中检测结果：activeId 为光标压住的未锁定组件
  onHover: (callback: (hover: { activeId: string | null; hintId: string | null }) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, hover: any) => {
      callback(hover)
    }
    ipcRenderer.on('overlay:hover', listener)
    return () => {
      ipcRenderer.off('overlay:hover', listener)
    }
  },
  // ACC 遥测数据流，见 electron/main/telemetry.ts：
  // `telemetry:data` 只带变了的字段（增量，~30Hz），排行榜走独立的 `telemetry:leaderboard`；
  // 订阅好之后调一次 requestTelemetrySync() 拿全量，此后只收增量
  onTelemetry: (callback: (data: any) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, data: any) => {
      callback(data)
    }
    ipcRenderer.on('telemetry:data', listener)
    return () => {
      ipcRenderer.off('telemetry:data', listener)
    }
  },
  onLeaderboard: (callback: (rows: any[]) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, rows: any[]) => {
      callback(rows)
    }
    ipcRenderer.on('telemetry:leaderboard', listener)
    return () => {
      ipcRenderer.off('telemetry:leaderboard', listener)
    }
  },
  requestTelemetrySync: () => {
    ipcRenderer.send('telemetry:sync')
  },
  onState: (callback: (state: any) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: any) => {
      callback(state)
    }
    ipcRenderer.on('overlay:state', listener)
    return () => {
      ipcRenderer.off('overlay:state', listener)
    }
  },
  onRender: (callback: (payload: any) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, payload: any) => {
      callback(payload)
    }
    ipcRenderer.on('overlay:render', listener)
    return () => {
      ipcRenderer.off('overlay:render', listener)
    }
  },
})

// --------- Preload scripts loading ---------
function domReady(
  condition: DocumentReadyState[] = ['complete', 'interactive'],
) {
  return new Promise(resolve => {
    if (condition.includes(document.readyState)) {
      resolve(true)
    } else {
      document.addEventListener('readystatechange', () => {
        if (condition.includes(document.readyState)) {
          resolve(true)
        }
      })
    }
  })
}

const safeDOM = {
  append(parent: HTMLElement, child: HTMLElement) {
    if (!Array.from(parent.children).find(e => e === child)) {
      return parent.appendChild(child)
    }
  },
  remove(parent: HTMLElement, child: HTMLElement) {
    if (Array.from(parent.children).find(e => e === child)) {
      return parent.removeChild(child)
    }
  },
}

/**
 * https://tobiasahlin.com/spinkit
 * https://connoratherton.com/loaders
 * https://projects.lukehaas.me/css-loaders
 * https://matejkustec.github.io/SpinThatShit
 */
function useLoading() {
  const styleContent = `
    .logo {
      width: 80px;
      height: 80px;
      filter: drop-shadow(0 0 1rem crimson);
    }
    .app-loading-wrap {
      position: fixed;
      color: #eee;
      top: 0;
      left: 0;
      width: 100vw;
      height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #222;
      z-index: 9999;
      transition: all 1s ease;
    }
    .inner-wrapper {
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
    }
    .below-text {
      text-align: center;
      font-weight: bold;
    }
    .append-text {
      text-align: center;
      opacity: 0.6;
    }
  `
  const oStyle = document.createElement('style')
  const oDiv = document.createElement('div')
  oStyle.id = 'app-loading-style'
  oStyle.innerHTML = styleContent
  oDiv.className = 'app-loading-wrap'
  oDiv.innerHTML = `<div class="inner-wrapper">
    <img class="logo" src="../../build/icon.ico" />
    <div style="margin-top: 1rem; font-size: 22px">
      <div class="below-text" style="font-family: sans-serif;">争锋小助手</span>
      <div class="append-text" style="font-family: sans-serif;"> Competizione Companion</span>
    </div>
    <div class="append-text" style="font-size: 14px; margin-top: 0.5rem; font-family: sans-serif;">by horacehuang17</div>
      <div class="append-text" style="font-size: 14px; font-family: sans-serif;"> Sponsored by PXN</span>
  </div>`

  const hideDom = () => {
    oDiv.style.opacity = '0'
    oDiv.style.filter = 'blur(20px)'
  }

  return {
    appendLoading() {
      safeDOM.append(document.head, oStyle)
      safeDOM.append(document.body, oDiv)
    },
    removeLoading() {
      hideDom()

      setTimeout(() => {
        safeDOM.remove(document.head, oStyle)
        safeDOM.remove(document.body, oDiv)
      }, 1000)
    },
  }
}

// ----------------------------------------------------------------------

// 覆盖层窗口是透明的，而这里的启动画面是 #222 实底，会让整块屏幕变黑，跳过它
const isOverlayWindow = /^#\/overlay(\?|$)/.test(window.location.hash)

if (!isOverlayWindow) {
  const { appendLoading, removeLoading } = useLoading()
  domReady().then(appendLoading)

  window.onmessage = ev => {
    ev.data.payload === 'removeLoading' && setTimeout(removeLoading, 500)
  }

  setTimeout(removeLoading, 4999)
}
