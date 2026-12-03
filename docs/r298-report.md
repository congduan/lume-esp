# r298 报告：战役 K6 深水区 — 静态子图层烘焙（Option B）+ Canvas 局部失效 + 扫描线 Arc 加速

## 0. 基线、红线与诚实边界

- **主仓基线**：`origin/main = 4ad2245`（含 r297 `IMAGE_SOURCE` / `CANVAS_SPRITE_*` 接线）。
- **子模块基线 → 新指针**：`firmware/components/lume-render/lume-render-ext` 由 `850ec47` 推进至 **`845d3e0`**（已推送 `github.com/congduan/lume-render` `main`）。
- **原始证据目录**：`artifacts/r298/`（注：任务书验证节笔误写为 `artifacts/r297/`，但 `artifacts/r297/` 已存放 r297 原始证据，本轮全部落盘至 `artifacts/r298/` 以保留 r297 历史现场）。
- **红线遵守**：
  - **OFF / LVGL 零改动且逐字节同基线**：`artifacts/r298/off-byte-audit.txt` 实测 `bin_len = 3,052,304 B`，与 `artifacts/r290/off-baseline.bin` 比对仅 `appdesc`、末尾校验与 5 个已知时间戳偏移 `[982569, 982684, 982728, 982841, 982889]` 不同（`EXPECTED_OFFSETS_MATCH=True`）。
  - **默认 ON 严格 opt-in**：未使用静态层 API 的全部 83 个 app（含 `watchface`/`mario`/`breakout`/`counter`/`dashboard`/`launcher_grid`）零 PSRAM 分配、零静态层代码路径触发。
  - **ASCII 纪律**：主仓与子仓所有新增/编辑 C/H/JS 代码行 `non_ascii = 0`。
- **诚实边界（emu vs 真机 deferred）**：
  - 无真机验收；全部 M3 时延、PSRAM 水位与像素比对来自 `esp32sim`（8.000 s 仿真窗口、`--psram-mb 8`，线速口径启用 `--spi2-timing`）。真机 AMOLED 观感、总线仲裁与续航指标继续标记 **deferred to board bring-up**。

---

## 1. 先实证：四款目标 App Canvas 用法与基线热点核查

开工前逐行核读 `examples/{invaders,speedometer,dashboard,watchface}/app.js` 与 `lume_ui_bridge.h` / `lume_render_output.c`，并在基线 `4ad2245`（ON+PERF，`--spi2-timing`）复测（`artifacts/r298/baseline-spi2timing/`）：

1. **Wire op 现状**：`LUME_OP_CANVAS_SPRITE_DEFINE (18)` / `LUME_OP_CANVAS_SPRITE_DRAW (19)` 已在 r297 (`4ad2245`) 完成 ON 路径接线。
2. **`examples/invaders/app.js`**（480×480 单 Canvas + 3 个顶部 HUD Text）：
   - 静态背景实为单色 `#0F380F` + 绿色地面线（`y=436..438`, `392×2`），动态实体为 5×11 外星人精灵（`ctx.drawImage`）、炮台、子弹与 UFO。
   - **实证热点**：每帧 JS 构造一个覆盖全部 5 行编队的大包围盒 `union(fb, ofb)`（**`46,200 px`**，包含 4 条 14 px 行间空带 = `~18,480 px` 纯空白背景），在 JS 侧反复 `drawStatic` + `intersects` 裁剪循环，随后渲染层再执行一次 `o->canvas → s_pool->frame` 的 PSRAM→PSRAM 全量拷贝与 `s_pool->frame → DMA SRAM` 的 byte-swap 拷贝；同时因多矩形 `INVALIDATE` 逐条入队，单 tick 常被拆成两次 commit（`46,200 px` + `1,168 px`）。
   - **基线实测**：steady `frame_us = 2,448 / 2,826 µs`、`raster_us = 1,376 / 1,419 µs`、`flush_us = 4,676 / 4,684 µs`、`px p50 = 46,200`、`js_avg_ms = 14.08 ms`。
