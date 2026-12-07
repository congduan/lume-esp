# Lume r368 Report — `lume.ui.shell.Pagination` 分页控件（纯 JS runtime + 消费方 app + host harness + 文档，零固件改动）

## 0. 开场基线与工作树状态

开场命令与原始输出（原样）：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
a6933b10 (HEAD -> main, origin/main) docs(r367): add r367 report, roadmap result and known-simplifications entry
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.4G  93% /
```

基线 `HEAD = a6933b10`（r367 收口），与简报一致。`HEAD...origin/main` 为 `0 0`：本地与 `origin/main` 同步，无前进、无需 `git pull`，跟踪文件干净；根分区 93%（剩余 3.4G）。按简报不跑 `idf.py build`、不跑 esp32sim emu，只跑 Node 校验链。

## 1. 动手前实证（源码是唯一真相）

### 1.1 无重复实现

```text
$ grep -n "function Pagination\|shell.Pagination\|function Pager\b" runtime/shell.js runtime/types/lume.d.ts || echo "(no matches)"
(no matches)
```

`runtime/shell.js` 与 `runtime/types/lume.d.ts` 均无 `Pagination` / `Pager` 实现或声明。

### 1.2 主题键、press 通道与零 effect 约束

- 主题颜色键实证（`runtime/shell.js:9-11`）：9 键 `bg/primary/surface/surfaceAlt/text/textDim/accent/danger/success`，**无 `warning`**。`Pagination` 仅使用 `bg/surface/text/textDim/accent` 五键，构造期解析为 `#RRGGBB` 字面量。
- Press 通道实证（`firmware/components/lume-engine/prelude/prelude.js:1447-1459`）：`View({ onPress })` 直接写入 `__pressHandlers[id]` 并调用 `lume.setPressEvent(id)`，**不分配任何 effect、timer 或 gesture**；`__lume_dispatchRemove(id)` 调用 `__dispose(id)` 清理 `__pressHandlers[id]`（`prelude.js:2013-2016`）。
- 零 effect 实证（`prelude.js:1406-1427`）：所有 `View` 均显式传 `borderRadius`，所有颜色均为 `#RRGGBB` 字面量，避免触发主题半径 / 命名颜色 owned effect。
- 对比墨色规则对齐 r360 `EmptyState`（`runtime/shell.js:5292-5296`）与 r366 `Calendar`（`runtime/shell.js:5878-5882`）：BT.601 亮度 `lum = (R*299 + G*587 + B*114) / 1000`，`lum >= 128` 取 `colors.bg`，否则取 `colors.text`。
- 宽度解析链对齐 r361 `Table` / r366 `Calendar` / r367 `Stat`：`props.width > style.width > declared[parent].width > __lumeScreen.w > 448`。
- `ATTR_X` 实证（`prelude.js:228`）：`ATTR_X = 18`、`ATTR_Y = 19`，用于 harness 逐槽位断言 `style.x` 首尾对齐无溢出。

### 1.3 点击当前活动页的行为选型

点击已激活的当前页（`slot.page === currentPage`）**不触发 `onPageChange`**（不挂 `onPress` 回调）。理由：页码未发生变化，避免调用方（如 `pagination_demo` 的 `dispose + remount` 刷新流）做无意义的节点重建，与常见受控分页组件语义一致；harness case 10 显式断言点击活动页不会触发回调。

## 2. 组件实现（`runtime/shell.js`，零 C / 零 prelude 改动）

