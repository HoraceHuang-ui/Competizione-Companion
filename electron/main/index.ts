import { app, BrowserWindow, dialog, ipcMain, Menu, Tray } from 'electron'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import os from 'node:os'
import brotli from 'brotli-compress'
import axios from 'axios'
import fs, { promises as fsPromises } from 'fs'

// ---------------------------------------------------------------------------
// ⚠️ 临时：只放行下面这些前缀的日志（用户要求）。
//    · 全部恢复：把 keepAll 改成 true（数组就无所谓了）
//    · 全部静音：把数组改成 [] （keep 恒为 false）
// ---------------------------------------------------------------------------
const keepAll = false
const LOG_ALLOW_PREFIXES: string[] = [
  '[car data mark]',
  '[pitassist]',
]
if (!keepAll) {
  const keep = (args: unknown[]) =>
    args.some(
      a => typeof a === "string" && LOG_ALLOW_PREFIXES.some(x => (a as string).includes(x)),
    )
  const orig = {
    log: console.log.bind(console),
    warn: console.warn.bind(console),
    info: console.info.bind(console),
    debug: console.debug.bind(console),
    error: console.error.bind(console),
  }
  console.log = (...a: unknown[]) => {
    if (keep(a)) orig.log(...a)
  }
  console.warn = (...a: unknown[]) => {
    if (keep(a)) orig.warn(...a)
  }
  console.info = (...a: unknown[]) => {
    if (keep(a)) orig.info(...a)
  }
  console.debug = (...a: unknown[]) => {
    if (keep(a)) orig.debug(...a)
  }
  console.error = (...a: unknown[]) => {
    if (keep(a)) orig.error(...a)
  }
}
import { initAccConnector } from './accConnector'
import { initAiStream } from './ai'
import { initOverlay, shutdownOverlay, getOverlayWindows, setGamePaused, setAccRunning } from './overlay'
import { initTelemetry, stopTelemetry } from './telemetry'
import { ensureBroadcastConfig } from './acc-broadcast-config'
import { initBroadcast, stopBroadcast } from './acc-broadcast'
import { flushBrakePoints, initBrakePoints } from './brake-points'

const i18n = {
  en: {
    appName: 'Competizione Companion x PXN',
    trayTooltip: 'Competizione Companion x PXN',
    windowTitle: 'Competizione Companion x PXN',
  },
  'zh-CN': {
    appName: '争锋小助手 x PXN',
    trayTooltip: '争锋小助手 x PXN',
    windowTitle: '争锋小助手 x PXN',
  },
}

// 找不到语言时默认英文
function t(locale) {
  return i18n[locale] || i18n['en']
}

// const store = new Store({
//   defaults: {
//     w: 1200,
//     h: 700,
//     max: false,
//     tray: false,
//   },
// })

const require = createRequire(import.meta.url)
const __dirname = path.dirname(fileURLToPath(import.meta.url))

// The built directory structure
//
// ├─┬ dist-electron
// │ ├─┬ main
// │ │ └── index.js    > Electron-Main
// │ └─┬ preload
// │   └── index.mjs   > Preload-Scripts
// ├─┬ dist
// │ └── index.html    > Electron-Renderer
//
process.env.APP_ROOT = path.join(__dirname, '../..')

export const MAIN_DIST = path.join(process.env.APP_ROOT, 'dist-electron')
export const RENDERER_DIST = path.join(process.env.APP_ROOT, 'dist')
export const VITE_DEV_SERVER_URL = process.env.VITE_DEV_SERVER_URL

process.env.VITE_PUBLIC = VITE_DEV_SERVER_URL
  ? path.join(process.env.APP_ROOT, 'public')
  : RENDERER_DIST

// Disable GPU Acceleration for Windows 7
if (os.release().startsWith('6.1')) app.disableHardwareAcceleration()

// Set application name for Windows 10+ notifications
if (process.platform === 'win32') app.setAppUserModelId(app.getName())

