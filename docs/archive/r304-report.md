# r304 战报：84-app 全量 OFF/ON A/B 重审（LVGL 物理删除前置验证 + ble_uart 回归修复）

基线 `origin/main` `04a05144`（r303 两 commit + fw-sync 自动三件套）。开工前 `git fetch origin`，`HEAD..origin/main` 为空；全程主仓 `main`，未遇 429，未切模型。原始输出与 CSV 全部落在 `artifacts/r304/`，可复用 sweep runner 落在 `scripts/r304_sweep84.py`。

## 0. 结论摘要

| 项 | r287 基线 | r304 重审（修复后） | 变化 / 结论 |
|---|---:|---:|---|
| 覆盖 app 数 | 84 | **84 / 84**（`DONE 84 apps`，CSV 85 行） | 与 `artifacts/r287/app-inventory-84.txt` 完全对齐 |
| `<90%` app 数 | 15 | **4** | **15 → 4**（零未解释回归；4 个全部归因已知缺口/非渲染器原因） |
| `>=90%` app 数 | 69 | **80** | +11（其中 7 个 wire op 实质收敛，4 个为 `<home>` 过渡快照一致，见 §5 诚实登记） |
| `>=95%` app 数 | 65 | **75** | +10 |
| `>=98%` app 数 | 39 | **51** | +12 |
| 中位 `exact_pct` | 97.85% | **98.41%** | **+0.56 pp** |
| 平均 `exact_pct` | 88.45% | **96.94%** | **+8.49 pp** |
| Core 0 指令加速（82 个 `0/0` pass app） | 1.71x | **1.57x 中位**（0.92x–1.89x） | ON 现含 `PERF_PROFILE=y` + `TE_SYNC=y` + WiFi 成功初始化，仍保持 1.57x 中位优势 |
| 7 个原 deferred wire op app | 8.40%–87.84% | **94.90%–99.50%** | **7/7 全部收敛 >=94.90%** |
| 本轮发现并修复的回归 | — | **1 例（`ble_uart`）** | 首轮 sweep 0.00%（Core 0 死锁）→ 修后 **97.43%（`0/0`，+0.00 pp vs r287）** |
| 四锚点 bit-exact（ON vs r302/r303 基线） | — | **4/4 = 0 / 230,400** | counter / dashboard / watchface / launcher_grid 全 `BIT_EXACT=True` |
| C sweep / JS sweep / npm / website | — | **全绿** | C 16/16 PASS；JS 142/142 0 FAIL；npm 90/90；website 81 cards / 177 APIs |
| 固件 size（ON / OFF） | — | ON IRAM **16,384 / Remain 0** | ON Flash Code 1,813,004 B / Total 2,570,923 B（含工作区并行 r305 `prelude.js` +544 B）；r304 对 OFF 字节增量 **0 B** |

**LVGL/OFF 物理删除前置条件结论（本轮不执行删除）：**
- **仿真/宿主 84-app A/B 前置条件已满足**：四族 deferred wire op 全部闭环、84-app 全量无未解释回归、四锚点 bit-exact 0/230,400、IRAM 16,384 硬线未破。
- **物理删除前仍保留的三项非仿真决策/验收门槛**：(1) 真机 ESP32-S3 AMOLED 面板/触摸/QSPI/TE/音频/射频带板验收尚未执行；(2) 已知视觉语义缺口（`keyboard_demo`/`wordle` parent-overflow clipping、border stroke、静态 opacity、button drop shadow、圆角 feathering）是否接受或先补齐；(3) WiFi + BLE 并发的内部 SRAM 预算（当前 `ble_uart` 在 OFF 与 ON 均安全降级为 `-2`）。

## 1. 7 个原 deferred wire op app 像素收敛对照

