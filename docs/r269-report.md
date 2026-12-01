# r269 / 散点活池 #1 — CI scan 门禁 dashboard ROI 重标定

基线：`origin/main a3c2072`（2026-12-02，Merge r268 之后）。worktree `/tmp/lume-r269-wt`，分支 `r269-scan-roi`。本轮零 firmware 源码改动；仅为取得 emu 镜像在 worktree 内执行过一次 `idf.py build`（产物在 `firmware/build/`，gitignored，未提交）。

所有结论均为宿主机 / esp32sim 证据；**未做真机验收**。

## 1. 实证诊断

### 1.1 复跑基线（修正主控记录）

主控记录为「eval 超时 120s，layout R1-R7 全 PASS」。本轮在 a3c2072 全新 worktree 上复跑，实测与此不符：

```
$ source /tmp/r269-env.sh && node tools/lume/lume.js check examples/dashboard
lume check examples/dashboard

[PASS] bundle   42604 bytes (113 ms)
[PASS] eval     2x "app eval ok; entering event loop"
[FAIL] layout   R1 FAIL  R2 FAIL  R3 PASS  R4 FAIL  R5 FAIL  R6 FAIL  R7 PASS
       failed rules: R1, R2, R4, R5, R6
[SKIP] perf     profile disabled
RESULT: FAIL (4 steps, 1 failed; exit 1)
```

原始输出：`artifacts/r269/dashboard-baseline.log`。eval 在默认 120s 内完成（2× `app eval ok`），无需 `--timeout`。截图见 `artifacts/r269/tft-gauge-baseline.png`：停在 GAUGE tab，2×2 metric cards。

### 1.2 scan 门禁基线失败点

```
$ node tools/lume/lume.js screenshot --scan 5 examples/dashboard
[FAIL] frame 0..4  layers[grid-top=442 grid-upper=2504 grid-lower=2504 grid-bottom=0]
                   MISSING: grid-bottom: 0 < 130 ink
RESULT: FAIL (5 frames, 5 failed; exit 1)
```

原始输出：`artifacts/r269/scan-baseline.log`。**根因不是 BOOT 键失效，也不是帧判定逻辑 bug**：`3.6 press 0 200` 确实把页面从 GAUGE(0) 切到 TRACE(1)；`artifacts/r269/trace-frame-00-baseline.png` 可见 TRACE tab 高亮、`ACCEL TRACE` 标题与 Sparkline 面板。唯一的失败是 `grid-bottom` 静态层 ROI 落在了面板之外。

### 1.3 像素实证

`artifacts/r269/calibration-row-col-ink.txt` / `calibration-pixel-colors.txt`：

- 背景采样 `(2,2)` = `[0,16,24]`；Sparkline 面板内部 = `[0,0,0]`。
- 面板占屏幕 `x=84..396, y=100..280`。旧 `grid-bottom` ROI `y=282..290` 完全在面板下方，5 帧均 0 ink；`y=272..280` 每帧 2504 ink（与 grid-upper/lower 同量级）。
- 跨帧变化像素只在 `y=310..324`（`samples N / 24` 图例文字，计数 0/183/63/274），全在 `dynamicRegion [40,175,440,400]` 内，`oob=0`、`static-hits=0`。
- `inkThreshold=16` / `changeThreshold=16`、`start=3.9` / `step=0.2`、`scriptLines=["3.6 press 0 200"]` 均有实证支撑，保持不变。

注：r214/r216 后的 TRACE 页把 5+5 hairline 网格改成了 `shell.Sparkline` 不透明面板，原来的网格线被面板盖住；现有 4 个 layer 实际测到的是「表头文字 + 面板矩形带」，仍是每帧必现的静态几何，门禁语义成立。

## 2. 交付改动

`tools/lume/scan_specs.json` 仅一处：

```diff
-      { "name": "grid-bottom", "roi": [84, 282, 424, 290], "minInk": 130 }
+      { "name": "grid-bottom", "roi": [84, 272, 424, 280], "minInk": 130 }
```

任务一第 3 条（替代方案）**未启用**：TRACE 页 canvas / Sparkline 面板在当前布局下仍是可 scan 的有效对象（`press 0` 生效、静态层每帧可见、动态区收敛），无需改 `examples/dashboard/app.js`，也不写「明确不做」结论。

15 个 `tests/*.js` 的 `R166_ALLOWED` 增加 `tools/lume/scan_specs.json` 一项（与 r264 的 `tools/lume/create.js` 同类，纯 CLI tooling 白名单级联）。不改 scan.js 逻辑：帧判定无 bug。

## 3. 验证

