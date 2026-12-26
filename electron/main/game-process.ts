import { execFile } from 'node:child_process'

// ---------------------------------------------------------------------------
// ACC 进程探测（全应用唯一一处 tasklist）
//
// 遥测（游戏不在就不读共享内存、隐藏遥测窗）与 ACC Connector（状态页的"游戏在运行"）
// 都从这里取结果，不要再各自起 tasklist —— 每次探测都是一次进程创建，游戏满载时会顶掉帧。
//
// 频率由遥测侧决定（setFastProbe）：
//   · 读取器数据在流动 → 30s 一次（游戏显然在运行，只为发现它退出）
//   · 读取器停更 / 没在读 → 3s 一次（游戏可能刚退出或还没启动，要尽快发现）
// ---------------------------------------------------------------------------

/** ⚠️ ACC 的可执行文件是 AC2-Win64-Shipping.exe（写成 ac2.exe 会永远匹配不到） */
const GAME_EXE = 'AC2-Win64-Shipping.exe'
export const PROBE_FAST_MS = 3_000
export const PROBE_SLOW_MS = 30_000

type Listener = (running: boolean) => void

let running = false
let fast = true
let started = false
let busy = false
let timer: NodeJS.Timeout | null = null
const listeners = new Set<Listener>()

function schedule() {
  if (timer) clearTimeout(timer)
  timer = setTimeout(probe, fast ? PROBE_FAST_MS : PROBE_SLOW_MS)
  timer.unref?.()
}

function probe() {
  timer = null
  if (busy) return
  busy = true
  execFile(
    'tasklist',
    ['/FI', 'IMAGENAME eq ' + GAME_EXE, '/NH'],
    { windowsHide: true, timeout: 5_000 },
    (err, stdout) => {
      busy = false
      // 超时、启动失败和空输出都没有提供进程退出的证据。
      if (err || !stdout.trim()) {
        schedule()
        return
      }
      running = stdout.toLowerCase().includes(GAME_EXE.toLowerCase())
      // 每次都通知（监听方自身幂等）：订阅可能晚于首次探测，只有"每次上报"才保证接线后一定生效
      listeners.forEach(listener => listener(running))
      schedule()
    },
  )
}

/** 启动探测（幂等，仅 Windows）：立刻探测一次，之后按当前档位定时探测 */
export function startGameProbe(): void {
  if (started || process.platform !== 'win32') return
  started = true
  probe()
}

/** 订阅探测结果；返回取消订阅函数 */
export function onGameProcess(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** 最近一次探测的结论（首次探测完成前为 false） */
export function isGameRunning(): boolean {
  return running
}

/** 切换探测档位：true = 3s（读取器停更时），false = 30s（数据在流动时） */
export function setFastProbe(next: boolean): void {
  if (next === fast) return
  fast = next
  // 正在探测时交给它的回调去排下一次；否则按新档位重新计时
  if (started && !busy) schedule()
}