| App | 原归因 wire op | r287 exact% | r304 exact% | 变化 | r304 MAE | 结论 |
|---|---|---:|---:|---:|---:|---|
| `abc123` | `LUME_OP_IMAGE_SOURCE`（r297 接线） | 77.07% | **99.25%** | **+22.18 pp** | 0.04 | 收敛 |
| `luna` | `LUME_OP_IMAGE_SOURCE`（r297 接线） | 66.63% | **99.50%** | **+32.87 pp** | 0.02 | 收敛 |
| `scroller` | `LUME_OP_CANVAS_SPRITE_*`（r297 接线） | 25.37% | **94.90%** | **+69.53 pp** | 2.28 | 收敛（残余为 8 s 滚动相位差） |
| `minesweeper` | `LUME_OP_CANVAS_SPRITE_*`（r297 接线） | 42.95% | **99.20%** | **+56.25 pp** | 0.09 | 收敛 |
| `sokoban` | `LUME_OP_CANVAS_SPRITE_*`（r297 接线） | 80.84% | **98.31%** | **+17.47 pp** | 0.59 | 收敛 |
| `lcd_dual` | `LUME_OP_CANVAS_PATH_*`（r303 接线） | 87.84% | **98.45%** | **+10.61 pp** | 0.57 | 收敛 |
| `raycast` | `LUME_OP_RAYCAST_RENDER`（r303 接线） | 8.40% | **99.23%** | **+90.83 pp** | 0.03 | 收敛 |

## 2. 残余 `<90%` app 清单（15 → 4，全部已知归因，0 回归）

| App | r287 exact% | r304 exact% | Delta | rc (OFF/ON) | 分类与归因 |
|---|---:|---:|---:|---|---|
| `aurora_clock` | 31.37% | 31.37% | +0.00 pp | 1/1 | 非渲染器既有现象：OFF 与 ON 均超出 8 s emu eval 窗口（`incomplete(reload=1,demo=1,ok=1)`） |
| `keyboard_demo` | 81.32% | 81.32% | +0.00 pp | 0/0 | 已知语义缺口（r287）：`lume-render` 未实现 parent-box overflow clipping（本轮不修） |
| `wordle` | 82.99% | 82.99% | +0.00 pp | 0/0 | 已知语义缺口（r287）：同上 parent-box overflow clipping（本轮不修） |
| `games_2048` | 86.59% | 86.59% | +0.00 pp | 0/0 | 非渲染器既有现象：`Math.random()` 起始方块随机落位不同 |

说明：其余 4 个跌幅超过 0.5 pp 的 app 均仍 **>=93.95%** 且非渲染器回归：`fluid_sph`（98.78%→96.78%，-2.00 pp）与 `invaders`（95.76%→93.95%，-1.81 pp）为 r291 瞬时快照使 ON 早 ~240 ms 进入 20 Hz 物理/动画循环导致的终帧相位差；`power_demo`（98.18%→97.51%）与 `ws_echo`（98.03%→97.49%）因 ON 侧 WiFi 成功启动带来状态文本/时钟微差。

## 3. 回归发现与修复记录：`ble_uart`（Core 0 死锁）

1. **现象（首轮 84-app sweep，原表留存于 `artifacts/r304/pixel-ab-84-pre-ble-fix.csv`）：**
   - `ble_uart` 在 r287 为 `exact=97.43%, off=0, on=0`；在 r304 首轮 sweep 跌落为 `exact=0.00%, off=0, on=1, err=incomplete(reload=1,demo=1,ok=1)`，ON 的 Core 0 飙升至 **1,351,364,128 insns**（44.2 s 墙钟）直至 8.000 s 强停。
2. **根因实证（`ble_uart` OFF/ON 串口日志 + ESP-IDF `bt.c:1067-1927`）：**
   - OFF 路径下 LVGL 占用更多内部 DRAM，启动期 WiFi 初始化直接 `ESP_ERR_NO_MEM` 失败，随后 `btdm_controller_init()` 首次分配即失败并干净返回 `-4`，`lume_ble_init()` 降级返回 `LUME_BLE_ERR_DRIVER (-2)`，app 正常完成渲染。
   - ON 路径在 r290 移除 LVGL 后释放了 ~70 KiB 内部 SRAM，使 WiFi 站模式成功初始化（消耗 ~100 KiB）；再叠加 r294 三槽 DMA 环（57.6 KiB）、r299 SRAM 光栅条带（19.2 KiB）与 r303 `lume_raycast` 静态 BSS（8.3 KiB），WiFi 就绪后剩余内部 DMA SRAM 仅 **21.8 KiB**（`dma_largest=21504, dma_min_free=21776`）。
   - 当 `ble_uart` 调用 `nimble_port_init()` 时，21.8 KiB 恰好落入闭源 `libbtdm_app.a` 的**中途 OOM 死锁区间**：前几次分配成功并打印 `Bluetooth MAC: 44:1b:f6:75:dc:e2`，后续分配触发 `E (2727) BLE_INIT: Malloc failed` 后 `btdm_controller_init()` 永不返回，Core 0 无限空转。
