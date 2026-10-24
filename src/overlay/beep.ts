/**
 * 「刹车点」的提示音：用 Web Audio **现场合成**，不需要音频文件。
 *
 * 两档（用户要求）：
 *   · 短音：0.2 秒的"嘟"，120-60m 每 0.8s 一次、60-2m 每 0.3s 一次
 *   · 持续音：BRAKE NOW 期间一直响
 *
 * 覆盖层窗口通常是"没有用户手势"就开始播放，Chromium 会把 AudioContext 挂成 suspended，
 * 所以每次播放前都试一次 resume()；仍然失败就当静音（不影响视觉提示）。
 */

let ctx: AudioContext | null = null
let continuous: { osc: OscillatorNode; gain: GainNode } | null = null

/** 懒创建 AudioContext；失败返回 null */
function ensureCtx(): AudioContext | null {
  try {
    if (!ctx) ctx = new AudioContext()
    if (ctx.state === 'suspended') void ctx.resume()
    return ctx
  } catch {
    return null
  }
}

/** 一声"嘟"（默认 0.4 秒，用户定；880Hz 正弦，带快起慢落避免爆音）*/
export function beepShort(volume = 0.22, freq = 880, durationMs = 400): void {
  const ac = ensureCtx()
  if (!ac) return
  const now = ac.currentTime
  const osc = ac.createOscillator()
  const gain = ac.createGain()
  osc.type = 'sine'
  osc.frequency.value = freq
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.01)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationMs / 1000)
  osc.connect(gain)
  gain.connect(ac.destination)
  osc.start(now)
  osc.stop(now + durationMs / 1000 + 0.02)
}

/** 开始持续音（BRAKE NOW）*/
export function startContinuousBeep(volume = 0.26, freq = 990): void {
  const ac = ensureCtx()
  if (!ac || continuous) return
  const now = ac.currentTime
  const osc = ac.createOscillator()
  const gain = ac.createGain()
  osc.type = 'sine'
  osc.frequency.value = freq
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.02)
  osc.connect(gain)
  gain.connect(ac.destination)
  osc.start(now)
  continuous = { osc, gain }
}

/** 停掉持续音（淡出 30ms）*/
export function stopContinuousBeep(): void {
  if (!continuous || !ctx) {
    continuous = null
    return
  }
  const { osc, gain } = continuous
  continuous = null
  try {
    const now = ctx.currentTime
    gain.gain.cancelScheduledValues(now)
    gain.gain.setValueAtTime(gain.gain.value, now)
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.03)
    osc.stop(now + 0.05)
  } catch {
    /* 已经停了就算了 */
  }
}

/** 组件卸载时调：确保不留长音 */
export function disposeBeep(): void {
  stopContinuousBeep()
  try {
    void ctx?.close()
  } catch {
    /* ignore */
  }
  ctx = null
}