- `Pagination(props)`：返回 `View` root（`flexDirection: 'row'`、`alignItems: 'center'`、`gap: 0`、`padding: 0`、`scroll: 'none'`）。所有槽位均为纯 `View` + 单 `Text` 子节点，零 `Canvas`、零 timer、零 effect、零 gesture、零新增 `lume.app.onPause` 订阅。
- **窗口折叠纯函数 `paginationWindow(pageCount, page, maxButtons, showEdges)`**（通过 `Object.defineProperty(shell, 'paginationWindow', { value: paginationWindow, enumerable: false })` 导出为不可枚举内部锚点，不进入公开契约）：
  - `pageCount <= maxButtons`：返回 `[0, 1, ..., pageCount - 1]`；
  - `showEdges === false`：以 `page` 为中心夹紧到 `[0, pageCount - maxButtons]` 的连续 `maxButtons` 窗口，无省略号；
  - `showEdges === true`：固定首页 `0` 与尾页 `last = pageCount - 1`，内窗长度 `inner = maxButtons - 2`，以 `page` 居中后夹紧到 `[1, last - 1]`；`winStart > 1` 插入左 `'...'`，`winEnd < last - 1` 插入右 `'...'`。数学保证严格递增、首项 0、末项 `pageCount - 1`、恒含 `page`、恰好 `maxButtons` 个页码项且不出现相邻省略号。
- **视觉与交互**：
  - 页码按钮显示 1-based 标签 `String(idx + 1)`，点击非活动页触发 `onPageChange(idx)`（0-based）；活动页底色 `accent`（支持 `props.accent` 覆写），墨色经亮度对比计算；非活动页底色 `surface`、墨色 `text`；
  - 省略号为单个无 `onPress`、无底色的 `View` + `Text('...')`（`textDim`）；
  - 前/后箭头 `<` / `>`（`arrows` 默认 `true`）：`page === 0` 时 `<` 墨色 `textDim` 且不挂 `onPress`；`page === pageCount - 1` 时 `>` 同理；可用时分别触发 `onPageChange(page - 1)` / `onPageChange(page + 1)`。
- **显式 `pages` 与校验兜底**：
  - `props` 缺省/非对象/数组 → 单页合法 View（不抛）；`pageCount` 非正整数 → `RangeError`；`page` 越界/非有限数 → clamp 到 `[0, pageCount - 1]`；`onPageChange` 非函数 → 忽略；`maxButtons` clamp 到 `3..9`（非有限数回落 `5`）；`height` / `fontSize` 非正数回落 `36` / `15`；`pages` 为数组时过滤非整数、越界与重复项并覆写默认窗口，非数组时回落默认窗口。
- **均分宽度与 `style.x`**：`baseW = Math.floor(totalWidth / slotCount)`，末槽吃余数 `totalWidth - baseW * (slotCount - 1)`，每槽写显式 `x` / `width`，首槽 `x = 0`，相邻无缝拼接，末槽右缘严格等于 `totalWidth`。
- **清理与为何无需新增 `onPause` 订阅**：`cleanups[root]` 遍历全部 `childNodes` 调用 `__lume_dispatchRemove`（清除 `__pressHandlers`），再对 `root` 调用 `__lume_dispatchRemove` 与 `lume.removeChild(root)`，`disposed` 标志既保证幂等也阻断残余回调。组件本身不持有 timer、gesture、effect 或后台订阅，应用暂停时没有任何需要挂起或释放的异步资源，因此**无需新增 `lume.app.onPause` 订阅**。
- **类型与文档**：`runtime/types/lume.d.ts` 新增 `PaginationProps`（逐字段 JSDoc，对齐 `Stat`/`Calendar` 先例含可选 `parent`/`style`）与 `function Pagination`，重生成 `website/api.html`（entries **234 -> 235**）。

## 3. 消费方示例与目录注册

