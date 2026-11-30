# r256 报告：`shell.SegmentedControl` 分段控件（M5 Component library；纯 runtime + app 层，固件零改动）

基线 HEAD `origin/main = c1bdcfe`（2026-11-30）；worktree `/tmp/lume-r256-wt`，
分支 `r256-segmented-control`。按 feat / test / docs 拆分留档，**未 push**。
本刀零固件改动，因此**未跑 `idf.py build` / `idf.py size`**；原始验证输出全部在
`artifacts/r256/`。

## 1. 先证后写：读码核对

| 简报断言 | 实证（以代码为准） | 处置 |
|---|---|---|
| shell.js 无「N 选一互斥」控件 | `runtime/shell.js` 导出表 `:1012-1030` 确认；`Switch` 是布尔、`Slider` 是连续量、`Progress` 是单向进度 | 新增 `SegmentedControl` 并注册到导出表 |
| 受控组件风格对齐 Switch / r151 | `Switch` 用 `boolValue` / `readBool`，`value` 可为 getter，`onChange`，`cleanups[root]`；`Slider` 用 `value` getter + clamp；`Progress` 以 bound style 驱动 ATTR | 复用 `callback` / `positive` / `color` / `cleanups`；`value` 为索引或 getter，clamp 到 `[0,n-1]`，组件不持副本 |
| 纯 View/Text，不用 Canvas | `Progress` 的 two-View + `width: function(){}` 先例在 shell.js 约 `:729-762`；prelude `__applyAttrs` 把函数 `background` 包成 owned effect（`prelude.js:746-755`） | 选中态用 `background: function(){ return selected(i) ? accent() : off(); }`；signal publish 只发 ATTR、不 createNode |
| 圆角 ≤12、触控 ≥48px | `docs/DESIGN-TOKENS.md` 第 2/3/125 条；shell 现有控件 borderRadius 用 12 | `radius = min(12, floor(height/2))`；默认 height 48，显式 height 允许 40..128（与 Switch 家族一致） |
| 深色文字 / 主题取色 | `color(name, fallback)` 在 shell.js `:61`；但 bridge 的 `lume_attr_t`（`lume_ui_bridge.h:44-93`）**没有 TEXT_COLOR**，Text 标签在 C 侧固定白色（`:465`） | 按 Switch 先例传 `color` getter（深色 ink / 主题 text）；板上字色当前为 ABI 平替，登记 `KNOWN-SIMPLIFICATIONS.md` r256 节 |
| timer_kit 手写二态切换 | `examples/timer_kit/app.js:121` `mode` 信号 + 旧 `modeSwitch` View + canvas eyebrow，确认 | 用 SegmentedControl 替换 hit area；eyebrow 文本移除避免重复；旧测试锚点不删，新增段级锚点 |
| 23 份 guard harness 的 `R166_ALLOWED` | 21 份含 `R166_ALLOWED` 的 harness 白名单已包含 `runtime/shell.js` 与 `runtime/types/lume.d.ts`；本轮未新增 firmware/runtime 路径 | 无需机械追加 allowlist；全量回归 0 FAIL |
| `node tests/timer_kit.js` 先存基线 | 迁移前已跑，原始输出 `artifacts/r256/timer_kit-BEFORE.txt`，53 条 PASS | 迁移后 `timer_kit-AFTER.txt`，58 条 PASS（新增 5 条，旧断言全保留） |

## 2. 实现

### 2.1 `shell.SegmentedControl`（`runtime/shell.js`）

- `options`：字符串数组或 `{label, value?}` 记录，2..6 段；长度越界 `RangeError`，非数组 /
  非 ASCII 可打印标签 `TypeError`（r64 UI 字符串纪律）。
- `value`：整数索引或 signal getter；非函数值必须是整数，越界 clamp 到 `[0, n-1]`。
  **受控**：`onChange(index)` 只回报，不写回；没有内部状态副本。
- `width`（默认 `screen.w - 48`）、`height`（40..128，默认 48）、`x/y/parent/style?`；
  段宽按 `floor((width - 2*(n-1))/n)` 分配，余数给末段，使段宽 + 2px gap 精确等于总宽。
- 纯 View/Text：root（flex row、gap 2、`borderRadius<=12`、theme surface 底）+ 每段一个
  可点 View（`onPress` 在段上，整段即热区）+ 段内一个 Text（`fontSize 14`）。
- 选中段 `color('accent','#40D8B0')`，未选中 `color('surfaceAlt','#1C3449')`，
  root 用 `color('surface','#132435')`；均为 theme token getter，主题改色后新建的控件跟随。
  Text 另传 `color: function(){ return selected ? darkInk() : ink(); }`（`bg` / `text` token），
  见 §4 的 ABI 限制。
- 所有节点进 `cleanups[root]`，`shell.dispose(root)` 一次移除 root + n 段 + n 标签，且幂等。

### 2.2 类型与 API 文档

`.d.ts` shell namespace 新增 `SegmentedOption`、`SegmentedControlProps` 与
`function SegmentedControl(props?: SegmentedControlProps): lume.ui.Node`，注释对齐
Switch / Slider 风格。`python3 scripts/gen_api_docs.py` 重生成 `website/api.html`：
**172 → 173 entries**，`--check` 绿，`check_website.py` 四类 none。

### 2.3 消费方

- `examples/timer_kit/app.js`：mode 二态改为 `lume.ui.shell.SegmentedControl({options:['COUNTDOWN','STOPWATCH'], value:getter, onChange:setMode})`，
  放在 round SafeArea 内 `x:29,y:8,width:280,height:48`；原 `modeSwitch` 手写热区删除，
  canvas eyebrow 绘制删除，STATS 长按手势转挂到分段控件 root。`globalThis.timerKit`
  保留 `switchNode`（现指向分段 root）并新增 `modeSegment`。
