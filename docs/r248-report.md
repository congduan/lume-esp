# r248 简报战报 — rendering backlog #6 收口：dashboard 静态几何早已迁 retained paths

基线 HEAD：`origin/main = 33b594b`（2026-11-29，含 r247），worktree
`/tmp/lume-r248-wt`，分支 `r248-backlog6-retained-paths`。实施岗，无真机验收。
本轮没有改任何 `examples/` 代码：先实证发现派发前提已经过时，按「假设可能错先实证、
收益为负就不迁」收轮。

## 1. 先实证再定案（避免假设）

逐项通读 `examples/dashboard/app.js` 全文，并按 `onDraw()`（L131 起）及其调用到的
`drawGauge` / `drawTrace` / `drawSystem` 列出每帧几何：

| 页面 | 几何来源 | 段数 | 每帧还是一次性 |
|---|---|---|---|
| GAUGE | `STATIC_LINES[0]` 标题下分隔线 | 1 | 一次性 `retainSegments`，每帧 `drawPath` 回放 |
| GAUGE | 3 轴迷你条 `ctx.fillRect` | 3 | 每帧，依赖实时 IMU 值 |
| GAUGE | 原生 `Arc` 电量环 `battArc` | 0（canvas 层） | LVGL widget，非 canvas 几何 |
| TRACE | `STATIC_LINES[1]` 5+5 网格 | 10 | 一次性 `retainSegments`，每帧 `drawPath` 回放 |
| TRACE | `shell.Sparkline` 3 轴实时曲线 | 每个采样点一段 | 每帧，依赖 `view().trace` 实时值 |
| SYSTEM | `STATIC_LINES[2]` 9 条行分隔线 | 9 | 一次性 `retainSegments`，每帧 `drawPath` 回放 |

结论：**dashboard 的静态线段几何在 r49 就已迁完**（`app.js:141` 的
`ctx.retainSegments(STATIC_LINES[p], ...)` + L142 的 `ctx.drawPath(...)`，缓存于
`ctx.pagePaths[p]`）；`onDraw` 里剩下的只有 `clear`、背景 `fillRect`、
翻页相关的 `pathDefine`（仅首次）、`pathDraw` 回放、动态文字与 3 条实时值条。
`arc()` helper（L48，内部 `ctx.polyline`）是 r49 留下的死代码，无任何调用点。

派发简报的另外两项也经实证作废：

- `examples/watchface/app.js` 在 r47/r48/r49 已含 5 条 retained path（60 刻度 +
  3×121 段整圆），本轮不动。
- `examples/imu_ball/app.js` 不存在；仓库只有 `examples/imu_poll`，无逐帧 line 重建。
  r49 实际处理的是改名后的 `gravity_ball`（实心圆盘，非线段几何），
  其 retained-path 变体经实测总指令数 +12%，已被否决并改为 JS span 缓存。

r49 的 esp32sim A/B 原始 stop 行（`docs/roadmap.md` 的 `### r49 result`）：
dashboard 默认 GAUGE 页 core1 **+160,843（+0.22%）**、total +191,598（中性/噪声）；
BOOT 切到 TRACE 页 core1 **−1,631,867（−1.7%）**、total −2,604,566；
watchface core1 **−40,023,011（−36.6%）**。没有证据支持对 dashboard 再迁一次。

## 2. 本轮改动（只有测试与文档）

- 新增 `tests/r248_dashboard_geometry.js`：用真实 firmware prelude + `runtime/shell.js`
  跑 `examples/dashboard/app.js`，注入 IMU 与单调时钟，逐帧统计 canvas 节点上的
  `pathDefine` / `pathDraw` / `batch` / `draw` 消息；按 `draw` opcode 区分
  clear(0)/fillRect(1)/text(4) 与线段/圆/弧几何(3/5/6/7/8)。断言：
  - 3 个页面各上传 1 条 retained path，段数 `[1, 10, 9]`（合计 20，均 ≤240，槽位 ≤8），
    翻页/重绘不再重传；
  - 每个实际重绘帧恰好 1 次 `pathDraw` 回放，**JS 静态几何重建 0 次**；
  - GAUGE 每重绘帧保留 4 次 `fillRect`（背景 + 3 条实时轴条），TRACE/SYSTEM 各 1 次；
  - `batch` 全部来自 Sparkline 覆盖层（节点 id 与 dashboard canvas 不同），
    且该层从不 `pathDefine`——实时数据无法 retain，否则每帧都要重传。