3. **`examples/speedometer/app.js`**（432×344 Canvas + 3 个原生 320px `Arc` 控件）：
   - Canvas 侧已采用首帧画表盘/刻度、稳态仅擦画指针 `[prev, box]` 的策略；3 个 320px 彩色环是独立原生 `LUME_NODE_ARC`（位于 Canvas 之上，非同 Canvas）。
   - **实证纠偏（重要）**：经坐标穷举与基线日志核对，r289 的多脏矩形 + `O(1)` 内孔剔除在 `speedometer` 稳态下**已 100% 剔除全部 3 个 Arc**（指针 261/261 角度 `max_r < 154`、`speedShown` `max_r = 115.9 < 154`、`tripKm` `y0 = 364 > ay1 = 360`）。真正仍在执行 6 次 320px `LUME_DRAW_ARC`（3 track + 3 value）的热点是 **`speedometer first_app`（`raster_us = 55,612 µs`，其中 ~40 ms 消耗在 320px Arc 全包围盒扫描）**；而稳态 p95（`1,842 µs`）主要来自 `tripKm` 未设固定高度（`LUME_SIZE_CONTENT`）导致每次文本刷新触发 `s_layout_dirty` 全树重排（~650 µs/次）。
4. **`examples/dashboard/app.js` / `examples/watchface/app.js`**：
   - `dashboard` 首页 `gaugeCards`（不透明 View）遮挡了绝大部分 Canvas，r293 遮挡剔除后稳态仅刷 `9,664–10,192 px`；`watchface` 稳态已在 `272 µs`（0.27 ms），严守纪律不碰。

---

## 2. 任务一：静态子图层烘焙（Retained Static Layer）+ Canvas 局部失效

### 2.1 设计抉择：方案 A vs 方案 B

| 维度 | 方案 A（引擎侧自动识别） | **方案 B（显式 API + 新 Wire Op，本轮采用）** |
|---|---|---|
| 原理 | 连续 N 帧哈希/比对区域 draw op 序列，不变则自动烘焙 | App 显式调用 `ctx.freezeStatic([x,y,w,h])` / `ctx.restoreStatic()` / `ctx.invalidateStatic()`，下发 `LUME_OP_CANVAS_LAYER_FREEZE (20)` |
| 对 `invaders` 有效性 | **失效**：`invaders` 每帧 `drawStatic(ctx, a)` 传入的裁剪矩形 `a` 随编队移动而变，draw op 参数序列每帧都不同，自动比对无法识别 | **精确可控**：首帧画完背景后显式冻结 playfield 子区 `(40,80,400,368)`（仅 `287.5 KiB` PSRAM） |
| 幽灵残影风险 | 高（跨帧启发式失配易漏清） | **数学可证零残影**：通过 `live_dyn` 与 `dirty_since_commit` 两个带状集合不变式严格保底 |
| 对 84 App 影响 | 全量侵入，存在回归风险 | **100% opt-in**：未使用 app 分配 0 B PSRAM、0 CPU 分支 |

### 2.2 架构与零残影不变式

1. **Wire ABI（`firmware/components/lume-ui-bridge/include/lume_ui_bridge.h` + `tests/bridge_protocol.c`）**：
   - 枚举尾部追加 `LUME_OP_CANVAS_LAYER_FREEZE = 20`，子操作 `LUME_CANVAS_LAYER_OP_FREEZE (0)` / `RESTORE (1)` / `INVALIDATE (2)`，PSRAM 预算上限 `LUME_CANVAS_STATIC_BUDGET = 480 * 480 * 2 = 460,800 B`；不改动 `sizeof(lume_ui_msg_t)`（仍 `<= 128 B`）。
