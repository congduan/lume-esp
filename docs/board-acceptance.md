# Lume 真机验收台账（board acceptance ledger）

> 建账：r265（2026-12-01），基线 `origin/main 3f4b4d6`；目标板 Waveshare ESP32-S3-Touch-AMOLED-2.16
> （CO5300 480×480 QSPI / CST9220 / AXP2101 / QMI8658 / ES8311+ES7210 / TF）。
> 本文件是「pending board 债务」的**唯一集中清单**；`docs/roadmap.md`、`docs/KNOWN-SIMPLIFICATIONS.md`、
> 各 `docs/rN-report.md` 保持事实源地位，本台账只做收编与执行记录，不改写它们。

## 为什么要建这本台账

项目至今 260+ 轮的全部硬件类工作都以「代码完成 + 编译绿 + 宿主/esp32sim 证据」收口。
`AGENTS.md` 与 `README.md` 的诚实声明是「On-device acceptance has not happened: visuals, touch feel,
sleep current, radio, etc. are deferred to board bring-up」。这些登记散落在
`docs/roadmap.md`（4168 行）、`docs/KNOWN-SIMPLIFICATIONS.md`（163 个小节）、72 份 `docs/r*-report.md`
以及两份 README 中，**没有一份逐项可执行、可回填的清单**——这是项目最大的可信度负债。
本台账把每笔负债写成一条「来源 → 怎么验 → 算不算过 → 现在什么状态 → 结果留白」的记录，
使「已实现」与「已验证」能被逐项对账。

## 与 `docs/phase2-roadmap.md` 战役 Q 的关系

- **Q1（本轮）**：建台账。纯文档刀，无板、无前置依赖；收编范围即战役 Q 定义
  （`docs/phase2-roadmap.md:44-51`）点名的十类：视觉色彩 / 触摸手感 / 功耗电流 / WiFi 稳定性 /
  OTA 端到端 / 音频输出 / TF 卡 / 录音 / light sleep 电流 / IMU 方向；收编中据实增设
  渲染性能与资源、USB CDC 热更新、持久化与多 app、其他板型四类。
- **Q2**：逐项执行——「跑一遍 + 拍照/录屏 + 数字记录」，把结果填进每条的**结果**栏
  （PASS / FAIL / 调参后 PASS / 实测数字 / 照片与日志路径）；FAIL 项转修复轮。
- **Q3**：手机 app → 真机板的 OTA/USB 部署链路端到端（含 USB ACK 问题复测），
  对应本台账 O5、USB2。
- **Q4**：真机功耗画像（light sleep / WiFi 常开 / 屏幕常亮电流 + 续航估算表），
  对应本台账 POW1-3、POW8、SLP1-5。
- **DoD**：台账 **≥90%** 项有真机数据后，「已实现但未真机验证」措辞从 `README.md` /
  `README.zh-CN.md` / 官网退场；未达标前诚实声明必须保留。≥90% 按「结果栏非空且含
  PASS/FAIL 或实测数字/证据路径」的条目数 ÷ 总条目数计算，由 Q2 收口轮在报告里给出分数与分子/分母。

## 更新纪律

1. **不凭空造项**：每条必须能回指源文件（`文件:行号` 或报告轮次号）；新发现项先补来源再入账。
2. **不编造预期值**：数字只在有官方规格/源码实证/已测基线时写并注明出处；否则写
   「实测后定标」并说明为什么不能先定标（缺板、缺规格、依人眼/环境等）。
3. **不放大证据**：宿主/esp32sim/浏览器截图 ≠ 真机；「部分真机证据」必须写出具体证据位置与
   已覆盖的子集，见第 0 节。
4. **只回填结果栏**：Q2 轮只改每条的 `结果` 行与状态行的证据补充；不删条目。若某项的验收口径
   被后续轮次修订，追加一行「口径修订（轮次）」而不是抹掉原口径。
5. **改动面纪律**：本文件与 phase2-roadmap 交叉引用属纯文档刀；任何固件/运行时改动必须另起轮次，
   不得借台账执行之名夹带。
6. **收编口径与证据**：grep pattern 与原始命中数见 `artifacts/r265/grep-patterns-counts.txt` 与
   `artifacts/r265/grep-pending-board-raw.txt`（主 pattern 748 命中、补充 pattern 236 命中；
   逐条回源文件核对原文后收编）。「相机」4 处命中全部是游戏镜头/启动器图标，无相机硬件 pending，
   故不设相机类；手机部署链路的登记源是 `docs/phase2-roadmap.md:48`（Q3），不在主 grep 文件集内。

## 状态与字段约定

- **来源**：收编自哪份文档的哪一行 / 哪一轮；一行可列多条同源登记。
- **验证方法**：只用本仓库现有工具链——`lume` CLI（`deploy` / `screenshot --scan` / `repl` /
  `apps` / `fput` / `fls`）、`idf.py monitor`、`idf.py build/size`、宿主 harness、esp32sim、
  AXP2101/QMI8658 寄存器读数与外接表计。
- **预期值/定标说明**：可判定的 PASS 标准；无把握时写「实测后定标」+ 原因。
- **当前状态**：默认 `pending`；已有宿主/仿真证据或**部分真机证据**的写明位置（见第 0 节）。
- **结果**：留给 Q2 填写，当前一律留空。

## 0. 已有真机证据（不是整机验收，防止重复劳动/误标 pending）

| 证据 | 源文件 | 已覆盖 | 未覆盖 |
|---|---|---|---|
| r27 最小闭环：刷 0.1.0 release → 修复 LVGL 9 tick → `app eval ok`、6 s 内 `E (` 0 条、CLICKED→PRESS 回传 JS | `docs/KNOWN-SIMPLIFICATIONS.md:817-841` | 板级初始化全绿（AXP2101 0x4a、CO5300、CST9220、QMI8658、LittleFS、NVS、WiFi、hot-reload、OTA token）、LVGL 渲染 + UI 队列排空 + 触摸事件 | 观感/手感/帧率/PSRAM 长期稳定/音频/OTA/BLE/light sleep |
| r28 LVGL perf monitor 实测：空闲 22–26 FPS；整屏重绘 20 FPS、render 39–40 ms、flush 28–29 ms（≈15.9 MB/s） | `docs/KNOWN-SIMPLIFICATIONS.md:843-865` | 老配置（160 MHz + PSRAM draw buffer）的真实上限数字 | 新配置（20 行内部 SRAM + 240 MHz + `LV_DEF_REFR_PERIOD 15`）未复测 |
| r29 启动验证：240 MHz、2×19200 B SRAM draw buf、`E (` 0 条、`lume deploy` OK；abc123 截图确认黑底/字形 | `docs/KNOWN-SIMPLIFICATIONS.md:867-890` | 新配置可启动、无 QSPI flush 错误、截图通道可用 | 「扫过」观感未人眼确认；无 TE 不可根除；240 MHz 功耗未测 |
| r30 多 app：CI 固件烧录 → boot `dashboard` → `apps list/launch/home` → 硬件复位回启动 app；LIST 栈溢出缺陷已修 | `docs/KNOWN-SIMPLIFICATIONS.md:893-905`、`docs/hardware-api.md:294-310` | LittleFS 存储读取、boot 恢复、命令通道、单 app 存活 | 写入寿命、200 KiB bundle 安装、切换延时、home 观感、碎片 |
| r35 截图：USB 通道连续两次 `lume screenshot` 成功（各 ~1 s，480×480 BMP 与面板一致，第二拍验证影子缓冲复用） | `docs/KNOWN-SIMPLIFICATIONS.md:1010-1035` | USB SHOT 往返、CRC、BMP 像素序、影子缓冲复用 | 休眠/唤醒 `shot-timeout` 补拍、WiFi TCP 通道、高频日志并发噪声 |

台账中与上述重叠的条目，状态栏标为「pending（部分真机证据：rNN / 文件:行号）」；DoD 计数时
这些条目**仍算 pending**，直到其结果栏按 Q2 口径重新跑一遍并回填。

---

## 1. 视觉色彩（V）

- [ ] **V1 · CO5300 480×480 点屏、颜色、亮度、朝向**
  - 来源：`docs/roadmap.md:6-9`、`docs/KNOWN-SIMPLIFICATIONS.md:118`（r45）、`:132`（r44）
  - 验证方法：`lume deploy examples/counter --port /dev/ttyACM0` 后 `lume screenshot v1.bmp --port /dev/ttyACM0`；`idf.py monitor` 观察 `lume-display: CO5300 QSPI + LVGL display up (480x480 RGB565, ...)` 与 `E (` 0 条；对照截图与面板肉眼核对色卡/亮度/上下左右不倒置。
  - 预期值/定标说明：BMP 为 480×480、颜色与面板一致（r35 已有同口径先例）；色准/亮度绝对值「实测后定标」——无屏幕色域/亮度规格，需以照片 + 人眼判读。
  - 当前状态：pending（部分真机证据：r27 `docs/KNOWN-SIMPLIFICATIONS.md:830-841` 仅证明最小闭环与初始化；r29 `:890` 截图确认黑底与字形）
  - 结果：

