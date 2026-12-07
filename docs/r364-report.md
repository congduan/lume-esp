# Lume r364 Report — `lume.ui.shell.BarChart` 柱状图组件（纯 JS runtime + 消费方 app + host harness + 文档，零固件改动）

## 0. 开场基线与工作树状态

开场命令与原始输出（原样）：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
5a479e64 docs(r363): correct cited runtime diff line counts
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.5G  93% /
```

基线 `HEAD = 5a479e64`（r363 收口），与 `origin/main` 完全一致（`0 0`，无需 `pull`）；跟踪文件干净；根分区 93%（剩余 3.5G）。本轮不跑 `idf.py build`，不跑 esp32sim emu，只跑 Node 校验链。

**§0 异常记录（重要，未做强推 / reset / checkout）**：开工后约 23:07，外部进程（非本轮）在共享工作树上产生了一个新提交 `fea8f9e0 docs(r352): wearable UI spec grounded in real official design mockups`，把本轮尚未暂存的核心文件一并收入了该提交：

```text
$ git show --stat fea8f9e0 | tail -12
 docs/assets/wearos-design-critical-tasks.png | Bin 0 -> 247732 bytes
 docs/assets/wearos-optimize-wrist.png        | Bin 0 -> 87994 bytes
 docs/r352-report.md                          | 308 ++++-------------
 examples/bar_chart_demo/app.js               | 331 ++++++++++++++++++
 runtime/shell.js                             | 211 ++++++++++++
 runtime/types/lume.d.ts                      | 48 +++
 tests/r364_bar_chart.js                      | 488 +++++++++++++++++++++++++++
 tests/wearable-spec-audit.js                 | 67 +---
 8 files changed, 1158 insertions(+), 295 deletions(-)

$ git rev-list --left-right --count HEAD...origin/main
1	0
```

甄别结论：`runtime/shell.js` / `runtime/types/lume.d.ts` / `examples/bar_chart_demo/app.js` / `tests/r364_bar_chart.js` 的内容与本轮实现逐字一致（`git hash-object runtime/shell.js` == `git rev-parse HEAD:runtime/shell.js`），属本轮工作被顺带提交；其余 4 个文件属于别人的 r352 工作，**未改动、未 checkout、未 revert**。按纪律不 `--amend`、不 `reset --hard`、不 push；余下改动继续按逻辑拆成新提交，由下一轮主控独立复测后决定如何推送。

---

## 1. 动手前实证（源码是唯一真相）

### 1.1 无重复实现

```text
$ grep -n "function BarChart\|shell.BarChart" runtime/shell.js runtime/types/lume.d.ts; echo "GREP_EXIT=$?"
GREP_EXIT=1
```

无输出、`EXIT=1`：开工前 `runtime/shell.js` 与 `runtime/types/lume.d.ts` 均无 BarChart 实现或声明。

### 1.2 `Sparkline` Canvas 消费方模式（真实源码摘录）

`runtime/shell.js:2985-2988` 与 `3025-3038`：

```js
    var canvas = Canvas({ parent: p.parent, width: width, height: height,
      style: { x: p.x === undefined ? Math.floor((screen.w - width) / 2) : p.x,
        y: p.y === undefined ? 24 : p.y, scroll: 'none' },
      onDraw: function (c) {
        c.clear();
        ...
                c.line(sx, sy, sx, bottom, area(), 1);
        ...
          if (showDots) pts.forEach(function (pt) { c.fillCircle(pt[0], pt[1], 2, ink); });
        ...
      } });
    cleanups[canvas] = function () { lume.removeChild(canvas); };
    return canvas;
```

即：`Canvas({ parent, width, height, style, onDraw })`，`onDraw(c)` 里先 `c.clear()` 再发绘制原语；注册进 `cleanups` 由 `shell.dispose` 释放。

### 1.3 Canvas 原语真实契约（不臆造 API）

`firmware/components/lume-engine/prelude/prelude.js:1679-1788`（`var ctx = { ... }`）：

```text
1681:    fillColor: function (c) { ink = __canvasColor(c); },
1682:    clear: function () { flushLines(); lume.canvasDraw(id, 0, 0, 0, 0, 0, 0, 1); },
1683:    fillRect: function (x,y,rw,rh) { flushLines(); lume.canvasDraw(id, 1, __canvasInt(x,-SW,SW), ...); },
1684:    line: function (x1,y1,x2,y2,c,width) { queueLine(x1,y1,x2,y2,c,width); },
1687:    polyline: function (points,c,width) { ... },
1772:    circle: function (x,y,r,c) { ... },
1773:    fillCircle: function (cx,cy,r,color) { ... },
1774:    fillEllipse: ...  1775:    ellipse: ...
1781:    arc: function (cx,cy,r,from,to,width,color) { ... },
1785:    text: function (x,y,str,c,size) { ... }   /* 仅 14px */
```

结论：可用 `fillColor` / `clear` / `fillRect` / `line` / `polyline` / `circle` / `fillCircle` / `fillEllipse` / `ellipse` / `arc` / `text`；**没有 `roundRect`**，因此 `radius` 虽按契约 clamp，实际渲染为直角（见 §5 与 KNOWN-SIMPLIFICATIONS）。标签与数值不走 `c.text`（14px 限制），改用 `Text` 节点。

### 1.4 点击绑定真实契约

```text
runtime/shell.js:1314-1318  Stepper:
    var segment = View({ parent: root, style: {...}, onPress: onPress });