2. **输出层实现（`firmware/components/lume-ui-bridge/lume_render_output.c`）**：
   - `out_static_layer_t` 仅在 `FREEZE` 时按冻结子区大小从 PSRAM 动态分配（同尺寸重冻结直接复用缓冲），在 `INVALIDATE` / `REMOVE` / `RESET` / `CREATE` 复用时释放归零。
   - **不变式 1（零残影恢复）**：`sl->live_dyn`（`lume_damage_bands_t`，同行相邻 `<= 16 px` 精灵自动合并为行带以防 55 个精灵溢出 32-band 上限）始终是当前 `o->canvas` 上相对 `sl->px` 被动态绘制修改像素的**严格超集**。`RESTORE` 仅从 `sl->px` 拷贝 `live_dyn` 覆盖区回 `o->canvas`，将 `live_dyn` 并入 `dirty_since_commit` 后清空 `live_dyn`（多次连续 `RESTORE` 幂等）。
   - **不变式 2（零漏刷提交）**：`sl->dirty_since_commit` 始终是自上次显示提交以来 `o->canvas` 变更像素的严格超集（含 `RESTORE` 擦除旧位 + 新帧动态绘制）。`CANVAS_INVALIDATE` 到达时一次性原子转存至 `sl->commit_bands`（消除多矩形 `INVALIDATE` 拆分双帧），`CLEAR` 保守置 `valid = 0`。
   - **Opt-in 直通零拷贝刷屏 + 小带优先排布**：仅对启用了 `static_layer` 且顶层无遮挡控件相交的全屏 Canvas 带，直接从 `o->canvas` 流式送入 `s_slice_flush`（跳过冗余的 `o->canvas → s_pool->frame` PSRAM 拷贝，并在 `copy_frame()` / `transition_start_cover()` 时按需 `render_sync_frame_if_needed()` 同步 `s_pool->frame`）；两两不相交的静态层脏带按面积从小到大提交，把最大的外星人行带留进异步 GDMA 尾声。
3. **JS 接入（零 OFF 字节影响）**：
   - `lume_engine.c` 在 `#if CONFIG_LUME_RENDER_ENGINE` 下注册 `lume.canvasLayerFreeze` 并注入极小 `Canvas` 包装 shim（不改 `prelude.js`，从而不改 OFF 构建的 `lume_scripts.c`）。
   - `examples/invaders/app.js` 按需调用 `ctx.freezeStatic(40, 80, 400, 368)` 与 `ctx.restoreStatic()`，在 OFF / 宿主模拟器无此方法时自动回退原 `drawStatic` 逻辑；同步运行 `node tools/playground/build.mjs` 保持 `website/playground/` 一致。

### 2.3 预期 vs 实测对账（`invaders`）

- **预期**：背景烘焙 + 行带级精确脏区（`46,200 → ~24,400 px`，`-47%`）+ 跳过冗余 PSRAM→PSRAM 拷贝，预期稳态 `raster_us` 降幅 **-50~70%**。
- **实测对账**：`invaders` 稳态 `raster_us` p50 由 **`1,376 → 679 µs`（-50.7%）**、p95 由 **`1,419 → 719 µs`（-49.3%）**，达成 `-50%` 以上目标；同时 `frame_us` p50 由 **`2,448 → 1,447 µs`（-40.9%）**、`flush_us` p50 由 **`4,676 → 2,623 µs`（-43.9%）**、JS 侧 `js_avg_ms` 由 **`14.08 → 9.60 ms`（-31.8%）**。

---

## 3. 任务二：Arc 扫描加速（`speedometer`）

### 3.1 方案评估与选型

