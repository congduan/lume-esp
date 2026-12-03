# r289 K6 第二刀 — 现代渲染管线现代化（异步双缓冲 DMA 流水线 + 多矩形脏区 + 按需事件调度）

## 0. 基线、纪律与诚实边界

- **基线**：`origin/main = c8edb4a`（开工前 `git fetch origin` 并 fast-forward 对齐），主仓 `main` 实施。
- **红线遵守**：默认 OFF（LVGL）构建**逐字节零改动**（`3,052,187 B`，Flash Code `2,055,728 B` / Flash Data `855,204 B` / DIRAM `247,191 B` / IRAM `16,384 B`）；`lvgl/` 组件本体零改动；未引入任何第三方库（仅用 ESP-IDF `esp_lcd_panel_io_spi` 既有 API）；未改 wire 协议 / ATTR/OP ID / `examples/` / `runtime/`。
- **诚实边界（emu vs 真机）**：
  - **无真机验收**。所有指令数、M3 帧时延（`esp_timer_get_time()` 仿真 µs）与像素 A/B 数据均来自 `esp32sim`（8.000 s 仿真窗口）和宿主测试。
  - **异步 DMA 线速重叠的仿真边界**：默认 `esp32sim`（`spi2_timing=false`）在下一个总线步进即完成 SPI2 DMA（零线速延迟），因此默认 `esp32sim` **仅能验证异步管线功能正确性、消除末带 `xSemaphoreTake` 与 r288 内部 SRAM OOM 缺陷，无法直接测出真实 QSPI 40 MHz 线速重叠收益**。为提供定量佐证，本刀额外启用 `esp32sim --spi2-timing`（建模 40 MHz QSPI 线速）实测 5 个动画 app 并单独列出，真机重叠收益与 CO5300 TE/局部刷新时序仍标记为 **真机预期（deferred）**，文末给出真机验收方法。

---

## 1. 先实证核对（动手前发现的三大架构真相）

1. **`esp_lcd_panel_io_spi.c` 异步 DMA 原生机制**：
   - `panel_io_spi_tx_color()`（`/opt/esp/esp-idf/components/esp_lcd/spi/esp_lcd_panel_io_spi.c:319-416`）在发送 `RAMWR` 后通过 `spi_device_queue_trans()` 异步入队即立即返回，硬件 GDMA 在后台推流，末块完成时由 SPI ISR 触发 `on_color_trans_done`（`flush_ready_cb`）。
   - `panel_io_spi_tx_param()`（`:208-262`）在发起下一条轮询命令（`CASET`/`RASET`）前，会自动循环调用 `spi_device_get_trans_result()` 回收在途事务（若上一带 DMA 在 CPU 工作期间早已结束，则零阻塞直接出队）。
   - 因此，只要提供 **2 份内部 DMA SRAM 缓冲**（`buf[0]` / `buf[1]` 乒乓切换），在发带 `N+1` 的 `CASET` 之前先由 CPU 向空闲缓冲 `buf[idx]` 做复制+字节交换，即可天然实现「CPU 准备带 `N+1` ∥ DMA 推送带 `N`」，且帧末带 `tx_color` 入队后直接返回（**零 `xSemaphoreTake` 阻塞**），帧 `N` 末带 DMA 与帧 `N+1` 的 JS/布局/光栅化完全重叠。
