# r260 报告：`shell.Stepper` 数值步进控件（M5 Component library；纯 runtime + app 层，固件零改动）

基线 HEAD `origin/main = 57037c0`（2026-11-30，含 r259）；worktree `/tmp/lume-r260-wt`，
分支 `r260-shell-stepper`。按 feat / test / docs 拆分留档，**未 push**。本刀零固件 /
prelude / ABI 改动，因此**未跑 `idf.py build` / `idf.py size`**；原始验证输出全部在
`artifacts/r260/`。

## 1. 先证后写：读码实证

| 简报断言 | 实证（以代码为准） | 处置 |
|---|---|---|
| shell 受控家族先例 | `runtime/shell.js` `Switch :403`、`SegmentedControl :470`、`Slider :514`：`value` 为数字 / signal getter，`onChange` 只回报，`cleanups[root]` 管全部节点，`publish` 走 bound style | Stepper 复用 `callback` / `positive` / `color` / `cleanups`，不持状态副本 |
| 纯 View/Text、禁 Canvas | `SegmentedControl :496-510` 用 View + Text + bound `background` / `color` getter；prelude `__applyAttrs` 把函数样式包成 owned effect | 三段均为 View，按钮/值文本为 Text；值 Text 的 `text` 用 bound getter |
| 校验风格照 Slider | `Slider :522-530`：RangeError / TypeError 均带组件名前缀 | 逐字对齐 `Stepper requires finite min < max` / `Stepper step must be positive and yield <=4096 steps` / `Stepper value must be a number or a signal function` |
| `ATTR_TEXT_COLOR=58` 可用 | r257 已在 prelude 尾部追加 `ATTR_TEXT_COLOR=58`（`prelude.js:243`），`shell_segmented.js:142-157` 有真实 ATTR 断言 | 按钮字形取 `bg` 深色 ink、值区取 `text` ink，host 实测 ATTR 58 |
| API entries 173→174 | 实测基线 `gen_api_docs.py --check` 为 **174 entries**（r259 已到 174）；只有 `function` 声明计入行数（`gen_api_docs.py:84-90`） | 新增 1 条 `function Stepper`，实测 **174 → 175**，简报数字为过时假设 |
| timer_kit READY 步进器锚点 | `tests/timer_kit.js:320-339` 直接 `s.press(k.btnPlus)` / `k.btnMinus`；`examples/timer_kit/app.js:665-671` 是独立的 48×48 透明 View 热区；`app.js:543-551` 的圆圈是画进单个 480×480 dial Canvas 的 draw call；`:533` 的中值是 48px hero 时间；`tests/timer_kit.js:308-316` 断言「只有一个 canvas 且 draw calls ≤240」 | **不迁移**（详见 §3） |
| 家族校验一致性 | `grep -n "throw new RangeError\|throw new TypeError" runtime/shell.js`：Switch / Slider / Progress / SegmentedControl / Stepper 全部带组件名前缀 | 无错别字级问题需修；唯一无前缀的 `edgeWidth exceeds screen` 属 EdgeNavigation 历史文案，不在巡检家族内且非错别字，保持不动 |

## 2. 实现

### 2.1 `runtime/shell.js` 的 `Stepper`

- **受控契约**：`value` 是数字或 signal getter，读取时 clamp 到 `[min,max]`；`min` 默认 0、
  `max` 默认 100、`step` 默认 1 且要求 `(max-min)/step <= 4096`。`onChange` 只回报
  `clamp(value ± step)`，组件不写回、不持副本。
- **布局**：root（flex row、`gap=2`、theme `surface` 底、`borderRadius<=12`）+ 三个等宽段：
  `-` 按钮 | 居中值 | `+` 按钮。段宽余数给末段，使三段宽 + 2×gap 精确等于总宽。
  `width` 默认屏宽 - 48，`height` 40..128 默认 48，`x/y/parent/style?` 与家族同款。
  全部代码为 ASCII，UI 无中文，无 Canvas 节点。
- **重渲染**：按钮底 `accent`、值区底 `surfaceAlt`、字形 ink `bg`、值 ink `text`，全部是
  theme-token bound getter；值 Text 的 `text` 是读取 signal 的 bound getter。publish 只发
  ATTR（host 实测只更新值 Text 的 ATTR_TEXT=0），`create` / `remove` 均为 0，owned effects
  数量不变。
- **格式化**：`stepDecimals()` 复用 Slider `quantize` 的 `Math.round(q*1e6)/1e6` 去漂移思路
  后数出 step 的小数位；整数值直接 `String(v)`，非整数按 step 位数 `toFixed`，`+`/`-`
  的结果同样先去漂移再 clamp（实测 `0.2 + 0.1 === 0.3`，不是 `0.30000000000000004`）。
- **dispose**：`cleanups[root]` 收集 root + 三段 + 三文本共 7 个节点，`shell.dispose(root)`
  一次移除且幂等。已注册到导出表 `shell.Stepper`。

### 2.2 类型、文档与示例

- `runtime/types/lume.d.ts` 在 `SegmentedControl` 之后插入 `StepperProps` 与
  `function Stepper(props?: StepperProps): lume.ui.Node`，契约注释用中文写明受控语义、
  clamp、step 量化、theme 取色与 defer 边界。
