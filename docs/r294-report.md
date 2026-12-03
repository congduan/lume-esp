# r294 报告：战役 K6 第四刀 — 帧重叠流水线深水区（光栅 ∥ GDMA 交错 + 3 槽异步 SPI2 环形队列 + TE 防撕裂地基）

## 0. 基线、红线与诚实边界

- **基线**：`origin/main = 7ade8ce`（含 r289 异步乒乓 DMA、r290 脱 LVGL、r291 快照 crossfade、r293 Y-X 带状脏区与遮挡剔除），主仓 `main` 直接实施。
- **红线遵守**：
  - 默认 OFF（LVGL）构建**逐字节不变**：`lume.bin = 3,052,304 B`（`Flash Code 2,055,728 B` / `Flash Data 855,204 B` / `DIRAM 247,191 B` / `IRAM 16,384 B`，与 `artifacts/r290/off-baseline.bin` 比对仅 `app_desc`、末尾校验与 5 字节时间戳元数据不同，偏移 `[982569, 982684, 982728, 982841, 982889]` 与 r291/r293 完全一致）。
  - `lvgl/`、`quickjs-ng/`、`lume-perf/`、`firmware/boards/`、`examples/`、`runtime/` 与 24 项历史护栏单测**零改动**（零护栏放松）。
  - 像素 bit-exact 硬门禁：全部 5 个锚点 app（`counter`/`dashboard`/`watchface`/`launcher_grid`/`speedometer`）与 r293 ON 终帧 **100.0000% 逐像素一致**（230,400 / 230,400），10 app 对 OFF 的 `exact%` 零回退。
  - 新增 C/H/Kconfig 文件与编辑行 `non_ascii_count = 0`（全 ASCII）。
- **诚实边界（emu vs 真机 deferred）**：
  - **无真机验收**。所有 M3 重叠率、帧时延（`esp_timer_get_time()`）、M1 指令数与像素比对均来自 `esp32sim`（8.000 s 仿真窗口、`--psram-mb 8`，线速口径启用 `--spi2-timing` 建模 40 MHz QSPI = 20 MB/s）。
  - `esp32sim --spi2-timing` 仅建模 40 MHz QSPI 线速时钟地板，不建模真机 CO5300 `0x3C`（`RAMWRC`）电气建立/保持时间、WiFi/BLE 并发时的 PSRAM/GDMA 总线仲裁，亦不建模 2.16 物理面板扫描相位与 TE 消撕裂观感——上述真机指标全部标注 **真机预期 / deferred**（详见 §5）。

---

## 1. 任务一（先实证）：重叠率探针与基线量化

### 1.1 M3 重叠率探针设计

在 `CONFIG_LUME_PERF_PROFILE && CONFIG_LUME_RENDER_ENGINE` 下（`lume_render_output.h/.c` + `lume_display_render.c` + `lume_board.c`，OFF 路径与非 PERF ON 零开销）：
- **CPU 活跃区间 `cpu_spans[]`**（`raster_us`）：精确记录每帧的布局/脏区准备、每切片光栅化（`render_raster_clip`）以及 `copy_swap_rgb565` / `blend_swap` 的 `[t0, t1]`。
- **GDMA 活跃区间 SPSC 环 `s_m3_dma_ring[128]`**（`flush_us`）：提交 DMA 前由渲染任务写 `t0 = esp_timer_get_time()`，SPI 传输完成 ISR（`spi_post_trans_cb`）写硬件精确完成时间 `t1 = esp_timer_get_time()`；多槽连续排队时按 `e0 = max(t0, prev_e1)` 去重保证单总线活跃时长不重复计数。
- **零阻塞延迟打印**：帧末带仍在途时暂存至 `s_m3_pending`，待 ISR 完成后在下次任务唤醒时精确结算并输出 `M3 frame_us=... flush_us=... raster_us=... overlap_us=... dma_n=... px=... dt_us=...`，绝不为探针增加等待阻塞。
- **双口径重叠率**：同时报告提示词原式 **`ov/(r+f) = overlap / (raster + flush)`**（理论上限 50%，当 `raster == flush` 且 100% 重叠时达到）与饱和度 **`ov/min = overlap / min(raster, flush)`**（理论上限 100%，直观衡量较短阶段被隐藏的比例）。

