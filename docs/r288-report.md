# r288 K6 首刀 — 局部 dirty-band 提交 + M3 帧时延探针（Canvas 高频 App 全面翻盘）

## 0. 基线与工作纪律

- 基线：`origin/main = 3017d4e`（开工前 `git fetch origin` 并 fast-forward 对齐），主仓 `main` 实施。
- 磁盘约束下复用 `firmware/build/`（默认 OFF 增量构建，未 `fullclean`）；option-on 与 M3 profile 镜像在 `/tmp/r288-build-on` 临时目录独立构建后归档日志并清理临时目录，未改动仓库自带 `sdkconfig*`。
- 红线遵守：默认 OFF（LVGL）行为**零改动**，全部渲染变更严格限定在 `CONFIG_LUME_RENDER_ENGINE=y` 路径与 `lume-render` 组件，全部 M3 探针严格门控在 `CONFIG_LUME_PERF_PROFILE=y`（默认 `n`）下。未改 wire 协议 / ATTR/OP ID / `examples/` / `runtime/` / vendored 组件 / guard allowlist。
- 诚实边界：**无真机验收**。所有指令数、帧时延（`esp_timer_get_time()` 仿真微秒）与像素 A/B 数据均来自 `esp32sim`（8.000 s 仿真口径）与宿主测试，真机 CO5300 局部刷新时序、触摸手感、功耗等继续 deferred。

---

## 1. 先实证与架构取舍（任务一：dirty-band 局部提交）

### 1.1 实证核对

1. **CO5300 QSPI 局部窗口能力与 DMA 带粒度**（`firmware/components/lume-board/lume_display.c`）：
   - LVGL 默认路径（`flush_cb:364-401` + `rounder_event_cb:302-312`）已在 `esp32sim` 与面板协议层使用 `LV_DISPLAY_RENDER_MODE_PARTIAL`：通过 2 像素对齐（`x1/y1` 向下取偶、`x2/y2` 向上取奇，遵守 CO5300 偶数窗口约束）发送 `CASET`/`RASET`/`RAMWR`。
   - option-on 原 `lume_display_flush_rgb565()`（`:551-600`）已分配 40 行内部 DMA SRAM 缓冲 `s_render_line_buf`（`480 × 40 × 2 = 38,400 B`），此前每帧固定从 `y=0..480` 刷满全部 12 条 40 行带。
2. **帧间脏区保持取舍（单 PSRAM 保留帧缓冲 vs 双帧缓冲拷贝）**：
   - 实证确认 `lume_render_output.c` 只有**单份** PSRAM 整屏帧缓冲 `s_pool->frame[480×480]`（460,800 B），而非双帧缓冲；面板侧 CO5300 GRAM 自身保留上一帧像素。
   - **取舍**：沿用单份保留帧缓冲，不新增第二份 460 KB 帧缓冲。每次提交在 `s_pool->frame` 上仅更新本帧脏区 `D = prev_dirty_nodes ∪ curr_dirty_nodes ∪ removed_nodes ∪ canvas_dirty_rects`（2 像素对齐），并仅向 CO5300 GRAM 刷出 `D`；`D` 之外在 PSRAM 与 GRAM 两侧天然保持像素一致，零多余整帧拷贝，改动面最小、内存增量仅 ~7.7 KB PSRAM（0 B 内部 SRAM）。
3. **r287 11 个偏慢 app 实证剖析**：
   - 对 `artifacts/r287/pixel-ab-84.csv` 过滤 `on_c0 > off_c0`，全部 11 个 app 按 Core 0 倍率升序为：`speedometer` (0.40×)、`games_breakout` (0.42×)、`mario` (0.57×)、`pet` (0.67×)、`typewriter` (0.72×)、`vec_demo` (0.80×)、`invaders` (0.85×)、`particles` (0.85×)、`voice_assistant` (0.90×)、`typewriter_min` (0.92×)、`fishtank` (0.96×)。
   - 逐个检查 `examples/*/app.js` 证实：**全部 11 个 app 均在发送局部 `LUME_OP_CANVAS_INVALIDATE(x,y,w,h)`（9 个 Canvas app）或仅更新单个 `Text` 节点（2 个 typewriter app）**。此前 `lume_render_output.c` 丢弃了 `CANVAS_INVALIDATE` 的 `(from, to, duration_ms, token)` 局部矩形，每帧整屏布局 + 清屏 + 全量光栅（含 `speedometer` 3 个 320×320 静态 `Arc`）+ 12 条 QSPI 带刷屏。