runtime/shell.js:2226      Tabs:
      ... scroll:'none' }, onPress: function () { setIndex(index); } }, []);
firmware/components/lume-engine/prelude/prelude.js:1967-1973
function __lume_dispatchPress(nodeId) { ... var h = __pressHandlers[nodeId]; if (typeof h === 'function') h(); }
```

即真实绑定方式是 `View({ ..., onPress: fn })`（prelude 经 `lume.setPressEvent` 注册），不存在 `lume.ui.onTouch` 之类 API。无 `onSelect` 时本组件不创建任何带 `onPress` 的节点。

### 1.5 主题键名、颜色与 dispose 契约

```text
runtime/shell.js:9-11   默认主题 9 键：bg/primary/surface/surfaceAlt/text/textDim/accent/danger/success（无 warning）
runtime/shell.js:67     function color(name, fallback) { return function () { return lume.theme.get().colors[name] || fallback; }; }
runtime/shell.js:765-771  callback() 校验器 + dispose(id) { var fn = cleanups[id]; if (fn) { delete cleanups[id]; fn(); } }
runtime/shell.js:5356-5365 Table 的 dispose：逐节点 __lume_dispatchRemove + lume.removeChild(root)
prelude.js:1175-1204      __dispose(id) 释放 press/gesture handlers、Canvas PSRAM 预算与 owned effects
```

`View` 真实可用取值实证：`padding`/`gap` 显式写 `0`（`runtime/shell.js:43-53` 的 spacing 包装在两者都声明时走直通路径）；`textAlign: 'center'` / `longMode: 'dots'` 由 `prelude.js:1357` 的 `choice(...)` 接受（索引 1）；`fontSize` 走 `ATTR_TEXT_FONT`（`prelude.js:1370-1372`）。

### 1.6 设计取舍

| 项目 | 取值 | 依据 |
|---|---|---|
| `BAR_PADDING` | `0`（整数常量） | `Stepper`/`Table`/`DescriptionList` 均显式 `padding: 0`；plot 宽 = `width - 0`，几何可精确断言 |
| 柱宽 | `Math.floor((plotW - gap*(n-1))/n)`，余数给最后一根 | r361 `tableAllocateColumns` 的余数吸收模式 |
| 柱高 | `Math.round(value / domainMax * plotH)`，顶端 clamp 到 `plotH` | 简报 §1.2.2 |
| 兜底宽度 | `props.width` > `declared[parent].width` > `__lumeScreen.w` > `448` | r361 `tableResolveWidth` 同口径（`style` 字段在本组件是 `'solid'|'ghost'`，故不参与宽度解析） |
| 主题色 | 构造期快照 `#RRGGBB` 整数 | 静态图，不需要主题 effect；`ghost` 帽使用解析后的柱色（含 per-datum `danger`） |

---

## 2. 组件实现（`runtime/shell.js`，+211 行；零 C / 零 prelude）

新增 `lume.ui.shell.BarChart(props?)` 并导出（`shell.BarChart = BarChart`）。核心行为：