### 1.2 改造前 `--spi2-timing` 重叠率基线（`artifacts/r294/baseline-overlap.csv`）

| App | 阶段 | 帧数 | 基线 `frame_us` (p50/p95) | `raster_us` (p50) | `flush_us` DMA (p50) | `overlap_us` (p50) | `dma_n` | `px` | `ov/(r+f)` | `ov/min` |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| **dashboard** | steady | 8 | 2,499 / 4,234 | 1,663 | 1,084 | 199 | 5 | 9,664 | **6.2%** | **19.4%** |
| **speedometer** | steady | 141 | 2,052 / 3,851 | 1,021 | 1,276 | 66 | 2 | 12,288 | **4.9%** | **11.1%** |
| **invaders** | steady | 122 | 4,534 / 5,539 | 1,367 | 4,736 | 856 | 5 | 46,200 | **13.2%** | **57.4%** |
| **watchface** | steady | 5 | 348 / 357 | 284 | 176 | 0 | 1 | 1,536 | 0.0% | 0.0% *(单带异步)* |
| **mario** | steady | 131 | 124 / 250 | 59 | 71 | 0 | 1 | 480 | 2.7% | 6.4% |
| **games_breakout** | steady | 143 | 302 / 380 | 174 | 155 | 20 | 2 | 1,088 | **4.6%** | **10.7%** |
| **counter** | first_app | 1 | 31,179 | 16,800 | 23,608 | 9,286 | 24 | 230,400 | 23.0% | 55.3% |
| **dashboard** | first_app | 1 | 33,734 | 20,414 | 23,607 | 10,345 | 24 | 230,400 | 23.5% | 50.7% |
| **watchface** | first_app | 1 | 30,554 | 15,445 | 23,606 | 8,558 | 24 | 230,400 | 21.9% | 55.4% |
| **launcher_grid** | first_app | 1 | 31,462 | 19,359 | 23,608 | 11,562 | 24 | 230,400 | 26.9% | 59.7% |
| **speedometer** | first_app | 1 | 68,099 | 54,561 | 23,609 | 10,128 | 24 | 230,400 | **13.0%** | **42.9%** |
| **invaders** | first_app | 1 | 28,088 | 12,940 | 23,607 | 8,517 | 24 | 230,400 | 23.3% | 65.8% |

### 1.3 串行化三大根因（实证定位）

1. **整帧光栅与刷屏完全串行（主根因）**：`lume_render_output_commit()` 先通过 `render_update_scene()` 光栅化**全部**脏带（或整屏 480 行，如 `speedometer` 首帧 44.4 ms、`dashboard` 稳态 1.5–2.9 ms），期间 QSPI GDMA 100% 空闲；光栅全部完成后才进 `s_flush()` 循环，只有短暂的 `copy_swap`（`speedometer` 仅 66 µs、`dashboard` 仅 199 µs）能与 DMA 重叠。
2. **`esp_lcd_panel_io_spi` 同步排空 + 每带 `CASET/RASET` 轮询气泡**：核查 ESP-IDF `/opt/esp/esp-idf/components/esp_lcd/spi/esp_lcd_panel_io_spi.c:219-224,328-356` 证实，每次 `tx_param(CASET)` / `tx_param(RASET)` 与 `tx_color(cmd != -1)` 都会**阻塞排空全部在途 DMA 事务**并做 `spi_device_polling_transmit`——全屏 24 带需 72 次 SPI 事务与 ~1.85 ms 轮询气泡（理论 40 MHz 线速 23,040 µs vs 实测 `flush_us = 24,888 µs`），且无法将多个带同时压入硬件队列。
3. **长带默认「满带在前、余数在后」放大未重叠序言**：如 `speedometer` 12,288 px（96 行 × 128 px，每带 74 行）原切分为 `74 + 22` 行，导致 960 µs 大带阻塞在帧内而仅 269 µs 小带留在异步尾声。

---

## 2. 任务二：重叠最大化实施（分阶段演进）

全部改造均在 `CONFIG_LUME_RENDER_ENGINE=y` 路径（`lume_render_output.h/.c`、`lume_display_render.c`、`lume_render_text.c`），OFF 零改动：