### 1.2 实现摘要（严格限定 option-on 路径）

1. **K1 裁剪执行器**（`firmware/components/lume-render/include/lume_render.h`, `lume_render.c`）：
   - 新增 `lume_render_execute_clipped(..., const lume_render_dirty_t *clip)`（`lume_render_execute()` 委托为 `clip=NULL` 保持完全兼容）：构造偏移子表面 `sub_px = pixels + cy0 * stride + cx0`，所有原语（`RECT` / `ROUNDED_RECT` / `ARC` / `TEXT` / `IMAGE`）先做包围盒剔除再在子表面上执行，**零改动 `lume_raster.h` / `lume_render_text.c`** 且数学上逐像素等价。
   - **O(1) Arc 内孔剔除**：若整个 `clip` 矩形的四个顶点到圆心距离均严格小于 `r_in - 2`，直接跳过整条 `LUME_DRAW_ARC`（对 `speedometer` 指针在表盘内圈 `r < 132` 移动时直接跳过全部 3 个 320×320 彩色圆环）。
2. **节点级 + Canvas 局部脏区追踪**（`firmware/components/lume-ui-bridge/lume_render_output.c`）：
   - 在 `out_pool_t`（PSRAM）记录 `prev_rect` / `prev_bbox` / `prev_z` / `prev_visible` / `node_dirty` / `canvas_dirty`。
   - 视觉属性变更（`BG_COLOR` / `TEXT_COLOR` / `RADIUS` / `ARC_*` 及定宽定高 `TEXT`）与 `LUME_OP_CANVAS_INVALIDATE` 跳过冗余布局重算；`LUME_OP_CANVAS_INVALIDATE` 按 `m->kind` 区分全画布失效与局部矩形并集。
   - 提交时合并 `s_pending_dirty`（被删节点旧框）+ 几何/可见性/z 序/属性变化的 `prev_bbox ∪ curr_bbox` + Canvas 局部脏区为单包围盒（多矩形/瓦片化留 K6 下一刀），按 CO5300 2 像素对齐后仅清屏、仅展开相交节点、仅裁剪光栅、仅刷出脏区；无脏区或静态帧保持零提交；33 ms 节拍与 `LUME_OP_FIRSTFRAME` 立即提交保持不变。
3. **局部 QSPI DMA 带刷屏**（`firmware/components/lume-board/lume_display.c`, `lume_board.c`）：
   - 新增 `lume_display_flush_rgb565_rect(px, stride, x0, y0, x1, y1)`（`lume_display_flush_rgb565` 转发至全屏矩形）：按 2 像素边界对齐，复用现有 38,400 B（40 行全宽）内部 DMA 缓冲，按 `band_rows = floor_even(19200 / rw)` 切带发送 `CASET`/`RASET`/`RAMWR`（全宽时恰为 40 行/带；窄局部矩形可在单次 DMA 事务内完成）。

---

## 2. 任务一 & 任务三：M1 指令数记分板 + 11 个偏慢 App 翻盘验证 + 像素零回退

口径：同一 `3017d4e` 源码编译的 OFF（默认 `sdkconfig`）与 ON（`artifacts/r288/sdkconfig.on` = 默认 + `CONFIG_LUME_RENDER_ENGINE=y`）双镜像，同一 `esp32sim`（`--board lume-amoled216 --max-seconds 8`）。原始输出：`artifacts/r288/m1-scoreboard.csv`、`artifacts/r288/emu-{off,on}/<app>/{serial.log,tft.png}`。

