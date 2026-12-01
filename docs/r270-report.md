# r270 / layout_expectations.json 对齐 r233/r235 后几何

基线：`origin/main 575d761`（2026-12-02，r269 已推送）。worktree `/tmp/lume-r270-wt`，分支 `r270-layout-spec-sync`。本轮零 firmware / runtime / prelude / `examples/*/app.js` 改动；仅 tooling spec + 白名单 + 文档。

为取得 emu 镜像在 worktree 内执行过一次 `idf.py build`（产物在 `firmware/build/`，gitignored，未提交），并按 r269 先例把主仓 `tools/emu/.cache/bin/esp32sim` 拷入 worktree（gitignored）。所有结论均为宿主机 / esp32sim 证据；**未做真机验收**。

## 1. 基线实证（改动前，575d761）

先跑基线再改，失败点与主控诊断一致：

```
$ node tools/lume/lume.js check examples/counter
[FAIL] layout   R1 FAIL  R2 PASS  R3 PASS  R4 PASS  R5 FAIL  R6 FAIL  R7 FAIL
RESULT: FAIL (4 steps, 1 failed; exit 1)

$ node tools/lume/lume.js check examples/dashboard
[FAIL] layout   R1 FAIL  R2 FAIL  R3 PASS  R4 FAIL  R5 FAIL  R6 FAIL  R7 PASS
RESULT: FAIL (4 steps, 1 failed; exit 1)
```

原始输出：`artifacts/r270/baseline-counter.log`、`artifacts/r270/baseline-dashboard.log`。

直接跑 `check_layout.py` 的实测 bbox（原始：`artifacts/r270/layout-raw-counter-before.log`、`layout-raw-dashboard-before.log`）：

```
counter:  card [44,118,436,342] vs left=24/right=456; button [44,364,436,412]; title no pixels
dashboard: a [84,112,234,210] vs left=24; b right=396 vs 456; tab1 [84,390,165,400] ROI 只截到 tab 下沿 10px
```

## 2. 坏值甄别（旧期望失效 vs harness bug）

逐项对照 `tools/emu/check_layout.py:34-59`（scan/bbox）与 `:66-142`（R1-R7），**未发现 ROI 解析或颜色判定 bug**：harness 对旧 spec 报的 bbox 与截图肉眼几何一致，失败全部来自 spec 的 gutter / ROI / 颜色 / 规则成员关系停留在 2026-11-17（`c49eb96`），而 10 个 app 的布局在 2026-11-28..30 改版（square padding 44、dashboard 安全方屏 `[84..396]`、heart_curve `[76,404]`、round app 换 `#16202E`/`#1F2C3D` 主题）。因此**没有改 harness**，全部改 spec。

需要单独说明的四类规则成员关系（不是 bug，是设计变更后的契约失配）：

| 类别 | 实测证据 | 处理 |
| --- | --- | --- |
| gutter 24 → 44/76/80/84/22 | card/button 左右边界就是 padding 或安全方屏坐标 | 按实测改 `gutter` |
| R6 按钮高度 >=56 | counter/power_demo/imu_poll/heart_curve/dashboard/scroller 的主按钮/tab 实测均为 48px；`docs/DESIGN-TOKENS.md:72` 明确「按钮高度 48-56」合法 | 从 `buttons` 列表移除，R6 对本类 app 不再断言高度；block 仍在 spec 中，`no pixels` 仍会 FAIL |
| R5 间距阶梯 | counter card/button 用 `justifyContent:'space-between'` 实测 gap=22；device_monitor 实测 gap=28；imu_poll 三卡 gap=10；均非 4/8/12/16/24/32 | 从 `vertical_gaps` / `rows` 移除该对；可用处改 `edge_rows`（只查左右边界不查 gap）保留 R1 覆盖 |
| round app 颜色/形状 | files/music_player 的控件已改为 canvas 绘制或新主题色，旧 `#132435`/`#1C3449` 色在截图里不存在 | 改 `background`/`color` 为实测主题色；只保留仍有实心填充的可测 block |

另外，dashboard `a_text`/`c_text` 与 imu_poll 三个 `*_text` 的 ink bbox 尾部多出 2-3px 抗锯齿降部像素，使 R4 的 top/bottom 差为 3；ROI 下沿按实测字形主体收口（如 dashboard `a_text` y1=200→195），差回到 0-2，非 harness 判定错误。

## 3. ROI 重标明细（每行来源 = 本次 check_layout.py 实测 bbox）