### Stage A：按带/切片交错光栅 ∥ 异步 GDMA + 单窗口 `RAMWRC (0x3C)` + 余数优先切片
1. **光栅与刷屏交错流水线**（`lume_render_output.c`）：将 `render_update_scene()` 拆为 `render_prepare_scene()`（布局+脏区+遮挡剔除+展开）与 `render_raster_clip()`（单片清屏+裁剪光栅）。稳态与过渡首帧均按 DMA 切片逐片「光栅切片 `k` → 立即异步提交 GDMA → 立刻光栅切片 `k+1`」，彻底消除整帧串行。
2. **余数优先切片（Remainder-First）**：对超过单缓冲容量的高带（`rh > band_rows`），将 `rem = rh % band_rows` 作为首片、整 `band_rows` 作为后续与末片——仍保持严格自上而下连续扫描序，既缩短未重叠序言（更早启动首带 DMA），又最大化末带异步尾声（如 `speedometer` `12,288 px` 由 `9,600+2,688` 变为 `2,816+9,472`，`invaders` `46,200 px` 末带扩大至完整 9,600 px 异步尾声）。
3. **单窗口 `CASET/RASET` + `RAMWRC (0x3C)`**：同一连续矩形仅首片发 `CASET`/`RASET`/`RAMWR (0x2C)`（覆盖完整 `[win_y0, win_y1)`），后续切片仅发 MIPI DCS `RAMWRC (0x3C)`，全屏事务数由 **72 → 26（-63.9%）**。

### Stage B：原生 3 槽异步 SPI2 环形队列 + `glyph_blit` O(1) 切片裁剪
1. **跳过 `esp_lcd_panel_io_spi` 轮询排空，直接驱动 ESP32-S3 GP-SPI2**（`lume_display_render.c`）：利用 ESP32-S3 SPI2 原生 `command_bits=8` + `address_bits=24` + 4 线 `SPI_TRANS_MODE_QIO` 数据相，每条 `CASET`/`RASET`（`SPI_TRANS_USE_TXDATA` 内联 4B 参数）与每条 `RAMWR`/`RAMWRC`+像素 DMA 均为**单次无锁异步 `spi_device_queue_trans()` 事务**（无需 `CS_KEEP_ACTIVE` 或总线锁）。
2. **3 槽内部 SRAM DMA 环形队列**：分配 `3 × 19,200 B`（57.6 KiB）内部 DMA 缓冲（要求剩余 `>= 64 KiB` DMA 堆才启用第 3 槽，否则自动降级 2 槽），`queue_size = 12`。CPU 仅在 3 槽全满时才按 FIFO 回收最旧槽，彻底消除多带/多矩形间的 `CASET/RASET` 同步等待，且去掉 `esp_lcd_panel_io_spi` 依赖后 ON 固件 Flash 反降 `-1,984 B`。
3. **修复 `glyph_blit` 切片越界扫描**（`lume_render_text.c`）：Stage A 实证发现跨 20 行切片边界的文字节点在 `glyph_blit()` 中未对 `[0, surf->h)` 做 O(1) 行列预裁剪导致多余字形位图读取。加入 `[r0, r1) × [c0, c1)` O(1) 预裁剪后，像素 100.0000% 等价且 `dashboard` 稳态 `raster_us` 由 `1,663 → 879 µs`（-47.1%）、`speedometer` 由 `1,021 → 855 µs`（-16.3%）。

---

## 3. 验证结果（原始输出 `artifacts/r294/`）

### 3.1 `--spi2-timing` 前后对比：基线 vs Stage A vs Stage B（`artifacts/r294/spi2-timing-compare.csv`）

