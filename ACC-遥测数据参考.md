# ACC 遥测数据参考（实现用速查）

> 用途：**改遥测相关代码前先看这份**。这里只放「实现时真正要用的数字」：页面名、字节偏移、单位、编码规则。
> 权威依据（都在仓库根目录）：
> - `ACCSharedMemoryDocumentationV1.8.12.pdf` —— 官方字段说明原件
> - `SharedMemoryACCS.zip` —— 官方示例工程，结构体定义在 `SharedMemoryACCS/ConsoleApplication1/SharedFileOut.h`
> - `ACC-SharedMemory官方字段说明.txt` —— 上面 PDF 抽出来的可 grep 文本（880 个单元格，格式：类型 / 字段名 / 官方说明）
> - `ACC-接口文档调研.md` —— 来源考证、端口、社区实现、待确认项

---

## 1. 共享内存

### 1.1 基本事实

| 项 | 值 |
|---|---|
| 页面名 | `Local\acpmf_physics`、`Local\acpmf_graphics`、`Local\acpmf_static`（官方示例 `ACCSM_Example.cpp` 原文；不带 `Local\` 也能打开） |
| 对齐 | 三个结构体都是 `#pragma pack(4)` |
| 访问方式 | 全局内存映射，**同会话任意进程都能 `OpenFileMapping` 读取，不需要注入游戏** |
| 更新频率 | Physics ≈ 400Hz、Graphic ≈ 50Hz、Static 会话内不变（读一次缓存） |
| 判新 | 各页开头都有 `packetId`（int，偏移 0），**变化才处理** |
| 退出/暂停 | **共享内存不会告诉你游戏关了**（句柄仍有效、数据冻结）→ 必须自己做「停更超时」判断 |

### 1.2 Physics 页字段偏移（`SPageFilePhysics`）

`pack(4)` 下所有字段都是 4 字节或 4 的倍数，所以偏移就是**顺序累加**：

| 偏移 | 类型 | 字段 | 官方说明 / 备注 |
|---|---|---|---|
| 0 | int | `packetId` | 判新用 |
| 4 | float | `gas` | **Gas pedal input value (from -0 to 1.0)** |
| 8 | float | `brake` | **Brake pedal input value (from -0 to 1.0)** |
| 12 | float | `fuel` | Amount of fuel remaining in kg |
| 16 | int | `gear` | Current gear（AC 惯例：**0=R、1=N、2..=1 挡..**） |
| 20 | int | `rpms` | Engine revolutions per minute（PDF 表格里写 `rpm`，结构体字段名是 `rpms`） |
| 24 | float | `steerAngle` | **Steering input value (from -1.0 to 1.0)**，所以 ×100 就是百分比 |
| 28 | float | `speedKmh` | Car speed in km/h |
| 32 | float[3] | `velocity` | 全局坐标速度向量 |
| 44 | float[3] | `accG` | 全局坐标加速度向量 |
| 56 | float[4] | `wheelSlip` | 胎滑 [FL, FR, RL, RR]（官方只说 "Tyre slip"，无单位）。实测**尖峰型、量级到 ~13**：静止 0.005~0.035、p90 ≤0.05、峰值 FR 12.783（重刹锁死）／RR 6.694（出弯空转）；组件刻度 2.00 满槽 / 1.60 转红，详见 §1.2.2 |
| 72 | float[4] | `wheelLoad` | ⚠️ ACC 不使用（恒 0） |
| 88 | float[4] | `wheelsPressure` | 胎压 |
| 104 | float[4] | `wheelAngularSpeed` | 轮角速度 |
| 120 | float[4] | `tyreWear` | ⚠️ 恒 0 |
| 136 | float[4] | `tyreDirtyLevel` | ⚠️ 恒 0 |
| 152 | float[4] | `tyreCoreTemperature` | **胎心温度（要用这个，不要用 `tyreTemp`）** |
| 168 | float[4] | `camberRAD` | ⚠️ 恒 0 |
| 184 | float[4] | `suspensionTravel` | 悬挂行程 |
| 200 | float | `drs` | ⚠️ 恒 0 |
| 204 | float | `tc` | **TC 是否正在介入（0/1），不是 TC 档位**（档位在 Graphic 1268）。实测只出现 0/1，无中间值 |
| 208 | float | `heading` | 车头朝向 |
| 212 | float | `pitch` | |
| 216 | float | `roll` | |
| 220 | float | `cgHeight` | |
| 224 | float[5] | `carDamage` | 车损 |
| 244 | int | `numberOfTyresOut` | ⚠️ 恒 0 |
| 248 | int | `pitLimiterOn` | 限速器 |
| 252 | float | `abs` | **ABS 是否正在介入（0/1），不是 ABS 档位**（档位在 Graphic 1280）。实测只出现 0/1，无中间值 |
| 256 | float | `kersCharge` | |
| 260 | float | `kersInput` | |
| 264 | int | `autoShifterOn` | |
| 268 | float[2] | `rideHeight` | ⚠️ 恒 0 |
| 276 | float | `turboBoost` | |
| 280 | float | `ballast` | ⚠️ 恒 0 |
| 284 | float | `airDensity` | ⚠️ 恒 0 |
| 288 | float | `airTemp` | 气温 |
| 292 | float | `roadTemp` | 路面温度 |
| 296 | float[3] | `localAngularVel` | |
| 308 | float | `finalFF` | |
| 312 | float | `performanceMeter` | ⚠️ 恒 0 |
| 316 | int | `engineBrake` | ⚠️ 恒 0 |
| 320..336 | int×5, float | `ersRecoveryLevel` `ersPowerLevel` `ersHeatCharging` `ersIsCharging` `kersCurrentKJ` | |
| 340 | int | `drsAvailable` | |
| 344 | int | `drsEnabled` | |
| 348 | float[4] | `brakeTemp` | 刹车温度 |
| 364 | float | `clutch` | 离合 |
| 368 | float[4] | `tyreTempI` | ⚠️ 恒 0 —— **拿不到轮胎内侧温度**（2026-10 复核：胎心 68.1/64.2/56.4/56.5 ℃ 时这 4 个值全 0） |
| 384 | float[4] | `tyreTempM` | ⚠️ 恒 0 —— 拿不到中部温度（同上复核） |
| 400 | float[4] | `tyreTempO` | ⚠️ 恒 0 —— 拿不到外侧温度（同上复核） |
| 416 | int | `isAIControlled` | |
| 420 | float[4][3] | `tyreContactPoint` | |
| 468 | float[4][3] | `tyreContactNormal` | |
| 516 | float[4][3] | `tyreContactHeading` | |
| 564 | float | `brakeBias` | 刹车平衡 |
| 568 | float[3] | `localVelocity` | |
| 580/584 | int | `P2PActivations` / `P2PStatus` | ⚠️ 恒 0 |
| 588 | int | `currentMaxRpm` | ⚠️ 恒 0（用 Static 的 `maxRpm`） |
| 592..688 | float[4]×5 | `mz` `fx` `fy` `slipRatio` `slipAngle` | ⚠️ 恒 0 |
| 672/676 | int | `tcinAction` / `absInAction` | |
| 680 | float[4] | `suspensionDamage` | |
| 696 | float[4] | `tyreTemp` | ⚠️ 官方列为不使用，实测**与 `tyreCoreTemperature`(152) 数值完全相同**（是同一份数据的重复字段，不是内外侧之分） |

结构体大小按官方头文件推算 = **712 字节**（顺序累加，末字段 `tyreTemp[4]` 结束于 712）。

**1.9 追加区（712..800，实测确认，见 §1.2.2）：**

| 偏移 | 类型 | 字段 | 备注 |
|---|---|---|---|
| 712 | float | `waterTemp` | 水温 ℃ |
| 716 | float[4] | `brakePressure` | 刹车压力 [FL, FR, RL, RR] |
| 732 / 736 | int | `frontBrakeCompound` / `rearBrakeCompound` | 刹车片型号 |
| **740** | float[4] | **`padLife`** | 刹车片剩余寿命 [FL, FR, RL, RR]（实测新车 29.000002，**单位是厚度 mm 量级**，见 §1.2.2 注） |
| 756 | float[4] | `discLife` | 刹车盘剩余寿命 [FL, FR, RL, RR]（实测新车 = 32.0 = GT3 新盘厚度，游戏内显示 99%） |
| 772 / 776 / 780 | int | `ignitionOn` / `starterEngineOn` / `isEngineRunning` | |
| 784..796 | float×4 | `kerbVibration` / `slipVibrations` / `gVibrations` / `absVibrations` | FFB 振动量 |

视图请求 800 字节一次成功 → **1.9 的 Physics 结构体就是 800 字节**（与社区流传的 800 吻合）。
⚠️ 社区另外流传的大小（1588 / 784）分别是 **Graphic** 与 **Static** 页的 1.9 大小，别混用。
⚠️ 本项目一律不依赖整页大小，只按上面的偏移读需要的字段。

**已实测锚定**：偏移 4/8/16/20/24/28 六个字段（gas/brake/gear/rpms/steerAngle/speedKmh）已在游戏内跑通并逐项核对正确，这条链路（`native/shm-reader`）就是靠它们工作的。

> ⚠️ **2026-10 实测补充：游戏内 `smVersion = 1.9`，比本文档依据的官方 PDF（V1.8.12）更新。**
> 证据：在 ACC 运行中用探针（§3.6）读到 Graphic 偏移 **496** 处是可读字符串 `"Spotter stop"`，而按 1.8.12 文档/示例头文件，那一段应该是 `carCoordinates[60][3]` 浮点数组。
> 结论：
> - **Physics 前 32 字节仍然有效**（已实测）；偏移 88/152（胎压/胎心温度）与文档顺序一致；偏移 348（`brakeTemp`）位于文档中段，实测冷盘≈环境温（⚠️ 仍需刹车升温复测定案）。
> - **Graphic 页 1320 之前的中段（`carCoordinates`/`carID` 那一片）1.9 与 1.8.12 不一致，不要照文档推算**；但 **1320..1588 的 1.9 追加段已经定位完成**（§1.2.2），可以放心直接用。
> - 定位方法就是 §3.6 的探针：dump 全部槽位 + 扫 Graphic 里的可读字符串（胎种名、赛道状态、圈速串会自己现形），再配合数值合理性与前后两次 dump 差分定案。

### 1.2.1 实车实测确认表（2026-10，游戏内 `smVersion=1.9`，已上车取值）

| 页 | 偏移 | 字段 | 实测值 | 结论 |
|---|---|---|---|---|
| Physics | 4/8/16/20/24/28 | gas/brake/gear/rpms/steerAngle/speedKmh | — | ✅ 上一轮已确认 |
| Physics | 88/92/96/100 | `wheelPressure` [FL,FR,RL,RR] | 24.915 / 24.916 / 24.253 / 24.254 psi | ✅ 确认 |
| Physics | 152/156/160/164 | `TyreCoreTemp` [FL,FR,RL,RR] | 66.96 / 66.96 / 66.31 / 66.32 ℃ | ✅ 确认 |
| Physics | 288 / 292 | `airTemp` / `roadTemp` | 23.242 / 29.622 ℃ | ✅ 确认 |
| Physics | 348/352/356/360 | `brakeTemp` [FL,FR,RL,RR] | 24.18 / 24.18 / 24.31 / 24.32 ℃（冷盘≈环境温） | ⚠️ 大概率正确，**刹车后复测升温即可定案** |
| Graphic | 4 | `status` | 2 = AC_LIVE | ✅ 确认（前缀布局成立） |
| Graphic | 136 | `position` | 1 | ✅ 确认 |
| Graphic | 164 | `currentSectorIndex` | 1 | ✅ 确认 |
| Graphic | 252 | `activeCars` | 1 | ✅ 确认（**实测是实时的**：3 辆车在服务器上时 = 3；Static 的 `numCars` 此时仍是 2，见下） |
| Graphic | 1268/1272/1276/1280 | `TC` / `TCCut` / `EngineMap` / `ABS` | 6 / 6 / 2 / 6 | ✅ 确认 |
| Graphic | 1300 | `exhaustTemperature` | 148.6 ℃ | ✅ 确认 |
| Graphic | 1308 / 1312 | `DriverStintTotalTimeLeft` / `DriverStintTimeLeft` | -1000（N/A 哨兵） | ✅ 确认 |
| Graphic | 1316 | `rainTyres` | 0 | ✅ 确认 |

**重要结论**：官方 1.8.12 的 Graphic 布局在 1.9 上**完整成立**，结构体正好结束于 **1320**，1.9 的新字段是**从 1320 起往后追加**的（因此前面所有已确认偏移不会被挤位）。1.9 段一直追加到 **1588**，实测结果见下一节。

