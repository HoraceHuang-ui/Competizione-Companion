// node --test tests/overlay-performance.test.mjs
import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { EventEmitter, once } from 'node:events'
import dgram from 'node:dgram'
import { createServer } from 'vite'
import { FrameClock } from '../src/overlay/frameClock.js'

// 只使用 Vite 的 TypeScript 加载器，不启动 Electron 或访问游戏配置。
const loader = await createServer({
  configFile: false,
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
})
after(() => loader.close())
const { initBroadcast, stopBroadcast, getBroadcastStatus } =
  await loader.ssrLoadModule('/electron/main/acc-broadcast.ts')
const config = { port: 9000, connectionPassword: '', commandPassword: '' }
const registered = id => Buffer.from([1, id, 0, 0, 0, 1, 0, 0, 0])

function simulate(t) {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'], now: 100000 })
  const sent = []
  const socket = new EventEmitter()
  socket.bind = (_, __, ready) => ready()
  socket.send = (payload, port, host, done) => {
    sent.push(payload)
    done()
  }
  socket.close = () => {}
  initBroadcast({ config, socketFactory: () => socket })
  t.after(() => stopBroadcast())
  return {
    sent,
    receive: packet => socket.emit('message', packet),
    tick: ms => t.mock.timers.tick(ms),
    types: () => sent.map(packet => packet[0]),
  }
}

test('无响应时每 10 秒只重试一次，失败回包不能触发业务请求', t => {
  const { receive, tick, types } = simulate(t)
  receive(Buffer.from([1, 9, 0, 0, 0, 0, 0]))
  for (let n = 0; n < 60; n++) tick(500)
  assert.deepEqual(types(), [1, 1, 1, 1])
  receive(registered(7))
})

test('静默后先释放旧连接，注册确认前不再拿旧 ID 拉取数据', t => {
  const { receive, tick, types, sent } = simulate(t)
  receive(registered(42))
  receive(registered(42))
  assert.deepEqual(types(), [1, 10, 11])
  tick(8500)
  assert.deepEqual(types().slice(-2), [9, 1])
  assert.equal(sent.at(-2).readInt32LE(1), 42)
  assert.equal(getBroadcastStatus().connectionId, null)
  const count = sent.length
  receive(Buffer.from([4, 42, 0, 0, 0, 1, 0, 0, 0]))
  tick(2000)
  assert.equal(sent.length, count)
  receive(registered(43))
  assert.deepEqual(sent.slice(-2).map(b => b.readInt32LE(1)), [43, 43])
})

test('报名表无回环，每轮最多八辆，收齐后降频，新车到达补拉', t => {
  const { receive, tick, sent } = simulate(t)
  receive(registered(42))
  const car = id => {
    const b = Buffer.alloc(38)
    b[0] = 3
    b[1] = id
    receive(b)
  }
  for (let i = 0; i < 100; i++) receive(Buffer.from([4, 42, 0, 0, 0, 1, 0, 0, 0]))
  for (let i = 0; i < 12; i++) car(i)
  assert.equal(sent.length, 3)
  tick(1500)
  assert.equal(sent.length, 3 + 1 + 8)
  for (let i = 0; i < 12; i++) {
    const entry = Buffer.alloc(21)
    entry[0] = 6
    entry[1] = i
    entry[3] = 32
    receive(entry)
  }
  assert.equal(getBroadcastStatus().entries, 12)
  for (let i = 0; i < 14; i++) { tick(500); car(0) }
  assert.equal(sent.length, 12)
  car(22)
  assert.equal(sent.length, 14)
  assert.equal(sent.at(-1).readUInt16LE(5), 22)
})

test('真实 UDP 回环可以收到连接 42 的完整注销包', { timeout: 3000 }, async t => {
  const server = dgram.createSocket('udp4')
  t.after(async () => { await stopBroadcast(); server.close() })
  server.bind(0, '127.0.0.1')
  await once(server, 'listening')
  const next = once(server, 'message')
  initBroadcast({ config: { ...config, port: server.address().port } })
  const [msg, client] = await next
  assert.equal(msg[0], 1)
  const released = new Promise(resolve => server.on('message', b => {
    if (b[0] === 9) resolve(b)
  }))
  const requests = once(server, 'message')
  server.send(registered(42), client.port, client.address)
  await requests
  await stopBroadcast()
  assert.equal((await released).toString('hex'), '092a000000')
})