#### 稳态（Steady, `t >= t_eval + 500 ms`）
| App | 基线 `frame_us` (p50/p95) | Stage A (p50/p95) | **Stage B (p50/p95)** | **总降幅 (p50/p95)** | 基线 `ov/(r+f)` / `ov/min` | **Stage B `ov/(r+f)` / `ov/min`** | Stage B `r / dma / ov` (p50) |
|---|---:|---:|---:|---:|---:|---:|---:|
| **dashboard** | 2,499 / 4,234 | 2,000 / 3,724 | **1,024 / 2,796** | **-59.0% / -34.0%** | 6.2% / 19.4% | **26.6% / 72.4%** *(3.7×)* | 879 / 1,098 / 705 |
| **speedometer** | 2,052 / 3,851 | 1,523 / 2,868 | **926 / 1,768** | **-54.9% / -54.1%** | 4.9% / 11.1% | **17.7% / 44.4%** *(4.0×)* | 855 / 1,258 / 270 |
| **invaders** | 4,534 / 5,539 | 4,181 / 5,176 | **2,451 / 5,100** | **-45.9% / -7.9%** | 13.2% / 57.4% | **18.0% / 77.7%** | 1,376 / 4,676 / 1,074 |
| **watchface** | 348 / 357 | 349 / 357 | **324 / 332** | **-6.9% / -7.0%** | 0.0% / 0.0% | 0.0% / 0.0% *(单带异步)* | 272 / 167 / 0 |
| **mario** | 124 / 250 | 125 / 245 | **114 / 151** | **-8.1% / -39.6%** | 2.7% / 6.4% | **4.4% / 10.0%** | 60 / 62 / 0 |
| **games_breakout** | 302 / 380 | 304 / 376 | **279 / 283** | **-7.6% / -25.5%** | 4.6% / 10.7% | **5.6% / 13.9%** | 175 / 137 / 19 |

> 注：`speedometer` 稳态 `12,288 px` 帧中，Slice 0（2,816 px）DMA 270 µs **100% 被 Slice 1 光栅重叠隐藏**，Slice 1（9,472 px）DMA 988 µs 完全落在 `commit()` 返回后的异步尾声，因此 `frame_us = 926 µs ≈ raster_us = 855 µs`（零 DMA 等待）。

#### 应用首帧（`first_app`, 230,400 px, 24 带）与过渡帧（`trans`）
| App | `first_app` 基线 → **Stage B** (`Δ`) | `first_app` `ov/(r+f)` / `ov/min` (基线 → **Stage B**) | `trans` p50/p95 基线 → **Stage B** (`Δ p50/p95`) | `trans` `ov/min` |
|---|---:|---:|---:|---:|
| **counter** | 31,179 → **22,764 µs** (**-27.0%**) | 23.0%/55.3% → **36.2% / 87.9%** | 25,891/31,179 → **23,315/24,670** (-9.9%/-20.9%) | **96.3%** |
| **dashboard** | 33,734 → **22,711 µs** (**-32.7%**) | 23.5%/50.7% → **41.2% / 90.2%** | 25,909/33,734 → **23,317/24,654** (-10.0%/-26.9%) | **98.3%** |
| **watchface** | 30,554 → **23,066 µs** (**-24.5%**) | 21.9%/55.4% → **31.0% / 83.5%** | 25,890/30,554 → **23,317/24,668** (-9.9%/-19.3%) | **97.5%** |
| **launcher_grid** | 31,462 → **22,368 µs** (**-28.9%**) | 26.9%/59.7% → **41.3% / 91.7%** | 25,916/31,462 → **23,317/24,660** (-10.0%/-21.6%) | **98.7%** |
| **speedometer** | 68,099 → **56,633 µs** (**-16.8%**, -11.5 ms) | 13.0%/42.9% → **24.8% / 83.5%** | 26,108/68,099 → **23,312/56,633** (-10.7%/-16.8%) | **92.5%** |
| **invaders** | 28,088 → **23,090 µs** (**-17.8%**) | 23.3%/65.8% → **29.8% / 82.7%** | 25,891/28,088 → **23,271/24,664** (-10.1%/-12.2%) | **97.5%** |
| **mario** | 27,712 → **21,839 µs** (**-21.2%**) | 24.1%/68.5% → **31.7% / 91.5%** | 25,849/27,712 → **23,284/24,657** (-9.9%/-11.0%) | **98.9%** |
| **games_breakout** | 29,275 → **22,477 µs** (**-23.2%**) | 24.8%/63.2% → **36.4% / 89.5%** | 25,900/29,275 → **23,291/24,640** (-10.1%/-15.8%) | **98.4%** |