| 项 | 结果 | 原始输出 |
| --- | --- | --- |
| `screenshot --scan 5 examples/dashboard` | **EXIT=0**，5/5 PASS，`grid-bottom=2504` | `artifacts/r269/scan-after.log` |
| `lume check examples/speedometer` | **EXIT=0**，bundle/eval PASS，layout/perf SKIP | `artifacts/r269/check-speedometer.log` |
| `lume check examples/counter` | **EXIT=1**（见 §4，基线既有问题） | `artifacts/r269/check-counter.log` |
| `lume check examples/dashboard` | **EXIT=1**（见 §4，基线既有问题） | `artifacts/r269/check-dashboard.log` |
| `for t in tests/*.js; do node $t; done` | **JS_HARNESS_FAILURES=0** | `artifacts/r269/host-harnesses-after.log` |
| `npm test --prefix tools/lume` | **EXIT=0**，90 tests / 89 pass / 0 fail / 1 skipped | `artifacts/r269/npm-test-after.log` |

scan 门禁原始 PASS 明细：

```
[PASS] frame  0  layers[grid-top=442 grid-upper=2504 grid-lower=2504 grid-bottom=2504]  changed=0  bbox=-  oob=0  static-hits=0
[PASS] frame  1  layers[grid-top=442 grid-upper=2504 grid-lower=2504 grid-bottom=2504]  changed=0  bbox=-  oob=0  static-hits=0
[PASS] frame  2  layers[grid-top=442 grid-upper=2504 grid-lower=2504 grid-bottom=2504]  changed=183  bbox=148,310,188,324  oob=0  static-hits=0
[PASS] frame  3  layers[grid-top=442 grid-upper=2504 grid-lower=2504 grid-bottom=2504]  changed=63  bbox=148,313,157,323  oob=0  static-hits=0
[PASS] frame  4  layers[grid-top=442 grid-upper=2504 grid-lower=2504 grid-bottom=2504]  changed=274  bbox=148,310,193,324  oob=0  static-hits=0

RESULT: PASS (5 frames, 0 failed; exit 0)
```

CI 的真实门禁是 `.github/workflows/emu.yml:60-61` 的两条 `screenshot --scan 5`，dashboard 与 speedometer 均已绿；`lume check` 不含 scan 步（`check.js:238-322` 只有 bundle/eval/layout/perf）。

## 4. 越权未做项与基线既有问题（需主控裁决）

`lume check` 的 layout 步在 a3c2072 对 dashboard **和 counter** 都失败，与本轮改动无关，证据：

- `tools/emu/layout_expectations.json` 最后一次修改是 `c49eb96`（2026-11-17，`gutter: 24`，`a.left` 期望 24）；`examples/dashboard/app.js` 最后修改是 `4f7c688`（2026-11-27，r233 安全方屏 `[84..396]`）；`examples/counter/app.js` 最后修改是 `028b645`（2026-11-28，`padding:44`）。
- 直接跑 `check_layout.py` 的实测：`dashboard` 卡片 bbox `[84,112,234,210]` vs 期望 left=24；`counter` 卡片 bbox `[44,118,436,342]` vs 期望 left=24 / right=456。详见 `artifacts/r269/check-*.log`。
- 本轮改动面不含 `tools/emu/layout_expectations.json` 与 `examples/counter/app.js`（红线明确「不动…其他 examples/」），且 firmware/runtime/CLI 均字节未变，因此不越权重标 layout spec，也不回退 r233 布局。

结论：回归项 `lume check examples/counter` EXIT=0 与本轮 scan 修复无因果关系，在任何改动前即失败；本轮按红线保持现状并如实记录。若主控允许扩面，后续可用一次独立小刀同步 `layout_expectations.json` 的 gutter/block ROI/按钮高度到 r233/r235 后的几何。

## 5. 取舍与边界

- **scan 门禁对 dashboard 仍有意义**：5 帧静态层（表头 + 面板带）每帧必现，变化像素收敛在图例区；修复后 5/5 PASS 且负例（旧 ROI）5/5 FAIL，门禁非「空转」。
- 本轮零 firmware 源码改动：firmware 镜像仅为跑 emu 而构建，未提交、未 push。
- 未做真机验收；ROM 本机为 `20241011`（CI 固定 `20260528` 未缓存），指令计数 / 采样落点可能与 CI 略有差异，但像素几何与 PASS/FAIL 结论由本次实测支撑。

## 6. Commit

- `feat(scan): recalibrate dashboard grid-bottom ROI` — `tools/lume/scan_specs.json`
- `test(harness): allow scan_specs.json in tooling-purity whitelist` — 15 × `tests/*.js`
- `docs(r269): report scan ROI recalibration and baseline layout finding` — 本文档、`docs/phase2-roadmap.md`、`artifacts/r269/`
