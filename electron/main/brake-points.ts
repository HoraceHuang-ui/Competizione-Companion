/**
 * 「刹车点」历史数据的主进程存储（用户要求：存主进程 JSON 文件）。
 *
 * 文件：`app.getPath('userData')/brake-points.json`（与 `overlay.json` 同目录）
 * 结构：`{ version: 1, records: { "赛道id|车型": { lapMs, points: number[], updatedAt } } }`
 *
 * 规矩：
 *   · **只在更快时覆盖**（"有历史数据就只被更快圈替换"），判定复用渲染侧的纯函数 `recordLap`
 *   · 改动后 **800ms 合并写一次**（先写 `.tmp` 再 rename，避免断电留下半截文件）
 *   · 读写失败**永不抛异常**，只打日志（坏了就当没有历史数据，界面走 NO DATA）
 */
import { app, ipcMain } from 'electron'
import fs from 'node:fs'
import path from 'node:path'

/** 一条记录 */
export interface BrakePointRecord {
  /** 该（赛道, 车型）组合最快**有效圈**的圈速（ms）*/
  lapMs: number
  /** 该圈**所有刹车点**的赛道进度（0..1，升序）*/
  points: number[]
  /** 最后更新时间（ms）*/
  updatedAt: number
}

/** 记录表（本模块自己用的最小结构，不跨项目引用渲染侧模块）*/
type BrakeStore = Record<string, { lapMs: number; points: number[] }>

/**
 * 记录一圈的规则（与渲染侧 `brakePoint.ts` 的 `recordLap` 一致，但这里不引用它 ——
 * 那个文件属于渲染侧项目，主进程引用它会让 `vue-tsc` 的项目引用检查要求先构建 .d.ts）：
 *   · 没有记录 → 写入
 *   · 已有记录 → **只在更快时覆盖**
 */
function mergeRecord(
  store: BrakeStore,
  key: string | null,
  lapMs: number | null | undefined,
  points: unknown,
): BrakeStore | null {
  if (key == null) return null
  if (lapMs == null || !Number.isFinite(lapMs) || lapMs <= 0) return null
  const cleanPoints = normalizePoints(points)
  if (cleanPoints.length === 0) return null
  const prev = store[key]
  if (prev != null && prev.lapMs <= lapMs) return null
  return { ...store, [key]: { lapMs, points: cleanPoints } }
}

/** 规整刹车点（与渲染侧 brakePoint.ts 同一规则）*/
function normalizePoints(raw: unknown, epsilon = 1e-6): number[] {
  if (!Array.isArray(raw)) return []
  const nums: number[] = []
  for (const v of raw) {
    const n = Number(v)
    if (!Number.isFinite(n) || n < 0 || n > 1) continue
    nums.push(Math.min(0.999999, n))
  }
  nums.sort((a, b) => a - b)
  const out: number[] = []
  for (const n of nums) {
    if (out.length === 0 || n - out[out.length - 1] > epsilon) out.push(n)
  }
  return out
}

const FILE_NAME = 'brake-points.json'
const SAVE_DEBOUNCE_MS = 800

/** 内存里的记录（启动时从磁盘加载） */
let store: BrakeStore = {}
let updatedAtByKey: Record<string, number> = {}
let saveTimer: ReturnType<typeof setTimeout> | null = null
let loaded = false

const filePath = () => path.join(app.getPath('userData'), FILE_NAME)
/** ASCII 日志（GBK 终端会把中文糊掉并吃掉字节）*/
const log = (msg: string) => console.log('[brake-points] ' + msg)

/** 从磁盘读；任何异常都降级成空表 */
function load(): void {
  if (loaded) return
  loaded = true
  const p = filePath()
  try {
    if (!fs.existsSync(p)) { log('no file yet: ' + p); return }
    const raw = fs.readFileSync(p, 'utf8')
    const parsed = JSON.parse(raw) as { records?: Record<string, { lapMs?: unknown; points?: unknown; brakeAt?: unknown; updatedAt?: unknown }> }
    const records = parsed?.records ?? {}
    const next: BrakeStore = {}
    const stamps: Record<string, number> = {}
    for (const [key, v] of Object.entries(records)) {
      const lapMs = Number(v?.lapMs)
      // 兼容旧格式（每条记录只有一个 brakeAt）：当成单点
      const rawPoints = Array.isArray(v?.points) ? v.points : v?.brakeAt != null ? [v.brakeAt] : []
      const pts = normalizePoints(rawPoints)
      if (!Number.isFinite(lapMs) || lapMs <= 0) continue
      if (pts.length === 0) continue
      next[key] = { lapMs, points: pts }
      stamps[key] = Number.isFinite(Number(v?.updatedAt)) ? Number(v?.updatedAt) : 0
    }
    store = next
    updatedAtByKey = stamps
    log('loaded ' + Object.keys(next).length + ' record(s) from ' + p)
  } catch (err) {
    log('load failed (treat as empty): ' + (err instanceof Error ? err.message : String(err)))
    store = {}
    updatedAtByKey = {}
  }
}

