/**
 * 车型 id → 厂商 → 车队 logo 图片 URL。
 * 由「排行榜」与「全场最快圈」共用（原先各自复制了一份）。
 */
import carData from '@/utils/carData'

const manufacturerById = new Map<number, string>()
for (const group of Object.values(carData as Record<string, Record<string, { id?: number; manufacturer?: string }>>)) {
  for (const car of Object.values(group)) {
    if (car?.id != null && car.manufacturer) manufacturerById.set(car.id, car.manufacturer)
  }
}

const logoModules = import.meta.glob('@/assets/carLogos/*.png', { eager: true, query: '?url', import: 'default' }) as Record<string, string>
const logoUrlByManufacturer = new Map<string, string>()
for (const [file, url] of Object.entries(logoModules)) {
  const name = file.split('/').pop()?.replace(/\.png$/i, '')
  if (name) logoUrlByManufacturer.set(name.toLowerCase(), url)
}

/** 车型数字 id → 厂商 logo 的 URL；查不到返回 null（界面用 `?` 兜底） */
export function logoOf(carId: number | null | undefined): string | null {
  if (carId == null) return null
  const mfr = manufacturerById.get(carId)
  return mfr ? (logoUrlByManufacturer.get(mfr.toLowerCase()) ?? null) : null
}

/** 车型数字 id → 厂商名（查不到返回 null） */
export function manufacturerOf(carId: number | null | undefined): string | null {
  if (carId == null) return null
  return manufacturerById.get(carId) ?? null
}
