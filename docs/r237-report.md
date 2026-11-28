# r237 — watchface 第六面：ASTRO 天文面（纯 app + test + docs，无真机验收）

Baseline: `origin/main` `a6a707b`（2026-11-28，r236 已推送）。
Worktree: `/tmp/lume-r237-wt`，分支 `r237-watchface-astro-face`（上一主控轮只建名无产出，本轮接续）。
Scope: `examples/watchface/app.js` + 两个断言 harness + playground 重建产物 + docs + `artifacts/r237/`。
禁改层 `firmware/`、`runtime/`、`tools/lume/`、prelude、`.d.ts`、vendored 零改动；未 push；未跑 `idf.py build`。

## 1. 任务与取舍

新增第六面「ASTRO」，插在 modular 之后成为 index 5；swipe 循环从 `[1,2,3,4,0]` 变为 `[1,2,3,4,5,0]`。前五面几何/文案零改动（app.js diff 只有两个 hunk：modular 卡之后的插入段 + 一行 gesture 注册，见下）。

**零 canvas 优先，最终零新增 canvas。** 动断言前先实测基线：`node tests/watchface.js` 得 5 面 / `[1,2,3,4,0]` / `183,472` 加权 px / 4 个 canvas；加权规则按 `tests/watchface.js:28` 的 `isSingle`（singleBuffer 半价）。若加一块 200x200 doubleBuffer canvas，加权后为 `40,000 px`，而余量只有 `230,400 - 183,472 = 46,928 px`——数值上虽装得下，但会把余量吃掉 85%，且第六面本可用原生 widget 完成，故不画 canvas。预算断言保持 `183,472/230,400`，466 侧保持 `691,558/868,624 B`，`canvases.length === 4` 不变；新增断言确认 astro 与 modular 一样零 `createNode(kind=3)`。

**连线不用旋转 View。** 实证 `firmware/components/lume-engine/prelude/prelude.js:700-840` 的样式映射（`applyStyle`）没有 `rotate`/`transform` 键，`runtime/types/lume.d.ts` 也只有 `translateX/Y`；传入 `rotate` 会被静默忽略。故星座连线改为沿八边形边采样 4px 原生圆点（每段 5 点），亮星为 10px 圆点，全部用 `__A_View` + `borderRadius = size/2`（design-token 的真圆豁免），无 canvas、无 transform 依赖。

**月相口径（DEMO）。** 用简化平近点月相公式：参考新月 `2000-01-06 18:14 UTC`，朔望月 `29.530588` 天，`p = frac((t - t0)/(29.530588*86400000))`。亮面比例近似 `f = (1 - cos(2πp))/2`，用同尺寸背景色圆盘的水平偏移 `d = f*58` 表达（p=0 全遮、p=0.25 半亮、p=0.5 全亮）。忽略轨道偏心率、近地点/交点进动与观测地时区修正，**不声称真实天文历表**；字幕写 `SKY CHART / DEMO`，相位行写 `<PHASE> / DEMO`。八档相位名为 ASCII 字面量。宿主自洽验证见 `artifacts/r237/astro-phase-check.log`：

```
new: phase=0.0000 label=NEW MOON ascii=true
quarter: phase=0.2500 label=FIRST QUARTER ascii=true
full: phase=0.5000 label=FULL MOON ascii=true
3quarter: phase=0.7500 label=LAST QUARTER ascii=true
```

**布局。** 角标 `LUME / ASTRO` 沿用 `(80,78)` 480 逻辑坐标，经 `__A_cornerLabel` 单次 `__A_SX/SY` 落到 native `(78,76)`，host 实测 `near=154 far=221`，与右下 sync `(300,84)` 不重叠。时间 `y=118`、副标题 `y=164`、星图 `y=214..300`、月盘 `y=322..380`、标注 `y=384..426`；底部相位 Text 声明框 `(130,408,206x18)`，native 466 圆心 `(233,233)` 下最大 `far≈221`，完整入圆。

## 2. 断言同步（守卫未弱化）

- `tests/watchface.js`: `facePages.length 5→6`、循环 `[1,2,3,4,0]→[1,2,3,4,5,0]`、右滑回退 `4→5`、日志文案 `five→six`；canvas 预算与 1x 面集合断言逐字未改，仅把 `canvases.every(m => m[3] !== modular)` 扩为 `!== modular && !== astro`（收紧）。
- `tests/round_corner_audit.js`: 层 1 的 `LABELS` 增加第六个角标、`found.length 5→6`、注释 `five→six`；层 2 的 watchface swipe 覆盖 `f < 5→f < 6`（多走一面，`watchfaceRisks` 零例外规则不变）。app.js 侧任何裁切仍直接 fail。