- **渲染分工**：1 个 `Canvas` 画所有柱子 + 可选 1px `textDim` 基线；标签与数值是 `Text` 节点（`fontSize` 12 / `labelFontSize`，`textAlign:'center'`，`longMode:'dots'`）。
- **几何**：`plotW = width`，`barW = floor(usable/n)`，最后一根吸收 `usable - barW*(n-1)`，首尾贴合严格不重叠；`plotH = height`，canvas 高 `plotH + (baseline?1:0)`。
- **数值域**：`max > 0` 时用之，否则 `maxValue`（全 0 用 1 防除零）；负值/非有限值 clamp 到 0；非对象 datum 跳过；非字符串 label 转空串。
- **样式**：`solid` 用解析色（默认 `accent`）；`ghost` 每柱先画满高 `surfaceAlt` 底槽，再画 `min(6, barH)` 高的顶帽（顶帽用该柱解析色）；`radius` clamp 到 `[0, floor(barW/2)]`，Canvas 无 `roundRect`，实际直角。
- **交互**：`onSelect` 存在时在每柱区域创建绝对定位 `View({onPress})` 命中层（最后创建，位于 Canvas 之上），回调收到 datum 索引；无 `onSelect` 时零 `onPress`、零额外 View。
- **空/坏输入**：`props` 缺失/非对象、`data` 非数组/空、全坏 datum、`width < n` 均返回合法空 `View`（`height: 0`，零 Canvas/Text，不抛）；`data.length > 12` 抛 `RangeError`；`width`/`height`/`gap` 负或非有限抛带字段名的 `RangeError`；`max` 非有限抛 `RangeError`；`style` 非法抛 `TypeError`。
- **dispose**：`cleanups[root]` 逐节点 `__lume_dispatchRemove` + `lume.removeChild(root)`，`disposed` 标志保证幂等。静态图只产生 1 条 Canvas 自带的 owned `onDraw` effect（随树释放），**0 timer / 0 用户 effect / 0 `lume.app.onPause` 订阅**，未自造任何帧回调。
- **类型**：`runtime/types/lume.d.ts` 新增 `BarChartTone` / `BarChartDatum` / `BarChartProps` / `function BarChart` 全套 JSDoc；`gen_api_docs.py --check` 报 `231 entries`（230 → 231）。

---

## 3. Host Harness（`tests/r364_bar_chart.js`，17/17 PASS）

沿用 `tests/r361_table.js` / `tests/r363_description_list.js` 的 `vm` + `tests/lib/prelude_runner.js` 写法；spy 断言 0 timer / 0 onPause / 仅 1 条 Canvas effect。用例矩阵：

| # | 覆盖点 |
|---|---|
| 1 | 导出、View 根、默认宽度/高度、1 Canvas、1 自有 effect、0 timer、0 `onPause` |
| 2 | `barW = floor`、`x`/`width` 精确值、最后一根吸收余数、严格不重叠且首尾贴合 |
| 3 | 自动值域（50/100 顶端对齐；全 0 时只留基线） |
| 4 | 显式 `max`；`value >= max` clamp；`max: 0` 回退自动 |
| 5 | 负值 / `NaN` / 字符串 value clamp 到 0；非字符串 label 转空串；坏 datum 跳过 |
| 6 | `solid` 默认 `accent`；per-datum hex 与 tone 名优先级 |
| 7 | `ghost` 满高 `surfaceAlt` 底槽 + `min(6,h)` 顶帽（含 `danger` 柱） |
| 8 | 基线默认开、可关；1px `textDim` |
| 9 | `showValues` 12px 居中 Text、按柱高定位 |
| 10 | 标签 `longMode:'dots'` / 字号 / 位置；`showLabels:false` 零 Text |
| 11 | `onSelect` 每柱 1 个 `onPress` View，dispatch 返回正确索引；无回调时 0 绑定 |
| 12 | 缺省/null/数组/坏 data 返回空 View，不抛 |
| 13 | `>12` bars 与 `width/height/gap/max` 非法抛 `RangeError` 且字段名正确 |
| 14 | `width < data.length` 返回空 View |
| 15 | `radius` 超大/负/非有限均 clamp 且不改变直角几何 |
| 16 | `shell.dispose` 移除整棵子树、幂等、释放 effect、命中层不再触发 |
| 17 | `bar_chart_demo` 三图 CYCLE / STYLE / VALUES / SELECT 与 `'bar chart n/a'` 兜底 |

---

## 4. 消费方与目录注册

- `examples/bar_chart_demo/app.js`（第 117 个 examples 目录，第 112 个 catalog 条目）：逐字复制 r230 自适应 shim；三张图 `SALES BY MONTH`（6 柱）/ `STATUS`（4 柱 ghost + `WARN` danger 色）/ `SCORES`（3 柱，`max:100`）；`CYCLE` / `STYLE` / `VALUES` / `SELECT`（`onSelect` 已实证可用，故实现选中柱高亮）；纯 ASCII；缺组件时输出 `'bar chart n/a'`。
- 注册同步：`tools/playground/build.mjs`（112 apps）、`website/playground/page.js`（`['bar_chart_demo','BC','Bar Chart','柱状图',...]`）、`website/playground/index.html`；`python3 scripts/gen_examples_gallery.py` 重生成 `website/examples.html`（112 cards）。
- 计数守卫同步：`tests/design_token_audit.js`（`112 (39 round + 73 square)`、`audited === 112`）与 `tests/ws_echo.js`（`112 apps` + 日志文案）；全仓 `grep -rn "111" tests/ | grep -i "count\|apps\|catalog"` 修改后为空。