### 2.1 四基准 App + 对照 App 记分板（OFF vs r287 ON vs r288 ON）

| App | OFF (LVGL) Core0 + Core1 = Total | r287 ON Core0 (倍率) | **r288 ON Core0 + Core1 = Total** | **r288 倍率 (Core0 / Total)** | Exact % (r287 → **r288**) | MAE |
|---|---:|---:|---:|---:|---:|---:|
| **counter** | 157,785,876 + 61,389,827 = **219,175,703** | 90,571,732 (1.74×) | 91,384,986 + 60,491,474 = **151,876,460** | **1.73× / 1.44×** | 98.37% → **98.37%** | 0.46 |
| **dashboard** | 216,731,018 + 112,566,128 = **329,297,146** | 135,232,527 (1.60×) | 133,030,791 + 110,735,218 = **243,766,009** | **1.63× / 1.35×** | 97.22% → **97.22%** | 0.69 |
| **watchface** | 370,165,653 + 111,263,644 = **481,429,297** | 231,996,379 (1.60×) | 215,738,362 + 110,161,344 = **325,899,706** | **1.72× / 1.48×** | 99.46% → **99.46%** | 0.07 |
| **launcher_grid** | 191,626,247 + 107,484,782 = **299,111,029** | 105,614,658 (1.81×) | 108,717,381 + 106,386,209 = **215,103,590** | **1.76× / 1.39×** | 97.50% → **97.50%** | 0.50 |
| *controls_demo (对照)* | 179,779,930 + 93,918,156 = **273,698,086** | 177,521,488 (1.01×) | 102,395,140 + 92,983,963 = **195,379,103** | **1.76× / 1.40×** | 97.81% → **97.81%** | 1.35 |

### 2.2 r287 全部 11 个偏慢 App 翻盘验证（含 4 个核心代表，**11 / 11 全部翻盘**）

*(按 r287 指令倍率最差排序；前 4 个 Canvas 高频代表标粗，含简报点名的 `invaders`；注：r287 84-app 表中 `plasma` / `skycombat` / `sokoban` 本已由 ON 领先，真正 ON 偏慢的 11 个全部实测如下)*

