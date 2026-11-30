# ACC 遥测 / UDP / 共享内存 / WebSocket 接口文档调研

调研日期：本次会话。来源优先级：Kunos 官方论坛（assettocorsa.net/forum）> 官方 Server Admin Handbook > 社区实现。
标注约定：**[官方]** = Kunos 员工/官方发布；**[社区]** = 玩家逆向或第三方实现；**[未验证]** = 未取得一手证据。

> 📌 **要写代码就看 [ACC-遥测数据参考.md](ACC-遥测数据参考.md)**：那里是精确到字节偏移、单位、编码规则、以及「加一个字段要改哪 4 处」的速查表。本文负责来源考证、端口、社区实现与待确认项。
> 字段级官方说明已抽成可 grep 的 [ACC-SharedMemory官方字段说明.txt](ACC-SharedMemory官方字段说明.txt)（880 个单元格：类型 / 字段名 / 官方说明）。

---

## 0. 结论速览

| 你问的 | 结论 |
|---|---|
| ACC 遥测数据接口 | 只有两条：**Windows 共享内存** 和 **UDP Broadcasting API**。没有第三条。 |
| UDP 端口 | **两套互不相干的接口，别混**：<br>① Broadcasting（客户端侧）`Documents/Assetto Corsa Competizione/Config/broadcasting.json` → `updListenerPort`（Kunos 原文如此拼写），示例默认 **9000**，ACC 是监听方。<br>② 专用服务器 `configuration.json` → `udpPort`/`tcpPort`，手册示例 **9201**，实际出厂日志为 **UDP 9231 / TCP 9232**；所有 ACC 服务器还在 **UDP 8999** 监听 LAN 发现。 |
| 共享内存 | **有官方文档**：论坛主帖附 `ACCSharedMemoryDocumentationV1.8.12.pdf` + 示例工程 `SharedMemoryACCS.zip`。最新版本 **V1.8.12**，之后未更新。 |
| WebSocket | **完全没有官方 WebSocket**。ACC 永不输出 `ws://`，必须自己外挂 bridge（共享内存或 UDP → ws）。 |
| 官方协议规格书 | **不存在**。Kunos 版主 Minolin 亲口说没有正式文档，唯一"真相来源"是随游戏发布的 C# 文件 `sdk/broadcasting/Sources/ksBroadcastingNetwork/BroadcastingNetworkProtocol.cs`。 |

### 0.1 本项目需求 → 数据来源映射（结论：共享内存与 UDP **缺一不可**）

目标：用 Electron 透明覆盖层在 ACC 之上显示「车手输入 / 车辆状态 / 排名」。

| 要显示的内容 | 唯一可行来源 | 关键字段 |
|---|---|---|
| **车手输入**：油门/刹车/离合/转向/档位/转速/速度、TC·ABS **是否介入** | **只有共享内存**（Physics） | `gas` `brake` `clutch` `steerAngle` `gear` `rpms` `speedKmh` `brakeBias` `pitLimiterOn`；`tc`/`abs`（0/1 介入标志，**不是档位**） |
| **车辆状态**：油量/油耗/可跑圈、四轮胎温胎压、刹车温度、损伤、TC·ABS **档位**、旗语、雨量、抓地、进站 | **共享内存**（Physics + Graphic） | `fuel` `fuelXLap` `fuelEstimatedLaps` `tyreCoreTemperature[4]` `wheelsPressure[4]` `brakeTemp[4]` `carDamage[5]` `tyreCompound` `TC` `TCCut` `ABS` `EngineMap` `flag` `penalty` `trackGripStatus` `rainIntensity(+In10min/In30min)` `isInPit`/`isInPitLane` |
| **自己的排名 / 计时** | **共享内存**（Graphic 就够） | `position` `completedLaps` `numberOfLaps` `iCurrentTime`/`iLastTime`/`iBestTime`（**毫秒整数版，别解析字符串版**） `lastSectorTime` `currentSectorIndex` `deltaLapTime`/`estimatedLapTime` `sessionTimeLeft` `normalizedCarPosition` |
| **其他车 / 完整排行榜 / 判罚事件** | **必须走 UDP Broadcasting** | `REALTIME_CAR_UPDATE` + `ENTRY_LIST`/`ENTRY_LIST_CAR`；**广播里没有任何人的油门/刹车/转向/轮胎** |
| 会话阶段 `SessionPhase` | **UDP**（共享内存里没有） | — |

> 一句话：**共享内存给"我"，广播给"别人"**。只做一条必然缺数据。
> 补充：`Local\acpmf_*` 是全局内存映射，**同一会话内任意进程都能直接打开，不需要注入游戏**。

---

## 1. 官方来源清单