- `examples/pagination_demo/app.js`（第 121 个 examples 目录，第 116 个 catalog 条目）：逐字复刻 `examples/stat_demo/app.js` 前 98 行 r230 自适应 shim（`diff <(sed -n '1,98p' examples/stat_demo/app.js) <(sed -n '1,98p' examples/pagination_demo/app.js)` 零差异）；演示 `3` / `12` / `50` 三种页数规模（`CYCLE` 轮换），中央大字回显 `PAGE k / n`，`SIZE` 在 `maxButtons` `5` / `7` 间切换以展示省略号折叠差异；纯 ASCII；缺 `shell.Pagination` 时输出并渲染 `'pagination n/a'`。
- 示例在 `Pagination` 中传 `height: 48`（在首屏 3 页 5 槽 / 400px 宽下每槽 80x48），满足 `DESIGN-TOKENS.md` 的 `>=48x48` 触控热区红线，因此 `tests/design_token_audit.js` 以 **0 violations、0 新增 ACCEPTED 例外**直接通过。
- 注册：`tools/playground/build.mjs`（116 apps）、`website/playground/page.js`（square，`PG` ASCII icon）、`website/playground/index.html`（bundle script）；重生成 `website/examples.html`（116 cards）与 `website/playground/{apps,sources}/*`；计数守卫同步：`tests/design_token_audit.js`（115 = 39+76 → 116 = 39+77，`audited === 116`）、`tests/ws_echo.js`（115 → 116，两处）。

## 4. 验证（逐条原始输出）

### 4.1 新增 harness、回归与设计令牌审计

```text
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

$ node tests/design_token_audit.js  # tail
PASS catalog has 116 apps (39 round + 77 square)
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=116 violations=0 (round=0 square=0) accepted=181 (round=59 square=122)
```

### 4.2 全量 sweep、CLI 单测与 check

```text
$ for f in tests/*.js; do node "$f" >/dev/null 2>&1 || echo "FAIL $f"; done && echo "SWEEP_DONE"
SWEEP_DONE

$ npm test --prefix tools/lume
ℹ tests 121
ℹ suites 0
ℹ pass 121
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 14456.220938

$ node tools/lume/lume.js check examples/pagination_demo --no-emu
lume check examples/pagination_demo

[PASS] bundle   162160 bytes (60 ms)
[PASS] composition 116 playground (39 round + 77 square), 0 problems
[PASS] contract 40 namespaces (99 JS, 267 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (23 ms)
[PASS] composition 116 playground (39 round + 77 square), 0 problems
[PASS] contract 40 namespaces (99 JS, 267 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
```

全量 sweep 零 `FAIL`（0 FAIL）。

### 4.3 契约、文档、幂等与纯 ASCII 校验

```text
$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (99 JS, 267 d.ts, 0 warning(s))

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 116 apps

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (235 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (116 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 235 catalog entries, 235 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/pagination_demo.js > /tmp/a && \
  node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/pagination_demo.js > /tmp/b && \
  diff /tmp/a /tmp/b && echo IDEMPOTENT=OK
IDEMPOTENT=OK

$ git diff --stat -- firmware/ sdkconfig*
(empty)

$ grep -P '[^\x00-\x7F]' tests/r368_pagination.js examples/pagination_demo/app.js && echo "NON-ASCII FOUND" || echo "ASCII-ONLY OK"
ASCII-ONLY OK
```

补充实证：`ls -d examples/*/ | wc -l` = `121`（120 -> 121），`runtime/shell.js` 新增行 0 非 ASCII，r230 shim 与 `examples/stat_demo/app.js` 前 98 行 `diff` 完全一致。

## 5. 无真机 / 无模拟器验收

全部证据来自 host harness、`--no-emu` bundle check、playground 快照与静态契约检查；未跑 `idf.py build`（93% 磁盘），未跑 esp32sim，无物理板验收。CO5300 AMOLED 上分页按钮的圆角 pill、活动页对比度墨色、12/50 页宽屏下 9~11 槽位的窄按钮视觉密度与 CST9220 触控误触手感、LVGL flex 容器下显式 `x`/`width` 的真机像素对齐均 deferred to board bring-up。

## 6. 中断状态

无中断：所有 §3 验证项均已执行且通过；未 stash 任何已验证工作；未 push（下一轮主控独立复测后推送）。
