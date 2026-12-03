# r287 K5 后续 — M1 指令数 A/B 记分板 + 像素差异归因收敛 + 84 App 全量像素审计

## 0. 基线与工作纪律

- 基线：`origin/main = 397f2ca`（开工前 `git fetch origin` 核对无新远端 commit），主仓 `main` 实施。
- 磁盘约束下复用 `firmware/build/`（未 `fullclean`），仅重编过时的 `quickjs.c.obj` 以与 `r286` 基线对齐（重编后 OFF 逐字节匹配 `2,055,728 / 855,204 / 247,191 / 16,384`）；option-on 镜像使用 `artifacts/r286/sdkconfig.lume-render-psram` 独立目录构建，未修改仓库自带 `sdkconfig*`。
- 红线遵守：默认 OFF（LVGL）行为零改动，所有修改严格限于 `CONFIG_LUME_RENDER_ENGINE=y` 路径、仅由 option-on 调用的 `static inline` 填充原语及文档；未改 wire 协议 / ABI / `examples/` / `runtime/` / vendored 组件。
- 真机验收一律 deferred；本报告全部指令数与像素证据均来自 `esp32sim`（8.000 s 仿真口径）与宿主测试，不冒充真机。

---

## 1. 任务一（主）：M1 指令数 A/B 记分板（OFF vs ON，同口径实测）

口径：基于当前 `397f2ca` 同源编译的 OFF 与 ON（PSRAM 可运行配置）双镜像，使用同一 `esp32sim`（`tools/emu/.cache/bin/esp32sim`）、同一 S3 ROM ELF（`esp32s3_rev0_rom.elf`）、`--board lume-amoled216`、`--max-seconds 8`，读取 `serial.log` 末行 `[emu] stop: Halted — core0 <N> + core1 <M> insns`。原始输出：`artifacts/r287/m1-scoreboard.csv`、`artifacts/r287/emu-{off,on-base,on}/<app>/serial.log`。

### 1.1 四基准 App 记分板（含 r286 原样 ON 基线与 r287 收敛后 ON）

| App | OFF (LVGL) Core0 + Core1 = Total | ON 基线 (r286) Core0 + Core1 = Total | 基线倍率 (Core0 / Total) | ON r287 (修复+优化后) Core0 + Core1 = Total | r287 倍率 (Core0 / Total) | Exact % (基线 → r287) |
|---|---:|---:|---:|---:|---:|---:|
| **counter** | 157,788,020 + 61,395,049 = **219,183,069** | 90,885,375 + 60,474,438 = **151,359,813** | 1.74× / 1.45× | 90,571,732 + 60,826,490 = **151,398,222** | **1.74× / 1.45×** | 77.96% → **98.37%** |
| **dashboard** | 216,726,682 + 112,566,435 = **329,293,117** | 172,225,165 + 111,001,146 = **283,226,311** | 1.26× / 1.16× | 135,232,527 + 110,312,482 = **245,545,009** | **1.60× / 1.34×** | 96.79% → **97.22%** |
| **watchface** | 370,167,705 + 111,268,499 = **481,436,204** | 247,622,286 + 110,235,967 = **357,858,253** | 1.50× / 1.35× | 231,996,379 + 110,378,422 = **342,374,801** | **1.60× / 1.41×** | 99.41% → **99.46%** |
| **launcher_grid** | 191,620,064 + 107,485,600 = **299,105,664** | 108,154,826 + 106,448,435 = **214,603,261** | 1.77× / 1.39× | 105,614,658 + 106,483,613 = **212,098,271** | **1.81× / 1.41×** | 79.93% → **97.50%** |
| *controls_demo (对照)* | 179,776,513 + 93,919,860 = **273,696,373** | 210,010,062 + 93,024,899 = **303,034,961** | *0.86× / 0.90×* | 177,521,488 + 93,165,479 = **270,686,967** | **1.01× / 1.01×** | 91.87% → **97.81%** |

*(注：倍率定义 = `OFF / ON`，>1.00× 表示 ON 消耗更少指令。OFF 侧四基准计数与 r274 worktree 基线逐项差 ≤1 条指令。)*

### 1.2 性能归因（诚实边界）