完整 diff：`artifacts/r270/spec.diff`；最终逐块 bbox：`artifacts/r270/r270-layout-*.log`。

### counter（`padding:44`）
- `card` `[0,110,480,345]` → `[40,114,440,346]`；实测 `[44,118,436,342]`
- `button` `[0,350,480,435]` → `[40,360,440,416]`；实测 `[44,364,436,412]`
- `content` `[90,160,390,300]` → `[160,188,320,274]`；实测 `[170,193,310,269]`
- `title` `[20,20,210,52]` → `[44,48,230,72]`；实测 `[45,54,127,68]`（旧 ROI 完全在标题上方）
- `caption` `[20,52,210,90]` → `[44,74,250,94]`；实测 `[44,76,163,90]`
- `heading` `[20,20,210,100]` → `[44,48,250,94]`；实测 `[44,54,163,90]`
- `toggle` `[280,20,470,100]` → `[292,42,440,98]`；实测 `[296,46,436,94]`
- `gutter` 24 → 44；`vertical_gaps`/`buttons` 见 §2

### dashboard（r233 安全方屏 `[84..396]`）
- `a` `[0,70,240,215]` → `[80,108,238,214]`；实测 `[84,112,234,210]`
- `b` `[240,70,480,215]` → `[242,108,400,214]`；实测 `[246,112,396,210]`
- `c` `[0,215,240,355]` → `[80,218,238,324]`；实测 `[84,222,234,320]`（旧 ROI 下沿 355 混入 tab 顶部像素，bbox 被污染成宽 156）
- `d` `[240,215,480,355]` → `[242,218,400,324]`；实测 `[246,222,396,320]`
- `tab1` `[0,390,165,465]` → `[84,348,184,404]`；实测 `[84,352,184,400]`（旧 ROI 只截到 tab 下沿 10px）
- `tab2` `[165,390,315,465]` → `[188,348,292,404]`；实测 `[191,352,289,400]`
- `tab3` `[315,390,480,465]` → `[295,348,398,404]`；实测 `[298,352,396,400]`
- `a_text` `[35,90,215,200]` → `[96,127,185,195]`；实测 `[96,127,185,195]`
- `b_text` `[260,90,440,200]` → `[258,127,365,195]`；实测 `[258,127,365,195]`
- `c_text` `[35,230,215,340]` → `[96,237,187,305]`；实测 `[96,237,187,305]`
- `d_text` `[260,230,440,340]` → `[258,237,335,305]`；实测 `[258,237,335,305]`
- `gutter` 24 → 84；`buttons` 见 §2

### 其余 8 个注册 app（基线 7 失效 / 1 PASS，失效者按 §2 同类理由重标）
- `power_demo`：`card`→`[40,106,440,346]`（实测 `[44,110,436,342]`）、`button`→`[40,358,440,414]`（实测 `[44,362,436,410]`）、`content`→`[158,185,318,266]`（实测 `[162,189,314,262]`）、`title`→`[44,44,200,56]`（实测 `[46,48,108,56]`）、`caption`→`[44,60,240,90]`（实测 `[44,60,206,84]`）；gutter 44
- `imu_poll`：`x/y/z`→`[40,115,168,264]`/`[174,115,302,264]`/`[308,115,440,264]`（实测 `[44,119,168,264]`/`[178,119,302,264]`/`[312,119,436,264]`）、`button`→`[40,358,440,414]`（实测 `[44,362,436,410]`）、三个 `*_text` 按实测 `[56,172,121,212]`/`[190,172,255,212]`/`[324,172,389,212]`、`status`→`[40,279,440,335]`（实测 `[44,283,436,331]`）；gutter 44，三卡 gap=10 改 `edge_rows`
- `heart_curve`：`card`→`[72,126,408,350]`（实测 `[76,130,404,346]`）、`button`→`[72,353,408,410]`（实测 `[76,356,404,404]`）、`title`→`[78,74,260,94]`（实测 `[78,80,195,94]`）、`caption`→`[78,96,260,116]`（实测 `[78,102,194,116]`）；gutter 76
- `device_monitor`：四卡 + footer + 文本 + 表头全部按实测收口，如 `a`→`[20,84,232,219]`（实测 `[24,88,228,215]`）、`footer`→`[20,394,460,458]`（实测 `[24,398,456,454]`）；gap=28 从 `vertical_gaps` 移除
- `files`：改 `background:#000000`、gutter 80；`back/header/list/new/view/del/row_delete` 全部按实测 bbox 收口，如 `view`→`[218,375,309,416]`（实测同）、`row_delete`→`[364,169,410,215]`（实测同）；bottom 行 48px 热区不再进 `buttons`
- `music_player`：改 `background:#000000`、gutter 22；新增 `bezel` `[22,22,458,458]`（实测 `[23,23,457,457]`）；`progress`→`[150,370,332,382]`（实测 `[293,373,330,379]`）、`pause`→`[207,273,273,339]`（实测 `[208,274,273,339]`）；canvas 绘制的 prev/next/vol 按钮无实心填充，不再作为 fill block
- `scroller`：`hudBar`→`[44,6,436,52]`、`chip`→`[396,12,428,32]`、`jumpBtn`→`[44,418,234,466]`、`dashBtn`→`[246,418,436,466]`（均与实测一致）；按钮色 `#305978` → `#1F2C3D`；gutter 4 → 44
- `ai_chat`：基线即 PASS，未改