if (!app.requestSingleInstanceLock()) {
  app.quit()
  process.exit(0)
}

let win: BrowserWindow | null = null
const preload = path.join(__dirname, '../preload/index.mjs')
const indexHtml = path.join(RENDERER_DIST, 'index.html')
let tray = null
const iconPath = path.join(process.env.VITE_PUBLIC, 'favicon.ico')

// 自定义 AI 提供商（BYOK）的流式转发：IPC 处理器在模块加载时注册一次
initAiStream()

async function createWindow() {
  const locale = app.getLocale()
  const lang = t(locale)

  win = new BrowserWindow({
    title: lang.windowTitle,
    icon: iconPath,
    minWidth: 1200,
    minHeight: 700,
    width: 1200,
    height: 700,
    frame: false,
    webPreferences: {
      preload,
      // Warning: Enable nodeIntegration and disable contextIsolation is not secure in production
      // nodeIntegration: true,

      // Consider using contextBridge.exposeInMainWorld
      // Read more on https://www.electronjs.org/docs/latest/tutorial/context-isolation
      // contextIsolation: false,
    },
  })
  // ACC Connector 直连功能：命名管道 + hook 安装管理 + 状态监测
  // （IPC 处理器在 accConnector 模块加载时已注册；这里仅启动管道与轮询）
  initAccConnector(win)
  // 桌面遥测窗：独立于主窗口的透明置顶覆盖层（详见 overlay.ts）
  initOverlay({
    preload,
    rendererDist: RENDERER_DIST,
    devServerUrl: VITE_DEV_SERVER_URL,
    getMainWindow: () => win,
  })
  // 主窗口关闭时一并收掉覆盖层，否则 window-all-closed 不会触发，应用退不掉
  win.on('closed', () => shutdownOverlay())
  // ACC 遥测：主进程按 ~30Hz 广播给覆盖层窗口（见 telemetry.ts）
  // 暂停 / 无数据时把状态回传给覆盖层，由它按设置决定是否隐藏遥测窗
  initTelemetry({
    getWindows: getOverlayWindows,
    onPausedChange: setGamePaused,
    onAccRunningChange: setAccRunning,
  })
  // ACC UDP 广播配置：每次启动都静默检查一遍（缺了就补、关了就开）。
  // 车号 / 评级 / 组别内名次与车数 只能从这个广播拿，所以要保证它一直是打开的；
  // 只在改动时打日志，用户无感（详见 acc-broadcast-config.ts）。
  {
    const result = ensureBroadcastConfig(app.getPath('documents'), message =>
      console.log(message),
    )
    if (result.reason === 'ok') {
      console.log(
        `[broadcast] 配置正常：${result.file}（端口 ${result.port}），无需改动`,
      )
    }
  }
  // UDP 广播监听：注册 ACC 的 broadcasting（拿车号/评级/组别内名次与车数）。
  // 注册失败（游戏没开广播 / 游戏启动后改过密码）会自动周期重试，游戏重启后自动接上。
  // 「刹车点」历史数据：加载磁盘 + 注册 IPC
  initBrakePoints()
  initBroadcast({ documentsDir: app.getPath('documents'), logger: message => console.log(message) })
  // if (store.get('max')) {
  //   win.maximize()
  // }

  // win.on('resized', () => {
  //   if (win.isMinimized()) {
  //     return
  //   }
  //   const [width, height] = win.getSize()
  //   store.set('w', width)
  //   store.set('h', height)
  // })
  // win.on('maximize', () => {
  //   store.set('max', true)
  // })
  // win.on('unmaximize', () => {
  //   store.set('max', false)
  // })

  win.webContents.executeJavaScript(
    `document.title = ${JSON.stringify(lang.appName)}`,
  )

  if (VITE_DEV_SERVER_URL) {
    // #298
    win.loadURL(VITE_DEV_SERVER_URL)
    // Open devTool if the app is not packaged
    win.webContents.openDevTools()
  } else {
    win.loadFile(indexHtml)
  }

  // Test actively push message to the Electron-Renderer
  win.webContents.on('did-finish-load', () => {
    win?.webContents.send('main-process-message', new Date().toLocaleString())
  })

  // Make all links open with the browser, not with the application
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https:')) shell.openExternal(url)
    return { action: 'deny' }
  })
  // win.webContents.on('will-navigate', (event, url) => { }) #344

  // ---------- Window actions ----------
  ipcMain.on('win:close', _event => {
    win.close()
  })
  ipcMain.on('win:min', () => {
    win.minimize()
  })
  ipcMain.on('win:tray', () => {
    win.hide()
    win.setSkipTaskbar(true)
  })
  ipcMain.on('win:max', (_event, toMax: boolean) => {
    if (os.platform() === 'darwin') {
      if (win.isFullScreen()) {
        win.setFullScreen(false)
      } else {
        win.setFullScreen(true)
      }
    } else {
      if (win.isMaximized()) {
        win.unmaximize()
      } else {
        win.maximize()
      }
    }
  })
  ipcMain.on('win:relaunch', () => {
    app.relaunch()
    app.quit()
  })

  // ---------- Steam actions ----------
  const { shell } = require('electron')
  ipcMain.on('steam:launch', (_event, id: string) => {
    // const steamPath = require('steam-path')
    // const steamExecutable = path.join(steamPath, 'steam.exe')
    // shell.openPath(steamExecutable)
    shell.openExternal(`steam://rungameid/${id}`)
  })

  ipcMain.on('elec:openExtLink', (_event, url) => {
    shell.openExternal(url)
  })

  // ipcMain.on('elec:storeSet', (_event, key, value) => {
  //   store.set(key, value)
  // })

  ipcMain.handle('axios:post', async (_event, url, body, config?) => {
    const result = await axios.post(url, body, config)
    return result.data
  })
  ipcMain.handle('axios:get', async (_event, url, config?) => {
    const result = await axios.get(url, config)
    return result.data
  })

  function findOrCreateCaseInsensitiveName(
    parentDir: string,
    targetName: string,
  ): string {
    const fs = require('fs')
    // Ensure parentDir exists
    if (!fs.existsSync(parentDir)) {
      fs.mkdirSync(parentDir, { recursive: true })
    }
    const items = fs.readdirSync(parentDir, { withFileTypes: true })
    const lowerTarget = targetName.toLowerCase()

    for (const item of items) {
      if (item.isDirectory() && item.name.toLowerCase() === lowerTarget) {
        return item.name // Return actual name
      }
    }

    // Not found, create it
    const newDir = path.join(parentDir, targetName)
    fs.mkdirSync(newDir)
    return targetName
  }

  // ACC 调校目录：使用系统解析出的“文档”目录（known folder），
  // 支持用户将 Documents 重定向到其他位置（如 D:\Documents、OneDrive 等）
  function getSetupsDir(): string {
    return path.join(
      app.getPath('documents'),
      'Assetto Corsa Competizione',
      'Setups',
    )
  }

  ipcMain.handle('fs:setupList', async (_event, car, track) => {
    const setupsDir = getSetupsDir()
    if (!fs.existsSync(setupsDir)) {
      return []
    }

    const realCar = findOrCreateCaseInsensitiveName(setupsDir, car)
    if (!realCar) {
      fs.mkdirSync(path.join(setupsDir, car), { recursive: true })
    }
    const realTrack = findOrCreateCaseInsensitiveName(
      path.join(setupsDir, realCar || car),
      track,
    )
    if (!realTrack) {
      fs.mkdirSync(path.join(setupsDir, realCar || car, track), {
        recursive: true,
      })
    }

    const setupsPath = path.join(setupsDir, realCar, realTrack)
    return fs.readdirSync(setupsPath).filter(file => file.endsWith('.json'))
  })

  ipcMain.handle(
    'fs:setupFile',
    async (_event, car, track, fileName, writeVal, overwrite = false) => {
      const setupsDir = getSetupsDir()
      const realCar = findOrCreateCaseInsensitiveName(setupsDir, car)
      const realTrack = findOrCreateCaseInsensitiveName(
        path.join(setupsDir, realCar || car),
        track,
      )
      const setupPath = path.join(setupsDir, realCar, realTrack, fileName)
      if (writeVal === undefined) {
        return fs.existsSync(setupPath)
          ? fs.readFileSync(setupPath, 'utf-8')
          : ''
      }

      if (fs.existsSync(setupPath) && !overwrite) {
        return fs.readFileSync(setupPath, 'utf-8')
      }

      fs.writeFileSync(setupPath, writeVal, 'utf-8')
      return writeVal
    },
  )

  ipcMain.handle('fs:presetList', async (_event, exePath) => {
    if (!fs.existsSync(exePath)) {
      return []
    }
    const presetDir = path.join(path.dirname(exePath), 'presets')
    if (!fs.existsSync(presetDir)) {
      fs.mkdirSync(presetDir)
      return []
    }
    return fs.readdirSync(presetDir).filter(file => file.endsWith('.pre'))
  })

  ipcMain.handle(
    'fs:presetFile',
    async (_event, exePath, presetName, writeVal = undefined) => {
      if (!fs.existsSync(exePath)) {
        return ''
      }
      const presetDir = path.join(path.dirname(exePath), 'presets')
      if (!fs.existsSync(presetDir)) {
        fs.mkdirSync(presetDir)
      }
      const presetPath = path.join(presetDir, presetName)

      if (writeVal) {
        const buffer = Buffer.from('\uFEFF' + writeVal, 'utf16le')
        fs.writeFileSync(presetPath, buffer as Uint8Array)
        return writeVal
      } else {
        if (fs.existsSync(presetPath)) {
          return fs.readFileSync(presetPath, 'utf16le')
        } else {
          return ''
        }
      }
    },
  )

  ipcMain.handle(
    'fs:bopJsonFile',
    async (_event, exePath, writeVal, overwrite = false) => {
      if (!fs.existsSync(exePath)) {
        return ''
      }
      const cfgDir = path.join(path.dirname(exePath), 'cfg')
      if (!fs.existsSync(cfgDir)) {
        fs.mkdirSync(cfgDir)
      }
      const bopJsonPath = path.join(
        cfgDir,
        overwrite ? 'bop.json' : 'bop_1.json',
      )
      if (writeVal) {
        fs.writeFileSync(bopJsonPath, writeVal, 'utf-8')
        return writeVal
      }
    },
  )

  ipcMain.handle('brotli:compress', async (_event, input) => {
    const buf = Buffer.from(input, 'utf-8')
    const compressed = await brotli.compress(buf as any, { quality: 5 })
    return Buffer.from(compressed).toString('base64')
  })

  ipcMain.handle('brotli:decompress', async (_event, input) => {
    const buf = Buffer.from(input, 'base64')
    const decompressed = await brotli.decompress(buf as any)
    return Buffer.from(decompressed).toString('utf-8')
  })

  ipcMain.handle('dialog:show', async (_event, options) => {
    const result = await dialog.showOpenDialog(win, options)
    if (!result.canceled) {
      return result.filePaths
    } else {
      return []
    }
  })

  ipcMain.handle('dialog:showAndCopy', async (_event, options) => {
    try {
      const result = await dialog.showOpenDialog(win, options)
      if (!result.canceled && result.filePaths.length > 0) {
        const sourcePath = result.filePaths[0]
        const data = await fsPromises
          .readFile(sourcePath, 'base64')
          .then(data => `data:image/png;base64,${data}`)
        return await base64ToImg(data)
      } else {
        return ''
      }
    } catch (err) {
      console.error('Error copying image:', err)
      throw err
    }
  })

  const base64ToImg = async (base64Str: string) => {
    const matches = base64Str.match(/^data:(.+);base64,(.+)$/)
    if (!matches || matches.length !== 3) {
      throw new Error('Invalid base64 string')
    }
    const buffer = Buffer.from(matches[2], 'base64')
    const userDataPath = app.getPath('userData')
    const filePath = path.join(userDataPath, 'bg.png')
    try {
      await fsPromises.writeFile(filePath, buffer as any)
      return filePath
    } catch (err) {
      console.error('Failed to write image file:', err)
      throw err
    }
  }

  ipcMain.handle('img:base64ToImg', async (_event, base64Str) => {
    try {
      return await base64ToImg(base64Str)
    } catch (err) {
      console.error('Error converting base64 to image:', err)
      throw err
    }
  })

  ipcMain.handle('img:getBgBase64', async () => {
    const userDataPath = app.getPath('userData')
    const filePath = path.join(userDataPath, 'bg.png')
    try {
      if (fs.existsSync(filePath)) {
        return await fs.promises
          .readFile(filePath, 'base64')
          .then(data => `data:image/png;base64,${data}`)
      } else {
        throw new Error('Background image does not exist')
      }
    } catch (err) {
      console.error('Error reading background image:', err)
      throw err
    }
  })

  ipcMain.handle(
    'fs:clearUserDataDirectory',
    async (_event, relativeDir: string) => {
      const userDataPath = app.getPath('userData')
      const targetDir = path.join(userDataPath, relativeDir)

      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true })
        return true
      }

      const files = fs.readdirSync(targetDir)
      for (const file of files) {
        const curPath = path.join(targetDir, file)
        fs.rmSync(curPath, { recursive: true, force: true })
      }
      return true
    },
  )

  ipcMain.handle(
    'fs:saveFileToPath',
    async (
      _event,
      pathToFile: string,
      data: string | ArrayBuffer | Uint8Array,
    ) => {
      const dir = path.dirname(pathToFile)
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true })
      }

      let buffer: Buffer
      if (typeof data === 'string') {
        buffer = Buffer.from(data, 'utf-8')
      } else if (data instanceof ArrayBuffer) {
        buffer = Buffer.from(data)
      } else if (data instanceof Uint8Array) {
        buffer = Buffer.from(data)
      } else {
        buffer = Buffer.from(String(data), 'utf-8')
      }

      await fs.promises.writeFile(pathToFile, buffer as Uint8Array)
      return pathToFile
    },
  )

  ipcMain.handle(
    'shell:openDirectory',
    async (_event, directoryPath: string) => {
      const shell = require('electron').shell
      return shell.openPath(directoryPath)
    },
  )

  ipcMain.handle(
    'fs:saveUserDataFile',
    async (
      _event,
      relativePath: string,
      data: string | ArrayBuffer | Uint8Array,
    ) => {
      const userDataPath = app.getPath('userData')
      const targetPath = path.join(userDataPath, relativePath)
      const targetDir = path.dirname(targetPath)

      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true })
      }

      let buffer: Buffer
      if (typeof data === 'string') {
        // Keep backward compatibility: data may be text content or base64 string
        // detect base64 form: if contains non-printable chars? We'll assume plain text is preferred.
        buffer = Buffer.from(data, 'utf8')
      } else if (data instanceof ArrayBuffer) {
        buffer = Buffer.from(data)
      } else if (data instanceof Uint8Array) {
        buffer = Buffer.from(data)
      } else {
        // fallback
        buffer = Buffer.from(String(data), 'utf8')
      }

      await fs.promises.writeFile(targetPath, buffer as Uint8Array)
      return targetPath
    },
  )

  ipcMain.handle('os:platform', () => os.platform())

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Quit',
      click: () => {
        win.destroy()
      },
    },
  ])
  tray = new Tray(iconPath)
  tray.setToolTip(lang.trayTooltip)
  tray.setContextMenu(contextMenu)
  tray.on('click', () => {
    win.isVisible() ? win.hide() : win.show()
    win.isVisible() ? win.setSkipTaskbar(false) : win.setSkipTaskbar(true)
  })
}


