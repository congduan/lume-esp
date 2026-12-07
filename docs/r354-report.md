# Lume r354 Report — `lume.ui.shell.Stack` 响应式布局容器（纯 JS runtime + 消费方 app + host harness + 文档，零固件改动）

## 0. 开场基线与工作树状态

开场命令与原始输出：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
ac6b3a7d (HEAD -> main, origin/main, r354-stack) docs(r353): add r353 report, roadmap result and known-simplifications entry
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.3G  94% /
```

基线 `HEAD` 为 `ac6b3a7d`（r353 收口），与 `origin/main` 完全同步（`0/0`），主仓跟踪文件干净；根分区使用率 94%（剩余 3.3G）。独立 worktree `/tmp/lume-r354-wt`（分支 `r354-stack`，基线 `ac6b3a7d`）已就位且干净；软链 `tools/lume/node_modules` 与 `tools/lume/bin` 到主仓（零磁盘增量、命中 `.gitignore`），并以 `--reference` 初始化子模块 `firmware/components/lume-render/lume-render-ext`（零固件源码改动），保证全量 `tests/*.js`（含 `tests/lume_k4_touch.js`）可完整运行。

---

## 1. 源码实证与设计边界

动代码前核对真实源码（无重复实现与 prelude/theme 实证原始输出）：

```text
$ grep -n "Stack" runtime/shell.js runtime/types/lume.d.ts
(empty)

$ grep -n "function Row\|function Column\|function __flexBox" firmware/components/lume-engine/prelude/prelude.js
1470:function __flexBox(direction, props, children) {
1481:function Row(props, children) { return __flexBox('row', props, children); }
1482:function Column(props, children) { return __flexBox('column', props, children); }

$ grep -n "flexGrow must be\|unsupported flexWrap\|flexDirection !== undefined" firmware/components/lume-engine/prelude/prelude.js
1308:    if (typeof v !== 'number' || !isFinite(v) || Math.floor(v) !== v || v < 0 || v > 255) throw new Error('lume: flexGrow must be an integer 0..255');
1386:  if (s.display === 'flex' || s.flexDirection !== undefined || s.flexWrap !== undefined) {
1388:    if (wrap !== 'nowrap' && wrap !== 'wrap') throw new Error('lume: unsupported flexWrap');

$ grep -n "var spacing\|spacing = 12\|theme spacing must be" runtime/shell.js
7:  var spacing, spaced = {}, declared = {};
12:    spacing = 12;
18:      throw new Error('lume: theme spacing must be nonnegative integer pixels');
```

### 实证核对与关键坑点处置

| 检查项 | 真实源码位置 | 实证结果与处理 |
|---|---|---|
| 无重复 `Stack` 实现 | `runtime/shell.js`, `runtime/types/lume.d.ts` | `grep -n "Stack"` 均为空；`prelude.js` 仅有静态 `Row`/`Column`（强制覆写 `flexDirection`，无 `gap` token 订阅、无响应式 `direction` getter、无参数校验与 `children` 归一化）。 |
| `lume.theme.set` 中 `spacing` 更新时序 | `runtime/shell.js:14-30`, `prelude.js:435-445` | **实证发现关键时序坑**：原 `shell.js` 先调 `nativeThemeSet(next, options)`（同步 drain `__theme` signal 的所有 effect），之后才执行 `spacing = value`。若 `Stack` 在 owned effect 内读 `lume.theme.get().spacing`，同步 drain 时会读到旧 `spacing`。现改为在 `nativeThemeSet` 前原子写入 `spacing = value`，并在 `catch` 中回滚 `prevSpacing`，保持 `tests/shell_components.js` 非法 token 原子性不变的同时，让所有订阅 `__theme` 的 effect 立即读到新 `spacing`。 |
| `shell.js` 包装 `View` 的 `spaced` 注入 | `runtime/shell.js:34-60` | 包装后的 `View` 会在 `style.padding === undefined` 或 `style.gap === undefined` 时自动注入 `spacing` 并登记 `spaced[id]`（后续 `lume.theme.set({ colors })` 缺省 `spacing` 时会改写为 `0` 而非 `12`）。`Stack` 始终显式传入数值 `style.gap` 与 `style.padding = 0`（对象形态补四边 `paddingTop/Right/Bottom/Left`），避免被 `spaced[id]` 覆盖；若调用方 `p.style.padding` 覆写，则清除派生四边键确保 `p.style` 胜出。 |
| prelude `ATTR_FLEX_FLOW` 分支与值编码 | `prelude.js:225, 1386-1390` | `ATTR_FLEX_FLOW = 7`，值映射为 `['row','column','row-wrap','column-wrap']` -> `0..3`；`Stack` 构造 `style` 必含 `display:'flex'`，`'wrap'` + `'column'`（含静态默认与动态 getter 切换）直接抛 `RangeError('lume: Stack wrap is only supported on row direction')`，绝不写出非法 `3`。 |
| 单一 owned effect 与 0 新增 `onPause` | `runtime/shell.js:3784-3945` | 动态 `direction` getter 与主题 `gap` 共享挂在 `root` 上的**单条** `__ownedEffects[id]` effect（两者均静态或被 `p.style` 逃生舱覆写时为 **0 条**）；不新增 `lume.app.onPause` 订阅。 |
| `shell.dispose(root)` 清理链 | `runtime/shell.js:762-765`, `prelude.js:1175-1204` | `cleanups[id]` 先递归清理子节点（对带 `cleanups[cid]` 的子 shell 组件调 `dispose(cid)`，其余子项调 `__lume_dispatchRemove(cid)`），再调 `__lume_dispatchRemove(id)` 解绑根 owned effect 并调 `lume.removeChild(id)`；通过 `disposed` 标志与 `delete cleanups[id]` 保证严格幂等。 |
| `examples/` 目录与 catalog 计数 | `examples/*/app.js`, `tools/playground/build.mjs`, `website/playground/page.js` | 新增 `examples/stack_demo/app.js` 为第 `108` 个 `examples/*/app.js` / 第 `104` 个 catalog 条目（39 round + 65 square），同步 `tests/design_token_audit.js`（103 -> 104，64 -> 65）与 `tests/ws_echo.js`（103 -> 104）；`tests/lib/r166_guard.js` 已含 `runtime/shell.js` 与 `runtime/types/lume.d.ts` 无需改动。 |

### Canvas 预算与固件范围

- **Canvas 占用：`0` px**（纯 `NODE_VIEW` + `NODE_TEXT` + `NODE_BUTTON`，零 `NODE_CANVAS`）。
- **固件 / C / prelude 改动：`0` 行**（`git diff --stat -- firmware/ sdkconfig*` 为空）。

---

## 2. Host Harness 用例矩阵（`tests/r354_stack.js`，16/16 PASS）

| # | 用例 | 验证契约 |
|---|---|---|
| 1 | 导出、View 根、默认指标、0 Canvas、0 新增 `onPause` | `typeof lume.ui.shell.Stack === 'function'`，返回 `NODE_VIEW`，默认 `column`(flow=1)/`start`(0)/`stretch`(3)/`padding:0`/`gap:12`/`grow:undefined`，0 Canvas，不增 `onPause` |
| 2 | `row` / `column` / `row+wrap` 快照 | `View` spy 验证三者均产出 `display:'flex'` 与对应 `flexDirection`，`row+wrap` 产出 `flexWrap:'wrap'` 且 `ATTR_FLEX_FLOW` 分别为 `0`/`1`/`2` |
| 3 | 动态 `direction` getter 响应式重设 | signal 驱动 `direction: () => _dir()` 切换 `column` <-> `row` 仅重写 `ATTR_FLEX_FLOW`；静态或动态非法值抛 `TypeError` |
| 4 | `wrap:'wrap'` + `column` 拒绝与校验 | 缺省 `column`、显式 `column`、初始 getter 返回 `column` 及运行期从 `row` 切到 `column` 均抛 `RangeError('lume: Stack wrap is only supported on row direction')` 且不产 `column-wrap`(3)；非法 `wrap` 抛 `TypeError` |
| 5 | 缺省 `gap` 跟随 `theme.spacing` 并兜底 12 | 初始 12 -> `theme.set({ spacing: 20 })` 刷新 20 -> `spacing: 0` 刷新 0 -> `theme.set` 省略 `spacing` 回落 12 |
| 6 | 显式 `gap` 隔离主题与 `RangeError` | `gap: 0`/`6` 不随 `theme.set({ spacing: 28 })` 变化；负数/浮点/`NaN`/`Infinity`/非数字均抛 `RangeError('lume: Stack gap must be a nonnegative integer')` |
| 7 | 数字 `padding` 速写与类型/范围校验 | `0`/`16` 写 `ATTR_PADDING`；负/浮点/`NaN`/`Infinity` 抛 `RangeError`；`null`/字符串/布尔/数组/函数抛 `TypeError` |
| 8 | 对象 `padding` 四边补 0、抗主题覆盖与校验 | `{ top: 6, left: 14 }` 补 `right: 0, bottom: 0` 并写 `ATTR_PAD_TOP..LEFT`；后续 `theme.set({ spacing: 24 })` 不覆盖四边；非法边值抛 `RangeError` |
| 9 | `justify` 6 档白名单透传与报错信息 | 6 档值映射 `ATTR_FLEX_MAIN_ALIGN` 0..5；非法值抛 `TypeError` 且消息同时含非法值与允许集合 |
| 10 | `align` 4 档白名单透传与报错信息 | 4 档值映射 `ATTR_FLEX_CROSS_ALIGN` 0..3；非法值抛 `TypeError` 且消息同时含非法值与允许集合 |
| 11 | `grow` 整数 `0..255` 边界 | `0`/`1`/`255` 写 `ATTR_FLEX_GROW`(39)；`-1`/`256`/浮点/`NaN`/非数字抛 `RangeError` |
| 12 | `children` 归一化与过滤 | `undefined`/`[]`/`null`/`false` 均返回合法空 `View`；单节点 id 合法；嵌套数组拍平并丢弃 `null`/`false`/`undefined`；怪值抛 `TypeError` |
| 13 | `p.style` 逃生舱最高优先级与 `parent` 透传 | `p.style` 覆写 `flexDirection`/`justifyContent`/`alignItems`/`gap`/`padding` 且后续信号与 `theme.set` 不回写覆写项；`parent` 正确转发 |
| 14 | 单条 owned effect 预算 | 同时开启动态 `direction` + 主题 `gap` 时 `__ownedEffects[root].length === 1`；全静态时为 `0` |
| 15 | `shell.dispose(root)` 子树清理与幂等 | 重复 `dispose` 仅删 1 次，同时清理嵌套 `Stack` 与响应式子 `Text`，dispose 后信号与 `theme.set` 零 `setAttr` |
| 16 | 消费方 `examples/stack_demo/app.js` 冒烟 | 纯 ASCII、0 Canvas、字号严格 `14/20/32`；静态三色 row 条、`ROW`/`COLUMN` 原地切 `ATTR_FLEX_FLOW`、`JUSTIFY` 三档轮换、`TOGGLE THEME` 实时改 `spacing`（12 <-> 20）、缺 `shell.Stack`/`lume.ui.shell` 兜底 `'stack n/a'` |

---

## 3. 验证原始输出

### 3.1 `runtime/` Diff、API 文档与契约检查

```text
$ git diff --stat -- runtime/shell.js runtime/types/lume.d.ts
 runtime/shell.js        | 164 +++++++++++++++++++++++++++++++++++++++++++++++-
 runtime/types/lume.d.ts |  37 +++++++++++
 2 files changed, 200 insertions(+), 1 deletion(-)

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (223 entries)

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (87 JS, 255 d.ts, 0 warning(s))

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 104 apps
```

### 3.2 Host Harnesses 与全量 `tests/*.js` Sweep

```text
$ node tests/r354_stack.js
PASS r354_stack 1 exports shell.Stack returning View node id with defaults, 0 Canvas and 0 extra onPause
PASS r354_stack 2 row, column and row+wrap emit display:flex, flexDirection and flexWrap:wrap
PASS r354_stack 3 dynamic direction getter updates ATTR_FLEX_FLOW when signal changes and rejects bad values
PASS r354_stack 4 wrap:wrap on column throws RangeError without emitting illegal flow; bad wrap throws TypeError
PASS r354_stack 5 omitted gap tracks theme.spacing live on lume.theme.set and falls back to 12 when undefined
PASS r354_stack 6 explicit gap ignores theme.set and rejects negative/float/NaN/non-number with RangeError
PASS r354_stack 7 numeric padding applies ATTR_PADDING; bad numbers throw RangeError and bad types throw TypeError
PASS r354_stack 8 object padding fills missing sides with 0, survives theme.set, and throws RangeError on negatives
PASS r354_stack 9 justify passes all 6 legal values and throws TypeError with bad value and allowed list
PASS r354_stack 10 align passes all 4 legal values and throws TypeError with bad value and allowed list
PASS r354_stack 11 grow accepts integers 0..255 and throws RangeError outside range or non-integer
PASS r354_stack 12 children normalizes undefined, single id, nested arrays, drops null/false, rejects weird values
PASS r354_stack 13 caller style overrides all Stack-derived keys including flexDirection and gap; parent forwards
PASS r354_stack 14 uses at most one Stack-owned effect on root even when both direction and gap are reactive
PASS r354_stack 15 shell.dispose(root) detaches owned effects and child subtree cleanly and is idempotent
PASS r354_stack 16 stack_demo row strip, ROW/COLUMN live flow, JUSTIFY cycle, TOGGLE THEME spacing gap, and stack n/a fallback
ALL r354_stack CHECKS PASSED (16 cases)

$ node tests/r353_card.js | tail -n 1
ALL r353_card CHECKS PASSED (16 cases)

$ node tests/r352_icon_button.js | tail -n 1
ALL r352_icon_button CHECKS PASSED (16 cases)

$ node tests/r351_skeleton.js | tail -n 1
ALL r351_skeleton CHECKS PASSED (14 cases)

$ node tests/r350_tooltip.js | tail -n 1
ALL r350_tooltip CHECKS PASSED (13 cases)

$ node tests/r345_accordion.js | tail -n 1
PASS 10 r345 Accordion cases

$ node tests/r166_guard.js | tail -n 1
ALL R166 GUARD SELF-TEST CASES PASSED

$ node tests/design_token_audit.js | tail -n 2
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=104 violations=0 (round=0 square=0) accepted=164 (round=59 square=105)

$ node tests/ws_echo.js | tail -n 2
PASS registration metadata (104 apps / square / ASCII icon / generated artifacts)
PASS ASCII-only UI literals

$ total=0; fails=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "SWEEP total=$total fails=$fails"
SWEEP total=178 fails=0
```

### 3.3 CLI 单测、`lume check --no-emu`、站点校验、Playground 幂等与边界核查

```text
$ npm test --prefix tools/lume
# tests 121
# suites 0
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 12832.139859

$ node tools/lume/lume.js check examples/stack_demo --no-emu
lume check examples/stack_demo

[PASS] bundle   105092 bytes (84 ms)
[PASS] composition 104 playground (39 round + 65 square), 0 problems
[PASS] contract 40 namespaces (87 JS, 255 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (37 ms)
[PASS] composition 104 playground (39 round + 65 square), 0 problems
[PASS] contract 40 namespaces (87 JS, 255 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ python3 scripts/check_website.py
examples.html gallery up to date (104 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 223 catalog entries, 223 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/stack_demo.js website/playground/apps/stack_demo.js > /tmp/r354_pg_a && \
  node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/stack_demo.js website/playground/apps/stack_demo.js > /tmp/r354_pg_b && \
  diff /tmp/r354_pg_a /tmp/r354_pg_b && cat /tmp/r354_pg_a && echo IDEMPOTENT=OK
25bef303751a6ce263186393c2819570dfab5b9c095b1a6657dd7fdd1ef31cf9  website/playground/sources/stack_demo.js
73d94af15ef9a84764e288459a02e841849659629e8c3220dd67236f1f89b2d5  website/playground/apps/stack_demo.js
IDEMPOTENT=OK

$ git diff --stat -- firmware/ sdkconfig*
(empty)

$ ls examples/*/app.js | wc -l
108