| 来源 | 性质 | 内容 / 状态 |
|---|---|---|
| [DOCS - ACC Shared Memory Documentation · 59965](https://www.assettocorsa.net/forum/index.php?threads/acc-shared-memory-documentation.59965/) | **[官方]** Fernando Barbarossa (KS Dev Team)，ACC Blog 子论坛，26 页 | 共享内存唯一官方文档帖 + 更新日志。附件：`SharedMemoryACCS.zip`(1.1MB 示例工程)、`ACCSharedMemoryDocumentationV1.8.12.pdf`(479KB) |
| [Let's talk about broadcasting (programmer's thread) · 53826](https://www.assettocorsa.net/forum/index.php?threads/lets-talk-about-broadcasting-programmers-thread.53826/) | **[官方]** 版主 Minolin 开帖，15 页 | 最权威的广播接口讨论；确认 UDP 双向二进制、无正式文档、协议定义在 C# 源码 |
| [Let's talk about broadcasting (user's thread) · 53828](https://www.assettocorsa.net/forum/index.php?threads/lets-talk-about-broadcasting-users-thread.53828/) | **[官方]** Minolin | `broadcasting.json` 三个键 + 示例 `updListenerPort: 9000`；测试客户端 `sdk\broadcasting\Testclient\ksBroadcastingTestClient.exe` |
| [MULTIPLAYER - Broadcasting & Company · 53788](https://www.assettocorsa.net/forum/index.php?threads/broadcasting-company.53788/) | **[官方博客]** Minolin | Broadcasting SDK v1 功能：实时计时、镜头/HUD 控制、即时回放、多客户端模型 |
| [The Server Admin Handbook thread · 58245](https://www.assettocorsa.net/forum/index.php?threads/the-server-admin-handbook-thread.58245/) + [官方 PDF（G-Portal 镜像）](https://cdn.g-portal.com/ServerAdminHandbook_v8.pdf) | **[官方 PDF]** | 唯一官方服务器端口文档，含 `configuration.json` 章节、UDP 8999 LAN 发现。**已下载：[handbook.pdf](handbook.pdf)、全文 [handbook.txt](handbook.txt)** |
| [How do telemetry apps get their data? · 73281](https://www.assettocorsa.net/forum/index.php?threads/how-do-telemetry-apps-get-their-data.73281/) | [社区] | 社区共识："Shared memory + Broadcast 两条路" |
| [ACC Broadcast API Documentation · 69330](https://www.assettocorsa.net/forum/index.php?threads/acc-broadcast-api-documentation.69330/) | [社区] 提问，**官方无回复** | 反证：官方协议文档确实不存在 |
| [ACC broadcast docs · 72487](https://www.assettocorsa.net/forum/index.php?threads/acc-broadcast-docs.72487/) | [社区] | 回答 "It's not documented as such"，指向 53826 |
| [Accessing Full Car Data from a Session · 74735](https://www.assettocorsa.net/forum/index.php?threads/accessing-full-car-data-from-a-session.74735/) | [社区] | 结论：其他车的基础数据用 Broadcast UDP；**拿不到其他车的油门/刹车/转向遥测** |
| [How to create an ACC dedicated Server (Guide) · 53123](https://www.assettocorsa.net/forum/index.php?threads/how-to-create-an-acc-dedicated-server-guide.53123/) | [社区] 但含真实服务器日志 | 日志原文 `Listening to TCP 9232 \| UDP 9231` |
| [Pitwall - web-based live-timing for ACC · 64812](https://www.assettocorsa.net/forum/index.php?threads/pitwall-web-based-live-timing-for-acc.64812/) | [社区/商业] | 唯一浏览器端 ACC 工具（闭源 exe → 云 → 浏览器） |
| [ACC Shared Memory Example · 63922](https://www.assettocorsa.net/forum/index.php?threads/acc-shared-memory-example.63922/) | 存在但**匿名 403**（需登录） | 与 59965 的示例工程同源 |
| [Shared Memory or UDP Reference for ACC ? · 51126](https://www.assettocorsa.net/forum/index.php?threads/shared-memory-or-udp-reference-for-acc.51126/)、[Keyboard support ... UDP for telemetry Apps · 69413](https://www.assettocorsa.net/forum/index.php?threads/keyboard-support-for-console-and-udp-for-telemetry-apps.69413/) | **匿名 403** | 需登录才能读 |
| [Programming Language - Apps - GUI Themes 子论坛](https://www.assettocorsa.net/forum/index.php?forums/programming-language-apps-gui-themes.22/) | [官方论坛] | 置顶参考帖**全是 AC 时代**（Shared Memory Reference、AC UDP Remote Telemetry），**没有 ACC 置顶帖** |
| [AC EVO Telemetry: Physics/Static/Graphics Shared Memory Documentation · 74078](https://www.assettocorsa.net/forum/index.php?threads/telemetry-physics-static-and-graphics-shared-memory-documentation.74078/) | [官方] 2025-01，匿名 403 | 继任作 AC EVO 也走共享内存，仍无 UDP 正式规范 |

> 论坛自带搜索需登录（返回 "You must be logged in"），本次改用 `site:` 检索 + 直接抓线程正文验证。

---

## 2. 接口一：共享内存（玩家本车遥测）

三个 memory-mapped region（精确名称，多个独立 wrapper 一致）：

| Region | 结构体 | 频率 |
|---|---|---|
| `Local\acpmf_physics` | `SPageFilePhysics` | 高频（约 FFB 级，实测可达 ~400 Hz） |
| `Local\acpmf_graphics` | `SPageFileGraphic` | 约 50 Hz |
| `Local\acpmf_static` | `SPageFileStatic` | 会话内基本不变 |

> 字节大小 Kunos 未在论坛给出：`acc_shared_memory_rs` 0.7.0 用 800/1588/784，论坛用户自建 struct 报 800/852/688 ——**以官方 PDF 或自己 struct 的 sizeof 为准**，这也是最容易踩坑的地方。

**最有用字段**（官方命名）：

- Physics：`speedKmh`、`rpms`、`gear`、`gas`、`brake`、`clutch`、`steerAngle`、`fuel`、`velocity[3]`、`accG[3]`、`localVelocity[3]`、`localAngularVel[3]`、`heading/pitch/roll`、`wheelsPressure[4]`、`tyreCoreTemperature[4]`、`brakeTemp[4]`、`suspensionTravel[4]`、`wheelSlip[4]`、`tc`/`abs`（**0/1 = 正在介入，不是档位**）、`brakeBias`、`carDamage[5]`、`pitLimiterOn`、`turboBoost`、`airTemp`、`roadTemp`、`waterTemp`、`finalFF`、`tyreContactPoint/Normal/Heading[4]`
- Graphic：`packetId`（**判新关键**）、`status`、`session`、`currentTime/lastTime/bestTime/split`（字符串）+ `iCurrentTime/iLastTime/iBestTime`(ms)、`completedLaps`、`position`、`currentSectorIndex`、`lastSectorTime`、`numberOfLaps`、`sessionTimeLeft`、`normalizedCarPosition`、`tyreCompound`、`isInPit`/`isInPitLane`、`penaltyTime`、`flag`、`penalty`、`mandatoryPitDone`、`TC`/`TCCut`（**TC 档位**）、`ABS`、`EngineMap`、`fuelXLap`、`usedFuel`、`fuelEstimatedLaps`、`deltaLapTime`、`estimatedLapTime`、`isValidLap`、`trackStatus`、`trackGripStatus`、`rainIntensity(+In10min/In30min)`、`rainTyres`、`windSpeed/Direction`、`Clock`、`globalYellow*/White/Green/Chequered/Red`、`mfdTyreSet`/`mfdFuelToAdd`/`mfdTyrePressure[4]`、`currentTyreSet`/`strategyTyreSet`、`driverStint*TimeLeft`
- Static：`smVersion`、`acVersion`、`numCars`、`carModel`、`track`、`playerName/Surname/Nick`、`sectorCount`、`maxRpm`、`maxFuel`、`penaltiesEnabled`、`aid*`、`pitWindowStart/End`、`isOnline`、`dryTyresName`/`wetTyresName`

**PDF 图例**：**绿色 = ACC 会填值，红色 = ACC 不使用**；`*` = 同信息出现在多处。

**官方列为「ACC 不使用 / 恒为 0」的字段**（帖子 2019-09-10 由 Ensi Ferrum 给出，与 CrewChief 的 `NOT_SET_` 前缀一致）：

- Physics：`wheelLoad[4]`、`tyreWear[4]`、`tyreDirtyLevel[4]`、`camberRAD[4]`、`drs`、`cgHeight`、`numberOfTyresOut`、`kers*`、`ers*`、`rideHeight[2]`、`ballast`、`airDensity`、`performanceMeter`、`engineBrake`、`tyreTempI/M/O[4]`、`P2P*`、`currentMaxRpm`、`mz/fx/fy[4]`、`slipRatio[4]`、`slipAngle[4]`、`tcinAction`、`absInAction`、`tyreTemp[4]`
- Graphic：`replayTimeMultiplier`
- Static：`maxTorque`、`maxPower`、`suspensionMaxTravel[4]`、`tyreRadius[4]`、`maxTurboBoost`、`deprecated_1/2`、`hasDRS/ERS/KERS`、`kersMaxJ`、`engineBrakeSettingsCount`、`ersPowerControllerCount`、`trackSplineLength`、`trackConfiguration`、`ersMaxJ`、`isTimedRace`、`hasExtraLap`、`carSkin[33]`、`reversedGridPositions`

> ⚠️ 有矛盾，勿当定论：CrewChief 注释称 `tyreTemp[4]` 实际有值（是 `tyreCoreTemperature` 的副本）。

**V1.8.12 新增字段**（旧示例 struct 里没有，需自行在尾部追加）：`brakePressure[4]`、`frontBrakeCompound`、`rearBrakeCompound`、`padLife[4]`、`discLife[4]`、`ignitionOn`、`starterEngineOn`、`isEngineRunning`、`kerbVibration`、`slipVibrations`、`gVibrations`、`absVibrations`（有用户报告 `absVibrations` 恒 0）。

**官方明确承认的共享内存缺陷**：

1. **无法检测游戏退出**——退出后共享内存停止更新且一直停在 `AC_LIVE`；也无法检测 Esc 菜单/车库/暂停（只能靠 `SessionPhase` + `inPitlane` 近似）。→ 实现时务必自己加**心跳超时 / 进程检测**兜底。
2. **只有玩家本车数据**：`carCoordinates[60][3]`、`carID[60]`、`activeCars`/`carCount` 数值**不可信**；其他车/车手信息必须走 UDP Broadcasting。
3. 部分信息只能靠 UDP：`isValidLap` 在比赛中几乎恒 true（切弯不置 false）（**注**：「排名&圈速」组件现在按这个字段做"无效圈"红闪 + 红字提示，见 `ACC-遥测数据参考.md` §3.2；正因为这里这条旧结论，它可能只在真正被判无效圈时才亮）；`SessionPhase` 来自 UDP。
4. 无变更通知机制，只能轮询 `packetId`。
5. `acVersion` 长期停在 1.7；`penalty` 枚举 DSQ wrong way 实际为 **22**（文档的 18 已废弃）。

**示例工程 / SDK**：官方 `SharedMemoryACCS.zip`（含 `SharedMemoryExample.exe`，因用 `GetAsyncKeyState` 被部分杀软误报）；UDP SDK 随 **ACC Dedicated Server** 发布，路径 `SteamApps\common\Assetto Corsa Competizione\sdk\broadcasting\Sources`。

---

## 3. 接口二：UDP Broadcasting API（其他车 / 判罚 / 转播）

**配置**：`Documents/Assetto Corsa Competizione/Config/broadcasting.json`

```json
{ "updListenerPort": 9000, "connectionPassword": "", "commandPassword": "" }
```

> 键名 `updListenerPort` 是 Kunos 自己的拼写错误（不是 `udp`），照抄即可。**ACC 客户端是 UDP 监听方**，你的程序主动发往 `IP:updListenerPort`。测试客户端默认期望 9000。

**怎么"打开"（重要）**：

- 这个文件**默认可能不存在**；`updListenerPort` 为 **0 = 广播关闭**，必须设成 1..65535 的端口（社区常用 **9000**）才会广播。
- `connectionPassword` / `commandPassword` 是**读写权限口令**：注册时必须带上与文件里**一致**的值（`connectionPassword` 只读、有 `commandPassword` 才能下发命令）；留空则注册用空串，也能收到数据。
- **ACC 只在启动游戏时读这个文件** —— 改完要**重启游戏**才生效（不是重启我们的应用）。
- 本地客户端（单人/在线都算）只要打开了这个开关，就会往那个端口广播；多个程序抢同一个 UDP 端口时只有一个能收（Windows 同一端口重复 bind 的行为不一定可靠），所以**不要随意改用户已经设好的端口**。
- 本项目**不再让用户手改**：应用每次启动都会检查一遍并静默补齐（`electron/main/acc-broadcast-config.ts`，原则见 `ACC-遥测数据参考.md` §3.2 的对应行）。

**本项目实测到的几个关键点（2026-10，本机 ACC 1.9 客户端在赛道上）**：

1. **不需要绑定配置里的端口**：从临时端口把注册包发到 `127.0.0.1:<updListenerPort>`，游戏会把回包发回**发送方地址**（实测收到 `REGISTRATION_RESULT`）→ 不会和用户其它读广播的插件抢端口 ✓
2. **注册包第 2 个字节是协议版本号**（SDK 文档里没写，是靠错误信息二分出来的）：
   - 版本 0/1/2/3 → `Your broadcasting control app is outdated`
   - **版本 4 → 通过版本检查** ✓（再往后才轮到密码校验）
3. **密码必须与"游戏启动时读到的"那一份一致**：实测游戏运行中改 `broadcasting.json` 后注册会一直报 `Wrong connection password`（把文件里的几个候选值塞满各个字符串位也一样）→ **ACC 只在启动游戏时读该文件，改完要重启游戏**。所以监听器要能容错重试（`electron/main/acc-broadcast.ts` 每 10s 重试一次注册）。
4. ⚠️ **连接必须显式注销，否则游戏会被"堆死"**：ACC 会把注册过的连接一直留着，只有收到 `UNREGISTER_COMMAND_APPLICATION`（类型 9 + connectionId）才释放。实测连接堆多了之后，游戏对新注册**完全不应答**（连"密码错"的回包都没有，`packets.result` 恒为 0）→ 界面表现是车号/评级/组别全没了，但读取器与配置文件都正常。`acc-broadcast.ts` 的 `stopBroadcast()` 现在会发注销包（有协议级单测：`UNREGISTER` 带 connectionId ✓），可防以后再堆积；**已经堆满的要重启一次游戏**清空。
5. ✅ **报文布局与官方 SDK 完全一致（2026-10 用两代真实报文逐字节复核后确认）**：`ENTRY_LIST` = `[type][connectionId i32][车数 u16][车 id u16 × 车数]`；`ENTRY_LIST_CAR` = `[type][carEntryId u16][modelType u8][teamName(u16 长度+字节)][raceNumber i32][cupCategory u8][currentDriverIndex u8][nationality u16][车手个数 u8]` + 每位车手 `[firstName][lastName][shortName]`（都是 u16 长度+字节）+ `category u8` + `nationality u16`。参考实现：[EmperorCookie/accapi](https://github.com/EmperorCookie/accapi) 的 `src/accapi/structs.py`（`EntryList.receive_args = "iH"+"H"×n`、`EntryListCar = "HBsiBBHB"`、`Driver = "sssBH"`）与 `enums.py`。
   ⚠️ **别再按"实测偏移"猜**：早先我从旧报文里逐字节对齐出一套偏移（`carId u16@3`、`raceNumber u16@6`、车手个数 `u8@14`），它在**旧构建**上恰好全对 —— 因为那时 `teamName` 是空字符串、各字段紧挨着；一旦玩家有车队名（实测 `HerMess Racing-Token OTAKUS`，27 字节），后面全部错位，表现就是**车号/评级/组别排名一起消失**（界面看起来像"广播没连上"，其实 `packets.result`/注册都正常）。
   ⚠️ **车 id 域是会变的**：旧构建从 1001 起，新构建从 **0** 起（实测 `playerCarID` = 0 且与广播 `carEntryId` 同域）。所以**任何解析器都不能把 0 当非法值** —— 踩过一次：`REALTIME_CAR_UPDATE` 里 `if (carIndex === 0) return null` 把玩家自己的实时行全丢了，组别内名次因此永远算不出来。
   ⚠️ **`drivers[].category` 是 SDK 的 `DRIVER_CATEGORY`**（`{0: Bronze, 1: Silver, 2: Gold, 3: Platinum, 255: Unknown}`），**不是**共享内存那套 AM/SILVER/PRO；界面三档映射：Bronze→AM、Silver→SILVER、Gold/Platinum→PRO（实测同一位玩家在不同赛节取到过 3 和 1）。
6. 报文类型（收到过的）：`1 REGISTRATION_RESULT` ✓；其余（`REALTIME_UPDATE`/`REALTIME_CAR_UPDATE`/`ENTRY_LIST`/`ENTRY_LIST_CAR`）要先注册成功才会来。

**握手流程**（必须先注册才收得到数据）：

1. 客户端 → `REGISTER_COMMAND_APPLICATION`（displayName、connectionPassword、**updateInterval 毫秒**、commandPassword）
2. ACC → `REGISTRATION_RESULT`（connectionId、success、isReadOnly、errorMessage）
3. 客户端 → `REQUEST_ENTRY_LIST` / `REQUEST_TRACK_DATA`（带 connectionId）
4. ACC 按 updateInterval 周期推送

- **入站消息**：`REGISTRATION_RESULT`、`REALTIME_UPDATE`、`REALTIME_CAR_UPDATE`、`ENTRY_LIST`、`ENTRY_LIST_CAR`、`TRACK_DATA`、`BROADCASTING_EVENT`
- **出站命令**：`REGISTER_COMMAND_APPLICATION`、`UNREGISTER_COMMAND_APPLICATION`、`REQUEST_ENTRY_LIST`、`REQUEST_TRACK_DATA`、HUD 页切换、镜头/焦点切换、`INSTANT_REPLAY_REQUEST`（注意论坛原文用这个名字，不是 `REQUEST_INSTANT_REPLAY`）
- **数据格式：二进制小端，不是 JSON。** 首字节 = 消息类型；字符串 = UInt16 长度 + UTF8；数组 = 1 字节元素个数；枚举 = 1 字节。`connectionPassword` 只读，有 `commandPassword` 才能下发命令。
- **[社区逆向，非官方] 数字消息 ID**：入站 1=registration-result、2=realtime-update、3=realtime-car-update、4=entry-list、5=track-data、6=entry-list-car、7=broadcast-event；出站 1=register、9=unregister、10=request-entry-list、11=request-track-data、49=HUD 页、50=镜头/焦点。**官方只公开枚举名，数字 ID 引用时须标注社区来源。**
- **限速**：由客户端 `updateInterval` 决定（社区 Node 适配器默认 250 ms；Purple Sector 称常用 ~10 Hz）。
- **限制**：广播里**没有油门/刹车/转向/轮胎**——要完整数据必须「共享内存 + 广播」混合（业界叫 hybrid collector）。

---

## 4. 专用服务器端口（官方 Server Admin Handbook，第三章）

`configuration.json` 官方手册示例值（已从 [handbook.txt](handbook.txt) 核对，第 113–117 行）：

| 键 | 手册示例 | 官方说明 |
|---|---|---|
| `udpPort` | 9201 | 已连接客户端用它**流式传输车辆位置**，并用于 ping 测试；不可达时日志会提示 |
| `tcpPort` | 9201 | ACC 客户端用它**建立连接** |
| `maxConnections` | 85 | 取代旧的 `maxClients`，最大连接数（与 maxCarSlots 有差值，官方特意说明） |
| `lanDiscovery` | 1 | 是否响应 LAN 发现请求 |
| `registerToLobby` | 1 | 为 0 时不注册到后端，适合 LAN/私服 |
| `configVersion` | 1 | 配置版本 |
| `publicIP` | — | 设置后会要求额外握手，否则立即断开 |

- **UDP 8999**：手册第 528 行明确「Make sure Port UDP 8999 is accessible and forwarded by the firewall (all ACC servers ...)」——**所有 ACC 服务器**都用它监听 LAN 发现包。
- ⚠️ **端口号要谨慎表述**：手册示例是 **9201**；**9231/udp + 9232/tcp** 只出现在官方服务器**实际运行日志**（论坛帖 53123 引用的 `Listening to TCP 9232 | UDP 9231`）。所以「实际出厂默认 = 9231/9232」是社区共识，9201 是手册示例。**9233 在任何来源中都查不到，不要用。**
- 后端 lobby：出站 TCP 909。

---

## 5. WebSocket：ACC 没有，必须自己桥接

**结论：无官方 WebSocket，也无半官方 WebSocket 服务。**

证据（官方优先）：

- 论坛 53826（版主 Minolin）：该 SDK "wraps around a **UDP** two way interface"，协议定义在 `sdk/broadcasting/Sources/ksBroadcastingNetwork/BroadcastingNetworkProtocol.cs`，全帖无 HTTP/WS。
- 论坛 69330：社区求文档，答案只有 "UDP broadcast protocol" + C# 示例客户端。
- 配置层只有本地 `broadcasting.json`（`updListenerPort`/`connectionPassword`/`commandPassword`），**无 HTTP 端口、无 `ws://` URL**（三个独立来源互证）。
- 论坛 73281：遥测只有共享内存 + 广播两条路。
- GitHub 仓库搜索 `assetto corsa competizione websocket`、`acc shared memory websocket`、`simhub websocket`、`acc live timing websocket` 均为 **0 结果**。

### ACC → WebSocket 的三条实际路径

- **路径 A（最主流）：共享内存 → 本地 bridge → ws:// → 浏览器/前端**
  例：[telemetry-bridge](https://github.com/Bedri-B/telemetry-bridge)（Python，共享内存 → WS ~60 Hz + Parquet）、[PurpleSector](https://github.com/chrismarth/PurpleSector)（TS+Rust，UDP+共享内存 → **WebSocket/Kafka**）；读取层可用 [acc-node-wrapper](https://github.com/FynniX/acc-node-wrapper)、`@icepeak/acc-shared-memory-reader`。
- **路径 B：UDP 广播（`updListenerPort` 默认 9000）→ bridge 解二进制 → ws/JSON**
  例：PurpleSector、[ACC Race Control](https://github.com/LennysLounge/ACC-Race-Control)（Java）、[acc-broadcast-node](https://github.com/angel-git/acc-broadcast-node)、[@icepeak/acc-broadcast-adapter](https://github.com/1cepeak/acc-broadcast-adapter)（TS，**纯 UDP、零依赖、无 ws**）。注意广播无油门/刹车/转向，需与共享内存混合。
- **路径 C：第三方中间件已代做 fan-out**
  SimHub（共享内存 + UDP relay 插件，**无原生 WS**）、SIM Dashboard（改 broadcasting.json + 共享内存）、Pitwall（闭源 exe → 云 → 浏览器，浏览器端是否用 WS **[未验证]**）。

**社区项目清单（含维护状态）**

| 项目 | 语言 | 作用 | 传输 | 维护 |
|---|---|---|---|---|
| [chrismarth/PurpleSector](https://github.com/chrismarth/PurpleSector) | TS + Rust | 混合采集器，最完整的参考实现 | UDP+SM → WS/Kafka | 文档站活跃 |
| [assetto-corsa-web/accweb](https://github.com/assetto-corsa-web/accweb) | Go | ACC 服务器 Web 管理 | HTTP REST(Gin+JWT)，**无 ws 库** | 180★，2026-02 活跃 |
| [Bedri-B/telemetry-bridge](https://github.com/Bedri-B/telemetry-bridge) | Python | 共享内存 → WS + Parquet | 共享内存 → WS ~60 Hz | 0★，2026-07 |
| [LennysLounge/ACC-Race-Control](https://github.com/LennysLounge/ACC-Race-Control) | Java | 实时计时/裁判/导播 | 直接消费 Broadcasting UDP | 43★，2025-02 |
| [1cepeak/acc-broadcast-adapter](https://github.com/1cepeak/acc-broadcast-adapter) | TS | Broadcasting API 客户端库 | 纯 UDP，零依赖 | npm v1.1.0，2025-08 |
| [angel-git/acc-broadcast-node](https://github.com/angel-git/acc-broadcast-node) | JS | Node 广播客户端 + 浏览器 demo | UDP | 18★，2025-02 |
| [mike-hanson/acc-lib](https://github.com/mike-hanson/acc-lib) | C# | Broadcasting + 共享内存封装 | — | 参考用 |
| [samjmck/acc-ts-broadcaster](https://github.com/samjmck/acc-ts-broadcaster) | TS | 广播客户端 | UDP；作者称"计划加 WebSocket"但**未落地** | 0★，2021 停滞 |
| [germanrcuriel/assetto-corsa-server-udp2ws](https://github.com/germanrcuriel/assetto-corsa-server-udp2ws) | JS | **AC（非 ACC）**专用服 UDP↔WS 隧道 | AC UDP ↔ WS | 29★，已 archived |
| [SHWotever/SimHub](https://github.com/SHWotever/SimHub) | C# | 多模拟器仪表 | 共享内存 / UDP relay | 1063★，活跃 |
| [gotzl/accservermanager](https://github.com/gotzl/accservermanager) | Python | Web 管理 | HTTP | 52★，已 archived |

**ACC 专用服管理接口**：**纯文件式**——`configuration.json`、`settings.json`、`entrylist.json`、`event.json`、`eventRules.json`、`assistRules.json`、`bop.json`（字段已从 accweb 的 Go struct 核对）。**没有任何 HTTP/WebSocket 管理端口**；accweb 等工具靠写 JSON + 控进程 + 解析日志工作。

---

## 6. 对本项目（Electron + Vue 覆盖层）的落地建议

目标链路：

```
ACC ──共享内存（本车）──┐
                        ├─→ Electron 主进程（解析 + 节流 30–60Hz）──IPC──→ 覆盖层窗口（Vue 组件渲染）
ACC ──UDP 广播（他人）──┘
```

### 6.1 数据通道选型

**共享内存不需要注入**：`Local\acpmf_physics / acpmf_graphics / acpmf_static` 是全局内存映射，同会话任意进程都能 `OpenFileMapping` 打开。两条可选实现：

| 方案 | 做法 | 优点 | 代价 |
|---|---|---|---|
| **A（推荐做主通道）** | Electron 主进程加载一个小原生模块（N-API / node-gyp）映射三个 region；也可直接内嵌现成 reader（`@icepeak/acc-shared-memory-reader`、`FynniX/acc-node-wrapper`） | 用户**不需要注入**；与"直连要装 hook"解耦 | 需要维护原生模块（ABI / 重新编译） |
| **B（可选增强）** | 扩展 `native/client-hooks` 的注入 DLL：在 ACC 进程内读共享内存（甚至直接读游戏内存），经**已有命名管道** `\\.\pipe\competizione-acc-connector` 送到 `electron/main/accConnector.ts` | 复用现有管道 / 握手 / 进程检测，零原生 Node 模块 | 要求用户已注入；内存级手段维护成本随 ACC 更新上升 |

> ⚠️ 现状核对：`native/client-hooks/hooks.c` 里的 `struct shared_memory` 是它**自己定义来读命名管道的协议结构体**，与 `acpmf_*` 无关 —— 也就是说**目前本项目没有任何代码在读 ACC 遥测**。

**UDP 广播**：主进程用 Node 内建 `dgram` + 手写二进制解析即可，无需原生模块（参考 `@icepeak/acc-broadcast-adapter`、`acc-broadcast-node`）。

### 6.2 频率、判新与节流

- 频率差异很大：Physics ≈ 400 Hz、Graphic ≈ 50 Hz、Static 会话内不变（**读一次缓存**）。
- **没有变更通知机制，只能轮询**；Graphic 用 `packetId` 判新（Physics 的判新字段以官方 PDF 为准）。
- 渲染节流：主进程按 **30–60 Hz** 推给覆盖层即可，别把 400 Hz 灌进 Vue。覆盖层窗口已设 `backgroundThrottling: false`，仪表动画不会被降频。

### 6.3 退出 / 暂停检测必须自己兜底

共享内存**不会告诉你游戏退出了**（停止更新并一直停在 `AC_LIVE`），也检测不到 Esc 菜单 / 车库 / 暂停。做法：`packetId` 停更超时 + 进程检测。本项目**已有** `accRunning` 进程检测，直接复用。

### 6.4 接进覆盖层的方式（与现有组件契约的关系）

现有遥测窗是**纯显示**的：只接 `item` + `active`/`hint`，**没有数据注入通道**。建议：

1. 新增 `src/overlay/telemetry.ts`：模块级 `reactive` + 一次性 `window.overlay.onTelemetry(...)` 订阅（主进程按 30–60 Hz 广播，照抄现有 `overlay:render` 的广播模式）。组件内部直接 `import { useTelemetry }` 取数，`$attrs` 契约完全不动，以后新增组件也不必改宿主。
2. **不要用 Pinia**：覆盖层窗口刻意没有接 Pinia（两个窗口共用同一份 localStorage 会互相覆盖），遥测状态放独立模块。
3. 新组件只要在 `src/overlay/registry.ts` 注册，就会自动出现在管理面板侧边栏（预览、显示开关、透明度、缩放、锁定、层级都自动具备）。

### 6.5 三个组件的最小字段清单

| 组件 | 来源 | 字段 |
|---|---|---|
| `inputs` 车手输入 | Physics | 见 §0.1 第 1 行；转速条配 Static 的 `maxRpm` |
| `car-status` 车辆状态 | Physics + Graphic | 见 §0.1 第 2 行；Static 里缓存 `maxRpm` `maxFuel` `dryTyresName` `wetTyresName` `pitWindowStart/End` `sectorCount` |
| `standings` 排名计时 | Graphic（自己）+ UDP（他人） | 见 §0.1 第 3、4 行；Static 里缓存 `numCars` `carModel` `track` `playerName` |

### 6.6 避坑清单（实现时逐条对照）

- **struct 布局是本项目最大的技术风险**：Kunos 未在论坛给出字节大小，社区两套数值互相矛盾（800/1588/784 vs 800/852/688），而且 **V1.8.12 在尾部新增了字段**（`brakePressure[4]`、`frontBrakeCompound`/`rearBrakeCompound`、`padLife[4]`、`discLife[4]`、`ignitionOn`、`isEngineRunning` 等），旧 struct 没有。→ **以随仓库的官方 PDF 为准**，别照抄博客。自检技巧：先解析 `smVersion`/`acVersion`/`carModel`/`track` 这些字符串字段，**偏移错了它们立刻是乱码**。
- **恒 0 / ACC 不使用**的字段清单见 §2，做了仪表就是坏值。
- **`tc`/`abs`（Physics）是"正在介入"的 0/1 标志，不是档位**；档位在 Graphic 的 `TC`/`TCCut`/`ABS`。这两处极易搞反。
- **`tyreTemp[4]` 不要用**，用 `tyreCoreTemperature[4]`。
- `isValidLap` 在比赛中几乎恒 true；`acVersion` 长期停在 1.7；`penalty` 里 DSQ/wrong way 实际是 **22**（文档的 18 已废弃）。
- **端口别混**：`broadcasting.json` 的 `updListenerPort`（默认 9000，**ACC 监听、我们主动发**）≠ 专用服 `configuration.json` 的 `udpPort`/`tcpPort`（实际 9231/9232）。**9233 在任何来源里都不存在**。
- 收广播前**必须先发 `REGISTER_COMMAND_APPLICATION`**（带 `updateInterval` 毫秒），否则一条数据都收不到；`broadcasting.json` 没配好时要检测并引导用户。
- 社区逆推的数字消息 ID 不要当规范（官方只公开枚举名），以 C# `BroadcastingNetworkProtocol.cs` 为准并标注来源。
- **期望管理**：广播拿不到任何人的油门/刹车/转向/轮胎（包括自己）；"别人的输入"只有内存级手段才有可能（游戏内存里究竟有没有 = [未验证]）。

### 6.7 本项目用不到的部分

- **WebSocket / HTTP**：ACC 没有；Electron 主进程直接拿数据即可，**不需要任何 ws bridge**（§5 的三条路径是给浏览器前端的）。只有将来做网页端面板才需要主进程做 bridge。
- **§4 专用服务器端口**：与"盖在 ACC 上显示"无关（那是开服用的），只需记住别和广播端口混。

---

## 7. 未验证 / 待确认项

- 论坛帖 51126、69413、63922、73398、73637、74078 匿名访问 **403 需登录**，内容未取得（结论未依赖它们）。
- Survivalservers 社区 wiki（Cloudflare 403）未取得；端口结论以官方 Handbook 为准。
- PurpleSector 引用的 `PurpleSector/dev/acc-telemetry` 页面存在性未逐一核对。
- Pitwall 浏览器端是否用 WebSocket **未证实**。
- AC EVO 是否有正式 UDP telemetry 规范：**未发现**（仅有共享内存官方帖 + Xbox UDP 需求帖），[未验证]。

---

## 8. 本地附件

- ✅ [ACCSharedMemoryDocumentationV1.8.12.pdf](ACCSharedMemoryDocumentationV1.8.12.pdf) —— **仓库根目录已存在（479 KB）**。共享内存字段、图例（绿 = ACC 会填值、红 = ACC 不使用）的**唯一官方依据**，解析 struct 时以它为准。
- ❌ `handbook.pdf` / `handbook.txt` / `ss.html` —— **实际不在仓库里**（本节此前误记）。需要专用服端口章节时按 §1 的链接重新下载。
- ❌ `SharedMemoryACCS.zip`（官方示例工程） —— 不在仓库里。若要照抄 struct 布局 / 省去手写解析，建议补下载（论坛帖 59965 附件）。