2. **重大实证发现 — r288 `m3-on` 的 605 µs 地板真相（内部 DMA SRAM OOM）**：
   - 核查 `artifacts/r288/m3-on/{speedometer,counter,mario}/serial.log` 发现：`lume_display_init()` 在 option-on 模式下仍为已停用的 LVGL 分配了 2×19,200 B = 38,400 B 内部 DMA SRAM（`buf1`/`buf2`），而 `lume_display_flush_rgb565_rect()` 又尝试额外分配第三块 38,400 B 的 `s_render_line_buf`。
   - 在 r288 `ON+PERF`（`CONFIG_LUME_PERF_PROFILE=y`）构建下，内部 DMA 连续块不足 38,400 B，导致 `s_render_line_buf` **每帧分配失败**，打印 `E lume-display: render flush DMA buffer/sem alloc failed` 后直接早退——**r288 的 `m3-on` 实测 `flush_us ≈ 605 µs` 实为串口打印 `ESP_LOGE` 的固定开销，并未实际向 CO5300 刷出像素**（而无 PERF 的 `emu-on` 侥幸分配成功，但白白浪费 38.4 KB 内部 DMA SRAM）。
   - **本刀根治**：在 `CONFIG_LUME_RENDER_ENGINE=y` 下直接复用 `lume_display_init()` 已分配的 `buf1` / `buf2` 作为乒乓 DMA 缓冲（`s_render_buf[0] = buf1`, `s_render_buf[1] = buf2`），零额外内部 SRAM 分配（净省 **38,400 B 内部 DMA SRAM**），彻底消除 OOM，全部 9 个 `m3-on` app `dma_oom = 0` 且 100% 正常刷屏。
3. **`lvgl_task` 200 Hz 空转轮询与重复 I2C 触控**：
   - r288 的 option-on 仍保留 `lume_ui_bridge.c` 的 `DRAIN_PERIOD_MS = 5`（200 Hz）LVGL 定时器，每次回调执行 `lume_ui_bridge_drain()` + `lume_render_output_tick()`（I2C 读 CST9220），同时 `lv_timer_handler()` 还驱动 LVGL 自带 33 ms `lv_indev` I2C 轮询——即使在静态页面（`counter`/`launcher_grid`）下也会产生 **230 次/秒冗余 I2C 与任务唤醒**。

---

## 2. 架构现代化实施摘要

### 任务一（主）：异步双缓冲 DMA 帧重叠流水线（`lume_display.c`）

- **复用乒乓双缓冲**：`s_render_buf[0/1]` 直接绑定 `lume_display_init()` 的两块内部 DMA SRAM 缓冲（默认 `2 × 20 行 × 480 × 2 = 2 × 19,200 B`），移除原 `s_render_line_buf` 与 `s_render_flush_done` 信号量。
- **单趟 32-bit 融合拷贝字节交换**：新增 `copy_swap_rgb565()`，利用 CO5300 2 像素对齐与 4 字节对齐条件，在单次 PSRAM→内部 DMA SRAM 拷贝中用寄存器位运算完成 RGB565 LE→BE 交换（省去 `lv_draw_sw_rgb565_swap` 的二次 SRAM 读写趟，脱离对 LVGL swap 辅助的依赖）。
- **零阻塞异步提交**：
  - 带 `k` 先将像素拷贝+交换到空闲缓冲 `s_render_buf[idx]`（由数学归纳法保证空闲：上一带 `k-1` 发 `CASET` 时已通过 `spi_device_get_trans_result()` 回收了更早使用该缓冲的事务），**与带 `k-1` 的 QSPI DMA 完全并行**；
  - 随后发 `CASET`/`RASET`（若上一带 DMA 已完成则零等待），最后 `esp_lcd_panel_io_tx_color()` 异步入队并翻转 `s_render_buf_idx ^= 1`，**完全移除 `xSemaphoreTake`**；
  - 帧末带入队后立即返回，帧 `N` 末带 DMA 与帧 `N+1` 的 JS/布局/光栅化及首带准备完全重叠；ISR `flush_ready_cb` 仅清除 `s_render_dma_inflight`，不再触碰 LVGL `s_disp`。

### 任务二：多矩形脏区列表 `lume_damage_t` + 精确 Arc 扫角包围盒剔除（`lume_render.h/.c`, `lume_render_output.c`, `tests/lume_render.c`）