1. **Core 0（UI 布局/光栅/刷屏）全面领先，静态/低频场景收益最大**：`counter` **1.74×**（-42.6%）、`launcher_grid` **1.81×**（-44.9%）、`dashboard` **1.60×**（-37.6%）、`watchface` **1.60×**（-37.3%）。Core 1 为 QuickJS-NG 引擎，双口径指令数基本持平（差距 <1.5%），因此总指令倍率在 **1.34×–1.45×**。
2. **实证发现并修复的两个 option-on 性能缺陷**：
   - 接入 `LUME_ATTR_RADIUS` 后首轮测试暴露：`lume_raster_fill_rounded_rect()` 对 480×480 整屏圆角容器逐像素执行 4 次分支与 64 位乘法，导致 `controls_demo` Core 0 从 210M 暴涨至 377.9M，且 `launcher_grid` 启动期因 Core 0 阻塞超 100 ms 触发 Queue A 溢出并回退 `<home>`。
   - 同时 `lume_ui_bridge_drain()` 每 5 ms tick 只要 `s_dirty` 即触发整帧提交，启动期与连续属性更新期间产生大量冗余整屏提交。
   - **修复**：在 `lume_raster.h` 改为数学上**逐位等价**的按行 span + 32 位双像素填充（每个圆角行仅 1 次 `isqrt`，宿主 `tests/lume_render.c` 逐像素一致），并在 `lume_render_output.c` 对齐 `CONFIG_LUME_REFRESH_PERIOD_MS`（33 ms）刷新节拍（`LUME_OP_FIRSTFRAME` 立即提交）。修复后 `dashboard` Core 0 从 172.2M 降至 **135.2M**（1.26× → 1.60×），`controls_demo` 从 210.0M（基线）/ 377.9M（fix1）降至 **177.5M**（反超 LVGL 的 179.8M）。
3. **为何尚未达到「全场景压倒性倍率」**：`lume_render_output_commit()` 仍对每次 dirty 刷新执行**整屏 480×480 清屏 + 整屏重绘 + 整屏 QSPI DMA 刷屏**（无局部 dirty-band 提交）。因此高频小区域动画（如 `controls_demo` 每 200 ms 更新 320×12 进度条）仍只有 1.01×，全量 82 个跑通 app 中有 11 个高频小改/高频 Canvas 动画 app 指令数仍高于 LVGL（详见 §3.2）。M3 dirty-repaint p50/p95 与局部带刷屏仍属 K5 续刀项。

---

## 2. 任务二：`counter` 像素差异归因收敛（77.96% → 98.37%）

### 2.1 根因归因与代码修复清单

通过对比 `artifacts/r286/emu-{off,on}/counter/tft.png`、`emu-diff-counter.png`、wire 消息流（`tests/lib/prelude_runner.js`）以及 `dashboard` / `controls_demo` / `launcher_grid` 差异图，定位到 7 项 option-on 实现缺陷并逐项修复：

| # | 缺陷类别 | 定位文件 | 现象与根因 | 修复 |
|---|---|---|---|---|
| 1 | **子节点挂载序错乱** | `lume_render_output.c` | `counter` 先 `CREATE` `card`（id=4）再创建 header（id=11），后经 `LUME_ATTR_PARENT` 按 `[header, card, footer]` 挂载到 root；`apply_attr` 未把被挂节点移至 `s_pool->order[]` 尾部，导致 `card` 排在 header 之上（贡献约 19% 全屏差异） | `order_move_tail(id)` 同步 `LUME_ATTR_PARENT` 挂载序，与 LVGL `lv_obj_set_parent()` 追加序一致 |
| 2 | **`LUME_ATTR_RADIUS` 未接线** | `lume_render_output.c` | `out_node_t.radius` 与 `LUME_DRAW_ROUNDED_RECT` 已存在但 `apply_attr` 未处理 `LUME_ATTR_RADIUS`，导致 `counter` 卡片/胶囊按钮、`dashboard` 卡片/标签、`controls_demo` 开关/进度条、`launcher_grid` 436px 圆形表盘全部退化为直角 | `apply_attr` 接线 `LUME_ATTR_RADIUS` 并限幅至 `uint16_t` |
| 3 | **按钮文字垂直居中硬编码 `20`** | `lume_render_output.c` | `expand()` 用 `(r->h - 20) / 2` 计算按钮标题 `y`，而 14 px 字体 `line_height = 16`，导致 `Add one`、`Dark`/`Light`、`GAUGE`/`TRACE`/`SYSTEM` 全部上移 2 px | 改为 `f->line_height` 居中并裁剪 `c.h` 至按钮底边 |
| 4 | **`LUME_DRAW_IMAGE` 误用色键透明** | `lume_render.c` / `lume_render.h` | `LUME_DRAW_IMAGE` 调用 `lume_raster_blit()` 跳过 `0x0000` 黑色像素，而 `lv_canvas` 是不透明 RGB565；导致 `controls_demo` 滑块黑色画布变透明（贡献 ~5.8% 差异） | 改为按行裁剪的不透明 `memcpy`（同步加速 Canvas 合成） |
| 5 | **`Text` 背景色与内边距缺失** | `lume_render_output.c` | `LUME_LAYOUT_NODE_TEXT` 未绘制 `o->has_bg`，且未扣除 `pad_* + border_width` 内缩 | 补 `if (o->has_bg) push_rect(...)` 与内边距裁剪 |
| 6 | **`Arc` 角度截断与 `BG_COLOR` 分流** | `lume_render_output.c` | `arc_start/end` 为 `uint8_t`（≥256° 回绕）；`BG_COLOR` 未按 LVGL 重定向至 `arc_color`；`span==0` 未按 360° 处理；半径未取中心线 | 扩为 `int16_t`，补齐 `BG_COLOR` 分流、360° 整圆与中心线半径 |
| 7 | **其它通用正确性修复** | `lume_render_output.c` / `lume_ui_bridge.c` | `TRANSLATE_X/Y_PCT` 漏乘 `LUME_LAYOUT_PCT()`（0.01% 基点）；`apply_remove()` 未递归删子树；option-on 未释放忽略的 `image_pixels` 且未给 `LUME_OP_RAYCAST_BARRIER` 释放信号量 | 逐项补齐（全在 `#if CONFIG_LUME_RENDER_ENGINE` 内） |

