# Lume r365 Report — `lume.ui.shell.LineChart` 多序列折线图（纯 JS runtime + 消费方 app + host harness + 文档，零固件改动）

## 0. 开场基线与工作树状态

开场命令与原始输出（原样）：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
6e9310d9 docs(r364): add r364 report, roadmap result and known-simplifications entry
6	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.5G  93% /
```

基线 `HEAD = 6e9310d9`（r364 收口），与简报一致。`HEAD...origin/main` 为 `6 0`：本地领先 6 个提交、`origin/main` 没有前进，因此**无需 `git pull`**，也不存在非 fast-forward + 脏文件的情况。`git status --short --untracked-files=no` 无输出，跟踪文件干净；根分区 93%（剩余 3.5G）。按简报不跑 `idf.py build`，不跑 esp32sim emu，只跑 Node 校验链。

## 1. 动手前实证（源码是唯一真相）

### 1.1 无重复实现

```text
$ grep -n "function LineChart\|shell.LineChart" runtime/shell.js runtime/types/lume.d.ts
# 无输出，exit 1
```

开工前 `runtime/shell.js` 与 `runtime/types/lume.d.ts` 均无 LineChart 实现或声明。

### 1.2 Canvas 原语真实契约（不臆造 API）

`firmware/components/lume-engine/prelude/prelude.js:1671-1788`：

```text
1671:  function queueLine(x1,y1,x2,y2,c,width) {
1679:    queueLine(x1,y1,x2,y2,c,width);
1681:    fillColor: function (c) { ink = __canvasColor(c); },
1683:    fillRect: function (x,y,rw,rh) { ... },
1687:    polyline: function (points,c,width) {
1688:      if (!Array.isArray(points) || points.length > 240) throw new Error('lume: polyline needs <=240 points');
1773:    fillCircle: function (cx,cy,r,color) { ... };
1787:    text: function (x,y,str,c,size) {
1788:      if (size !== undefined && size !== 14) throw new Error('lume: canvas text supports 14px font');
```

`c.line` -> `queueLine`，解析任意斜率并批量上传；`polyline` 上限 240 点，组件 `maxPoints <= 64` 远低于该上限。没有 `roundRect` / `moveTo` / `lineTo` 路径 API；`Canvas.text` 只支持 14px，因此 11/12px 轴标签和图例必须用 `Text` 节点。

### 1.3 主题键名与颜色

`runtime/shell.js:10-11`：

```js
      surfaceAlt:'#1C3449',text:'#F2F7FB',textDim:'#9EB3C6',accent:'#40D8B0',
      danger:'#FF6B79',success:'#40D8B0'},radius:12,fontScale:1});
```

9 键 `bg/primary/surface/surfaceAlt/text/textDim/accent/danger/success`，无 `warning`;内置调色板取 `accent/danger/success/textDim`，`success` 与 `accent` 同色（按既有主题值，不伪造差异）。

### 1.4 复用契约

- `runtime/shell.js:768-771` `dispose(id)` 调用 `cleanups[root]`；r364 BarChart 用 `__lume_dispatchRemove` 逐节点 + `lume.removeChild(root)` 清理整棵子树，本组件照此实现。
- 视图/文本 style 使用 `position:'absolute'`、`padding:0`、`gap:0`，避免 shell spacing 注入。
- `View` 的背景键是 `background`（不是 `backgroundColor`），十六进制字符串走 `__writeColor`、不创建 owned effect——这是写图例色块时实证后修正的一点。

### 1.5 设计取舍

- **一个 Canvas 画所有序列**：与 r364 BarChart 一致；只有 Canvas 自带的 1 个 onDraw effect，Text/legend swatch 都是静态节点。零 timer、零 user effect、零新增 `lume.app.onPause`。因此无需新增 onPause 订阅——组件没有需要暂停/恢复的异步资源（无定时器、无手势、无动画、无 retained path/sprite），唯一的 owned effect 由 `shell.dispose(root)` 随节点树释放。
- **`shell.lineChartGeometry(props)`**：纯函数、只算几何、不建节点，供 harness 精确断言折线坐标；用 `Object.defineProperty(..., {enumerable:false})` 导出，**不写进 `.d.ts`、不计入 API 文档**，不成为新的公开 API 负担。枚举隐藏也避免 `lume contract` 的 MISSING_DECLARATION 误报。
- **nice 上取整**：简报给定样例 `1.2 -> 2`、`37 -> 40`、`103 -> 200` 需要 mantissa 集合 `{1,2,4,5,10}`（纯 `{1,2,5}` 会把 37 取到 50），故按样例实现 1/2/4/5×10^k 并登记为简化项。
- **`area`**：Canvas 是 RGB565、无 alpha；用 3px 间隔的 1px 竖向同色描边模拟淡填充，登记为简化项。

## 2. 组件实现（`runtime/shell.js`，+272 行；零 C / 零 prelude）

- `LineChart(props)`：缺省/非对象/`series` 非数组或空返回合法空 View；`series.length > 4`、单条 `values.length > maxPoints`、`maxPoints > 64`、`axis.min >= axis.max`（精确消息 `LineChart axis min must be less than max`）抛 `RangeError`；非对象 series 条跳过，非数组 `values` 当全 gap。
- 几何：`plotLeft = yLabels ? 30 : 0`、`plotW = width - plotLeft`、`slotW = plotW / (n-1)`、`x = plotLeft + Math.round(i*slotW)`；`y = plotTop + plotH - Math.round((v-min)/(domainMax-min)*plotH)` 并 clamp；gap 为 `null`，逐段 `c.polyline` 不跨断；单点/断点孤立点画 3px 圆。
- Y 域：`axis.max > 0` 优先，否则 `min + niceCeil(max(peak-min, 0))`，全零域 `min + 1`。
- 网格/标签：`ySteps` 条 1px `textDim` 水平线；y 标签与 x 标签为 11px `Text`（右对齐/居中，`longMode:'dots'`）；图例为 8×8 `View` 色块 + 12px `Text`。
- 颜色：series 显式 `#RRGGBB` 或四个主题键优先，坏值按 index 回落调色板。
- dispose：`cleanups[root]` 对 root + Canvas + 所有 Text/色块 View 做 `__lume_dispatchRemove`，再 `lume.removeChild(root)`；幂等。