- **8 槽多矩形脏区列表（Chromium 同款降级策略）**：
  - 在 `lume-render` 新增 `lume_damage_t`（`LUME_DAMAGE_MAX_RECTS = 8`）及 `lume_damage_{reset,add,union,align2,intersects,bounds}`；
  - `lume_damage_add()` 执行包含吸收与「空角浪费 `waste <= 256 px`」合并策略：自动合并相邻/小位移重叠矩形（如 `oldBall + ball`），同时保留 L 形交叠（如 `speedometer` 前后两帧旋转指针仅在中心轴交叠，不膨胀出空角撞上外圈 3 个 320px Arc）；超过 8 槽时退化为单包围盒（Chromium `DamageTracker` 同款降级）；
  - `lume_draw_list_t` 内同步记录逐 op `damage` 与向后兼容的 `dirty`，新增 `lume_render_execute_damage()`。
- **精确 Arc 扫角紧包围盒剔除（`arc_tight_bbox`）**：
  - 与 `lume_raster_arc()` 使用同一套 `lume_arc_sincos` / `lume_arc_has_angle` 极值公式做 O(1) 预剔除（半开区间 `[ax0, ax1) × [ay0, ay1)` 逐像素等价）。对 `speedometer` 底部 `tripKm`（`y=364..388`），3 个 Arc 在 `45°/135°` 的最低点为 `y ≤ 359`，连同内孔剔除（指针与 `speedShown` 均在 `r < 132 < r_in - 2 = 153`），**稳态下所有 3 个 320px Arc 全部 0 像素重光栅**。
- **逐矩形清屏+裁剪执行+切带刷屏（防 AA 重叠双混）**：
  - `lume_render_output.c` 将 `canvas_dirty[id]` 与 `s_pending_damage` 升级为 `lume_damage_t`（保留 `LUME_OP_CANVAS_INVALIDATE` 的多个分离局部矩形）；
  - 提交时 `expand(&frame_damage)` 一次展开，随后对每个对齐后的 damage rect 逐个「清屏 → `lume_render_execute_clipped`」，确保即使两个 damage rect 存在局部交叠也绝不会对 AA 边缘二次混合（像素 100% bit-exact）；最后逐 rect 调用异步 `s_flush()`（相邻 rect 间同样享受乒乓缓冲重叠）。

### 任务三：按需事件驱动调度（`lume_board.c`, `lume_ui_bridge.c`, `lume_render_output.h/.c`）

- 在 `CONFIG_LUME_RENDER_ENGINE=y` 路径移除 5 ms LVGL `drain_timer` 与 `lv_timer_handler()` 轮询：
  - `lume_ui_bridge_post()` 触发 `lume_lvgl_wake()`（`xTaskNotifyGive`）立即唤醒渲染任务，零 5 ms 轮询延迟；
  - `lume_render_output_next_wait_ms()` 空闲时返回 `UINT32_MAX`（零渲染定时器开销），若帧节拍窗内有 pending dirty 则返回精确剩余毫秒数；
  - CST9220 触控回落至与 LVGL 一致的 33 ms 轮询节拍（从 230 Hz 冗余 I2C 降至 30 Hz；待真机接通 `LUME_PIN_TOUCH_INT` 硬件中断后即可实现静态页面真 0 Hz 休眠）；
  - 顺手修复面板唤醒 `lume_render_take_redraw()` 在 option-on 路径调用 `lume_render_output_invalidate_all()` 触发全屏重绘。

---

## 3. 验证结果（原始输出 `artifacts/r289/`）

### 3.1 M3 帧时延对比表（OFF vs r288 ON vs r289 ON，`artifacts/r289/m3-latency.csv`）

> 注：r288 `m3-on` 因内部 DMA SRAM OOM 未执行 QSPI 刷屏（`flush_us ≈ 605 µs` 为 `ESP_LOGE` 耗时）；r289 `m3-on` 全量 **0 OOM** 且真实完成 CO5300 QSPI 刷屏。下表同时列全帧（`all`）与稳态（`steady`, `t >= t_eval + 500 ms`）两套口径。