3. **修复（最小 ON-only 改动，`firmware/components/lume-engine/lume_engine.c`）：**
   - 在 `#if CONFIG_LUME_RENDER_ENGINE` 下新增 `ble_has_internal_headroom()`（阈值 `CONFIG_LUME_BLE_MIN_INTERNAL_RAM = 65536u`，已初始化则直接放行）：首次调用 `js_ble_init()` / `js_ble_start()` 前检查 `heap_caps_get_free_size(MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT)`，不足 64 KiB 时打印 `ESP_LOGW` 并按既有契约返回 `LUME_BLE_ERR_DRIVER (-2)`（`js_ble_start` 参数校验 `LUME_BLE_ERR_ARG` 保持优先）。
4. **修后验证（`artifacts/r304/ble-fix-retest.csv`、`ble_uart-on-after-fix.log`、`anchors-bit-exact.txt`）：**
   - `ble_uart` 日志实测：`W (2726) lume-engine: ble init skipped: internal SRAM 30055 B < 65536 B required` → `app eval ok` → `transition: revealed (frames=11)` → Core 0 仅 `102,555,778 insns`（4.6 s 墙钟）。
   - 像素收敛：**0.00% → 97.43%**（`mae=0.25, off=0, on=0, delta=+0.00 pp vs r287`）。
   - 四锚点 bit-exact（修后 ON vs r302 & r303 ON）：`counter / dashboard / watchface / launcher_grid` 全部 **0 / 230,400**（`BIT_EXACT=True`）。
   - ON 固件增量：Flash Code `1,812,856 → 1,813,004 B`（+148 B）、DIRAM `180,675 B`（+0 B）、IRAM `16,384 / Remain 0`（未破）。
   - OFF 固件影响：改动 100% 位于 `#if CONFIG_LUME_RENDER_ENGINE` 内，OFF ELF 中 `ble_has_internal_headroom` 符号为 0、Flash Code `2,055,936 B`（+0 B）、DIRAM `247,847 B`（+0 B）、IRAM `16,384 B`（+0 B）。

## 4. 全量验证证据索引（`artifacts/r304/`）

1. **84-app 全量 sweep**：`pixel-ab-84.csv`（85 行 = 表头 + 84 app）、`pixel-ab-84-pre-ble-fix.csv`（修前原始 84 行）、`sweep84.log`（含 `DONE 84 apps in 1493.9s`）、`vs-r287.csv`（85 行逐 app 对照）、`ble-fix-retest.csv` / `.log`、`ble_uart-on-after-fix.log`。
2. **四锚点 bit-exact**：`anchors-bit-exact.txt`（counter / dashboard / watchface / launcher_grid 对 r302 与 r303 ON 均 `0/230400 BIT_EXACT=True`；OFF vs ON 为 98.37% / 97.22% / 99.46% / 97.50%，与 r287 逐小数位一致）。
3. **C / JS / CLI / 网站**：
   - `c-sweep.txt`：`bash scripts/r290_c_sweep.sh` 16/16 `EXIT ... rc=0`
   - `js-sweep.txt`：142/142 JS 测试 **0 FAIL**
   - `npm-test.txt`：`npm test --prefix tools/lume` **90 pass / 0 fail**
   - `website-check.txt`：`python3 scripts/check_website.py` 绿（81 cards / 177 APIs）
4. **固件构建与 size / OFF 字节审计**：
   - `build-on.txt` / `size-on.txt`（HEAD ON：Flash Code 1,812,856 / Flash Data 616,180 / DIRAM 180,675 / IRAM 16,384 Remain 0 / Total 2,570,167 B）
   - `size-on-after-fix.txt`（修后 ON：Flash Code 1,813,004 / Flash Data 616,788 / DIRAM 180,675 / IRAM 16,384 Remain 0 / Total 2,570,923 B）
   - `build-off.txt` / `size-off.txt` / `off-head-sha.txt`（HEAD OFF：Flash Code 2,055,936 / Flash Data 855,604 / DIRAM 247,847 / IRAM 16,384 / Total 3,052,795 B / `lume.bin` 3,052,912 B）
   - `build-off-after-fix.txt` / `off-with-r304-sha.txt` / `off-byte-audit.txt`

## 5. 诚实登记（未达成项 / 降级取舍 / 现场边界）

