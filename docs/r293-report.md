# r293 报告：战役 K6 第三刀 — Y-X 带状非重叠脏区 + dashboard 稳态 144K px 围剿

## 0. 基线、红线与诚实边界

- **基线**：`origin/main = 37e1269`（含 r290 脱 LVGL、r291 原生快照 crossfade、r292 `mobile_motion`），主仓 `main` 直接实施。
- **红线遵守**：
  - 默认 OFF（LVGL）构建**逐字节不变**：`lume.bin = 3,052,304 B`（`Flash Code 2,055,728 B` / `Flash Data 855,204 B` / `DIRAM 247,191 B` / `IRAM 16,384 B`，与 `artifacts/r290/off-baseline.bin` 比对仅 `app_desc`、末尾校验与 5 字节时间戳元数据不同，偏移 `[982569, 982684, 982728, 982841, 982889]` 与 r291 完全一致）。
  - `lvgl/`、`quickjs-ng/`、`examples/`、`runtime/` 零改动；不引入第三方库；新增代码行 `non_ascii_count = 0`（全 ASCII）。
  - 像素 bit-exact 硬门禁：4 个静态/基准锚点 app（`counter`/`dashboard`/`watchface`/`launcher_grid`）与 r291 ON 终帧 **100.0000% 逐像素一致**，全量 10 app 对 OFF 的 `exact%` 零回退。
- **诚实边界（emu vs 真机 deferred）**：
  - **无真机验收**。所有 M1 指令数、M3 帧时延（`esp_timer_get_time()`）、像素 A/B 与 PSRAM/DMA 遥测均来自 `esp32sim`（8.000 s 仿真窗口、`--psram-mb 8`）与宿主单测。
  - 标准 `esp32sim` 不建模 40 MHz QSPI 线速（SPI2 DMA 瞬时完成），因此无法直接测出真实 QSPI 传输带宽收益；为此补充 `--spi2-timing` 实测（`dashboard` / `speedometer`）作定量佐证，真实 CO5300 面板多带小窗口 `CASET`/`RASET` 时序开销、TE 抗撕裂与实测帧率仍标记为 **真机 deferred**（详见 §5）。

---

## 1. 先实证核对

### 1.1 任务一实证：r289 8 槽 `lume_damage_t` 交叠行为

核查 `firmware/components/lume-render/include/lume_render.h`、`lume_render.c` 与 `firmware/components/lume-ui-bridge/lume_render_output.c`：
- r289 的 `lume_damage_t`（`LUME_DAMAGE_MAX_RECTS = 8`）在 `lume_damage_add()` 中仅在空角浪费 `waste <= 256 px` 时合并矩形，对 L 形/斜向/轴心交叠（如旋转指针与读数 Text 相交）刻意保留多个交叠矩形；
- `render_update_scene()`（原 `:939-953`）与 `lume_render_output_commit()`（原 `:1058-1064`）对每个 rect 独立执行「清屏 → `lume_render_execute_clipped` → `s_flush`」，虽避免 AA 双混，但**交叠像素被清屏、光栅化与 QSPI 传输两次**。

### 1.2 任务二实证：`dashboard` 稳态 `144,000 px` 根因归因