---

## 5. 验证（逐条原始输出）

```text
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

$ node tests/r363_description_list.js | tail -3
PASS r363_description_list 17 zero, negative and fractional numeric values stringify verbatim
PASS r363_description_list 18 description_list_demo cycles 3 lists, toggles ALIGN/STRIPED and handles missing DescriptionList
ALL 18 r363_description_list checks passed

$ node tests/r361_table.js | tail -3
PASS r361_table 14 parent mounting and style overrides apply with highest priority
PASS r361_table 15 table_demo cycles 3 tables, toggles striped and width 448/360, and handles missing Table
ALL 15 r361_table checks passed

$ node tests/r360_empty_state.js | tail -3
PASS r360_empty_state 14 parent mounting and style override work cleanly
PASS r360_empty_state 15 empty_state_demo cycles 3 scenes, toggles actions, fires action onPress and handles missing EmptyState
ALL 15 r360_empty_state checks passed

$ for f in tests/*.js; do node "$f" >/dev/null 2>&1 || echo "FAIL $f"; done     # 第一次
FAIL tests/music_player.js
# 复测：
$ for round in 1 2; do ... done
--- sweep 1 ---
FAILS=0
--- sweep 2 ---
FAILS=0
$ node tests/music_player.js >/dev/null 2>&1; echo "EXIT=$?"
EXIT=0
# 说明：首次 sweep 出现 1 次 music_player.js 失败，standalone 与随后两轮全量 sweep 均 0 FAIL；
# 该文件中无 Math.random，判定为并发/时序抖动，未改动该测试。

$ npm test --prefix tools/lume
1..121
# tests 121
# suites 0
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 11727.511272

$ node tools/lume/lume.js check examples/bar_chart_demo --no-emu
lume check examples/bar_chart_demo

[PASS] bundle   141674 bytes (48 ms)
[PASS] composition 112 playground (39 round + 73 square), 0 problems
[PASS] contract 40 namespaces (95 JS, 263 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (14 ms)
[PASS] composition 112 playground (39 round + 73 square), 0 problems
[PASS] contract 40 namespaces (95 JS, 263 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (95 JS, 263 d.ts, 0 warning(s))

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 112 apps

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (231 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (112 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 231 catalog entries, 231 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tools/playground/build.mjs && sha256sum website/playground/sources/bar_chart_demo.js > /tmp/c && \
  node tools/playground/build.mjs && sha256sum website/playground/sources/bar_chart_demo.js > /tmp/d && \
  diff /tmp/c /tmp/d && echo IDEMPOTENT=OK
IDEMPOTENT=OK

$ git diff --stat -- firmware/ sdkconfig*
# 无输出（exit 0）：零固件 / sdkconfig 改动

$ grep -P '[^\x00-\x7F]' tests/r364_bar_chart.js examples/bar_chart_demo/app.js && echo "NON-ASCII FOUND" || echo "ASCII-ONLY OK"
ASCII-ONLY OK

$ git diff origin/main -- runtime/shell.js | grep -P '[^\x00-\x7F]' | head -3 || echo "RUNTIME-ASCII OK"
# 无输出：runtime diff 中无非 ASCII 字符（head -3 无输入时仍返回 0，故 || 分支未打印）
```

未执行：`idf.py build`、`idf.py size`、esp32sim emu（93% 磁盘，按简报要求）。

---

## 6. 中断状态

本轮无额度/限流中断，所有验证均完成。唯一异常为 §0 记录的外部提交 `fea8f9e0` 在开工后把本轮核心文件顺带提交；未 stash、未强推、未 reset、未 checkout 任何他人改动，剩余改动按逻辑继续拆提交。`HEAD` 当前领先 `origin/main` 1 个提交（该外部提交），本轮不 push。

## 7. 待接板验收（deferred）

- CO5300 AMOLED 上柱体、`ghost` 底槽/顶帽、1px 基线的像素观感与主题对比度。
- `radius` 的圆角表现：Canvas 无 `roundRect`，当前为直角（已登记 KNOWN-SIMPLIFICATIONS）。
- `onSelect` 命中层的 CST9220 触控手感与命中区域舒适度。
- 真机字体度量下 12px 数值/标签的实际折行与 `dots` 省略位置。

所有上述项目均未在真机或 emu 验证；里程碑 checkbox 未改动。