> 读法提醒：`status` / `session` 这两个枚举在官方 1.9 文档里的顺序是 status(4) → session(8)，实测值分别为 2(LIVE) / 0(PRACTICE)，与文档一致。
> Graphic 的**映射容量 ≥ 4096**（探针能请求到 4096），但结构体只到 1588，1588 之后全是 0 —— 所以「能 dump 到多少字节」不代表结构体多大。

### 1.2.2 1.9 追加区实测定位（2026-10，`smVersion=1.9`，探针差分 + 字符串 + 数值合理性三重验证）

工具：`native/out/acc-shm-reader.exe --probe`（Graphic 覆盖到 4096 字节，见 §3.6）。
方法：**字符串扫描给锚点 → 官方 1.9 字段表定顺序 → 数值合理性/前后两次 dump 差分定案**。
字符串扫描把 1.9 段的字符串字段直接现形，这是最省事的锚点：

> **差分实测记录（Tyre Set 1 → 4）**：两次 `--probe` 全槽位对比，Graphic 只有 20 个槽位变了 ——
> `0`(packetId)、`12/16/20/24`（`currentTime`/`lastTime`/`bestTime`/`split` 字符串）、`100/108/112/116`、
> `140`(iCurrentTime)、`156`(distanceTraveled)、`248`(normalizedCarPosition)、`256/260/264`(1.9 里不再是 carCoordinates 的那片)、
> `1300`(exhaustTemperature 尾数)、`1404`(iSplit)、`1488`(**Clock**，时间在走)、
> **`1532` 2→4（mfdTyreSet）**、**`1572` 1→4（currentTyreSet）**，
> 而 **`1576` strategyTyreSet 保持 2**、`1556` trackGripStatus 保持 2 —— 三个胎套字段就此彻底区分开。

| Graphic 字符串锚点 | 实测内容 | 含义 |
|---|---|---|
| 1328 | `-:--:---` | `deltaLapTime[15]`（车距差时间，无数据时的占位串） |
| 1364 | `35791:23:647` | `estimatedLapTime[15]` |
| 1416 | `OPTIMUM` | `trackStatus[33]`（赛道状态，就是抓地等级的词） |

由此推出整段偏移（与官方 1.9 字段表顺序**逐项吻合**），实测值如下：

| 页 | 偏移 | 字段 | 实测值 | 结论 |
|---|---|---|---|---|
| Graphic | 1320 | `sessionIndex` | 0 | ✅ |
| Graphic | 1324 | `usedFuel` | 0.0 | ✅（本圈尚未烧油） |
| Graphic | 1360 | `iDeltaLapTime` | 0 | ✅ |
| Graphic | 1396 | `iEstimatedLapTime` | 2147483647（INT_MAX = N/A） | ✅ |
| Graphic | 1400 / 1408 | `isDeltaPositive` / `isValidLap` | 0 / 0 | ✅ |
| Graphic | 1404 | `iSplit` | 835995 ms，与偏移 102 的 `split` 串 `13:56:007` 一致 | ✅ 强证据 |
| Graphic | 1412 | `fuelEstimatedLaps` | 14.623 | ✅ |
| Graphic | 1484 | `missingMandatoryPits` | 255（N/A 哨兵） | ✅ |
| Graphic | **1488** | **`Clock`（即 timeOfDay，秒）** | 58490.25 → 16:14:50；4.6 分钟后再测 +277 秒（1:1 实时推进） | ✅ **定位完成** |
| Graphic | 1492 / 1496 | `directionLightsLeft` / `Right` | 0 / 0 | ✅ |
| Graphic | 1500..1528 | `GlobalYellow` `GlobalYellow1..3` `GlobalWhite` `GlobalGreen` `GlobalChequered` `GlobalRed` | 只有 `GlobalGreen`(1520)=1 | ✅ 合理（练习赛绿旗） |
| Graphic | 1532 | `mfdTyreSet` | 2 → **差分实测：MFD 里把 Tyre Set 改成 4 后，这里 2→4** | ✅ **差分定案** |
| Graphic | 1536 | `mfdFuelToAdd` | 0.0 | ✅ |
| Graphic | 1540/1544/1548/1552 | `mfdTyrePressure` LF/RF/LR/RR | 25 / 25 / 24.4 / 24.4 psi | ✅ 与实车胎压同量级 |
| Graphic | **1556** | **`trackGripStatus`** | 2 = `ACC_OPTIMUM`，与 1416 的 `trackStatus="OPTIMUM"` 互相印证 | ✅ **定位完成** |
| Graphic | 1560/1564/1568 | `rainIntensity` / `In10min` / `In30min` | 0 / 0 / 0（无雨） | ✅ |
| Graphic | **1572** | **`currentTyreSet`** | 初始 1；**差分实测：MFD 改套后 1→4** | ✅ **差分定案** |
| Graphic | 1576 | `strategyTyreSet` | 初始 2，**差分中保持 2 不变**（说明它是策略值，不是当前使用套 —— 与 1572 正好互相验证） | ✅ **差分定案** |
| Graphic | 1580 / 1584 | `gapAhead` / `gapBehind` | 0 / 0（单车） | ✅ |
| **Graphic 结构体真实大小 = 1588** | | 1588 之后到映射容量（≥4096）全是 0 | 印证"1.9 段从 1320 追加到 1588" |
| Physics | 712 | `waterTemp` | 23.832 ℃（车刚生成，发动机冷） | ✅ |
| Physics | 716..728 | `brakePressure[4]` | 0（未踩刹车） | ✅ |
| Physics | 732 / 736 | `frontBrakeCompound` / `rearBrakeCompound` | 1 / 1 | ✅ |
| Physics | **740/744/748/752** | **`padLife[4]`**（注意在 **Physics** 页，不在 Graphic） | 29.000002 / 29.000002 / 29.000006 / 29.000004，静置 4.6 分钟不变 | ✅ **定位完成，单位待定** |
| Physics | 756..768 | `discLife[4]` | 32 / 32 / 32 / 32 | ✅ |
| Physics | 772 / 776 / 780 | `ignitionOn` / `starterEngineOn` / `isEngineRunning` | 1 / 0 / 0 | ✅ |
| Physics | 784..796 | `kerbVibration` `slipVibrations` `gVibrations` `absVibrations` | ≈0（静止） | ✅ |
| **Physics** | **224/228/232/236/240** | **`carDamage[5]`（前/后/左/右/中）** | 撞车前全 0；撞车后 **25.5732 / 12.0880 / 5.3215 / 0 / 42.9828**，逐帧增长 | ✅ **确认 ACC 会填** |
| **Physics** | **680/684/688/692** | **`suspensionDamage[4]`（FL/FR/RL/RR）** | 该次撞车未伤悬挂 → 全 0（与游戏内「悬挂 0.0s」一致） | ✅ 会填（伤悬挂后再核量级） |
| Physics | 732 / 736 | `frontBrakeCompound` / `rearBrakeCompound` | 原始值 **0 起编号**：实测原始 1/1 时游戏 MFD 显示 **2/2**，原始 2/0 时显示 **3/1** | ✅ 确认（**显示要 +1**，见下） |
| **Physics 结构体真实大小 = 800** | | 视图请求 800 一次成功 | 印证社区流传的 800 |

> ⚠️ **两条修正**（推翻本文档早期推测）：
> 1. **`padLife` 不在 Graphic 追加区，而在 Physics 追加区（偏移 740）**。Graphic 的 1.9 追加段里没有 padLife/discLife。
> 2. **`timeOfDay` 的官方字段名是 `Clock`**（"Time of day in seconds"，偏移 1488，float）。
>
> 另：`surfaceGrip`（Graphic 1240）**实测恒 0**（ACC 不更新它），要看抓地用 `trackGripStatus`(1556) 或 `trackStatus` 字符串(1416)。
>
> **`padLife` / `discLife` 的单位不是百分比**（2026-10 已核实）：新车四轮 `padLife` = 29.000002、`discLife` = 32.0，而**游戏内 setup 页显示刹车盘寿命 99%** —— 32mm 正是 GT3 新刹车盘厚度、29mm 也接近新刹车片总厚度，所以这两个字段是**厚度量级**，游戏里的百分比是 ACC 内部再折算的（折算系数不在共享内存里）。
> ⇒ 本项目按用户定的口径**自己定标**：`padLife` **29 = 100%**，组件里显示百分比（`src/components/overlay/BaseOverlayTyre.vue` 的 `PAD_LIFE_FULL`）。
> 换车/换胎配方后若要更准，可把当节第一次读到的值当作 100% 重新标定。

> **车损：`carDamage` 会填，但单位是「损伤点」不是秒（2026-10 实测标定）**
> 撞车瞬间 `carDamage[0..4]` 从 0 逐帧增长。同一次撞车，游戏内「修车时长」显示
> 车头 **7.22s**、车尾 **3.41s**、左侧 **1.50s**、右侧 0、悬挂 0；共享内存读到的是
> **25.5732 / 12.0880 / 5.3215 / 0 / 0** —— 三处比值一致（≈**3.542**）。
> ⇒ **显示秒数 = 原始值 ÷ 3.542**（`BaseOverlayDamage.vue` 的 `DAMAGE_RAW_PER_SECOND`）。
> 系数是单车单场标出来的，换车/换场后建议用「`--probe` + 游戏内修车时长」再核一次。
> **`carDamage[4]`（官方名 `centre`）就是车身四处之和** —— 实测 25.5732+12.0880+5.3215+0 = 42.9827 = `centre`，
> 所以车身总时长直接取 `centre` 即可，**不要再把四处相加**（会翻倍）。
> 组件里的 **Total = `centre` + 悬挂四轮合计**；时长一律按 `分:秒.百分秒` 显示（如 `1:05.12`、`0:07.22`）。
> 长条颜色按显示秒数线性取：0s 白 → 7.5s 黄 → 15s 及以上红。
>
> ⏳→✅ **`suspensionDamage[4]`(680) 已实测确认（2026-10，第二次撞车，人在赛道上）**：
> **它和车身不是同一个单位** —— 车身是「损伤点」（秒 = 值 ÷ 3.542），
> 悬挂是 **0..1 的损伤等级，每 1 单位 = 30 秒修车时间**：
> 实测悬挂原始值 `0.59771`（只有 FL 非零）↔ 游戏内显示 **17.931 s**，`0.59771 × 30 = 17.9313` 精确吻合。
> ⇒ `BaseOverlayDamage.vue` 里用 `SUSPENSION_SECONDS_PER_UNIT = 30`，四轮**求和**后 × 30。
> （同一时刻 `carDamage` = 199.0554 / 12.1753 / 30.3721 / 0 / 241.6027，再次印证 `centre` = 车身四处之和。）
>
> **刹车片型号是 0 起编号（2026-10 实测）**：`frontBrakeCompound`/`rearBrakeCompound`(732/736) 存的是
> **0 起的下标**，而游戏 MFD 显示 **1 起**。两次实测对上：原始 1/1 ↔ MFD `2/2`；原始 2/0 ↔ MFD `3/1`。
> ⇒ 组件里显示成 `BRAKE {front+1}/{rear+1}`（`BaseOverlayTyre.vue`）。
>
> ⚠️ **车库/菜单里整个 Physics 页会被 ACC 清零**（只剩 `packetId` 在跳，胎温胎压/转速全 0）——
> 想读车损必须在赛车里（车上），否则读到的 0 不能当证据。
>
> **官方「ACC 不使用」列表在 1.9 上的复核（页面活跃时逐槽读）**：`tyreWear[4]`(120)、
> `tyreDirtyLevel[4]`(136)、`wheelLoad[4]`(72)、`camberRAD[4]`(168)、`numberOfTyresOut`(244)
> 全部为 0 ⇒ **ACC 不提供轮胎磨损量、胎面脏污、轮荷、出界轮数**，判断轮胎状态只能用
> 胎心温度(152)/胎压(88)/滑移(56) 间接推。
> （顺带：`tyreTemp[4]`(696) 官方列为不使用，实测**与 `tyreCoreTemperature`(152) 逐位相同**，是重复字段，与 CrewChief 注释一致。）
>
> **轮胎内外侧温度：ACC 拿不到（2026-10 实测复核）**。官方定义的 `tyreTempI`(368)/`tyreTempM`(384)/`tyreTempO`(400)
> 三组共 12 个 float 在车上全为 0；全页扫描（找"连续 4 个 float 都落在 20..150"的组）也只命中
> `tyreCoreTemperature`(152)、`brakeTemp`(348)、`tyreTemp`(696=152 的副本)、胎压(88) 与 padLife/discLife，
> **没有任何第二个"每轮胎温"字段**。所以每个轮胎只能给一个温度值，无法做内外侧分区显示。
>
> **轮胎因冲击掉胎压：没有直接字段，只能算 `wheelsPressure`(88) 的差**（2026-10 结论）。
> 官方与轮胎损伤相关的只有 `tyreWear[4]`(120)、`tyreDirtyLevel[4]`(136) —— 两者都在官方
> "ACC 不使用"名单里、1.9 实测恒 0；`carDamage[5]`(224) 是车身、`suspensionDamage[4]`(680) 是悬挂，
> 都不含胎压信息。⇒ 组件按用户口径自己做检测，判据与参数见 §3.2 的 `src/overlay/tyreImpact.ts` 行。
>
> **`wheelSlip`(56) 的量程（2026-10 实测标定完成）**：官方只写 "Tyre slip for each tyre"，没有单位。
> 实车统计（20ms 采样，含正常行驶 + 重刹锁死 + 出弯空转）：
>
> | 轮胎 | max | p99 | p50 / p90 | 峰值出现的场景 |
> |---|---|---|---|---|
> | FL | 12.290 | 2.5 | ≤0.05 | 重刹锁死（14.4 km/h，brake 0.63） |
> | FR | **12.783** | 1.2 | ≤0.05 | 重刹锁死（9.7 km/h，brake 0.68） |
> | RL | 6.553 | 0.5 | ≤0.05 | 出弯空转（38.8 km/h，gas 0.82） |
> | RR | 6.694 | 0.55 | ≤0.05 | 出弯空转（38.8 km/h，gas 0.82） |
>
> 结论：**不是 0~1 归一化**，量级到 ~13；而且是**尖峰型**数据 —— 90% 的样本 ≤0.05，
> 只有约 4% 的样本 >0.8（静止时残留 0.005~0.035）。
> ⇒ 轮胎组件的滑移槽刻度**由用户指定**：`SLIP_FULL = 2`（满槽）、`SLIP_RED = 1.6`（达到就整条填充转红）。
> 也就是说平路巡航槽几乎为空，而上面那些锁死/空转峰值（6.5~12.8）远超满槽值 → 真打滑时直接顶满变红；
> 0.8~2.0 这段（约占样本 1~2%）才看得到"渐进填充"。
> 换车/换胎后若觉得量程不合适，照上面那套统计重取一次再调这两个常数即可。