1. **方案 1（Arc 缓存入静态层）**：放弃。`speedometer` 的 3 个 320px 环为独立原生 `Arc` 控件而非同 Canvas；若缓存 RGB565A8 位图需 `3 × 320 × 320 × 3 ≈ 921 KB` PSRAM 且动态进度 Arc 仍需重绘。
2. **方案 2（对称/扫描线跨度跳过，本轮采用）**：在 `lume-render-ext/src/lume_render.c`（仅 ON 编入，OFF 零改动，0 B PSRAM）实现 `lume_render_arc_fast()` / `lume_render_ring_fast()`：
   - 每条扫描线用 2 次整数开方求出精确外边界 `dx_out = isqrt((r_out+1)^2 - dy^2 - 1)` 与内孔边界 `dx_hole = isqrt((r_in-1)^2 - dy^2 - 1)`，跳过 94%+ 空白外区与内孔（320px 宽 5px 环从 ~88,000 px 迭代降至 ~5,000 px）；
   - 仅在 `|dy8 - eay| < hw8 + 256` 的端点帽行（~7/320 行）合并 Cap A/B 跨度，其余 ~96% 行完全跳过端点距离计算；
   - 角度半平面叉积 `crossA`/`crossB` 在跨度内增量步进（`crossA -= sa, crossB += sb`），并以 32 位 CLZ 引导的 `arc_isqrt_fast()`（Xtensa `NSAU` 单指令）替代 64 位高位空移。
3. **方案 3（半径-coverage 查表）**：放弃。单组 `(r, width)` 2D LUT 需 ~100 KB PSRAM，性价比远低于 0 B PSRAM 的扫描线跨度跳过。

### 3.2 `speedometer` 实测前后对比与诚实归因

- **宿主机 6×320px Arc 基准**（`artifacts/r298/r298-arc-fast-host.txt`）：`0.495 ms → 0.232 ms`（**2.13×，-53.1%**），672 组穷举用例 **100.0000% bit-exact**。
- **`esp32sim --spi2-timing` `speedometer first_app`**：`raster_us` 由 **`55,612 → 21,884 µs`（-60.6%，净省 33.7 ms）**，`frame_us` 由 **`56,998 → 23,256 µs`（-59.2%，逼近 40 MHz QSPI 23.04 ms 理论线速极限）**。
- **`esp32sim --spi2-timing` `speedometer steady`**：`raster_us` p50 `847 → 853 µs`（+0.7%）、p95 `1,842 → 1,547 µs`（-16.0%）。稳态 p50 未下降 `-30%` 的实证根因如 §1 所述：**r289 内孔与紧包围盒剔除已在稳态剔除了 3/3 个 Arc（稳态 0 次 Arc 光栅化）**，剩余稳态 p95 热点为 `tripKm` `LUME_SIZE_CONTENT` 文本触发的 `s_layout_dirty` 全树重排（留待后续专门一刀处理，不越界改动通用布局逻辑）。

---

## 4. 任务三：全量验证（原始输出 `artifacts/r298/`）

### 4.1 M3 `--spi2-timing` 前后对比（`artifacts/r298/m3-compare.csv`）

| App | 阶段 | 基线 `frame_us` (p50/p95) | **r298 `frame_us` (p50/p95)** | `Δ frame` (p50/p95) | 基线 `raster_us` (p50/p95) | **r298 `raster_us` (p50/p95)** | **`Δ raster` (p50/p95)** | `flush_us` p50 (基线→r298) | `px` p50 (基线→r298) |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **invaders** | **steady** | 2,448 / 2,826 | **1,447 / 1,745** | **-40.9% / -38.3%** | 1,376 / 1,419 | **679 / 719** | **-50.7% / -49.3%** | 4,676 → **2,623** (-43.9%) | 46,200 → **24,416** (-47.2%) |
| **speedometer** | **first_app** | 56,998 | **23,256** | **-59.2%** | 55,612 | **21,884** | **-60.6%** | 23,359 → 23,345 | 230,400 → 230,400 |
| **speedometer** | **steady** | 920 / 1,990 | **926 / 1,819** | +0.7% / -8.6% | 847 / 1,842 | **853 / 1,547** | +0.7% / -16.0% | 1,258 → 1,258 | 12,288 → 12,288 |
| **dashboard** | **steady** | 2,533 / 2,794 | **2,552 / 2,773** | +0.8% / -0.8% | 2,300 / 2,519 | **2,304 / 2,335** | +0.2% / -7.3% | 1,137 → 1,132 | 10,148 → 10,148 |
| **watchface** | **steady** | 324 / 332 | **322 / 330** | -0.6% / -0.6% | 272 / 280 | **269 / 277** | -1.1% / -1.1% | 168 → 167 | 1,536 → 1,536 |
| **counter** | **first_app** | 22,765 | **22,766** | +0.0% | 16,296 | **16,414** | +0.7% | 23,310 → 23,309 | 230,400 → 230,400 |
| **launcher_grid** | **first_app** | 22,376 | **22,374** | -0.0% | 19,138 | **19,167** | +0.2% | 23,303 → 23,297 | 230,400 → 230,400 |

