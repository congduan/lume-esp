# r232 报告：modular 面四卡重排，最后 2 处圆屏文字裁切清零

## 0. 基线、边界与诚实口径

- **基线实证（与简报不符，以仓库为准）**：简报写 `origin/main a04862f`（r231），实际派发时 `origin/main = 701565e1`（r234，含 r233 square-margin 与 r234 DESIGN-TOKENS），本 worktree HEAD = `781fc5d1`（r233 docs），分支 `r232-modular-card-relayout`，开工 `git status --short` 为空。r233/r234 未碰 `watchface`，故不 rebase、不回退他人改动；`git diff origin/main -- firmware/ runtime/ tools/lume/` 仍为 0 字节。 **r28 推送前收口（主控）**：推送前发现 main 已推进到 r235（`790331a`），推送前于 2026-11-28 由主控将本分支 rebase 到 r235：唯一冲突 `website/playground/sources.js`（单行 5MB 生成物）按「checkout main 版本后重跑 `tools/playground/build.mjs` 重新生成」解决，`docs/roadmap.md` 的 r232 段按轮次序手工并入；rebase 后门禁全量重跑绿：`tests/*.js` 0 FAIL、`npm test` 全过、`round_corner_audit` 与 `design_token_audit`（violations=0）PASS、`verify.mjs` 74 apps 全载 PASS。冲突细节与本段追加见 git 历史。
- **改动面**：`examples/watchface/app.js` + 三份 playground 生成物（`apps/watchface.js`、`sources.js`、`sources/watchface.js`）、`tests/round_corner_audit.js`、本报告 / `KNOWN-SIMPLIFICATIONS.md` / `roadmap.md` 的 r232 段、`artifacts/r232/`。app 数仍 74。
- **红线遵守**：`firmware/`、`runtime/`、prelude、bridge ABI、帧协议、其他 examples/ 均未改；r231 五面角标 `(80,84)/(80,72)/(80,78)` 与共享 sync `(300,84)` 原样保留；modular 面零 canvas、未引入任何 canvas；未 push。
- **ASCII / 文案**：新增 UI 字面量 0。`examples/watchface/app.js` 的非 ASCII token 频次与 HEAD 逐项相同（`NON_ASCII_TEXT_IDENTICAL=1`，`artifacts/r232/`），`周六` / `11月28日` / `X 步` 等存量中文逐字未动，只动 x/y/width/height。
- **证据口径**：以下视觉结论来自 Playwright 浏览器 native 466 圆屏截图（`.device-wrap.round` / `device=466px` / transform 恒等），是 **host/browser 证据，不是真机验收**。CO5300 466 观感、触控命中与手感、帧时间、PSRAM 峰值 deferred to board bring-up。

## 1. 修复前实证（改坐标前先截图/审计）

沿用 r231 `screenshots.mjs` 工法，复制为 `artifacts/r232/screenshots.mjs`，强制 round 466，划过五面各存一张。原始输出 `artifacts/r232/screenshots-before-console.log`（5 行全 PASS），截图 `artifacts/r232/shots/before/`。

目视 before（`5-modular-round-466.png`）：`WEATHER` / `BATTERY` 卡背景外角出圆属正常；底部 `CALENDAR` 卡的 `周六` 被左下圆弧切掉左半、`11月28日` 底行被弧线截断；`STEPS` 卡内文字仍可见。

角落审计 before（`artifacts/r232/round-corner-audit-before.log`）：

```
AUDIT round_apps=37 risks=2 watchface=2 accepted=2
RISK watchface/face4 PARTIAL_CLIP/CORNER "周六" box=(48,371 48x28) near=194 far=249
RISK watchface/face4 PARTIAL_CLIP/CORNER "11月28日" box=(48,408 64x16) near=213 far=266
```

真实 DOM bbox 探针 `artifacts/r232/probe-before.txt` 对照：四卡为 `(32,210 202x104)`、`(246,210 202x104)`、`(32,326 202x104)`、`(246,326 202x104)`，底部两卡 `far=281/292 OUT`，卡内文字最大 `far=266`。

### 几何实测前提（不是假设）

`__A_View` / `__A_Text` 把整个 props 对象交给只处理 `style` 的 `__A_style`，**嵌套 `style` 不被缩放**（r230 已登记此 shim 边界）；466 下 `__A_cornerLabel` 因显式 `__A_SX/__A_SY` 单独缩放，卡片与卡内文字仍是 480 逻辑坐标 1:1 落在 466 像素画布。宿主 prelude 消息流双向对照（`466`/`480` 下 card attr `x=32,y=210,w=202,h=104` 完全一致）与 `artifacts/r232/dom-probe.txt` 均证实。因此坐标直接按 native 466 像素计算：可见圆 `(233,233,r=233)`，底排 y=388 时半弦长 `sqrt(233²-155²)≈174`，x 可取窗口 `[59,407]`；选 156 宽、居中于 233 的 `x=60/250` 正好让四角入圆。

## 2. 落地改动

`examples/watchface/app.js` 的 `modularCard()` 与四个调用点（`examples/watchface/app.js:277` 起）：