核查 `artifacts/r289/m3-on/dashboard/serial.log`、`artifacts/r289/emu-on/dashboard/tft.png` 与 `examples/dashboard/app.js`：
1. **144,000 px 的精确来源**：r289 `dashboard` 稳态每帧 `px = 144,000`、`flush_us = 4,296 µs`、`render = 8.8–9.7 ms`、`frame_us = 13.7–14.0 ms`。该数值恰好等于 `canvas`（`W = 400, H = 360` 位于 `(40, 40)`，屏幕矩形 `[40, 40, 440, 400)`）的像素面积 `400 × 360 = 144,000`。
2. **每帧失效链路**：`examples/dashboard/app.js` 的 200 ms 定时器每 3 拍（600 ms）调用 `publish() -> view.set({...})`。由于 `canvas.onDraw` 订阅了 `view()` 且无返回值，每次 `publish()` 都重新光栅化 `canvas` 并发出全尺寸 `LUME_OP_CANVAS_INVALIDATE`，导致 `s_pool->node_dirty[canvas_id] = 1`，将整块 `[40, 40, 440, 400)` 加入 `frame_damage`（并吞并其内部所有卡片与按钮，导致每帧重光栅全部 4 张圆角卡片与 14 个文本标签）。
3. **关键架构真相（高层不透明遮挡）**：在 Page 0 稳态下，`canvas`（`[40, 40, 440, 400)`）上方按 z-order 堆叠着：
   - 全宽不透明 `gaugeCards[0]`：`View({x:0, y:0, width:480, height:348, background:'bg', borderRadius:0})` —— 完整遮挡了 `canvas` 顶部 `400 × 308 = 123,200 px`（**85.6%**）！
   - 3 个底部 Tab 按钮（`GAUGE` `[84,352,182,400)`、`TRACE` `[191,352,289,400)`、`SYSTEM` `[298,352,396,400)`，`borderRadius:10`）—— 其精确内接垂直不透明核 `[94,352,172,400)`、`[202,352,278,400)`、`[308,352,386,400)` 又遮挡了 `11,136 px`！
   - 未被遮挡的可见 `canvas` 区域仅剩 **`9,664 px`（6.7%）**；加上每秒变更一次的 `UPTIME` 文本节点（`~484–528 px`），真实需要更新的屏幕像素仅 **`9,664–10,192 px`**。
4. **次要根因（属性无变化重复标脏）**：3 个 Tab 按钮的 `background` getter 与隐藏 `battArc` 的 `value`/`background` getter 在每次 `publish()` 时重复下发相同 `LUME_ATTR_BG_COLOR` / `LUME_ATTR_ARC_VALUE`，旧 `apply_attr()` 未做值相等早退，造成无意义 `node_dirty` 与 `s_dirty`。
5. **方案选型结论（不改 `examples/`）**：
   - 未改动 `examples/dashboard/app.js` 任何一行；
   - 无需分配 450 KB PSRAM 静态图层帧缓冲（节省 ~457 KB PSRAM）：直接复用任务一的 Y-X 带状区域差集 `lume_damage_bands_subtract()`，在提交时对每个节点的脏区减去其上方（`z > i`）稳定不透明节点的内缩 2px 对齐不透明核，并配合 `apply_attr()` 无变化早退与 `execute_one_clip()` 顶层不透明覆盖跳过。总 PSRAM 增量仅 **+3,080 B**，DIRAM 增量 **+0 B**，100% 通用且严格 pixel bit-exact。

---

## 2. 实施摘要

### 2.1 Y-X 带状非重叠区域（`firmware/components/lume-render/include/lume_render.h`, `lume_render.c`）

- 新增 `lume_damage_bands_t`（`LUME_DAMAGE_MAX_BANDS = 32`）及完整带状区域原语：
  - `lume_damage_to_bands()` / `lume_damage_bands_add()` / `lume_damage_bands_union()`：收集 Y 边并升序去重，逐水平带收集活动 X 区间并合并相交/相切跨度，同时对相邻同 X-span 水平带做垂直合并（`SkRegion` 规范不变式）；超 32 带时自动退化为单包围盒。
  - `lume_damage_bands_subtract()`：线性单趟带状差集，保持规范 Y-X 序与垂直合并；若某次遮挡切分会超过 32 带则保守跳过该遮挡体（返回 0 且保持原带完整，绝不丢失脏像素或退化扩大）。
  - `lume_damage_bands_compact()`：全部 union/subtract 完成后、刷屏前合并同边垂直/水平邻接带，避免彼此分离但 Y 区间交错的精灵矩形（如 `mario`/`games_breakout`）被全局 Y 切片拆出额外 QSPI `CASET`/`RASET` 窗口，同时保持严格两两不相交与 2px CO5300 对齐。
  - `lume_render_list_covers_opaque()` 与 `execute_one_clip()` 顶层不透明起始点扫描：对任一裁剪带，若 `s_list` 后续存在完整覆盖该带的 `LUME_DRAW_RECT`、`LUME_DRAW_ROUNDED_RECT` 内核或 `LUME_DRAW_IMAGE`，直接跳过背景清屏与更早被覆盖命令（100% bit-exact）。

