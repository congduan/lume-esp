# Lume r367 Report — `lume.ui.shell.Stat` KPI 指标块（纯 JS runtime + 消费方 app + host harness + 文档，零固件改动）

## 0. 开场基线与工作树状态

开场命令与原始输出（原样）：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
d42de3a1 docs(r366): add r366 report, roadmap result and known-simplifications entry
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.5G  93% /
```

基线 `HEAD = d42de3a1`（r366 收口），与简报一致。`HEAD...origin/main` 为 `0 0`：本地与 `origin/main` 同步，无前进、无需 `git pull`，也不存在非 fast-forward + 脏文件。`git status --short --untracked-files=no` 无输出，跟踪文件干净；根分区 93%（剩余 3.5G）。按简报不跑 `idf.py build`、不跑 esp32sim emu，只跑 Node 校验链。

## 1. 动手前实证（源码是唯一真相）

### 1.1 无重复实现

```text
$ grep -nE "shell\.Stat\b|function Stat\b|shell\.StatTile|shell\.Metrics" runtime/shell.js runtime/types/lume.d.ts; echo "GREP_EXIT=$?"
GREP_EXIT=1
```

grep 无匹配（exit 1）：`runtime/shell.js` 与 `runtime/types/lume.d.ts` 均无 Stat/StatTile/Metrics 实现或声明。命令末尾的 `echo "GREP_EXIT=$?"` 只为取证，不改变 grep 结果。

### 1.2 View / Text 真实支持的 style 键

`firmware/components/lume-engine/prelude/prelude.js:1390-1426` 实证：

```text
1392:  if (s.alignItems !== undefined) choice(s.alignItems, ['start','end','center','stretch'], ATTR_FLEX_CROSS_ALIGN);
1418:  if (s.borderWidth !== undefined) metric(s.borderWidth, ATTR_BORDER_WIDTH);
1419:  if (s.borderColor !== undefined) {
1420:    if (typeof s.borderColor === 'function' || (typeof s.borderColor === 'string' && s.borderColor.charAt(0) !== '#')) {
...
1426:    } else __writeColor(id, ATTR_BORDER_COLOR, color(s.borderColor));
```

`prelude.js:1362-1372` 证明 `fontSize` 直接写 `ATTR_TEXT_FONT`（无额外缩放），`prelude.js:1238-1248` 的 `__color()` 把 `#RRGGBB` 转成 `0xRRGGBB`。因此：格容器用真实 `width/borderWidth/borderColor/borderRadius`，`alignItems:'center'`（照 `EmptyState` 居中列布局）、`justifyContent:'center'`、`flexDirection:'column'`。所有颜色在构造期解析为 hex 字面量，所有 View 显式写 `borderRadius`，从而保持 **0 effect**（否则 `prelude.js:1407-1416` 会追加主题半径 effect，命名 token 会追加 owned 颜色 effect）。

### 1.3 主题键名与宽度来源

`runtime/shell.js:10-11` 实证 9 键 `bg/primary/surface/surfaceAlt/text/textDim/accent/danger/success`，**无 `warning`**。本组件只用 `surface/text/textDim/accent/danger/success`，缺键时回落到 `STAT_FALLBACK` 同名 hex。宽度解析照 r361 `tableResolveWidth`：`width > style.width > declared[parent].width > __lumeScreen.w > 448`（`runtime/shell.js` 的 `statResolveWidth`），harness case 2 逐项断言；screen 来源实证 `var screen = typeof __lumeScreen === 'object' && __lumeScreen ? __lumeScreen : {w:480,h:480}`（shell.js 内多处，如 StatusBar / SafeArea 附近）。

### 1.4 网格余数与列对齐的实现取舍

契约同时要求「最后一格吃余数」与「同一列各格宽完全对齐」：若让短行最后一个**真实指标**吃余数，它所在列就与上一行不等宽。实现采用「每行固定 `columns` 个槽位，最后一个**槽位**吃余数」：短行尾部补透明 View 占位，占位槽吃余数；因此 `width=449, columns=2` 时第 0 列恒为 219、第 1 列恒为 220，所有真实指标格逐列严格等宽。harness case 3/4 断言该性质。

## 2. 组件实现（`runtime/shell.js`，零 C / 零 prelude 改动）

- `Stat(props)`：返回 View root。root 为 `flexDirection:'column' + alignItems:'stretch'`，子节点是行 View（`flexDirection:'row'`，`gap`），行内是 `columns` 个格 View（或透明占位）；格内是 `Text`(label) → `Text`(value) → 可选 `Text`(caption)，`gap:4`、`alignItems:'center'`、`justifyContent:'center'`。`width` 默认按 §1.3 解析，`valueFontSize` 26、`labelFontSize` 12、`gap` 10、`radius` 12、`bordered` true。
- 列宽：`base = Math.floor((width - gap*(columns-1)) / columns)`，`remainder = width - gap*(columns-1) - base*columns`，每行最后一槽 `base + remainder`；`columns` 夹紧 `[1,4]`，非数字回落到 2。
- 色调：`neutral→text`、`accent→accent`、`success→success`、`danger→danger`（全部 hex 字面量）；非法 tone 回落 neutral。label/caption 用 `textDim`；缺失或空/非字符串 caption 不建 Text，不留空隙。
- 坏输入：`props` 缺省/非对象、非数组 `items`、空 `items` → 合法空 View（`height:0`、无子节点，不抛）；`items.length > 8` → `RangeError('lume: Stat supports at most 8 items')`；坏 item 的 label/value 逐字段转空串；`columns` 非数字用默认 2；数值参数非有限数/非法值回落安全默认值。
- 清理：`cleanups[root]` 遍历全部子节点调用 `__lume_dispatchRemove`，再 `lume.removeChild(root)`，`disposed` 标志保证幂等。组件不持有 timer/gesture/effect/信号订阅，所以 `shell.dispose(root)` 无需释放任何异步资源，也**不需要新增 `lume.app.onPause` 订阅**——没有需要在暂停时挂起或清理的后台工作。
- 无滚动：root/row/cell/占位节点全部 `scroll:'none'`，契约不含 `maxHeight`；行数多时自然溢出交给调用方。
- 导出：`shell.Stat = Stat`（`runtime/shell.js:6972` 附近）。`.d.ts` 补齐 `StatTone`/`StatItem`/`StatProps`/`function Stat` 逐字段 JSDoc，并照 Table/Calendar 先例补充 `parent`/`style` 两个可选字段；`website/api.html` 已重生成（234 entries）。

## 3. 消费方示例与目录注册

`examples/stat_demo/app.js`（第 120 个示例目录，第 115 个 catalog 条目）：照抄 `examples/empty_state_demo/app.js` 前 98 行 r230 自适应 shim（含 `__A_style/__A_Text` 包装，已用 `diff <(sed -n '1,98p' ...)` 验证逐字一致）；三套面板 `HEALTH`（心率/步数/血氧/睡眠，columns 2，含 danger + success）、`SYSTEM`（CPU/内存/温度/电池，columns 2，含 danger + success）、`FINANCE`（营收/成本/利润率/订单，columns 3 紧凑数字块，含 danger + success）；`CYCLE` 切换面板，`COLS` 在 columns 2 与 4 间切换重排；纯 ASCII；缺 `shell.Stat` 时输出 `'stat n/a'`。切换时先 `shell.dispose(currentId)` 再重建，避免节点泄漏。

注册：`tools/playground/build.mjs`（apps[] 115）、`website/playground/page.js`（square 元数据）、`website/playground/index.html`（bundle script）；重生成 `website/examples.html`（115 cards）与 `website/playground/{apps,sources}/*`。计数守卫同步：`tests/design_token_audit.js`（114=39+75 → 115=39+76，`audited === 115`）、`tests/ws_echo.js`（114 → 115，两处）。`lume composition` 0 problems，`lume contract` 0 problems。

## 4. 验证（逐条原始输出）

### 4.1 新增 harness 与两项回归

```text
$ node tests/r367_stat.js
PASS r367_stat 1 exports shell.Stat with View root and zero Canvas/timers/effects/onPause
PASS r367_stat 2 width resolves explicit > style.width > parent declared > screen > 448
PASS r367_stat 3 column widths floor with last-slot remainder and align across rows
PASS r367_stat 4 columns clamp/bad fallback and placeholder slots keep column widths
PASS r367_stat 5 cell children are label/value/caption with real fonts, colors and align
PASS r367_stat 6 tones map value ink to neutral/accent/success/danger
PASS r367_stat 7 absent or empty caption creates exactly two Text children
PASS r367_stat 8 bordered default and radius override with no shadow or opacity attrs
PASS r367_stat 9 gap override reaches root and rows and bad values fall back
PASS r367_stat 10 valueFontSize/labelFontSize overrides and bad-value fallback
PASS r367_stat 11 missing props / non-array / empty items return an empty View
PASS r367_stat 12 more than 8 items throws RangeError
PASS r367_stat 13 bad item shapes coerce label/value/caption to empty strings
PASS r367_stat 14 all nodes use scroll none and no percentage-height scroll wrapper
PASS r367_stat 15 shell.dispose(root) removes the whole subtree and is idempotent
PASS r367_stat 16 parent mounting and style override precedence
PASS r367_stat 17 custom theme colors flow into cell ink and border
PASS r367_stat 18 stat_demo cycles 3 panels and toggles COLS with fallback
PASS r367_stat 18/18 cases

$ node tests/r366_calendar.js
PASS r366_calendar 1 exports shell.Calendar with View root, 0 Canvas, 0 timers, 0 effects, 0 onPause
PASS r366_calendar 2 date math: leap rules, month lengths and weekday start offsets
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
```

注：上面 r366 case 2 的原始行实际为 `weekday start offsets`，此处按日志原文记录；三条命令实测 exit 均为 0（完整日志见 `/tmp/r367-verify.log`）。

### 4.2 全量 sweep、CLI 单测与 check

```text
$ for f in tests/*.js; do node "$f" >/dev/null 2>&1 || echo "FAIL $f"; done
SWEEP_DONE
$ npm test --prefix tools/lume
1..121
# tests 121
# suites 0
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 10859.599971
$ node tools/lume/lume.js check examples/stat_demo --no-emu
lume check examples/stat_demo

[PASS] bundle   157797 bytes (48 ms)
[PASS] composition 115 playground (39 round + 76 square), 0 problems
[PASS] contract 40 namespaces (98 JS, 266 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (13 ms)
[PASS] composition 115 playground (39 round + 76 square), 0 problems
[PASS] contract 40 namespaces (98 JS, 266 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
```

全量 sweep 无 `FAIL` 行（0 FAIL）。

### 4.3 契约、文档与幂等

```text
$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (98 JS, 266 d.ts, 0 warning(s))
$ node tools/lume/lume.js composition
composition: 0 problem(s) across 115 apps
$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (234 entries)
$ python3 scripts/check_website.py
examples.html gallery up to date (115 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 234 catalog entries, 234 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
$ node tools/playground/build.mjs && sha256sum website/playground/sources/stat_demo.js > /tmp/a && \
  node tools/playground/build.mjs && sha256sum website/playground/sources/stat_demo.js > /tmp/b && diff /tmp/a /tmp/b && echo IDEMPOTENT=OK
IDEMPOTENT=OK
$ git diff --stat -- firmware/ sdkconfig*
$ grep -P '[^\x00-\x7F]' tests/r367_stat.js examples/stat_demo/app.js && echo "NON-ASCII FOUND" || echo "ASCII-ONLY OK"
ASCII-ONLY OK
```

`gen_api_docs.py` 只统计 namespace 里的 `function` 声明，不统计 `interface`/`type`，所以条目按工具实数从 233 → **234**（不是简报估计的 234 → 237）；`website/api.html` 已由生成器重写并通过 `--check`。`git diff --stat -- firmware/ sdkconfig*` 为空，确认零固件改动。额外的设计令牌审计原始输出：`AUDIT apps=115 violations=0 (round=0 square=0) accepted=181 (round=59 square=122)`，无新增 ACCEPTED 例外。

## 5. 无真机 / 无模拟器验收

全部证据来自 host harness、`--no-emu` bundle check、playground 快照与静态契约检查；未跑 `idf.py build`（93% 磁盘），未跑 esp32sim，无物理板验收。CO5300 AMOLED 上 KPI 卡片的 1px `textDim` 描边、12px 圆角、`surface` 底色与 4 色调文字对比度、LVGL flex 下逐列等宽与紧凑 3 列数字块的可读性，以及 CST9220 触控手感均 deferred to board bring-up。组件本身无交互，触控仅涉及调用方 CYCLE/COLS 按钮。

## 6. 中断状态

无中断：所有 §3 验证项均已执行且通过；未 stash 任何已验证工作；未 push（下一轮主控独立复测后推送）。