### 2.2 `counter` 及对照组修复前后对比

| App | r286 基线 Exact % (MAE) | r287 修复后 Exact % (MAE) | 提升 |
|---|---:|---:|---:|
| **counter** | 77.96% (6.83) | **98.37% (0.46)** | **+20.41 pp** |
| **dashboard** | 96.79% (1.07) | **97.22% (0.69)** | +0.43 pp |
| **controls_demo** | 91.87% (2.82) | **97.81% (1.35)** | **+5.94 pp** |
| **watchface** | 99.41% (0.08) | **99.46% (0.07)** | +0.05 pp |
| **launcher_grid** | 79.93% (3.24) | **97.50% (0.50)** | **+17.57 pp** |

### 2.3 `counter` 剩余 1.63%（3,752 px）逐像素归因（0 未解释像素）

按区域统计 `artifacts/r287/emu-{off,on}/counter/tft.png`：
- **纯文字 1-LSB RGB565 抗锯齿舍入差**：`header_text`（554 px, max Δ=9）+ `card_text`（825 px, max Δ=9）+ `footer_text`（359 px, max Δ=9）= **1,738 px（0.75%）**。属 `lume_raster_blend` 直接 5/6/5 通道混合 vs LVGL RGB888→RGB565 舍入差，肉眼不可辨。
- **LVGL 默认 `lv_button` 主题投影 + 按钮圆角边缘**：`add_one_btn`（1,030 px）+ `dark_light_pill`（816 px，含 `"Dark"` 居中 1 px 整数舍入）= **1,846 px（0.80%）**。LVGL 默认深色主题在 `lv_button` 下方绘制 2 px 投影带，option-on 未复刻 LVGL 主题装饰。
- **硬边圆角 vs LVGL 1 px 圆角抗锯齿**：`root_corners`（92 px）+ `card_corners`（76 px）= **168 px（0.07%）**。
- **未解释像素**：**0 px**。

以上未实现的 LVGL 语义均已登记至 `docs/KNOWN-SIMPLIFICATIONS.md`（r287 段）。

---

## 3. 任务三：全量 84 App 像素 diff 审计（零未解释回归）

扫描 `examples/` 共 85 个子目录，排除容器目录 `examples/games/`（无 `app.js`）后得 **84 个可执行入口**（清单见 `artifacts/r287/app-inventory-84.txt`，与 r283 84-app 口径一致）。全部 84 app 均以同一 8 s `esp32sim` 流水线完成 OFF vs ON 双跑（总耗时 1,066.8 s），原始总表：`artifacts/r287/pixel-ab-84.csv`，全部 `<90%` app 拼图：`artifacts/r287/emu-lt90-sheet{0,1}.png`。

### 3.1 Exact % 分布（84/84 全覆盖）

| 区间 | App 数量 | 占比 |
|---|---:|---:|
| ≥ 99% | **22** | 26.2% |
| 95% – 99% | **43** | 51.2% |
| 90% – 95% | **4** | 4.8% |
| 75% – 90% | **6** | 7.1% |
| 50% – 75% | **1** | 1.2% |
| < 50% | **8** | 9.5% |
| **合计 ≥ 90%** | **69 / 84** | **82.1%** |
| **合计 ≥ 95%** | **65 / 84** | **77.4%** |