### 2.2 合成层遮挡剔除与无变化属性早退（`firmware/components/lume-ui-bridge/lume_render_output.c`）

- `apply_attr()` 对颜色、圆角、字体、对齐、Arc 参数、`x`/`y`/`width`/`height`、`visible` 增加值相等早退，消除响应式 getter 重复写入同值造成的伪脏节点。
- `node_opaque_rect()` 提取可见节点的最大轴对齐不透明内核（`VIEW`/`TEXT` 含 `has_bg`、`BUTTON`、`CANVAS`；圆角节点取垂直/水平两内接矩形面积较大者），向内收缩至偶数 2px 边界（保证严格位于不透明内部且差集闭保持 2px 对齐，最小面积阈值 `1024 px` 避免细条碎片化）。
- `render_update_scene()` 在增量帧中按 z-order 惰性收集不透明遮挡列表（单层无上层节点场景零扫描开销），对每个脏节点的 `prev_bbox`（按 `prev_z` 遮挡）与 `curr_bb`/`canvas_dirty`（按 `z` 遮挡）做带状差集并合入 `s_pool->frame_bands`（存于 PSRAM 池，仅 +3,080 B，保护 8 KB `lume-render` 任务栈），经 `lume_damage_bands_compact()` 后逐带执行「按需清屏 → `lume_render_execute_clipped` → 异步 `s_flush`」。

---

## 3. 验证结果（原始输出见 `artifacts/r293/`）

### 3.1 Host 带状几何单测（`tests/lume_damage_band.c`，`artifacts/r293/c-sweep.txt`）

采用 `128×128` 覆盖计数矩阵逐像素断言：**并集内每像素覆盖计数 == 1、并集外 == 0**，同时校验规范 Y-X 序、两两不相交与 2px 对齐：

| 几何 Case | 输入矩形数 | 输入总像素 | 输出带数 | 带状总像素 | 消除重叠像素 | 精确覆盖断言 |
|---|---:|---:|---:|---:|---:|---|
| `empty_and_oob` | 3 | 0 | 0 | 0 | 0 | PASS |
| `single_rect` | 1 | 1,600 | 1 | 1,600 | 0 | PASS |
| `disjoint_two` | 2 | 1,300 | 2 | 1,300 | 0 | PASS |
| `touch_horizontal` | 2 | 2,100 | 1 | 2,100 | 0 | PASS |
| `touch_vertical` | 2 | 2,800 | 1 | 2,800 | 0 | PASS |
| `containment` | 2 | 7,300 | 1 | 6,400 | 900 | PASS |
| `diagonal_overlap` | 2 | 3,200 | 3 | 2,800 | 400 | PASS |
| `cross_overlap` | 2 | 3,200 | 3 | 2,800 | 400 | PASS |
| `t_shape_overlap` | 2 | 3,000 | 2 | 2,800 | 200 | PASS |
| `l_shape_hub`（24×24 轴心） | 2 | 4,512 | 2 | 3,936 | 576 | PASS |
| `hollow_frame_4rect` | 4 | 5,120 | 4 | 4,096 | 1,024 | PASS |
| `staircase_3rect` | 3 | 4,400 | 4 | 3,600 | 800 | PASS |
| `overflow_bbox_fallback` | 33 (>32) | — | 1 (bbox) | `[0,0..260,260)` | — | PASS |