### 1.2.3 旗帜颜色映射（项目展示规则，用户定义）

`Graphic` 的 `ACC_FLAG_TYPE flag`（偏移 1224）完整枚举（原样保留，供查表）：

| 值 | 枚举 | 
|---|---|
| 0 | `ACC_NO_FLAG` |
| 1 | `ACC_BLUE_FLAG` |
| 2 | `ACC_YELLOW_FLAG` |
| 3 | `ACC_BLACK_FLAG` |
| 4 | `ACC_WHITE_FLAG` |
| 5 | `ACC_CHECKERED_FLAG` |
| 6 | `ACC_PENALTY_FLAG` |
| 7 | `ACC_GREEN_FLAG` |
| 8 | `ACC_ORANGE_FLAG`（官方枚举里有，早期文档漏了） |

**「赛节信息」长条当前的展示规则（用户定义，2026-10 改版）**：只画 **绿 / 黄 / 红 / 蓝** 四种颜色的小竖条，左右各一个、**对称**（同一面旗画两次），
颜色从「全局旗 + 个人旗」两处信号里取，优先级 **红 > 黄 > 蓝 > 绿**：

| 显示 | 触发条件（任一） |
|---|---|
| 红 | `globalRed`(1528) ≠ 0 |
| 黄 | `globalYellow`(1500) / `globalYellow1..3`(1504..1512) ≠ 0，或 `flag`==2 |
| 蓝 | `flag`==1（蓝旗是「给某台车」的信号，优先级低于黄） |
| 绿 | `globalGreen`(1520) ≠ 0，或 `flag`==7 |
| 无 | 以上都不满足 → 画一条暗色占位条（不留空） |

> 实测（2026-10 Spa 练习赛）：`globalGreen=1`，其余全局旗全 0、`flag=0` → 长条显示绿旗。


### 1.3 Graphic 页关键字段偏移（`SPageFileGraphic`）

⚠️ 这里有 `wchar_t` 数组（UTF-16，2 字节/字符）会引入 2 字节填充；**1320 之前的偏移是推算值**（首尾已实测，中段的 `carCoordinates`/`carID` 一片在 1.9 上确认不一致），**1320..1588 的追加区是实测值**（§1.2.2）。

| 偏移 | 类型 | 字段 | 备注 |
|---|---|---|---|
| 0 | int | `packetId` | |
| 4 | int | `status` | 0=OFF 1=REPLAY **2=LIVE** 3=PAUSE |
| 8 | int | `session` | -1=UNKNOWN 0=PRACTICE 1=QUALIFY 2=RACE … |
| 12 | wchar[15] | `currentTime` | 字符串；**优先用下面的 `i*` 毫秒整数** |
| 42 | wchar[15] | `lastTime` | |
| 72 | wchar[15] | `bestTime` | |
| 102 | wchar[15] | `split` | |
| 132 | int | `completedLaps` | |
| 136 | int | `position` | 名次（1 起） |
| 140 | int | `iCurrentTime` | ms |
| 144 | int | `iLastTime` | ms |
| 148 | int | `iBestTime` | ms |
| 152 | float | `sessionTimeLeft` | **毫秒**（实测读到 13,502,075 ≈ 3h45m，早先文档误写作"秒"；读取器已按 ms 注释） |
| 156 | float | `distanceTraveled` | |
| 160 | int | `isInPit` | |
| 164 | int | `currentSectorIndex` | |
| 168 | int | `lastSectorTime` | ms |
| 172 | int | `numberOfLaps` | 赛程总圈数 |
| 176 | wchar[33] | `tyreCompound` | 当前胎种名 |
| 244 | float | `replayTimeMultiplier` | ⚠️ 无用 |
| 248 | float | `normalizedCarPosition` | 0..1 赛道位置 |
| 252 | int | `activeCars` | ⚠️ **不可信**（官方明确） |
| 256 | float[60][3] | `carCoordinates` | ⚠️ 不可信 |
| 976 | int[60] | `carID` | ⚠️ 不可信 |
| 1216 | int | `playerCarID` | |
| 1220 | float | `penaltyTime` | 秒。官方说明 "Penalty time to wait"：SG 的等待秒数 / 罚时秒数（`penalty==14` 时就是界面上的 `+xx s`）|
| 1224 | int | `flag` | 0=NO 1=BLUE 2=YELLOW 3=BLACK 4=WHITE 5=CHEQUERED 6=PENALTY |
| 1228 | int | `penalty` | 枚举；**DSQ / wrong way 实际是 22**（文档里的 18 已废弃） |
| 1232/1236 | int | `idealLineOn` / `isInPitLane` | |
| 1240 | float | `surfaceGrip` | 路面抓地 ⚠️ **ACC 实测恒 0**，别用（要抓地用 1556 或 1416） |
| 1244 | int | `mandatoryPitDone` | |
| 1248/1252 | float | `windSpeed` / `windDirection` | |
| 1256..1264 | int | `isSetupMenuVisible` `mainDisplayIndex` `secondaryDisplayIndex` | |
| 1268/1272/1276/1280 | int | `TC` / `TCCut` / `EngineMap` / `ABS` | **TC、ABS 档位在这里（不是 Physics 的 tc/abs）** |
| 1284 | float | `fuelXLap` | 每圈平均油耗（L/lap）—— **实测确认偏移 1284、类型 float**（本机读到 3.15 = Huracán GT3 合理值；文档早先误写作 int） |
| 1288/1292/1296 | int | `rainLights` / `flashingLights` / `lightsStage` | |
| 1300 | float | `exhaustTemperature` | |
| 1304 | int | `wiperLV` | |
| 1308/1312 | int | `DriverStintTotalTimeLeft` / `DriverStintTimeLeft` | |
| 1316 | int | `rainTyres` | 是否雨胎 |

**1.9 追加区（1320..1588，已实测定位，详见 §1.2.2）：**

| 偏移 | 类型 | 字段 | 备注 |
|---|---|---|---|
| 1320 | int | `sessionIndex` | |
| 1324 | float | `usedFuel` | |
| 1328 | wchar[15] | `deltaLapTime` | 字符串；占位 `-:--:---` |
| 1360 | int | `iDeltaLapTime` | ms |
| 1364 | wchar[15] | `estimatedLapTime` | 字符串 |
| 1396 | int | `iEstimatedLapTime` | ms；N/A = 2147483647 |
| 1400 / 1408 | int | `isDeltaPositive` / `isValidLap` | |
| 1404 | int | `iSplit` | ms |
| 1412 | float | `fuelEstimatedLaps` | 余油可跑圈数 |
| 1416 | wchar[33] | `trackStatus` | 赛道状态串（`OPTIMUM` / `FAST` / `GREEN` …） |
| 1484 | int | `missingMandatoryPits` | N/A = 255 |
| **1488** | float | **`Clock`** | **一天中的时间（秒）** —— 这就是本项目说的 `timeOfDay` |
| 1492 / 1496 | int | `directionLightsLeft` / `directionLightsRight` | 转向灯 |
| 1500..1528 | int×8 | `GlobalYellow` `GlobalYellow1` `GlobalYellow2` `GlobalYellow3` `GlobalWhite` `GlobalGreen` `GlobalChequered` `GlobalRed` | 全局旗（每面一个 int） |
| 1532 | int | `mfdTyreSet` | MFD 上选的胎套编号 |
| 1536 | float | `mfdFuelToAdd` | |
| 1540/1544/1548/1552 | float | `mfdTyrePressure` LF/RF/LR/RR | |
| **1556** | int | **`trackGripStatus`** | `ACC_TRACK_GRIP_STATUS`：0 GREEN 1 FAST 2 OPTIMUM 3 GREASY 4 DAMP 5 WET 6 FLOODED |
| 1560/1564/1568 | int | `rainIntensity` / `rainIntensityIn10min` / `rainIntensityIn30min` | `ACC_RAIN_INTENSITY`：0 无雨 … 5 雷暴（实测无雨 = 0） |
| **1572** | int | **`currentTyreSet`** | **当前使用的胎套编号** |
| 1576 | int | `strategyTyreSet` | 策略里的下一套 |
| 1580 / 1584 | int | `gapAhead` / `gapBehind` | 与前/后车距离（ms） |

实测结构体大小 **1588 字节**（映射容量更大，1588 之后全 0）。

### 1.4 Static 页关键字段偏移（`SPageFileStatic`）

| 偏移 | 类型 | 字段 | 备注 |
|---|---|---|---|
| 0 | wchar[15] | `smVersion` | 例如 `1.8.12` —— **布局自检的锚点** |
| 30 | wchar[15] | `acVersion` | ⚠️ 长期停在 1.7，不能用于判断版本 |
| 60 | int | `numberOfSessions` | |
| 64 | int | `numCars` | ⚠️ **不是实时的**：实测服务器上已有 3 辆车时它仍是 **2**（只在赛节开始时定，中途有人加入不会变）→ "总车数"要用 Graphic `activeCars`(252) 或广播报名表条数 |
| 68 | wchar[33] | `carModel` | |
| 134 | wchar[33] | `track` | ✅ 2026-10 实测：**纽北（24h 布局）= `nurburgring_24h`**（探针 `--probe` 读 Static 页） |
| 200 / 266 / 332 | wchar[33] | `playerName` / `playerSurname` / `playerNick` | |
| 400 | int | `sectorCount` | |
| 404 / 408 | float | `maxTorque` / `maxPower` | |
| 412 | int | `maxRpm` | 转速表要用它 |
| 416 | float | `maxFuel` | |
| 420 | float[4] | `suspensionMaxTravel` | |
| 436 | float[4] | `tyreRadius` | |
| 452 | float | `maxTurboBoost` | |
| 456 / 460 | float | `deprecated_1` / `deprecated_2` | |
| 464 | int | `penaltiesEnabled` | |
| 468..488 | float/int | `aidFuelRate` `aidTireRate` `aidMechanicalDamage` `aidAllowTyreBlankets` `aidStability` `aidAutoClutch` `aidAutoBlip` | |
| 496/500/504 | int | `hasDRS` / `hasERS` / `hasKERS` | |
| 508 | float | `kersMaxJ` | |
| 512/516 | int | `engineBrakeSettingsCount` / `ersPowerControllerCount` | |
| 520 | float | `trackSPlineLength` | |
| 524 | wchar[33] | `trackConfiguration` | |
| 592 | float | `ersMaxJ` | |
| 596/600 | int | `isTimedRace` / `hasExtraLap` | |
| 604 | wchar[33] | `carSkin` | |
| 672 | int | `reversedGridPositions` | |
| 676 / 680 | int | `PitWindowStart` / `PitWindowEnd` | **进站窗口（圈号区间）**；练习赛实测 0 / -1000（无窗口） |
| 684 | int | `isOnline` | |

