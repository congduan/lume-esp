# r291 报告：自研渲染引擎原生快照 Crossfade（60 FPS 过渡就绪）

> 证据口径：`origin/main` 基线 `6117bf4`；Linux ESP-IDF v5.5.5、Waveshare
> ESP32-S3-Touch-AMOLED-2.16 配置；所有帧序列、M3 时延、PSRAM/DMA 遥测均来自
> `esp32sim`（`--psram-mb 8`）与 host 单测。**无真机验收**——AMOLED 实际观感、
> RGB565 色带主观体验、真实 QSPI DMA 时序、触摸吞掉手感与真机 PSRAM 峰值均
> deferred to board bring-up。

## 1. 背景与机制摘要

r290 后 ON 固件（`CONFIG_LUME_RENDER_ENGINE=y`）已完全脱离 LVGL 链接，但
`lume_ui_bridge_render.c` 的 `lume_ui_bridge_set_transition_sink` 仍为空实现、
`lume_render_output.c` 未处理 `LUME_OP_TRANSITION_COVER`，导致 ON 下每次 app
切换都触发 `transition: cover wait timed out, proceeding`（白等 350 ms 超时且无过渡）。

本轮按 r252 预留协议在自研渲染管线内原生实现**旧屏快照 crossfade**，OFF/LVGL 路径
**零改动**：

1. **快照捕获（`lume_render_output.c`）**：收到 `LUME_OP_TRANSITION_COVER` 时，按次从
   PSRAM 申请单块连续缓冲 `480×480×2 = 460,800 B`（`s_snap_buf`），用 `memcpy` 复制当前
   front buffer（`s_pool->frame`）可见内容，进入 `LUME_TRANS_HOLD_SNAP` 并**立即**回调
   `s_transition_sink()` 发出 `LUME_EVT_TRANSITION_COVERED`（复用 r46/r252 Queue B 握手）。
   由于旧屏画面本就驻留在面板上，无需先淡入黑幕，引擎可立即 teardown 并启动新 app
   （相比 r290 消除 350 ms 超时等待，相比黑幕路径省去 ~200 ms 淡入等待）；`HOLD_SNAP`
   期间暂缓提交新 app 半成品帧，彻底消除切换空白期。
2. **Band-Pipelined 零二次写入混合（`lume_render.c` + `lume_display_render.c`）**：
   - `LUME_OP_FIRSTFRAME` 到达（或 500 ms 兜底到期）后进入 `LUME_TRANS_REVEAL`，新 app
     场景一次性光栅化到 `s_pool->frame`（后续 200 ms 过渡帧仅在有新脏区时增量更新
     `s_pool->frame`，静态新 app 零重复光栅化）。
   - `lume_display_flush_rgb565_blend()` 复用 K6 双缓冲内部 SRAM DMA 通道，在每个 20 行
     band 拷贝时通过 `lume_render_blend_swap_rgb565()` 直接边混合边字节交换写入 DMA 缓冲，
     **不污染 `s_pool->frame`、不分配第二块 450 KB PSRAM 缓冲、零额外 PSRAM 写流量**。
   - 混合精度与 K1 `lume_raster_blend()` **逐位一致**（RGB565 alpha/256 四舍五入
     `(src*a + dst*(256-a) + 128) >> 8`），并采用 32-bit 水平相邻像素对缓存（无损、
     100% bit-exact）将 Xtensa 单帧混合指令从 8.8 M 压至 ~2.5 M（`~10.5–13.5 ms/帧`）。
   - 淡出完成（`alpha -> 0`）后以标准未混合 `s_flush()` 提交一次干净全帧并释放 `s_snap_buf`，
     稳态渲染与 r290 **100% bit-exact**。
