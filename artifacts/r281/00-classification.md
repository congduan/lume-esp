# r281 分类统计表（原始输出）

基线：`origin/main 455cb5b`（docs(r272)），`git fetch origin` 无新提交。
统计口径：按 `##` 顶层条目计，原文件 164 条（r281 新增摘要节不计入）。

| 分类 | 条数 |
|---|---|
| A | 149 |
| B | 11 |
| C | 3 |
| D | 1 |

B 清单：r46、r84、r126、r139、r146、r148、r149、r193、r244、r247、r251
C 清单：r144（未触发）、r206（已触发→立项）、r271（未触发）
D 清单：r123

| 分类 | 条目 |
|---|---|
| A | r125 — TF 卡（microSD）SPI 模式 `lume.storage.Sd`（固件刀；无真机/无插卡） |
| A | r107 / 语音网关 D 刀（协议先行 + mock 上游；host 证据，无真机/无真实上游） |
| A | r108 / voice_assistant WS transport（E 刀收口；host 证据，无真机/无真实上游） |
| A | r71 / 本地 Web 服务（C HTTP + JS 路由，host/编译证据，无真机 WiFi 验收） |
| A | r73 / abc123 SVG 字形（host + esp32sim，真机待验） |
| A | r70 / abc123 幼儿字母数字卡（host + browser + esp32sim 证据，无真机验收） |
| A | r51b / emu.yml 矩阵移除 image_gallery（CI 专有行为分歧，本地无法复现） |
| A | r45 / 1.8 寸板驱动级缺口收口（编译期 + 模拟器证据，仍无真机验收） |
| A | r44 / M5 Board abstraction 第二块板（编译期 profile，无真机验收） |
| A | r43b JS 运行时优化（GC 测量 / 字节码装载）；真机验收待接板 |
| A | r36 gravity_ball (was `examples/imu_ball`): single-ball demo; board tuning pending |
| A | r34 host fixes; board acceptance pending |
| A | Deferred: 资源硬指标验收（需接板测，主控接板后跑） |
| A | M1 接受的行为简化 |
| A | 热更新通道（r5 / M1）新接受的简化 |
| A | r6 review fixes（r5 交付后 Codex review 的 2×P1 + 2×P2，均已修） |
| A | r7 / M2 ADC 绑定（lume.adc）取舍 |
| A | r8 / M2 AXP2101 电源绑定（lume.pmic）取舍 |
| A | r9 / M2 QMI8658 IMU 绑定（lume.imu）取舍 |
| A | r10 / M2 NVS KV store 绑定（lume.storage.kv）取舍 |
| A | r11 / M2 WiFi station + HTTP client 绑定（lume.net）取舍 |
| A | r12 / M2 LittleFS 文件系统绑定（lume.storage.Fs） |
| A | r13 / M2 ES8311 + ES7210 音频 |
| A | r14 / M3 flex style bridge |
| A | r15 M3 animation primitives |
| A | r16 Canvas MVP |
| A | r17 App lifecycle / timers |
| A | r18 theme tokens |
| A | r19 scroll / virtual List |
| A | r20 / light sleep power management |
| A | r21 / M3 Gesture layer (tap / swipe / longpress / pan) |
| A | r22 Image |
| A | r24 Host Simulator L1 |
| A | r23 / M4 CLI first slice |
| A | r26 / M4 CI 固件发布 + WiFi OTA 通道 |
| A | r25 / BLE peripheral first slice (lume.ble) |
| A | r27 / 首次真机 bring-up：LVGL 9 tick 缺失（已修） |
| A | r28 / 真机渲染性能实测（LVGL perf monitor） |
| A | r29 / 整屏刷新"线条扫过"：draw buffer 改内部 SRAM + CPU 240 MHz |
| A | r30 / 多 app 存储 + 单 app 存活 |
| A | r31 / M5 Board abstraction 第一刀（编译期单板 profile） |
| A | r32 / prelude 屏宽屏高运行时注入 |
| A | r33 / WiFi 扫描（lume.net.scan）同步阻塞 |
| A | r34 / 启动器状态栏 WiFi 标志（内置 home） |
| A | r34 AI infrastructure: deferred board acceptance |
| A | r35 / 真机截图调试通道（SHOT 命令） |
| A | r35 / Games examples (host acceptance only) |
| A | r37 / M5 Dialog、Toast 与 shell spacing |
| A | r36b / 性能测量与 Canvas 局部失效（主机验证） |
| A | r37b / TF 卡 MP3 音乐播放器（主机验证） |
| A | r38b / Canvas 合批、录音与播放器补强（主机验证） |
| A | r39b / esp32sim screenshot acceptance |
| A | r40b / small-screen example UI (simulator acceptance) |
| A | r41b / screenshot geometry checks |
| B | r46 / App 切换丝滑化（prelude 字节码缓存 + 屏幕过渡，sim 验证） |
| A | r47 / Canvas 抗锯齿光栅（rendering backlog #1，host + sim 验证，无真机验收） |
| A | r48 / Canvas 原生抗锯齿环弧 op（rendering backlog #2，host + sim 验证，无真机验收） |
| A | r49 / rendering backlog #6 + #7（host + esp32sim 验证，无真机验收） |
| A | r50 / CI 测试流水线（host + esp32sim 证据，无真机验收） |
| A | r53 / Optional boot-pinned launcher |
| A | r55 / mario 浏览器模拟器验证（host / 浏览器证据，无真机验收） |
| A | r54 / QuickJS PSRAM allocator profile |
| A | r56 / Promise job drain |
| A | r57 / WebSocket client |
| A | r58b mini-SVG host implementation; board acceptance pending |
| A | r65 / 桌面宠物（host + esp32sim 证据，无真机验收） |
| A | r68 / Retro classics 双刀（host + browser + esp32sim 证据，无真机验收） |
| A | r72 / live microphone spectrum (host evidence; board pending) |
| A | r69 / Retro classics 第三刀（host + browser + esp32sim 证据，无真机验收） |
| A | r74 / real firmware in browser (esp32sim WASM self-host) |
| A | r75 / Memory Match (host + esp32sim evidence, no board acceptance) |
| A | r76 / Minesweeper (host + esp32sim evidence, no board acceptance) |
| A | r81 / Retained canvas sprites (ctx.retainImage / ctx.drawImage) |
| A | r83 / 全屏精灵卷轴 POC（app/工具层，无真机验收） |
| B | r84 / lume.imgscale RGB565 缩放（host + 固件构建证据，无真机验收） |
| A | r85 / lume.image.decode 像素出口 + gallery 缩略（host + 固件构建证据，无真机验收） |
| A | r86 / Waveshare ESP32-S3-Touch-AMOLED-1.75C profile |
| A | r91 / lume.crypto 原生原语 |
| A | r92 / lume.compress 原生原语 |
| A | r93 / lvgl_task 事件驱动化 |
| A | r94 / 流体粒子沙盒 examples/particles（纯 app 层） |
| A | r95 / voice_assistant 对讲机 demo examples/voice_assistant（纯 app 层，legacy 同步） |
| A | r96 / WiFi OTA app-push channel（HMAC-SHA256 challenge-response） |
| A | r109 / 1.75" 圆屏板 profile 三类差异复核（编译期 + 宿主证据，仍无真机验收） |
| A | r110 — 多板 CI 矩阵（firmware.yml 三板构建） |
| A | r113 / OpenAI 兼容上游适配器（三段 one-shot；host 假端点证据，无真机/无出网） |
| A | r114 — chat 段 SSE 流式化（真 delta；宿主假端点证据，无真机/无出网） |
| A | r115 — 设备 REPL（串口逐行 eval） |
| A | r116 — 按句流式 TTS（chat delta 切句 → 串行单在途合成 → 边合成边播；宿主假端点证据，无真机/无出网） |
| A | r117 — 流式 ASR（上行帧到即转写；协议 v1.1 `transcript-delta`；宿主假端点证据，无真机/无出网） |
| A | r118 — 字母环猜词 Wordle 变体（纯 app 层；host harness + --no-emu 哨兵，无真机） |
| A | r119 — 语音网关设备 token 门（共享 token 非 HMAC；宿主/假端点证据，无真机/无出网） |
| A | r120 — 语音网关多轮记忆与可配置人设（宿主/假端点证据，无真机/无出网） |
| A | r121 — voice_assistant 设备侧多轮记忆适配（纯 app + Node 层，无真机/无出网） |
| A | r122 — voice_assistant 断连不丢历史（hello.resume 可选字段；无真机/无出网） |
| D | r123 — 体感挥杆迷你高尔夫 `examples/minigolf`（纯 app 层；无真机） |
| A | r124 — voice_assistant 真 push-to-talk（纯 app 层；零固件 / 零协议帧改动，无真机） |
| B | r126 — image_gallery 的 Sd-first 读图（纯 app 层；零固件 / 零 runtime，无真机插卡） |
| A | r127 — examples/files 的 Sd 浏览（app + 工具清单；零固件 / 零 runtime，无真机插卡） |
| A | r128 — SNTP 时间同步 / `lume.system.time()`（固件刀，未接板） |
| A | r129 — SNTP 消费方刀取舍（app-only，基线 b5ca082） |
| A | r130 — SNTP 第二波消费方刀取舍（app-only，基线 ffdd757） |
| A | r131 — weather SNTP-first 取舍（app-only，基线 1dc7c76） |
| A | r132 — OTA 消费方取舍（app-only，基线 d85e69a） |
| A | r133 — ADC 电压表消费方取舍（app-only + 宿主桩，基线 c4b390a） |
| A | r134 — crypto_check 摘要/校验工具取舍（app-only，基线 c003834） |
| A | r135 — archive_view 压缩档案查看器取舍（app-only，基线 9d1849f） |
| A | r136 — img_view RGB565 缩放演示取舍（app-only，基线 67d37a7） |
| A | r137 — vec_demo 矢量物理演示取舍（宿主侧刀，基线 7c47db1） |
| A | r138 / allocator tracker 实证纠偏与 host-only OOM 注入 |
| B | r139 / 固件侧 OOM 注入 verb（profile 门控），check_oom_inject drill 转绿 |
| A | r140 / OOM drill denial-positive 收口 + profile-only `lume.perf` 绑定 |
| A | r141 / `lume.system.reboot()` 绑定（收口 r8 遗留，固件刀 + 契约 + host + emu） |
| A | r143 / settings Reboot 消费方（纯 app 层，基线 92b6f29） |
| C | r144 / emu-net WiFi 关联收口（诚实负结果：stock 通、Lume 固件 assoc TX 未触发） |
| B | r146 / `lume.ble` 外设-only 消费刀 + M5 Board abstraction 取舍 |
| A | r147 / M5 Board abstraction 首刀：`lume-board-hal` 运行时单例桩 |
| B | r148 / M5 Component library 第二片：`shell.Keyboard` 软键盘（runtime/ + 纯 app 层） |
| B | r149 / 完整 Wordle app（shell Keyboard 首个真消费刀） |
| A | r151 / M5 Component library 第三片：`shell.Switch` / `shell.Slider` / `shell.Progress` |
| A | r153 / M5 Component library 第四片：`shell.Keyboard` per-key 状态染色 + wordle 真键帽消费 |
| A | r157 / r151 shell 三控件的第一个消费刀：timer_kit 倒计时+秒表（纯 app 层） |
| A | r159 / 三个零消费 shell 组件的首个消费刀：control_center 控制中心（纯 app 层） |
| A | r160 / `shell.Launcher` 首个消费刀：launcher_grid 圆屏网格启动器（纯 app 层） |
| A | r161 / playground 补清单刀：minigolf + ipod_music 入列（纯工具清单层） |
| A | r162 / `shell.Launcher` 编辑态可观测：`onEditingChange` 回调 + launcher_grid 消费 |
| A | r163 / `shell.Dialog` 消费 settings 危险操作：stub 降级与两段式→模态取舍 |
| A | r164 / 两段式 confirm 收官刀：settings Power off + hr_monitor BLE gate Dialog 化（纯 app 层） |
| A | r165 / wordle 每日一题：日序号确定性选词的取舍（纯 app 层） |
| A | r167 / color_demo 入 playground 清单 + manifest 级联的取舍（纯工具清单层） |
| A | r168 / fishtank 卡顿收口（纯 app 层） |
| A | r187 / TLS 验签与网关握手鉴权 |
| B | r193 / shell.Sparkline 迷你折线图（runtime/ + 纯 app 层；M5 Component library） |
| A | r195 / voice_assistant WS 升级握手鉴权（纯 app 层） |
| A | r197 / voice_assistant 双 token 拆分（握手 token ≠ hello device-token） |
| A | r198 / Sparkline 存量迁移债务收口（确认 r194 已完成；纯 docs/test 层） |
| A | r199 / `lume context` 机器可读仓库快照（AX 基建线第二刀） |
| A | r205 / 退役 ota_consumers 全仓冻结快照守卫（取舍登记） |
| C | r206 / `lume mcp` MCP stdio server（AX 基建线第三刀 r173；主控接管实施） |
| A | r212 / 渲染性能审计与 Canvas 热点 app 层优化（纯 app 层） |
| A | r221 / Canvas `singleBuffer` opt-in（roadmap rendering-backlog #7，host + firmware build 验证，无真机验收） |
| A | r222 / USB CDC 推包链路 load 下可靠性（roadmap rendering-backlog #5，host + firmware build 验证，无真机验收） |
| A | r223 / device->host screenshot TX 链路修复与 device `screenshot --scan N`（host + firmware build 验证，无真机验收） |
| A | r224 / speedometer 三色带迁原生 Arc widget（roadmap rendering-backlog #3，host + emu 证据，无真机验收） |
| A | r227 — 29 个 466 审计崩溃 app 的自适应迁移（纯 app 层；无真机验收） |
| A | r225 / watchface 五面选择性迁 `singleBuffer`（roadmap rendering-backlog #7 首个消费刀，纯 app + test 层，无真机验收） |
| A | r228 — 合并 r225 悬尾分支（与 r226/r227 watchface 双线收敛，纯 app + test + docs，无真机验收） |
| A | r229 — playground 圆屏原生 466 注入（纯 website/tools 层，无真机验收） |
| A | r230 — 11 个硬锚点圆屏 app 原生 466 对齐（纯 app 层，无真机验收） |
| A | r231 — watchface 五面角标迁入圆屏安全区 + 圆屏角落审计收口（纯 app + test + docs，无真机验收） |
| A | r232 — modular 四卡重排收口最后 2 处圆屏文字裁切（纯 app + test + docs，无真机验收） |
| A | r237 — watchface 第六面 ASTRO：DEMO 语义与近似月相口径（纯 app + test + docs，无真机验收） |
| A | r238 — 新 app `examples/simon`：四色序列记忆（纯 app + test + docs，无真机验收） |
| A | r239 - apply_canvas_draw AA ledger + repeatable AA quality gate (host only, no board acceptance) |
| B | r244 — `lume.dsp` 原语的未做项与待验收（host / firmware build，无真机验收） |
| A | r245 — `lume.dsp.iir` biquad 的未做项与待验收（firmware build + host，无真机验收） |
| B | r247 — stateful IIR + peakingEQ 结账（firmware build + host，无真机验收） |
| A | r248 — rendering backlog #6 收口（host 计数 + firmware build，无真机验收） |
| A | r249 — 高阶/级联 biquad + 独立 iirReset 结账（firmware build + host，无真机验收） |
| B | r251 / LV_USE_SNAPSHOT 翻案门禁复核（结论=账通过，GO；仅机制片） |
| A | r253 / direct 三服务直连上游（真实服务商线协议为适配性假设；host 假端点证据） |
| A | r256 / shell.SegmentedControl（纯 runtime + app，固件零改动） |
| A | r260 / shell.Stepper（纯 runtime + app，固件零改动） |
| C | r271 / Rendering backlog #4「大 draw buffer」——当前明确不做（结论登记） |