## 3. 验证原始输出索引

| # | 检查 | 原始结果 | Artifact |
|---|---|---|---|
| 1 | `node tests/watchface.js` | 10 行 PASS，六面循环 + `183472/230400` + `691558/868624 B` | `artifacts/r237/watchface.log` |
| 2 | `PLAYWRIGHT_MODULE=... node tests/round_corner_audit.js` | `AUDIT round_apps=37 risks=0 watchface=0`；六角标 host 几何全 PASS | `artifacts/r237/round-corner-audit.log` |
| 3 | `node tests/design_token_audit.js` | `AUDIT apps=74 violations=0 (round=0 square=0) accepted=163 (round=59 square=104)` | `artifacts/r237/design_token_audit.txt` |
| 4 | 全量 `for t in tests/*.js; do node "$t"; done` | 114 份，`FAIL_LINES=0` | `artifacts/r237/tests-loop-fails.log`（空） |
| 5 | `npm test --prefix tools/lume` | `# tests 87 / # pass 86 / # fail 0 / # skipped 1` | `artifacts/r237/npm-test.log` |
| 6 | `NODE_PATH=... node tools/playground/verify.mjs` | `PASS=18 FAIL=0`，含 `PASS all 74 examples load at native 466 without runtime errors` | `artifacts/r237/verify.log` |
| 7 | `python3 scripts/check_website.py` | API missing / invented / duplicates / signatures not found 均 `none` | `artifacts/r237/check-website.log` |
| 8 | `git diff origin/main -- firmware/ runtime/ tools/lume/` | 空（`BYTES=0`） | `artifacts/r237/forbidden-layer-diff.txt` |
| 9 | ASCII 新增字面量 | `NON_ASCII_LINES=0` | `artifacts/r237/ascii-check.log` |
| 10 | `node tools/playground/build.mjs` | 74 bundle 重建，`BUILD_EXIT=0` | `artifacts/r237/playground-build.log` |
| 11 | `node tools/lume/lume.js check examples/watchface --no-emu` | `RESULT: PASS (4 steps, 0 failed)` | `artifacts/r237/lume-check-watchface.log` |
| 12 | native 466 六面截图 | 6/6 几何断言 PASS；astro 见 `shots/6-astro-round-466.png` | `artifacts/r237/screenshots-console.log`、`artifacts/r237/shots/` |

关键原始行（round audit）：

```
LUME / ASTRO@(78,76) near=154 far=221
PASS watchface has zero round-corner clipping risks
AUDIT round_apps=37 risks=0 watchface=0
```

ASCII 纪律命令与输出（空 = 无新增非 ASCII 行）：

```
$ git diff origin/main -- examples/watchface/app.js | grep '^+' | grep -P '[^\x00-\x7F]'
$ echo "NON_ASCII_LINES=$(wc -l < artifacts/r237/ascii-check.log)"
NON_ASCII_LINES=0
```

`FACE_DAYS` 等既有中文行逐字未动，因此 `^+` 侧没有出现任何中文。playground 生成的单行 bundle 会重新吐出既存中文字符串，按 r235/r236 先例属于既有字面量重编码，不属于新增。

## 4. Diff 边界证明

`git diff origin/main -- examples/watchface/app.js | grep '^@@'` 仅两条 hunk：

```
@@ -286,6 +286,71 @@ var modularWeatherCard = modularCard(60, 206, 'WEATHER', ...
@@ -321,6 +386,7 @@ lume.gesture.on(analogCanvas, 'swipe', faceSwipe);
```

第一条是 modular 卡之后的纯插入（ASTRO 面定义），第二条是 astro 面板的 swipe 注册。前五面所有几何、文案、颜色、canvas 配置零改动。改动文件清单：`examples/watchface/app.js`、`tests/watchface.js`、`tests/round_corner_audit.js`、`website/playground/apps/watchface.js`、`website/playground/sources/watchface.js`、`website/playground/sources.js`、`docs/r237-report.md`、`docs/KNOWN-SIMPLIFICATIONS.md`、`artifacts/r237/`。

## 5. Deferred（非硬件验收）

真机 CO5300 466 观感、星点/月盘的实际亮度与对比、触控命中与手感、帧时间、PSRAM 峰值均 deferred to board bring-up。月相是简化平均公式的 DEMO 近似，未接入任何真实星历/传感器数据。宿主断言与浏览器截图不是硬件验收；本轮固件零改动，未跑 `idf.py build`。
