/**
 * 停车辅助（Pit Assist）—— 只关心**我自己**的车。
 *
 * 目标：推断出"我的维修区车位"世界坐标 + 车位朝向（朝维修区出口），供组件显示距离与俯视图。
 *
 * ## 为什么不用"静止 1.5s"来判断车位
 * 维修区里任何地方都能停车，静止判据会把"随便停一下"当成车位（误判）。
 * 用户给的判据更可靠：**上车那一刻（数据刚开始有的时候）车一定在自家车位上**，且速度为 0。
 *
 * ## 采用的规则
 *   · 开局窗口：玩家数据第一次出现后、到玩家**开始移动**（kmh > MOVE_KMH）为止。
 *     窗口内所有 carLocation == 2(Pitlane) 且 kmh ≈ 0 的帧，取坐标**中位数** = 车位。
 *   · 护栏 1：carLocation == 2 —— 正赛从发车格起步时是 1(Track)，天然不会被误学成车位。
 *   · 护栏 2：kmh ≈ 0 —— 应用中途启动时开局车已经在动，直接放弃学习（宁可没有，不要学错）。
 *   · 窗口一旦关闭就**再也不更新**车位（除非检测到换场次/传送的巨大位移跳变）。
 *
 * ## 车位朝向（dir）
 * 不能用车在车位里的朝向：练习/排位是斜 45° 停的，拿它当方向会正好差 45°。
 * 改成用**进/出站那一趟的轨迹**：玩家在维修区里移动（kmh > MOVE_KMH）时记录轨迹点，
 * 取车位附近 ±NEAR_M 的点做方向拟合 —— 维修区通道是单向的，所以行进方向 = 朝出口方向。
 *
 * ⚠️ 世界坐标是**赛道局部坐标**（不同赛道基准不同），所以换赛道要清空（setPitAssistTrack）。
 * ⚠️ 日志一律 ASCII：终端代码页不是 UTF-8 时中文会把字节吃掉。
 */

/** 判定"在移动"的时速阈值（km/h） */
const MOVE_KMH = 3
/**
 * 更新车头朝向所需的最低时速（km/h）。
 * 必须明显高于 MOVE_KMH：低速/静止时位置数据会抖动，用抖动帧更新 EMA 会把朝向慢慢转歪
 * （实测症状：进站停入车位的过程中左右方向是反的，而出站起步时是对的 —— 因为起步时位移干净）。
 * 低于这个时速一律**保留**上一次的朝向。
 */
const HEADING_KMH = 8
/** 判定"停着"的时速阈值（km/h） */
const STOP_KMH = 1
/** 车位朝向拟合时，取车位附近这个半径内的轨迹点（米） */
const NEAR_M = 30
/** 方向拟合的最少点数 */
const FIT_MIN_POINTS = 8
/** 方向拟合的最短弦长（米）——太短说明车还在出库转向，不可信 */
const FIT_MIN_CHORD_M = 15
/** 轨迹环形缓冲长度 */
const TRAIL_MAX = 60
/** 位置跳变超过这个距离（米）视为换场次/传送 → 重新开启开局窗口 */
const TELEPORT_M = 200

export interface PitVec {
  x: number
  y: number
}

export interface PitAssistInfo {
  /**
   * **车头朝向**（世界系单位向量），由**运动方向**推出（EMA 平滑）。
   * ⚠️ 不用广播的 yaw：实测车头斜 45°、行进方向偏 45° 的情况下两者差 99°，
   * 说明 yaw 与 worldPosX/Y 不是同一套坐标约定 —— 用运动方向可以完全绕开这个坑。
   * 停车时保留最后一次的值（停着的时候朝向不会变）。
   */
  heading: PitVec | null
  /**
   * **进站时速**（km/h）：玩家从赛道（carLocation=1）跨进维修区那一刻的瞬时速度。
   * 用于判断进站是否超速（用户指定的判据：≤50 绿、>50 红）。没记录到时为 null。
   */
  pitEntrySpeedKmh: number | null
  /**
   * 是否已"停好车并开始驶出"（用户在车位停稳后又离开了车位）。
   * 为真时组件直接隐藏（用户要求：不必等越过维修区出口白线）。
   */
  leftBox: boolean
  /**
   * **我自己上次驶出维修区**的时刻（ms，Date.now 口径）；本次会话还没出过站时为 null。
   * 进站预测的推荐机制要用"距离上一次出维修区是否超过 30 分钟"。
   * ⚠️ 换赛道/重开会话会重置为 null（见 setPitAssistTrack）。
   */
  lastPitExitAt: number | null
  /** 车到车位的**直线距离**（米）；车位或自身位置缺失时为 null */
  distanceM: number | null
  /** 车位世界坐标（米）；没学到就是 null */
  box: PitVec | null
  /** 车位朝向（朝出口的单位向量）；没学到就是 null */
  dir: PitVec | null
  /** 学习来源：opening = 开局窗口（可靠）；late = 兜底（维修区长时间静止，仅供参考） */
  source: 'opening' | 'late' | null
  /** 学到的时刻 */
  at: number | null
  /** 诊断：开局窗口是否还开着 */
  windowOpen: boolean
  /** 诊断：最近一次玩家行的原始数据 */
  last: { carLocation: number; kmh: number; x: number; y: number; yaw: number } | null
}