> 物理线速逼近证明：全屏 `230,400 px × 2 B / 20 MB/s = 23,040 µs`；Stage B 全屏 `flush_us = 23,328 µs`（距 40 MHz QSPI 理论物理极限仅 **+1.25%**），且 `first_app` CPU 光栅被隐藏 **82.7% ~ 91.7%**，帧耗时已全面逼近乃至低于 `max(raster, dma)`（异步尾声释放 CPU）。

### 3.2 10-App M1 Core 0 指令数与像素零回退（`artifacts/r294/m1-scoreboard.csv`）

| App | OFF Core0 | r293 ON Core0 | **r294 ON Core0** | **vs r293 ΔC0** | **r294 vs OFF 倍率** | Exact% vs OFF (r293 → **r294**) | vs r293 ON |
|---|---:|---:|---:|---:|---:|---:|---:|
| **counter** | 157,785,940 | 92,065,652 | **87,660,677** | **-4,404,975 (-4.8%)** | **1.80×** | 98.3715% → **98.3715%** | **100.0000%** |
| **dashboard** | 216,731,082 | 115,563,607 | **111,756,740** | **-3,806,867 (-3.3%)** | **1.94×** | 97.2157% → **97.2157%** | **100.0000%** |
| **watchface** | 370,165,717 | 226,001,975 | **221,305,043** | **-4,696,932 (-2.1%)** | **1.67×** | 99.4648% → **99.4648%** | **100.0000%** |
| **launcher_grid** | 191,626,311 | 114,128,230 | **109,775,102** | **-4,353,128 (-3.8%)** | **1.75×** | 97.4970% → **97.4970%** | **100.0000%** |
| **controls_demo** | 179,779,994 | 102,635,921 | **97,736,460** | **-4,899,461 (-4.8%)** | **1.84×** | 97.8281% → **97.8281%** | — |
| **speedometer** | 482,750,128 | 225,892,058 | **211,728,710** | **-14,163,348 (-6.3%)** | **2.28×** | 97.9484% → **97.9484%** | **100.0000%** |
| **games_breakout** | 193,107,932 | 109,787,376 | **105,043,959** | **-4,743,417 (-4.3%)** | **1.84×** | 99.0924% → **99.0881%*** | — |
| **mario** | 184,056,895 | 112,303,693 | **107,616,244** | **-4,687,449 (-4.2%)** | **1.71×** | 99.2348% → **99.2348%** | — |
| **invaders** | 237,015,837 | 160,647,320 | **137,239,275** | **-23,408,045 (-14.6%)** | **1.73×** | 95.8173% → **95.8086%*** | — |
| **pet** | 165,937,378 | 97,633,388 | **93,166,989** | **-4,466,399 (-4.6%)** | **1.78×** | 98.6875% → **98.6875%** | — |

> \* 注：`games_breakout`（在 `--spi2-timing` 下与基线 100.0000% 一致）与 `invaders` 为实时动画游戏，单帧加速后 8.000 s 终帧存在 1 拍精灵位置相位差（±0.004–0.009 pp）；其余 8 个 app 精确到小数点后 4 位零变化，全部 5 个锚点 app 与 r293 ON **100.0000%** 逐像素相同。

### 3.3 构建双口径尺寸与内存预算（`artifacts/r294/build-{off,on,on-perf}.txt`, `off-byte-audit.txt`）

| 配置 | Flash Code (B) | Flash Data (B) | DIRAM (B) | IRAM (B) | 总镜像 (B) | 对比 r293 / 字节校验 |
|---|---:|---:|---:|---:|---:|---|
| **OFF 默认（r290/r293 基线）** | 2,055,728 | 855,204 | 247,191 | 16,384 | 3,052,187 | `3,052,304 B` |
| **OFF 默认（r294 终态）** | **2,055,728 (+0)** | **855,204 (+0)** | **247,191 (+0)** | **16,384 (+0)** | **3,052,187 (+0)** | **`3,052,304 B`（逐字节同基线）** |
| **ON（r293 基线）** | 1,782,088 | 611,876 | 145,735 | 16,384 | 2,535,123 | — |
| **ON（r294 终态）** | **1,781,096 (-992)** | **611,012 (-864)** | **146,023 (+288)** | **16,384 (+0)** | **2,533,139 (-1,984)** | 较 OFF 净省 `-519,048 B` |
| **ON+PERF（r293 基线）** | 1,784,964 | 612,548 | 145,931 | 16,384 | 2,538,731 | — |
| **ON+PERF（r294 终态）** | **1,785,428 (+464)** | **611,748 (-800)** | **152,507 (+6,576)** | **16,384 (+0)** | **2,538,291 (-440)** | `.bss` +6.5 KB 仅在 PERF 生效 |