| App | OFF Core0 | r287 ON Core0 (倍率) | **r288 ON Core0 (倍率)** | ON Core0 降幅 | r288 Total 倍率 | Exact % (r287 → **r288**) | 翻盘判定 |
|---|---:|---:|---:|---:|---:|---:|---|
| **speedometer** *(最差 #1)* | 482,750,064 | 1,193,638,082 (0.40×) | **303,335,376 (1.59×)** | **-74.6% (3.94×)** | **1.46×** | 97.88% → **97.89%** | **翻盘 PASS** |
| **games_breakout** *(最差 #2)* | 193,107,868 | 456,961,496 (0.42×) | **114,580,065 (1.69×)** | **-74.9% (3.99×)** | **1.37×** | 99.15% → **99.18%** | **翻盘 PASS** |
| **mario** *(最差 #3)* | 184,056,831 | 320,527,370 (0.57×) | **112,893,237 (1.63×)** | **-64.8% (2.84×)** | **1.16×** | 99.25% → **99.25%** | **翻盘 PASS** |
| `pet` (#4) | 165,937,314 | 247,986,421 (0.67×) | **100,102,638 (1.66×)** | **-59.6% (2.48×)** | **1.34×** | 98.38% → **98.38%** | **翻盘 PASS** |
| `typewriter` (#5) | 186,613,526 | 258,657,126 (0.72×) | **120,784,218 (1.55×)** | **-53.3% (2.14×)** | **1.36×** | 98.97% → **98.97%** | **翻盘 PASS** |
| `vec_demo` (#6) | 272,034,835 | 338,609,059 (0.80×) | **186,929,133 (1.46×)** | **-44.8% (1.81×)** | **1.31×** | 99.52% → **99.59%** | **翻盘 PASS** |
| **invaders** *(简报点名 #7)* | 237,015,773 | 288,621,661 (0.85×) | **176,393,593 (1.34×)** | **-38.9% (1.64×)** | **1.11×** | 95.76% → **95.78%** | **翻盘 PASS** |
| `particles` (#8) | 255,792,626 | 299,416,655 (0.85×) | **152,721,321 (1.67×)** | **-49.0% (1.96×)** | **1.12×** | 95.36% → **95.36%** | **翻盘 PASS** |
| `voice_assistant` (#9) | 248,385,071 | 277,040,200 (0.90×) | **157,255,150 (1.58×)** | **-43.2% (1.76×)** | **1.38×** | 98.79% → **98.79%** | **翻盘 PASS** |
| `typewriter_min` (#10) | 174,139,493 | 189,452,282 (0.92×) | **110,033,888 (1.58×)** | **-41.9% (1.72×)** | **1.38×** | 99.47% → **99.47%** | **翻盘 PASS** |
| `fishtank` (#11) | 612,176,022 | 635,048,597 (0.96×) | **548,147,251 (1.12×)** | **-13.7% (1.16×)** | **1.08×** | 97.25% → **97.25%** | **翻盘 PASS** |

**结论**：
- **11 / 11 全部翻盘**（r287 71/82 → r288 **82/82** 可运行 app 在 Core 0 与 Total 指令数上均由自研引擎领先；`controls_demo` 亦由 1.01× 跃升至 **1.76×**）。
- **像素零回退证明**：全部 16 个 app（4 基准 + `controls_demo` + 11 翻盘 app）的 `exact%` 均 **≥ r287**（12 个精确相等，4 个因帧时序更紧微升 +0.01~+0.07 pp），零残影、零错位。

---

## 3. 任务二：M3 帧时延探针（首次实测进记分板）

### 3.1 测量方法与口径说明（诚实边界）

- **门控**：探针全部位于 `#if CONFIG_LUME_PERF_PROFILE` 内（默认 OFF/ON 构建完全零开销）。另编 `OFF+PERF`（`artifacts/r288/sdkconfig.off-perf`）与 `ON+PERF`（`artifacts/r288/sdkconfig.on-perf`）在 `esp32sim` 8.000 s 窗口下采集串口日志（原始数据：`artifacts/r288/m3-latency.csv`、`artifacts/r288/m3-{off,on}/<app>/serial.log`）。
- **埋点位置**：
  - **ON（`lume_render_output.c`）**：`esp_timer_get_time()` 包住整次 `lume_render_output_commit()`（含按需布局 + 脏区计算 + 清屏 + 展开 + 裁剪光栅 + QSPI 带刷屏），输出 `M3 frame_us=<total> flush_us=<flush> px=<dirty_px> dt_us=<delta>`，并喂给既有 `lume-perf` 1 秒汇总（`fps=`）。
  - **OFF（`lume_display.c`）**：`LV_EVENT_REFR_START` 至 `LV_EVENT_REFR_READY`（含 `lv_obj_update_layout` + 脏区光栅 + `flush_cb` 调用，仅在本次刷新实际触发 flush 时记录），输出完全相同格式的 `M3 frame_us=... flush_us=... px=... dt_us=...`。
- **必须标明的两项口径差异**：
  1. **启动过渡帧**：OFF 侧默认启用 r46 200 ms `transition_reveal` 跨淡入淡出（启动后前 4–5 帧为全屏透明叠加，单帧 49–79 ms）；ON 侧无转场层（r286 KNOWN-SIMPLIFICATIONS），首帧直接提交（7–11 ms）。因此下表**同时列出全帧（`app eval ok` 后全部帧）与稳态（`t >= t_eval + 500 ms`，排除过渡与首帧）两套口径**。
  2. **末带同步信号量开销**：ON 侧 `lume_display_flush_rgb565_rect()` 每条带都同步等待 `xSemaphoreTake(s_render_flush_done)`，在 `esp32sim` 中引入约 **~605 µs** 固定 ISR/任务唤醒地板；而 LVGL 的 `LV_EVENT_REFR_READY` 在末带 `flush_cb` 投递完异步 DMA 后即触发，不阻塞等末带 ISR 完成（单带约 ~143 µs）。因此小脏区帧中 ON 的纯渲染耗时 `render_us = frame_us - flush_us` 明显低于 LVGL，但 `frame_us` 总值包含该 ~460 µs 同步等待差值。

### 3.2 M3 帧时延实测总表（emu 仿真 µs，`artifacts/r288/m3-latency.csv`）

| App | OFF 全帧 n / p50 / p95 / max (µs) | **ON 全帧 n / p50 / p95 / max (µs)** | **全帧 p95 降幅** | OFF 稳态 p50 / p95 (µs) [px] | **ON 稳态 p50 / p95 (µs) [px]** | **稳态 p95 降幅** | 稳态 FPS (OFF / ON) |
|---|---:|---:|---:|---:|---:|---:|---|
| **counter** | 5 / 54,666 / 54,675 / 54,675 | **1 / 7,669 / 7,669 / 7,669** | **-86.0%** | *(静态 0 帧)* | *(静态 0 帧)* | — | 0 / 0 *(静态零提交)* |
| **dashboard** | 13 / 17,269 / 57,320 / 57,325 | **8 / 10,017 / 11,130 / 11,130** | **-80.6%** | 17,256 / 17,276 [145,600] | **9,993 / 10,250** [144,000] | **-40.7%** | 1–2 / 1–2 |
| **watchface** | 11 / 12,211 / 49,219 / 49,219 | **5 / 2,410 / 7,045 / 7,045** | **-85.7%** | 3,802 / 3,811 [3,600] | **2,410 / 2,413** [1,536] | **-36.7%** | 1–2 / 1 |
| **launcher_grid** | 4 / 78,746 / 78,746 / 78,746 | **1 / 7,695 / 7,695 / 7,695** | **-90.2%** | *(静态 0 帧)* | *(静态 0 帧)* | — | 0 / 0 *(静态零提交)* |
| *controls_demo* | 32 / 1,490 / 51,991 / 51,998 | **30 / 1,616 / 1,845 / 4,741** | **-96.5%** | 1,483 / 1,700 [10,408] | **1,617 / 1,629** [21,760] | **-4.2%** | 5–8 / 5–6 |
| **speedometer** | 150 / 5,503 / 10,192 / 69,605 | **137 / 1,429 / 14,069 / 45,646** | *+38.0% (p50 **-74.0%**)* | 5,502 / 9,859 [23,168] | **1,426** / 13,775 [12,288] | *+39.7% (p50 **-74.1%**)* | 29–30 / 28–29 |
| **games_breakout** | 124 / 624 / 1,984 / 52,972 | **123 / 830 / 1,062 / 6,146** | **-46.5%** | 624 / 626 [1,120] | 839 / 1,052 [9,568] | *+68.1%* *(见下归因)* | 24–25 / 24–25 |
| **mario** | 94 / 470 / 473 / 52,843 | **92 / 757 / 771 / 4,686** | *+63.0%* *(max **-91.1%**)* | 470 / 472 [920] | 758 / 771 [9,312] | *+63.3%* *(见下归因)* | 18 / 18–19 |
| **invaders** | 69 / 3,393 / 50,539 / 52,273 | **67 / 2,052 / 2,203 / 6,074** | **-95.6%** | 3,369 / 5,168 [61,640] | **2,052 / 2,194** [99,000] | **-57.5%** | 13 / 13–14 |

### 3.3 宿主侧微基准与 M3 关键归因（明确 K6 下一刀靶子）

- **宿主微基准**（`tests/lume_render.c`，480×480 speedometer 同构场景：背景 + 432×344 Canvas + 3 个 320px Arc + 标题 Text）：
  - 整屏 `lume_render_execute`：`0.340 ms/frame`
  - 局部 120×90 `lume_render_execute_clipped`：**`0.0032 ms/frame`（105.0× 加速）**
- **稳态 M3 归因（诚实暴露单包围盒与同步 DMA 地板）**：
  1. **`speedometer` p50 暴降 74.1%（5.50 → 1.43 ms）但 p95 仍为 13.78 ms**：约 90% 的帧只有指针局部脏区（12,288 px，O(1) 内孔剔除跳过 3 个大圆环，单帧 1.43 ms）；但每 ~300 ms 底部数字 `Text`（`km/h` / `trip`）与指针同帧更新时，**单包围盒**被拉大至 37K–65K px 并横跨底部圆环，迫使 3 个 320px `Arc` 部分重光栅（13–23 ms）。改为 4–8 槽**多矩形脏区列表**即可把 p95 压回 ~1.5 ms。
  2. **`mario` / `games_breakout` 稳态 `frame_us`（0.76 / 0.84 ms）略高于 LVGL（0.47 / 0.62 ms）**：拆开 `flush_us` 可见——`mario` ON 纯渲染仅 **`163 µs`** vs LVGL **`326 µs`**（**快 2.0×**，且 Core 0 总指令少 **1.63×**），但同步 `xSemaphoreTake` 地板占了 `605 µs`（vs LVGL 异步末带 `143 µs`），同时单包围盒把左右分离的主角与敌人合并为 `9,312 px`（vs LVGL 多脏区 `920 px`）。
  3. **四基准碾压判定进展**：四基准全帧 p95 降幅 **-80.6% ~ -90.2%**（全部远超 ↓≥50%），稳态下 `dashboard` -40.7% / `watchface` -36.7% / `invaders` -57.5%；K6 下一刀（多矩形脏区 + 双缓冲异步 DMA 带）有望把全部稳态动画场景推进 ↓≥50%。

---

## 4. 全量回归与构建双口径验证（原始日志 `artifacts/r288/`）

### 4.1 固件双口径尺寸

| 配置 | Flash Code (B) | Flash Data (B) | DIRAM (B) | IRAM (B) | 原始日志 |
|---|---:|---:|---:|---:|---|
| **OFF 默认 `sdkconfig`（基线）** | **2,055,728** | **855,204** | **247,191** | **16,384 / 16,384 (0 free)** | `r287/build-off-final.txt` |
| **OFF 默认 `sdkconfig`（r288 终态）** | **2,055,728 (+0)** | **855,204 (+0)** | **247,191 (+0)** | **16,384 / 16,384 (+0)** | `artifacts/r288/build-off.txt` |
| **ON `sdkconfig.on`（r287 终态）** | 2,059,068 | 900,372 | 212,127 | 16,384 / 16,384 (0 free) | `r287/build-on-fix2.txt` |
| **ON `sdkconfig.on`（r288 终态）** | **2,065,080 (+6,012)** | **900,372 (+0)** | **212,151 (+24; -35,040 vs OFF)** | **16,384 / 16,384 (+0)** | `artifacts/r288/build-on.txt` |

OFF 逐字节同基线（总镜像 `3,052,187 B` 零变化）；ON 较 OFF 仍净省 **35,040 B（-34.2 KiB）DIRAM**，IRAM 零增量。

### 4.2 测试矩阵

- **C host sweep（`artifacts/r288/c-sweep.txt`）**：**10 / 10 PASS**（含新增 `lume_render.c` 分块裁剪逐像素一致测试、Arc 内孔剔除测试与 480×480 speedometer 同构微基准）。
- **JS host sweep（`artifacts/r288/js-npm-lume-check.txt`）**：**`JS_SWEEP total=140 fail=0`**（未改任何 guard allowlist）。
- **CLI 单测（`artifacts/r288/js-npm-lume-check.txt`）**：`npm test --prefix tools/lume` — **`# tests 90 / # pass 90 / # fail 0`**。
- **端到端 `lume check`（完整 emu + R1–R7）**：
  - `node tools/lume/lume.js check examples/counter` → **`RESULT: PASS (4 steps, 0 failed; exit 0)`**
  - `node tools/lume/lume.js check examples/dashboard` → **`RESULT: PASS (4 steps, 0 failed; exit 0)`**