#### 稳态（Steady, `t >= t_eval + 500 ms`）对比

| App | OFF (LVGL) p50 / p95 (µs) | r288 ON* p50 / p95 (µs) [`fl`] | **r289 ON p50 / p95 / max (µs)** | **r289 `flush_us` / `px` (p50)** | **r289 vs OFF (p50 / p95)** | **r289 vs r288 (p95)** |
|---|---:|---:|---:|---:|---:|---:|
| **speedometer** | 5,502 / 9,859 | 1,426 / 13,775 [607*] | **1,248 / 2,449 / 3,085** | 418 µs / 12,288 px | **-77.3% / -75.2%** | **-82.2%** *(13.78→2.45 ms)* |
| **mario** | 470 / 472 | 758 / 771 [605*] | **121 / 212 / 216** | **78 µs** / 480 px | **-74.3% / -55.1%** | **-72.5%** *(605 µs 地板消失)* |
| **games_breakout** | 624 / 626 | 839 / 1,052 [605*] | **267 / 269 / 2,073** | **156 µs** / 1,088 px | **-57.2% / -57.0%** | **-74.4%** *(605 µs 地板消失)* |
| **watchface** | 3,802 / 3,811 | 2,410 / 2,413 [606*] | **347 / 350 / 350** | **101 µs** / 1,536 px | **-90.9% / -90.8%** | **-85.5%** |
| **controls_demo** | 1,483 / 1,700 | 1,617 / 1,629 [604*] | **656 / 666 / 668** | **227 µs** / 7,040 px | **-55.8% / -60.8%** | **-59.1%** |
| **invaders** | 3,369 / 5,168 | 2,052 / 2,194 [607*] | **2,093 / 2,424 / 2,952** | 1,391 µs / 46,200 px | **-37.9% / -53.1%** | *(r288 未刷屏; r289 实刷 46K px)* |
| **dashboard** | 17,256 / 17,276 | 9,993 / 10,250 [605*] | **13,723 / 13,974 / 13,974** | 4,296 µs / 144,000 px | **-20.5% / -19.1%** | *(r288 未刷屏; r289 实刷 144K px)* |
| **counter** | *(静态 0 帧)* | *(静态 0 帧)* | *(静态 0 帧)* | 0 / 0 | 静态零提交 | 静态零提交 |
| **launcher_grid** | *(静态 0 帧)* | *(静态 0 帧)* | *(静态 0 帧)* | 0 / 0 | 静态零提交 | 静态零提交 |

#### 全帧（All frames, `t >= t_eval`）对比

| App | OFF 全帧 p50 / p95 (µs) | r288 ON* 全帧 p50 / p95 (µs) | **r289 ON 全帧 n / p50 / p95 / max (µs)** | **r289 全帧 p95 vs OFF** | DMA OOM |
|---|---:|---:|---:|---:|---:|
| **counter** | 54,666 / 54,675 | 7,669 / 7,669* | **1 / 14,871 / 14,871 / 14,871** | **-72.8%** | **0** |
| **dashboard** | 17,269 / 57,320 | 10,017 / 11,130* | **8 / 13,746 / 18,383 / 18,383** | **-67.9%** | **0** |
| **watchface** | 12,211 / 49,219 | 2,410 / 7,045* | **5 / 347 / 14,258 / 14,258** | **-71.0%** | **0** |
| **launcher_grid** | 78,746 / 78,746 | 7,695 / 7,695* | **1 / 15,165 / 15,165 / 15,165** | **-80.7%** | **0** |
| **controls_demo** | 1,490 / 51,991 | 1,616 / 1,845* | **30 / 655 / 667 / 11,369** | **-98.7%** | **0** |
| **speedometer** | 5,503 / 10,192 | 1,429 / 14,069* | **146 / 1,247 / 2,826 / 52,737** | **-72.3%** | **0** |
| **games_breakout** | 624 / 1,984 | 830 / 1,062* | **124 / 268 / 269 / 12,354** | **-86.4%** | **0** |
| **mario** | 470 / 473 | 757 / 771* | **94 / 121 / 212 / 11,488** | **-55.2%** | **0** |
| **invaders** | 3,393 / 50,539 | 2,052 / 2,203* | **67 / 2,093 / 2,424 / 12,775** | **-95.2%** | **0** |