/** 我自己的车 id（共享内存 playerCarID，与广播 carIndex 同域） */
let playerId: number | null = null
/** 当前赛道 id（换赛道清空学习结果） */
let trackId: number | null = null

/** 开局窗口是否还开着 */
let windowOpen = true
/** 窗口内的静止采样（用于取中位数） */
let windowSamples: PitVec[] = []
/**
 * 每条赛道学到的车位（世界坐标是赛道局部坐标，所以按 trackId 分开存）。
 * 用途：换赛道清空后再换回来，不必重新停车就能恢复；也避免把上一条赛道的坐标当成本赛道的。
 */
const boxByTrack = new Map<number, PitVec>()
/** 窗口首帧是否已打日志 */
let loggedFirstRow = false
/** 上一次玩家行的位置（用于检测传送） */
let lastPos: PitVec | null = null
/** 上一条报文的车所在地点（用来检测"赛道 → 维修区"这一跨越） */
let prevCarLocation: number | null = null
/** 进站时速（km/h）；每次跨进维修区时覆盖 */
let pitEntrySpeedKmh: number | null = null
/** 进站时速的**候选**（跨线时先记下，1.5s 后仍在维修区才采纳，排除赛道上擦过入口） */
let entryCandidate: { kmh: number; at: number } | null = null
/** 候选确认窗口 */
const ENTRY_CONFIRM_MS = 1500
/** 本跑到过车位附近（用于判定"开始驶出"） */
let wasInBox = false
/** 已停好并驶出车位 */
let leftBox = false
/** 我自己上次驶出维修区的时刻（ms）；本会话内有效 */
let lastPitExitAt: number | null = null
/** 维修区里"移动中"的轨迹（用于学方向） */
let trail: Array<PitVec & { at: number }> = []

/** 学到的结果 */
let box: PitVec | null = null
let dir: PitVec | null = null
let source: PitAssistInfo['source'] = null
let learnedAt: number | null = null
let loggedBox = false
let loggedDir = false
/** 车头朝向（世界系，由运动方向 EMA 平滑） */
let heading: PitVec | null = null
/** 上一条玩家行的位置（算位移方向用） */
let prevForHeading: PitVec | null = null
/** 方向日志节流 */
let lastDirLogAt = 0
/** 维修区诊断日志节流 */
let lastPitLogAt = 0
const PIT_LOG_MS = 2000
const DIR_LOG_MS = 5000

export function setPitAssistPlayerId(id: number | null): void {
  if (id === playerId) return
  playerId = id
  if (id != null) console.log('[pitassist] player car id = ' + id)
}

export function setPitAssistTrack(id: number | null): void {
  if (id === trackId) return
  trackId = id
  // 换赛道：世界坐标基准变了，本赛道以外的东西一律作废
  // ⚠️ 车位按 trackId 缓存：换回学过的赛道直接恢复（否则"开局窗口"在你已经开始开车时
  //    会立刻关闭，车位再也学不回来 → 整个组件空掉，踩过）
  box = id != null ? (boxByTrack.get(id) ?? null) : null
  dir = null
  source = null
  learnedAt = null
  trail = []
  windowSamples = []
  windowOpen = true
  loggedBox = false
  loggedDir = false
  lastPos = null
  lastPitExitAt = null
  console.log('[pitassist] track changed -> reset (trackId=' + String(id) + ')')
}

/**
 * **换服务器 / 换会话**时调用：把学到的车位全部作废。
 *
 * 为什么连"按赛道缓存"也要清：车位是**服务器分配**的（同一个赛道换服务器，车位常常不同），
 * 而世界坐标在同一赛道上是同一套基准 —— 不清掉的话新服务器会**直接沿用上一个服务器的车位**，
 * 表现为"换了服还是指着原来那个位"（用户实测反馈）。
 *
 * 会话切换的信号（broadcast REALTIME_UPDATE）：sessionIndex 变、sessionType 变、
 * 或 sessionTime 倒退（新会话从头计时）。
 */