| 项 | 改前 | 改后 |
|---|---|---|
| 卡尺寸 | `202x104` | `156x88` |
| 卡锚点 | `(32,210) (246,210) (32,326) (246,326)` | `(60,206) (250,206) (60,300) (250,300)` |
| 卡内 label | `x16 y12 170x23` | `x16 y10 124x20` |
| 卡内 value | `x16 y39 170x38` | `x16 y34 124x32` |
| 卡内 detail | `x16 y79 170x20` | `x16 y64 124x18` |
| 文案 / fontSize / 颜色 | 原样 | 原样（14/24/14） |

一个 34px 中缝 + 6px 行间缝，四卡共用同一 `modularCard`（签名未动），手势绑定仍遍历四个 `card`。时间 `y=82..158`、日期 `y=160..190`、sync `(300,84)` 均未触碰，卡行自 `y=206` 起，三者不重叠。

## 3. 修复后实证

### 3.1 Playwright native 466 截图（核心验收）

`artifacts/r232/shots/after/`，原始输出 `artifacts/r232/screenshots-after-console.log`（5 行全 PASS）。目视 `5-modular-round-466.png`：

- `WEATHER` 三行 `WEATHER / --° / LOCAL`、`BATTERY` 三行 `BATTERY / 80% / PMIC`、`CALENDAR` 三行 `CALENDAR / 周六 / 11月28日`、`STEPS` 三行 `STEPS / 0 步 / IMU EST.` **全部完整可见，无圆弧裁切**；
- 四卡背景之间、卡与角标/时间/日期/sync 之间均无重叠；四卡四角肉眼均在圆内。

### 3.2 DOM 几何实测（`artifacts/r232/probe-after.txt`）

```
CONT #28 "WEATHER..."  box=(60,206 156x88) near=17 far=183 IN
CONT #32 "BATTERY..."  box=(250,206 156x88) near=17 far=183 IN
CONT #36 "CALENDAR..." box=(60,300 156x88) near=69 far=232 IN
CONT #40 "STEPS..."    box=(250,300 156x88) near=69 far=232 IN
LEAF #38 "周六"        box=(76,340 48x28)  near=153 far=207 IN
LEAF #39 "11月28日"    box=(76,367 63.6x16) near=163 far=217 IN
```

- **卡背景裁切声明：没有任何卡角出圆**。最差为底排两卡 `far=232`，可见半径 233，余量 1px（圆角实际更靠内）。
- 十二行卡内文字最大 `far=217`（`11月28日`），对照 before 的 `far=266`，入圆余量 `≥16px`；最小文字余量也更充足。

### 3.3 审计与负向测试

修复后（`artifacts/r232/round-corner-audit.log`）：

```
PASS watchface has zero round-corner clipping risks
AUDIT round_apps=37 risks=0 watchface=0
```

`tests/round_corner_audit.js` 已删除 `accepted = new Set(['周六','11月28日'])`，任意 watchface 风险即 exit 1。负向测试：把 `examples/watchface/app.js` 临时还原到 HEAD 旧坐标并重建 playground，harness 输出（`artifacts/r232/negative-test.log`）：

```
FAIL watchface has zero round-corner clipping risks: watchface risks: 周六 | 11月28日
AUDIT round_apps=37 risks=2 watchface=2
NEGATIVE_EXIT=1
```

随后恢复修复版并重建，复跑得到上文 `risks=0`。其余 round app 仍只报告不 fail（沿用 r231 harness 设计，本轮全量 risks=0）。

## 4. 验证（原始输出均在 `artifacts/r232/`）

| 项 | 结果 | 原始输出 |
|---|---|---|
| 466 audit | `SUMMARY_466 total=74 ok=74 fail=0` | `audit-466.log`、`audit-466-console.log` |
| 480 audit | `SUMMARY_480 total=74 ok=74 fail=0` | `audit-480.log`、`audit-480-console.log` |
| `tests/*.js`（113 份） | `TESTS_DONE count=113 fails=0`（0 条 FAIL） | `tests-loop-summary.log`、`tests-loop.log` |
| `npm test --prefix tools/lume` | `# tests 87 / # pass 87 / # fail 0` | `npm-test.log` |
| `NODE_PATH=… node tools/playground/verify.mjs` | 18 PASS / 0 FAIL（含 `all 74 examples load at native 466`） | `verify.log` |
| `python3 scripts/check_website.py` | API missing / invented / duplicates / signatures not found：四类 `none`；7 pages；gallery 74 | `website-check.log` |
| `node tools/lume/lume.js check examples/watchface --no-emu` | `RESULT: PASS (4 steps, 0 failed; exit 0)` | `lume-check-watchface.log` |
| `git diff origin/main -- firmware/ runtime/ tools/lume/` | 0 字节 → 未跑 `idf.py build` | `forbidden-diff.log` |
| canvas 预算 | `tests/watchface.js` 全绿；modular 面零 canvas，断言未改 | `tests-loop-summary.log` |
| playground 生成物 | `node tools/playground/build.mjs` 重建，74 apps，仅 watchface 生成物变化 | `playground-build.log` |

## 5. 结论

r231 登记的最后 2 处 `accepted` 例外已清零，圆屏角落审计 guard 恢复为「watchface 出现任何裁切即 fail」并已负向验证。宿主与浏览器证据齐备，但**不等于硬件验收**；真机显示、触控与功耗仍 deferred to board bring-up。