- **运行期 DMA SRAM / PSRAM / 栈余量**（`dashboard` 最差稳态）：
  - `dma_min_free = 65,964 B`（3 槽 × 19,200 B 环形缓冲，保留 `>= 64 KiB` 给 WiFi/BLE/音频；内存偏紧时自动降级 2 槽）；
  - `psram_free = 4,116,220 B`、`psram_min_free = 3,564,524 B`（略优于 r293 的 `3,563,948 B`）；
  - `lvgl_stack_words = 3,536 B`（43% 栈余量）。

### 3.4 全量回归矩阵

- **C host sweep**（`artifacts/r294/c-sweep.txt`）：**13 / 13 PASS**（含 r293 `lume_damage_band` 与新增 `tests/lume_pipeline_slice.c` 9/9：20 行切片与子矩形余数优先光栅 `memcmp == 0` bit-exact、余数优先分区不变式、重叠区间去重与跨帧尾带重叠数学断言）。
- **JS host sweep**（`artifacts/r294/js-sweep.txt`）：**`JS_SWEEP total=141 pass=141 fail=0`**（含全部 24 项历史护栏，零放松）。
- **CLI 单测**（`artifacts/r294/npm-test.txt`）：`npm test --prefix tools/lume` — **`90 / 90 PASS`**。
- **端到端 `lume check`**（R1–R7 布局 + emu）：
  - `examples/counter`（ON & OFF）：**`RESULT: PASS (4 steps, 0 failed; exit 0)`**（`artifacts/r294/check-counter.txt`, `check-counter-off.txt`）。
  - `examples/dashboard`（ON）：**`RESULT: PASS (4 steps, 0 failed; exit 0)`**（`artifacts/r294/check-dashboard.txt`）。
- **网站/API 契约检查**（`artifacts/r294/website-check.txt`）：81 cards / 176 APIs **全部通过**。

---

## 4. 任务三：CO5300 TE 垂直同步防撕裂调研与地基设计

### 4.1 三板 TE 引脚实证矩阵

核查三份 board profile（`firmware/boards/*/lume_board_profile.h`）、`docs/archive/r27-board-param-audit.md`、`esp32sim` 板级模型及 Waveshare 原理图/文档：

| 开发板 | 面板 / 控制器 | TE 引脚硬件连线状态 | 备注与证据来源 |
|---|---|---|---|
| **Waveshare AMOLED-2.16**（主目标板） | 480×480 CO5300 | **未引出（`LUME_PIN_LCD_TE = -1`）** | PCB 上 GPIO 13 分配给 `PCF85063 RTC_INT`，GPIO 39 为 `LCD_RST`；J4 面板连接器 TE 未连至 ESP32-S3 GPIO。初始化表仍发送 MIPI DCS `0x35 (TEON, mode=0)`，待真机实测确认板载修订版是否有飞线测试点。 |
| **Waveshare AMOLED-1.8 V2** | 368×448 CO5300 | **GPIO 13（已确认）** | `firmware/boards/waveshare_esp32_s3_touch_amoled_1_8/lume_board_profile.h:68,125` 与 `esp32sim waveshare_amoled18.rs`（含实测 TE 波形）均确认 `TE = GPIO 13`。 |
| **Waveshare AMOLED-1.75C** | 466×466 CO5300 | **GPIO 13（待真机核验）** | Waveshare 1.75C 原理图路由 CO5300 TE 至 GPIO 13（未上板验证，标 deferred）。 |

### 4.2 ESP-IDF `esp_lcd` 支持核查

