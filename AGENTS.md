# 项目约定（给接手的 AI / 协作者）

## 沟通约定

- **不要用 ✓ / ✗ / ⚠️ / ✅ / ❌ 这类符号标记**（用户明确反馈："看得麻了"）。用普通中文句子表达"对/错/注意"。
- 报告改动时：先说结论，再列改了什么、在哪、怎么验证的；验证过程用普通文字写（如"11 条单测全部通过"），不要用一堆勾叉堆视觉噪音。
- 临时诊断日志、补丁脚本等用完即删，不要留在仓库里；确实需要保留的写进文档。


## 先读什么

- **遥测 / 共享内存 / UDP 广播**：改之前先读 [`ACC-遥测数据参考.md`](ACC-遥测数据参考.md) —— 页面名、字节偏移、单位、读取器协议、以及「加一个字段要改哪 4 处」。
  - 来源考证、端口、社区实现、待确认项：[`ACC-接口文档调研.md`](ACC-接口文档调研.md)
  - 字段级官方说明（可 grep）：[`ACC-SharedMemory官方字段说明.txt`](ACC-SharedMemory官方字段说明.txt)
  - 权威原件：`ACCSharedMemoryDocumentationV1.8.12.pdf`、`SharedMemoryACCS.zip`（官方示例，结构体在 `SharedMemoryACCS/ConsoleApplication1/SharedFileOut.h`）

## 硬性约定

- **遥测窗（Overlays，即覆盖层窗口里的那些组件）**：基座是 `src/components/overlay/BaseOverlayTemplate.vue`，新组件只要在 `src/overlay/registry.ts` 注册一行就会自动出现在管理面板侧边栏。组件写法见 `BaseOverlayWeather.vue`（`defineOptions({ inheritAttrs: false })` + `v-bind="$attrs"`，必填的 `item` 单独声明并显式传入）。
- 覆盖层窗口**没有接 Pinia**（两个窗口共用同一份 localStorage 会互相覆盖）。遥测数据走 `src/overlay/telemetry.ts` 的模块级 reactive，不要改用 Pinia。
- 遥测数据**不要在组件里加 props 传**：组件内部 `useTelemetry()` 自取；需要逐样本（曲线）用 `onTelemetrySample()`。
- **遥测停更时保持最后一帧**：ACC 退出/暂停/回菜单时，主进程只标记停更（`markStale`），**绝不推空快照**；渲染侧也把 `active:false` 的快照挡掉。组件因此不需要为"停更"做特殊处理 —— 只有"从没收到过数据"时才是占位符初值。
- **暂停识别与"最后一个正常帧"**：主进程 `pause-detect.ts`（纯逻辑、带单测）里，连续 800ms（`FROZEN_MS`）只有 `packetId` 在变、或被游戏清零的帧都判为游戏暂停 —— 这两种帧**既不推给界面也不写进 `lastGood`**，所以界面永远冻在最后一个数值正常的帧上。清零判据只看 `tyrePressure`/`tyreCoreTemp` 全 0（或 `brakeTemp`+`padLife` 全 0 且车辆静止）；⚠️ **别拿 `compound == null`、气温/路温当判据** —— 暂停时 `compound` 原始值 0 是合法胎种（映射成 `dry_compound`），早先就是因此漏判、界面停在清零帧上。
- **暂停时隐藏遥测窗**（`overlay.ts` 的 `state.hideWhenPaused`，默认开）：暂停/无数据时 `setGamePaused(true)` → `isSuppressed()` 为真 → `syncWindows()` 直接销毁覆盖层窗口。**只影响渲染，绝不动 `state.items`**，所以回赛道时每个遥测窗的显隐、坐标、层级都会原样恢复（用户要求"记忆下来"）。设置入口：遥测窗管理面板侧边栏顶部「总设置」里的开关（原先在设置页，已按用户要求移走；值存在 `overlay.json`，不在 Pinia 里，避免两处不同步）。同在「总设置」里的还有「全部显示」（全部组件 visible 的总开关，混合态显示为关）和「遥测窗流畅度」（0.3~1.0，localStorage `cc.overlaySmoothness`，OverlayPage 挂载时推给主进程）。
- **管理面板的预览要有数据**：遥测只广播给覆盖层窗口，主窗口里 `useTelemetry()` 永远是空态。管理面板通过 `fillTelemetryPreview()`（`src/overlay/telemetry.ts`）灌静态样例；**新增组件时**如果它依赖某些字段，记得同步补进 `TELEMETRY_PREVIEW`（否则预览里只有这个组件是占位符）。
- **按内容自适应的组件**（例：`BaseOverlaySession.vue`「赛节信息」）：内部用 `width: max-content`、不给任何元素定宽，量到 `offsetWidth/offsetHeight` 后写回 `item.baseWidth/baseHeight`，尺寸真变了才调一次 `useAttrs().onCommit` 落盘（管理面板预览读的是落盘值）。
  ⚠️ **别在组件里 `defineEmits(['commit'])`** —— 声明后 Vue 会把 `onCommit` 从 `$attrs` 摘掉，基座 `v-bind="$attrs"` 转发的拖动提交会断线；用 `useAttrs().onCommit` 直接调。
  ⚠️ **固定内容的小组件也要防"裁切"**（例：`BaseOverlayWeather.vue`）：每个实例的 `baseWidth/baseHeight` 存在 `overlay.json` 里，**改了内部字号/图标尺寸后，用户已拖进覆盖层的老实例不会自动跟上**，而基座 `.cc-overlay-content` 是 `overflow: hidden` → 内容会被裁掉。做法：内容层 `width/height: max-content`，挂载后量一次，**只在内容装不下时把框撑开并回写**（只增不减，免得跟用户手动放大打架）。