**1.9 追加区（688 起，实测）**：

| 偏移 | 类型 | 字段 | 实测 |
|---|---|---|---|
| 688 | wchar[33] | `dryTyresName` | `"DHE"`（干胎名，比 Graphic 的 `tyreCompound`（`"dry_compound"`）更具体） |
| 754 | wchar[33] | `wetTyresName` | `"WH"` |

⚠️ **不要再把 Static 的大小当成 688 或 784**：1.8.12 的结构体在 688 结束，1.9 又从 688 起追加了轮胎名等字段（实测至少到 820）；
探针能请求到 784 只说明**映射容量 ≥ 784**，不代表结构体大小（容量是按页对齐分配的，Graphic 页同样能请求到 4096 而结构体只有 1588）。

**Static 布局自检方法（也是 PitWindow 偏移的验证方式）**：`--probe` 会把 Static 的字符串也列出来 ——
`1.9`@0、`1.7`@30、`carModel`@68、`track`@134、`playerSurname`@266、`trackConfiguration`@524、`carSkin`@604 全部落位，
说明 688 之前的布局（含 676/680 的 PitWindow）成立；实测 `PitWindowStart=0`、`PitWindowEnd=-1000`（练习赛无窗口）、`isOnline=0`。

### 1.5 怎么确认偏移没算错（重要）

1. **读 Static 的 `smVersion`（偏移 0，30 字节 UTF-16LE）**：正常应得到 `1.8.12` 这类可读字符串；如果是乱码，说明整页布局假设都不对。现有读取器已经把它打到 stderr（应用会丢弃读取器的 stderr，要看就单独在终端里运行读取器：`[reader] 已连接共享内存 … smVersion=…`）。
2. **按类型做合理性检查**：`position` 应在 1..(车辆数)、`iBestTime` 应是合理毫秒数（如 100000 左右）、`flag`/`penalty` 应在枚举范围内、`numberOfLaps` 非负。
3. 每次 ACC 大版本更新后重跑一次上面两步。

### 1.6 判罚（Penalty）能拿到什么

只有两处来源：**共享内存 Graphic 的 `penalty`(1228) / `penaltyTime`(1220)**（只管"我"），以及
**UDP 广播的 `BROADCASTING_EVENT`**（含别人的判罚消息文本）。

**逐项可得性**（用户要的那几项）：

| 想显示的 | 能拿到吗 | 来源 / 判据 |
|---|---|---|
| **DT**（切弯 / 维修区超速 / 忽略 stint） | ✅ | `penalty ∈ {1, 7, 19}` |
| **SG10** / **SG20** / **SG30** | ✅ | `penalty ∈ {2,8}` / `{3,9}` / `{4,10}` |
| **DSQ** | ✅ | `penalty ∈ {5, 11, 13, 15, 16, 17, 18, 20, 21, 22}` |
| 最快圈被取消（`RemoveBestLaptime`） | ✅ | `penalty ∈ {6, 12}` |
| **直接罚时 `+xx s`** | ⚠️ **待实机确认** | `penalty == 14`（`ACC_PostRaceTime`），秒数取 `penaltyTime`；`penaltyTime` 同时也是 **SG 的等待秒数**，两者要靠实机分辨 |
| **Cut 警告次数 `x/3`** | ❌ **拿不到** | 共享内存**没有**任何 cut 警告字段（Graphic 全表 + 1.9 追加区都翻过）；广播 `BroadcastingCarEventType` 只有 `None/GreenFlag/SessionOver/PenaltyCommMsg/Accident/LapCompleted/BestSessionLap/BestPersonalLap`，**没有** cut 警告事件 |
| 判罚的**文字说明**（也含别人的） | ✅（文本待实测） | 广播 `BROADCASTING_EVENT`(7) 的 `type == 3`（`PenaltyCommMsg`）：`Msg` 字符串 + `carId` |

⚠️ `flag == 6`（`ACC_PENALTY_FLAG`）只表示"正在亮判罚旗"，**不是**判罚类型 —— 要类型还得看 `penalty`。

**`ACC_PENALTY_TYPE` 完整枚举**（原样来自 `ACC-SharedMemory官方字段说明.txt`，项目里按这张表翻译成 `DT/SG10/SG20/SG30/DSQ/NO BEST/+Ns`）：

| 值 | 枚举 | 原因 |
|---|---|---|
| 0 | `ACC_None` | — |
| 1 / 2 / 3 / 4 / 5 / 6 | `DriveThrough` / `StopAndGo_10` / `StopAndGo_20` / `StopAndGo_30` / `Disqualified` / `RemoveBestLaptime`（后缀 `_Cutting`） | 切弯 |
| 7 / 8 / 9 / 10 / 11 / 12 | 同上六个（后缀 `_PitSpeeding`） | 维修区超速 |
| 13 | `Disqualified_IgnoredMandatoryPit` | 未完成强制进站 |
| **14** | `PostRaceTime` | **赛后罚时**（`+xx s`） |
| 15 / 16 / 17 | `Disqualified_Trolling` / `_PitEntry` / `_PitExit` | 恶意行为 / 维修区入口 / 出口 |
| 18 | `Disqualified_Wrongway`（**文档值**） | 逆行 —— ⚠️ **实测出现的是 22**，18 已废弃 |
| 19 / 20 / 21 | `DriveThrough_IgnoredDriverStint` / `Disqualified_IgnoredDriverStint` / `Disqualified_ExceededDriverStintLimit` | 车手 stint 规则 |
| **22** | ——（文档没写） | 逆行，**实测值** |

**Cut 警告次数的替代方案**（用户要 `Cut x/3`，但游戏不给）：

1. **当前实现：不显示 cut**（用户要求）—— 「判罚」组件只在**真的被判罚**时显示红色 chip，没有判罚时整块（含背景）都不渲染；
2. ~~数广播 `PenaltyCommMsg`~~ —— **实测否决（2026-10）**：故意连续切弯拿到 cut warning 后，一局总共只有 34 条广播事件，
   格式只有两种：**`type=5`（`LapCompleted`）**，`msg` 是圈速字符串（`"01:50.145"`）；**`type=4`（`Accident`）**，
   `msg` 是 `"#vs. #-1004399936"` 这种**坏文本**（ACC 自己的占位符没替换，别去解析它）。
   ⇒ **一条 `type=3`（`PenaltyCommMsg`）都没有：切弯警告根本不走广播**。
   留个尾巴：真被判 **DT/SG** 时会不会来一条 `type=3`，还没验证（拿到真判罚时需要临时在 `handleMessage` 的 `BROADCASTING_EVENT` 分支里解析并打印一次，看完删掉）。
3. **用 `--probe` 差分找字段（推荐的下一条路，工具已备好）**：`node native/probe-diff.cjs`（[native/probe-diff.cjs](native/probe-diff.cjs)）会把几份 `--probe` 输出做差分，并把"值单调递增、增量恒定"的槽位单独列为**候选计数器**。步骤：
   ① 进车后**把车停稳**（不动），`native\out\acc-shm-reader.exe --probe > cut-0.txt`；
   ② 切一次弯拿到 1 个警告 → 回来**停稳** → `--probe > cut-1.txt`；
   ③ 再切一次 → 停稳 → `--probe > cut-2.txt`；
   ④ `node native/probe-diff.cjs cut-0.txt cut-1.txt cut-2.txt` → 看"候选计数器"里有没有 `0,1,2` 这种。
   ⚠️ 必须**停稳**再 dump：车一动，速度/位置/圈速几百个槽位都在变，噪音会淹掉它。1.9 追加区那些字段当年就是这么定位的（见 §1.2.2）。**找到就能真正显示 `Cut x/3`**，而且是唯一不碰游戏内存的路子。
4. 读游戏进程内存（本项目已有 MinHook 基建：`native/hook` + `native/build-hook.cjs`）—— 最贵，要先逆向出那个结构。

---

## 2. UDP Broadcasting（其他车 / 排行榜 / 判罚）

> ⚠️ 置信度说明：**本节尚未在本项目里实现过**，内容来自 `ACC-接口文档调研.md` 的考证（官方论坛帖 + 服务器手册 + 社区实现）。消息名与字段布局的**唯一权威是随游戏发布的 C# 文件**
> `sdk/broadcasting/Sources/ksBroadcastingNetwork/BroadcastingNetworkProtocol.cs`。**不要把社区博客里的数字消息 ID 当规范**（官方只公开枚举名）。

