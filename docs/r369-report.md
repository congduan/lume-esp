# Lume r369 Report — `lume.ui.shell.Gauge` 径向仪表盘（半圆刻度仪表，纯 JS runtime + 消费方 app + host harness + 文档，零固件改动）

## 0. 开场基线与工作树状态

开场命令与原始输出（原样）：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
d4f6725c (HEAD -> main, origin/main) docs(r368): add r368 report, roadmap result and known-simplifications entry
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.4G  93% /
```

基线 `HEAD = d4f6725c`（r368 收口），与简报一致。`HEAD...origin/main` 为 `0 0`：本地与 `origin/main` 同步，无前进、无需 `git pull`，跟踪文件干净；根分区 93%（剩余 3.4G）。按简报不跑 `idf.py build`、不跑 esp32sim emu，只跑 Node 校验链。

## 1. 动手前实证（源码是唯一真相）

### 1.1 无重复实现

```text
$ grep -n "function Gauge\|shell.Gauge\|function Radial\|function Dial" runtime/shell.js runtime/types/lume.d.ts || true
runtime/shell.js:404:  function Dialog(p) {
runtime/types/lume.d.ts:294:  function Dialog(props: DialogProps): () => void;
```

仅匹配到前缀包含 `Dial` 的 `Dialog`，`runtime/shell.js` 与 `runtime/types/lume.d.ts` 均无 `Gauge` / `Radial` / `Dial` 实现或声明。

### 1.2 与 `Spinner`（`runtime/shell.js:2828`）的区别

- **`Spinner`**：全圆 360° 旋转加载环，内部持有 `signal(0)` 与 16ms `lume.system.setInterval` 循环更新角度，注册了 `lume.app.onPause` 自动销毁钩子；语义是「加载中（indeterminate loading）」。
- **`Gauge`**：静态半圆/宽弧刻度仪表（默认 180° 平底朝下，最大 270°），值弧角度由 `value` 在 `[min, max]` 内精确归一化 `t = clamp((v - min)/(max - min), 0, 1)` 计算，**零 timer、零旋转、零额外 `onPause` 订阅**，支持多分段彩色轨道、径向刻度线与固件字体中心读数；语义是「数值读数（determinate meter）」。

### 1.3 Canvas API、主题键与 `c.arc` 宽度上限实证

- **Canvas 弧与线 API**（`firmware/components/lume-engine/prelude/prelude.js:1671-1686, 1781-1784`、`runtime/types/lume.d.ts:109, 126`）：
  - `c.arc(cx, cy, r, from, to, width, color)` 发出原生抗锯齿圆环弧（`LUME_DRAW_ARC`，opcode 5，`lume_raster_arc` 内建圆头端帽 `capzero2`，`firmware/components/lume-render/lume-render-ext/include/lume/lume_raster.h:601-635`）。角度顺时针自 +x（3 点钟）起算，支持 `to > 360`（如 240° 对应 `150..390`、270° 对应 `135..405`），固件光栅与浏览器模拟器 `tools/simulator/renderer.js:128-134` 行为一致。
  - **关键实证约束**：`prelude.js:1783` 用 `__canvasInt(width === undefined ? 1 : width, 1, 16)` 严格校验单次 `c.arc` 线宽在 `1..16` px（超出抛出 `Error: lume: canvas coordinate out of range`）。由于 `Gauge` 默认 `thickness = 18`（且允许 `0 < thickness <= size/2`），**零固件/零 prelude 改动**前提下，组件在 `thickness <= 16` 时直接发出单次 `c.arc`，而在 `thickness > 16` 时自动按步长 `<= 14`（重叠 `>= 2px`）拆分同心 `w = 16` 的 `c.arc` 带覆盖 `[r - thickness/2, r + thickness/2]`（例如 `thickness = 18` 拆为 `r-1` 与 `r+1` 两条 `w = 16` 弧，精确覆盖 `[r-9, r+9]` = 18px）。
  - `c.line(x1, y1, x2, y2, color, width)` 走 `flushLines()` 批量通道（`batch` 消息），用于绘制径向刻度线。
  - `CanvasContext` 不存在 `lineCap`/`strokeStyle` 属性，原生 `c.arc` 本身即为抗锯齿圆头弧；`c.text` 仅支持 14px（`prelude.js:1786`），故中心文字全部用 `Text` 节点实现，零 `Canvas.text` 调用。
- **主题 9 键实证**（`runtime/shell.js:9-11`）：`bg/primary/surface/surfaceAlt/text/textDim/accent/danger/success`（**无 `warning`**）。`GaugeTone = 'neutral' | 'accent' | 'success' | 'danger'` 中 `'neutral'` 映射到 `textDim`，构造期全部解析为 `#RRGGBB` 字面量。
- **结构性回归实证（`tests/r351_skeleton.js:417-421`）**：该用例对 `function Skeleton(p)` 到 `shell.StatusBar = StatusBar;` 之间的 `shell.js` 源码做 `includes('onPause')` 断言，因此 `Gauge` 注释中使用 `pause hooks` 而非 `onPause` 字面量，保证全量测试零误伤。

## 2. 组件实现（`runtime/shell.js`，零 C / 零 prelude 改动）

- **纯函数几何锚点 `gaugeGeometry(props)`**（通过 `Object.defineProperty(shell, 'gaugeGeometry', { value: gaugeGeometry, enumerable: false })` 导出为不可枚举内部锚点，不写入 `.d.ts`、不计入 `api.html`、不进入 `lume contract`）：
  - 参数校验：`max <= min`（或 `min`/`max` 非有限数）→ `RangeError`；`sweep < 30 || sweep > 270 || !isFinite` → `RangeError`；`thickness <= 0 || thickness > size/2 || !isFinite` → `RangeError`；`ticks` 非整数或不在 `0..24` → `RangeError`；`value` 非有限数按 `min` 处理，并 clamp 到 `[min, max]`。
  - 精确几何：`cx = size / 2`、`cy = size / 2`、`r = (size - thickness) / 2`、`startDeg = 270 - sweep / 2`、`endDeg = 270 + sweep / 2`、`t = (value - min) / (max - min)`、`valueSweep = t * sweep`、`valueEndDeg = startDeg + valueSweep`。
  - 高度计算：`sweep <= 180` 时 `height = Math.ceil(size * 0.62)`；`sweep > 180` 时按端点下探角 `extraRad = ((sweep - 180) / 2) * Math.PI / 180` 计算 `arcBottom = cy + r * Math.sin(extraRad) + thickness / 2`，取 `Math.max(baseHeight, Math.min(size, Math.ceil(arcBottom) + Math.ceil(size * 0.08)))`。
  - 分段与刻度：`segments` 跳过非对象及 `share <= 0`/非有限项，首尾相接累计并 clamp 到剩余份额（总份额 `<= 1`，不重叠不溢出）；`ticks > 0` 生成 `ticks + 1` 条从 `r - thickness/2` 到 `r + thickness/2` 的等角径向线段，`ticks = 0` 返回空数组。
- **渲染与节点结构 `Gauge(props)`**：
  - `props` 缺省或非对象/数组 → 返回高度 `0` 的合法空 `View`（不抛、0 Canvas、0 Text、0 effect、可幂等 `dispose`）。
  - 正常输入 → 返回显式 `width: size`、`height: geo.height`、`borderRadius: 0`、`scroll: 'none'` 的 `View` root，内含单个 `Canvas`（`onDraw` 依次绘 `clear()` + 可选匹配 `style.background` 的底色填充 + 轨道弧 + 分段弧 + `t > 0` 时的值弧 + `textDim` 刻度线）；若提供非空字符串 `label`，在圆心区域居中建 `Text`（默认 20px `text`，支持 `style.fontSize` 覆写，`textAlign:'center'`、`longMode:'dots'`）；若提供非空字符串 `caption`，在主标签下方建 13px `textDim` `Text`；缺省/空串则零 Text。
  - 宽度解析链：`props.size > style.width > declared[parent].width > __lumeScreen.w > 448`；若同时提供 `props.size` 与 `style.width`，保留 `props.size` 优先级。
  - 静态快照与清理理由：颜色均在构造期解析为 `#RRGGBB` 字面量（包括 `style.background` 主题键），所有 `View` 显式写 `borderRadius`，仅产生 **1 个 Canvas owned `onDraw` effect、0 个 timer、0 个用户 effect、0 个新增 `lume.app.onPause` 订阅**。因组件本身无任何 timer、动画循环或后台异步订阅，应用暂停（`PAUS`）时不存在需要暂停或取消的活动资源，故无需新增 `lume.app.onPause` 订阅。`shell.dispose(root)` 幂等移除整棵子树并对全部子节点与 root 调用 `__lume_dispatchRemove`，同步释放 Canvas owned effect 与 `__canvasBytes` PSRAM 预算。
- **类型与文档**：`runtime/types/lume.d.ts` 补齐 `GaugeTone`、`GaugeSegment`、`GaugeProps`（逐字段 JSDoc，含可选 `caption`/`parent`/`style`）与 `function Gauge`，重生成 `website/api.html`（函数条目 **235 -> 236**）。

## 3. 消费方示例与目录注册

- `examples/gauge_demo/app.js`（第 122 个 examples 目录，第 117 个 catalog 条目）：
  - 前 98 行逐字复刻 `examples/pagination_demo/app.js` 的 r230 自适应 shim（`diff` 零差异，`SHIM_DIFF=0`）；
  - 三组仪表通过 `CYCLE` 切换：`BATTERY`（0..100，`success` 值弧）、`SPEED`（0..240 km/h，`accent` + 8 刻度）、`STORAGE`（多分段 `danger`/`success` 轨道 + 4 刻度 + 值弧）；
  - `SWEEP` 在 180° 与 240° 间切换展示非半圆高度重算；`VALUE` 每次 +10 循环（0..100 回绕）展示值弧变化；
  - 全部按钮 128x48（满足 `>=48x48` 触控红线），全部字号 `>=13px`，纯 ASCII 文案，缺 `shell.Gauge` 时 `lume.log('gauge n/a')` 并渲染 `'gauge n/a'`。
- 目录注册与守卫同步：`tools/playground/build.mjs`（117 apps）、`website/playground/page.js`（square，`GA` ASCII icon）、`website/playground/index.html`（新增 `apps/gauge_demo.js` script tag）；重生成 `website/examples.html`（117 cards）与 `website/playground/{apps,sources}/*`；同步守卫 `tests/design_token_audit.js`（116 = 39+77 → 117 = 39+78，`audited === 117`，0 violations、0 新增 ACCEPTED 例外）与 `tests/ws_echo.js`（116 → 117）。

## 4. 验证（逐条原始输出）

### 4.1 新 harness、回归与设计令牌审计

```text
$ node tests/r369_gauge.js
PASS r369_gauge 1 exports shell.Gauge and hidden gaugeGeometry with 1 Canvas effect, 0 timers and 0 onPause
PASS r369_gauge 2 gaugeGeometry computes exact cx/cy/r/startDeg/endDeg/valueSweep with closeTo +-0.001
PASS r369_gauge 3 gaugeGeometry normalises t and clamps 0/1/-1/2 and non-finite values
PASS r369_gauge 4 value arc skips t=0, fills full sweep at t=1, sits above track and bands thickness > 16
PASS r369_gauge 5 resolves hex literals, theme keys and custom theme palettes
PASS r369_gauge 6 multi-segment track connects end-to-end, clamps overflow > 1 and skips bad items
PASS r369_gauge 7 segment colour prefers color over tone over trackColor
PASS r369_gauge 8 ticks draws ticks+1 equal-angle radial lines from r-t/2 to r+t/2 in textDim
PASS r369_gauge 9 centre label/caption use firmware Text nodes (never Canvas.text) and omit when empty
PASS r369_gauge 10 size resolves props.size > style.width > declared[parent].width > screen.w > 448
PASS r369_gauge 11 height is ceil(size*0.62) for sweep<=180 and recomputed by angle for sweep>180
PASS r369_gauge 12 missing or non-object props returns empty View without throwing; {} renders default gauge
PASS r369_gauge 13 throws RangeError on invalid min/max, sweep, thickness and ticks
PASS r369_gauge 14 resolves style.background to hex literal, keeping 1 Canvas effect and explicit borderRadius
PASS r369_gauge 15 parent mounting and style overrides preserve explicit size precedence
PASS r369_gauge 16 shell.dispose(root) removes subtree, releases Canvas budget and is idempotent
PASS r369_gauge 17 gauge_demo cycles BATTERY/SPEED/STORAGE, toggles SWEEP 180/240 and wraps VALUE +10
PASS r369_gauge 18 gauge_demo renders and logs gauge n/a when shell.Gauge is absent
PASS r369_gauge 18/18 cases

$ node tests/r368_pagination.js
PASS r368_pagination 1 exports shell.Pagination with View root, hidden helper, 0 Canvas/timers/effects/onPause
PASS r368_pagination 2 paginationWindow renders full 0..pageCount-1 when pageCount <= maxButtons
PASS r368_pagination 3 paginationWindow folds head, middle and tail strictly monotonically with edges
PASS r368_pagination 4 paginationWindow with showEdges=false emits contiguous window without ellipsis
PASS r368_pagination 5 maxButtons clamps to 3..9 and bad values fall back to 5
PASS r368_pagination 6 rendered slots are pure View+Text with 1-based labels and non-interactive ellipsis
PASS r368_pagination 7 active pill uses accent fill with luminance contrast ink; inactive uses text on surface
PASS r368_pagination 8 prev disabled at page 0, next disabled at pageCount-1, both disabled for single page
PASS r368_pagination 9 pressing enabled prev/next arrows invokes onPageChange with page-1 / page+1
PASS r368_pagination 10 clicking inactive page fires 0-based target; clicking active page is a no-op
PASS r368_pagination 11 arrows=false omits arrows and showEdges=false renders sliding window
PASS r368_pagination 12 explicit pages overrides windowing and drops invalid/out-of-range/duplicate items
PASS r368_pagination 13 input validation: empty props ok, bad pageCount throws RangeError, page clamps, bad cb ignored
PASS r368_pagination 14 width resolves explicit > style.width > parent declared > screen > 448
PASS r368_pagination 15 slots divide width evenly (floor, last absorbs remainder) with flush style.x alignment
PASS r368_pagination 16 custom height/fontSize/parent/style overrides and custom theme colors apply
PASS r368_pagination 17 shell.dispose(root) removes whole subtree, blocks presses and is idempotent
PASS r368_pagination 18 pagination_demo cycles 3/12/50 pages, toggles SIZE 5/7, navigates and handles fallback
PASS r368_pagination 18/18 cases

$ node tests/r364_bar_chart.js
PASS r364_bar_chart 1 exports shell.BarChart with View root, defaults, 1 Canvas effect, 0 timers and 0 onPause
PASS r364_bar_chart 2 bar geometry floors width and the last bar absorbs the remainder
PASS r364_bar_chart 3 auto domain fits the largest value and all-zero data uses domain 1
PASS r364_bar_chart 4 explicit max is honoured and values >= max clamp to plot height
PASS r364_bar_chart 5 negative/non-finite values clamp to 0, labels stringify and bad datums are skipped
PASS r364_bar_chart 6 solid bars use theme accent by default and honour per-datum colours and tones
PASS r364_bar_chart 7 ghost style draws a full-height slot and a capped coloured top cap
PASS r364_bar_chart 8 baseline defaults on and can be disabled
PASS r364_bar_chart 9 showValues adds 12px centred numeric Text nodes above the bars
PASS r364_bar_chart 10 labels are single-line ellipsized Text nodes and showLabels=false removes them
PASS r364_bar_chart 11 onSelect creates one pressable hit layer per bar and dispatch reports the index
PASS r364_bar_chart 12 props/data missing, empty or malformed returns an empty View without throwing
PASS r364_bar_chart 13 more than 12 bars and bad numeric props raise RangeError naming the field
PASS r364_bar_chart 14 width smaller than the bar count returns an empty View
PASS r364_bar_chart 15 radius is clamped without throwing and square corners are rendered
PASS r364_bar_chart 16 shell.dispose removes the full subtree, is idempotent and drops the Canvas effect
PASS r364_bar_chart 17 bar_chart_demo cycles 3 charts, toggles STYLE/VALUES/SELECT and handles missing BarChart
ALL 17 r364_bar_chart checks passed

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

$ node tests/design_token_audit.js  # summary lines
PASS catalog has 117 apps (39 round + 78 square)
PASS self-check catches all 4 violation types and passes compliant fixture
PASS audited every catalog app via real prelude
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=117 violations=0 (round=0 square=0) accepted=181 (round=59 square=122)

$ node tests/ws_echo.js
PASS stub API existence (8/8 lume.* paths + GOT_IP)
PASS honest defaults (no preset -> _connect -3 / state 0; scoped preset only)
PASS return codes (-1 URL / -1 third / -1 bad data / 0 send / 0 close)
PASS prelude callbacks: open -> async text echo -> binary echo -> close
PASS app full flow (GOT_IP -> connect -> send -> echo -> received)
PASS honest app without preset (no GOT_IP -> no connection attempt)
PASS registration metadata (117 apps / square / ASCII icon / generated artifacts)
PASS ASCII-only UI literals
```

### 4.2 全量 sweep、CLI 单测与 `lume check`

```text
$ for f in tests/*.js; do node "$f" >/dev/null 2>&1 || echo "FAIL $f"; done && echo "SWEEP_0_FAIL"
SWEEP_0_FAIL

$ npm test --prefix tools/lume
ℹ tests 121
ℹ suites 0
ℹ pass 121
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 11474.078367

$ node tools/lume/lume.js check examples/gauge_demo --no-emu
lume check examples/gauge_demo

[PASS] bundle   168959 bytes (56 ms)
[PASS] composition 117 playground (39 round + 78 square), 0 problems
[PASS] contract 40 namespaces (100 JS, 268 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (16 ms)
[PASS] composition 117 playground (39 round + 78 square), 0 problems
[PASS] contract 40 namespaces (100 JS, 268 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
```

### 4.3 契约、文档、幂等、固件零改动与纯 ASCII 校验

```text
$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (100 JS, 268 d.ts, 0 warning(s))

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 117 apps

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (236 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (117 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 236 catalog entries, 236 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/gauge_demo.js > /tmp/a && \
  node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/gauge_demo.js > /tmp/b && \
  diff /tmp/a /tmp/b && echo "IDEMPOTENT=OK" && cat /tmp/a
IDEMPOTENT=OK
ddb0cb4d8b26590eeb89c3d52f25cbe9f70fa72fc228f52b4ec691bd58c1c974  website/playground/sources/gauge_demo.js

$ git diff --stat -- firmware/ sdkconfig*
(empty)

$ grep -P '[^\x00-\x7F]' tests/r369_gauge.js examples/gauge_demo/app.js && echo "NON-ASCII FOUND" || echo "ASCII-ONLY OK"
ASCII-ONLY OK
```

补充实证：`ls -d examples/*/ | wc -l` = `122`（121 -> 122），`runtime/shell.js` 新增行 0 非 ASCII（`SHELL_DIFF_ASCII_OK`），r230 shim 与 `examples/pagination_demo/app.js` 前 98 行 `diff` 完全一致（`SHIM_DIFF=0`）。

## 5. 无真机 / 无模拟器验收

全部证据来自 host harness、`--no-emu` bundle check、playground 快照与静态契约检查；未跑 `idf.py build`（93% 磁盘），未跑 esp32sim，无物理板验收。CO5300 AMOLED 上 `thickness > 16` 同心双带抗锯齿圆环弧端帽外观、分段交界像素、径向 1px `textDim` 刻度线在弧面上的可读性、以及 180°/240° 切换下中心 `Text` 与弧内腔的视觉留白均 deferred to board bring-up。

## 6. 中断状态

无中断：所有 §3 验证项均已执行且通过；未 stash 任何已验证工作；未 push（下一轮主控独立复测后推送）。
