/**
 * 进站预测用到的**常量表**（数据由用户提供，2026-10）。
 *
 * ## 进站损失时间 `PIT_LOSS_SECONDS`
 * 含义（用户明确）：**从进维修区通道到出维修区通道，相对"正常跑这一段"多花的时间**（秒），
 * **不包含驻车时间**（换胎/修车的时间要另外加，见下面两个常量）。
 * 键 = 广播 `TRACK_DATA` 的 **trackId**（实测确认过，见 `ACC-遥测数据参考.md` 的"赛道识别"一节）。
 *
 * ⚠️ 用户给的清单里没有 **20 号**（ACC 里可能不存在或未列出）→ 查不到时用 `PIT_LOSS_FALLBACK_SECONDS`。
 */

/** 各赛道进站损失时间（秒），键为 trackId */
export const PIT_LOSS_SECONDS: Readonly<Record<number, number>> = {
  1: 19, // Brands Hatch
  2: 57, // Spa-Francorchamps
  3: 31, // Monza
  4: 28, // Misano
  5: 27, // Paul Ricard
  6: 23, // Silverstone
  7: 24, // Hungaroring
  8: 25, // Nürburgring（GP / 纽南）
  9: 30, // Barcelona-Catalunya
  10: 30, // Zolder
  11: 19, // Zandvoort
  12: 18, // Kyalami
  13: 19, // Mount Panorama
  14: 21, // Laguna Seca
  15: 27, // Suzuka
  16: 20, // Snetterton
  17: 14, // Oulton Park
  18: 18, // Donington Park
  19: 36, // Imola
  21: 28, // Circuit of the Americas
  22: 41, // Indianapolis
  23: 27, // Watkins Glen
  24: 25, // Valencia
  25: 25, // Nürburgring 24h（纽北）
  26: 19, // Red Bull Ring
}

/** 查不到赛道时的兜底值（秒）——取各赛道的中位数附近 */
export const PIT_LOSS_FALLBACK_SECONDS = 25

/** 取某赛道的进站损失时间（秒）；trackId 未知时给兜底值 */
export function pitLossSeconds(trackId: number | null | undefined): number {
  if (trackId == null || !Number.isFinite(trackId)) return PIT_LOSS_FALLBACK_SECONDS
  return PIT_LOSS_SECONDS[trackId] ?? PIT_LOSS_FALLBACK_SECONDS
}

/**
 * 停稳 + 起步的额外耗时（秒）。
 * ⚠️ 用户 2026-10 明确从 **2s 改成 5s**（后来的规格里凡是说 2s 的地方，均以本常量为准）。
 */
export const PIT_STOP_ACCEL_SECONDS = 5

/** 换胎耗时（秒）——用户指定 30s */
export const TYRE_CHANGE_SECONDS = 30