- `examples/shell_demo/app.js`：新增 3 段 `SegmentedControl`，由 `page` signal 驱动
  （`value: () => page()` / `onChange: i => page.set(i)`），并新增显示当前选中的 Text。

## 3. 验证（原始输出见 `artifacts/r256/`）

```
# 1) 新 harness（契约 + mutation proof）
node tests/shell_segmented.js        -> 11 PASS  (shell_segmented.txt)
# 2) timer_kit 迁移前后
node tests/timer_kit.js  BEFORE      -> 53 PASS  (timer_kit-BEFORE.txt)
node tests/timer_kit.js  AFTER       -> 58 PASS  (timer_kit-AFTER.txt)
# 3) shell_demo + 组件族回归
node tests/shell_demo.js             -> 4 PASS   (shell_demo.txt)
for t in tests/shell_*.js tests/clickwheel.js tests/colorpicker.js; do node $t; done
                                     -> 0 FAIL   (shell-family.txt)
# 4) 全量回归
for t in tests/*.js; do node $t || echo FAIL $t; done
                                     -> 0 FAIL / HARNESS_TOTAL=123（基线 121 + 2 新 harness）
                                                  (regression-AFTER.txt)
# 5) CLI 单测
npm test --prefix tools/lume         -> 87 tests / 86 pass / 0 fail / 1 skipped (npm-test.txt)
# 6) 应用闭环
node tools/lume/lume.js check examples/timer_kit --no-emu  -> PASS (check-timer_kit.txt)
node tools/lume/lume.js check examples/shell_demo --no-emu -> PASS (check-shell_demo.txt)
# 7) playground
node tools/playground/build.mjs      -> 79 apps (playground-build.txt)
NODE_PATH=... node tools/playground/verify.mjs
                                     -> PASS all 79 examples (playground-verify.txt)
# 8) 文档门禁
gen_api_docs.py --check              -> 173 entries (api-check.txt)
check_website.py                     -> missing/invented/duplicates/signatures: none (website-check.txt)
gen_examples_gallery.py --check      -> 79 cards (gallery-check.txt)
# 9) 固件零改动（字节数 0）
git diff origin/main -- firmware/ runtime/prelude; git diff origin/main --stat -- firmware/
                                     -> 空 (firmware-zero-diff.txt)
# 10) 新增手工代码非 ASCII
grep -rPn '[^\x00-\x7F]' runtime/shell.js examples/timer_kit/app.js \
  examples/shell_demo/app.js tests/shell_segmented.js -> 0 命中 (ascii-scan.txt)
```

关键实测（host runner，真实 shell.js + 真 prelude）：三端 `press` 目标就是段 View，
`onChange` 载荷为 0/1/2；`idx.set(2)` 后 `create`/`remove` 均为 0、所有消息都是 `attr`，
accent 从段 0 移到段 2，`__allEffects.length` 不变；`dispose(root)` 移除 7 个节点且幂等。
timer_kit 用主题实测 `0x40D8B0`（accent）与 `0x1F2C3D`（surfaceAlt）随 mode 切换，
且切换不新建节点。shell_demo 按段 3 后 Text 依次变为 `Settings` / `selected 3` / `page 3 / 3`。

playground 重建不变式：`website/playground/sources/*.js` 中只有 `timer_kit.js` 与
`shell_demo.js` 变化（两份 app 本刀确实改了）；`apps/*.js` 中另外 14 份 bundle 变化，
全部是 import `runtime/shell.js` 的 app（shell.js 本体变了，esbuild 内联自然变化），
其余未动 app 的 source 与 bundle 逐字节不变。逐文件哈希前后对照见
`artifacts/r256/playground-BEFORE.sha256` / `playground-AFTER.sha256`。

## 4. 已知简化 / 真机 deferred

- **Text 深色 ink 受 ABI 限制**：bridge 没有 `LUME_ATTR_TEXT_COLOR`，`LUME_NODE_TEXT`
  在 C 侧固定白字（`lume_ui_bridge.c:465`）。本轮只按 Switch 先例传 `color` getter
  （host harness 用 Text 样式捕获验证其取值），板上对比度仍是白字，未做固件改动；
  登记在 `docs/KNOWN-SIMPLIFICATIONS.md` r256 节。
- **height 40..128 与 48px 触控红线的关系**：沿用 Switch 家族的参数区间，默认 48 满足
  红线；显式传 40 是调用方主动选择，板上使用建议 ≥48。
- `settings` 五页的 `ATTR_VISIBLE` 页面树语义与本控件不同层，本刀不迁移（硬套是回归风险）。
- CO5300 触控手感、段切换观感、对比度、sleep current、radio、bundle 推送全部
  **deferred to board bring-up**；host/browser 证据只覆盖代码链路，不声称真机验证。
- 未动 firmware、prelude、ui-bridge、gateway、vendored、tools/lume 与其他 examples；
  未改 roadmap 里程碑 checkbox；未 push。

## 5. 提交切片

1. `feat`: `runtime/shell.js`、`runtime/types/lume.d.ts`、`website/api.html`、
   `examples/timer_kit/app.js`、`examples/shell_demo/app.js`
2. `test`: `tests/shell_segmented.js`、`tests/shell_demo.js`、`tests/timer_kit.js`、
   `website/playground/**` 生成物（+ `artifacts/r256/` 原始输出随 docs 片）
3. `docs`: `docs/r256-report.md`、`docs/KNOWN-SIMPLIFICATIONS.md`、`docs/roadmap.md`、
   `artifacts/r256/`
