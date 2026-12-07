# Lume r362 Report — `lume.ui.shell.Timeline` 垂直时间线组件（纯 JS runtime + 消费方 app + host harness + 文档，零固件改动）

## 0. 开场基线与工作树状态

开场命令与原始输出：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
f9dd2238 (HEAD -> main) docs(r361): add r361 report, roadmap result and known-simplifications entry
6	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.5G  93% /
```

基线 `HEAD` 为 `f9dd2238`（r361 收口，本地领先 `origin/main` 6 commits，`origin/main` 未前进），跟踪文件干净；根分区使用率 93%（剩余 3.5G），本轮不跑 `idf.py build` 与 esp32sim。

---

## 1. 源码实证与设计边界

动代码前实证无重复组件，并核对 `Stack`、`Table` 及 `prelude.js` 真实契约（原始输出）：

```text
$ grep -n "function Timeline\|shell.Timeline" runtime/shell.js runtime/types/lume.d.ts; echo "EXIT=$?"
EXIT=1

$ grep -n "function Stack(" runtime/shell.js
3823:  function Stack(props, children) {

$ sed -n '/r361: static data table/,/^  shell.Table/p' runtime/shell.js | head -40
  /* r361: static data table (lume.ui.shell.Table).
   * Pure View/Text layout: zero Canvas, zero timers, zero effects, zero extra
   * pause hooks, zero firmware/prelude changes. Fixed columns are
   * allocated first and the remaining width is split equally across auto
   * columns (Math.floor, last auto column absorbs the integer remainder) so
   * header and body rows align column-by-column on exact x/width metrics. */
  var TABLE_FALLBACK = {
    bg: '#07111D',
    surface: '#132435',
    surfaceAlt: '#1C3449',
    text: '#F2F7FB',
    textDim: '#9EB3C6',
    accent: '#40D8B0',
    danger: '#FF6B79',
    success: '#40D8B0'
  };
  function tableHex(v, fallback) {
    return (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v)) ? v.toUpperCase() : fallback;
  }
  function tableContrastInk(hex, darkInk, lightInk) {
    var n = parseInt(hex.slice(1), 16);
    var lum = (((n >> 16) & 255) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
    return lum >= 128 ? darkInk : lightInk;
  }
  function tableResolveColors() {
    var themeObj = lume.theme.get();
    var cols = (themeObj && themeObj.colors) || {};
    return {
      bg: tableHex(cols.bg, TABLE_FALLBACK.bg),
      surface: tableHex(cols.surface, TABLE_FALLBACK.surface),
      surfaceAlt: tableHex(cols.surfaceAlt, TABLE_FALLBACK.surfaceAlt),
      text: tableHex(cols.text, TABLE_FALLBACK.text),
      textDim: tableHex(cols.textDim, TABLE_FALLBACK.textDim),
      accent: tableHex(cols.accent, TABLE_FALLBACK.accent),
      danger: tableHex(cols.danger, TABLE_FALLBACK.danger),
      success: tableHex(cols.success, TABLE_FALLBACK.success)
    };
  }
  function tablePosInt(raw, fallback) {
    if (typeof raw !== 'number' || !isFinite(raw) || raw <= 0) return fallback;
```

### 实证核对与设计要点

| 检查项 | 真实源码位置 | 实证结果与处理 |
|---|---|---|
| 无重复 `Timeline` 实现 | `runtime/shell.js`, `runtime/types/lume.d.ts` | `grep` 返回空（`EXIT=1`），零重复实现。 |
| 样式键名、单行截断与零 effect 契约 | `firmware/components/lume-engine/prelude/prelude.js:1319-1427` | `prelude.js` 使用 `style.background`（非 `backgroundColor`），`longMode` 合法枚举为 `wrap` / `dots` / `scroll` / `scroll-circular` / `clip`（无 `single`），故单行截断标题使用 `longMode: 'dots'`、`detail` 长文本使用 `longMode: 'wrap'`。所有 `View` 显式声明 `borderRadius`、`padding: 0`、`gap`，所有颜色在构造期从 `lume.theme.get().colors` 快照解析为 `#RRGGBB`，确保 `__allEffects.length` 增量为 `0`。 |
| 主题真实键名与无亮度反色 | `runtime/shell.js:9-11` | 默认主题真实 9 键：`bg` / `primary` / `surface` / `surfaceAlt` / `text` / `textDim` / `accent` / `danger` / `success`（无 `warning`）。`tone` 直接映射 `neutral -> textDim`、`accent -> accent`、`danger -> danger`、`success -> success`，非法 `tone` 抛 `TypeError` 并列出全部 4 个允许值；圆点上无文字，不做亮度自适应墨色。 |
| 圆点与竖线几何连续性 | `runtime/shell.js` (`Timeline`), `firmware/components/lume-ui-bridge/lume_ui_bridge.c:647-657` | 根为 `flexDirection: 'column'`（`gap: 0`）的 `View`；每个事件为 `flexDirection: 'row'`（`gap: railGap`）子 `View`。左轨道列 `width: railWidth` 内圆点 `x = Math.round((railWidth - dotSize) / 2)`、`borderRadius = Math.floor(dotSize / 2)`，`outline: true` 时省略 `background`（LVGL 默认透明底）并设 `borderWidth` + `borderColor`（零 Canvas、零 Unicode）。`itemGap` 拆为下延伸 `extBot` 与上延伸 `extTop`（偶数时各 `itemGap / 2`）落入文本列 `paddingBottom`/`paddingTop`，1px 竖线 `x = Math.max(0, Math.round(railWidth / 2) - 1)` 仅绘制在事件之间：首事件仅下段、中段事件上下两段直连相邻行边界、末事件仅上段（末事件下方不绘制）、单事件或 `line: false` 时 0 条线段节点；且线段在圆点上下边缘止步，避免穿透 `outline` 空心圆环内部。 |
| 宽度解析优先级 | `runtime/shell.js` (`timelineResolveWidth`) | 对齐 r361 `tableResolveWidth`：`props.width` > `props.style.width` > `declared[props.parent].width` > `__lumeScreen.w` > `448` 兜底。 |
| 校验与空/坏输入口径对齐 | `runtime/shell.js` (`Timeline`) | 非对象非 `undefined` 的 `props` 抛 `TypeError`；数值型 props（`railGap`/`railWidth`/`dotSize`/`width`/`itemGap`）非有限数或 `< 0` 抛 `RangeError` 并点名字段；`dotSize > railWidth` 抛 `RangeError`。`props` 缺省、`events` 非数组/为空、或过滤后无有效项时，返回合法空列 `View` 内嵌单行 `'No events'`（`13px`、`textDim`，不抛）；`events` 内单个坏项（非对象、`title` 缺失/空白/非字符串）直接跳过（对齐 §1.2 条 5 契约，`.d.ts` JSDoc 同步写明该跳过规则）。 |
| 为何无需新增 `lume.app.onPause` 订阅 | `runtime/shell.js` (`Timeline`), `tests/r351_skeleton.js:417-421` | `Timeline` 是纯静态布局（仅 `View` + `Text`），不持有 `setInterval`/`setTimeout`、手势、动画或 effect，PAUS 时无后台状态需要挂起；销毁生命周期由调用方经 `shell.dispose(root)` 幂等完成。零新增 `onPause` 订阅，同时满足 `tests/r351_skeleton.js` 的结构守卫（注释亦避免在 `Skeleton` 与 `StatusBar` 之间出现该字面量）。 |
| `gen_api_docs.py` 计数口径实证 | `scripts/gen_api_docs.py:84-90` | `gen_api_docs.py` 仅统计 `declare namespace lume...` 下的 `function` 声明条目；本轮在 `runtime/types/lume.d.ts` 新增 4 条声明（`TimelineTone`、`TimelineEvent`、`TimelineProps`、`function Timeline`），`website/api.html` 函数条目由 `228 -> 229`（与 r360 `226 -> 227`、r361 `227 -> 228` 同口径，非 232）。 |

### 资源预算与固件范围

- **Canvas 占用：`0` px**（纯 `NODE_VIEW` / `NODE_TEXT`，零 `NODE_CANVAS`）。
- **Timer / Effect / `onPause` 增量：`0` / `0` / `0`**。
- **固件 / C / prelude 改动：`0` 行**（`git diff --stat -- firmware/ sdkconfig*` 为空）。

---

## 2. Host Harness 用例矩阵（`tests/r362_timeline.js`，16/16 PASS）

| # | 用例 | 验证契约 |
|---|---|---|
| 1 | 导出、View root、默认参数、0 Canvas/timer/effect/`onPause` | `typeof lume.ui.shell.Timeline === 'function'`，根 `column` View，事件 `row` View（`gap: 12`、左轨道 `width: 20`、右文本列 `flexGrow: 1`），0 Canvas / 0 timers / 0 effects / 0 新增 `onPause` |
| 2 | 宽度解析优先级 | `props.width` > `props.style.width` > `declared[parent].width` > `__lumeScreen.w` > 兜底 `448` |
| 3 | 圆点水平居中与圆角几何 | `x = Math.round((railWidth - dotSize) / 2)`、`width = height = dotSize`、`borderRadius = Math.floor(dotSize / 2)`，实测 `20/10 -> x=5`、`32/10 -> x=11`、`21/10 -> x=6` |
| 4 | 竖线连续性与末事件无尾线 | 1px `textDim` 竖线 `x = Math.round(railWidth / 2) - 1 = 9`，首事件仅下段至行底、中段事件上下两段直连相邻行边界（各含 `itemGap/2 = 8px` 延伸）、末事件仅上段且下方 0 线段、单事件 0 线段 |
| 5 | `line: false` 零线段 | 多事件时间线 `line: false` 时 0 条线段节点，轨道列仅含圆点 View |
| 6 | 实心圆点 vs `outline` 空心环 | 实心用 `background` 且无 `borderWidth`；`outline: true` 用 `borderWidth >= 1` + `borderColor` + 透明底（`ATTR_BG_COLOR === undefined`），纯 View 无 Canvas、无 Unicode 子文本 |
| 7 | 四色 `tone` 映射与非法 `tone` 抛错 | 默认与自定义主题下 `neutral`/`accent`/`danger`/`success` 直接映射 `textDim`/`accent`/`danger`/`success`（无亮度反色）；非法 `tone: 'warning'` 抛 `TypeError` 且消息列出全部 4 个合法值 |
| 8 | 三层文本排版与可选字段省略 | 标题 `16px` + `text` + `longMode: 'dots'`；`detail` `13px` + `textDim` + `longMode: 'wrap'`；`time` `12px` + `textDim` + `textAlign: 'right'`；省略 `detail`/`time` 时不创建多余节点 |
| 9 | 空 / 缺省 / 非数组 / 全坏项事件占位 | `Timeline()`、`{}`、`events: []`、非数组、`events` 全坏项均返回合法列 View 内嵌单行 `'No events'`（`13px`、`textDim`），不抛 |
| 10 | `events` 内单个坏项跳过 | `null`/原始值/数组/缺 `title`/空白 `title`/非字符串 `title` 均静默跳过，相邻合法事件保持正确首末竖线拓扑 |
| 11 | 非对象非 `undefined` `props` 抛 `TypeError` | `null`、`42`、`'hello'`、`true`、`[]` 全部抛 `TypeError` |
| 12 | 数值型 props 校验与 0 值接受 | `railGap`/`railWidth`/`dotSize`/`width`/`itemGap` 传入 `-1`/`-0.5`/`NaN`/`Infinity`/`-Infinity`/`'10'`/`null`（35 组）全部抛 `RangeError` 并点名字段；`0` 值合法 |
| 13 | `dotSize > railWidth` 校验 | `dotSize: 22`（默认 `railWidth: 20`）与 `railWidth: 8, dotSize: 10` 抛 `RangeError`；`dotSize === railWidth` 合法且 `dotX === 0` |
| 14 | `shell.dispose(root)` 清理与幂等 | 多事件与空态根节点的整棵子树完全移除，二次调用幂等零消息 |
| 15 | `parent` 挂载与 `props.style` 覆写 | `parent` 透传并继承父宽，`style.background`/`borderRadius` 最高优先级生效 |
| 16 | 消费方 `examples/timeline_demo/app.js` 冒烟 | 纯 ASCII、0 Canvas、字号 3 档（12/13/16）、`CYCLE` 轮换 `COMMITS`/`PACKAGE`/`ALERTS`、`RAIL` 切换 `20 <-> 32` 并验证圆点 `x: 5 -> 11` 与竖线 `x: 9 -> 15` 及旧实例 `dispose`、`LINE` 切换 `ON <-> OFF` 验证线段 `6 -> 0`、缺 `shell.Timeline` 时日志并渲染 `'timeline n/a'` |

---

## 3. 验证原始输出

### 3.1 新 Harness、回归 Harness、Audits 与全量 `tests/*.js` Sweep

```text
$ node tests/r362_timeline.js
PASS r362_timeline 1 exports shell.Timeline with View root, defaults, 0 Canvas, 0 timers, 0 effects and 0 extra onPause
PASS r362_timeline 2 width resolves explicit > style.width > parent width > screen width > 448 fallback
PASS r362_timeline 3 dot centers horizontally in rail with exact x, width, height and borderRadius
PASS r362_timeline 4 vertical 1px line connects consecutive dots across itemGap/2 with no line below last event
PASS r362_timeline 5 line: false produces 0 connecting line nodes across multi-event timeline
PASS r362_timeline 6 outline dot uses borderWidth and transparent background while filled dot uses background fill
PASS r362_timeline 7 tones map neutral/accent/danger/success directly to theme colors and illegal tone throws TypeError
PASS r362_timeline 8 typography sets 16px title (dots), 13px detail (wrap) and 12px right-aligned time
PASS r362_timeline 9 missing, empty, non-array or all-bad events render single dim No events text without throwing
PASS r362_timeline 10 malformed items in events are skipped cleanly while valid events render with proper line topology
PASS r362_timeline 11 non-object non-undefined props throws TypeError
PASS r362_timeline 12 non-finite or negative numeric props throw RangeError naming the field and 0 is accepted
PASS r362_timeline 13 dotSize > railWidth throws RangeError and dotSize === railWidth succeeds
PASS r362_timeline 14 shell.dispose(root) removes full subtree cleanly and is idempotent
PASS r362_timeline 15 parent mounting and style overrides apply with highest priority
PASS r362_timeline 16 timeline_demo cycles 3 feeds, toggles line and railWidth 20/32, and handles missing Timeline
ALL 16 r362_timeline checks passed

$ node tests/r361_table.js
PASS r361_table 1 exports shell.Table with View root, defaults, 0 Canvas, 0 timers, 0 effects and 0 extra onPause
PASS r361_table 2 width resolves explicit > style.width > parent width > screen width > 448 fallback
PASS r361_table 3 fixed/auto widths floor remainder into last auto col and align style.x identically across rows
PASS r361_table 4 align maps to textAlign and numeric cells stay left unless align is right
PASS r361_table 5 headerless columns omit header row while partial labels keep aligned header cells
PASS r361_table 6 short rows pad, long rows truncate, and malformed rows/non-string cells coerce to empty strings
PASS r361_table 7 empty or non-array rows render header if any plus dim No data line
PASS r361_table 8 striped applies surfaceAlt to odd body rows only
PASS r361_table 9 row tones map surface/accent/danger/success with luminance contrast ink and override striped
PASS r361_table 10 dividers insert 1px textDim lines between rows without consuming rowHeight
PASS r361_table 11 maxHeight wraps in vertical scroll View only when content exceeds maxHeight
PASS r361_table 12 missing/bad props or empty columns return empty View and >6 columns throws RangeError
PASS r361_table 13 shell.dispose(root) removes full subtree cleanly and is idempotent
PASS r361_table 14 parent mounting and style overrides apply with highest priority
PASS r361_table 15 table_demo cycles 3 tables, toggles striped and width 448/360, and handles missing Table
ALL 15 r361_table checks passed

$ node tests/r360_empty_state.js
PASS r360_empty_state 1 exports shell.EmptyState with View root, defaults, 0 Canvas, 0 timers, 0 effects and 0 extra onPause
PASS r360_empty_state 2 custom padding applies integer metric to centered column root
PASS r360_empty_state 3 child order is strictly badge -> title -> description -> actions
PASS r360_empty_state 4 glyph badge renders 96px circle with scaled font and is omitted when absent
PASS r360_empty_state 5 custom badgeSize sets diameter, floor(size/2) radius and ~0.42 fontSize
PASS r360_empty_state 6 description is hidden when omitted and rendered below title when supplied
PASS r360_empty_state 7 tones map to real theme tokens with warning fallback to accent and contrast ink
PASS r360_empty_state 8 custom theme warning color is honored when defined and invalid tone defaults to neutral
PASS r360_empty_state 9 actions cap at 2 buttons with default primary/secondary variants and explicit overrides
PASS r360_empty_state 10 pressing rendered action buttons invokes onPress callbacks
PASS r360_empty_state 11 non-array, empty and partially invalid actions degrade cleanly without throwing
PASS r360_empty_state 12 malformed props and non-finite or non-positive badgeSize/padding fall back to defaults
PASS r360_empty_state 13 shell.dispose(root) removes subtree, blocks further presses and is idempotent
PASS r360_empty_state 14 parent mounting and style override work cleanly
PASS r360_empty_state 15 empty_state_demo cycles 3 scenes, toggles actions, fires action onPress and handles missing EmptyState
ALL 15 r360_empty_state checks passed

$ node tests/r351_skeleton.js
ALL r351_skeleton CHECKS PASSED (14 cases)

$ node tests/design_token_audit.js | grep -E "PASS|AUDIT"
PASS catalog has 110 apps (39 round + 71 square)
PASS self-check catches all 4 violation types and passes compliant fixture
PASS audited every catalog app via real prelude
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=110 violations=0 (round=0 square=0) accepted=164 (round=59 square=105)

$ node tests/ws_echo.js
PASS stub API existence (8/8 lume.* paths + GOT_IP)
PASS honest defaults (no preset -> _connect -3 / state 0; scoped preset only)
PASS return codes (-1 URL / -1 third / -1 bad data / 0 send / 0 close)
PASS prelude callbacks: open -> async text echo -> binary echo -> close
PASS app full flow (GOT_IP -> connect -> send -> echo -> received)
PASS honest app without preset (no GOT_IP -> no connection attempt)
PASS registration metadata (110 apps / square / ASCII icon / generated artifacts)
PASS ASCII-only UI literals

$ total=0; fails=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "SWEEP_DONE total=$total fails=$fails"
SWEEP_DONE total=185 fails=0
```

### 3.2 CLI 单测、`lume check`、`contract`、`composition`

```text
$ npm test --prefix tools/lume
ℹ tests 121
ℹ suites 0
ℹ pass 121
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 11095.103986

$ node tools/lume/lume.js check examples/timeline_demo --no-emu
lume check examples/timeline_demo

[PASS] bundle   133377 bytes (46 ms)
[PASS] composition 110 playground (39 round + 71 square), 0 problems
[PASS] contract 40 namespaces (93 JS, 261 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (17 ms)
[PASS] composition 110 playground (39 round + 71 square), 0 problems
[PASS] contract 40 namespaces (93 JS, 261 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (93 JS, 261 d.ts, 0 warning(s))

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 110 apps
```

### 3.3 文档生成、站点校验、Playground 幂等、零固件改动与纯 ASCII 校验

```text
$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (229 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (110 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 229 catalog entries, 229 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tools/playground/build.mjs && sha256sum website/playground/sources/timeline_demo.js > /tmp/a && \
  node tools/playground/build.mjs && sha256sum website/playground/sources/timeline_demo.js > /tmp/b && \
  diff /tmp/a /tmp/b && echo IDEMPOTENT=OK
IDEMPOTENT=OK
cf96c88894455b4df32fcfe7dd0ba362582e49f9dc906655148645998f3bb2af  website/playground/sources/timeline_demo.js

$ git diff --stat -- firmware/ sdkconfig*
(empty)

$ grep -P '[^\x00-\x7F]' tests/r362_timeline.js examples/timeline_demo/app.js && echo "NON-ASCII FOUND" || echo "ASCII-ONLY OK"
ASCII-ONLY OK

$ git diff runtime/shell.js runtime/types/lume.d.ts | grep '^+' | grep -P '[^\x00-\x7F]' && echo "NON-ASCII IN DIFF" || echo "DIFF-ASCII-ONLY OK"
DIFF-ASCII-ONLY OK
```

---

## 4. 未完成与真机验收边界

- **No on-device or emulator acceptance**：本轮在 93% 磁盘占用环境下仅执行纯 host + `--no-emu` + playground 快照验证，未跑 `idf.py build` 与 esp32sim，无物理开发板接板验收。
- CO5300 480x480 AMOLED 实屏上 1px 轨道竖线与空心圆环边缘的清晰度、多行 `detail` 折行行高估算与真实字体渲染行高的贴合度、以及右对齐时间戳在窄屏宽度下的视觉平衡，均留待接板验收。
- `docs/roadmap.md` 里程碑勾选框未修改。