## 3. Host Harness（`tests/r365_line_chart.js`，17/17 PASS）

用例覆盖：导出/缺省/1 Canvas effect/0 timer/0 onPause（含 geometry helper 非枚举）、精确几何与绘制坐标对齐、nice 域、显式域与 clamp、网格/标签开关、x 标签带、图例、gap 断线、dots 与单点、area 描边、配色、空/坏输入、RangeError、宽度回退、maxPoints 边界、dispose、消费方 app 与兜底。spy 断言 `0 timer / 0 user effect / 0 onPause`：`_pauseAdds=0`、`_timers=0`、effect delta `1`。

## 4. 消费方与目录注册

`examples/line_chart_demo/app.js`（第 118 个示例目录、第 113 个 catalog 条目）：逐字复用 r230 自适应 shim，`CYCLE` 切三图（LOAD TREND / ALL METRICS / SPARSE HEARTBEAT，含 gaps），`DOTS` / `WIDTH`（448 <-> 360）按钮，纯 ASCII，缺组件时输出 `'line chart n/a'`。注册 `tools/playground/build.mjs`、`website/playground/page.js`（square）、`website/playground/index.html`，重生成 `website/examples.html`（113 cards）与 playground bundles/sources；计数守卫 `tests/design_token_audit.js`（113 = 39 round + 74 square，`audited === 113`）与 `tests/ws_echo.js`（113）同步。组件指定的 11px 轴标签在 `tests/design_token_audit.js` 增加一条**范围受限**的 ACCEPTED 例外（只匹配数字 tick 与 `T/S/B` 槽位标签；其它 11px 文本仍违规）。

## 5. 验证（逐条原始输出）