额外场景验收（均 PASS）：
- **`speedometer_hub_overlap`**（旋转指针前后框 + 与 24×24 轴心相交的读数 Text + 里程 Text）：`r289 = 34,400 px (4 rects)` → **`r293 = 28,640 px (4 bands, -16.7%)`**，0/3 Arc 光栅化，全帧 `memcmp == 0` bit-exact。
- **`dashboard_occlusion`**：`144,000 px` → **`9,664 px (-93.3%, 5 bands)`**。
- **`staggered_y_disjoint_compact`**：交错 Y 分离双矩形 `4 bands` → **`2 disjoint rects (960 px)`**。
- **`subtract_overflow_conservative_guard`**：超 32 带切分保守跳过不丢像素。

### 3.2 M3 稳态帧时延对比（r289 ON vs r293 ON，`artifacts/r293/m3-latency.csv`）

> 口径：同为 `ON+PERF`（`CONFIG_LUME_PERF_PROFILE=y`）、8.000 s `esp32sim` 窗口、稳态 `t >= t_eval + 500 ms`（排除 r291 切换期 `trans_alpha` 过渡帧）。全部 9 app `dma_oom = 0`。

| App | r289 稳态 p50 / p95 (µs) | r289 `flush_us` / `px` | **r293 稳态 p50 / p95 (µs)** | **r293 `flush_us` / `px` (p50)** | **p50 / p95 变化** | **`px` 变化** |
|---|---:|---:|---:|---:|---:|---:|
| **dashboard** | 13,723 / 13,974 | 4,296 µs / 144,000 | **3,462 / 3,706** | **633 µs / 10,148** *(非UPTIME帧 9,664)* | **-74.8% / -73.5%** | **-93.0%** *(目标 <40K)* |
| **speedometer** | 1,248 / 2,449 | 418 µs / 12,288 | **1,150 / 1,989** | 418 µs / 12,288 | **-7.9% / -18.8%** | 持平 *(轴心交叠帧剔除重刷)* |
| **invaders** | 2,093 / 2,287 | 1,391 µs / 46,200 | **1,689 / 1,794** | 1,392 µs / 46,200 | **-19.3% / -21.6%** | 持平 *(max 75K→59.8K)* |
| **mario** | 121 / 212 | 78 µs / 480 | **124 / 213** | **77 µs** / 480 | +2.5% / +0.5% | 持平 |
| **games_breakout** | 267 / 269 | 156 µs / 1,088 | **297 / 302** | 156 µs / 1,088 | +30 µs / +33 µs *(0.30 ms)* | 持平 |
| **watchface** | 347 / 350 | 101 µs / 1,536 | **348 / 357** | 102 µs / 1,536 | +0.3% / +2.0% | 持平 |
| **controls_demo** | 656 / 666 | 227 µs / 7,040 | **641 / 920*** | 227 µs / 7,040 | **-2.3%** / *(r291 相位差)* | 持平 |
| **counter** | 0 / 0 | 0 / 0 | **0 / 0** | 0 / 0 | 静态零提交 | 0 |
| **launcher_grid** | 0 / 0 | 0 / 0 | **0 / 0** | 0 / 0 | 静态零提交 | 0 |

> \* 注：`controls_demo` 在同 `7,040 px` 帧为 `641–653 µs`（快于 r289 的 `656–668 µs`）；p95 `920 µs` 来自 r291 消除 350 ms 切换超时后落入 8s 窗口的进度条+圆弧并发帧（`8,576 px`）。

#### `esp32sim --spi2-timing` 40 MHz QSPI 线速佐证（`artifacts/r293/spi2-timing.csv`）

| App | r289 `--spi2-timing` p50 / p95 (`flush_us` / `px`) | **r293 `--spi2-timing` p50 / p95 (`flush_us` / `px`)** | 线速总帧 / 刷屏降幅 |
|---|---:|---:|---:|
| **dashboard** | 24,068 / 24,318 µs (`14,641 µs` / 144,000 px) | **3,987 / 4,232 µs (`1,158 µs` / 10,148 px)** | **-83.4% p50 / -92.1% flush** |
| **speedometer** | 2,149 / 4,242 µs (`1,316 µs` / 12,288 px) | **2,050 / 3,845 µs (`1,317 µs` / 12,288 px)** | **-4.6% p50 / -9.4% p95** |