$ python3 non-ASCII check
examples/stack_demo/app.js: non_ascii=0
tests/r354_stack.js: non_ascii=0
runtime/shell.js (added lines): non_ascii=0
runtime/types/lume.d.ts (added lines): non_ascii=0
```

---

## 4. 设计取舍与已知简化

1. **`lume.theme.set` 中 `spacing` 前置原子更新**：`runtime/shell.js` 原先在 `nativeThemeSet()` 之后才更新闭包变量 `spacing`，导致同步 drain `__theme` 的 effect 读到旧 `spacing`；改为 `try/catch` 包裹并在 `nativeThemeSet` 前更新、抛错回滚 `prevSpacing`，既保持原异常原子性又让 `Stack` 单条 owned effect 在 `theme.set()` 当拍拿到最新 `spacing`。
2. **仅 `direction` 支持 getter 函数、`gap` 通过 `theme.spacing` 响应**：按契约 `justify`/`align`/`padding`/`wrap`/`grow` 为挂载期静态属性，其中 `stack_demo` 通过 `shell.dispose(dynStack)` 重建演示 `justify` 轮换，而 `ROW`/`COLUMN` 切换直接由 `direction` signal getter 在原节点就地重写 `ATTR_FLEX_FLOW`。
3. **对象 `padding` 下先置 `style.padding = 0`**：防 `shell.js` 包装版 `View` 将缺省 `padding` 纳入 `spaced[id]` 并在后续 `theme.set` 时覆写四边；若调用方 `p.style.padding` 覆写则清掉派生四边键保证逃生舱语义。
4. **`wrap: 'wrap'` 严格限定 `direction: 'row'`**：虽然 `prelude.js` 接受 `column-wrap`，但 `Stack` 按契约拒绝 `'wrap'` + `'column'`（含动态 getter 运行期切回 `'column'`），抛出 `RangeError('lume: Stack wrap is only supported on row direction')` 而不静默降级。

---

## 5. 验证口径边界

纯 host + `--no-emu` + playground 快照验证；未跑 `idf.py build`，未跑 esp32sim，无真机验收。CO5300 AMOLED 上 LVGL flex 行/列动态切换重排观感、`space-between`/`row-wrap` 排版与 CST9220 触控手感留待接板验收。