- 实测输出（`artifacts/r248/full-regression.log`）：
  `before=120 JS line calls per 15 painted frames [p0:3frames/1lines(3) p1:9frames/10lines(90) p2:3frames/9lines(27)] -> after=0; 24 live fillRect calls unchanged; 42 live Sparkline batches unchanged`。
  before 是同一批静态网格若仍由 JS `line()` 每帧重建的调用数，after 是实测值。
- `docs/roadmap.md` backlog #6 标注落地状态；`docs/KNOWN-SIMPLIFICATIONS.md`
  登记取舍与未验项；本文件为完整战报。

## 3. 验证（原始输出在 `artifacts/r248/`）

- **build / size**（隔离 env，原始输出 `artifacts/r248/build-size.log`）：
  `BUILD_SIZE_EXIT=0`。首次前台构建在 LVGL 94% 处被工具超时 SIGTERM，
  增量续跑后 exit 0，日志连续保留两段。

  | 指标 | r247 基线 | r248 | 增量 |
  |---|---|---|---|
  | Flash Code | 2,051,092 | 2,051,092 | +0 |
  | Flash Data | 853,476 | 853,476 | +0 |
  | DIRAM | 247,159 | 247,159 | +0 |
  | IRAM | 16,384 Remain 0 | 16,384 Remain 0 | 0 |
  | Total | 3,045,823 | 3,045,823 | +0 |

  与 r247 逐字段一致：本轮无固件/app JS 改动，size 零增量是预期结果。
- **全量 harness**（`artifacts/r248/full-regression.log`）：新增 1 份后共 121 份
  `tests/*.js`，**0 FAIL / 1705 条 PASS**（r247 为 120 份 / 1704 条 PASS）。
  首次运行在 8 份依赖 esbuild 的 harness 上失败，根因是新 worktree 的
  `tools/lume/node_modules` 缺失；按 `AGENTS.md` 执行 `npm ci --prefix tools/lume`
  后全绿（`artifacts/r248/npm-ci.log`），非代码问题。
- **`node tools/lume/lume.js check examples/dashboard --no-emu`**
  （`artifacts/r248/check-dashboard.log`）：`RESULT: PASS (4 steps, 0 failed; exit 0)`，
  bundle 36,512 bytes；eval/layout/perf 按 `--no-emu` 定义跳过，不虚标布局门禁。
- **`node tools/playground/build.mjs`**（`artifacts/r248/playground-build.log`）：
  `PASS esbuild-wasm assets and 79 editable sources` + `PASS prelude 68299 bytes; 79 apps`。
  `NODE_PATH=/home/ubuntu/.npm/_npx/705bc6b22212b352/node_modules node tools/playground/verify.mjs`
  （`artifacts/r248/playground-verify.log`）：`PASS all 79 examples load at native 466 without runtime errors`。
- **`python3 scripts/gen_api_docs.py --check`**（`artifacts/r248/gen-api-docs-check.log`）：
  `api.html is up to date with lume.d.ts (170 entries)`；
  `python3 scripts/check_website.py`（`artifacts/r248/check-website.log`）：
  gallery 79 cards，API missing/invented/duplicates/signatures 四类均 none。
- **`npm test --prefix tools/lume`**（`artifacts/r248/npm-test.log`）：
  87 tests / 86 pass / 0 fail / 1 skipped。
- **ASCII 纪律**：新增手工代码行（`tests/r248_dashboard_geometry.js`）非 ASCII 命中 0；
  中文只进 docs 正文。

## 4. 取舍与未尽事项

- **不迁移剩余的 3 条实时轴条**：它们每帧依赖 IMU 值；改成 retained path 只会把
  3 次廉价 `fillRect` 换成「每帧重传几何 + 回放」，收益为负。Sparkline 的 3 路曲线
  同理（每帧变长的实时序列），不在 #6 的静态/低频层范围。
- **其他 example 只列清单，不凑数**：按 `grep -l "onDraw" examples/*/app.js` 逐个检查
  onDraw 函数体（含循环体内几何调用），最大者 `timer_kit` 9 处、`settings`/`img_view`
  各 8 处、`adc_meter`/`fitness` 各 7 处，均为实时值/交互绘制；循环重建几何仅见于
  `frogger`、`games_tetris` 的活动格子，属动态游戏状态。`spectrum_music` 在红线内不动。
  未发现第二个「整帧静态几何重建」的收益明确目标。
- **真机全部 deferred**：host 消息计数、r49 的 esp32sim 指令数与 36 fps probe
  都不是 ESP32-S3 实测；retained path 回放帧时、dirty rect、点屏、触摸、睡眠电流、
  radio、持久化、bundle 推送留待 board bring-up。
- 未动 firmware/、runtime/、prelude/、vendored、watchface、spectrum_music、
  `tools/gateway/`、任何 `examples/` 代码；未改里程碑 checkbox；未 push。
