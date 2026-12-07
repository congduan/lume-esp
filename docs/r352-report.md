# Lume r352 Report — `lume.ui.shell.IconButton` 消费刀 + 无障碍硬化

## 0. 开场基线与零消费方实证

开场命令与原始输出：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
8ac4b61d (HEAD -> main, origin/main) docs(r351): add r351 report, roadmap result and known-simplifications entry
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.6G  93% /
```

基线 `HEAD` 为 `8ac4b61d`，与 `origin/main` 完全同步（`0/0`），工作区干净；根分区使用率 93%（剩余 3.6G），本轮为纯 JS runtime + demo + harness + 文档改动，不跑完整固件 `idf.py build` 与 `esp32sim`。

开工前实证（零消费方 demo + 现有实现与 a11y 现状）：

```text
$ grep -l "shell\.IconButton\b" examples/*/app.js || echo "(empty)"
(empty)

$ sed -n '69,75p' runtime/shell.js
  function IconButton(p) {
    p = p || {};
    var size = positive('IconButton size',p.size,56,120);
    var style = {width:size,height:size,borderRadius:999,background:'surfaceAlt'};
    Object.keys(p.style || {}).forEach(function (key) { style[key] = p.style[key]; });
    return Button({parent:p.parent,title:p.title || '',style:style,onPress:p.onPress});
  }

$ sed -n '224,226p' runtime/types/lume.d.ts
  /** Round button for compact actions. Default touch target is 56 px. */
  function IconButton(props?: {parent?: lume.ui.Node; title?: string;
    size?: number; style?: lume.ui.Style; onPress?: () => void}): lume.ui.Node;