test('关闭后晚到的注册确认也会注销', async t => {
  const { receive, types } = simulate(t)
  const closed = stopBroadcast()
  receive(registered(9))
  await closed
  assert.deepEqual(types(), [1, 9])
  assert.equal(getBroadcastStatus().running, false)
})

test('切换赛节保留同场车辆，切换事件清空旧车并重取名单', t => {
  const { receive, types } = simulate(t)
  receive(registered(1))
  const session = Buffer.alloc(19)
  session[0] = 2
  session[1] = 4
  receive(session)
  const car = Buffer.alloc(38)
  car[0] = 3
  receive(car)
  session[3] = 1
  receive(session)
  assert.equal(getBroadcastStatus().cars, 1)
  session[1] = 5
  receive(session)
  assert.equal(getBroadcastStatus().cars, 0)
  assert.deepEqual(types().slice(-2), [10, 11])
})

test('停止订阅后不再定时重试或接受旧报文', async t => {
  const { receive, tick, types } = simulate(t)
  receive(registered(5))
  await stopBroadcast()
  receive(registered(5))
  tick(30000)
  assert.deepEqual(types(), [1, 10, 11, 9])
  assert.equal(getBroadcastStatus().connectionId, null)
})

test('模拟 54 辆车连续行驶 30 分钟，没有重复注册或请求累积', t => {
  const { receive, sent, tick, types } = simulate(t)
  receive(registered(1))
  const cars = Array.from({ length: 54 }, (_, i) => {
    const entry = Buffer.alloc(21)
    entry[0] = 6
    entry[1] = i
    entry[3] = 32
    receive(entry)
    const update = Buffer.alloc(38)
    update[0] = 3
    update[1] = i
    update.writeUInt16LE(i + 1, 22)
    return update
  })
  for (let minute = 0; minute < 30; minute++) {
    const before = sent.length
    for (let n = 0; n < 600; n++) {
      cars.forEach(receive)
      tick(100)
    }
    // 每 15 秒发 1 条赛道请求、1 条全表请求和 8 条按车请求。
    assert.equal(sent.length - before, 40)
  }
  assert.equal(types().filter(type => type === 1).length, 1)
  assert.equal(getBroadcastStatus().cars, 54)
})

test('HUD 帧调度不改全局 rAF，同批取消和下一帧重排均有效', async t => {
  const { requestOverlayFrame, cancelOverlayFrame } = await loader.ssrLoadModule('/src/overlay/raf.ts')
  let next
  const native = fn => { next = fn; return 1 }
  globalThis.window = { requestAnimationFrame: native, cancelAnimationFrame: () => { next = null } }
  t.after(() => { delete globalThis.window })
  const seen = []
  requestOverlayFrame(() => {
    seen.push(1)
    cancelOverlayFrame(second)
    requestOverlayFrame(() => seen.push(3))
  })
  const second = requestOverlayFrame(() => seen.push(2))
  next(0)
  assert.deepEqual(seen, [1])
  next(16.6)
  assert.deepEqual(seen, [1, 3])
  assert.equal(window.requestAnimationFrame, native)
})

test('一分钟推送和绘制频率保持目标值，长时间暂停后不会补发', () => {
  for (const [step, hz] of [[16, 30], [32, 15], [53, 9], ...[60, 120, 144, 165, 240].map(v => [1000 / v, 60])]) {
    const clock = new FrameClock()
    let count = 0
    for (let n = 0; n < Math.round(60000 / step); n++) {
      if (clock.due(Math.round(n * step * 10) / 10, hz)) count++
    }
    assert.ok(Math.abs(count - 60 * hz) <= 1, String([step, hz, count]))
    assert.equal(clock.due(90000, hz), true)
    assert.equal(clock.due(90001, hz), false)
  }
})