/**
 * 落盘：先写 `.tmp` 再 rename；**rename 失败就退回直接覆盖写**（Windows 上目标被占用时 rename 会失败）。
 * 返回是否写成功 —— 结果会回传给渲染侧显示，便于定位"记了但没落盘"。
 */
function flush(): boolean {
  if (saveTimer) {
    clearTimeout(saveTimer)
    saveTimer = null
  }
  const p = filePath()
  const tmp = p + '.tmp'
  const records: Record<string, BrakePointRecord> = {}
  for (const [key, v] of Object.entries(store)) {
    records[key] = { lapMs: v.lapMs, points: v.points, updatedAt: updatedAtByKey[key] ?? Date.now() }
  }
  const payload = JSON.stringify({ version: 1, records }, null, 2)
  try {
    fs.writeFileSync(tmp, payload, 'utf8')
    fs.renameSync(tmp, p)
    log('saved ' + Object.keys(records).length + ' record(s) -> ' + p)
    return true
  } catch (err) {
    log('rename failed: ' + (err instanceof Error ? err.message : String(err)) + ' ; fallback to direct write')
    try {
      fs.writeFileSync(p, payload, 'utf8')
      log('saved (direct) ' + Object.keys(records).length + ' record(s) -> ' + p)
      return true
    } catch (err2) {
      log('save failed: ' + (err2 instanceof Error ? err2.message : String(err2)))
      return false
    }
  }
}

function scheduleSave(): void {
  if (saveTimer) clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    saveTimer = null
    flush()
  }, SAVE_DEBOUNCE_MS)
}

/** 该组合的记录（没有 → null）*/
export function getBrakePoint(key: string | null): BrakePointRecord | null {
  load()
  if (key == null) return null
  const v = store[key]
  if (!v) return null
  return { lapMs: v.lapMs, points: v.points, updatedAt: updatedAtByKey[key] ?? 0 }
}

/** 全部记录（渲染侧进来时一次性拉，避免每次查一把）*/
export function listBrakePoints(): Record<string, BrakePointRecord> {
  load()
  const out: Record<string, BrakePointRecord> = {}
  for (const [key, v] of Object.entries(store)) {
    out[key] = { lapMs: v.lapMs, points: v.points, updatedAt: updatedAtByKey[key] ?? 0 }
  }
  return out
}

/** 记录结果：`ok` = 是否写进内存表（更快才写）；`saved` = 是否成功落盘；`file` = 实际路径 */
export interface RecordResult {
  ok: boolean
  saved: boolean
  file: string
}

/**
 * 记录一圈：**没有记录就写入，已有记录只被更快圈覆盖**（用户要求）。
 * 每条记录就是一圈成绩，频率极低 → **立即落盘**（不走 800ms 合并写），并把结果回传给渲染侧。
 */
export function recordBrakePoint(
  key: string | null,
  lapMs: number | null | undefined,
  points: unknown,
): RecordResult {
  load()
  const file = filePath()
  const next = mergeRecord(store, key, lapMs, points)
  if (next == null || key == null) return { ok: false, saved: false, file }
  store = next
  updatedAtByKey[key] = Date.now()
  const saved = flush()
  return { ok: true, saved, file }
}

/** 退出前同步落盘 */
export function flushBrakePoints(): void {
  if (saveTimer) flush()
}

/**
 * 启动时调一次：加载磁盘 + 注册 IPC。
 * 渲染侧用 `window.ipcRenderer.invoke('brakePoints:list' / 'brakePoints:record')` 访问。
 */
export function initBrakePoints(): void {
  load()
  ipcMain.handle('brakePoints:list', () => listBrakePoints())
  ipcMain.handle('brakePoints:record', (_e, key: string | null, lapMs: number, points: number[]) =>
    recordBrakePoint(key, lapMs, points),
  )
  log('ipc registered')
}