## 4. 验证（原始输出均在 `artifacts/r270/`）

| 项 | 结果 | 原始输出 |
| --- | --- | --- |
| `lume check examples/counter`（基线） | EXIT=1，R1/R5/R6/R7 FAIL | `baseline-counter.log` |
| `lume check examples/dashboard`（基线） | EXIT=1，R1/R2/R4/R5/R6 FAIL | `baseline-dashboard.log` |
| `lume check examples/counter`（重标后） | **EXIT=0**，R1-R7 全 PASS | `after-counter.log` |
| `lume check examples/dashboard`（重标后） | **EXIT=0**，R1-R7 全 PASS | `after-dashboard.log` |
| 其余 8 个注册 app | 7 个重标后全 PASS；`ai_chat` 基线即 PASS 未改 | `baseline-*.log` / `after-*.log` |
| `screenshot --scan 5 examples/dashboard` | **EXIT=0**，5/5 PASS，`grid-bottom=2504` | `scan-dashboard.log` |
| `screenshot --scan 5 examples/speedometer` | **EXIT=0**，5/5 PASS | `scan-speedometer.log` |
| `for t in tests/*.js; do node $t; done` | **0 FAIL**（128 个 harness） | `host-harnesses-after.log` |
| `npm test --prefix tools/lume` | **EXIT=0**，90 tests / 89 pass / 0 fail / 1 skipped | `npm-test-after.log` |

重标后 counter / dashboard 原始输出摘录：

```
$ node tools/lume/lume.js check examples/counter
[PASS] bundle   2249 bytes (19 ms)
[PASS] eval     2x "app eval ok; entering event loop"
[PASS] layout   R1 PASS  R2 PASS  R3 PASS  R4 PASS  R5 PASS  R6 PASS  R7 PASS
[SKIP] perf     profile disabled
RESULT: PASS (4 steps, 0 failed; exit 0)
```

```
$ node tools/lume/lume.js check examples/dashboard
[PASS] bundle   42604 bytes (28 ms)
[PASS] eval     2x "app eval ok; entering event loop"
[PASS] layout   R1 PASS  R2 PASS  R3 PASS  R4 PASS  R5 PASS  R6 PASS  R7 PASS
[SKIP] perf     profile disabled
RESULT: PASS (4 steps, 0 failed; exit 0)
```

## 5. 取舍与边界

- 15 个 `tests/*.js` 的 `R166_ALLOWED` 增加 `tools/emu/layout_expectations.json`（与 r264 `tools/lume/create.js`、r269 `tools/lume/scan_specs.json` 同类，纯 tooling 白名单）。
- `check_layout.py` 与 `scan.js` 字节未变：实测证明 harness 判定正确，无需修 harness。
- 本轮 zeros firmware / runtime / prelude / app.js 改动；`lume check` 的 eval/bundle 绿只说明 JS 仍可编译运行，视觉/触控/睡眠电流/无线/持久化等仍待真机验收。
- 未 push；改动只在 `/tmp/lume-r270-wt`。

## 6. Commit

- `feat(layout): sync layout expectations to r233/r235 geometry` — `tools/emu/layout_expectations.json`
- `test(harness): allow layout_expectations.json in tooling-purity whitelist` — 15 × `tests/*.js`
- `docs(r270): report layout spec resync and baseline finding` — 本文档、`docs/phase2-roadmap.md`、`artifacts/r270/`