3. **60 FPS 过渡节拍（任务二）**：在 `firmware/components/lume-render/Kconfig` 新增
   `CONFIG_LUME_RENDER_TRANSITION_PERIOD_MS`（`depends on LUME_RENDER_ENGINE &&
   !LUME_APP_TRANSITION_DISABLE`，range 8..33，default **16 ms**）。过渡动画期内
   `lume_render_output_next_wait_ms()` 按 16 ms 节拍强制唤醒提交（不受按需渲染「无脏区
   跳过」影响），200 ms 窗口内稳定输出 **12–13 帧混合帧 + 1 帧干净终帧（~62.5 FPS）**。
4. **触摸吞掉与降级链**：
   - `lume_render_output_tick()` 在 `lume_trans_is_active(&s_trans)` 期间重置指针状态并直接
     返回，吞掉全部触摸事件。
   - 快照分配失败、无有效帧或 `LUME_SNAPSHOT_FORCE_FAIL=1` 时打印 `ESP_LOGW` 并自动回退
     至黑幕淡入（0→256）→ `COVERED` → `HOLD_BLACK` → 黑幕淡出（256→0）路径。
   - `CONFIG_LUME_APP_TRANSITION_DISABLE=y` 关断门完整隔离全部过渡代码。

## 2. 过渡期帧序列证据（Snapshot vs Black Fallback）

在 `esp32sim` 中对 `<home> -> counter` 切换逐时间戳抓取真实 CO5300 QSPI 面板 PNG
（原始文件与分析脚本输出见 `artifacts/r291/trans-seq/`）：

### 2.1 原生快照 Crossfade（`artifacts/r291/trans-seq/snapshot-analysis.txt`）

| 仿真时间 `t_s` | 阶段 | `mean_luma` | `mae_old` | `mae_new` | `old_roi_rgb` | `new_roi_rgb` | `est_alpha` | `fit_err` |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| 2.480 | 切换前旧屏 (`<home>`) | 13.81 | 0.00 | 26.43 | 201.65 | 12.00 | **256.0** | 0.00 |
| 2.520 | `HOLD_SNAP`（新 app 启动中） | 13.81 | 0.00 | 26.43 | 201.65 | 12.00 | **256.0** | 0.00 |
| 2.555 | `REVEAL` 起始 | 13.83 | 0.04 | 26.40 | 199.62 | 12.30 | **255.3** | 0.11 |
| 2.580 | `REVEAL` | 15.59 | 2.01 | 24.43 | 182.71 | 26.72 | **231.6** | 1.20 |
| 2.605 | `REVEAL` | 18.81 | 5.52 | 20.91 | 158.70 | 45.89 | **195.5** | 1.82 |
| 2.630 | `REVEAL` | 19.93 | 7.27 | 19.17 | 139.24 | 60.84 | **170.0** | 2.13 |
| 2.655 | `REVEAL` 中段 | 23.33 | 10.93 | 15.50 | 117.03 | 82.52 | **130.9** | 2.22 |
| 2.680 | `REVEAL` 中段 | 26.42 | 16.75 | 9.68 | 97.52 | 94.55 | **109.5** | 2.78 |
| 2.705 | `REVEAL` | 29.62 | 20.23 | 6.21 | 74.92 | 118.36 | **68.5** | 1.67 |
| 2.730 | `REVEAL` | 31.66 | 23.01 | 3.43 | 46.70 | 131.09 | **44.0** | 1.80 |
| 2.755 | `REVEAL` 尾段 | 34.52 | 26.04 | 0.40 | 32.85 | 153.21 | **6.9** | 0.55 |
| 2.780 | 稳态新屏 (`counter`) | 34.86 | 26.43 | 0.00 | 27.74 | 157.27 | **0.0** | 0.00 |

结论：旧屏高亮区 `old_roi_rgb` 从 `201.65` 单调渐隐至 `27.74`，新屏高亮区 `new_roi_rgb`
同步从 `12.00` 单调渐显至 `157.27`，`mean_luma` 从 `13.81` 平滑爬升至 `34.86`（**无黑谷**），
线性混合拟合误差仅 `0.11–2.78 / 255`（RGB565 量化 + 截屏点落于 band 传输中）。