> 注：`invaders` 稳态 `est_fps` 由 `25.0 → 14.3`（提交数 `126 → 70`）是因为消除了原双矩形 `INVALIDATE` 拆帧（原先每次 60 ms 游戏 tick 被拆成 `46,200 px` + `1,168 px` 两次 commit 虚高计数，现恢复为每游戏 tick 1 次完整原子提交，与 `period = 60 ms` 匹配且 8 s 内实际前进多 +5 个游戏拍，`DESCEND row=2` 从 `7,222 ms` 提前至 `6,970 ms`）。

### 4.2 像素 Bit-Exact 与零残影证据

| 对象 | 对照基线 | 结果 | 原始证据 |
|---|---|---|---|
| **counter** | r296 ON & r297 ON | **100.0000%（diff = 0 / 230,400）** | `artifacts/r298/bit-exact-4anchors.csv` |
| **dashboard** | r296 ON & r297 ON | **100.0000%（diff = 0 / 230,400）** | `artifacts/r298/bit-exact-4anchors.csv` |
| **watchface** | r296 ON & r297 ON | **100.0000%（diff = 0 / 230,400）** | `artifacts/r298/bit-exact-4anchors.csv` |
| **launcher_grid** | r296 ON & r297 ON | **100.0000%（diff = 0 / 230,400）** | `artifacts/r298/bit-exact-4anchors.csv` |
| **speedometer** | r294 ON（标准无 `--spi2-timing`） | **100.0000%（diff = 0 / 230,400）** | `artifacts/r298/emu-on/speedometer/tft.png` |
| **speedometer** | `--spi2-timing` 基线 | 3×320px Arc 环区 `r=152..164` **diff = 0**；全部 871 diff px 均位于指针 `r<135`（`first_app` 提前 33.7 ms 致 8.000 s 指针相位差 1 拍） | `artifacts/r298/after-spi2timing/speedometer/tft.png` |
| **invaders** | 60 帧逐帧主机对照 + emu 像素统计 | **60/60 连续帧 100.0000%（0 diff px，零残影）**，含水平移动、下沉 30 px、击杀、子弹穿越地面线与消失；emu 终帧地面线 `784 / 784 px` 完全一致、精灵像素数吻合单帧动画奇偶、零残影（8.000 s 终帧因 JS 提速 31.8% 编队超前 +5 拍） | `artifacts/r298/r298-static-layer-host.txt`, `artifacts/r298/after-spi2timing/invaders/tft.png` |

### 4.3 五维固件尺寸与 PSRAM/DIRAM 台账