1. **4 个 `99.52%` 跃升 app 并非 app 画布收敛（`archive_view` / `dashboard_round` / `plasma` / `skycombat`）：**
   - 四者在 r287 为 `0.00%–0.06% (u=37/1..7)`，本轮全部跃升为 `99.52% (u=37/30, mae=0.03)`。串口实证显示：**这是 r291 为 ON 补齐 `<home>` 过渡快照后，双方均停留在 `<home>` 画面所致**，而非 app 自身画布渲染收敛。
   - `archive_view` 在 OFF 与 ON 均触发既有 `Core 1 panic` 并重启回 `<home>`；`plasma`（及同特征 `dashboard_round` / `skycombat`）在 OFF 与 ON 均触发 `ui queue high-water: dropped 64 stale canvas draws; backpressure active` 且未完成 `transition: revealed`。
2. **`ble_uart` 并发 WiFi+BLE 未真正打开广播：**
   - r304 的修复消除了 Core 0 死锁、恢复了 `ble_uart` 与 OFF 一致的优雅降级（`LUME_BLE_ERR_DRIVER = -2`）与 UI 渲染（97.43%）。要在 ON 下同时运行 WiFi 与 BLE，仍需后续单独轮次把 NimBLE 内存池迁至 PSRAM（`CONFIG_BT_NIMBLE_MEM_ALLOC_MODE_EXTERNAL`）或缩减内部 SRAM 占用（本轮红线不改 `sdkconfig`）。
3. **OFF 二进制对比中的并行 `r305` 干扰说明：**
   - 与本轮并行运行的 r305 代理在共享工作区修改了 `firmware/components/lume-engine/prelude/prelude.js`（`+544 B` `.rodata`，已在偏移 `259,674` 逐字节核验为 `tickMs: 20 /* r305: ...`）。扣除该并行未提交改动后，r304 自身对 OFF 固件的 `.text`/`.rodata`/`.data`/`.bss` 增量均为 **0 B**。同时，对 `artifacts/r290/off-baseline.bin`（3,052,304 B）的既有历史漂移（+608 B）沿用 r303 口径，不在此重置基线。
4. **已知语义缺口未修、真机验收未做、未删 LVGL：**
   - parent-overflow clipping（`keyboard_demo`/`wordle`）、border stroke、静态 opacity、button drop shadow、圆角 feathering、RGB565 AA rounding 均按指令留后续轮；所有指标仅来自 `esp32sim` 与宿主单测，无物理硬件板验收；未物理删除 LVGL/OFF 后端，未改任何 milestone checkbox。

## 6. 84-app 逐项对照表（r304 vs r287，完整数据见 `artifacts/r304/vs-r287.csv`）