export function resetPitAssistSession(): void {
  boxByTrack.clear()
  box = null
  dir = null
  source = null
  learnedAt = null
  trail = []
  windowSamples = []
  windowOpen = true
  loggedBox = false
  loggedDir = false
  lastPos = null
  wasInBox = false
  leftBox = false
  lastPitExitAt = null
  pitEntrySpeedKmh = null
  entryCandidate = null
  console.log('[pitassist] session reset -> forget pit box')
}

export function getPitAssist(): PitAssistInfo {
  return {
    box,
    dir,
    heading,
    distanceM: box && lastRow ? dist({ x: lastRow.x, y: lastRow.y }, box) : null,
    pitEntrySpeedKmh,
    leftBox,
    lastPitExitAt,
    source,
    at: learnedAt,
    windowOpen,
    last: lastRow,
  }
}

let lastRow: PitAssistInfo['last'] = null

function median(nums: number[]): number {
  const sorted = nums.slice().sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

function dist(a: PitVec, b: PitVec): number {
  const dx = a.x - b.x
  const dy = a.y - b.y
  return Math.sqrt(dx * dx + dy * dy)
}

/**
 * 车位附近轨迹的方向（朝出口的单位向量）。
 * 取车位 NEAR_M 内的轨迹点，用"首点 → 末点"的位移定向；点太少或位移太短则给不出。
 */
function fitDir(): { dir: PitVec; points: number; chord: number } | null {
  if (!box) return null
  const near = trail.filter(pt => dist(pt, box) <= NEAR_M)
  if (near.length < FIT_MIN_POINTS) return null
  // 逐段位移求和（而不是首点→末点）：出库那几帧的转向会被摊薄
  let sx = 0
  let sy = 0
  let chord = 0
  for (let i = 1; i < near.length; i++) {
    const dx = near[i].x - near[i - 1].x
    const dy = near[i].y - near[i - 1].y
    sx += dx
    sy += dy
    chord += Math.sqrt(dx * dx + dy * dy)
  }
  if (chord < FIT_MIN_CHORD_M) return null
  const len = Math.sqrt(sx * sx + sy * sy)
  if (len < 3) return null
  return { dir: { x: sx / len, y: sy / len }, points: near.length, chord }
}

/** 每条玩家实时行都会调到这里（由 acc-broadcast 的解析器在返回前调用） */
export function onPitAssistCarUpdate(u: {
  carIndex: number
  carLocation: number
  kmh: number
  /** 档位（0 = 空档/倒档在 ACC 里是 R 的负值域，>0 视为前进） */
  gear: number
  worldPosX: number
  worldPosY: number
  yaw: number
}): void {
  if (playerId == null || u.carIndex !== playerId) return
  if (!Number.isFinite(u.worldPosX) || !Number.isFinite(u.worldPosY)) return
  const now = Date.now()
  const pos: PitVec = { x: u.worldPosX, y: u.worldPosY }
  lastRow = { carLocation: u.carLocation, kmh: u.kmh, x: pos.x, y: pos.y, yaw: u.yaw }
  // 车位学到（无论走哪条路径）就记到本赛道名下；换赛道/换回来都靠它恢复
  if (box && trackId != null && boxByTrack.get(trackId) !== box) boxByTrack.set(trackId, box)

  if (!loggedFirstRow) {
    loggedFirstRow = true
    console.log(
      '[pitassist] first row: loc=' + u.carLocation + ' kmh=' + u.kmh.toFixed(1) + ' gear=' + u.gear +
        ' pos=(' + pos.x.toFixed(1) + ',' + pos.y.toFixed(1) + ') yaw=' + u.yaw.toFixed(3),
    )
  }

  // 传送/换场次：位置跳变很大 → 重开开局窗口
  if (lastPos && dist(lastPos, pos) > TELEPORT_M) {
    windowOpen = true
    windowSamples = []
    trail = []
    console.log('[pitassist] teleport detected -> reopen opening window')
  }
  lastPos = pos

  // ---------- 进站：状态变化检测 ----------
  // ⚠️ 不能"跨线即采纳"：赛道上擦过维修区入口、以及 ACC 在真正入站前短暂给出维修区状态，
  //    都会把"赛道上的速度"（实测记录到 107 km/h）当成人站速度（用户实测反馈）。
  //    改成：跨线时先记**候选**，1.5s 后仍在维修区才采纳；中途回到赛道就丢弃。
  if (prevCarLocation != null && u.carLocation !== prevCarLocation) {
    console.log('[pitassist] loc ' + prevCarLocation + ' -> ' + u.carLocation + ' kmh=' + u.kmh.toFixed(1))
  }
  // ✅ 首选判据（用户实测确认）：3(PitEntry) → 2(Pitlane) 的那一刻 = 跨过维修区入口白线。
  //    实测：loc 1->3 时还有 87 km/h（仍在入站口外），loc 3->2 时 49 km/h（真正的入口白线）。
  if (prevCarLocation === 3 && u.carLocation === 2) {
    pitEntrySpeedKmh = u.kmh
    console.log('[pitassist] pit entry speed = ' + u.kmh.toFixed(1) + ' km/h（3→2 入口白线）')
  } else if (prevCarLocation === 1 && u.carLocation === 2) {
    // 兜底：没有经过 PitEntry 就直接进 Pitlane（例如赛道重生在维修区）—— 用候选+确认排除擦过
    entryCandidate = { kmh: u.kmh, at: now }
    console.log('[pitassist] pit entry candidate: kmh=' + u.kmh.toFixed(1) + '（1.5s 后确认）')
  }
  // 只要"进入维修区"就重置一次进站状态（下一站才能重新显示组件）
  if (prevCarLocation !== 2 && u.carLocation === 2) {
    leftBox = false
    wasInBox = false
  }
  if (entryCandidate && now - entryCandidate.at >= ENTRY_CONFIRM_MS) {
    if (u.carLocation >= 2) {
      pitEntrySpeedKmh = entryCandidate.kmh
      console.log('[pitassist] pit entry speed = ' + entryCandidate.kmh.toFixed(1) + ' km/h（已确认）')
    } else {
      console.log('[pitassist] pit entry candidate dropped（回到赛道，判为擦过入口）')
    }
    entryCandidate = null
  }
  // 记录"我自己上次驶出维修区"的时刻（进站预测的 30 分钟判据要用）
  if (prevCarLocation != null && prevCarLocation >= 2 && u.carLocation === 1) {
    lastPitExitAt = now
    console.log('[pitassist] pit exit recorded at ' + now)
  }
  prevCarLocation = u.carLocation

  // ---------- 车位自愈：车位为空时，在维修区里静止就补学一次 ----------
  // ⚠️ 为什么需要：开局窗口"玩家一开始移动就关闭"，若窗口关闭时还没采够 8 帧（换赛道清空、
  //    中途进服、位置跳变重开窗口后立刻开走…），车位就永远学不出来 → 组件整个空掉（踩过）。
  //    这里允许"停在维修区里"随时补学：8 帧 ≈ 0.8s（广播 10Hz）。
  if (!box && u.carLocation === 2 && u.kmh <= STOP_KMH) {
    windowSamples.push(pos)
    if (windowSamples.length >= 8) {
      box = { x: median(windowSamples.map(s => s.x)), y: median(windowSamples.map(s => s.y)) }
      if (trackId != null) boxByTrack.set(trackId, box)
      windowSamples = []
      windowOpen = false
      loggedBox = true
      console.log('[pitassist] box relearned at (' + box.x.toFixed(1) + ',' + box.y.toFixed(1) + ')')
    }
  } else if (!box && windowSamples.length > 0 && (u.carLocation !== 2 || u.kmh > STOP_KMH)) {
    // 动起来了就丢掉候选，免得把"路过停一下"当成车位
    windowSamples = []
  }

  // ---------- 驶出车位 → 组件直接隐藏 ----------
  if (box && u.carLocation >= 2) {
    const d = dist(pos, box)
    if (d <= 3) wasInBox = true
    if (wasInBox && !leftBox && d > 6 && u.kmh > 5) {
      leftBox = true
      console.log('[pitassist] left the pit box (dist=' + d.toFixed(1) + 'm) -> hide pit assist')
    }
  }

  const inPit = u.carLocation === 2

  // ---- 车头朝向：用相邻两点的位移方向（要求"确实在开"：kmh > HEADING_KMH；停住则保留旧值）----
  // ACC 档位编码：0=R、1=N、2 起才是前进档
  if (u.kmh > HEADING_KMH && u.gear >= 1) {
    if (prevForHeading) {
      const dx = pos.x - prevForHeading.x
      const dy = pos.y - prevForHeading.y
      const len = Math.sqrt(dx * dx + dy * dy)
      if (len > 0.15) {
        const nx = dx / len
        const ny = dy / len
        // EMA：新方向权重 0.35，抑制 4Hz 采样下的抖动
        heading = heading ? { x: heading.x * 0.65 + nx * 0.35, y: heading.y * 0.65 + ny * 0.35 } : { x: nx, y: ny }
        const hl = Math.sqrt(heading.x * heading.x + heading.y * heading.y)
        if (hl > 0) heading = { x: heading.x / hl, y: heading.y / hl }
      }
    }
    prevForHeading = pos
  } else {
    // 停车/倒车时保持原朝向，但清掉位移基准，免得一恢复前进就用一大段位移定向
    prevForHeading = null
  }

  // ---- 开局窗口：学车位 ----
  if (windowOpen) {
    if (inPit && u.kmh <= STOP_KMH) {
      windowSamples.push(pos)
      if (windowSamples.length >= 8) {
        // 攒够就定案（用户随时可能发车开走，不能等）
        box = { x: median(windowSamples.map(s => s.x)), y: median(windowSamples.map(s => s.y)) }
        source = 'opening'
        learnedAt = now
        windowOpen = false
        if (!loggedBox) {
          loggedBox = true
          console.log(
            '[pitassist] box learned (opening): (' + box.x.toFixed(1) + ',' + box.y.toFixed(1) +
              ') from ' + windowSamples.length + ' samples',
          )
        }
      }
    } else if (u.kmh > MOVE_KMH) {
      // 开始移动 → 窗口关闭
      if (windowSamples.length > 0) {
        box = { x: median(windowSamples.map(s => s.x)), y: median(windowSamples.map(s => s.y)) }
        source = 'opening'
        learnedAt = now
        if (!loggedBox) {
          loggedBox = true
          console.log(
            '[pitassist] box learned (opening, before moving off): (' +
              box.x.toFixed(1) + ',' + box.y.toFixed(1) + ') from ' + windowSamples.length + ' samples',
          )
        }
      } else {
        console.log('[pitassist] opening window closed with no pit-box sample (app started late?)')
      }
      windowOpen = false
      windowSamples = []
    }
  }

  // ---- 诊断：维修区内每 2s 打一行，定位"哪个输入为空" ----
  if (inPit && now - lastPitLogAt > PIT_LOG_MS) {
    lastPitLogAt = now
    console.log(
      '[pitassist] pit: dist=' + (box ? dist(pos, box).toFixed(1) : 'n/a') +
        ' heading=' + (heading ? '(' + heading.x.toFixed(2) + ',' + heading.y.toFixed(2) + ')' : 'null') +
        ' dir=' + (dir ? '(' + dir.x.toFixed(2) + ',' + dir.y.toFixed(2) + ')' : 'null') +
        ' gear=' + u.gear + ' kmh=' + u.kmh.toFixed(1) + ' loc=' + u.carLocation,
    )
  }

  // ---- 轨迹：学车位朝向（只在维修区里、在**前进**时记） ----
  // ⚠️ 必须排掉倒车出库：斜停车位常常要倒出来，那几帧的行进方向是反的，会把方向带偏 180°
  if (inPit && u.kmh > MOVE_KMH && u.gear >= 1) {
    trail.push({ x: pos.x, y: pos.y, at: now })
    if (trail.length > TRAIL_MAX) trail.shift()
    // 持续重拟合（每次进站/出站都更准）；拟合不达标就**保留上次的值**，绝不清空
    const fitted = fitDir()
    if (fitted) {
      dir = fitted.dir
      if (!loggedDir || now - lastDirLogAt > DIR_LOG_MS) {
        loggedDir = true
        lastDirLogAt = now
        const yawDeg = (u.yaw * 180) / Math.PI
        const dirDeg = (Math.atan2(dir.y, dir.x) * 180) / Math.PI
        let diff = Math.abs(yawDeg - dirDeg) % 360
        if (diff > 180) diff = 360 - diff
        console.log(
          '[pitassist] dir updated: (' + dir.x.toFixed(3) + ',' + dir.y.toFixed(3) + ') points=' +
            fitted.points + ' chord=' + fitted.chord.toFixed(1) + 'm | yaw=' + yawDeg.toFixed(1) +
            'deg dir=' + dirDeg.toFixed(1) + 'deg diff=' + diff.toFixed(1) + 'deg',
        )
      }
    }
  }
}
