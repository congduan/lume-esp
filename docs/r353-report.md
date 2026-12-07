# Lume r353 Report — `lume.ui.shell.Card` 能力硬化（纯 JS runtime + 消费方 demo + host harness + 文档，零固件改动）

## 0. 开场基线与工作树状态

开场命令与原始输出：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
376ec43c (HEAD -> main, origin/main) docs(r352): add r352 report, roadmap result and known-simplifications entry
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.6G  93% /
```

基线 `HEAD` 为 `376ec43c`（r352 收口），与 `origin/main` 完全同步（`0/0`），主仓工作区干净；根分区使用率 93%（剩余 3.6G）。按约定新建隔离 worktree `/tmp/lume-r353-wt`（分支 `r353-card`，基于 `origin/main`），软链 `tools/lume/bin/qjsc` 与 `tools/lume/node_modules`，并在 worktree 内用 `--reference` 初始化子模块 `firmware/components/lume-render/lume-render-ext`（零固件源码改动），确保全量 `tests/*.js`（含 `tests/lume_k4_touch.js`）可完整运行。

---

## 1. 源码实证与设计边界

动代码前核对真实源码（原始输出）：

```text
$ sed -n '62,68p' runtime/shell.js
  function Card(p) {
    p = p || {};
    var style = {background:'surface',borderRadius:12,padding:16,gap:12,
      display:'flex',flexDirection:'column',scroll:'none'};
    Object.keys(p.style || {}).forEach(function (key) { style[key] = p.style[key]; });
    return View({parent:p.parent,style:style,onPress:p.onPress},p.children || []);
  }

$ sed -n '218,228p' runtime/types/lume.d.ts
  function safeInsets(shape: 'square' | 'round', size: number): SafeInsets;
  /** Parents children in a centered safe rectangle; warns once for known oversized View children. */
  function SafeArea(props?: SafeAreaProps): lume.ui.Node;
  /** Surface card with 12 px corners, 16 px padding and 12 px child gap. */
  function Card(props?: {parent?: lume.ui.Node; style?: lume.ui.Style;
    children?: lume.ui.Node[]; onPress?: () => void}): lume.ui.Node;
  /** Visual tone variants supported by shell.IconButton (r352). */
  type IconButtonTone = 'neutral' | 'primary' | 'danger';
  /** Props for shell.IconButton (r352). */
  interface IconButtonProps {
    /** Optional parent node id. */

$ grep -c "shell\.Card\b" examples/*/app.js | grep -v ':0'
examples/actionsheet_demo/app.js:2
examples/control_center/app.js:4
examples/skeleton_demo/app.js:2
examples/tooltip_demo/app.js:2

$ grep -n "function color\b\|function positive\b\|function callback\b" runtime/shell.js | head
61:  function color(name, fallback) { return function () { return lume.theme.get().colors[name] || fallback; }; }
661:  function positive(name, value, fallback, max, errorType) {
703:  function callback(name, value) {

$ grep -n "radius" runtime/shell.js | head -10
11:      danger:'#FF6B79',success:'#40D8B0'},radius:12,fontScale:1});
222:    var radius = typeof themeObj.radius === 'number' ? themeObj.radius : 12;
223:    var rowRadius = Math.max(0, Math.min(radius, 8));
326:        background: color('surface', '#132435'), borderRadius: radius,
751:    var radius = Math.min(12, Math.floor(height / 4));
755:      borderRadius: radius, scroll: 'none' } }, []);
758:      width: actionWidth, height: height, background: actionBg, borderRadius: radius,
768:      paddingLeft: 12, paddingRight: 12, borderRadius: radius, scroll: 'none' } },
1157:    var gap = 2, radius = Math.min(12, Math.floor(height / 2));
1167:      borderRadius: radius, background: color('surface', '#132435'), scroll: 'none' };
```

### 实证核对与简报细节差异记录

| 检查项 | 真实源码位置 | 实证结果 |
|---|---|---|
| `Card` 现状 | `runtime/shell.js:62-68` | 与简报一致：6 行实现、4 个 prop（`parent`/`style`/`onPress`/`children`），固定 7 个 style 键。 |
| 现有消费方统计 | `examples/*/app.js` | `grep -c "shell\.Card\b"` 为 4 个文件共 10 处匹配（其中 7 处真实调用 + 3 处文件头注释）；另发现 `examples/badge_pill_demo/app.js:212` 通过别名 `sh.Card(...)` 创建空卡后用 `parent:` 挂载子节点，触发一次 `Card` 无 `children`/`a11yLabel` 的 warn-once 提示，不影响功能与测试。 |
| `examples/` 目录计数 | `examples/*/app.js` vs `examples/*/` | 新增 `card_demo` 后含 `app.js` 的示例数由 `106 -> 107`（另有不含 `app.js` 的父目录 `examples/games/`，故 `examples/*/` 目录数为 108）；playground catalog 由 `102 -> 103`（39 round + 64 square）。 |
| 响应式 `tone` 与 `dispose` | `prelude.js:1319-1328`, `1175-1204`; `runtime/shell.js:706-709` | `tone: 'surface'` 保持字面 `'surface'`，`accent`/`danger`/`success` 通过函数 `style.background = function () { return cardToneBg(tone); }` 走 `prelude.js` 的 `__ownedEffects[id]` 绑定，随 `lume.theme.set()` 自动重绘；同时注册 `cleanups[id]`（调用 `__lume_dispatchRemove(id)` + `lume.removeChild(id)`），`shell.dispose(id)` 严格幂等并切断后续 theme 重绘与 press 派发。 |
| `View` 无底层 a11y 透传 | `prelude.js:1447-1459` | `View(props, children)` 不含原生 `a11yLabel` / `disabled` 语义透传通道；与 r352 `IconButton` 一致，JS 侧完成空卡 `console.warn`（模块级 `cardWarnedNoLabel` 守卫）与 `disabled: true` 的 `opacity: 0.45` + `cardNoop` 拦截，并在 `docs/KNOWN-SIMPLIFICATIONS.md` 登记。 |
| `tests/r166_guard.js` 范围 | `tests/lib/r166_guard.js` | `r166_guard` 仅守护 `firmware/`、`runtime/`、`tools/lume/` 路径列表，`runtime/shell.js` 与 `runtime/types/lume.d.ts` 已在 `ALLOWED`（125 项）中，无需改动 `ALLOWED`；需要同步目录计数的守卫为 `tests/design_token_audit.js`（102 -> 103，63 -> 64）与 `tests/ws_echo.js`（102 -> 103）。 |

### Canvas 预算与固件范围

- **Canvas 占用：`0` px**（纯 `NODE_VIEW` + `NODE_TEXT` + `NODE_BUTTON`，零 `NODE_CANVAS`）。
- **固件 / C / prelude 改动：`0` 行**（`git diff --stat 376ec43c..HEAD -- firmware/ sdkconfig*` 为空）。

---

## 2. Host Harness 用例矩阵（`tests/r353_card.js`，16/16 PASS）

| # | 用例 | 验证契约 |
|---|---|---|
| 1 | 导出、View 根、默认指标、0 Canvas | `typeof lume.ui.shell.Card === 'function'`，返回 `NODE_VIEW`，默认 `surface` (`0x132435`) / `radius 12` / `padding 16` / `gap 12`，0 Canvas |
| 2 | 向后兼容 `View` spy 快照与 `p.style` 优先级 | 不传新 prop 时 `styleKeys` 逐键严格匹配 `['background','borderRadius','padding','gap','display','flexDirection','scroll']` 且值一致，`p.style` 最高优先级覆盖全部默认项与新 prop |
| 3 | `tone: 'surface'` 响应式重绘 | 保持字面 `'surface'`，`lume.theme.set()` 后 `ATTR_BG_COLOR` 同步更新 |
| 4 | `tone: 'accent'` 响应式重绘 | 读取 `theme.colors.accent`（`0x40D8B0`），`lume.theme.set()` 后同步更新为新值（`0xF59E0B`） |
| 5 | `tone: 'danger'` 响应式重绘 | 读取 `theme.colors.danger`（`0xFF6B79`），`lume.theme.set()` 后同步更新（`0xE03344`） |
| 6 | `tone: 'success'` 响应式重绘 | 读取 `theme.colors.success`（`0x40D8B0`），`lume.theme.set()` 后同步更新为独立 `success` 色（`0x22C55E`） |
| 7 | 非法 `tone` 抛 `TypeError` | `'warning'` / `'primary'` / `'neutral'` / `''` / `123` / `null` / `true` 一律抛 `TypeError` |
| 8 | `padding`/`radius`/`gap` 非负整数校验 | 接受 `0` 与正整数并写入对应 attr；`-1`/`1.5`/`NaN`/`Infinity`/`-Infinity`/`'16'`/`null` 分别抛各自消息的 `RangeError` |
| 9 | `radius` 缺省读取 `theme.radius` 并兜底 12 | `theme.radius: 6` 时 `borderRadius === 6`；`theme.radius` 未定义时回落 `12` |
| 10 | `disabled: true` 降暗与 no-op 拦截 | `View` spy 验证 `opacity === 0.45`（`ATTR_OPACITY = 115`）、收到 no-op 而非原 `onPress`，保留 `tone` 配色，点按原回调计数严格为 0 |
| 11 | `disabled: false` 恢复点按与不透明 | `disabled: false` 不设 `opacity`，每次点按正常派发 `onPress` |
| 12 | 空卡缺 `a11yLabel` 仅警告一次 | 多次调用 `Card()` / `Card({})` / `Card({ children: [], a11yLabel: '' })` 时 `console.warn` 严格触发 1 次且节点正常创建 |
| 13 | 有 `children` 或非空 `a11yLabel` 零警告 | 传入 `children` 或非空 `a11yLabel` 时 0 次警告，`onPress` 正常派发 |
| 14 | 坏参健壮性 | `null` / 数字 / 数组 `props`、非数组 `children`、非函数 `onPress`、数组 `style` 均降级渲染不抛异常 |
| 15 | `shell.dispose(id)` 清理与幂等 | 二次调用仅 1 次 `remove`，dispose 后 `theme.set` 零 `setAttr`，`press` 零回调 |
| 16 | 消费方 `examples/card_demo/app.js` 冒烟 | 0 Canvas / 0 警告；全屏 `Text` 字号严格限定于 `14/20/32`；四张卡初色正确；点按 `surface`/`accent`/`success` 递增计数而禁用 `LOCKED` (`danger`) 不计数；`TOGGLE THEME` 在 `OCEAN`/`EMBER` 间实时重绘四张卡；`RESET` 清零；缺 `shell.Card` 或 `lume.ui.shell` 均降级渲染 `'card n/a'` |

---

## 3. 验证原始输出

### 3.1 `runtime/` Diff、API 文档与契约检查

```text
$ git diff --stat -- runtime/shell.js runtime/types/lume.d.ts
 runtime/shell.js        | 66 +++++++++++++++++++++++++++++++++++++++++++++----
 runtime/types/lume.d.ts | 35 +++++++++++++++++++++++---
 2 files changed, 93 insertions(+), 8 deletions(-)

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (222 entries)

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (86 JS, 254 d.ts, 0 warning(s))

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 103 apps
```

### 3.2 Host Harnesses 与全量 `tests/*.js` Sweep

```text
$ node tests/r353_card.js
PASS r353_card 1 exports shell.Card returning View node id with default metrics and 0 Canvas
PASS r353_card 2 backward-compatible View style snapshot matches key-for-key and p.style overrides defaults
PASS r353_card 3 surface tone keeps literal surface token and repaints on lume.theme.set
PASS r353_card 4 accent tone uses theme colors.accent and repaints reactively on lume.theme.set
PASS r353_card 5 danger tone uses theme colors.danger and repaints reactively on lume.theme.set
PASS r353_card 6 success tone uses theme colors.success and repaints reactively on lume.theme.set
PASS r353_card 7 unknown tone string or non-string throws TypeError
PASS r353_card 8 padding, radius and gap accept 0/positive ints and throw RangeError on invalid values
PASS r353_card 9 radius defaults to lume.theme.get().radius when defined and falls back to 12 when undefined
PASS r353_card 10 disabled sets opacity 0.45 and passes no-op onPress to View so caller callback never fires
PASS r353_card 11 disabled:false restores active onPress dispatch without opacity dimming
PASS r353_card 12 empty Card without a11yLabel warns exactly once and renders valid View nodes
PASS r353_card 13 Card with children or nonempty a11yLabel produces zero warnings and keeps onPress working
PASS r353_card 14 malformed props and non-array children degrade cleanly without throwing
PASS r353_card 15 shell.dispose(id) removes Card, stops post-dispose theme repaints and presses, and is idempotent
PASS r353_card 16 card_demo four tones, disabled LOCKED card, tap counter, TOGGLE THEME repaint, and card n/a fallback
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

$ node tests/design_token_audit.js | grep -E "^(PASS|FAIL|AUDIT)"
PASS catalog has 103 apps (39 round + 64 square)
PASS self-check catches all 4 violation types and passes compliant fixture
PASS audited every catalog app via real prelude
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=103 violations=0 (round=0 square=0) accepted=164 (round=59 square=105)

$ node tests/ws_echo.js | tail -n 5
PASS prelude callbacks: open -> async text echo -> binary echo -> close
PASS app full flow (GOT_IP -> connect -> send -> echo -> received)
PASS honest app without preset (no GOT_IP -> no connection attempt)
PASS registration metadata (103 apps / square / ASCII icon / generated artifacts)
PASS ASCII-only UI literals

$ total=0; fails=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "SWEEP total=$total fails=$fails"
SWEEP total=177 fails=0
```

### 3.3 CLI 单测、`lume check --no-emu`、站点校验、Playground 幂等与边界核查

```text
$ npm test --prefix tools/lume
ℹ tests 121
ℹ suites 0
ℹ pass 121
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 13541.789998

$ node tools/lume/lume.js check examples/card_demo --no-emu
lume check examples/card_demo

[PASS] bundle   100579 bytes (53 ms)
[PASS] composition 103 playground (39 round + 64 square), 0 problems
[PASS] contract 40 namespaces (86 JS, 254 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (29 ms)
[PASS] composition 103 playground (39 round + 64 square), 0 problems
[PASS] contract 40 namespaces (86 JS, 254 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ python3 scripts/check_website.py
examples.html gallery up to date (103 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 222 catalog entries, 222 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/card_demo.js website/playground/apps/card_demo.js > /tmp/r353_pg_a && \
  node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/card_demo.js website/playground/apps/card_demo.js > /tmp/r353_pg_b && \
  diff /tmp/r353_pg_a /tmp/r353_pg_b && cat /tmp/r353_pg_a && echo IDEMPOTENT=OK
627bb646ee756455fa3342b2a3f9d6d1d5dc4dce2c438e6b31209458063e7047  website/playground/sources/card_demo.js
b16bffb72f0795ded7d35307b21ace54cd5e6b6c670a959c35b5dfb1bfaef6dd  website/playground/apps/card_demo.js
IDEMPOTENT=OK

$ git diff --stat 376ec43c..HEAD -- firmware/ sdkconfig*
(empty)

$ grep -P '[^\x00-\x7F]' examples/card_demo/app.js tests/r353_card.js | wc -l
0
```

---

## 4. 设计取舍与已知简化

1. **`View` 无原生 a11y / disabled 透传**：实证 `prelude.js:1447-1459` 与 `lume_ui_bridge.h/.c` 的 `NODE_VIEW` 不支持 `a11yLabel` 或 `a11y disabled` 属性；本轮不改动 C/prelude，仅在 JS 侧做空卡无 `a11yLabel` 的一次性 `console.warn`（模块级 `cardWarnedNoLabel`）与 `disabled: true` 的 `opacity: 0.45` + `cardNoop` 回调屏蔽，并登记 `docs/KNOWN-SIMPLIFICATIONS.md`。
2. **`radius` 在挂载时读取 `lume.theme.get().radius`**：为严格满足向后兼容快照中 `style.borderRadius` 为数值 `12`（而非省略或函数），缺省 `radius` 在挂载时同步读取 `lume.theme.get().radius`（未定义或非法时回落 `12`），`theme.set()` 后背景 `tone` 响应式重绘，圆角不随运行中 `theme.radius` 动态变形。
3. **`shell.dispose(id)` 覆盖自身 owned effects 与 `onPress`**：`cleanups[id]` 调用 `__lume_dispatchRemove(id)` + `lume.removeChild(id)`，幂等卸载卡片自身背景 effect 与点按处理器；若外部传入的子节点挂有独立 `shell.*` cleanups，仍由调用方各自管理。
4. **`website/api.html` 条目数保持 222**：`Card` 原先已在 `lume.d.ts` 中，`gen_api_docs.py` 仅统计命名空间函数行不计 `type`/`interface`，本次更新为 `function Card(props?: CardProps): lume.ui.Node;` 并通过 `gen_api_docs.py --check` 与 `check_website.py`。

---

## 5. 验证口径边界

纯 host + `--no-emu` + playground 快照验证；未跑 esp32sim，无真机验收。CO5300 AMOLED 屏幕上的四色 `tone` 对比度、`disabled` 45% 透明度观感与 CST9220 触控手感留待接板验收。