| App | r287 exact% | r304 exact% | Delta | r287 MAE | r304 MAE | rc (OFF/ON) | unique (OFF/ON) | C0 speedup | 分类 |
|---|---:|---:|---:|---:|---:|---|---|---:|---|
| `abc123` | 77.07% | 99.25% | +22.18 pp | 56.88 | 0.04 | 0/0 | 35/34 | 1.60x | wire_op_closed_r297_r303 |
| `adc_meter` | 96.76% | 96.76% | +0.00 pp | 0.70 | 0.70 | 0/0 | 159/125 | 1.55x | pass_ge90 |
| `ai_chat` | 98.05% | 98.05% | +0.00 pp | 0.37 | 0.37 | 0/0 | 159/97 | 1.60x | pass_ge90 |
| `app_manager` | 99.57% | 99.57% | +0.00 pp | 0.15 | 0.15 | 0/0 | 54/33 | 1.65x | pass_ge90 |
| `archive_view` | 0.06% | 99.52% | +99.46 pp | 19.65 | 0.03 | 0/0 | 37/30 | 1.43x | preexisting_non_renderer_home_cover_parity |
| `async_demo` | 98.68% | 98.68% | +0.00 pp | 1.46 | 1.46 | 0/0 | 48/32 | 1.69x | pass_ge90 |
| `aurora_clock` | 31.37% | 31.37% | +0.00 pp | 6.63 | 6.63 | 1/1 | 1/25 | 1.57x | known_non_renderer_8s_eval_timeout_both |
| `ble_uart` | 97.43% | 97.43% | +0.00 pp | 0.25 | 0.25 | 0/0 | 137/74 | 1.60x | r304_regression_fixed_ble_sram_guard |
| `calculator` | 99.01% | 99.01% | +0.00 pp | 0.47 | 0.47 | 0/0 | 101/52 | 1.82x | pass_ge90 |
| `clock` | 99.56% | 99.59% | +0.03 pp | 0.20 | 0.16 | 0/0 | 187/174 | 1.34x | pass_ge90 |
| `clock_round` | 98.48% | 99.31% | +0.83 pp | 0.86 | 0.24 | 0/0 | 279/264 | 1.19x | pass_ge90 |
| `color_demo` | 99.36% | 99.36% | +0.00 pp | 0.07 | 0.07 | 0/0 | 843/842 | 1.53x | pass_ge90 |
| `compass` | 96.20% | 97.70% | +1.50 pp | 2.02 | 1.78 | 0/0 | 275/259 | 1.11x | pass_ge90 |
| `control_center` | 96.88% | 96.88% | +0.00 pp | 0.70 | 0.70 | 0/0 | 239/210 | 1.62x | pass_ge90 |
| `controls_demo` | 97.81% | 97.86% | +0.05 pp | 1.35 | 1.26 | 0/0 | 74/48 | 1.50x | pass_ge90 |
| `counter` | 98.37% | 98.37% | +0.00 pp | 0.46 | 0.46 | 0/0 | 136/83 | 1.62x | pass_ge90 |
| `crypto_check` | 94.71% | 94.71% | +0.00 pp | 1.03 | 1.03 | 0/0 | 141/90 | 1.67x | pass_ge90 |
| `dashboard` | 97.22% | 97.22% | +0.00 pp | 0.69 | 0.69 | 0/0 | 134/107 | 1.74x | pass_ge90 |
| `dashboard_round` | 0.06% | 99.52% | +99.46 pp | 19.65 | 0.03 | 0/0 | 37/30 | 0.98x | preexisting_non_renderer_home_cover_parity |
| `device_monitor` | 97.81% | 97.59% | -0.22 pp | 0.18 | 0.37 | 0/0 | 81/67 | 1.57x | pass_ge90 |
| `files` | 96.26% | 96.62% | +0.36 pp | 1.00 | 0.85 | 0/0 | 167/83 | 1.71x | pass_ge90 |
| `fishtank` | 97.25% | 97.27% | +0.02 pp | 1.02 | 1.27 | 0/0 | 498/527 | 1.08x | pass_ge90 |
| `fitness` | 98.95% | 98.95% | +0.00 pp | 0.05 | 0.05 | 0/0 | 325/338 | 1.09x | pass_ge90 |
| `flapdot` | 99.57% | 99.56% | -0.01 pp | 0.10 | 0.12 | 0/0 | 74/75 | 1.54x | pass_ge90 |
| `fluid_sph` | 98.78% | 96.78% | -2.00 pp | 0.36 | 2.44 | 0/0 | 276/243 | 1.40x | pass_ge90_anim_phase_shift |
| `frogger` | 93.20% | 98.11% | +4.91 pp | 4.99 | 1.09 | 0/0 | 58/58 | 1.27x | pass_ge90 |
| `game_of_life` | 90.56% | 98.39% | +7.83 pp | 2.75 | 0.97 | 0/0 | 109/95 | 1.16x | pass_ge90 |
| `games_2048` | 86.59% | 86.59% | +0.00 pp | 23.58 | 23.80 | 0/0 | 69/62 | 1.67x | known_non_renderer_rng_tiles |
| `games_breakout` | 99.15% | 99.15% | +0.00 pp | 0.54 | 0.54 | 0/0 | 58/51 | 1.28x | pass_ge90 |
| `games_snake` | 99.42% | 99.42% | +0.00 pp | 0.31 | 0.31 | 0/0 | 45/47 | 1.53x | pass_ge90 |
| `games_tetris` | 97.87% | 97.73% | -0.14 pp | 1.50 | 1.65 | 0/0 | 66/63 | 1.49x | pass_ge90 |
| `gestures` | 97.51% | 97.51% | +0.00 pp | 1.23 | 1.23 | 0/0 | 48/33 | 1.62x | pass_ge90 |
| `golf` | 99.23% | 99.23% | +0.00 pp | 0.49 | 0.49 | 0/0 | 94/93 | 1.64x | pass_ge90 |
| `gravity_ball` | 100.00% | 100.00% | +0.00 pp | 0.00 | 0.00 | 0/0 | 2/2 | 1.66x | pass_ge90 |
| `heart_curve` | 98.78% | 98.78% | +0.00 pp | 0.28 | 0.28 | 0/0 | 177/151 | 1.65x | pass_ge90 |
| `hr_monitor` | 97.87% | 97.87% | +0.00 pp | 0.73 | 0.73 | 0/0 | 191/153 | 1.57x | pass_ge90 |
| `image_gallery` | 96.47% | 96.47% | +0.00 pp | 0.74 | 0.74 | 0/0 | 142/94 | 1.72x | pass_ge90 |
| `img_view` | 96.89% | 97.87% | +0.98 pp | 1.55 | 0.48 | 0/0 | 170/116 | 1.63x | pass_ge90 |
| `imu_poll` | 98.43% | 98.43% | +0.00 pp | 0.42 | 0.42 | 0/0 | 121/82 | 1.60x | pass_ge90 |
| `invaders` | 95.76% | 93.95% | -1.81 pp | 3.54 | 5.23 | 0/0 | 49/49 | 1.16x | pass_ge90_anim_phase_shift |
| `ipod_music` | 92.12% | 92.12% | +0.00 pp | 3.08 | 3.08 | 0/0 | 94/71 | 1.60x | pass_ge90 |
| `keyboard_demo` | 81.32% | 81.32% | +0.00 pp | 4.29 | 4.29 | 0/0 | 59/37 | 1.59x | known_semantic_gap_parent_overflow_clip |
| `launcher` | 99.04% | 99.04% | +0.00 pp | 0.17 | 0.17 | 0/0 | 215/189 | 1.62x | pass_ge90 |
| `launcher_grid` | 97.50% | 97.50% | +0.00 pp | 0.50 | 0.50 | 0/0 | 396/371 | 1.61x | pass_ge90 |
| `lcd_dual` | 87.84% | 98.45% | +10.61 pp | 2.84 | 0.57 | 0/0 | 122/124 | 1.17x | wire_op_closed_r297_r303 |
| `luna` | 66.63% | 99.50% | +32.87 pp | 36.78 | 0.02 | 0/0 | 480/473 | 1.50x | wire_op_closed_r297_r303 |
| `mario` | 99.25% | 99.25% | +0.00 pp | 0.43 | 0.43 | 0/0 | 62/48 | 1.20x | pass_ge90 |
| `memory` | 99.35% | 99.35% | +0.00 pp | 0.17 | 0.17 | 0/0 | 78/64 | 1.55x | pass_ge90 |
| `minesweeper` | 42.95% | 99.20% | +56.25 pp | 29.66 | 0.09 | 0/0 | 77/66 | 1.52x | wire_op_closed_r297_r303 |
| `minigolf` | 97.51% | 98.24% | +0.73 pp | 1.53 | 0.75 | 0/0 | 130/112 | 1.56x | pass_ge90 |
| `mochi` | 99.38% | 99.39% | +0.01 pp | 0.25 | 0.26 | 0/0 | 68/58 | 1.35x | pass_ge90 |
| `music_player` | 98.44% | 98.44% | +0.00 pp | 0.37 | 0.37 | 0/0 | 457/446 | 1.79x | pass_ge90 |
| `net_check` | 99.91% | 99.50% | -0.41 pp | 0.00 | 0.78 | 0/0 | 16/16 | 1.64x | pass_ge90 |
| `nettest_open` | 99.77% | 99.52% | -0.25 pp | 0.01 | 0.66 | 0/0 | 16/16 | 1.67x | pass_ge90 |
| `particles` | 95.36% | 94.98% | -0.38 pp | 5.07 | 5.19 | 0/0 | 80/66 | 1.32x | pass_ge90 |
| `pet` | 98.38% | 98.69% | +0.31 pp | 0.89 | 0.23 | 0/0 | 90/78 | 1.42x | pass_ge90 |
| `piano` | 97.83% | 97.83% | +0.00 pp | 1.32 | 1.32 | 0/0 | 83/62 | 1.62x | pass_ge90 |
| `plasma` | 0.05% | 99.52% | +99.47 pp | 18.88 | 0.03 | 0/0 | 37/30 | 0.99x | preexisting_non_renderer_home_cover_parity |
| `power_demo` | 98.18% | 97.51% | -0.67 pp | 0.44 | 1.30 | 0/0 | 104/74 | 1.71x | pass_ge90 |
| `raycast` | 8.40% | 99.23% | +90.83 pp | 28.86 | 0.03 | 0/0 | 100/98 | 1.20x | wire_op_closed_r297_r303 |
| `scroller` | 25.37% | 94.90% | +69.53 pp | 123.14 | 2.28 | 0/0 | 91/76 | 0.92x | wire_op_closed_r297_r303 |
| `settings` | 97.23% | 97.93% | +0.70 pp | 0.44 | 0.23 | 1/1 | 139/124 | 1.88x | known_non_renderer_8s_eval_timeout_both_ge90 |
| `shell_demo` | 98.04% | 98.04% | +0.00 pp | 0.79 | 0.79 | 0/0 | 170/94 | 1.68x | pass_ge90 |
| `simon` | 99.62% | 99.62% | +0.00 pp | 0.01 | 0.01 | 0/0 | 66/66 | 1.57x | pass_ge90 |
| `skycombat` | 0.00% | 99.52% | +99.52 pp | 18.51 | 0.03 | 0/0 | 37/30 | 0.99x | preexisting_non_renderer_home_cover_parity |
| `skyfire` | 97.79% | 97.84% | +0.05 pp | 2.16 | 2.11 | 0/0 | 93/94 | 1.30x | pass_ge90 |
| `sokoban` | 80.84% | 98.31% | +17.47 pp | 13.10 | 0.59 | 0/0 | 83/71 | 1.57x | wire_op_closed_r297_r303 |
| `sparkline_demo` | 97.14% | 98.33% | +1.19 pp | 1.61 | 0.26 | 0/0 | 371/349 | 1.38x | pass_ge90 |
| `spectrum` | 99.30% | 99.30% | +0.00 pp | 0.03 | 0.03 | 0/0 | 46/48 | 1.65x | pass_ge90 |
| `spectrum_music` | 98.40% | 98.35% | -0.05 pp | 0.33 | 0.35 | 0/0 | 140/126 | 1.20x | pass_ge90 |
| `speedometer` | 97.88% | 97.97% | +0.09 pp | 1.40 | 1.13 | 0/0 | 230/311 | 1.89x | pass_ge90 |
| `storybook` | 96.79% | 96.79% | +0.00 pp | 1.96 | 1.96 | 0/0 | 138/62 | 1.65x | pass_ge90 |
| `svg_icon` | 97.75% | 100.00% | +2.25 pp | 1.35 | 0.00 | 0/0 | 10/10 | 1.59x | pass_ge90 |
| `timer_kit` | 99.03% | 99.32% | +0.29 pp | 0.15 | 0.06 | 0/0 | 208/200 | 1.35x | pass_ge90 |
| `typewriter` | 98.97% | 98.87% | -0.10 pp | 0.08 | 0.24 | 0/0 | 43/46 | 1.35x | pass_ge90 |
| `typewriter_min` | 99.47% | 99.47% | +0.00 pp | 0.03 | 0.03 | 0/0 | 16/16 | 1.44x | pass_ge90 |
| `vec_demo` | 99.52% | 99.54% | +0.02 pp | 0.31 | 0.29 | 0/0 | 37/33 | 1.39x | pass_ge90 |
| `voice_assistant` | 98.79% | 98.80% | +0.01 pp | 0.55 | 0.53 | 0/0 | 90/58 | 1.47x | pass_ge90 |
| `watchface` | 99.46% | 99.46% | +0.00 pp | 0.07 | 0.07 | 0/0 | 54/54 | 1.19x | pass_ge90 |
| `weather` | 96.93% | 96.94% | +0.01 pp | 0.65 | 0.61 | 0/0 | 230/213 | 1.48x | pass_ge90 |
| `web_config` | 99.30% | 99.30% | +0.00 pp | 0.03 | 0.03 | 0/0 | 31/31 | 1.64x | pass_ge90 |
| `wordle` | 82.99% | 82.99% | +0.00 pp | 2.96 | 2.96 | 0/0 | 95/62 | 1.68x | known_semantic_gap_parent_overflow_clip |
| `wordring` | 98.98% | 98.98% | +0.00 pp | 0.37 | 0.37 | 0/0 | 96/81 | 1.58x | pass_ge90 |
| `ws_echo` | 98.03% | 97.49% | -0.54 pp | 1.36 | 2.20 | 0/0 | 61/46 | 1.66x | pass_ge90 |