| 配置 | Flash Code (B) | Flash Data (B) | DIRAM (B) | IRAM (B) | 总镜像 (B) | 对比基线 / 校验 |
|---|---:|---:|---:|---:|---:|---|
| **OFF 默认（r290/r297 基线）** | 2,055,728 | 855,204 | 247,191 | 16,384 | 3,052,187 | `3,052,304 B` |
| **OFF 默认（r298 终态）** | **2,055,728 (+0)** | **855,204 (+0)** | **247,191 (+0)** | **16,384 (+0)** | **3,052,187 (+0)** | **`EXPECTED_OFFSETS_MATCH=True`（逐字节同基线）** |
| **ON（r297 基线）** | 1,782,608 | 611,124 | 146,023 | 16,384 | 2,534,763 | — |
| **ON（r298 终态）** | **1,790,836 (+8,228)** | **612,100 (+976)** | **146,031 (+8)** | **16,384 (+0)** | **2,543,967 (+9,204)** | 仍较 OFF 净省 `-508,220 B` |
| **ON+PERF（r297 基线）** | 1,786,552 | 611,876 | 152,507 | 16,384 | 2,539,543 | — |
| **ON+PERF（r298 终态）** | **1,795,168 (+8,616)** | **612,852 (+976)** | **152,515 (+8)** | **16,384 (+0)** | **2,549,135 (+9,592)** | `artifacts/r298/build-on-perf.txt` |

- **运行期 PSRAM / DMA 台账**：
  - `invaders`（启用 `freezeStatic(40, 80, 400, 368)`）：静态层缓冲 **`294,400 B`（287.5 KiB）** + 结构/元开销共 `psram_min_free` 增量 `-301,936 B`（`3,722,188 → 3,420,252 B`，余量仍 `> 3.26 MiB`）；`dma_min_free = 65,972 B`（与基线持平）。
  - 非 opt-in app（`speedometer`/`dashboard`/`watchface`/`counter`/`launcher_grid`）：静态层 PSRAM 分配 **`0 B`**（`psram_min_free` 变动仅在 `-0.9 ~ -10.9 KiB`，来自 `out_pool_t` 中 384 B `cmd_direct_canvas` 与 ON-only 极小 JS shim 对象）。

### 4.4 全量回归矩阵

| 检查项 | 结果 | 原始日志 |
|---|---|---|
| `scripts/r290_c_sweep.sh`（含 `tests/bridge_protocol.c` 新 ABI 断言） | **13 / 13 `rc=0` PASS** | `artifacts/r298/c-sweep.txt` |
| `tests/r298_static_layer.c`（PSRAM 生命周期 + 60 帧零残影 + 直通懒同步） | **ALL PASS（0 泄漏 / 0 残影）** | `artifacts/r298/r298-static-layer-host.txt` |
| `tests/r298_arc_fast.c`（672 组穷举 bit-exact + 6×320px 基准） | **ALL PASS（0 diff / 2.13×）** | `artifacts/r298/r298-arc-fast-host.txt` |
| `tests/r297_payload.c`（payload 所有权回归） | **PASS（allocs=9 frees=8）** | `artifacts/r298/r297-payload-host.txt` |
| `lume-render-ext/tests/run_all.sh`（子模块独立 CTest + `hello_ppm`） | **7 / 7 PASS + hello_ppm PASS** | `artifacts/r298/lume-render-ext-tests.txt` |
| 全量 JS 宿主单测（`for f in tests/*.js`） | **`JS_SWEEP total=141 pass=141 fail=0`** | `artifacts/r298/js-sweep.txt` |
| CLI 单测（`npm test --prefix tools/lume`） | **90 pass / 0 fail** | `artifacts/r298/npm-test.txt` |
| 网站/API 契约检查（`scripts/check_website.py`） | **81 cards / 176 APIs PASS** | `artifacts/r298/website-check.txt` |
| `lume check examples/counter`（ON） | **PASS (4 steps, 0 failed; exit 0)** | `artifacts/r298/check-counter.txt` |
| `lume check examples/dashboard`（ON） | **PASS (4 steps, 0 failed; exit 0)** | `artifacts/r298/check-dashboard.txt` |
| OFF 逐字节校验（`off_byte_audit.py`） | **`EXPECTED_OFFSETS_MATCH=True`** | `artifacts/r298/off-byte-audit.txt` |
| 新增/修改代码 ASCII 扫描 | **main = 0, submodule = 0** | 本轮脚本校验 |