/**
 * 把**本应用**所有进程的优先级降到「低于正常」（Normal → Below Normal，用户要求）。
 * 目的：和游戏抢 CPU/GPU 时让游戏优先。Windows 下 os.setPriority 映射到 SetPriorityClass。
 *   · 只影响本应用，不动游戏进程
 *   · 用 app.getAppMetrics() 覆盖渲染进程 / GPU / utility（覆盖层窗口的渲染进程也在内）
 *   · 定时复查：覆盖层窗口的渲染进程是后建的，需要补设
 *   · 任何失败都只打日志，绝不影响运行
 */
const LOWER_PRIORITY_MS = 5_000
function lowerProcessPriority(reason: string) {
  try {
    // ⚠️ 主进程 tsconfig 的 target 不支持 Set 迭代，所以用数组 + indexOf 去重
    const pids: number[] = [process.pid]
    for (const m of app.getAppMetrics()) {
      if (pids.indexOf(m.pid) < 0) pids.push(m.pid)
    }
    let ok = 0
    for (const pid of pids) {
      try {
        if (os.getPriority(pid) !== os.constants.priority.PRIORITY_BELOW_NORMAL) {
          os.setPriority(pid, os.constants.priority.PRIORITY_BELOW_NORMAL)
        }
        ok++
      } catch {
        // 进程可能已退出 → 忽略
      }
    }
    console.log(`[priority] 已把 ${ok} 个进程设为「低于正常」（${reason}）`)
  } catch (e) {
    console.warn('[priority] 设置进程优先级失败（已忽略）:', e)
  }
}