### 2.2 降级黑幕路径对照（`LUME_SNAPSHOT_FORCE_FAIL=1`，`artifacts/r291/trans-seq/black-fallback-analysis.txt`）

日志链路（`artifacts/r291/emu-fallback/serial.log:159-165`）：
```text
I (2665) lume-engine: engine recv RELOAD -> recycle runtime
W (2666) lume-render-out: transition: snapshot failed (forced test hook) -> black fallback
I (2667) lume-render-out: transition: overlay created (480x480) black
I (2880) lume-render-out: transition: covered (fade-in done)
I (2919) lume-engine: app eval ok; entering event loop
I (3135) lume-render-out: transition: revealed (overlay removed, frames=13, mode=black)
```
无 `cover wait timed out`、无 `snapshot buffer released`（未分配即不释放）；面板亮度变化为
`13.81 -> 12.06 -> 4.82 -> 0.04 (99.33% 黑) -> 0.00 (100.00% 纯黑) -> 11.52 -> 23.90 -> 34.86`，
与快照路径的零黑谷形成鲜明对比，且 `t=8.000s` 终帧与快照路径 **100.0000% bit-identical**。

## 3. M3 过渡期帧耗时（ON-perf，`artifacts/r291/m3-transition.csv`）

在 `CONFIG_LUME_PERF_PROFILE=y`、`CONFIG_LUME_RENDER_TRANSITION_PERIOD_MS=16` 下实测 7 个 app
从 `<home>` 切入时的完整过渡帧（含首帧新场景全量布局+光栅化，以及后续 13 帧纯混合+QSPI flush）：

| app | 过渡帧数 `n` | 全帧 p50 (us) | 全帧 p95 (us) | 全帧 max (us) | 混合帧 p50 (us) | 混合帧 p95 (us) | flush p50 (us) | 帧间隔 `dt` p50 (us) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| counter | 14 | **11,292** | **13,815** | 18,357 | 11,292 | 11,324 | 11,291 | 16,000 |
| dashboard | 14 | **12,352** | **16,060** | 22,934 | 12,352 | 12,357 | 12,351 | 16,000 |
| watchface | 14 | **10,552** | **12,850** | 16,989 | 10,552 | 10,585 | 10,551 | 16,000 |
| launcher_grid | 14 | **13,525** | **16,104** | 20,885 | 13,523 | 13,529 | 13,524 | 16,001 |
| controls_demo | 14 | **11,457** | **13,713** | 17,900 | 11,456 | 11,458 | 11,455 | 16,000 |
| speedometer | 10 | **12,898** | 37,785 | 57,152 | 12,874 | 13,660 | 12,176 | 16,105 |
| image_gallery | 14 | **11,968** | **14,942** | 20,462 | 11,968 | 11,970 | 11,967 | 16,000 |

- 全部 6 个常规 UI app 的过渡期 **p50 (10.55–13.53 ms) 与 p95 (12.85–16.10 ms) 均 < 16.7 ms**，
  稳定跑满 **14 帧 @ 16,000 us 节拍（62.5 FPS）**。
- `speedometer` 首帧（3 个大半径抗锯齿圆弧全量光栅化）耗时 57.15 ms（与 r289 首帧 52.7 ms 同口径），
  其余 9 帧混合帧 `p50 = 12.87 ms / p95 = 13.66 ms`（均 < 16.7 ms）。

## 4. 稳态像素 Bit-Exact 复核（`artifacts/r291/steady-state-compare.txt`）