| 项 | 值 |
|---|---|
| 配置文件 | `Documents/Assetto Corsa Competizione/Config/broadcasting.json` |
| 端口键 | **`updListenerPort`**（Kunos 自己的拼写错误，就是这么写），示例默认 **9000**；另两个键与密码有关，以游戏生成的模板为准 |
| 谁监听 | **ACC 监听，我们主动发**。没配好这个文件就收不到任何数据 → 要检测并引导用户开启 |
| 注册 | **必须先发 `REGISTER_COMMAND_APPLICATION`**（displayName / 密码 / `updateInterval` 毫秒），否则一条数据都收不到；随后 `REQUEST_ENTRY_LIST`、`REQUEST_TRACK_DATA` |
| 需要的数据 | 其他车实时状态：`REALTIME_CAR_UPDATE`；参赛名单：`ENTRY_LIST` / `ENTRY_LIST_CAR`；**赛道名 + 长度（米）**：`TRACK_DATA` |
| 赛道数据 `TRACK_DATA`(5) | 请求：`REQUEST_TRACK_DATA`(11) + `connectionId i32`（5 字节）。回包：`[type][connectionId i32][trackName(u16+UTF8)][trackId i32][trackMeters i32][相机集个数 u8 → 集合名 + 相机个数 u8 → 相机名×n][HUD 页个数 u8 → 页名×n]`。**`trackMeters` = 整条 spline 的米数** —— 把 spline 差值换算成米要用它（`Δ距离(m) = Δspline × trackMeters`，也是 ACC 官方示例算 live gap 用的量）。<br>布局来自官方 SDK，按 [acc-broadcast](https://www.npmjs.com/package/acc-broadcast) 的 `structs.js` 抄 —— 该实现与本项目**实测确认**过的 `ENTRY_LIST`/`ENTRY_LIST_CAR`/`REALTIME_CAR_UPDATE` 三处布局**逐字段一致**，可视为 SDK 的忠实移植。<br>✅ **2026-10 已用真实报文确认**（ACC 1.9，Circuit Ricardo Tormo Valencia）：`name="Circuit Ricardo Tormo Valencia"`（30 字节）、`trackId=24`、**`trackMeters=4005`** —— 与该赛道真实长度 4.005 km 完全一致，**单位就是米**；且解析器报 `trailingBytes=0`（**整条报文被完整消费**）→ 布局与 SDK 严格吻合，相机集/相机/HUD 页的嵌套结构也一路对得上。<br>（当时用于核对的 `[broadcast track data]` 诊断日志已随"应用不打日志"一起删除；要再核对就临时加回，并注意终端代码页不是 UTF-8 时中文会乱码并**吃掉字节**，诊断行要写成纯 ASCII。） |
| 秒差与名次怎么算 | **名次一律用广播 `position`(@22)**（正赛也不再自算）；**秒差**用报文 `delta`(@34, i32)（= 与**后**一名的差距）**按名次逐级累加**：我 P3、P2 delta=2s、P1 delta=1s → P2 显示 +2s、P1 显示 **+3s**；我后面的取负。**圈差**用 `laps` 直接相减，差整圈时秒差为 `null`（界面 ±N L）。排位/练习的秒差仍用最快圈之差。 |
| 二进制编码 | 小端；**首字节 = 消息类型**；字符串 = UInt16 长度 + UTF8；数组 = 1 字节个数；枚举 = 1 字节 |
| 实现方式 | 主进程用 Node 内建 `dgram` 即可，无需原生模块 |
| 硬边界 | **广播里没有任何人的油门/刹车/转向/轮胎**（包括自己）→ 这类数据只能走共享内存 |
| 端口别混 | `updListenerPort`(9000) ≠ 专用服 `configuration.json` 的 `udpPort`/`tcpPort`（实际 9231/9232）。**9233 不存在** |

---

### 附：赛道识别（长圈判定）

✅ **2026-10 实测确认**（用户提供广播日志；注意 GBK 终端会把 `ü` 显示成"眉"，真实字符串是 `Nürburgring`）：

| 赛道 | 广播 `TRACK_DATA.trackName` | `trackId` | `trackMeters` | 判定 |
|---|---|---|---|---|
| **纽北（24H 布局）** | `24H Nürburgring` | 25 | **25300** | **长圈 → 120 段** |
| **纽南（GP）** | `Nürburgring` | 8 | **5137** | 常规 → 30 段 |
| 瓦伦西亚 | `Circuit Ricardo Tormo Valencia` | 24 | 4005 | 常规 → 30 段 |

**两套命名不一样，别混用**：

| 来源 | 纽北上的值 | 说明 |
|---|---|---|
| 共享内存 Static `track`(@134, wchar[33]) | `nurburgring_24h` | **短名/slug**；读取器目前**没有**把它带进 JSON |
| 广播 `TRACK_DATA.trackName` | `24H Nürburgring` | **全名**（显示名） |

⚠️ **「纽南」GP 的广播名就是裸的 `Nürburgring`** —— 只按 `nurburgring` 匹配会把 5.1km 的 GP 误判成长圈
⚠️ 主进程原来的 `isLongTrack()` 已随段表机制一起删除；「燃油」窗判断"异常圈速"用的是 `src/overlay/fuel.ts` 自己的 `maxLapMsForTrack()`（>15km 视为纽北这类超长圈）。

```ts
if (/nordschleife|schleife|24h/i.test(name)) return true          // 名字只认明确的长赛道字样（纽北全名含 "24H"）
return typeof track.trackMeters === 'number' && track.trackMeters > 15000   // 主判据：长度（25300 vs 5137）
```

超长赛道（纽北）一圈 **120 段**，其它赛道一律 **30 段**（`GAP_SEGMENTS` / `GAP_SEGMENTS_LONG`，由 `setGapSegments()` 在赛道数据到达时切换，见 `acc-broadcast.ts`）。


## 3. 本项目里的落点（改代码看这里）

### 3.1 数据流

```
Local\acpmf_*  ──►  native/out/acc-shm-reader.exe   （原生侧，只读需要的字节）
                        │ stdout：每行一个 JSON
                        ▼
electron/main/telemetry.ts  ──►  telemetry:data（IPC，≤30Hz，只带变了的字段）
                            ──►  telemetry:leaderboard（IPC，排行榜整表，内容变了才发）
                            ◄──  telemetry:sync（覆盖层窗口订阅好后要一次全量）
                        ▼
src/overlay/telemetry.ts  ──►  useTelemetry()（模块级 reactive，按值合并）/ onTelemetrySample()
                        ▼
src/components/overlay/*.vue  ──►  画到透明置顶窗口里
```

### 3.2 文件清单

| 文件 | 职责 |
|---|---|
| `native/shm-reader/acc-shm-reader.cs` | 读取器（C#，刻意保持 C# 5 语法以便系统自带 `csc.exe` 编译） |
| `native/build-shm-reader.cjs` | 编译脚本（优先 VS 的 Roslyn `csc.exe`，兜底 `%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe`）；`pnpm build:reader` |
| `native/out/acc-shm-reader.exe` | 产物（`native/out/` 在 .gitignore 里，**新克隆需先 `pnpm build:reader`**；`pnpm build` 已包含）<br>⚠️ **重编时若读取器正在跑会写不进去**（CS0016，文件被占用）：先 `Rename-Item` 把 exe 改成 `acc-shm-reader.exe.old`（运行中的进程不受影响，仍是旧映像），再编译就能写到原路径；下次应用重启读到的就是新 exe（`.old` 届时可删）<br>Static 页字段（`numCars`/`carModel`/`playerNick`/进站窗口）**每 5s 重读一次** —— 实测这些并非"会话内不变"（有车加入时 `numCars` 不更新，图形页 `activeCars` 才是实时的） |
| `electron/main/telemetry.ts` | spawn 读取器、解析、推送、**1.2 秒停更看门狗**、读取器退出自动重启、`CC_TELEMETRY_SIM=1` 模拟源<br>**推送协议**：`telemetry:data` 只带和上一次相比变了的字段（`sameValue` 结构比较，不 stringify），排行榜走 `telemetry:leaderboard`；新窗口（页面加载/重载后）发 `telemetry:sync` 拿一份全量再收增量。⚠️ 不能由主进程在建窗时主动推全量：页面没加载完时发的 IPC 会被丢掉，那个窗口就永远缺准静态字段<br>**游戏进程探测**在 `electron/main/game-process.ts`（全应用唯一一处 tasklist）：读取器数据在流动 30s 一次、停更或没在读 3s 一次（`setFastProbe`） |
| `electron/main/overlay.ts` | 覆盖层窗口管理；`getOverlayWindows()` 给遥测推送用；`setGamePaused()` 接收遥测侧的暂停判定<br>**暂停隐藏**：`state.hideWhenPaused`（默认开，存 `overlay.json`）为真且判定暂停时，`isSuppressed()` → `syncWindows()` 销毁全部覆盖层窗口；**只影响渲染，不动 `state.items`**，所以恢复时各遥测窗的显隐/坐标/层级原样回来 |
| `electron/preload/index.ts` | `window.overlay.onTelemetry(cb)` / `onLeaderboard(cb)` / `requestTelemetrySync()`（透传，无需为新字段改） |
| `src/vite-env.d.ts` | 上面三个的类型声明，载荷类型直接引用 `TelemetryState`（加字段**不用**再改这里） |
| `src/overlay/telemetry.ts` | 渲染侧 `useTelemetry()` / `onTelemetrySample()`；**刻意不用 Pinia**（覆盖层窗口没接，避免两窗口抢 localStorage） |
| `src/overlay/registry.ts` | 遥测窗注册表：加一行就在管理面板侧边栏出现 |
| `src/components/overlay/BaseOverlayTemplate.vue` | 组件基座（背景/拖动/等比缩放/透明度/锁定/控制条） |
| `src/components/overlay/BaseOverlayDriving.vue` | 「行驶状态」组件（曲线 + 开度槽 + 竖向转向条 + 车速/挡位/转速）<br>曲线线宽 4px、横轴固定 **6 秒**（按时间映射，样本疏密无关；停更时用最后样本时间当右边缘，画面自动冻结）；**纵向绘制区按半个线宽（2px）内缩** —— 否则 v=1 时线心落在 y=0，4px 会被画布边缘裁掉一半（0% 同理），内缩后 100%/0% 都能看到完整 4px，而 0.5 仍正好落在中线上；**TC 介入（Physics 204）**时油门曲线那一段与油门槽按介入值由绿线性过渡到黄，**ABS 介入（Physics 252）**时刹车曲线那一段与刹车槽由红线性过渡到蓝（实测这两个字段只有 0/1，插值是为中间值留的后路；过渡量化 16 档以便曲线分段批处理）<br>**转向**：图表上用**灰色曲线**表示（`STEER_COLOR`），以中线为零点 —— 向上=往左打、向下=往右打；`steerAngle` 官方定义是 **-1.0..1.0 的比值**（不是角度），所以极值取 1.0（实车若发现左右相反，把 `STEER_UP_IS_LEFT` 改成 false 即可）。开度槽右侧另有一条**竖向转向条**（宽 4px = 原横条粗细，高与两个开度槽一致），同样以中线为基准向上/向下填<br>读数块（车速/挡位/转速）宽度 62px、右对齐 |
| `src/overlay/tyreImpact.ts` | **冲击掉胎压检测**（纯逻辑，可单测）：盯 `wheelsPressure[4]`(88) 的瞬时下跌 —— 与最近 400ms 内最高值相比掉 ≥0.01 psi 记一次，累计到该轮胎；自然降温约 0.004~0.008 psi/s（400ms 内 ≤0.003）不会误判；两帧间隔 >1.5s 视为"暂停/断流"（主进程暂停时根本不推数据），断流后第一帧只重设基线，任一轮胎变化 >1.00 psi 则全部清零（玩家重置车辆/胎压） |
| `src/components/overlay/BaseOverlayTyre.vue` | 「轮胎」组件（竖版：胎温色块 / 胎压 / 刹车温度块 / padLife 百分比 / 胎种+胎套编号 + 中间灰字 `BRAKE 前/后` 刹车片型号；每个轮胎矩形**外侧**再挂一条 6px 滑移槽：灰底、白色填充，≥1.60（满槽 2.00）整条转红）<br>色带（用户定）：**胎温** ≤50℃ 蓝 → 88℃ 绿 → 99℃ 黄 → ≥110℃ 红；**刹车片温度** ≤100℃ 蓝 → 400℃ 绿 → 650℃ 黄 → ≥950℃ 红；段内线性，胎温色块额外压暗到 72% 保证白字可读<br>**冲击掉压表现**：命中瞬间该轮胎叠一层红色圆角覆盖（连胎温数值一起盖住），**先保持完整红色 0.8s、再用 1.3s 渐隐**回原色（`IMPACT_HOLD_MS` / `IMPACT_FADE_MS`，时间曲线用共用的 `src/overlay/flash.ts`），同时胎压数字颜色由红渐变回白色；前轮矩形下方 / 后轮矩形上方用**黄色、比胎压小一号且不加粗**（16px/400）显示该轮胎累计掉掉的胎压（初始 `0.00`） |
| `src/components/overlay/BaseOverlaySession.vue` | 「赛节信息」组件（**横向长条一行字**：气温·赛道温度 → 抓地缩写 → 旗(绿/黄/红/蓝) → 赛节(进站窗口开启时反白) → 旗 → 游戏内时间）<br>旗帜取色规则见 §1.2.3；进站窗口用 Static 676/680 + `completedLaps` 判定；**尺寸按内容自适应**（见下面的约定） |
| `src/overlay/damage.ts` | **车损换算 + 碰撞检测**（纯逻辑，可单测）：车身 `carDamage` 是"损伤点"（秒 = 原始 ÷ 3.542，`DAMAGE_RAW_PER_SECOND`）、悬挂是 0..1 等级（每 1 = 30 秒）；碰撞判据 = 车身+悬挂的**修车秒数变大 ≥0.02s**（这两种损伤在 ACC 里只会累计，变小说明维修/重置），两帧间隔 >1.5s 视为暂停过、那一段不计入 |
| `src/overlay/flash.ts` | 覆盖式闪烁的进度曲线（纯函数 `flashProgress(elapsed, hold, fade)`：`hold` 内恒为 0 = 全不透明，之后线性回到 1）；车损与轮胎共用<br>⚠️ **非有限时间必须返回 1（已复原），绝不能返回 0** —— "从没命中过"的通道拿 `-Infinity` 当哨兵，返回 0 会让一次冲击把**所有**通道刷成红色并永久卡住（p < 1 让 rAF 一直空转），实测踩过 |
| `src/components/overlay/BaseOverlayDamage.vue` | 「车损」组件（俯视图：上=前/下=后/左=左/右=右，每条边外侧 4px 圆角长条按修车时长 0s 白→7.5s 黄→15s 红；上下横排文字、左右竖排文字且字底朝正中；中央上=Suspension、下=Total=centre+悬挂；时长按 `分:秒.百分秒`；无损伤显示灰字 `No Damage`）<br>单位标定见 §1.2.2（原始损伤点 ÷ 3.542 = 游戏内修车秒数）<br>**Suspension / Total 的数值在有损伤时为橙色 `#f97316`**（No Damage 仍是原来的灰色细字，样式不变）；**碰撞时整块组件覆盖红色：保持 0.1s → 0.3s 过渡回原样**。覆盖层 `.collision-flash` 用 `position: fixed; inset: 0` —— 最近的 transform 祖先是基座的 `.cc-overlay-scaler`，所以它正好铺满整个组件（背景与所有元素都在它下面）并跟着缩放 |
| `src/components/overlay/BaseOverlayWeather.vue` | 「天气预报」组件（**默认 168×76**，内部按此尺寸定：标签 18px、图标 32px、列宽 36px；两排一一对应 —— 第一排标签 `0'` / `10'` / `30'`，中间一条占满整宽的灰色 2px 分割线（上边距 10px > 下边距 4px），第二排是对应时刻的雨强图标）<br>数据：Graphic `rainIntensity`(1560) / `rainIntensityIn10min`(1564) / `rainIntensityIn30min`(1568)，都是 `ACC_RAIN_INTENSITY`（0..5）<br>图标见 `WeatherIcon.vue`：0 太阳 / 1 云+1 斜线 / 2 云+2 斜线 / 3 云+3 斜线 / 4 云+3 根大间隔虚线 / 5 云+两侧朝左虚线+中间空心闪电（闪电顶端伸进云里、下端低于雨线）；没数据画灰色短横<br>⚠️ **尺寸自适应只增不减**：内部尺寸改大后，已存在的实例还存着旧 baseWidth/baseHeight（基座的 `.cc-overlay-content` 是 `overflow: hidden`，会被裁掉），所以挂载后量一次内容尺寸，**只在装不下时**撑开并回写 `onCommit`（不缩小，免得跟用户手动放大打架） |
| `src/components/overlay/WeatherIcon.vue` | 上表用的矢量图标（24×24 viewBox、纯白、只接一个 `kind: number \| null` prop；尺寸交给外层 CSS） |
| `src/components/overlay/BaseOverlayElectronics.vue` | 「电控」组件（**默认 86×46**：两个 34px 正方形圆角格子横向排列，圆角 6px、**2px 描边**；每格**上边缘**一行 8px 小标签（TC / ABS），**正中**是当前挡位 18px/800 加粗大字，颜色整格一致）<br>TC：默认无背景 + 绿色描边/字（`#22c55e`）；**介入时**黄色描边 + 黄底 + 黑字（`#f5c400`）。ABS：默认无背景 + 红色描边/字（`#ef4444`）；**介入时**蓝色描边 + 蓝底 + 黑字（`#3b82f6`）<br>数据：**挡位**取 Graphic `TC`(1268) / `ABS`(1280)（0..N，实测这台车 6/6）；**配色**看 Physics `tc`(204) / `abs`(252) 的 0/1 介入标志。没数据时整体降透明度（`is-idle`）。尺寸自适应只增不减 |
| `src/components/overlay/BaseOverlayRanking.vue` | 「排名&圈速」组件（**默认 476×212** = 实测内容 441×177 + 四边各 16px 等宽内边距；内容层 `max-content` + 居中，并有**只增不减**的尺寸自适应）<br>**整体用三列栅格**（`column-gap:18px`）让两排共用列轨道 → 下排三竖排的左边缘分别与上排三个元素**精确对齐**：第 1 列 ↔ 车号矩形、第 2 列 ↔ 当前圈计时、第 3 列 ↔ delta（实测三处偏移均为 0px）<br>上排：**车号圆角矩形**（数字 34px/700 **横向居中**；**不显示评级字样**，只用底色区分评级：**AM 红底黑字 `#ef4444` / SILVER(PRO-AM) 灰底白字 `#9ca3af` / PRO 白底黑字 `#ffffff`**）+ **当前圈计时**（`MM:ss.000`，40px/700）+ **delta 圆角矩形**（2px 描边；正=更慢：红描边 `#ef4444` + 深红底 `#3d0b0b` + 浅红字 `#fee2e2`；负：绿 `#22c55e` / `#062b14` / `#dcfce7`；填充槽用**与描边完全一致的实色**（不带透明度），按 `\|delta\|/0.5` 从左向右填、>0.5s 恒满，只有正 delta 填槽）。**delta 是唯一没有 ×2 字号的内容**（保持 14px）<br>下排三竖排：① **只显示总排名/总车手数量**（`12` **32px/700**，与当前圈计时同号；`/24` **20px/400** 小一号，放在数字**正下方**、水平居中）—— 用户后来要求**取消组别名称、组别内名次与组别车数**（组别名/组别名次的实现仍在主进程与 `lapFormat` 里，只是这个组件不再渲染）② `Best`/`Last`/`Pred`/`Stint`（标签 20px/400、数值 22px/700；Pred = 最快圈 + delta 实时算；**Stint 时长直接用官方"还允许开多久"** `driverStintTimeLeft`(1312)，实测哨兵：**-1000 = N/A**、**65535000 ms（= 65535 s）="无限制"** → 只有"0 < 值 ≤ 8 小时"才显示该行，否则整行隐藏；Stint **圈数**官方没有、由 `stint.ts` 自己累计）③ `Total`/`Stint` 圈数（44px/700 数字 + 20px 标签）—— 两块做成**同一栅格的两行两列**，所以 **Total/Stint 字样左侧纵向对齐**（实测同为 689px），数字列宽取最宽的那个（`13`）<br>数据：Graphic `position`(132)/`completedLaps`(136)/`iCurrentTime`(140)/`iLastTime`(144)/`iBestTime`(148)/`iDeltaLapTime`(1360)+`isDeltaPositive`(1400)；Static `carModel`(68)→组别（查 `carData`）、`numCars`(64)→总车数<br>⚠️ **车号 / 评级 / 组别内名次 / 组别内车数 共享内存里没有**，只能来自 UDP Broadcast（`ENTRY_LIST_CAR`）。**实测反证**：Graphic `carID[60]`(976) 里装的是 **ACC 会话车号**（实测 solo 时 `activeCars`(252)=1、`carID[0]`=`playerCarID`(1216)=**1001**），并不是车型 id，所以"靠场上所有车的车型自己统计组别"在共享内存里做不到 —— 按组统计需要广播里 `carId → carModel` 的映射。快照里这 4 个字段（`raceNumber`/`driverCategory`/`cupPosition`/`cupCarCount`）目前恒为 null，组件优雅降级（无车号就不画矩形、无组别内名次就只显示总名次），接上广播即自动有值 |
| `src/components/overlay/BaseOverlayFuel.vue` + `src/overlay/fuel.ts` | 「**燃油**」：四行，每行 = **加粗数值 + 不加粗小字标签**（值 22px/700、标签 12px/400，`font-variant-numeric: tabular-nums`）：`62.40L left` / `3.15L /lap` / `19.8 Laps est.` / `59.85L target`。**两列栅格**（`max-content max-content`），数值左对齐、**标签右对齐 → 四个标签右边缘齐平**（实测四行右边缘间距都是 14px = 右侧内边距 ✓）。尺寸按内容自适应（挂载贴合 + 运行中只增不减，实测 176×126）。<br>数值来源：① **left** = Physics `fuel`(12)；② **/lap** = Graphic `fuelXLap`(1284, float)，无效时退回 `usedFuel ÷ completedLaps`；③ **est.** = `fuel ÷ 每圈油耗`；④ **target** = `min(本节剩余 sessionTimeLeft, Stint 剩余 driverStintTimeLeft) ÷ 平均圈速 × 每圈油耗`，**上限 120L**（到顶显示 `120.0L`），**平均圈速未知时显示 `--`**。<br>**平均圈速自己累计**（共享内存没有平均值）：逐圈取 `iLastTime`（跨线时），**排除有进站的圈** —— 用广播 `REALTIME_CAR_UPDATE` 的 `carLocation`@19（SDK `CAR_LOCATION`：1=Track 2=Pitlane 3=PitEntry 4=PitExit，跑这圈期间出现过 2/3/4 就丢弃），只保留**最近 10 个**有效圈（滚动窗口，油量变化会让早期圈偏慢）；0 / INT_MAX / 圈数倒退都处理了。Stint 剩余无效（练习赛 -1000、无限制 65535s 哨兵）时只用本节剩余。纯逻辑在 `src/overlay/fuel.ts`（19 项断言）|
| `src/overlay/lapFormat.ts` | 圈速/时间格式化与判定（**纯函数，可单测**）：`formatLapTimeMs` → `MM:ss.000`、`formatLapShort` → `M:ss.000`、`formatDeltaSeconds` → `±0.000`、`deltaFillRatio`（**满槽 0.5s**）、`predictLapMs` = 最快圈 + 有符号 delta（三者都过 `TIME_SENTINEL` 校验）、`formatPlacement` → `4/19`、`driverCategoryOf`（0/1/2 → am/silver/pro）<br>⚠️ **`TIME_SENTINEL = 2147483647`**：官方在"还没做出成绩"时 `iBestTime`/`iLastTime`/`iCurrentTime`/`iEstimatedLapTime` 会返回 **INT_MAX**（实测第一圈就是），按毫秒格式化会显示成 `35791:23.647` —— 必须当无效值显示 `--:--.---`<br>车型→组别：`buildCarGroupIndex(carData)` + `carGroupOf(model, index)`（`carGroupOfId(id, index)` 备用），数据源是项目自带的 `src/utils/carData.js`（顶层键就是 GT3/GT4/GTC/TCX，实测 GT3=31 / GT4=11 / GTC=3 / TCX=1），**拿到 Static `carModel` 直接查表**即可，不再猜车名规则 |
| `src/overlay/penalty.ts` | **判罚 → 圆角矩形（chip）的纯逻辑**（判罚组件的全部翻译规则都在这里，组件只管排版）。输入 `penalty`(Graphic 1228) + `penaltyTime`(1220)，输出 `{key,text,title}[]`：<br>· **没有判罚（`penalty<=0`）→ 返回空数组** —— 组件据此整块不渲染（用户要求：连背景都不显示）<br>· `penalty==14`（`PostRaceTime`）→ `+{penaltyTime}s`（秒数读不到时 `TIME`）<br>· 其余 `penalty>0` → `DT` / `SG10` / `SG20` / `SG30` / `DSQ` / `NO BEST`（未知码 `PEN`）；原因（切弯 / 维修区超速 / 强制进站 / stint / 逆行）在 `title` 里悬停显示<br>⚠️ **不显示 cut 警告次数**（游戏没暴露，见 §1.6）；将来若用 `native/probe-diff.cjs` 差分找到那个槽位，再回来加"黄底 cut chip" |
| `src/components/overlay/BaseOverlayPenalty.vue` | 「**判罚**」组件：**一行横向排列的红色圆角矩形**（`border-radius: 6px`、红 `#ef4444` 底白字、字号 14/700）。<br>**没有判罚 → 整块都不显示**（基座 `:background="chips.length > 0"` → 无 chip 时不画那层黑底，内容层也 `v-if` 掉）；**有判罚 → 基座黑底 + chip**（黑底深浅由面板的透明度控制）。此时只剩基座的控制条（解锁后出现）可用来拖动/锁定。<br>⚠️ **尺寸是"精确贴合内容"**（`fitToContent` 直接写 `baseWidth/baseHeight = .pen 的 offsetWidth/offsetHeight`），不是项目里常见的"只增不减" —— 因为黑底就是基座背景层，框比内容大就会变成"上下内边距小、左右大"。用户手动缩放改的是 `item.scale`（基座控制条），所以精确贴合不会跟手动尺寸打架。内容层是 `v-if` 的 → **挂载时量不到东西**，所以量尺寸挂在 `watch(chips)` + `nextTick` 上。<br>`.pen` 的 `padding: 4px` 四边一致（= chip 到黑底的距离）；chip **自身**的内边距是 `3px 9px`（故意左右大于上下，做成横向胶囊形） |
| `src/overlay/stint.ts` | **Stint 圈数累计器**（纯逻辑，可单测）+ 时长累计（备用）：官方 `DriverStintTimeLeft`/`DriverStintTotalTimeLeft`（Graphic 1312/1308）给的是"**还允许开多久**"，组件直接用那个字段显示 Stint 时长；官方**没有**"本 stint 已跑圈数"，所以圈数仍由这里累计 —— 首帧只对齐基线，其后按帧间隔累加（**>1.5s 的间隔视为断流不计时**，暂停时主进程本来就不推数据），`completedLaps` 倒退视为新赛节并整段重置。⚠️ 还**没有**按进站切段（那需要 Graphic `isInPit`(160)，属文档里"1320 之前的推算偏移"，未实测确认，先不用） |
| `electron/main/gap-segments.ts` | **分段跨线秒差 + 正赛名次**（纯逻辑，可单测；被排行榜调用）。口径 = 真实计时那套"同一地点、两个时刻之差"，跨段界线那一刻实测。 |
| `electron/main/acc-broadcast.ts` | **ACC UDP 广播监听器**（拿"共享内存里没有"的那几项：车号 / 评级 / 组别内名次与车数）<br>启动：`initBroadcast({ documentsDir })`（在 `electron/main/index.ts` 里紧跟配置检查之后；退出时 `stopBroadcast()`）<br>**协议要点（全部实机实测，ACC 1.9 客户端在赛道上，两辆车）**：① **不需要绑定配置端口**，从临时端口发注册包到 `127.0.0.1:<port>`，游戏把回包发回发送方地址 ✓；② 注册包 `[1][协议版本]…`，版本 <4 报 `outdated`、**4 通过**（SDK 文档没写这个字节）；③ 版本对了之后若报 `Wrong connection password`，说明**游戏启动后改过 broadcasting.json** —— ACC 只在启动游戏时读它，必须重启游戏；所以**每 10s 重试注册**、每 15s 重刷报名表，游戏重启后自动接上 ✓<br>**报文布局（✅ 按官方 SDK 实现，2026-10 用两代真实报文逐字节复核）**：<br>· `ENTRY_LIST`(4)：`[type][connectionId i32]@1 [车数 u16]@5 [车 id u16 × 车数]@7`（实测新构建 `04 04000000 0100 0000` → connectionId=4、车数 1、id=[0]；旧构建 `04 02000000 0200 e903 ea03` → connectionId=2、车数 2、id=[1001,1002]），并做**长度自校验** `7+2×车数`；<br>· `ENTRY_LIST_CAR`(6)：`[type][carEntryId u16]@1 [modelType u8]@3`（**= 车型 id**，实测 32=ferrari_296_gt3、33=lamborghini_huracan_gt3_evo2）`[teamName: u16 长度+字节] [raceNumber i32] [cupCategory u8] [currentDriverIndex u8] [nationality u16] [车手个数 u8]`，之后每位车手 `[firstName][lastName][shortName]`（都是 **u16 长度+字节**）`+ [category u8] + [nationality u16]`；<br>· `REALTIME_UPDATE`(2)（**节类型与节时长**，实测 84 字节、**结构体紧凑排列无填充**）：`[type][eventIndex u16]@1 [sessionIndex u16]@3 [sessionType u8]@5 [sessionPhase u8]@6 [sessionTime f32 ms]@7 [sessionEndTime f32 ms]@11 [focusedCarIndex i32]@15` 之后是长度前缀字符串（相机/HUD）与天气。实测练习赛：`sessionType=0(Practice)、sessionPhase=5(Session)、sessionTime/EndTime=-1.0f`（本节无固定时长）；**正赛时 `sessionEndTime` 就是本节总时长**（如 1_200_000 = 20 分钟）→ 已接进快照的 `sessionType` / `sessionTimeMs` / `sessionTotalMs`。<br>⚠️ 这段偏移我**写错过两次**（先按"最后 4 字节"读 focused、又自作聪明加了 1 字节对齐填充），都是被真实报文 fixture 抓出来的：改这里必须先跑 `parseRealtimeUpdate` 的报文测试。<br>· `REALTIME_CAR_UPDATE`(3)：`[type][carIndex u16]@1`（**= 车 id**）`[driverIndex u16]@3 [? u8]@5 [? u8]@6 [X/Y/yaw f32 ×3]@7 [carLocation u8]@19 [kmh u16]@20 [position u16]@22 [cupPosition u16]@24 [trackPosition u16]@26 [spline f32]@28 [laps u16]@32`（后面不解析）。<br>⚠️ 参考实现：[EmperorCookie/accapi](https://github.com/EmperorCookie/accapi) 的 `src/accapi/structs.py`（`EntryList = "iH"+"H"×n`、`EntryListCar = "HBsiBBHB"`、`Driver = "sssBH"`）与 `enums.py`。**别再按"实测偏移"猜** —— 早先我凑的那套（`carId u16@3`、`raceNumber u16@6`、车手个数 `u8@14`）在旧构建下恰好全对（那时 `teamName` 为空），玩家有车队名（实测 27 字节）后整体错位 → 车号/评级/组别一起消失。另外：**车 id 域会变**（旧 1001 起 / 新 **0** 起），**别把 0 当非法值**（踩过：`REALTIME_CAR_UPDATE` 判 `carIndex === 0` → 丢了自己那辆车的实时行，组别名次永远算不出来）。<br>**认"我的车"的顺序**（`computeMetaFrom`，纯函数、可用真实报文单测）：① `playerCarId`(Graphic 1216，与广播 carEntryId **同域**，实测新构建两侧都是 0)；② `carModel`(Static) 用 carData 反查车型 id 再匹配 `modelType` —— ⚠️ **同款车有多辆时（例如两辆 huracan gt3 evo2，实测踩过）会认错队友的车**，此时再用"我的总名次 vs 各车广播 `position`"对照，对上哪辆算哪辆；③ 兜底第一个条目。<br>**评级**：广播 `drivers[].category` 是 SDK 的 `DRIVER_CATEGORY`（`{0:Bronze,1:Silver,2:Gold,3:Platinum,255:Unknown}`，见 accapi 的 `enums.py`），**不是**共享内存那套 AM/SILVER/PRO；界面三档映射 **Bronze→AM、Silver→SILVER、Gold/Platinum→PRO**（实测同一位玩家在不同赛节取到过 3 与 1）。<br>**组别内名次自己数**：广播自带的 `cupPosition` **实测不准**（两车 GT3、我总体第 2，广播却给 1 → 界面显示 `1/2`），所以用「**本场**同组里总名次比我好的车数 + 1」算。⚠️ 四个实测坑：① 报名表要**两种请求都发** —— 只发 SDK 形式（`[10][connectionId i32]`，5 字节）时**只回"被关注那辆"车的条目**，服务器上表现为"车号/评级/组别排名一起没了"；再加上**按车形式**（`[10][connectionId i32][carEntryId u16]`，7 字节，实测一次拿到过 51 条 GT3 条目）并**轮转**（每次 8 条，`ENTRY_REQUEST_WINDOW`）才能收全，刷新间隔 1.5s；② **必须按"本场还在跑"过滤** —— `state.cars` 会残留上一场次的车（实测真实 `10/21` 被算成 `24/51`），判据是 20s 内收到过更新（`STALE_CAR_MS`）；③ 收齐判据 = **本场每辆车都拿到报名条目**（别用 `ENTRY_LIST` 的车数，它可能是整个服务器的报名数），不齐就**不发布**组别名次（退回总排名，别显示错数）；④ 条目**不能因为名字怪就丢掉**（条目带着 `modelType`，组别车数靠它统计）。<br>**总车数**：**优先 Graphic `activeCars`(252)** —— 它是唯一在每次实测里都对得上的来源（1/2/3/24 辆都对）；广播条数/本场实时行数兜底，Static `numCars` 最后。⚠️ 实测广播 `ENTRY_LIST` 的车数**两个方向都错过**（场上 2 辆报 1、24 辆报 54=服务器报名数），所以**不能取最大值**（会显示成 `12/54`），也别把 Static `numCars` 混进来（有人退出后总数不降）。<br>**无效圈提示**：盯 Graphic `isValidLap`(1408)（1 = 有效、0 = 无效）。**只在"有效 → 无效"的边沿**触发（挂载时已经是无效圈不闪）：整块红色覆盖（`position: fixed; inset: 0`）**保持 0.5s → 0.5s 淡出**（用共用的 `flashProgress`，同「车损」的做法），并且**无效期间当前圈计时显示红字**，下一圈 `isValidLap` 回到 1 就自动变回白字。⚠️ 早期调研里记过一句"比赛中 `isValidLap` 几乎恒 true（切弯不置 false）"（见 `ACC-接口文档调研.md` §2），所以这个提示可能只在真正被判无效圈（冲出赛道/切弯被罚）时才亮 —— 实机若发现几乎不触发，就是游戏这个字段本身不怎么翻。<br>**总车数**（`totalCarCount` = 报名表条数，实时）：有人中途加入服务器时，监听器遇到"没见过的 carIndex"会立刻重拉一次报名表（2s 节流），所以总车数/组别车数能马上跟上；⚠️ **Static `numCars` 不能用作实时车数**（实测 3 辆车时仍是 2），组件里车数的优先级是 **广播报名表条数 → Graphic `activeCars`(252) → Static `numCars`**。<br>**评级字节**（`ACC_DRIVER_CATEGORY`，实测）：0 = 未知、1 = AM、2 = SILVER(PRO-AM)、3 = PRO<br>**组别**用车型 id 反查 `src/utils/carData.js`（广播里的 carGroup 字节在练习赛里恒为 0，不可靠）<br>解析全部走纯函数（`ByteReader` / `isPlausibleText` / `parseRegistrationResult` / `parseEntryList` / `parseEntryListCar` / `parseRealtimeCarUpdate` / `computeMetaFrom`），**不过关就丢弃这条报文**，绝不给界面喂垃圾。断言全部用**真实报文**做 fixture（含在维修区那种 `laps=0/kmh=0` 的帧、以及"同款车两辆"的误认场景） |
| `electron/main/acc-broadcast-config.ts` | **ACC UDP 广播配置的自动检测与静默补齐**（每次启动应用时跑一遍，见 `electron/main/index.ts` 的 `ensureBroadcastConfig(app.getPath('documents'))`）<br>目标文件：`文档/Assetto Corsa Competizione/Config/broadcasting.json`（官方键名 `updListenerPort` / `connectionPassword` / `commandPassword`，**端口 >0 才算打开**）<br>⚠️ **ACC 会把该文件写成 UTF-16LE（无 BOM！实测 184 字节、隔一个 0x00）** —— 必须按 BOM / NUL 分布判断编码读取，**并按原编码写回**；早先没做这一步，把它当坏 JSON 重写，把用户密码冲成默认值（教训）。<br>原则：① **端口合法就一个字都不改**（改端口会打断用户其它读广播的插件）；② 只补这三个键，其它键原样保留；③ 改已存在的文件前留 `broadcasting.json.cc-backup`（已有备份不覆盖），**文件解析不了时再额外留一份带时间戳的原文备份**，任何情况下都不丢原文；④ **永不抛异常**；⑤ 用户无感（两处调用方传入的 logger 都是空函数，应用不打日志）<br>纯逻辑 + 编码处理可单测（`normalizeBroadcastConfig` / `decodeConfigBuffer` / `encodeConfigText`，17 项断言：UTF-8 与 UTF-16 两种编码、合法配置 mtime 都不变、端口 0/空密码补齐、自定义端口永不覆盖、坏文件留时间戳备份、不可写目录不抛）<br>⚠️ ACC 只在**启动游戏时**读这个文件，补齐后要下次进游戏才生效 |
| `src/views/OverlayPage/OverlayPage.vue` | 管理面板（显示开关、显示器、透明度、缩放、锁定、层级、实时预览）<br>**预览里的数据**：主窗口收不到遥测广播（`getOverlayWindows()` 只发给覆盖层窗口），所以预览会调 `fillTelemetryPreview()` 灌一份静态样例（见 `src/overlay/telemetry.ts` 的 `TELEMETRY_PREVIEW`），否则每个组件都是一片占位符 |

> **自适应尺寸组件的约定**（「赛节信息」就是这么做的，以后要写类似组件照抄）：
> 1. 组件内部用 `display: inline-flex; width: max-content`，**不要给任何元素定宽 / `flex: 1`**；
> 2. 布局稳定后量 `offsetWidth/offsetHeight`，写回 `item.baseWidth/baseHeight`（基座是按 item 尺寸铺背景与缩放层的，只靠 max-content 背景会跟内容对不上）；
> 3. 尺寸**真的变了**才回写，并调一次 `$attrs.onCommit` 落盘 —— 管理面板的预览读的是落盘值，不落盘就一直显示旧尺寸；
> 4. ⚠️ **不要在组件里 `defineEmits(['commit'])`**：声明之后 Vue 会把 `onCommit` 从 `$attrs` 里摘掉，基座靠 `v-bind="$attrs"` 转发的拖动提交就断线了（本项目踩过）。正确做法是 `useAttrs().onCommit` 直接调；
> 5. 主进程 `overlay:updateItems` 的补丁白名单已支持 `baseWidth/baseHeight`（会夹到 40..4000 / 24..4000）。

### 3.3 读取器 → 主进程的协议

- stdout：**每行一个 JSON**，仅在 `packetId` 变化时输出（轮询 16ms）
  `{"active":true,"gas":0.5,"brake":0,"steer":-0.12,"speedKmh":123.4,"rpms":6500,"gear":4,
   "airTemp":22.5,"roadTemp":27.4,"tc":0,"abs":0,"wheelSlip":[0.02,0.03,0.01,0.01],
   "tyrePressure":[…],"tyreCoreTemp":[…],"brakeTemp":[…],
   "carDamage":[25.57,12.09,5.32,0,42.98],"suspensionDamage":[0,0,0,0],
   "brakeCompoundFront":3,"brakeCompoundRear":1,
   "compound":"dry_compound","status":2,"session":0,"completedLaps":…,"position":…,
   "numberOfLaps":…,"sectorIndex":…,"iCurrentTime":…,"iLastTime":…,"iBestTime":…,
   "sessionTimeLeft":…,"flag":…,"penalty":…,"penaltyTime":…,"tyreSet":…,"trackGripStatus":…,"timeOfDay":…,
   "globalYellow":0,"globalYellow1":0,"globalYellow2":0,"globalYellow3":0,"globalWhite":0,
   "globalGreen":1,"globalChequered":0,"globalRed":0,"pitWindowStart":0,"pitWindowEnd":-1000,
   "padLife":[…],"packetId":…}`
- 视图长度按映射容量收缩（`TryOpenLargest`：先要最大，被拒就二分找容量允许的最大值）。
  1.9 追加区的字段（`tyreSet`/`trackGripStatus`/`timeOfDay`/全局旗）**读不到时给 `null`/0**，
  前端据此显示占位符，绝不把哨兵当数据；float 读到 NaN/Infinity 也一律写成 0（否则整行 JSON 解析失败）。
- `pitWindowStart` / `pitWindowEnd` 来自 **Static**（676/680），读取器连接时读一次缓存（另有 `[reader] static pitWindow=…` 诊断日志）；
  Static 视图没打开时写 `null`。
- 读不到映射时每秒一次：`{"active":false}`
  **⚠️ 数据停更（ACC 退出/暂停/回菜单）时的语义：保持界面上的最后一帧。**
  主进程收到 `active:false`、读取器退出、或看门狗判定停更时，只标记停更（`markStale`），
  **不再推任何空快照**；渲染侧也把 `active:false` 的快照直接忽略。所以组件不需要为"停更"写特殊逻辑 ——
  只有"从没收到过数据"时界面才是占位符初值。
- **游戏暂停的识别**（主进程 `telemetry.ts` + `pause-detect.ts`）：两种特征任一命中即判定暂停，
  且这些帧**既不推给界面、也不写进 `lastGood`**，所以界面永远冻在"最后一个数值正常"的帧上：
  1. **被游戏清零的帧**（`isBlankFrame`）—— 判据只看"真车里不可能是 0"的每轮胎数组：
     `tyrePressure` / `tyreCoreTemp` 任一全 0 即命中；或 `brakeTemp` + `padLife` 同时全 0 且车辆静止。
     ⚠️ **别拿 `compound == null` 或气温/路温当判据**：2026-10 实测暂停时
     `compound` 原始值是 0，而**索引 0 是合法胎种**（读取器映射成 `"dry_compound"`），
     airTemp/roadTemp 也可能保留 —— 早先就是这么漏掉暂停帧的，界面会停在清零的那一帧。
  2. **被冻住的帧**（`sameData`）—— 快照去掉 `packetId` 后与上一帧逐字段相同，
     连续 `FROZEN_MS = 800ms` 都如此（去抖：维修区停车时偶尔也会连续几帧数值不动）。
  收到新的正常帧即自动解除暂停。暂停状态通过 `initTelemetry({ onPausedChange })` 回传给覆盖层模块。
- stderr：诊断信息（`smVersion`、实际视图大小 `physics=800B` / `graphic=1588B`）。主进程 spawn 时用 `stdio: 'ignore'` **直接丢弃**（不能接成管道又不读，缓冲区满了会卡住读取器）；要看就单独运行读取器
- 主进程侧另有一道 1.2s「停更看门狗」：读取器还在跑但一行数据都不来（ACC 退出/暂停）→ 同样是判定暂停

### 3.4 加一个新字段的完整步骤（4 处）

1. **`native/shm-reader/acc-shm-reader.cs`**：按 §1 的偏移加 `physics.ReadSingle(off)` / `ReadInt32(off)`，并写进 `WriteActive` 的 JSON。**只读需要的字节，别改成读整页**（这样才不会受尾部字段变化影响）。
   - 读 Graphic 的字段要保证 `GraphicsReadSize` 覆盖到该偏移（现在 1588）；**超出实际视图大小的读取会抛异常**，所以 1.9 追加区用 `AppendOptionalInt/Float` 这种「读不到就写 null」的写法。
2. **`electron/main/telemetry.ts`**：`TelemetrySnapshot` 加字段 + `handleReaderLine` 里解析（+ 模拟源 `readSim` 也补一份，方便 `CC_TELEMETRY_SIM=1` 预览）。增量推送是按字段自动比较的，不用另外登记。
3. **`src/overlay/telemetry.ts`**：`TelemetryState` 加字段 + 初值（`useTelemetry()` 自动带上；`src/vite-env.d.ts` 引用的就是它，不用改）。
4. 改了 C# **必须重新编译**：`pnpm build:reader`（**dev 还在跑时 exe 被占用**：先用 `Move-Item` 把旧 exe 改名再编译，然后杀掉旧读取器进程让主进程自动重启一个，最后删掉改名的旧文件），然后重启 dev。

组件里取值：

```ts
import { useTelemetry } from '@/overlay/telemetry'
const tm = useTelemetry()          // tm.gas / tm.brake / tm.steer / tm.speedKmh / tm.rpms / tm.gear / tm.active
```

需要**每一个样本**（曲线图这类）用 `onTelemetrySample(fn)`，它不走 Vue 批处理，否则会丢样本。

### 3.5 开发/预览

```powershell
$env:CC_TELEMETRY_SIM='1'; pnpm dev     # 不进游戏，用内置模拟驾驶数据预览 UI
pnpm dev                                # 正常：主进程 spawn 读取器，ACC 一开就有数据
```

### 3.6 偏移探针（文档与游戏不一致时的定位工具）

```powershell
native\out\acc-shm-reader.exe --probe > dump-a.txt     # 需要 ACC 已在运行（进车才有 Physics 数据）
# 在游戏里改一个值（MFD 的 Tyre Set、时间、天气…）
native\out\acc-shm-reader.exe --probe > dump-b.txt
```

> ⚠️ PowerShell 的 `>` 会把输出写成 **UTF-16LE**（`diff`/`node` 之类按 UTF-8 读会全是乱码）。
> 要 UTF-8 就用 `cmd /c "native\out\acc-shm-reader.exe --probe > dump-a.txt"`，
> 或者 `... --probe | Out-File -Encoding utf8 dump-a.txt`。用 `Compare-Object`/`Select-String` 读则无所谓。

输出：
- `PHYSICS` / `GRAPHIC` / **`STATIC`** 三页**每个 4 字节槽位**的 `int` 与 `float` 两种解释（Physics 覆盖 800 字节、Graphic **覆盖 4096 字节**、Static 覆盖 2048 字节）+ `smVersion` + **实际 dump 大小**；
  - 视图不能超过 ACC 建映射时的容量，所以「要 4096」失败时会自动二分收缩到容量允许的最大值，并打印实际大小 —— **看那一行，不要假设拿到了 4096**。它同时也把结构体大小暴露出来（1.9：Physics=800、Graphic 结构体到 1588、Static=784）。
  - 追加区起点会插一行 `# ---- 以下为高版本追加区（老文档结构体到此结束）----`（Physics 712 / Graphic 1320）。
- 末尾把 Graphic（以及 Static）里的 **UTF-16 可读字符串**逐条列出来（`STR @ 偏移 = "内容"`）：胎种名、`trackStatus`（`OPTIMUM`）、圈速串、delta 串、Static 的 `carModel`/`track`/`dryTyresName`（`DHE`）都会自己现形。
  只报**字符串开头**（前一个字符不可打印），否则一个长串会在它覆盖的每个偶数偏移上重复出现，差分时全是噪音。
  Static 的字符串同时是**布局自检**：`carModel`@68、`track`@134、`trackConfiguration`@524、`carSkin`@604 落位正确，688 之前的偏移（含进站窗口 676/680）就都可信。
- 时间类字段的读数要留神：`iLastTime`/`iBestTime` 无数据时是 **2147483647**，`sessionTimeLeft` 无时限时是**负数**，`padLife` 之类的 float 读到垃圾值可能是 NaN —— 先看数值合理性再下结论。

定位一个字段的标准流程（1.9 追加区就是这么定的）：
1. **字符串当锚点**：`--probe` 里 `STR @ …` 直接给出 `tyreCompound`(176)/`deltaLapTime`(1328)/`estimatedLapTime`(1364)/`trackStatus`(1416) 的位置，再用官方字段表把它们之间的字段顺序补全（`wchar[15]`=30 字节、`wchar[33]`=66 字节，`int` 前按 4 字节对齐）。
2. **数值合理性**：`Clock`(1488) 应是「秒级的一天中的时间」、`trackGripStatus`(1556) 应在 0..6、`currentTyreSet`(1572) 应是 1..N 的小整数、`padLife`(Physics 740) 应是四条接近的小数。
3. **差分定案**：改一个值前后各跑一次，**两次输出里只有那个槽位变了**，那就是它。多个候选（如 `currentTyreSet`/`strategyTyreSet`/`mfdTyreSet`）就靠差分区分。

读取器自检（应用本身不再打任何日志，读取器的 stderr 也被丢弃；要看自检输出就**单独在终端里运行** `native\out\acc-shm-reader.exe`，stderr 会直接显示）：
- `[reader] 已连接共享内存 Local\acpmf_physics，smVersion=1.8.12` → 读到数据且布局自检通过
- `smVersion=` 后是乱码 → 布局假设错了

## 广播报文补充：`REALTIME_CAR_UPDATE` 尾部的三个 `Lap` 结构（2026-10 实机核对）

**用途**：① 排行榜每辆车的**最快圈 / 上一圈**；② **正赛的实时无效圈信号** —— 共享内存 `isValidLap`(Graphic 1408) 在正赛里常常不翻，广播这个会翻。

**布局**：`delta i32`(@34) 之后是三个 `Lap` 结构（最快圈 / 上一圈 / 进行中）：

| 字段 | 相对基址 | 说明 |
|---|---|---|
| `lapTimeMs i32` | +0 | 毫秒；**`0x7FFFFFFF`(INT_MAX) = 暂无成绩**（同共享内存 `iBestTime` 的哨兵） |
| `carIndex u16` | +4 | 等于报文车号 → **可用来做校验**；但"进行中那圈"实测填 0/1，不能校验 |
| `driverIndex u16` | +6 | |
| `splitsCount u8` | +8 | 完整圈 = 3；**"进行中那圈"实测 = 0** |
| `splits i32 × n` | +9 | |
| `isInvalid / isValidForBest / isOutlap / isInlap` | +9+4n | 4 个 u8 |
→ 完整圈 **25 字节**；`splitsCount = 0` 的"进行中那圈" **13 字节**。

**实机样本**（101B 报文，车号 1010，当时在维修区、还没有最快圈）：

```
@38  ff ff ff 7f    best.lapTimeMs = INT_MAX（暂无成绩）
@42  f2 03          best.carIndex  = 1010（= 报文车号）
@46  03             best.splitsCount = 3
@63  a6 5a 07 00    last.lapTimeMs = 481958ms（8:01.958，出站圈）
@84  01             last.isInvalid = 1  ← 上一圈确实无效
@86  01             last.isOutlap  = 1
@88  00 00 00 00    current.lapTimeMs = 0（刚过线）
@96  00             current.splitsCount = 0
```

**三个坑（都实际踩过，排查花了很久）**：

1. **起点不固定**：实测 **101B 报文在 @38、89B 报文在 @41** → 必须"扫描 + 结构自校验"，**不能写死偏移**。
2. **`INT_MAX` 是"暂无成绩"哨兵**：若按"圈速必须落在 30s~600s"校验，会把整条 `Lap` 链否掉 → `currentLapInvalid` 恒 `null` → 界面永远不闪。表现极具迷惑性：**已做出成绩的车（别人）正常，刚过线 / 在维修区的车（往往就是你自己）失效**。规则与共享内存 `iBestTime` 一致：**0 / INT_MAX / 负数 都当无效**。
3. **只靠圈速校验会误判**：放宽哨兵后，扫描会在 **@35** 撞上垃圾字节（连续两个"看起来合法"的结构）→ 必须再加 **`Lap.carIndex`(@+4) == 报文车号(@1)** 的校验，**仅对两个完整圈做**（进行中那圈不校验）。

**无效圈判据**（推荐）：`无效 = isValidLap === 0 || currentLapInvalid === true` —— 前者排位/练习够用，后者正赛才会翻。

**诊断技巧**：排查这类问题时，别只开临时抓包（ACC 的连接槽会被堆满，堆满后对新注册**完全不回包**）；直接在应用里**临时**加"标志位变化打一行"的日志更省事（查完删掉，应用正式代码不打日志），而且**不要用报名条目里的 id 认自己**（条目 1.5s 一辆、可能迟迟不到），要用共享内存的 `playerCarID`（与广播 `carIndex` 同域）。