- [ ] **V2 · CST9220 坐标映射（mirror_y / swap_xy）与圆屏边角**
  - 来源：`docs/roadmap.md:10`、`:132`、`docs/hardware-api.md:132`
  - 验证方法：`lume screenshot` 拍四角各一个 20px 标记 app；用 `lume repl --eval '...' --port` 打印手势 `x/y`；对照 `firmware/boards/.../lume_board_profile.h` 的方向宏，确认点 (x,y) 落在同一物理位置。
  - 预期值/定标说明：四角标记与触摸命中一致、坐标无镜像/互换；映射值「实测后定标」——profile 的 identity 映射只是编译期假设（r44/r45 已声明需实机核对）。
  - 当前状态：pending（r27 只证明 raw→panel→PRESS 链路通，未验方向与边角）
  - 结果：

- [ ] **V3 · 主题色 token / fontScale / borderRadius / flex 视觉**
  - 来源：`docs/roadmap.md:30`、`docs/KNOWN-SIMPLIFICATIONS.md:659`（r14）、`:691`（r18）、`docs/hardware-api.md:132`
  - 验证方法：`lume deploy examples/color_demo` / `theme` 类 app，`lume screenshot --scan 8 examples/color_demo --port /dev/ttyACM0 --json` 断言层集与无越界脏区；切换 `lume.theme.set()` 后观察命名色是否按 effect 重发。
  - 预期值/定标说明：命名色落在 `Style.background/borderColor`、radius 继承按容器/content 区分；具体色差/字号「实测后定标」——Text 字号被 bridge 钉死 14/20/32 三档，视觉上限需实机判定（`docs/KNOWN-SIMPLIFICATIONS.md:99`）。
  - 当前状态：pending（宿主/harness 证据：`docs/KNOWN-SIMPLIFICATIONS.md:643-659`、`:687-691`）
  - 结果：

- [ ] **V4 · Text 前景色 ATTR 在 CO5300 上的对比度**
  - 来源：`docs/roadmap.md:4063-4065`、`:4088`（r257 text color）
  - 验证方法：部署 `examples/text_color` 类 app，`lume screenshot` 拍深色/浅色 ink 两帧；用 `lume repl --eval` 读 text 属性确认 ATTR 已下发。
  - 预期值/定标说明：深色文字在亮底、浅色文字在暗底均可读；对比度阈值「实测后定标」——AMOLED 主观观感，无统一规格。
  - 当前状态：pending（宿主证据仅证明 ATTR 链路与编译产物）
  - 结果：

- [ ] **V5 · 圆屏安全区与 466 迁移后的文字裁切**
  - 来源：`docs/roadmap.md:3591`（r227）、`:3711-3712`（r231）、`:3746-3747`（r234）、`:3772-3773`、`:3800-3801`、`:975`（Wordle）
  - 验证方法：对 37+ 个 round app 逐个 `lume screenshot --scan N --port <port> <app-dir> --json`（r223 通道）检查边角脏区；人眼复核 44px 键帽/12px 文字是否越界。
  - 预期值/定标说明：六角标与正文全部在可见圆内、`risks=0`（宿主审计口径）；真机可读性「实测后定标」。
  - 当前状态：pending（浏览器 466 截图 `artifacts/r237/shots/6-astro-round-466.png` 等仅宿主证据）
  - 结果：

- [ ] **V6 · Canvas 像素/时序/无 AA 阶梯/渐层台阶**
  - 来源：`docs/roadmap.md:27`、`:263-264`、`:311`、`:3565`、`docs/KNOWN-SIMPLIFICATIONS.md:676-678`（r16）
  - 验证方法：`lume screenshot --scan 16 examples/<canvas-app> --port /dev/ttyACM0 --json` 断言无撕裂脏区；`idf.py monitor` 观察 `lume-ui-bridge` 无 canvas invalidate 积压；对斜线/环弧拍照数阶梯。
  - 预期值/定标说明：整数 Bresenham 阶梯属已知设计（`KNOWN-SIMPLIFICATIONS.md:676`），不判 FAIL；台阶感是否可接受「实测后定标」。
  - 当前状态：pending（r16/r47/r48/r224 宿主与 esp32sim 证据）
  - 结果：

- [ ] **V7 · Image PNG/JPEG 解码、透明混合与 contain 缩放**
  - 来源：`docs/roadmap.md:25`、`docs/KNOWN-SIMPLIFICATIONS.md:721-727`（r22）、`:112`（r51b CI 分歧）
  - 验证方法：`lume deploy examples/image_gallery` → `lume screenshot image_gallery.bmp --port /dev/ttyACM0`；对比浏览器 stub 截图；`idf.py monitor` 看有无解码 WARN / `-2` / `-3`。
  - 预期值/定标说明：480×480 以内 PNG/JPEG 正常显示、透明按 alpha 混合；`image_gallery` 在 esp32sim+CI 有已知行为分歧（`KNOWN-SIMPLIFICATIONS.md:108-112`），真机结果即为定标依据。
  - 当前状态：pending（r51b 明确「接板后用真机验收 image_gallery」）
  - 结果：