### 3.3 M1 指令数与 10-App 像素零回退（`artifacts/r293/m1-scoreboard.csv`）

> 说明：r291 在 ON 路径启用了 60 FPS 13 帧快照 crossfade（+~30M Core 0 指令于切换期 200 ms，r289 无切换过渡），故下表同时列出 **r291（同过渡基线）** 与 **r289（无过渡历史基线）** 两套对照。

| App | OFF Core0 | r289 ON Core0 | r291 ON Core0 | **r293 ON Core0** | **vs r291 ΔC0** | **r293 C0 倍率 (vs OFF)** | Exact% vs OFF (r291 → **r293**) | vs r291 ON |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **counter** | 157,785,940 | 62,511,614 | 92,011,519 | **92,065,652** | +54,133 (+0.06%) | 1.71× | 98.3715% → **98.3715%** | **100.0000%** |
| **dashboard** | 216,731,082 | 100,387,121 | 135,435,184 | **115,563,607** | **-19,871,577 (-14.7%)** | **1.88×** | 97.2157% → **97.2157%** | **100.0000%** |
| **watchface** | 370,165,717 | 190,411,914 | 227,820,100 | **226,001,975** | **-1,818,125 (-0.8%)** | 1.64× | 99.4648% → **99.4648%** | **100.0000%** |
| **launcher_grid** | 191,626,311 | 76,731,632 | 114,084,417 | **114,128,230** | +43,813 (+0.04%) | 1.68× | 97.4970% → **97.4970%** | **100.0000%** |
| **controls_demo** | 179,779,994 | 71,196,796 | 102,596,791 | **102,635,921** | +39,130 (+0.04%) | 1.75× | 97.8281% → **97.8281%** | — |
| **speedometer** | 482,750,128 | 201,200,281 | 232,664,797 | **225,892,058** | **-6,772,739 (-2.9%)** | **2.14×** | 97.9484% → **97.9484%** | — |
| **games_breakout** | 193,107,932 | 76,013,494 | 108,776,684 | **109,787,376** | +1,010,692 (+0.9%) | 1.76× | 99.0881% → **99.0924%** | — |
| **mario** | 184,056,895 | 80,015,006 | 112,567,009 | **112,303,693** | **-263,316 (-0.2%)** | 1.64× | 99.2348% → **99.2348%** | — |
| **invaders** | 237,015,837 | 116,457,139 | 155,780,442 | **160,647,320*** | +4,866,878* | 1.48× | 95.8173% → **95.8173%** | — |
| **pet** | 165,937,378 | 68,496,288 | 98,149,997 | **97,633,388** | **-516,609 (-0.5%)** | 1.70× | 98.6875% → **98.6875%** | — |

> \* 注：`invaders` 单帧 M3 延迟下降 `-19.3% / -21.6%` 后在 8s 固定窗口内推进了更多游戏帧（Core 1 从 `332.2M` 增至 `344.4M`、`m3` 稳态帧数从 `114` 增至 `123` 帧），因此窗口累计指令数随帧数成比例上升。

### 3.4 构建双口径与 DIRAM / PSRAM 预算（`artifacts/r293/build-{off,on,on-perf}.txt`, `off-byte-audit.txt`）

| 配置 | Flash Code (B) | Flash Data (B) | DIRAM (B) | IRAM (B) | 总镜像 (B) | `.bin` 字节校验 |
|---|---:|---:|---:|---:|---:|---|
| **OFF 默认（r290/r291 基线）** | 2,055,728 | 855,204 | 247,191 | 16,384 | 3,052,187 | `3,052,304 B` |
| **OFF 默认（r293 终态）** | **2,055,728 (+0)** | **855,204 (+0)** | **247,191 (+0)** | **16,384 (+0)** | **3,052,187 (+0)** | **`3,052,304 B`（逐字节同基线）** |
| **ON（r291 基线）** | 1,776,376 | 611,876 | 145,735 | 16,384 | 2,529,411 | — |
| **ON（r293 终态）** | **1,782,088 (+5,712)** | **611,876 (+0)** | **145,735 (+0)** | **16,384 (+0)** | **2,535,123 (+5,712)** | 较 OFF 仍省 `-517,064 B` |
| **ON+PERF（r291 基线）** | 1,779,612 | 612,548 | 145,931 | 16,384 | 2,533,379 | — |
| **ON+PERF（r293 终态）** | **1,784,964 (+5,352)** | **612,548 (+0)** | **145,931 (+0)** | **16,384 (+0)** | **2,538,731 (+5,352)** | — |