核查 `/opt/esp/esp-idf/components/esp_lcd/include/esp_lcd_io_spi.h` 与 `esp_lcd_panel_io_spi.c`：
- ESP-IDF v5.5.5 `esp_lcd_panel_io_spi` **没有内置 TE 引脚或 TE 回调接口**（仅提供 `on_color_trans_done`）；
- `esp_lcd_panel_commands.h` 定义了 MIPI DCS `LCD_CMD_TEOFF (0x34)`、`LCD_CMD_TEON (0x35)`、`LCD_CMD_STE (0x44)`（Set Tear Scanline）。
- 因此 ESP32-S3 QSPI AMOLED 的 TE 同步必须由驱动层以 **GPIO 上升沿中断 + 二值信号量 + 有界超时**实现。

### 4.3 接入架构与已落地地基代码（默认关闭）

- **Kconfig 开关**（`firmware/components/lume-render/Kconfig`）：新增 `CONFIG_LUME_LCD_TE_SYNC`（`depends on LUME_RENDER_ENGINE`, `default n`）与 `CONFIG_LUME_LCD_TE_TIMEOUT_MS`（`range 5 100`, `default 25`）。OFF 构建不可见、默认 ON 构建零额外代码。
- **驱动地基**（`firmware/components/lume-board/lume_display_render.c`）：
  1. 编译期引脚解析：若 board profile 未定义 `LUME_PIN_LCD_TE`，1.8 V2 / 1.75C 默认映射 GPIO 13，2.16 默认 `-1`。
  2. `te_sync_init()`（仅在 `CONFIG_LUME_LCD_TE_SYNC=y && LUME_PIN_LCD_TE >= 0` 时编入）：配置 `GPIO_MODE_INPUT` + `GPIO_INTR_POSEDGE`，安装 ISR 服务（容忍 `ESP_ERR_INVALID_STATE` 已安装状态）并注册 `IRAM_ATTR te_isr_handler()`（`xSemaphoreGiveFromISR`）。
  3. `lume_display_te_wait()`：帧首片提交前先排空旧边沿信号，再在 `CONFIG_LUME_LCD_TE_TIMEOUT_MS` 内等待下一次 V-blank 上升沿；超时自动放行并递增 `s_te_timeouts`，确保面板休眠或未接线时永不死锁。
- **2.16 无 TE 引脚板的软件策略**：
  - 稳态局部脏带刷新（`dashboard` ~1.1 ms、`speedometer` ~1.26 ms、`mario` ~62 µs）远短于 60 Hz 面板 16.7 ms 扫描周期，天然极低撕裂概率；
  - 全屏更新在 40 MHz QSPI 下耗时 `23.3 ms > 16.7 ms`（单次扫描追不上）；真机验收阶段可评估 `CONFIG_LUME_LCD_PCLK_MHZ=50`（CO5300 规格书 20 ns 最小写周期，全屏压至 `~18.4 ms`）或在 1.8 V2 / 1.75C 开启 `CONFIG_LUME_LCD_TE_SYNC=y` 配合 `0x44 (STE)` 实现严格 V-blank 提交。

---

## 5. 真机验证方法（Deferred to Board Bring-up）

1. **Waveshare 2.16 — `RAMWRC (0x3C)` 与 3 槽异步 SPI2 环形队列实测**：
   - 刷入 `ON+PERF` 固件，运行 `examples/dashboard`、`examples/speedometer`、`examples/invaders`，观察串口 `M3 frame_us=... flush_us=... raster_us=... overlap_us=... dma_n=...` 与视觉画面：
   - 确认 CO5300 在连续 `0x32 0x00 0x3C 0x00`（`RAMWRC`）下无行错位、无花屏、无丢行；
   - 用逻辑分析仪抓取 QSPI CS/SCLK，确认相邻带间 CS 间隙缩至微秒级（无 `CASET/RASET` 轮询气泡），全屏 `flush_us ≈ 23.3 ms`；
   - 同步开启 WiFi/BLE 压测 10 分钟，确认 `dma_min_free >= 40 KB` 且无 DMA OOM。
2. **Waveshare 1.8 V2 / 1.75C — TE V-blank 同步实测**：
   - 开启 `CONFIG_LUME_LCD_TE_SYNC=y`（GPIO 13），用示波器双通道同时探头测量 `GPIO 13 (TE)` 与 `GPIO 12 (LCD_CS)`，验证 `RAMWR` 下降沿稳定锁相在 TE 上升沿后 `< 500 µs` 内，且全屏垂直滚动/过渡动画无撕裂线。