- 改了 `native/shm-reader/*.cs` **必须** `pnpm build:reader` 重新编译（产物 `native/out/` 不进版本库）。
- **共享内存给"我"，UDP 广播给"别人"**：自己车的排名/圈速/档位/天气等都在共享内存（Physics/Graphic/Static）里；**车号 `raceNumber`、车手评级 `driverCategory`、组别内名次 `cupPosition`、组别内车数 `cupCarCount`、完整排行榜、会话阶段 共享内存里没有**，只能靠 UDP Broadcasting。监听器已实现并用真实报文验证：`electron/main/acc-broadcast.ts`（注册 → 报名表 → 实时车况 → `getBroadcastMeta()`）。**实测五个坑**：① 从临时端口发注册包到 `127.0.0.1:<port>` 即可，**别去绑定那个端口**；② 注册包第 2 字节是协议版本，**必须是 4**（<4 报 outdated，SDK 文档没写）；③ **ACC 只在启动游戏时读 broadcasting.json**，游戏运行中改配置会一直 `Wrong connection password` → 重启游戏；④ **必须发 `UNREGISTER`（类型 9 + connectionId）释放连接**（`stopBroadcast()` 已做，有协议级单测）—— ACC 会把注册过的连接一直留着，**堆多了之后对新注册完全不应答**（连密码错都不回，界面表现是车号/评级/组别全没了而读取器/配置都正常！），已堆满的只能重启游戏清空；⑤ ⚠️ **报文布局以官方 SDK 为准，不要靠"逐字节对齐"猜**：曾经按旧报文凑出一套偏移（`carId u16@3`/`raceNumber u16@6`/车手个数 `u8@14`），旧构建下**恰好全对**（那时 `teamName` 为空），玩家一有车队名（实测 27 字节）就整体错位 → 车号/评级/组别一起消失。现行解析严格按 SDK：[EmperorCookie/accapi](https://github.com/EmperorCookie/accapi) 的 `structs.py`（`ENTRY_LIST = "iH"+"H"×n`；`ENTRY_LIST_CAR = "HBsiBBHB"` + `Driver×n`；`Driver = "sssBH"`），字符串都是 **u16 长度前缀**。另：**广播 `REALTIME_CAR_UPDATE` 尾部有三个 `Lap` 结构**（最快圈 / 上一圈 / 进行中；完整圈 25B，`splitsCount=0` 的进行中圈 13B），排行榜的圈速列与**正赛的实时无效圈**都靠它 —— 三个坑：① 起点随报文长度变（101B→@38、89B→@41，必须扫描自校验，别写死偏移）；② `lapTimeMs = INT_MAX` 是"暂无成绩"哨兵，按"圈速 30s~600s"校验会把整条链否掉（表现为"别人正常、你自己永远 null"）；③ 放宽后必须再加 `Lap.carIndex`(@+4) == 报文车号(@1) 防误判（仅对两个完整圈）。详见 `ACC-遥测数据参考.md`。另外两条血泪教训：**车 id 域会变**（旧构建 1001 起、新构建 **0** 起），所以**别把 0 当非法值**（`REALTIME_CAR_UPDATE` 里判过 `carIndex === 0` → 把自己那辆车的实时行全丢了）；`drivers[].category` 是 SDK 的 `DRIVER_CATEGORY`（Bronze/Silver/Gold/Platinum，见 `enums.py`），**不是**共享内存的 AM/SILVER/PRO。游戏**每次请求只回一条 `ENTRY_LIST_CAR`**（一辆车一条），而且 **`ENTRY_LIST` 报的车数根本不能信**（实测场上 2 辆报 1、场上 24 辆报 54=整个服务器的报名数），所以：① 报名表请求**两种形式都要发**：SDK 形式 `[10][connectionId i32]`（5 字节）**只回"被关注那辆"车**，必须再加上**按车形式** `[10][connectionId i32][carEntryId u16]`（7 字节；实测这一版一次收到过 51 条条目）并**轮转**（每次 8 条，`ENTRY_REQUEST_WINDOW`），刷新间隔 1.5s —— 少了按车形式就会"车号/评级/组别排名一起没了"；② **必须按"本场还在跑"过滤**（`STALE_CAR_MS = 20s` 内收到过 `REALTIME_CAR_UPDATE`）—— `state.cars` 会残留上一场次的车，实测把真实的组别 `10/21` 算成了 `24/51`；③ 收齐判据 = **本场每辆车都拿到报名条目**，不齐就**不发布**组别名次（退回总排名）；④ 总车数**优先 Graphic `activeCars`(252)**（唯一在每次实测里都对得上的来源：1/2/3/24 辆 ✓），广播条数/本场实时行数兜底、Static `numCars` 最后 —— **绝不取最大值、也绝不混进 Static `numCars`**（前者会显示 `12/54`，后者会让有人退出后总数不降）；⑤ **绝不因为一个车手名字怪/截断就丢掉整条报名条目** —— 条目带着 `modelType`，组别车数靠它统计，丢一条就少算一辆。**赛道数据**：`REQUEST_TRACK_DATA`(11) → `TRACK_DATA`(5) 给**赛道名 + 长度（米）**（= 整条 spline 的米数；2026-10 实测 Valencia = 4005，与真实 4.005 km 一致，且整条报文被完整消费），已接进 `getTrackInfo()` / `getBroadcastStatus().track`，注册后立刻要一次 + 换赛节时立刻重取 + 平时 15s 续订。**秒差与名次**（2026-10 用户要求改为"完全按广播"）：**名次一律用广播 `REALTIME_CAR_UPDATE` 的 `position`(@22)**，正赛也不再自算；**秒差**用报文里的 `delta`(@34, i32)——它是"与**后**一名的差距"，所以要**按名次逐级累加**：例如我 P3、P2 的 delta=+2s、P1 的 delta=+1s → P2 显示 `+2s`、P1 显示 `+3s`（我后面的名次取负号）。**圈差**用广播 `laps` 直接相减（我方用共享内存的绝对圈数，避开广播那行 `laps` 卡在 0 的坑），差整圈时秒差为 `null`、界面显示 `±N L`。**排位/练习**的秒差仍用"与本人最快圈之差"。⚠️ 原本那套"分段跨线自排名 + 实测秒差"（`gap-segments.ts`，常规赛道 30 段/纽北 120 段）已按用户要求**整体删除**，别再引回来。
- **有些组件不允许用户改（「强制设置」）**：常量集中在 `src/overlay/fullscreen.ts`（`FORCED_BY_WIDGET`），**主进程与渲染侧共用同一份**——`electron/main/overlay.ts` 在 `sanitizeItem` / `applyPatch` / `addItem` 以及**两个解锁入口**（`overlay:setAllLocked`、`Ctrl+Alt+L`）之后都会调一次 `applyForcedSettings()`，所以锁定/层级/透明度范围/铺满显示器是"改不动"的（例：锁死 + 固定层级 + 透明度范围 + 铺满显示器）。管理面板用同一个 `forcedSettingsOf()` 把对应控件禁掉、把透明度滑杆限制在可用范围、并用 16:9 图框做预览。**目前没有组件在用（原「全屏刹车」已删除）**，机制保留备用。**新增这类组件**：在 `FORCED_BY_WIDGET` 加一条即可，不要再各写一份。
- **基座的 `background` prop**：默认画那层 `rgba(0,0,0, item.opacity)` 的半透明黑底；**组件自己就是画面内容**时（全屏刹车那种）传 `:background="false"`，否则透明度会把底下的游戏画面压暗。
- **燃油与"还能开多久"这几个值在哪**（2026-10 全部实测确认）：① **剩余油量** = Physics `fuel`(12, float，本机读到 62)；② **每圈平均油耗** = Graphic `fuelXLap`(**1284, float**，本机读到 3.15 L/lap —— 文档早先把 1284 写成 int、把 1316 当成它，都错)；③ 上次加油后已用油 = Graphic `usedFuel`(1324 ✅)；④ **本节总时长/节类型** 共享内存里没有 → 用广播 `REALTIME_UPDATE`(2) 的 `sessionEndTime`/`sessionTime`/`sessionType`（实测 84 字节、**结构体紧凑无填充**：`[type][eventIndex u16]@1[sessionIndex u16]@3[sessionType u8]@5[sessionPhase u8]@6[sessionTime f32]@7[sessionEndTime f32]@11[focusedCarIndex i32]@15`，练习赛是 `-1.0f`）；⑤ **Stint 剩余** = Graphic `DriverStintTimeLeft`(1312)（练习赛 -1000、无限制 65535s 哨兵）；⑥ 服务器规定的**单个 stint 上限**共享内存/广播里都没有 → 只能**观察推算**（记录本场 `DriverStintTimeLeft` 出现过的最大值）。⚠️ `sessionTimeLeft`(Graphic 152) 单位是**毫秒**（不是秒）；⚠️ **节信息这类"与认车无关"的字段，`computeMetaFrom` 的每条 return 路径都要带上**（两条提前返回都漏过一次，界面拿到 `undefined`）。
- **判罚（Penalty）能拿到什么**：共享内存里**只有自己车**的 `Graphic.penalty`(1228, `ACC_PENALTY_TYPE`) + `penaltyTime`(1220, float **秒**) —— 枚举同时给出**类型和原因**：`1..6` 切弯系列、`7..12` 维修区超速系列、`13` 未完成强制进站、**`14` 赛后罚时（`+xx s`，秒数在 `penaltyTime`）**、`15..21` 各种 DSQ/stint、**`22` = 逆行 DSQ（实测值，文档里的 18 已废弃）**；完整翻译表在 `ACC-遥测数据参考.md` §1.6。⚠️ **"Cut 警告次数 x/3" 游戏完全没暴露**（共享内存无字段、广播 `BroadcastingCarEventType` 里也没有 cut 事件），所以「判罚」组件**不显示 cut**（用户要求）：没有判罚时**整块都不渲染，连背景也不画**（基座 `:background="chips.length > 0"` + 内容层 `v-if`），有判罚时才显示**黑底 + 红色圆角 chip**（DT/SG10/SG20/SG30/DSQ/NO BEST/+Ns）。⚠️ 这个组件的尺寸是**精确贴合内容**（不是项目常见的"只增不减"）—— 黑底就是基座背景层，框大于内容会让四边内边距不均（上小下大、左右大）；用户手动缩放改的是 `item.scale`，所以精确贴合不冲突。⚠️ 内容层是 `v-if` 的，量尺寸必须挂在 `watch(chips)`+`nextTick` 上（挂载时无判罚、量不到东西）。 想拿真实次数只剩两条路：① **用 `--probe` 差分**（工具已备好：`node native/probe-diff.cjs cut-0.txt cut-1.txt cut-2.txt` —— 切弯前后各自**把车停稳**再 `--probe`，工具会把"单调递增、增量恒定"的槽位列成候选计数器；1.9 追加区就是这么定位的，推荐）；② 读游戏进程内存（MinHook）。⚠️ **广播这条路已被实测否决**：故意切弯拿到 warning 后，一局 34 条事件只有 `type=5`（`LapCompleted`，`msg` 是圈速字符串）与 `type=4`（`Accident`，`msg` 是 `"#vs. #-1004399936"` 这种 ACC 自己的坏占位符文本，**别解析**），**没有一条 `type=3`（`PenaltyCommMsg`）**——切弯警告不走广播（真被判 DT/SG 时会不会来一条，还没验证）。⚠️ `flag == 6` 只是"正在亮判罚旗"，**不是**判罚类型。
- **往 IPC 传参必须是"原始副本"，不能传 Vue 的响应式对象**（血泪教训）：`invoke`/`send` 用**结构化克隆**，
  而 `ref`/`reactive` 的值是 **Proxy**，克隆时会抛 `Error: An object could not be cloned`。现象极具迷惑性 ——
  界面一切正常、本地状态照常更新，**主进程永远收不到**，且异常容易被 `try/catch` 吞掉（「刹车点」为此排查了好几轮）。
  规矩：传 `[...arr]`、`{ ...obj }` 或 `toRaw(x)`；返回给渲染侧的对象也不要把 Proxy 塞回去。
- **别用 PowerShell 改含中文的文件**（血泪教训）：`Set-Content` / `Out-File` 会按 ANSI 读、按 UTF-8 写，把中文注释和字符串**打成乱码并吞掉字符**（连引号都可能吃掉导致编译不过，且只能部分还原）。改文件一律用 `write` / `edit` 工具；确实要用脚本处理，就用 Node 的 `fs.readFileSync(p,'utf8')` + `writeFileSync(p, text, 'utf8')`，PowerShell 里至少显式 `[System.IO.File]::WriteAllText($p,$t,(New-Object System.Text.UTF8Encoding($false)))`。
- **ACC 的 `broadcasting.json` 是 UTF-16LE 无 BOM**：读写都要按编码判断（`decodeConfigBuffer` / `encodeConfigText`），写回沿用原编码；否则会被当成坏 JSON 重写，把用户密码冲掉。
- 「当前 Stint 驾驶时长/圈数」**不能直接读**：官方 `DriverStintTimeLeft`/`DriverStintTotalTimeLeft`（Graphic 1312/1308）实测单人模式是 **-1000 哨兵**，而且语义是"还能开多久"。要用 `src/overlay/stint.ts` 自己累计（首帧对齐基线、断流不计时、圈数倒退重置）。
- **别让用户手改 ACC 的配置文件**：UDP 广播要靠 `文档/Assetto Corsa Competizione/Config/broadcasting.json`（`updListenerPort` >0 才算打开），应用**每次启动**都会用 `electron/main/acc-broadcast-config.ts` 检查并静默补齐。规矩：**端口合法就一个字都不改**（改端口会打断用户其它读广播的插件）、只补那三个键并保留文件里其它键、改已存在的文件前留一份 `.cc-backup`（已有备份不覆盖）、**永不抛异常**（读写失败静默放弃）。注意 ACC 只在**启动游戏**时读它，补齐后要重启游戏才生效。
- 共享内存读取**只按偏移读需要的字段**，不要为了省事整页解析 —— 社区流传的 struct 大小互相矛盾，整页解析会被尾部字段变化坑到。
- **别拖慢游戏（2026-11 治"开遥测窗 20 分钟后掉帧 / 1% low 差 / 偶发卡 0.3s"时定下的规矩）**：
  ① **不改任何进程优先级**（本应用、游戏、读取器一律系统默认；原先的"游戏提到高于标准、本应用降到低于标准"已按用户要求删除）；
  ② **正式代码不打日志、不写诊断文件**（原先 `%TEMP%\cc-broadcast-diag.log` 每秒同步追加、跑一场能涨到 20MB+）—— 临时诊断照 AGENTS 开头的规矩用完即删；
  ③ **游戏进程探测全应用只有一处**：`electron/main/game-process.ts`（tasklist；读取器数据在流动时 30s 一次、停更或没在读时 3s 一次，由 `telemetry.ts` 的 `markStale`/`markRunning`/`stopReader` 切档），遥测和 ACC Connector 都订阅它，**别再各自起 tasklist**（原先三处合计约每秒一次进程创建）；
  ④ **主进程运行期不做同步磁盘 IO**：`overlay.json`、`brake-points.json` 平时走 `fs.promises`（写入串成链保证顺序），只有退出路径（`before-quit`/`will-quit`）用同步写；
  ⑤ **遥测推送是增量协议**：`telemetry:data` 只带变了的字段（`src/overlay/sameValue.ts` 结构比较，别再 `JSON.stringify` 做变更检测），排行榜走 `telemetry:leaderboard`，覆盖层窗口订阅好后发 `telemetry:sync` 拿全量；渲染侧按值合并（值没变的数组/对象不写回 reactive）。加字段不用碰协议，照参考文档 §3.4 即可；
  ⑥ 置顶心跳 5s 一次（`REASSERT_INTERVAL_MS`；失顶检测不到，所以只能定时重断言，但别压到 1s）；光标命中检测用按 z 排好序的缓存（`hitItemsFor`，`syncWindows` 时失效），别在 40ms 轮询里克隆/排序。

## 验证习惯

- 类型检查不在构建链里（项目本身带一批历史类型错误）。改动后用 `pnpm exec vue-tsc --noEmit`，**只关注自己碰过的文件是否新增报错**。
- 原生侧改动：`node native/build-shm-reader.cjs` 能编过即可；真正的数据正确性靠 `smVersion` 自检 + 数值合理性检查（见参考文档 §1.5）。
- 改完覆盖层/面板后建议真的跑一次 `pnpm dev` 看效果（透明置顶窗口里的渲染错误只有在运行时才看得到；覆盖层渲染进程的 console 已不再转发到主进程终端，排查时临时在 `createOverlayWindow` 里挂 `console-message` 转发，用完删掉）。⚠️ 别在用户游戏开着时随手起停应用做实验：强杀进程不会发广播 `UNREGISTER`，ACC 里会留下一条死连接（堆多了要重启游戏）。
- ⚠️ **别用 `git worktree` + 目录联接（junction）共享 `node_modules` 做对照实验**：`git worktree remove --force` 会**顺着联接删真正的 `node_modules`**（2026-11 踩过：删掉了 `.bin` 和几个包，靠 `pnpm install --frozen-lockfile` 修回）。要清理先用非递归方式只删联接本身。