$ grep -n "function positive\|function positiveA11y\|function callback" runtime/shell.js | head
598:  function positive(name, value, fallback, max, errorType) {
640:  function callback(name, value) {

$ grep -n "ariaLabel\|accessibilityLabel\|a11y" runtime/types/lume.d.ts | head
(empty)
```

---

## 1. 源码实证与设计边界

动代码前核对真实源码：

| 检查项 | 真实源码位置 | 实证结果 |
|---|---|---|
| 零消费方 demo | `examples/*/app.js` | 开工前 `grep -l "shell\.IconButton\b" examples/*/app.js` 为空；仅 `runtime/shell.js:1365` (`shell.TextField` 内部清除键 `size: clearSize = Math.min(48, height)`) 与 `tests/shell_components.js:16` 引用。 |
| `positive()` 真实语义 | `runtime/shell.js:598-603` | `positive(name, value, fallback, max, errorType)` 校验整数 `1..max`（**不夹取**），默认抛 `RangeError`。因内部调用方 `shell.TextField` 传入 `size: 48`（40..48），`IconButton` 保留 `positive('IconButton size', p.size, 56, 120)` 的 `1..120` `RangeError` 契约，并在其前显式校验 `p.size !== undefined && (typeof p.size !== 'number' || !isFinite(p.size))` 抛 `TypeError`。 |
| 主题颜色键 | `runtime/shell.js:8-11` | `lume.theme.get().colors` 含 `surfaceAlt` (`#1C3449`)、`accent` (`#40D8B0`)、`danger` (`#FF6B79`)、`surface` (`#132435`)、`text` (`#F2F7FB`)、`textDim` (`#9EB3C6`)。`primary` / `danger` 使用函数型 `style.background` + `style.color` 与 `ATTR_TEXT_COLOR` (58) 的 `__ownedEffects[id]` 绑定，随 `lume.theme.set()` 响应式重绘。 |
| `disabled` 降暗与回调屏蔽 | `prelude.js:1428`; `runtime/shell.js:228` | prelude 无现成 dim 色辅助函数；沿用 `ActionSheet` 既有禁用行约定（`style.opacity = 0.45`，写 `ATTR_OPACITY = 15` 为 `115`）+ `background: 'surfaceAlt'`。`disabled: true` 时向 `Button` 传递 `iconButtonNoop`（而非原 `p.onPress`），确保点按时原回调计数严格为 0。 |
| `Button` 无 a11y 透传 | `prelude.js:1526-1536`; `lume_ui_bridge.c` | `Button(props)` 仅处理 `parent` / `style` / `title` / `onPress`，**不支持 `a11y`/`a11yLabel`/`disabled` 透传**，已跳过透传并登记 `docs/KNOWN-SIMPLIFICATIONS.md`。`title` 与 `a11yLabel` 均缺省时经模块级 flag `iconButtonWarnedNoLabel` 仅 `console.warn` 一次且正常渲染。 |
| `shell.dispose(id)` | `runtime/shell.js:33, 643-646`; `prelude.js:1175-1204` | 注册 `cleanups[id]`：先调 `__lume_dispatchRemove(id)` 解绑 `__ownedEffects[id]` 与 `__pressHandlers[id]`，再调 `lume.removeChild(id)`；二次调用因 `cleanups[id]` 已删除而严格幂等，dispose 后 `theme.set` 与 `press` 均零副作用。 |
| `gen_api_docs.py` 条目计数 | `scripts/gen_api_docs.py:84-90` | 仅统计命名空间内的 `function` 声明行数（不计 `type`/`interface`）；`lume.ui.shell.IconButton` 原先已在表中，本次将行内对象签名更新为 `function IconButton(props?: IconButtonProps): lume.ui.Node;`，故 `website/api.html` 总条目数保持 `222`（原简报预估的 222 -> 223 基于新增函数假设，以脚本实证为准）。 |

### Canvas 预算与固件范围

- **Canvas 占用：`0` px**（纯 `NODE_BUTTON`，零 `NODE_CANVAS`）。
- **固件 / C / prelude 改动：`0` 行**（`git diff --stat -- firmware/ sdkconfig*` 为空）。

---

## 2. Host Harness 用例矩阵（`tests/r352_icon_button.js`，16/16 PASS）

| # | 用例 | 验证契约 |
|---|---|---|
| 1 | 导出、Button 根、0 Canvas | `typeof lume.ui.shell.IconButton === 'function'`，返回 `NODE_BUTTON` 节点 id，默认 56x56 / radius 999，0 Canvas |
| 2 | 向后兼容 style 快照（`Button` spy） | 缺省 `tone`/`disabled`/`a11yLabel` 时传给 `Button` 的 style 与 r351 逐键一致（`width/height/borderRadius/background` + `p.style` 覆盖），`title`/`onPress` 原样透传 |
| 3 | `size` 校验 | 48/56/96/120 通过；`NaN`/`Infinity`/`-Infinity`/`'56'`/`null` 抛 `TypeError`；`0`/`-12`/`121`/`56.5` 沿用 `positive()` 抛 `RangeError` |
| 4 | `tone: 'neutral'` 响应式重绘 | 使用 `surfaceAlt` (`0x1C3449`)，`lume.theme.set` 后实时更新 `ATTR_BG_COLOR` |
| 5 | `tone: 'primary'` 响应式重绘 | 使用 `accent` (`0x40D8B0`) 底 + `surface` (`0x132435`) 字色（`ATTR_TEXT_COLOR=58`），`theme.set` 后底色与字色同步重绘 |
| 6 | `tone: 'danger'` 响应式重绘 | 使用 `danger` (`0xFF6B79`) 底 + `surface` (`0x132435`) 字色，`theme.set` 后底色与字色同步重绘 |
| 7 | 非法 `tone` 抛 `TypeError` | `'warning'` / `'accent'` / `''` / `123` / `null` / `true` 一律抛 `TypeError` |
| 8 | `disabled: true` 降暗与 no-op 拦截 | `Button` spy 断言 `background='surfaceAlt'`、`opacity=0.45`（`ATTR_OPACITY=115`）、收到的是 no-op 而非原 `onPress`，点按原 spy 计数为 0 |
| 9 | `disabled: true -> false` 恢复可点 | 切回 `disabled: false` 恢复 tone 配色与真实 `onPress` 派发 |
| 10 | `p.style` 覆盖优先级 | 调用方 `style.background`/`borderRadius`/`color` 覆盖默认与 tone 值 |
| 11 | 缺 `title` 与 `a11yLabel` 仅警告一次 | 多次调用 `IconButton({})` / `{title:''}` / `()` 时 `console.warn` 严格触发 1 次，不抛异常且正常渲染 |
| 12 | 提供 `a11yLabel` 或 `title` 零警告 | 仅传 `a11yLabel`（`title` 为空/缺省）或仅传 `title` 时 0 次 `console.warn` |
| 13 | 坏参健壮性 | 缺省/`null`/数字/数组 `props`、非字符串 `title`/`a11yLabel`、非函数 `onPress`、非法 `style` 均降级渲染不抛异常 |
| 14 | `shell.dispose(id)` 清理与幂等 | 移除节点、二次调用幂等（仅一次 `remove`）、dispose 后 `theme.set` 零 `setAttr`、`press` 零回调 |
| 15 | `shell.TextField` 内部 48px 清除键回归 | `TextField({ clearable: true })` 挂载 48x48 `'X'` `IconButton` 零警告、点按清空输入 |
| 16 | 消费方 `examples/icon_button_demo/app.js` 冒烟 | 0 Canvas / 0 警告；`PREV`/`PLAY`/`NEXT`/`+`/`-` 更新 `<title> pressed N`；初始禁用 `MUTE` 点按不触发事件；`TOGGLE MUTE` 双向切换；`CYCLE SIZE` 56->72->96->56 并释放旧节点；缺 `shell.IconButton` 渲染 `'iconbutton n/a'` |

---

## 3. 验证原始输出

### 3.1 `runtime/` Diff、API 文档与契约检查

```text
$ git diff --stat -- runtime/shell.js runtime/types/lume.d.ts
 runtime/shell.js        | 73 +++++++++++++++++++++++++++++++++++++++++++++----
 runtime/types/lume.d.ts | 31 +++++++++++++++++++--
 2 files changed, 96 insertions(+), 8 deletions(-)

$ grep -l "shell\.IconButton\b" examples/*/app.js
examples/icon_button_demo/app.js

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (222 entries)

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (86 JS, 254 d.ts, 0 warning(s))

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 102 apps
```

### 3.2 Host Harnesses 与全量 `tests/*.js` Sweep

```text
$ node tests/r352_icon_button.js
PASS r352_icon_button 1 exports shell.IconButton returning Button node id with 0 Canvas
PASS r352_icon_button 2 backward-compatible style snapshot matches r351 key-for-key and passes title/onPress to Button
PASS r352_icon_button 3 size keeps positive 1..120 integer check (RangeError) and throws TypeError on non-finite/non-number
PASS r352_icon_button 4 neutral tone uses theme surfaceAlt and repaints on lume.theme.set
PASS r352_icon_button 5 primary tone uses theme accent bg and surface fg and repaints reactively on theme.set
PASS r352_icon_button 6 danger tone uses theme danger bg and surface fg and repaints reactively on theme.set
PASS r352_icon_button 7 invalid tone string or non-string throws TypeError
PASS r352_icon_button 8 disabled dims surfaceAlt background and passes no-op to Button so onPress is never called
PASS r352_icon_button 9 switching from disabled:true to disabled:false restores onPress dispatch and tone styling
PASS r352_icon_button 10 user p.style overrides background, borderRadius, opacity and color cleanly
PASS r352_icon_button 11 missing both title and a11yLabel warns exactly once and renders valid Button nodes
PASS r352_icon_button 12 providing a11yLabel or title produces zero console.warn calls
PASS r352_icon_button 13 malformed props (null/primitive/array/non-string title/non-function onPress) degrade without throwing
PASS r352_icon_button 14 shell.dispose(id) removes Button, blocks post-dispose theme repaints and presses, and is idempotent
PASS r352_icon_button 15 shell.TextField clearable IconButton (size 48) keeps working with zero warnings
PASS r352_icon_button 16 icon_button_demo media strip, tones, mute disabled toggle, size cycle, and iconbutton n/a fallback
ALL r352_icon_button CHECKS PASSED (16 cases)

$ node tests/r351_skeleton.js
PASS r351_skeleton 1 exports shell.Skeleton returning View root with 0 Canvas and no interaction
PASS r351_skeleton 2 default lines preset renders 3 text blocks (100%, 100%, 60%) with 14px height and 4px radius
PASS r351_skeleton 3 card preset renders 96px rect (radius 12) followed by 3 text lines
PASS r351_skeleton 4 avatar preset renders 48px circle beside 3 stacked text lines
PASS r351_skeleton 5 custom preset renders exact items in order; empty items returns empty View; non-custom ignores items
PASS r351_skeleton 6 shimmerMs > 0 uses a single setInterval across all blocks and breathes bg color
PASS r351_skeleton 7 shimmerMs === 0 starts zero interval timers
PASS r351_skeleton 8 shimmerCount > 0 auto-clears interval after exact pass count and settles at base color
PASS r351_skeleton 9 default color is live 8% textDim-over-surface blend and repaints on theme.set
PASS r351_skeleton 10 explicit color hex is used directly and survives theme.set unchanged
PASS r351_skeleton 11 shell.dispose(root) stops interval, removes subtree, blocks post-dispose repaints, and is idempotent
PASS r351_skeleton 12 PAUS clears all live Skeleton instances via existing single onPause hook
PASS r351_skeleton 13 missing/malformed props, bad items, and invalid shimmerMs degrade gracefully without throwing
PASS r351_skeleton 14 skeleton_demo loading->card transition, RELOAD, CYCLE PRESET, and skeleton n/a fallback
ALL r351_skeleton CHECKS PASSED (14 cases)

$ node tests/r350_tooltip.js
PASS r350_tooltip 1 exports shell.Tooltip returning idempotent close() with 0 Canvas nodes
PASS r350_tooltip 2 missing/empty text and invalid props throw TypeError
PASS r350_tooltip 3 durationMs throws RangeError on non-integer/out-of-range; auto 1800/2600 and 0 manual
PASS r350_tooltip 4 auto placement picks side with most room (top/bottom/right/left + tie) on 480x480 square
PASS r350_tooltip 5 auto placement stays strictly inside 466x466 round inscribed safe square [76..389]
PASS r350_tooltip 6 preferred placement flips to opposite side on overflow and centers if all 4 overflow
PASS r350_tooltip 7 showArrow:false omits arrows; modal:false has no mask and modal:true adds 0.35 mask
PASS r350_tooltip 8 singleton replacement closes prior tooltip cleanly and prevents coexistence
PASS r350_tooltip 9 auto-dismiss runs 180ms opacity fade-out and handles missing lume.anim gracefully
PASS r350_tooltip 10 PAUS clears active tooltip and bubble tap closes once without double onClose
PASS r350_tooltip 11 theme color updates repaint Tooltip text and surface reactively
PASS r350_tooltip 12 rapid 5x Tooltip opens keep exactly 1 live bubble and 0 Canvas nodes
PASS r350_tooltip 13 tooltip_demo card tap, SHOW ALL singleton replace, CLOSE idempotency, and n/a fallback
ALL r350_tooltip CHECKS PASSED (13 cases)

$ total=0; fails=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "SWEEP total=$total fails=$fails"
SWEEP total=177 fails=0
```

目录计数守卫原始输出（`tests/design_token_audit.js` + `tests/ws_echo.js`）：

```text
$ node tests/design_token_audit.js | grep -E "^(PASS|FAIL|AUDIT)"
PASS catalog has 102 apps (39 round + 63 square)
PASS self-check catches all 4 violation types and passes compliant fixture
PASS audited every catalog app via real prelude
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=102 violations=0 (round=0 square=0) accepted=164 (round=59 square=105)

$ node tests/ws_echo.js | tail -n 5
PASS prelude callbacks: open -> async text echo -> binary echo -> close
PASS app full flow (GOT_IP -> connect -> send -> echo -> received)
PASS honest app without preset (no GOT_IP -> no connection attempt)
PASS registration metadata (102 apps / square / ASCII icon / generated artifacts)
PASS ASCII-only UI literals
```

### 3.3 CLI 单测、`lume check --no-emu`、站点校验与 Playground 幂等

```text
$ npm test --prefix tools/lume
1..121
# tests 121
# suites 0
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 15316.092317

$ node tools/lume/lume.js check examples/icon_button_demo --no-emu
lume check examples/icon_button_demo

[PASS] bundle   99171 bytes (52 ms)
[PASS] composition 102 playground (39 round + 63 square), 0 problems
[PASS] contract 40 namespaces (86 JS, 254 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (32 ms)
[PASS] composition 102 playground (39 round + 63 square), 0 problems
[PASS] contract 40 namespaces (86 JS, 254 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ python3 scripts/check_website.py
examples.html gallery up to date (102 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 222 catalog entries, 222 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/icon_button_demo.js > /tmp/a && \
  node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/icon_button_demo.js > /tmp/b && \
  diff /tmp/a /tmp/b && cat /tmp/a && echo IDEMPOTENT=OK
91a4d91f51d58a3bf54d5d4fd966c93b79e7bd519546f486946aeb36c81f986b  website/playground/sources/icon_button_demo.js
IDEMPOTENT=OK

$ git diff --stat -- firmware/ sdkconfig*
(empty)

$ grep -P '[^\x00-\x7F]' examples/icon_button_demo/app.js tests/r352_icon_button.js | wc -l
0
```

---

## 4. 设计取舍与已知简化

1. **`Button` 不支持 a11y 透传**：实证 `prelude.js:1526-1536` 与 `lume_ui_bridge.h/.c` 不存在 `a11y` / `ariaLabel` / `a11y disabled` 属性；本轮不虚构 `Button` prop，跳过透传并在 `docs/KNOWN-SIMPLIFICATIONS.md` 登记；同时保留 `a11yLabel` 校验逻辑，在 `title` 与 `a11yLabel` 均缺省时 `console.warn` 仅提示一次且正常渲染。
2. **`size` 沿用 `positive()` 1..120 校验**：`runtime/shell.js:598-603` 的 `positive()` 是区间校验（抛 `RangeError`）而非夹取，且内部调用方 `shell.TextField`（`:1365`）传入 `size: Math.min(48, height)`（48px）；为保持内部及调用方兼容，保留 `positive(..., 56, 120)` 并在其前对非有限/非数字 `size` 抛 `TypeError`。
3. **`primary` / `danger` 字色在真机 bridge 的已知边界**：JS 侧通过挂在 `__ownedEffects[id]` 上的 effect 响应式写入 `ATTR_TEXT_COLOR` (58) 为 `theme.colors.surface`；但实证 `lume_ui_bridge.c:492,662` 在 `LUME_NODE_BUTTON` 创建时对内部 `lv_label` 直接设置了白色局部样式而 `LUME_ATTR_TEXT_COLOR` 写在外层 `obj` 上，真机上按钮标签前景对比度需待后续 bridge/接板验收处理（本轮零固件改动，已登记 `KNOWN-SIMPLIFICATIONS.md`）。
4. **`website/api.html` 条目数保持 222**：`IconButton` 原先已在 `lume.d.ts` 中，`gen_api_docs.py` 仅统计命名空间函数行不计 `type`/`interface`，本次更新签名行为 `function IconButton(props?: IconButtonProps): lume.ui.Node;` 并通过 `gen_api_docs.py --check` 与 `check_website.py`。

---

## 5. 验证口径边界（无模拟器 / 无真机验收）

本轮为纯 JS runtime + `.d.ts` + host harness + 消费方示例 + playground 快照改动，**零固件改动**（`git diff --stat -- firmware/ sdkconfig*` 为空）。全部验证均在宿主机 Node.js / Python 环境完成（`tests/*.js` 177/177、`npm test --prefix tools/lume` 121/121、`lume check --no-emu`、`lume contract`、`lume composition`、`check_website.py` 与两轮 playground 幂等）；**未运行 esp32sim，也未进行真机上板验收**，CO5300 AMOLED 色彩对比度、disabled 45% 透明度观感与 CST9220 触控手感留待接板验收。
