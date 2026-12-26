/** 按目标时刻前进，保留采样余量。长时间停顿后只处理当前帧，不追补积压。 */
export class FrameClock {
  #next = 0

  reset() {
    this.#next = 0
  }

  due(now, hz) {
    // 允许浏览器将 16.666...ms 的时间戳舍入到 16.6ms。
    const tolerance = 0.2
    if (now + tolerance < this.#next) return false
    const period = 1000 / hz
    if (!this.#next || now + tolerance >= this.#next + period) this.#next = now
    this.#next += period
    return true
  }
}