- `python3 scripts/gen_api_docs.py` 重生成 `website/api.html`：**174 → 175 entries**。
- `examples/shell_demo/app.js` 新增 signal 驱动的 Stepper 演示（`amount` 信号，min 1 / max 60 /
  step 1，onChange 直接写回），与 r256 三段式演示风格一致；生成的 playground 产物同步重生成。

## 3. timer_kit 迁移评估：不迁移（视觉 / 锚点冲突）

先按红线 grep 实证锚点，再判断：

1. `tests/timer_kit.js:320-339` 直接 press `k.btnPlus` / `k.btnMinus`，并断言 RUNNING 的
   editLock 行为；这两个锚点是 `app.js:665-671` 的透明 `__A_View` 热区，暴露在
   `globalThis.timerKit`（`app.js:757`）。
2. 视觉上 `-`/`+` 是画在**唯一 480×480 dial Canvas** 里的圆（`app.js:543-551`），中值是同一
   Canvas 上的 48px monospace hero 时间（`app.js:533`），不是 Stepper 的小号数值文本。
3. `tests/timer_kit.js:308-316` 断言「只有一个 canvas 且 draw calls ≤240」。用 View/Text
   Stepper 替换会留下失效的 canvas 绘制、或造成 hero 时间与组件值文本重复；若保留旧热区
   则与 Stepper 自建的 press 目标重叠，一次点击会步进两次。
4. `stepMinutes(delta)`（`app.js:237-252`）同一入口覆盖 READY 的 minutes clamp 与 RUNNING
   的 editLock 剩余时间调整，单一受控 `value` 无法无损表达该相位语义。

r256 迁移 mode 二态切换是因为存在视觉等价物且锚点可保留；本轮不存在等价视觉，**不硬套**。
`examples/timer_kit/app.js` 因此零改动，旧锚点与断言全部保持原样（全量回归 0 FAIL）。
该取舍登记在 `docs/KNOWN-SIMPLIFICATIONS.md`。

## 4. 家族一致性巡检

`grep -n "throw new RangeError\|throw new TypeError" runtime/shell.js` 原始输出见
`artifacts/r260/family-check.txt`。Switch / Slider / Progress / SegmentedControl / Stepper
五族的每条校验消息均以 `lume: <组件名> …` 开头，风格统一，无错别字级问题需要修。
唯一例外是 `edgeWidth exceeds screen`（`:231`，属 EdgeNavigation，不在巡检清单且非错别字），
按「不做重构」纪律保持不动。

## 5. 验证（原始输出在 `artifacts/r260/`）

1. `node tests/shell_stepper.js`：**11 PASS / 0 FAIL**（`harness.txt`），覆盖默认值 / clamp /
   step 量化 / min≥max 与非法 step 抛错 / 受控 value / onChange 载荷 / ATTR-only 重渲染 /
   dispose / ASCII 与无 Canvas / mutation proof。
2. 全量 `for t in tests/*.js; do node $t || echo "FAIL $t"; done`：**0 FAIL，1730 条 PASS**
   （`all-tests.txt`）。首次运行因 `website/playground/sources/shell_demo.js` 生成物未刷新导致
   `tests/playground_manifest.js` 失败；跑 `build.mjs` 后复跑归零。
3. `npm test --prefix tools/lume`（先 `npm ci --prefix tools/lume`，`npm-ci.txt`）：
   **90 tests / 89 pass / 0 fail / 1 skipped**（`npm-test.txt`）。
4. `lume check examples/counter --no-emu` 与 `examples/timer_kit --no-emu`：均 **RESULT: PASS**
   （`check-counter.txt`、`check-timer-kit.txt`；timer_kit bundle 50828 bytes）。
5. `node tools/playground/build.mjs`：**79 apps**（`playground-build.txt`）；
   `NODE_PATH=… node tools/playground/verify.mjs`：**PASS all 79 examples load at native 466**
   （`playground-verify.txt`，shell_demo 30 nodes）。
6. `gen_api_docs.py --check`（**175 entries**）/ `check_website.py`（四类 none）/
   `gen_examples_gallery.py --check`（79 cards）：全绿（`site-scripts.txt`）。
7. 非 ASCII 检查：新增手工代码行 **0**、新增代码文件 **0**（`nonascii-check.txt`）。
   `.d.ts` 中文注释与生成物 `sources.js` 按 r259 同款口径不计入「手工代码行」。
8. 固件零改动：`git diff origin/main --stat -- firmware/ runtime/prelude` 为空
   （`firmware-zero-diff.txt`），**未跑 idf.py build / size**；playground 生成物变更仅来自
   shell.js 的新导出。

## 6. 收益口径与未验收项

- **可测结论**：受控契约、clamp / step 量化、theme 取色、ATTR-only 重渲染（无 createNode）、
  dispose、ASCII 纪律与全量回归均已用 host / browser 证据证明。
- **deferred to board bring-up**：CO5300 上的对比度与观感、Stepper 连打 / 误触手感、
  48px 热区的真实触感、sleep current、radio、bundle 推送等板上指标，本刀一律不声称真机验收。
- 未改 firmware / prelude / ui-bridge ABI / vendored / tools/lume / gateway；未改里程碑
  checkbox；未 push。