| app | vs r290 ON exact% | r290 逐字节一致 | vs OFF (r290) | vs OFF (r291) | delta (pp) |
|---|---:|---:|---:|---:|---:|
| counter | **100.0000%** | **1** | 98.3715% | 98.3715% | +0.0000 |
| dashboard | **100.0000%** | **1** | 97.2157% | 97.2157% | +0.0000 |
| watchface | **100.0000%** | **1** | 99.4648% | 99.4648% | +0.0000 |
| launcher_grid | **100.0000%** | **1** | 97.4970% | 97.4970% | +0.0000 |
| controls_demo | 99.8659% | 0 (相位早 350ms) | 97.8116% | 97.8281% | +0.0165 |
| speedometer | 99.2843% | 0 (相位早 350ms) | 98.0603% | 97.9484% | -0.1120 |
| games_breakout | 99.6836% | 0 (相位早 350ms) | 99.1780% | 99.0881% | -0.0898 |
| mario | 99.9028% | 0 (相位早 350ms) | 99.2539% | 99.2348% | -0.0191 |
| invaders | 99.9167% | 0 (相位早 350ms) | 95.8121% | 95.8173% | +0.0052 |
| pet | 99.5213% | 0 (相位早 350ms) | 98.3772% | 98.6875% | +0.3103 |

4 个基准 app（`counter` / `dashboard` / `watchface` / `launcher_grid`）与 r290 **100.0000%
bit-exact**；其余 6 个持续动画 app 因消除 r290 的 350 ms COVER 超时而提前 ~350 ms 启动，
`t=8.000s` 动画相位不同但画质一致。

## 5. PSRAM / DIRAM 峰值台账更新（延续 r251 口径）

### 5.1 实测遥测（`artifacts/r291/psram-telemetry.csv`，ON-perf 10s，含实时 460,800 B 快照分配）

| 场景 | 稳态 `psram_free` | 稳态 `psram_largest` | 实测 `psram_min_free`（含快照） | `dma_min_free` | `js_heap_hwm` |
|---|---:|---:|---:|---:|---:|
| counter | 4,811,988 | 4,325,376 | 4,336,136 | 92,296 | 268,993 |
| **dashboard（7 app 最差）** | **4,135,932** | **3,407,872** | **3,580,332** | **92,296** | **426,591** |
| watchface（r251 同口径） | 4,233,196 | 3,670,016 | 3,741,408 | 92,296 | 318,010 |
| launcher_grid | 4,417,380 | 3,735,552 | 3,850,580 | 92,296 | 455,386 |
| controls_demo | 4,554,732 | 3,866,624 | 3,931,024 | 92,296 | 402,501 |
| speedometer | 4,486,168 | 3,997,696 | 4,008,076 | 92,296 | 274,573 |
| image_gallery | 4,797,388 | 4,194,304 | 4,270,092 | 84,344 | 268,993 |

### 5.2 r251 最坏叠加台账复算（8 MiB = 8,388,608 B，红线 ≥ 20%）

r290 脱离 LVGL 后，XIP 映射到 PSRAM 的代码/只读数据缩减约 583 KB，开机 PSRAM 池余量从 r251 的
`5,431,476 B` 升至 `5,937,260 B`（扣除 `out_pool_t` 620,676 B 后仍剩 `5,314,664 B`）；
且 ON 仅分配**单块** 460,800 B 临时快照缓冲（过渡结束立即 `heap_caps_free`，无常驻新增）。

按 r251 最保守叠加额 `total_extra = 2,187,264 B`（staged 262,144 + audio RX 65,536 +
audio play 73,728 + web 9,216 + WS 131,072 + HTTP 32,768 + full-screen image 691,200 +
capture shadow 460,800 + snapshot 460,800；实际 web/WS 已在 r252 先停后拍）复算：

- **watchface（r251 同 app 对照）**：
  剩余 `4,233,196 - 2,187,264 = 2,045,932 B` = **24.39% ≥ 20%**（较 r251 的 22.74% **+1.65 pp**）；
  保守单块 `3,670,016 - 2,187,264 = 1,482,752 B > 460,800 B`（**3.22×**）。