> **关键亮点**：
> - `speedometer` 稳态 p95 由 **13.78 ms → 2.45 ms（-82.2%，全帧 p95 2.83 ms ≤ 3 ms 硬门禁）**；
> - `mario` / `games_breakout` 彻底消除 605 µs 地板，单帧总时延降至 **121 µs / 267 µs**（`flush_us` 仅 **78 µs / 156 µs**），稳态全面反超 LVGL **-55% ~ -74%**；
> - 全部 9 个 app 在全帧 p95（**-55.2% ~ -98.7%**）与稳态 p50/p95 上均**全面领先 LVGL**。

---

### 3.2 `esp32sim --spi2-timing` 40 MHz QSPI 线速建模佐证（`artifacts/r289/spi2-timing.csv`）

标准 `esp32sim`（`spi2_timing=false`）将 SPI2 DMA 瞬时完成，因此不能反映 40 MHz QSPI 线速下的 CPU/DMA 重叠。开启 `--spi2-timing`（按 `wire_source_cycles()` 建模真实 4 线 40 MHz = 20 MB/s 线速）实测结果如下：

| App | 标准 emu 稳态 p50 / p95 (`flush_us`) | **`--spi2-timing` 稳态 p50 / p95 (`flush_us`)** | 中位脏像素 `px` | 异步重叠机制观测 |
|---|---:|---:|---:|---|
| **mario** | 121 / 212 µs (78 µs) | **120 / 248 µs (76 µs)** | 480 px *(1 带, 48 µs 线速)* | **0 µs 阻塞增量**：单带 48 µs 线速传输完全在 `commit()` 返回后异步进行 |
| **games_breakout** | 267 / 269 µs (156 µs) | **347 / 348 µs (235 µs)** | 1,088 px *(2 rect)* | 末 rect 线速零阻塞；仅在 rect 1 发 `CASET` 时等 rect 0 剩余线速（`copy_swap` 已重叠） |
| **speedometer** | 1,248 / 2,449 µs (418 µs) | **2,149 / 4,242 µs (1,316 µs)** | 12,288 px *(2 带: 960+269 µs)* | `+898 µs < 1,229 µs` 总线速：带 1 的 `copy_swap` 与整个 269 µs 末带线速完全隐藏 |
| **invaders** | 2,093 / 2,424 µs (1,391 µs) | **4,937 / 9,780 µs (4,235 µs)** | 46,200 px *(~5 带)* | 带宽受 20 MB/s QSPI 线速主导，每带 `copy_swap` 与末带线速被流水线隐藏 |
| **dashboard** | 13,723 / 13,974 µs (4,296 µs) | **24,068 / 24,318 µs (14,641 µs)** | 144,000 px *(15 带)* | 144K px 理论线速 14.4 ms，实测 `flush_us` 14.64 ms（15 带的 CPU 拷贝交换几乎全部藏在 DMA 背后） |

> **真机验证方法（deferred）**：在 Waveshare ESP32-S3-Touch-AMOLED-2.16 上刷入 `ON+PERF` 固件，运行 `examples/speedometer` 与 `examples/mario` 并采集串口 `M3 frame_us=... flush_us=...` 及逻辑分析仪观测 QSPI CS/SCLK 波形——验证：(1) 单带 `mario` 帧中 `flush_us < 200 µs` 且 CS 在 `commit()` 返回后仍持续有效完成传输；(2) `speedometer` 多带帧中相邻 `RAMWR` 之间的间隔仅含 `CASET/RASET` 轮询而非 `copy_swap` CPU 耗时；(3) CO5300 局部窗口无撕裂、无错位。