- **PSRAM / 栈预算**：
  - `out_pool_t` 由 `620,676 B` 增至 `623,756 B`（**仅 +3,080 B PSRAM**；相比 450 KB 静态图层缓存方案省 99.3% PSRAM）。
  - `dashboard`（7 app 最差基线）稳态 `psram_free = 4,115,448 B`、`psram_min_free = 3,563,948 B`、`psram_largest = 3,407,872 B`；按 r251 最保守叠加额 `2,187,264 B` 复算剩余 `1,928,184 B` = **22.99% ≥ 20% 红线**。
  - `dma_min_free = 92,296 B`（与 r291 持平）；`lume-render` 8,192 B 任务栈实测剩余 `3,596–3,788 B`（44–46% 余量）。

### 3.5 全量回归矩阵

- **C host sweep**（`artifacts/r293/c-sweep.txt`）：**12 / 12 PASS**（含新增 `tests/lume_damage_band.c` 13 几何 case + 遮挡 + 交错压缩 + speedometer 轴心相交验证，以及 `lume_render_transition`）。
- **JS host sweep**（`artifacts/r293/js-sweep.txt`）：**`JS_SWEEP total=141 pass=141 fail=0`**（含 r292 新增 `mobile_motion.js` 及 `r166_guard.js`/`board_abi.js`）。
- **CLI 单测**（`artifacts/r293/npm-test.txt`）：`npm test --prefix tools/lume` — **`90 / 90 PASS`**。
- **端到端 `lume check`**（R1–R7 布局 + emu 渲染）：
  - `examples/counter`（ON 与 OFF）：**`RESULT: PASS (4 steps, 0 failed; exit 0)`**（`artifacts/r293/check-counter.txt`, `check-counter-off.txt`）。
  - `examples/dashboard`（ON）：**`RESULT: PASS (4 steps, 0 failed; exit 0)`**（`artifacts/r293/check-dashboard.txt`）。
- **网站/API 契约检查**（`artifacts/r293/website-check.txt`）：81 cards / 176 APIs **全部通过**。

---

## 4. 真机验证方法（Deferred to Board Bring-up）

在 Waveshare ESP32-S3-Touch-AMOLED-2.16 真机上刷入 `ON+PERF` 固件后：
1. **`dashboard` 稳态局部刷新与像素一致性**：运行 `examples/dashboard`，在 Page 0 观察串口 `M3 frame_us=... flush_us=... px=...`，验证 `px` 稳定落在 `9,664–10,192`（`-93%` vs 144K）、`flush_us < 1.5 ms`、`frame_us < 4.5 ms`，肉眼确认 4 张卡片与 3 个 Tab 按钮边角无残影、无错位；手势滑动切换至 `TRACE` / `SYSTEM` 再切回 `GAUGE`，验证 `canvas` 全图正确恢复且无遮挡残留。
2. **`speedometer` 多带局部窗口 QSPI 波形**：用逻辑分析仪抓取 QSPI CS/SCLK，确认指针与读数相交帧的多个非重叠 `CASET`/`RASET` 窗口之间无重复覆盖区且无撕裂；对比 `--spi2-timing` 实测 `flush_us ≈ 1.3–2.7 ms`。
3. **长时间栈与堆稳定性**：连续运行 `dashboard` 与 `speedometer` 10 分钟，确认 `lvgl_stack_words >= 3,500 B`、`psram_min_free` 无单调下降。