app.whenReady().then(createWindow)

// 启动即降到「低于正常」，并每 5s 复查（覆盖层窗口的渲染进程是后建的）
app.whenReady().then(() => {
  lowerProcessPriority('启动')
  const timer = setInterval(() => lowerProcessPriority('定时复查'), LOWER_PRIORITY_MS)
  // 别让这个定时器把主进程拴住
  ;(timer as unknown as { unref?: () => void }).unref?.()
})



// ---- 焦点诊断（用户报告：某些时刻游戏会自我限流，怀疑被抢焦点）----
// 只在焦点变化时打一行（ASCII），用于定位到底是哪个窗口抢走了焦点
app.on('browser-window-focus', (_event, win) => {
  try {
    const title = typeof win?.getTitle === 'function' ? win.getTitle() : ''
    console.log('[focus] gained: "' + title + '" id=' + String(win?.id ?? '?'))
  } catch {
    console.log('[focus] gained: (unknown window)')
  }
})
app.on('browser-window-blur', (_event, win) => {
  try {
    const title = typeof win?.getTitle === 'function' ? win.getTitle() : ''
    console.log('[focus] lost:   "' + title + '" id=' + String(win?.id ?? '?'))
  } catch {
    console.log('[focus] lost:   (unknown window)')
  }
})

// 退出前把「刹车点」的合并写落盘
app.on('will-quit', () => flushBrakePoints())
app.on('before-quit', () => {
  stopTelemetry()
  stopBroadcast()
})

app.on('window-all-closed', () => {
  win = null
  if (process.platform !== 'darwin') app.quit()
})

app.on('second-instance', () => {
  if (win) {
    // Focus on the main window if the user tried to open another
    if (win.isMinimized()) win.restore()
    win.focus()
  }
})

app.on('activate', () => {
  const allWindows = BrowserWindow.getAllWindows()
  if (allWindows.length) {
    allWindows[0].focus()
  } else {
    createWindow()
  }
})

// New window example arg: new windows url
ipcMain.handle('open-win', (_, arg) => {
  const childWindow = new BrowserWindow({
    webPreferences: {
      preload,
      nodeIntegration: false,
      contextIsolation: true,
    },
  })

  if (VITE_DEV_SERVER_URL) {
    childWindow.loadURL(`${VITE_DEV_SERVER_URL}#${arg}`)
  } else {
    childWindow.loadFile(indexHtml, { hash: arg })
  }
})