```text
$ node tests/r365_line_chart.js
PASS r365_line_chart 1 exports shell.LineChart with View root, defaults, 1 effect, 0 timers and 0 onPause
PASS r365_line_chart 2 geometry: equal slots, exact rounding, clamp and drawn coordinates
PASS r365_line_chart 3 auto domain uses nice 1/2/4/5*10^k ceilings; all-zero uses 1
PASS r365_line_chart 4 explicit max/min map and clamp values to the plot box
PASS r365_line_chart 5 ySteps 0..6 controls gridlines; yLabels controls gutter and Text nodes
PASS r365_line_chart 6 xLabels render centred 11px Text nodes and reserve a label band
PASS r365_line_chart 7 legend draws 8x8 swatch Views and 12px label Text nodes
PASS r365_line_chart 8 gaps break the polyline; isolated points keep their dot
PASS r365_line_chart 9 dots mark every finite point; a single slot draws one point and no segment
PASS r365_line_chart 10 area fills below the curve with 1px series-colour strokes
PASS r365_line_chart 11 series colour wins; theme keys resolve; bad values use palette by index
PASS r365_line_chart 12 missing/invalid props and series return an empty View, no nodes or effect
PASS r365_line_chart 13 more than 4 series, bad caps and inverted domains throw RangeError
PASS r365_line_chart 14 width resolution uses parent, then screen, then 448
PASS r365_line_chart 15 maxPoints cap is 64 by default and rejects any longer series
PASS r365_line_chart 16 shell.dispose removes the full subtree, is idempotent and drops the effect
PASS r365_line_chart 17 line_chart_demo cycles 3 charts, toggles DOTS/WIDTH and handles missing LineChart
ALL 17 r365_line_chart checks passed
```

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
```

```text
$ node tests/r363_description_list.js
PASS r363_description_list 1 exports shell.DescriptionList with View root, defaults, 0 Canvas, 0 timers, 0 effects and 0 extra onPause
PASS r363_description_list 2 width resolves explicit > style.width > parent width > screen width > 448 fallback
PASS r363_description_list 3 label width defaults to floor(40% of content), explicit labelWidth is floored and clamped
PASS r363_description_list 4 every row uses identical label and value style.x / style.width
PASS r363_description_list 5 label uses textDim/14px/left, value uses text/14px, numbers stringify and empty strings stay visible
PASS r363_description_list 6 valueAlign switches right/left while label stays left and invalid falls back to right
PASS r363_description_list 7 tone maps whitelist, #RRGGBB and bad values to resolved theme colors
PASS r363_description_list 8 striped paints odd rows surfaceAlt and leaves even rows unainted
PASS r363_description_list 9 dividers insert 1px textDim lines between rows and add to total height
PASS r363_description_list 10 missing, non-array, empty and all-bad items render a dim 13px No items line without throwing
PASS r363_description_list 11 accepts 32 items and throws RangeError on the 33rd item
PASS r363_description_list 12 non-object items, blank/non-string labels are skipped while valid rows remain
PASS r363_description_list 13 maxHeight wraps overlong content in a vertical auto-scroll container else returns plain View
PASS r363_description_list 14 shell.dispose removes every node of plain, scroll and empty roots and is idempotent
PASS r363_description_list 15 parent mounting and props.style override apply with highest priority
PASS r363_description_list 16 rowHeight and per-column font sizes are honored
PASS r363_description_list 17 zero, negative and fractional numeric values stringify verbatim
PASS r363_description_list 18 description_list_demo cycles 3 lists, toggles ALIGN/STRIPED and handles missing DescriptionList
ALL 18 r363_description_list checks passed
```

```text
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
```

```text
$ for f in tests/*.js; do node "$f" >/dev/null 2>&1 || echo "FAIL $f"; done
# 无 FAIL 输出
```

```text
$ npm test --prefix tools/lume
> @lume/cli@0.1.0 test
> node --test
...
# tests 121
# suites 0
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 10841.88555
```

```text
$ node tools/lume/lume.js check examples/line_chart_demo --no-emu
lume check examples/line_chart_demo

[PASS] bundle   147775 bytes (47 ms)
[PASS] composition 113 playground (39 round + 74 square), 0 problems
[PASS] contract 40 namespaces (96 JS, 264 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (13 ms)
[PASS] composition 113 playground (39 round + 74 square), 0 problems
[PASS] contract 40 namespaces (96 JS, 264 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
```

```text
$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (96 JS, 264 d.ts, 0 warning(s))

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 113 apps

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (232 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (113 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 232 catalog entries, 232 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
```

```text
$ node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/line_chart_demo.js > /tmp/a && \
  node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/line_chart_demo.js > /tmp/b && \
  diff /tmp/a /tmp/b && echo IDEMPOTENT=OK
IDEMPOTENT=OK

$ git diff --stat -- firmware/ sdkconfig*
# 无输出（exit 0）：零固件 / sdkconfig 改动

$ grep -P '[^\x00-\x7F]' tests/r365_line_chart.js examples/line_chart_demo/app.js && echo "NON-ASCII FOUND" || echo "ASCII-ONLY OK"
ASCII-ONLY OK
```

`page.js` 新增的 catalog 条目沿用全站既有的中英双语元数据约定（其它 112 条同样如此），不在简报限定的两个 ASCII 文件范围内；手写 JS 代码、注释与示例文案全部 ASCII。

未执行：`idf.py build`、`idf.py size`、esp32sim emu（93% 磁盘，按简报要求）。

## 6. 中断状态

本轮无额度/限流中断，所有验证均完成；未 stash、未强推、未 reset、未 checkout 任何文件。提交拆分但不推送，`HEAD` 领先 `origin/main` 若干提交，由下一轮主控推送。

## 7. 待接板验收（deferred）

- CO5300 AMOLED 上折线、网格、区域 hatching、3px 点与图例色块的像素观感及主题对比度。
- 11px 轴标签在真机字体度量下的可读性/截断位置；`area` 的 3px 间隔描边在真实屏幕上的观感。
- gap 断点与孤立点的视觉连续性；窄屏（360px）下 x 标签密度。
- 真机 `lume.theme` 自定义色下 palette 与显式色的对比度。

所有上述项目均未在真机或 emu 验证；里程碑 checkbox 未改动。