---

### 3.3 M1 指令数与 10-App 像素零回退（`artifacts/r289/m1-scoreboard.csv`）

| App | OFF Core0 | r288 ON Core0 (倍率) | **r289 ON Core0 (倍率)** | **r289 Total 倍率** | Exact % (r288 → **r289**) | MAE |
|---|---:|---:|---:|---:|---:|---:|
| **counter** | 157,785,940 | 91,384,986 (1.73×) | **62,511,614 (2.52×)** | **1.79×** | 98.37% → **98.37%** | 0.46 |
| **dashboard** | 216,731,082 | 133,030,791 (1.63×) | **100,387,121 (2.16×)** | **1.57×** | 97.22% → **97.22%** | 0.69 |
| **watchface** | 370,165,717 | 215,738,362 (1.72×) | **190,411,914 (1.94×)** | **1.60×** | 99.46% → **99.46%** | 0.07 |
| **launcher_grid** | 191,626,311 | 108,717,381 (1.76×) | **76,731,632 (2.50×)** | **1.64×** | 97.50% → **97.50%** | 0.50 |
| *controls_demo* | 179,779,994 | 102,395,140 (1.76×) | **71,196,796 (2.53×)** | **1.67×** | 97.81% → **97.81%** | 1.35 |
| **speedometer** | 482,750,128 | 303,335,376 (1.59×) | **201,200,281 (2.40×)** | **1.98×** | 97.89% → **98.09%** | 0.95 |
| **games_breakout** | 193,107,932 | 114,580,065 (1.69×) | **76,013,494 (2.54×)** | **1.66×** | 99.18% → **99.18%** | 0.52 |
| **mario** | 184,056,895 | 112,893,237 (1.63×) | **80,015,006 (2.30×)** | **1.24×** | 99.25% → **99.25%** | 0.43 |
| **invaders** | 237,015,837 | 176,393,593 (1.34×) | **116,457,139 (2.04×)** | **1.28×** | 95.78% → **95.83%** | 3.47 |
| **pet** | 165,937,378 | 100,102,638 (1.66×) | **68,496,288 (2.42×)** | **1.61×** | 98.38% → **98.38%** | 0.89 |

- **M1 全面暴涨**：10/10 app Core 0 倍率全部跃升至 **1.94× ~ 2.54×**（较 r288 再降 **-11.7% ~ -34.0%** 指令数；静态 `counter` 从 91.4M 降至 62.5M，中断数从 25,377 降至 20,585）。
- **像素零回退**：10/10 app `exact% ≥ r288`（8 个完全相等，`speedometer` +0.20 pp，`invaders` +0.05 pp）。

---

### 3.4 构建双口径尺寸与全量回归

#### 固件尺寸（`artifacts/r289/build-{off,on,on-perf}.txt`）

| 配置 | Flash Code (B) | Flash Data (B) | DIRAM (B) | IRAM (B) | 总镜像 (B) |
|---|---:|---:|---:|---:|---:|
| **OFF 默认（r288 基线）** | 2,055,728 | 855,204 | 247,191 | 16,384 | 3,052,187 |
| **OFF 默认（r289 终态）** | **2,055,728 (+0)** | **855,204 (+0)** | **247,191 (+0)** | **16,384 (+0)** | **3,052,187 (+0)** |
| **ON `sdkconfig.on`（r288）** | 2,065,080 | 900,372 | 212,151 | 16,384 | 3,106,379 |
| **ON `sdkconfig.on`（r289）** | **2,066,100 (+1,020)** | **900,228 (-144)** | **212,463 (+312; -34,728 vs OFF)** | **16,384 (+0)** | **3,107,567 (+1,188)** |
| **ON+PERF `sdkconfig.on-perf`（r289）** | 2,069,420 | 900,836 | 212,699 | 16,384 | 3,111,555 |

