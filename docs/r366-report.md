# Lume r366 Report — `lume.ui.shell.Calendar` 月视图日历（纯 JS runtime + 消费方 app + host harness + 文档，零固件改动）

## 0. 开场基线与工作树状态

开场命令与原始输出（原样）：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
c9b0080c docs(r365): add r365 report, roadmap result and known-simplifications entry
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.5G  93% /
```

基线 `HEAD = c9b0080c`（r365 收口），与简报一致。`HEAD...origin/main` 为 `0 0`：本地与 `origin/main` 完全同步，无前进、无需 `git pull`，也不存在非 fast-forward + 脏文件。`git status --short --untracked-files=no` 无输出，跟踪文件干净；根分区 93%（剩余 3.5G）。按简报不跑 `idf.py build`，不跑 esp32sim emu，只跑 Node 校验链。

## 1. 动手前实证（源码是唯一真相）

### 1.1 无重复实现

```text
$ grep -n "function Calendar\|shell.Calendar\|function MonthView\|shell.MonthView" runtime/shell.js runtime/types/lume.d.ts
GREP_EXIT=1
```

无匹配（exit 1）：开工前 `runtime/shell.js` 与 `runtime/types/lume.d.ts` 均无 Calendar/MonthView 实现或声明。命令末尾附加的 `echo "GREP_EXIT=$?"` 为报告取证所用，不改变 grep 结果。

### 1.2 View 真实支持的 style 键

`firmware/components/lume-engine/prelude/prelude.js:226-227`：

```text
226:    ATTR_PADDING = 10, ATTR_GAP = 11, ATTR_RADIUS = 12, ATTR_BORDER_WIDTH = 13,
227:    ATTR_BORDER_COLOR = 14, ATTR_OPACITY = 15, ATTR_WIDTH_PCT = 16, ATTR_HEIGHT_PCT = 17;
```

`prelude.js:1381/1406/1418-1426`：

```text
1381:  if (s.x !== undefined) numeric('x', ATTR_X, s.x, __pixel);
1406:  if (s.borderRadius !== undefined) metric(s.borderRadius, ATTR_RADIUS);
1418:  if (s.borderWidth !== undefined) metric(s.borderWidth, ATTR_BORDER_WIDTH);
1419:  if (s.borderColor !== undefined) {
1420:    if (typeof s.borderColor === 'function' || (typeof s.borderColor === 'string' && s.borderColor.charAt(0) !== '#')) {
...
1426:    } else __writeColor(id, ATTR_BORDER_COLOR, color(s.borderColor));
```

**结论**：`View` 真实支持 `borderWidth` / `borderColor` 取值，today 圈直接用 `borderWidth:1, borderColor: colors.accent` 实现，**不需要环形近似**。`#RRGGBB` 字面量走 `__writeColor` 一次性提交，不产生 owned effect；命名 token/函数才会产生 effect。另：`borderRadius` 缺省时每个非 Text 节点会追加一条主题半径 effect（`prelude.js:1407-1416`），故本组件所有 View 显式写 `borderRadius:0`（圆点写 `2`），从而保持 **0 effect**。

### 1.3 主题键名与宽度解析链

`runtime/shell.js:10-11` 实测 9 键 `bg/primary/surface/surfaceAlt/text/textDim/accent/danger/success`，**无 `warning`**；本组件只用 `bg/text/textDim/accent/danger/success`。宽度解析照 r361 `tableResolveWidth`：`width > style.width > declared[parent].width > __lumeScreen.w > 448`，harness case 14 逐项断言。

### 1.4 日期数学实证

`new Date(Date.UTC(...)).getUTCDay()` 在动手前用 Node 核对：`2024-02-01 -> 4`(Thu)、`2026-12-01 -> 2`(Tue)、`2027-01-01 -> 5`(Fri)。组件内部改用 Sakamoto 纯算术同余实现（`calendarMonthGrid` 内 `calWeekday`），返回值与上述实测一致；这样整个组件除了「year/month 双缺省」那一次 `new Date()` 外完全不构造 Date、不读时钟。harness case 2 以这些已知值 pin 住行为。

## 2. 组件实现（`runtime/shell.js`，零 C / 零 prelude）

- `calendarMonthGrid(year, month, weekStart)`（`runtime/shell.js:5914`）：纯函数、不建节点、不读时钟；接受位置参数或 `{year,month,weekStart}` 对象。返回 `daysInMonth`（闰年 4 闰 / 100 不闰 / 400 又闰）、`firstWeekday`、`offset = (firstWeekday - weekStart + 7) % 7`、英文 `monthName/title`、`weekdays[7]`、`prevDays`。以 `Object.defineProperty(shell, 'calendarMonthGrid', {enumerable:false})` 导出（`runtime/shell.js:6796`），**不进 `.d.ts`、不计入 api.html**，照 r365 `lineChartGeometry` 先例。
- `Calendar(props)`（`runtime/shell.js:5963`）：固定 6×7=42 格 View；列宽 `base = floor(width/7)`，第 6 列吸收余数（`sum(widths) === width`）；表头/所有日期行 `style.x`/`style.width` 严格相等。`weekHeader`、`title`、`grid`、`showAdjacent` 四个开关；`grid:true` 加 6 竖 + 5 横 1px `textDim` 线。构造期解析主题快照，全部颜色用 hex，全部节点静态。
- 契约：`year`/`month` 非整数或越界、`weekStart` 非 0/1 抛 `RangeError`；`marks.length > 32` 抛 `RangeError`；`selected`/`today` 越界或非法忽略；坏 mark、重复 day 跳过；非数组 `marks` 当空；`year/month` 双缺省才 `new Date()` 一次取当前年月（只给 `month` 不给 `year` 抛 `RangeError`）。
- dispose：`cleanups[root]` 对整棵子树逐节点 `__lume_dispatchRemove`，再 `lume.removeChild(root)`，带 `disposed` 幂等标志（`runtime/shell.js:6799-6810`）。零 timer、零 gesture、零 effect、零新增 pause 订阅，故 `shell.dispose(root)` 无需释放任何异步资源。
- 与 r361 Table 一致，新增 `parent` / `style` 两个可选字段（契约中宽度解析链需要 `declared[parent].width`，且消费方必须能挂载）；`showAdjacent` 来自 §1 行为要求 4，均写入 `.d.ts` JSDoc。

## 3. 消费方示例与目录注册

`examples/calendar_demo/app.js`（119th 示例目录，114th catalog 条目）：照抄 `examples/empty_state_demo/app.js` 顶部 r230 自适应 shim（含 `__A_style/__A_Text` 包装）；三张月历 `DECEMBER 2026`（selected=8 + today=8 + 3 marks）、`FEBRUARY 2024`（闰年、weekStart=0）、`JANUARY 2027`（weekStart=1）；`CYCLE` / `TODAY`（8→15→28）/ `WIDTH`（448↔360）/ `GRID` 四个按钮；纯 ASCII；缺 `shell.Calendar` 输出 `'calendar n/a'`。挂载时先 `shell.dispose` 旧月历，保证切换不泄漏。

注册：`tools/playground/build.mjs`（apps[]）、`website/playground/page.js`（square 元数据）、`website/playground/index.html`（bundle script）；重生成 `website/examples.html`（114 cards）。计数守卫同步：`tests/design_token_audit.js`（113=39+74 → 114=39+75，`audited === 114`，并为 calendar_demo 7 个 11px 星期表头登记一条范围受限 ACCEPTED，理由与 r365 轴标签例外同类）、`tests/ws_echo.js`（113 → 114，两处）。

## 4. 验证（逐条原始输出）

### 4.1 新增 harness 与三项回归

```text
$ node tests/r366_calendar.js
PASS r366_calendar 1 exports shell.Calendar with View root, 0 Canvas, 0 timers, 0 effects, 0 onPause
PASS r366_calendar 2 date math: leap rules, month lengths and weekStart offsets
PASS r366_calendar 3 fixed 6x7 grid shape regardless of month length or offset
PASS r366_calendar 4 exact x/width alignment across header and all six date rows
PASS r366_calendar 5 day numbers, blanks and dim adjacent-month days
PASS r366_calendar 6 selected contrast ink and today border use verified border attrs
PASS r366_calendar 7 marks ignore duplicates and bad entries, non-array treated as empty
PASS r366_calendar 8 marks longer than 32 throws RangeError
PASS r366_calendar 9 missing props render current month with one clock read
PASS r366_calendar 10 explicit year and month read no clock on later constructions
PASS r366_calendar 11 invalid year/month/weekStart throw RangeError
PASS r366_calendar 12 out-of-range selected and today are ignored
PASS r366_calendar 13 weekHeader/title/grid toggles and grid line geometry
PASS r366_calendar 14 width resolves explicit > style.width > parent > screen > 448
PASS r366_calendar 15 cellHeight/fontSize/headerFontSize defaults and overrides
PASS r366_calendar 16 shell.dispose removes the whole subtree and is idempotent
PASS r366_calendar 17 parent mounting and style overrides apply
PASS r366_calendar 18 calendar_demo cycles 3 months and toggles TODAY/WIDTH/GRID with fallback
ALL 18 r366_calendar checks passed
```

```text
$ node tests/r365_line_chart.js
...
PASS r365_line_chart 17 line_chart_demo cycles 3 charts, toggles DOTS/WIDTH and handles missing LineChart
ALL 17 r365_line_chart checks passed

$ node tests/r361_table.js
...
PASS r361_table 15 table_demo cycles 3 tables, toggles striped and width 448/360, and handles missing Table
ALL 15 r361_table checks passed

$ node tests/r360_empty_state.js
...
PASS r360_empty_state 15 empty_state_demo cycles 3 scenes, toggles actions, fires action onPress and handles missing EmptyState
ALL 15 r360_empty_state checks passed
```

### 4.2 全量 sweep（三次运行，含两次真实故障的原始输出）

第一次运行（本轮新引入的两处问题，均已修复）：

```text
$ for f in tests/*.js; do node "$f" >/dev/null 2>&1 || echo "FAIL $f"; done
FAIL tests/design_token_audit.js
FAIL tests/r351_skeleton.js
```

- `design_token_audit.js`：calendar_demo 的 7 个星期表头 11px 触发 `>=12px` 红线，按 r365 轴标签先例登记范围受限 ACCEPTED（仅 `SUN|MON|TUE|WED|THU|FRI|SAT`）。
- `r351_skeleton.js`：该测试用字符串切片做结构断言，从 `function Skeleton(p)` 切到 `shell.StatusBar = StatusBar;`，禁止切片内出现字面量 `onPause`。我新写的 Calendar 注释恰好含该词（case 1 harness 不受影响），把注释改为 `pause hooks` 后恢复。这是测试的字符串结构脆弱性，非功能回归。

第二次运行出现一次既有随机抖动（与本轮无关的 `music_player.js` 调度时序），单独复测两次均通过：

```text
FAIL tests/music_player.js

$ node tests/music_player.js   # EXIT=0，全文通过
Scheduler: stop and negative-index wrap PASS
...
Seek failure: silent fallback for resume and drag PASS

$ node tests/music_player.js   # EXIT=0，再次通过
...
Seek failure: silent fallback for resume and drag PASS
```

最终运行：

```text
$ for f in tests/*.js; do node "$f" >/dev/null 2>&1 || echo "FAIL $f"; done
# 无输出
SWEEP_FAILS=0
```

### 4.3 CLI / 门禁 / 文档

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
# duration_ms 11086.057179
```

```text
$ node tools/lume/lume.js check examples/calendar_demo --no-emu
lume check examples/calendar_demo

[PASS] bundle   154061 bytes (50 ms)
[PASS] composition 114 playground (39 round + 75 square), 0 problems
[PASS] contract 40 namespaces (97 JS, 265 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (14 ms)
[PASS] composition 114 playground (39 round + 75 square), 0 problems
[PASS] contract 40 namespaces (97 JS, 265 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
```

```text
$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (97 JS, 265 d.ts, 0 warning(s))

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 114 apps

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (233 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (114 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 233 catalog entries, 233 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
```

**entries 数字说明**：简报预期 232 → 236（5 条新声明），实测 `gen_api_docs.py` 只统计 namespace **函数**（types/interfaces 不计入），故 4 条新声明 `CalendarTone` / `CalendarMark` / `CalendarProps` / `function Calendar` 中只有 `Calendar` 计入；实测 **232 → 233**，以工具为准（同 r365 从 231→232 的口径）。`check_website.py` 另报 `233 type declarations` 与 catalog 一致，无 missing/invented。

### 4.4 playground 幂等 / 固件零改动 / ASCII

```text
$ node tools/playground/build.mjs && sha256sum website/playground/sources/calendar_demo.js > /tmp/a && \
  node tools/playground/build.mjs && sha256sum website/playground/sources/calendar_demo.js > /tmp/b && \
  diff /tmp/a /tmp/b && echo IDEMPOTENT=OK
IDEMPOTENT=OK

$ git diff --stat -- firmware/ sdkconfig*
# 无输出：零固件 / sdkconfig 改动

$ git diff --stat HEAD -- examples/calendar_demo/app.js tests/r366_calendar.js | tail -2
# 无输出：两个新文件均为 untracked（git diff 不列出未跟踪文件）
# 实际：examples/calendar_demo/app.js 313 行；tests/r366_calendar.js 502 行

$ grep -P '[^\x00-\x7F]' tests/r366_calendar.js examples/calendar_demo/app.js && echo "NON-ASCII FOUND" || echo "ASCII-ONLY OK"
ASCII-ONLY OK
```

`page.js` 新增的 catalog 条目沿用全站既有的中英双语元数据约定（其它 113 条同样如此），不在简报限定的两个 ASCII 文件范围内；手写 JS 代码、注释与示例文案全部 ASCII。

未执行：`idf.py build`、`idf.py size`、esp32sim emu（93% 磁盘，按简报要求）。

## 5. 提交

拆分提交、不推送（建议的 6 刀）：

1. `feat(r366): add lume.ui.shell.Calendar month-grid component`
2. `test(r366): add host harness for shell.Calendar`
3. `feat(r366): add calendar_demo example and register 114th catalog entry`
4. `chore(r366): regenerate playground bundles and examples gallery for calendar_demo`
5. `docs(r366): declare Calendar in lume.d.ts and regenerate api.html`
6. `docs(r366): add r366 report, roadmap result and known-simplifications entry`

## 6. 中断状态

本轮无额度/限流中断，所有验证均完成；未 stash、未强推、未 reset、未 checkout 任何文件。提交拆分但不推送，下一轮主控独立复测后推送。

```
engine_exit=0
pushed=false
```

## 7. 待接板验收（deferred）

- CO5300 AMOLED 上 7 列月历网格、selected 填充与墨色对比、today 1px 描边、4px 语义圆点的像素观感与主题对比度。
- 11px 星期表头在真机字体度量下的可读性；360px 窄屏列宽重分配后的数字居中与截断。
- 6×7 固定网格在 LVGL flex 容器中的实际 x/y 排布（host 只验证 style attr 对齐；手势/滚动/动画均不在本组件范围）。
- 真机自定义主题色下 `accent` 填充的亮度对比墨色规则、textDim 网格线可见度。

所有上述项目均未在真机或 emu 验证；里程碑 checkbox 未改动。