- [ ] **V8 · 整屏刷新「线条扫过」/ 撕裂观感（板无 TE）**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:867-891`（r28/r29）、`docs/roadmap.md:220-221`
  - 验证方法：切 dark/light 主题各 20 次，`lume screenshot --scan 20 examples/counter --port /dev/ttyACM0` + 手机慢动作录屏；`idf.py monitor` 查 `QSPI flush failed` 0 条。
  - 预期值/定标说明：2.16 引脚表无 `LCD_TE`（`KNOWN-SIMPLIFICATIONS.md:871`），无法 vsync；目标是「扫过」观感减轻而非根除——是否达标「实测后定标」，需人眼判定。
  - 当前状态：pending（r29 真机启动验证通过但观感未确认；老配置数字见 r28）
  - 结果：

- [ ] **V9 · 动画流畅度（transition / lume.anim / 弹跳）**
  - 来源：`docs/roadmap.md:26`、`docs/KNOWN-SIMPLIFICATIONS.md:666`（r15）、`:106`（r70）、`docs/roadmap.md:969`（r73 abc123）
  - 验证方法：`lume screenshot --scan N` 对动画 app 连续抓帧 + 录屏；`idf.py monitor` 观察 `ANIMATE` 队列无积压。
  - 预期值/定标说明：「流畅」无数值门槛，录屏逐帧目视 + 掉帧计数「实测后定标」。
  - 当前状态：pending（宿主/harness 证据）
  - 结果：

---

## 2. 触摸手感（T）

- [ ] **T1 · CST9220 触摸 raw→panel→JS PRESS 链路（复测）**
  - 来源：`docs/roadmap.md:10`、`docs/KNOWN-SIMPLIFICATIONS.md:840`（r27）
  - 验证方法：`lume deploy examples/counter --port /dev/ttyACM0`；`idf.py monitor` 观察 `lume-ui-bridge: LVGL CLICKED id=3 -> post to engine queue` 与 `lume-engine: engine recv PRESS id=3`，连续 6 s `E (` 0 条。
  - 预期值/定标说明：按下必然产生一条 PRESS 回传 JS，无丢点、无重启循环；r27 已按此口径通过，Q2 复测确认当前固件无回归。
  - 当前状态：pending（部分真机证据：r27 `docs/KNOWN-SIMPLIFICATIONS.md:830-841`）
  - 结果：

- [ ] **T2 · tap/swipe/longpress/pan 阈值舒适度与 List 滚动仲裁**
  - 来源：`docs/roadmap.md:28`、`docs/KNOWN-SIMPLIFICATIONS.md:708-719`（r21）、`:1042`（r35 games）
  - 验证方法：手势演示 app 在真机做慢拖/快滑/长按/短点各 20 次，`idf.py monitor` 打印 gesture 事件序列；对照 `lume.gesture.tuning` 默认值（tapMovePx=10、tapMaxMs=longpressMs=400、panMinPx=12、swipeMinPx=50、swipeMinVel≈0.1 px/ms）调参。
  - 预期值/定标说明：默认阈值来自 LVGL 默认值（`KNOWN-SIMPLIFICATIONS.md:711`），「舒适度」无客观门槛；滚动容器不得误触发 pan，长按住不双发 tap/onPress，按此两条硬判据 + 主观手感定标。
  - 当前状态：pending（24 例 host harness 绿，但 `KNOWN-SIMPLIFICATIONS.md:719` 明言真机手感/冲突未验）
  - 结果：

- [ ] **T3 · 控件命中率：Slider 拖动 / Switch / Progress / 键帽误触 / 模态命中**
  - 来源：`docs/roadmap.md:3171`（r151）、`:3199`（r153）、`:3232`（r152）、`:3297`（r160）、`:3379`（r162）、`:3411`（r163）、`:3442`（r164）
  - 验证方法：逐控件用 `lume screenshot --scan N --port` 断言命中区域 + 真机 20 次点击/拖动记录误触次数；`lume repl --eval` 读回控件值。
  - 预期值/定标说明：误触率与拖动手感「实测后定标」——宿主只证明组件被消费，不等于真机验收（各轮「M5 Component library 行不勾」口径）。
  - 当前状态：pending（宿主/浏览器证据）
  - 结果：

- [ ] **T4 · 圆屏安全区内的翻页/点击与键盘输入（abc123 / Wordle）**
  - 来源：`docs/roadmap.md:969`（r70/r73）、`:975`（r149/r165）、`docs/KNOWN-SIMPLIFICATIONS.md:2400`（r149）、`:2497`（r165）
  - 验证方法：部署 `examples/abc123` 与 `examples/wordle`，真机各翻 50 页 / 输入 50 词；`lume screenshot --scan N --port` 断言无越界脏区，`idf.py monitor` 查 gesture tap。
  - 预期值/定标说明：点屏翻页与字母键命中稳定、圆屏四角不误触；翻页延迟与手感「实测后定标」（esp32sim 首卡解码明显较慢，不能外推）。
  - 当前状态：pending
  - 结果：

- [ ] **T5 · 高负载下触摸延迟与语音 barge-in 打断手感**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:73`（r108 barge-in）、`docs/roadmap.md:783`、`:1143`、`:1604`
  - 验证方法：满帧率 canvas app + 语音链路运行时触摸打断，`idf.py monitor` 计时 `engine recv PRESS` 到画面响应；录屏测打断延迟。
  - 预期值/定标说明：打断延迟「实测后定标」——需真机 WiFi + 双 DMA 并发才有意义；语音全链路目标 <2 s / <3 s 属战役 P 的 DoD（`docs/phase2-roadmap.md:38,41`），不是本项判据。
  - 当前状态：pending
  - 结果：

- [ ] **T6 · 触摸唤醒（light sleep ext0）手感与延迟**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:704-705`（r20）、`docs/roadmap.md:1166-1167`
  - 验证方法：进入 `lume.power.sleepNow()` 后触摸 GPIO11 唤醒 20 次，`idf.py monitor` 计时 `lume-power` 日志到首帧刷新；记录失败次数。
  - 预期值/定标说明：20/20 唤醒成功；延迟「实测后定标」——控制器 INT 脉冲宽度在 light sleep 下无厂商保证（`KNOWN-SIMPLIFICATIONS.md:704`）。
  - 当前状态：pending（与 SLP2 联动）
  - 结果：

---

## 3. 渲染性能、帧率与资源（P）

- [ ] **P1 · 整屏重绘 render/flush 数字复测（新配置）**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:843-865`（r28）、`:889`（r29 未复测）、`docs/roadmap.md:231-232`
  - 验证方法：按 r28 方法临时打开 `LV_USE_SYSMON` / `LV_USE_PERF_MONITOR` / `LV_USE_PERF_MONITOR_LOG_MODE`，每 2 s 切主题 24 s，取 12 个 300 ms 窗口；`idf.py monitor` 抓 `sysmon:` 行；测完关闭开关。
  - 预期值/定标说明：老配置基线 20 FPS / render 39–40 ms / flush 28–29 ms（r28 实测，非目标）；新配置（20 行 SRAM + 240 MHz + 15 ms 刷新）改善幅度「实测后定标」，不得沿用老数字声称达标。
  - 当前状态：pending（老配置有真机数字，新配置未测）
  - 结果：

- [ ] **P2 · app 层 20 fps / 30 fps 门槛与掉帧**
  - 来源：`docs/roadmap.md:951`（flapdot 60s p95/p99 硬门槛）、`:1114`、`:3531`（r212）、`:3565`、`:3592`、`:3645`、`:3677`、`:3711`、`:3746`、`:3829`
  - 验证方法：对 flapdot / fishtank / watchface / speedometer 等热点 app 各跑 60 s，`idf.py monitor` 记录帧时 p95/p99 + 掉帧；`lume screenshot --scan` 查脏区。
  - 预期值/定标说明：emu 的 20 fps 结论不得外推（`docs/roadmap.md:1114`）；flapdot 的「接板 60s p95/p99」是登记过的硬门槛（`docs/roadmap.md:951`），其余 app 帧率目标「实测后定标」。
  - 当前状态：pending（宿主/esp32sim 证据，真机未验）
  - 结果：

- [ ] **P3 · PSRAM 峰值 / singleBuffer 撕裂 / 碎片**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:2600`（r221）、`docs/roadmap.md:220-221`（r225）、`:3592`、`:3618-3619`
  - 验证方法：`lume repl --eval 'lume.perf.allocStats()'`（需 `CONFIG_LUME_PERF_PROFILE=y` 诊断固件，`KNOWN-SIMPLIFICATIONS.md:2321`）记录峰值；`lume screenshot --scan N --port` 对比 `singleBuffer:true/false` 撕裂；长跑 1 h 看碎片。
  - 预期值/定标说明：canvas 预算 2×整屏帧缓冲 921,600 B（480×480 RGB565，`KNOWN-SIMPLIFICATIONS.md:2599`），singleBuffer 按 1× 计；实际节省与撕裂观感「实测后定标」。
  - 当前状态：pending（profile-only 诊断面，宿主/esp32sim 已覆盖机制）
  - 结果：

- [ ] **P4 · M1 资源硬指标（heap 基线 / signal.set 延迟 / prelude 体积）**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:189-203`（Deferred: 资源硬指标验收）
  - 验证方法：`lume repl --eval '...'` 读 `heap_caps` 可用量得 JS heap 基线；`idf.py monitor` + 微基准测 `signal.set()` → native message；用 `qjsc` 量化 bytecode 体积（宿主可做），接板测运行时堆占用。
  - 预期值/定标说明：设计预算为 heap ≤256 KB PSRAM、`signal.set()`→native <1 ms、prelude bytecode ≤40 KB flash（`KNOWN-SIMPLIFICATIONS.md:194-201`）；注意这些是**设计预算而非验收值**，源码字符串与 bytecode 不可直接比较。
  - 当前状态：pending（无板无法取值，r265 未改口径）
  - 结果：

- [ ] **P5 · 9.216 MB/s 像素写入推算的实测核对**
  - 来源：`docs/roadmap.md:1166`（推算非实测）、`:632-633`（host 20 fps 口径）
  - 验证方法：`lume screenshot --scan N --port` + `idf.py monitor` 的 flush 时间反算 MB/s；与 r28 的 15.9 MB/s 实测对照。
  - 预期值/定标说明：9.216 MB/s 是推算值（非承诺），以实测准；差异 >2× 时需回查 QSPI 时钟/DMA 路径。
  - 当前状态：pending
  - 结果：

---

## 4. 功耗电流（POW）

- [ ] **POW1 · 屏幕常亮 / 空闲电流**
  - 来源：`docs/phase2-roadmap.md:49`（Q4）、`docs/roadmap.md:796`、`:1082`、`:1166-1167`
  - 验证方法：USB 供电改外接表计（或 AXP2101 VBAT/VBUS 寄存器交叉读）测空闲与常亮两档电流，`idf.py monitor` 记录对应状态；每档采样 60 s 取均值。
  - 预期值/定标说明：「实测后定标」——无板、无电池规格与屏亮度档位基线；Q4 要产出续航估算表，数字必须以实测为准。
  - 当前状态：pending
  - 结果：

- [ ] **POW2 · WiFi 常开电流**
  - 来源：`docs/phase2-roadmap.md:49`、`docs/roadmap.md:796`、`docs/KNOWN-SIMPLIFICATIONS.md:814`（BLE 对电流影响）
  - 验证方法：`lume.net.connect()` 拿 IP 后保持 GOT_IP，外接表计测 60 s；与 POW1 差值即射频增量。
  - 预期值/定标说明：「实测后定标」——IRAM 优化关闭的吞吐/功耗取舍尚无真机数据（`KNOWN-SIMPLIFICATIONS.md:560,618`）。
  - 当前状态：pending
  - 结果：

- [ ] **POW3 · 240 MHz 提频后的温升/功耗**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:862`（160→240 选项）、`:889`（未测）
  - 验证方法：160/240 MHz 两版固件各连续满帧 10 min，表计 + 外壳测温；`idf.py monitor` 确认无热复位。
  - 预期值/定标说明：「实测后定标」——提频收益与代价必须成对记录，不能只报帧率。
  - 当前状态：pending
  - 结果：

- [ ] **POW4 · AXP2101 电池遥测精度**
  - 来源：`docs/roadmap.md:16`、`docs/KNOWN-SIMPLIFICATIONS.md:327-333`（r8 无板不验证项）
  - 验证方法：`lume repl --eval 'lume.pmic.battVoltageMv()'`、`'lume.pmic.battPercent()'`、`'lume.pmic.dieTempRaw()'`、`'lume.pmic.vbusVoltageMv()'`、`'lume.pmic.chargingStatus()'`、`'lume.pmic.usbConnected()' --port /dev/ttyACM0`；对照万用表测 VBAT 与 AXP2101 寄存器 0x34/0x35（VBAT H5L8）、0xA4（电量）、0x38/0x39（VBUS）、0x3C/0x3D（die temp）、0x00/0x01（状态位），`idf.py monitor` 查 `lume-pmic-hw` WARN。
  - 预期值/定标说明：VBAT 落在单节锂电 3.0–4.2 V（`KNOWN-SIMPLIFICATIONS.md:329`）；百分比/温度精度「实测后定标」——库用 H5L8 丢弃最高位、电量依赖 OTP fuel gauge、温度是经验线性式（`degC = 22 + (7274-raw)/20`，`lume.d.ts:822-826`）；无电池时 `-3` 与 `no battery connected` WARN 属预期。
  - 当前状态：pending（r27 真机只确认 AXP2101 `0x4a` 被探测到，读数未核）
  - 结果：

- [ ] **POW5 · `powerOff()` 实际断电与延时**
  - 来源：`docs/roadmap.md:16`、`docs/KNOWN-SIMPLIFICATIONS.md:304,332`（r8）
  - 验证方法：`lume repl --eval 'lume.pmic.powerOff()' --port /dev/ttyACM0`；`idf.py monitor` 观察写 `COMMON_CONFIG(0x10) bit0` 后板子断电；表计确认电流降到断电值。
  - 预期值/定标说明：返回 0 仅代表寄存器写成功，断电气实行为 PASS 判据；所需延时与是否需长按「实测后定标」——`r8` 明确此项未验。
  - 当前状态：pending
  - 结果：

- [ ] **POW6 · 真机 reboot：复位原因 / PMIC 时序 / 串口重枚举**
  - 来源：`docs/roadmap.md:16`、`docs/KNOWN-SIMPLIFICATIONS.md:2335`（r141）、`:2343-2345`（r143）
  - 验证方法：settings app 两段式 Reboot 真机连按两次；`idf.py monitor` 抓 `rst:0xc (RTC_SW_CPU_RESET)` / `rst:0xc (RTC_SW_CPU_RST)` 与再次 `engine task up`；确认 USB CDC 重新枚举、`lume dev` 需重开端口。
  - 预期值/定标说明：硅片复位原因与 emu drill 一致（`KNOWN-SIMPLIFICATIONS.md:2335` 已断言 emu 侧）；PMIC 掉电时序与复位延迟「实测后定标」，串口重枚举属预期现象不是 FAIL。
  - 当前状态：pending（emu 证据：`tools/emu/check_reboot.py` EXIT=0，非真机）
  - 结果：

- [ ] **POW7 · 板级上电时序/电压（AXP2101/CO5300/CST9220）**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:118,132`（r44/r45）、`docs/roadmap.md:1348-1349`
  - 验证方法：冷启动 20 次，`idf.py monitor` 记录 `board init done` 前各 I2C 探测日志与时序；示波器抽查 PMIC 上电/复位脚（若可扩展）。
  - 预期值/定标说明：20/20 启动到 `app eval ok`，无 `E (`；电压容差「实测后定标」——官方 profile 时序仅编译期依据。
  - 当前状态：pending（r27 单次启动证据）
  - 结果：

- [ ] **POW8 · 续航估算表（Q4 产出物）**
  - 来源：`docs/phase2-roadmap.md:49`（Q4）
  - 验证方法：用 POW1/POW2/SLP1 的实测电流 + 板上电池标称容量推算各场景续航，做成表格写入 Q4 报告。
  - 预期值/定标说明：「实测后定标」——容量取自电池实物，不由文档假设；这是 Q4 的交付物而非单点 PASS。
  - 当前状态：pending（依赖 POW1/POW2/SLP1）
  - 结果：

---

## 5. light sleep 电流（SLP）

- [ ] **SLP1 · light sleep 电流实测**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:701-706`（r20）、`docs/roadmap.md:34`（light sleep checkbox）、`docs/phase2-roadmap.md:49`
  - 验证方法：`lume.net.deinit()`（按 `examples/power_demo`）→ `lume.power.sleepNow()` → 外接表计测睡眠电流 60 s；`idf.py monitor` 确认 `lume-power` 进入睡眠日志。
  - 预期值/定标说明：「实测后定标」——`CONFIG_PM_SLP_SPIRAM_HALFSLEEP_ENABLED=y` 的实际收益、PSRAM 保持行为均未经板测；不设臆测目标值。
  - 当前状态：pending
  - 结果：

- [ ] **SLP2 · 触摸唤醒可靠性（ext0 / GPIO11）**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:704-706`（r20）、`docs/roadmap.md:34`
  - 验证方法：50 次睡眠→触摸唤醒循环；`idf.py monitor` 统计失败与误唤醒；与 T6 共用数据。
  - 预期值/定标说明：50/50 唤醒、0 误唤醒；控制器 INT 脉冲宽度无厂商保证，故失败即 FAIL 并触发方案决策。
  - 当前状态：pending
  - 结果：

- [ ] **SLP3 · PSRAM 保持与唤醒延迟**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:706`（r20）
  - 验证方法：睡眠前在 PSRAM canvas 写入已知图案，唤醒后 `lume screenshot` 比对；`idf.py monitor` 计时唤醒到首帧。
  - 预期值/定标说明：图案保持、无花屏；若保持失败则当前 light-sleep 路径不得验收，需 deep-sleep/restart 设计决策（`KNOWN-SIMPLIFICATIONS.md:706`）；延迟「实测后定标」。
  - 当前状态：pending
  - 结果：

- [ ] **SLP4 · BLE/WiFi 未 stop 时的广播抬升电流**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:809`（r25）、`:814`（第 ⑥ 项）
  - 验证方法：`lume.ble.stop()` 前后各测一次睡眠电流；`lume.net.deinit()` 前后同理；`lume repl --eval 'lume.ble.status()'` 确认广播状态。
  - 预期值/定标说明：stop 后电流应下降；下降幅度「实测后定标」——`lume.power.sleepNow()` 不检查 BLE 状态，属已知设计取舍。
  - 当前状态：pending
  - 结果：

- [ ] **SLP5 · 深睡/RTC 唤醒模式缺失的处置**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:705-706`（r20）
  - 验证方法：若 SLP3 失败，按 `r20` 口径开单独决策轮评估 deep-sleep/restart；本台账只登记决策触发点。
  - 预期值/定标说明：不做「无深睡即 FAIL」的臆断——当前只有 light sleep，先以 SLP1-3 实测结果决定是否升级设计。
  - 当前状态：pending（条件项，依赖 SLP3）
  - 结果：

---

## 6. WiFi 稳定性（W）

- [ ] **W1 · station 关联 / DHCP / status 状态机时序**
  - 来源：`docs/roadmap.md:18`、`docs/KNOWN-SIMPLIFICATIONS.md:616,621`（r11 无板不验证项①②③⑤）
  - 验证方法：`lume repl --eval 'lume.net.status()' --port /dev/ttyACM0` 轮询；`idf.py monitor` 抓 `WIFI_EVENT_STA_CONNECTED` → `IP_EVENT_STA_GOT_IP`，记录毫秒级时序 20 次；对照 r144 的 esp-emu 负结果（`docs/r179-report.md:108-112`）。
  - 预期值/定标说明：`GOT_IP` 后才放行 `httpGet`；20/20 关联成功；时序「实测后定标」——r144 在 esp-emu 上 assoc TX 未触发，不能以模拟器结果代替真机判据。
  - 当前状态：pending（r179/esp-emu 明确不声称硬件验收）
  - 结果：

- [ ] **W2 · httpGet / httpRequest 真服务器行为与 32 KiB 截断**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:616-617`（r11）、`:1003-1008`（r34）
  - 验证方法：局域网 HTTP 服务返回 >32 KiB 响应，`lume repl --eval 'lume.net.httpGet({url:...})'` 检查 `truncated:true` 与 30 s 超时；404/500 作为 `status` 返回而非 C 错误。
  - 预期值/定标说明：截断与状态码按 `docs/hardware-api.md:315` 契约；超时默认值「实测后定标」——同步阻塞对触摸/热更新的影响需真机量化。
  - 当前状态：pending（宿主 HTTP round trip 非 ESP-IDF C 传输）
  - 结果：

- [ ] **W3 · HTTPS 证书校验与 SNTP 时钟前置**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:600-601`（r11）、`:1007`（r34）、`:1981-1983`（r128）
  - 验证方法：先 `lume.system.setTimeNtp()` 校时，再用证书 bundle 访问 https 端点；`idf.py monitor` 查 mbedTLS 握手；对照 `httpsInsecure:true` 的受控端点。
  - 预期值/定标说明：校时后安全模式握手成功为 PASS；`httpsInsecure` 仅用于受控测试端点（`docs/hardware-api.md:315`）；证书链行为「实测后定标」。
  - 当前状态：pending
  - 结果：

- [ ] **W4 · SNTP 往返 / `Date.now()` 跳变 / 延迟分布**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:1979-1983`（r128）、`docs/roadmap.md:2281-2433` 多处「真机 SNTP 实测 deferred」
  - 验证方法：`lume repl --eval 'lume.system.time()'` 校时前后各读一次；`idf.py monitor` 计时 DNS+SNTP 往返 20 次；对照 Wordle 冷启动 dayIndex=0 与校时跳词边界（`docs/roadmap.md:3459,3475`）。
  - 预期值/定标说明：校时后毫秒落在当前年份且 `Date.now()` 同步跳变；10 s 默认超时与 ≤5 s 首次请求延迟可能偏紧（`KNOWN-SIMPLIFICATIONS.md:1976-1978`），延迟分布「实测后定标」。
  - 当前状态：pending（宿主 harness 24 PASS + 9 变异实证，非真机）
  - 结果：

- [ ] **W5 · 关闭 WiFi IRAM 优化后的实际吞吐**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:553-564,618`（r11）、`:799`（r26）
  - 验证方法：真机 TCP 吞吐测试（OTA 推包计时），`idf.py monitor` 查 IRAM `16384/16384 Remain 0` 不溢出。
  - 预期值/定标说明：吞吐下降是 Kconfig 取舍的已知代价（`KNOWN-SIMPLIFICATIONS.md:560`），具体数值「实测后定标」。
  - 当前状态：pending
  - 结果：

- [ ] **W6 · WiFi + BLE 共存稳定性**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:814`（r25 第 ⑤ 项）、`docs/r179-report.md:109-110`
  - 验证方法：同时 `lume.net.connect()` + `lume.ble.start()`，手机 BLE 调试 app 订阅 notify 10 min；`idf.py monitor` 查 WiFi 断连/重连与 BLE 断开次数。
  - 预期值/定标说明：两者同时可用、无反复断连；吞吐数字「实测后定标」——体积与 `CONFIG_SW_COEXIST_ENABLE` 已编译验证，但射频行为未验。
  - 当前状态：pending
  - 结果：

- [ ] **W7 · 本地 Web 服务真机 WiFi 访问（r71）**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:79-89`（r71 仍 open 项）、`docs/hardware-api.md:106`
  - 验证方法：手机浏览器打开 `http://<板IP>:8080/?key=<token>`，检查屏幕大字、表单 POST 写 KV 后 abc123 侧轮询；并发 2 连接 + 8 KiB body；`idf.py monitor` 观察 403/408/413/431 分支。
  - 预期值/定标说明：token 错误直接 403 且不调用 handler；合并峰值内存「实测后定标」——C 缓冲 ~9 KiB 不能冒充整机峰值（`KNOWN-SIMPLIFICATIONS.md:86`）。
  - 当前状态：pending（宿主 8 例 + C 解析 51 checks 绿）
  - 结果：

- [ ] **W8 · OTA 掉线/重连后 server 自启与 token 持久性**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:778-800`（r26 第⑤⑦项）、`:1493`（r96）
  - 验证方法：断开 AP → 重连 → `lume repl --eval 'lume.net.otaStatus()'` 看 `running` 翻转；冷启动比对串口打印 token 是否一致。
  - 预期值/定标说明：GOT_IP 才 bind、掉线停服；token 掉电保持不变（NVS 正常时）；NVS 不可用时临时 token 的变化属预期降级。
  - 当前状态：pending
  - 结果：

- [ ] **W9 · 语音链路 WS 稳定性 / 队列背压 / 吞吐**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:51`（r107）、`:72-76`（r108）
  - 验证方法：`tools/gateway` + 真机 WiFi 跑 100 轮 turn，`idf.py monitor` 记录 WS 事件队列丢弃、`playStream` -3 重投、开口到首字时延。
  - 预期值/定标说明：时延预算 <2 s 属战役 P 的 DoD（`docs/phase2-roadmap.md:38`）；队列背压与音频吞吐「实测后定标」，mock 上游不足以定标。
  - 当前状态：pending
  - 结果：

---

## 7. OTA 端到端（O）

- [ ] **O1 · 真机 WiFi OTA 推包 → 热替换端到端**
  - 来源：`docs/roadmap.md:38`、`docs/KNOWN-SIMPLIFICATIONS.md:797-800`（r26）、`docs/build.md:276-288`
  - 验证方法：`lume deploy examples/counter --host <板IP> --token <32hex>`（默认 8765）；`idf.py monitor` 依次观察 `CHALLENGE`、`AUTH OK`、帧解析、`RELOAD OK`，屏幕切到 counter 并 `lume screenshot` 留证。
  - 预期值/定标说明：收到 `RELOAD OK` 且新 bundle 生效；`RELOAD ERR` 为 FAIL；端口 8765（`KNOWN-SIMPLIFICATIONS.md:1477`）。
  - 当前状态：pending（M4 WiFi OTA 行保持 `[ ]`）
  - 结果：

- [ ] **O2 · HMAC-SHA256 CHALLENGE/AUTH 真板往返**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:1479-1493`（r96）、`docs/build.md:149`
  - 验证方法：抓串口 `CHALLENGE <32hex>`，用 `node:crypto` 独立算 `AUTH <64hex>`；重放上一次 AUTH 应得 `AUTH ERR`。
  - 预期值/定标说明：每连接新挑战、重放失败为 PASS；token 不在 wire 上明文发送；无 TLS/签名属已知边界（`KNOWN-SIMPLIFICATIONS.md:1488-1490`）。
  - 当前状态：pending（host harness 用同一 mbedTLS 最小 closure，非真板）
  - 结果：

- [ ] **O3 · token 首启生成 / 串口 `TOKEN` 命令 / 掉电持久性**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:764-767`（r26）、`:1483-1485`（r96）
  - 验证方法：擦 NVS 后首启读串口 `lume-ota: WiFi OTA token: <32hex>`；`lume token <32hex> --port /dev/ttyACM0` 改 token；`lume.system.reboot()` 后比对。
  - 预期值/定标说明：NVS 可用时重启 token 不变；不可用时临时 token 变化属预期；token 明文打印是已知 LAN 信任模型代价。
  - 当前状态：pending
  - 结果：

- [ ] **O4 · 非默认端口 / 多客户端串行**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:771-777,785-786`（r26 单客户端）、`:1493`（r96）
  - 验证方法：改 `CONFIG_LUME_OTA_PORT` 后 `lume deploy ... --ota-port 9000`；两个客户端依次推包，观察 pending-sink FIFO 与 `RELOAD` 应答路由。
  - 预期值/定标说明：单客户端语义下串行可用；跨通道并发隔离不保证（`KNOWN-SIMPLIFICATIONS.md:772-773`），并发失败不算本项 FAIL。
  - 当前状态：pending
  - 结果：

- [ ] **O5 · 手机 app → 真机板部署链路（Q3，含 USB ACK 复测）**
  - 来源：`docs/phase2-roadmap.md:48`（Q3）、`:67`（R3）、`:81`（T1）、`docs/roadmap.md:980`（r206 MCP deploy deferred）
  - 验证方法：用手机 companion app 走 OTA/USB 推一个 bundle 到板子；`idf.py monitor` 抓 `RELOAD OK` 与 ACK 时序，专门复现 r28 记录的「端口重开后首次 deploy 超时、原样重试成功」（`KNOWN-SIMPLIFICATIONS.md:864`）；另测 `lume mcp` 的 `lume_deploy` 工具。
  - 预期值/定标说明：手机推包全程 <30 s（战役 R DoD，`docs/phase2-roadmap.md:69`）、首次上手 <5 min（战役 N DoD，`:19`）；USB ACK 复现即 FAIL 并转修复轮。Q3 原文引用「r236-r238 手机部署链路」，但仓内这三轮报告是其他主题，执行前需向用户确认实际链路入口。
  - 当前状态：pending（仓内无手机 app 源码；登记源为 phase2-roadmap）
  - 结果：

- [ ] **O6 · OTA 多 app `STORE` + `LAUNCH` 真机链路**
  - 来源：`docs/roadmap.md:896-903`（r30）、`:1220-1221`（无真机 deploy/launch 校验的登记）
  - 验证方法：`lume deploy --host <ip> --token <t> --id <newid>` 安装新 app，再 `lume apps launch <newid>`；`idf.py monitor` 看 `STORE`/`LAUNCH` 的 `CMD OK` 与 `RELOAD OK`。
  - 预期值/定标说明：安装后重启仍能启动（r30 已验 USB/LittleFS 侧）；OTA 侧待验；200 KiB bundle 安装时间「实测后定标」（`KNOWN-SIMPLIFICATIONS.md:904`）。
  - 当前状态：pending（部分真机证据：r30 USB 通道 `lume apps` 已通过）
  - 结果：

---

## 8. 音频输出（A）

- [ ] **A1 · ES8311 放音：PA GPIO46 时序 / 双声道排序 / GPIO matrix**
  - 来源：`docs/roadmap.md:20`、`docs/KNOWN-SIMPLIFICATIONS.md:634-639`（r13）
  - 验证方法：`lume.audio.play()` 播已知 1 kHz 双声道 PCM；`idf.py monitor` 查 `lume-audio` 无配置 WARN；示波器/听感确认左右声道与 PA 使能时序。
  - 预期值/定标说明：16 kHz/16-bit/stereo、1 s = 64,000 B；声道顺序与 PA 时序「实测后定标」——寄存器序列来自 Waveshare Arduino 示例，真机行为未验。
  - 当前状态：pending
  - 结果：

- [ ] **A2 · `playStream` 边收边播时延与队列满重投**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:72,74-76`（r107/r108）、`docs/roadmap.md:771,783`
  - 验证方法：用 `examples/spectrum` 或语音链路连续喂 4608 B chunk，`idf.py monitor` 统计 `-3`（队列满）次数与重投后是否丢块；录屏+录音测端到端时延。
  - 预期值/定标说明：-3 时下一 tick 重投同一块不丢音；时延「实测后定标」——需真机 WiFi + 双 DMA 并发。
  - 当前状态：pending
  - 结果：

- [ ] **A3 · MP3 解码 / seek / 长曲启动卡顿（TF 音源）**
  - 来源：`docs/roadmap.md:4032`（r255 seek）、`:979`（StoryBook）、`docs/KNOWN-SIMPLIFICATIONS.md:1054`（r37b）
  - 验证方法：`lume.audio.mp3.open/seekMs()` 播 TF 卡 MP3，`idf.py monitor` 记 seek 耗时；拖拽进度 20 次听卡顿。
  - 预期值/定标说明：seek 延迟与长曲启动耗时「实测后定标」——TF 10 MHz 默认档与板上解码性能未测。
  - 当前状态：pending
  - 结果：

- [ ] **A4 · 音频听感（音量/破音/底噪）**
  - 来源：`docs/roadmap.md:965`（retro 音效待接板）、`:3232`（响听听感）、`docs/KNOWN-SIMPLIFICATIONS.md:1201`（r72 spectrum 音频延迟）
  - 验证方法：`lume.audio.setVolume()` 各档播同一 PCM，录音笔采样听感/底噪；`idf.py monitor` 查 I2S DMA `allocate` 失败 0 条。
  - 预期值/定标说明：「实测后定标」——听感主观，无规格阈值；出现破音/无声为 FAIL。
  - 当前状态：pending（esp32sim 日志里的 `i2s ... allocate DMA buffer failed` 是模拟器噪声，见 `docs/roadmap.md:3008`）
  - 结果：

- [ ] **A5 · DSP 原语在 16 kHz 音频路径上的帧时**
  - 来源：`docs/roadmap.md:3853-3854`（r244）、`:3887-3888`（r245）、`:3919-3920`（r247）、`:3962-3964`（r249）
  - 验证方法：`lume repl --eval` 跑 `lume.dsp` / `lume.dsp.iir` 512 点帧 1000 次，`idf.py monitor` 记耗时；对照 host 数字对拍。
  - 预期值/定标说明：host ms 数不代表 ESP32-S3（`docs/roadmap.md:3853`），真机帧时「实测后定标」。
  - 当前状态：pending（host 数值对拍 + firmware build 绿）
  - 结果：

---

## 9. TF 卡（TF）

- [ ] **TF1 · 真实插卡 mount / statvfs 容量 / 读写**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:3-10`（r125）、`docs/roadmap.md:2168,2171`
  - 验证方法：插 FAT32 microSD，`lume repl --eval 'lume.storage.Sd.mounted()'`（首次调用触发 mount）、`'lume.storage.Sd.statvfs()'`、`'lume.storage.Sd.write("sd:/t.txt","ok")'`、`'lume.storage.Sd.read("sd:/t.txt")'`；`idf.py monitor` 查挂载日志。
  - 预期值/定标说明：容量与卡标称一致（FAT32 ≤2 TiB 在 JS 安全整数内）；64 KiB 单次读上限（`docs/hardware-api.md:397`）；容量偏差「实测后定标」。
  - 当前状态：pending（宿主 `tests/sdcard.js` 4 例绿；r125 明确无真机插卡）
  - 结果：

- [ ] **TF2 · 掉电持久性与「绝不自动格式化」**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:9-10,18-20`（r125）、`docs/roadmap.md:2168`
  - 验证方法：写入文件后断电重启再读；人为制造 mount 失败（坏卡/损坏 FAT）确认不格式化且本轮 API 统一返回 -3、不重试风暴。
  - 预期值/定标说明：文件存活；mount 失败非致命且 `format_if_mount_failed=false`（与 Fs 首挂自动格式化相反，`KNOWN-SIMPLIFICATIONS.md:18`）；PASS 判据即行为一致。
  - 当前状态：pending
  - 结果：

- [ ] **TF3 · CD 行为（板无 CD 脚）**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:16-17`（r125）、`runtime/types/lume.d.ts:1005-1007`
  - 验证方法：`lume repl --eval 'lume.storage.Sd.detect()'` 在插卡/拔卡两种状态下各读一次。
  - 预期值/定标说明：2.16 profile 无 `LUME_PIN_SD_CD`，`detect()` 恒返 -4（`LUME_SD_ERR_NO_CD`），`mounted()` 以 mount 结果为准——这是**预期行为**，不判 FAIL。
  - 当前状态：pending
  - 结果：

- [ ] **TF4 · SDSPI 10 MHz 默认档 / 更高速度档**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:27-28`（r125）、`:130`（r44 1.8 板 SDMMC 差异）
  - 验证方法：默认档测 1 MiB 读吞吐；提高 `max_transfer_sz`/时钟后复测并检查 CRC/读错。
  - 预期值/定标说明：更高档「实测后定标」——r125 明确留真机实测后再调；1.8 板 SDMMC 与非本板口径，不混用。
  - 当前状态：pending
  - 结果：

- [ ] **TF5 · Sd-first 读图 / 文件浏览真机插卡**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:1899-1920`（r126）、`:1921-1959`（r127）、`README.zh-CN.md:212`（r142 esp-emu TF 探测失败）
  - 验证方法：`lume deploy examples/image_gallery` / `examples/files`，`lume fput <本地图> sd:/...`、`lume fls sd:/` 后真机浏览；`lume screenshot` 留证。
  - 预期值/定标说明：列表/图片显示与卡内文件一致；esp-emu r142 在卡初始化阶段失败不构成真机判据。
  - 当前状态：pending
  - 结果：

- [ ] **TF6 · APIC 封面读取与板上 JPEG/PNG 解码渲染**
  - 来源：`docs/roadmap.md:3999-4000`（r254）
  - 验证方法：放带 APIC 的 MP3，`lume repl --eval 'lume.audio.mp3.apic("sd:/...")'` 取回 bytes，`lume screenshot` 比对封面渲染。
  - 预期值/定标说明：APIC 字节读出、JPEG/PNG 解码显示；>256 KiB 返回 -3；圆屏观感与 PSRAM 峰值「实测后定标」。
  - 当前状态：pending
  - 结果：

---

## 10. 录音（REC）

- [ ] **REC1 · `record()` 10 秒上限与 PSRAM 双份占用**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:634-637`（r13）、`runtime/types/lume.d.ts:1364-1366`
  - 验证方法：`lume repl --eval 'var b = lume.audio.record(10); b.byteLength'`；`idf.py monitor` 查 PSRAM 分配与 `-4` 分支；回放比对。
  - 预期值/定标说明：1 s = 64,000 B、10 s = 640,000 B；>10 s 返 -1；峰值约 1.28 MB 双份占用（`KNOWN-SIMPLIFICATIONS.md:637`），实际余量「实测后定标」。
  - 当前状态：pending
  - 结果：

- [ ] **REC2 · `recordStream` 64 KiB RX 环 / 八块队列 / 最旧块淘汰**
  - 来源：`docs/roadmap.md:771`（r72）、`runtime/types/lume.d.ts:1389-1396`
  - 验证方法：`lume.audio.recordStream({chunkSamples:1024,onChunk})` 跑 60 s，`idf.py monitor` + `lume.audio.recordStreamDropped()` 统计淘汰次数；回调内不建字符串/不重绘。
  - 预期值/定标说明：最旧块淘汰有界、不 OOM；SCHEDULE 延迟「实测后定标」——需真机音频任务与引擎队列并发。
  - 当前状态：pending
  - 结果：

- [ ] **REC3 · RX/TX 双 DMA 并发**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:55,57`（r107）、`:74-76`（r108）、`docs/roadmap.md:783`
  - 验证方法：边录音边播 16 kHz PCM 60 s，`idf.py monitor` 查 `i2s` 分配/DMA 错误；录音文件与回放分别校验。
  - 预期值/定标说明：两路同时工作且无时钟/声道错位为 PASS；并发时的真实时延「实测后定标」。
  - 当前状态：pending
  - 结果：

- [ ] **REC4 · 麦克风电平/底噪与 VAD/barge-in**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:1201`（r72 spectrum）、`docs/roadmap.md:1143,1604`
  - 验证方法：`examples/spectrum` 真机跑 30 s，`lume screenshot` 看能量条；安静/说话两态录 PCM 统计 RMS。
  - 预期值/定标说明：能量条随声音变化、安静态底噪稳定；阈值与 VAD 门限「实测后定标」——依赖具体麦克风与板级增益。
  - 当前状态：pending
  - 结果：

---

## 11. IMU 方向（IMU）

- [ ] **IMU1 · 板上 die 识别（WHO_AM_I 0x05 / 0xFD）**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:352-363`（r9）、`:413`（无板不验证项①）
  - 验证方法：`idf.py monitor` 抓 `lume-imu-hw: QMI8658 ready (WHO_AM_I=0x%02x, polled mode, ...)`；`lume repl --eval 'lume.imu.read()'` 确认返回对象而非 null。
  - 预期值/定标说明：0x05（QMI8658A）或 0xFD（QMI8658C）均接受（寄存器映射相同）；贴哪片由实测决定，不预设。
  - 当前状态：pending（r27 真机只确认 QMI8658 被板级探测到，未读 ID）
  - 结果：

- [ ] **IMU2 · 静止 az≈9.81 与字节序/符号位**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:413-415`（r9 无板不验证项②③）、`runtime/types/lume.d.ts:839-846`
  - 验证方法：板平放静止 10 s，`lume repl --eval 'lume.imu.read()'` 采 100 次；翻转四面向下各 10 次核对符号。
  - 预期值/定标说明：平放 `az ≈ 9.81 m/s²`（标准重力换算，`KNOWN-SIMPLIFICATIONS.md:402`），`ax/ay ≈ 0`；偏差超过 ±0.5 m/s² 需查 CTRL1.BE=1 的字节序。
  - 当前状态：pending
  - 结果：

- [ ] **IMU3 · 屏幕轴向与手势符号（SIGN_X / SIGN_Y / GAIN / DEAD_ZONE）**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:155-165`（r36 gravity_ball）、`docs/roadmap.md:1114,1166`
  - 验证方法：`examples/gravity_ball` / `examples/minigolf` 真机倾斜，对照 `SIGN_X=-1` 等常量；`lume screenshot --scan` 记录球运动方向。
  - 预期值/定标说明：`SIGN_X=-1` 来自 r36 板反馈（`KNOWN-SIMPLIFICATIONS.md:157-159`）但 `SIGN_Y/GAIN/DEAD_ZONE` 仍按肉眼调；本项以「倾斜方向与球运动方向一致」为 PASS，具体系数「实测后定标」。
  - 当前状态：pending
  - 结果：

- [ ] **IMU4 · gyro 150 ms turn-on 内首次 read**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:398-399,416`（r9）
  - 验证方法：使能后立即连续 `lume.imu.read()` 10 次并记录时间戳；`idf.py monitor` 对照初始化日志。
  - 预期值/定标说明：turn-on 窗口内读数可能为 0 属已知物理现象（`KNOWN-SIMPLIFICATIONS.md:398`）；是否需要补状态判断由实测决定，不预设 FAIL。
  - 当前状态：pending
  - 结果：

- [ ] **IMU5 · INT1/INT2 中断与 `onMotion` 派发（当前未实现）**
  - 来源：`docs/roadmap.md:17`、`docs/KNOWN-SIMPLIFICATIONS.md:364-375,416`（r9）、`runtime/types/lume.d.ts:858-862`
  - 验证方法：先确认板级是否引出 INT（schematic 有 GPIO17/21 但 `lume_pins.h` 无定义）；若决定实现，按 `lume.imu.onMotion(cb)` 契约验证触发与去抖。
  - 预期值/定标说明：`onMotion()` 当前恒返 -4、cb 永不触发，这是**已知 unsupported 而非 bug**；真机接线/极性与 ISR→JS 派发是待决策的功能缺口，需先开实现轮再验收。
  - 当前状态：pending（条件项，依赖实现轮）
  - 结果：

- [ ] **IMU6 · 挥杆阈值舒适度 / 持握姿态 / 触屏拖拽力度**
  - 来源：`docs/roadmap.md:2042-2043`（r123）、`:2130`
  - 验证方法：`examples/minigolf` 真机挥杆 50 次，记录触发成功率与误触发；同时测拖拽力度手感。
  - 预期值/定标说明：阈值 2.4 m/s² 是 r35 games 的默认估计（`KNOWN-SIMPLIFICATIONS.md:1042`），舒适度与误触率「实测后定标」。
  - 当前状态：pending
  - 结果：

---

## 12. USB CDC / 热更新真机（USB）

- [ ] **USB1 · USB CDC 推包与 `RELOAD OK` / `RELOAD ERR` 电气层**
  - 来源：`docs/roadmap.md:11`、`docs/KNOWN-SIMPLIFICATIONS.md:221-254`（r5/r6）、`:223`
  - 验证方法：`lume dev examples/counter --port /dev/ttyACM0` 连续推 20 帧；`idf.py monitor` 统计每帧恰好一条 `RELOAD OK/ERR`、`superseded`、坏 magic 重同步。
  - 预期值/定标说明：每帧一条应答、坏帧靠 magic 重同步、无帧超时（`KNOWN-SIMPLIFICATIONS.md:225-230`）；真实电气层丢字节率「实测后定标」。
  - 当前状态：pending（部分真机证据：r29/r30 `lume deploy` OK，但非满帧率压测）
  - 结果：

- [ ] **USB2 · 满帧率渲染并发推包 / PAUS 窗口可靠性**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:2602-2606`（r222）、`docs/roadmap.md:4114-4116,4140-4143`
  - 验证方法：canvas app 满帧率运行同时 `lume dev` 推 100 帧；`idf.py monitor` 统计 `bad-crc` / `bad-magic` / `timeout`、256 B/4 ms 分块下的 RX 水位；按 `p` 发 PAUS 复测。
  - 预期值/定标说明：r222 已在 host 侧做 700 轮 fuzz，真机丢字节率与 PAUS 实际效果「实测后定标」；坏 CRC 可复现即 FAIL 并转修复轮。
  - 当前状态：pending
  - 结果：

- [ ] **USB3 · bytecode `LUMB` 推送 / `VER` 预检 / `STORE`+`LAUNCH` ACK**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:137-143`（r43b）、`docs/build.md:137`
  - 验证方法：`lume deploy examples/counter --bytecode --port /dev/ttyACM0`；`idf.py monitor` 抓 `VER` 预检、`LUMB` 帧、`JS_ReadObject` 装载与 `RELOAD OK`；再用版本不匹配的 qjsc 验证本地拒包。
  - 预期值/定标说明：装载耗时（esp32sim 观测 counter 15.7→10.4 ms）不可外推；真机启动/装载耗时与 ACK 时序「实测后定标」；版本不匹配必须本地拒包并回 `RELOAD ERR bc-version`。
  - 当前状态：pending（esp32sim 证据，非真机）
  - 结果：

- [ ] **USB4 · screenshot TX 防截断与 `screenshot --scan N --port`**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:2605,2608-2612`（r222/r223）、`docs/build.md:211-227`
  - 验证方法：满帧负载下 `lume screenshot --scan 16 examples/counter --port /dev/ttyACM0 --json`；逐帧校验无 `S64` 丢行、CRC 通过、无 `shot-tx`；USB 与 OTA 各跑一遍。
  - 预期值/定标说明：16/16 帧完整、CRC 0 失败；r222 记录的 `460800-456240=4560 B`（19 行丢失）不得复现。
  - 当前状态：pending（部分真机证据：r35 USB 单拍通过；`--scan N --port` 真机端到端未验）
  - 结果：

- [ ] **USB5 · 设备 REPL 真机收发**
  - 来源：`docs/roadmap.md:1540`（r115 板级 REPL 未验登记）、`docs/build.md:199-209`
  - 验证方法：`lume repl --eval 'lume.battery()' --port /dev/ttyACM0` 与交互模式输入 20 条表达式；`idf.py monitor` 对照 native 日志。
  - 预期值/定标说明：2048 B 输出截断生效、异常以错误文本返回不 crash；真机往返延迟「实测后定标」。
  - 当前状态：pending（`tools/gateway/device-sim.js` 是 WebSocket 模拟器，非板级 REPL）
  - 结果：

- [ ] **USB6 · 多 app STORE/LIST/LAUNCH/HOME 与安装寿命**
  - 来源：`docs/hardware-api.md:294-310`（r30 已验）、`docs/KNOWN-SIMPLIFICATIONS.md:893-905`
  - 验证方法：`lume apps list / launch <id> / remove <id> / home` 逐条真机执行；200 KiB bundle `STORE` 计时；反复安装 100 次看 LittleFS 寿命。
  - 预期值/定标说明：r30 已通过的部分只需回归；写入耗时与寿命「实测后定标」——host 无任务栈，无法覆盖。
  - 当前状态：pending（部分真机证据：r30 命令通道与单 app 存活已通过）
  - 结果：

---

## 13. 持久化与多 app（STO）

- [ ] **STO1 · NVS KV 掉电重启持久性**
  - 来源：`docs/roadmap.md:19`、`:1191`（真机 NVS 持久化 deferred）、`docs/KNOWN-SIMPLIFICATIONS.md:421-429`（r10）
  - 验证方法：`lume repl --eval 'lume.storage.kv.set("t","v")'` → 断电重启 → `'lume.storage.kv.get("t")'`；测 15 字符 key 边界与 <4000 B value。
  - 预期值/定标说明：重启后值存活；key ≤15 字符、value <4000 字节（`KNOWN-SIMPLIFICATIONS.md:446-455`）；真实掉电时序「实测后定标」。
  - 当前状态：pending（宿主 harness 绿，非真机）
  - 结果：

- [ ] **STO2 · LittleFS 首次挂载 / 格式化 / 读写掉电**
  - 来源：`docs/roadmap.md:19`、`docs/KNOWN-SIMPLIFICATIONS.md:626-632`（r12）
  - 验证方法：首次挂载空分区 → 写文件 → 断电重启再读；人为破坏分区触发 `format_if_mount_failed=true`，确认旧 FAT 内容不保留属预期。
  - 预期值/定标说明：路径 ≤240 字节、无事务/原子性、掉电持久性以实测为准（`KNOWN-SIMPLIFICATIONS.md:628-632`）。
  - 当前状态：pending（r27 真机确认 LittleFS 初始化，未验持久性）
  - 结果：

- [ ] **STO3 · Wordle 每日一题跨日持久化与校时跳词边界**
  - 来源：`docs/roadmap.md:975,3459,3475`、`docs/KNOWN-SIMPLIFICATIONS.md:2497`（r165）
  - 验证方法：改系统时间/断开 SNTP 模拟冷启动 dayIndex=0，再校时观察跳词；跨日检查 `wr.day` 连胜 KV。
  - 预期值/定标说明：未 SNTP 时显示 `WORDS[0]` 不伪装年份；同日同词、跨日换词；跳词边界如实登记。
  - 当前状态：pending
  - 结果：

- [ ] **STO4 · 运行中内存碎片（长跑）**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:904`（r30）、`docs/roadmap.md:932`
  - 验证方法：连续切换 app 100 次 + 长跑 1 h，`lume repl --eval 'lume.perf.allocStats()'`（profile 固件）记录 live/net 与碎片。
  - 预期值/定标说明：「实测后定标」——计数器不覆盖直接 C/canvas PSRAM 分配（`docs/roadmap.md:932`），不得把 host 口径当真机结论。
  - 当前状态：pending
  - 结果：

---

## 14. 其他板型与板级启动（B）

> 注：第二板属于战役 S（购入 1.75C 后执行），此处只收编「已经登记的 pending board」债务，
> 不把战役 S 的范围并入 Q2 判据；DoD 计数时本类按板型可用性单列。

- [ ] **B1 · 1.8 寸 V2 驱动级缺口真机核对**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:114-135`（r44/r45）、`:123`（仍 open 项）
  - 验证方法：在 1.8 V2 板上核对 CST816S（0x15）寄存器/ID 0xA7、TCA9554（0x20）复位时序、16 列 gap、SDMMC-vs-SDSPI、ES7210 不 ACK。
  - 预期值/定标说明：r45 已列明这些是「需驱动改动才能接板的已知缺口」而非单纯待验；先按 profile 实测，缺口未补前不得声称可上板。
  - 当前状态：pending（编译期 + esp32sim 证据，`KNOWN-SIMPLIFICATIONS.md:118,135` 明确截图不证明板上行为）
  - 结果：

- [ ] **B2 · 1.75C profile 真机验收**
  - 来源：`docs/KNOWN-SIMPLIFICATIONS.md:1495-1532`（r109）、`docs/roadmap.md:1368`
  - 验证方法：购板后按 `docs/phase2-roadmap.md:74-78`（S1）跑 466×466 点屏/触摸/帧率；静态断言 `tests/board_175c_profile.c` 只覆盖宏契约。
  - 预期值/定标说明：无真机验收不发布二进制（`docs/roadmap.md:1368`）——这是发布纪律，不是数值判据。
  - 当前状态：pending（前置依赖：购入板子）
  - 结果：

- [ ] **B3 · 运行时切板 / 多板 CI**
  - 来源：`docs/roadmap.md:109`、`docs/KNOWN-SIMPLIFICATIONS.md:123,132`
  - 验证方法：按战役 S2（`docs/phase2-roadmap.md:75`）跑三板 CI 矩阵与运行时探测；本台账只登记债务。
  - 预期值/定标说明：同一份 app 源码在 2.16 与 1.75C 上都能跑、CI 双板绿（战役 S DoD，`:77`）。
  - 当前状态：pending（M5 Board abstraction 保持未勾选）
  - 结果：

---

## 附：Q2 执行约定

1. **结果栏格式**：`PASS` / `FAIL` / `调参后 PASS(<参数>)` / 实测数字（带单位与采样数）/ 证据路径
   （BMP/照片/录屏/日志，建议 `artifacts/rN/`）。FAIL 项同时开修复轮并回指本条 ID。
2. **状态栏只在拿到真机证据后从 `pending` 改为 `verified-on-board`**，并附证据路径；宿主/emu 证据
   不得触发状态变更。
3. **DoD 统计**：Q2 收口轮在 `docs/rN-report.md` 写明「有真机数据的条目数 / 总条目数 ≥ 90%」，
   分子分母与未填条目 ID 列表一并给出。
4. **措辞退场**：DoD 达成后，由主控轮同步修改 `README.md:447-449`、`README.zh-CN.md:358-359`
   及官网对应诚实声明；未达成前两处声明必须保留。
5. **不在本台账范围（明确登记为「不做/另案」，避免误计 pending）**：TLS / ed25519 签名加固
   （`docs/KNOWN-SIMPLIFICATIONS.md:755-763`、`:1488-1490`）、相机硬件（仓内无任何相机 pending
   登记）、深睡/RTC 模式设计（SLP5 仅登记触发条件）、战役 P/R/S 的产品与生态工作。