- **dashboard（7 app 最差基线）**：
  剩余 `4,135,932 - 2,187,264 = 1,948,668 B` = **23.23% ≥ 20%**；
  保守单块 `3,407,872 - 2,187,264 = 1,220,608 B > 460,800 B`（**2.65×**）。
- **内部 DIRAM**：r291 ON 为 `145,735 B`（较 r290 ON `+64 B`，仍较 OFF 省 `101,456 B / -41.0%`）；
  `IRAM 16,384 / 16,384` Remain 0 硬线未破。

## 6. 五维构建增量与 OFF 零回归审计

原始输出：`artifacts/r291/build-{off,on,on-perf}.txt`、`artifacts/r291/off-byte-audit.txt`、
`artifacts/r291/lvgl-link-audit.txt`。

| 维度 (B) | r289/r290 OFF | r291 OFF | OFF 增量 | r290 ON | r291 ON | ON 增量 |
|---|---:|---:|---:|---:|---:|---:|
| Flash Code | 2,055,728 | **2,055,728** | **0** | 1,771,264 | **1,776,288** | +5,024 |
| Flash Data | 855,204 | **855,204** | **0** | 611,220 | **611,876** | +656 |
| DIRAM | 247,191 | **247,191** | **0** | 145,671 | **145,735** | +64 |
| IRAM | 16,384 | **16,384** | **0** | 16,384 | **16,384** | **0** |
| 总镜像 | 3,052,187 | **3,052,187** | **0** | 2,523,643 | **2,529,323** | +5,680 |

- OFF `.bin` 大小逐字节同基线（`3,052,304 B`），零 `lume_render_blend`/`lume_trans_` 符号，
  `esp32sim` OFF `counter` 终帧与 r289 OFF **100.0% bit-identical**。
- ON 链接审计继续保持 **零 LVGL**：`liblvgl.a = 0`、`global_lv_symbols = 0`、`sdkconfig_LV_USE_entries = 0`。

## 7. 全量回归结果（原始输出均在 `artifacts/r291/`）

- **C host sweep**（`artifacts/r291/c-sweep.txt`）：**11/11 PASS**（含新增
  `tests/lume_render_transition.c`：覆盖全部 257 个 alpha 值的 RGB565 bit-exact 混合、
  快照/黑幕降级/500ms 超时/连续打断状态机及主机 benchmark `0.490 ms/frame`）。
- **JS host sweep**（`artifacts/r291/js-sweep.txt`）：**140/140 PASS, 0 FAIL**
  （同步补全了 r290 遗漏登记的 `sdkconfig.r290-on` / `sdkconfig.r290-on-perf` / `r290_*.sh/.py`
  机械白名单条目，无任何断言放宽）。
- **CLI npm test**（`artifacts/r291/npm-test.txt`）：**90/90 PASS, 0 FAIL**。
- **`lume check` ×2**（`artifacts/r291/check-{counter,dashboard}.txt`）：
  `examples/counter` PASS (R1–R7 全绿)、`examples/dashboard` PASS (R1–R7 全绿)。
- **文档/官网检查**（`artifacts/r291/website-check.txt`）：`gen_api_docs.py --check` 176 entries 绿、
  `check_website.py` 8 pages 全绿。
- **ASCII 纪律**（`artifacts/r291/nonascii-new-lines.txt`）：新增/修改代码行非 ASCII 命中 **0**。

## 8. 已知限制与待真机验收项

1. **RGB565 渐变色带**：沿用 K1 `lume_raster_blend` 的 5/6/5 整型 alpha/256 混合（无抖动），
   暗色渐变在真机 AMOLED 上可能出现轻微 1-LSB 阶梯色带，已记入 `docs/KNOWN-SIMPLIFICATIONS.md`。
2. **真机验收挂起**：AMOLED 淡入淡出实际观感、真实 40 MHz QSPI 线速与 band 重叠、CST9220
   触摸吞掉体感及真机 PSRAM 峰值均待板卡到货验收。