运行状态：**零 ON 独占崩溃/失败**（82/84 双跑 `rc=0`；`aurora_clock` 与 `settings` 在 OFF 与 ON 中均因 Core 1 启动耗时 >8 s 未在窗口内完成第 2 次 `app eval ok`，其中 `settings` 截屏已达 97.23% exact）。

### 3.2 82 个正常跑通 App 的指令数倍率分布

- **Core 0（OFF / ON）**：min `0.40×` / p25 `1.18×` / **median `1.71×`** / p75 `1.79×` / max `2.30×`；**71 / 82** 个 app 上 ON 更省指令。
- **Total（OFF / ON）**：min `0.45×` / p25 `1.11×` / **median `1.38×`** / p75 `1.44×` / max `1.97×`；**71 / 82** 个 app 上 ON 更省指令。
- 剩余 11 个 ON 偏慢的 app 均为高频小区域刷新或高频 Canvas 动画（因 option-on 尚缺 dirty-band 局部刷屏）。

### 3.3 全部 15 个 `<90%` App 归因队列（0 未解释回归）

| # | App | Exact % | MAE | 归因类别 | 实证根因（对照 PNG + serial.log + KNOWN-SIMPLIFICATIONS） |
|---|---|---:|---:|---|---|
| 1 | `skycombat` | 0.00% | 18.51 | 高频 Canvas 背压 / 转场覆盖 | 20 Hz Canvas 动画在 **OFF 与 ON 均**触发 Queue A 丢帧（62 条）；OFF 卡在 `<home>` 转场快照未 reveal，ON 无转场层已渲染星空画布 |
| 2 | `plasma` | 0.05% | 18.88 | 高频 Canvas 背压 / 转场覆盖 | 同上（OFF/ON 均丢 64 条画布记录）；OFF 停留在 `<home>` 快照，ON 已渲染 plasma 画布 |
| 3 | `dashboard_round` | 0.06% | 19.65 | 高频 Canvas 背压 / 转场覆盖 | 同上（Core 0 均满载 ~1.3B insns）；OFF 停留在 `<home>` 快照，ON 渲染深色画布 |
| 4 | `archive_view` | 0.06% | 19.65 | **既有双端 Core 1 崩溃** | **OFF 与 ON 均**在 `JS_CallInternal` 触发同一 `LoadProhibited read 0x06060400` 复位（`rst:0xc`），非 option-on 回归；复位后 OFF 显示 `<home>`，ON 软复位后 `render flush DMA buffer/sem alloc failed` |
| 5 | `raycast` | 8.40% | 28.86 | K5 延后 wire op（r286） | `LUME_OP_RAYCAST_RENDER` 未接线（barrier 已放行无死锁；HUD 与小地图一致，3D 画布为黑） |
| 6 | `scroller` | 25.37% | 123.14 | K5 延后 wire op（r286） | `LUME_OP_CANVAS_SPRITE_DEFINE/DRAW`（`retainImage`/`drawImage`）未接线；顶栏与底部按钮一致 |
| 7 | `aurora_clock` | 31.37% | 6.63 | **既有双端 >8 s 启动超时** | `off=1, on=1`，Core 1 启动计算 >1.27B insns 超过 8 s 窗口；OFF 尚黑屏，ON 已画外环 |
| 8 | `minesweeper` | 42.95% | 29.66 | K5 延后 wire op（r286） | `LUME_OP_CANVAS_SPRITE_DEFINE/DRAW` 未接线；顶栏与 `RESTART` 按钮一致 |
| 9 | `luna` | 66.63% | 36.78 | K5 延后 wire op（r286） | `LUME_OP_IMAGE_SOURCE`（`Image()`）未接线；星空、圆形容器与文字一致，缺月球位图 |
| 10 | `abc123` | 77.07% | 56.88 | K5 延后 wire op（r286） | `LUME_OP_IMAGE_SOURCE`（`lume.svg` → `Image()`）未接线；底部文案一致，缺大字母 `A` |
| 11 | `sokoban` | 80.84% | 13.10 | K5 延后 wire op（r286） | `LUME_OP_CANVAS_SPRITE_DEFINE/DRAW` 未接线；顶栏与 3 个按钮一致 |
| 12 | `keyboard_demo` | 81.32% | 4.29 | 缺父容器溢出裁剪（r287） | `shell.Keyboard` 行容器未设宽高（取默认 130×130）；LVGL 默认裁剪溢出按键（仅露 `F G H`/`C V B`），`lume-render` 未做父框裁剪而完整绘出全部三行 |
| 13 | `wordle` | 82.99% | 2.96 | 缺父容器溢出裁剪（r287） | 同 `keyboard_demo` 的 `shell.Keyboard` 未裁剪溢出（外加 1 px 格子边框） |
| 14 | `games_2048` | 86.59% | 23.58 | 非确定性 RNG（非渲染差异） | 棋盘/配色/圆角/字体完全一致，仅 `Math.random()` 初始生成方块落点不同（`4,2` vs `2,2`） |
| 15 | `lcd_dual` | 87.84% | 2.84 | K5 延后 wire op（r286） | `LUME_OP_CANVAS_PATH_DEFINE/DRAW`（`retainPath`/`drawPath`）未接线；标题、青蛙与按钮一致 |