> 运行时内部 DMA SRAM 净省 **38,400 B**（复用 `buf1`/`buf2`，不再分配第三块 `s_render_line_buf`）；PSRAM pool 由 602,244 B 增至 620,676 B（+18.4 KB PSRAM，剩余 4.76 MB 可用）。

#### 回归矩阵

- **C host sweep（`artifacts/r289/c-sweep.txt`）**：**10 / 10 PASS**（含新增 `lume_damage_t` 合并/L 形非合并/8 槽超限降级/2px 对齐单测 + `speedometer` 4-rect 复现场景断言：`0/3 arcs rasterized`，host 微基准 `0.1533 ms → 0.0101 ms`，**15.3× 加速**）。
- **JS host sweep（`artifacts/r289/js-npm-lume-check.txt`）**：**`JS_SWEEP total=140 fail=0`**。
- **CLI 单测（`artifacts/r289/js-npm-lume-check.txt`）**：`npm test --prefix tools/lume` — **`# tests 90 / # pass 90 / # fail 0`**。
- **端到端 `lume check`（emu + R1–R7）**：
  - `node tools/lume/lume.js check examples/counter` → **`RESULT: PASS (4 steps, 0 failed; exit 0)`**
  - `node tools/lume/lume.js check examples/dashboard` → **`RESULT: PASS (4 steps, 0 failed; exit 0)`**

---

## 4. 剩余渲染管线现代化清单（对标 Skia / Chromium / Wayland）

1. **硬件 Touch INT 中断驱动真 0 Hz 静态休眠（战役 Q 功耗关键）**：当前 `lvgl_task` 静态页已零渲染唤醒，但仍以 33 ms 轮询 CST9220 I2C（受限于 `esp32sim` 未建模 INT 引脚时序）。真机 bring-up 接入 `LUME_PIN_TOUCH_INT` 下降沿 GPIO 中断唤醒后，静态页可由 30 Hz 轮询降至 **真 0 Hz `portMAX_DELAY` 休眠**（配合 Light Sleep）。
2. **PSRAM 直接 DMA（`psram_dma_direct` / EDMA）或大块连续带合并**：当前 QSPI 带宽受 2×19,200 B 内部 SRAM 带大小制约（每 20 行切一次 `CASET/RASET` 轮询同步点）；ESP32-S3 支持 `SPI_TRANS_DMA_USE_PSRAM`（若预先维护大端或双份字节序/EDMA 搬运），可进一步减少多带同步气泡。
3. **CO5300 TE（Tearing Effect）硬件垂直同步**：现代合成器均以面板 VSync/TE 信号驱动 FrameScheduler；当前按 `CONFIG_LUME_REFRESH_PERIOD_MS=33` 软节拍限频，真机 bring-up 可接入 TE 中断避免全屏/大区域更新撕裂。
4. **精确非重叠扫描线区域（`SkRegion` / Y-X banded rects）**：当前 8 槽 `lume_damage_t` 允许局部微交叠并通过逐 rect 清屏保证像素等价；升级为 Y-X banded 非重叠分割后，可彻底消除重叠区域（如指针轴心 24×24）的重复光栅与重复 QSPI 传输。
5. **指令级空间分桶与静态图层缓存（Skia `SkPicture` / Chromium Layer Cache）**：对高频静态复杂背景（如 `dashboard` 整屏卡片与静态文本、`watchface` 表盘），缓存已光栅化子图层或将大列表按带分桶，可把 `dashboard` 144K px 稳态刷新压至与局部脏区同级。
6. **文字字形预合成与 Span-SIMD 矢量光栅**：结合 ESP32-S3 PIE/SIMD 指令加速 `lume_raster_fill_span`、RGB565 alpha 混合与 `copy_swap_rgb565`。