### 3.4 K5 收尾清单（按影响面排序）

1. **P0（影响 7 个 app <90%）**：在 `lume_render_output.c` 补齐 4 类延后 wire op：`LUME_OP_IMAGE_SOURCE`（2 app）、`LUME_OP_CANVAS_SPRITE_DEFINE/DRAW`（3 app）、`LUME_OP_CANVAS_PATH_DEFINE/DRAW`（1 app）、`LUME_OP_RAYCAST_RENDER`（1 app）。
2. **P0（影响性能倍率与高频动画）**：实现局部 dirty-band 合成与局部 QSPI 刷屏（M3 dirty-repaint p50/p95），解决高频小改/动画 app 的整屏刷屏开销。
3. **P1（影响 2+1 个 app）**：增加父容器矩形裁剪（解决 `keyboard_demo`、`wordle`、`controls_demo` `Progress` 溢出语义一致）。
4. **P2（视觉精修）**：补齐 `LUME_ATTR_BORDER_COLOR` 边框绘制、`LUME_ATTR_OPACITY` 透明度混合、可选圆角 1 px AA 与卷动偏移裁剪。

---

## 4. 全量回归与构建双口径验证（原始日志 `artifacts/r287/`）

### 4.1 固件双口径尺寸

| 配置 | Flash Code (B) | Flash Data (B) | DIRAM (B) | IRAM (B) | 原始日志 |
|---|---:|---:|---:|---:|---|
| **OFF 默认 `sdkconfig`（基线）** | **2,055,728** | **855,204** | **247,191** | **16,384 / 16,384 (0 free)** | `build-off-head.txt` |
| **OFF 默认 `sdkconfig`（r287 终态）** | **2,055,728 (+0)** | **855,204 (+0)** | **247,191 (+0)** | **16,384 / 16,384 (+0)** | `build-off-final.txt` |
| **ON `sdkconfig.lume-render-psram`（r286 基线）** | 2,057,756 | 900,372 | 212,119 | 16,384 / 16,384 (0 free) | `build-on-baseline.txt` |
| **ON `sdkconfig.lume-render-psram`（r287 终态）** | **2,059,068 (+1,312)** | **900,372 (+0)** | **212,127 (+8; -35,064 vs OFF)** | **16,384 / 16,384 (+0)** | `build-on-fix2.txt` |

OFF 逐字节保住（总镜像大小 3,052,187 B 不变）；ON 增量仅 +1,312 B Flash Code / +8 B DIRAM / 0 B IRAM，DIRAM 仍较 OFF 净省 **35,064 B（-34.2 KiB）**。

### 4.2 测试矩阵

- **C host sweep（`artifacts/r287/c-sweep.txt`）**：**10 / 10 PASS**（`lume_render`、`lume_render_text`、`lume_render_layout`、`lume_render_hit`、`lume_touch_raw`、`bridge_protocol`、`canvas_aa`、`canvas_aa_quality`、`canvas_blit`、`canvas_prims` 全部 `rc=0`）。
- **JS host sweep（`artifacts/r287/js-npm-lume-check.txt`）**：**`JS_SWEEP total=140 fail=0`**（无需改动任何 guard allowlist）。
- **CLI 单测**：`npm test --prefix tools/lume` — **`# tests 90 / # pass 90 / # fail 0`**。
- **端到端 `lume check`（完整 emu + R1–R7）**：
  - `node tools/lume/lume.js check examples/counter` → **`RESULT: PASS (4 steps, 0 failed; exit 0)`**
  - `node tools/lume/lume.js check examples/dashboard` → **`RESULT: PASS (4 steps, 0 failed; exit 0)`**
