# Lume r374 Report — `lume.ui.shell.Menu` 下拉/上下文菜单组件（纯 JS runtime + 消费方 app + host harness + 文档，零固件改动）

## 0. 开场基线与工作树状态

开场命令与原始输出（原样）：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
0a418f5d (HEAD -> main) docs(r373): add r373 report, roadmap result and known-simplifications entry
18	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.4G  93% /
```

基线 `HEAD = 0a418f5d`（r373 收口），与简报一致；`HEAD...origin/main` 为 `18 0`（本地领先 18 个提交，不落后 `origin/main`，无需 `git pull`），跟踪文件干净；根分区 93%（剩余 3.4G）。按简报不跑 `idf.py build`、不跑 esp32sim emu，只跑 Node 校验链。

## 0.5 基线实证（动手前源码核验，原样输出）

```text
$ grep -n "Menu\|Dropdown" runtime/shell.js | head
(empty)

$ grep -oE "shell\.[A-Z][A-Za-z]+ =" runtime/shell.js | sort -u | wc -l
49

$ ls -d examples/*/ | wc -l
126
```

补充实证：
- **主题 9 键**（`runtime/shell.js:9-11`）：`bg/primary/surface/surfaceAlt/text/textDim/accent/danger/success`（**无 `warning`**）。所有颜色（含 `style.background`/`style.backgroundColor`/`style.borderColor` 主题键）在构造期解析为 `#RRGGBB` 字面量。
- **prelude 样式与 `clip` 实证**（`firmware/components/lume-engine/prelude/prelude.js:1319-1427`）：
  - `View` 支持 `display:'flex'`、`flexDirection:'column'`/`'row'`、`alignItems:'stretch'`/`'center'`、`justifyContent:'space-between'`、`width`（像素或 `'100%'`）、`height`、`background`、`borderRadius`、`borderWidth`、`borderColor`、`padding`/`paddingLeft`/`paddingRight`、`gap`、`scroll:'none'` 与 `onPress`；
  - `Text` 支持 `color`、`fontSize`、`textAlign:'left'|'right'`、`longMode:'dots'`、`scroll:'none'`；
  - **`View` 不支持 `clip` 属性**（`grep -n "clip" firmware/components/lume-engine/prelude/prelude.js` 仅命中 `ATTR_TEXT_LONG_MODE` 的 `'clip'` 选项）。因此 `Menu` 不下发 `clip: true`，改由行内显式像素宽度（`innerWidth = rootWidth - padL - padR - 2 * borderW`，`labelW + hintGap + hintW <= contentW`）配合全部 `Text` 的 `longMode: 'dots'` 与 `hint` 16 字符截断保证不溢出。
- **结构性回归（`tests/r351_skeleton.js`）**：扫描 `Skeleton` 至 `shell.StatusBar = StatusBar;` 间源码的 `onPause` 字面量，新增 `Menu` 源码与注释均避开该字面量（改用 `pause hooks`）。
- **目录守卫与图标实证**：`tests/design_token_audit.js:163-167,466`（121 = 39 round + 82 square，`audited === 121`）与 `tests/ws_echo.js:220,238`（121 apps）；`website/playground/page.js` 中 `'MN'` 图标未被占用。

## 1. 组件实现（`runtime/shell.js`，零 C / 零 prelude 改动）

- **纯 View + Text 垂直菜单面板**：
  - Root `View`：`display: 'flex'`、`flexDirection: 'column'`、`alignItems: 'stretch'`、`background: colors.surface`、`borderRadius: 8`（可被 `style.borderRadius` 覆盖）、`borderWidth: 1`、`borderColor: colors.textDim`、`padding: 0`、`gap: 0`、`scroll: 'none'`，高 `totalHeight = contentHeight + padT + padB + 2 * borderW`。
  - 宽度解析链：`containerWidth = declared[parent].width || __lumeScreen.w || 448`；请求宽优先级 `props.width > style.width > 220`（自然默认宽 220），统一钳位到 `[120, Math.max(120, containerWidth)]`。
  - 可选 `title` 行：当 `typeof p.title === 'string' && p.title.length > 0` 时绘制在顶部，高 `28px`，内含左对齐 `textDim`、`longMode: 'dots'` `Text`（字号 `Math.max(11, fontSize - 2)`，默认 `12px`），注册 **0 个** press handler。
- **行布局、`hint` 与 `dividerBefore`**：
  - 每行固定高 `rowHeight`（默认 `40`，钳位 `[32, 64]`，非法值回落 `40`），`display: 'flex'`、`flexDirection: 'row'`、`alignItems: 'center'`、`justifyContent: 'space-between'`、`borderRadius: 0`、`scroll: 'none'`。
  - 左对齐 `label` `Text`（`fontSize` 默认 `14`，`longMode: 'dots'`）；可选右对齐 `hint` `Text`（`Math.max(11, fontSize - 2)`，默认 `14 - 2 = 12`，`textDim`，`textAlign: 'right'`，`longMode: 'dots'`，超过 16 字符截断为前 13 字符 + `'...'`；**无 hint 或非非空字符串时整块不创建**）。
  - `dividerBefore: true` 时在该行上方绘制 1px `textDim` 分隔 `View`（`width: '100%'`、`height: 1`、`borderRadius: 0`、`scroll: 'none'`、0 press handler）；**若该行是首条有效项则忽略（无前导分隔线）**。
- **highlight / disabled / onSelect 契约**：
  - 行背景：普通 = `colors.surface`，highlight = `colors.surfaceAlt`。文字色：普通 = `colors.text`，highlight = `colors.accent`，disabled = `colors.textDim`。
  - `highlight` 默认 `-1`；非整数或超出 `[0, items.length - 1]` 时无高亮。
  - 仅非 `disabled` 且非 `highlight` 项在 `typeof onSelect === 'function'` 时注册 `onPress` → `onSelect(item, origIndex)`（`origIndex` 为**原始** `items` 下标，跳过坏项后仍保留原序下标；`key` 缺省/空串时默认派生为 `String(origIndex)`；不修改调用方入参对象）。`disabled` 项 0 handler、`highlight` 项 0 handler、缺少/非函数 `onSelect` 时全菜单 0 handler。
- **坏输入与上限守卫**：
  - `props` 缺省/非对象/数组、或 `items` 非数组/空数组 → 返回合法空 `View`（`width: 0, height: 0, borderRadius: 0, scroll: 'none'`，0 子节点，0 handler，不抛）。
  - `items.length > 10` → 立即抛 `RangeError`（先于坏项过滤）。
  - 非对象 / `label` 非字符串 / `label` 空串的坏 item 静默跳过；全被跳过后返回合法空 `View`。
- **dispose 与零 `onPause` 订阅说明**：
  - `shell.dispose(root)` 置 `disposed = true`，对全部子节点与 `root` 执行 `__lume_dispatchRemove` 并 `lume.removeChild(root)`，卸载全部 press handler 并阻断 dispose 后回调，二次调用幂等（0 新增消息、不抛）。
  - **为何无需新增 `lume.app.onPause` 订阅**：`Menu` 为纯静态面板快照（0 Canvas、0 timer、0 effect、0 gesture、0 overlay、0 后台异步资源），应用进入 `PAUS` 时无任何活动定时/动画任务需要暂停或释放，因此不新增任何 `onPause` 订阅。
- **类型与文档**：`runtime/types/lume.d.ts` 新增 `MenuItem`、`MenuProps`（逐字段 JSDoc）与 `function Menu`，重生成 `website/api.html`（条目 **240 -> 241**；`gen_api_docs.py` 仅统计命名空间函数声明）。

## 2. 消费方示例与目录注册

- `examples/menu_demo/app.js`（第 **127** 个 examples 目录，第 **122** 个 catalog 条目）：
  - 顶部照抄 `examples/breadcrumb_demo/app.js` 的 r230 自适应 shim（含 `__A_style`/`__A_Text` 包装）；
  - 两套菜单形态：`FILE`（带 `title: 'FILE'` + 5 项含 `Ctrl+N/O/S/E/Q` 快捷键 hint 及 `Export` 上方 `dividerBefore`、宽 280px、初始 `highlight: 0`）／`CONTEXT`（无 title、3 项含 `Paste` `disabled: true` 与 `Delete` 上方 `dividerBefore`、宽 220px）；`rowHeight: 48`、`fontSize: 14`（满足 `design_token_audit` `>= 48px` 触控与 `>= 12px` 字号红线，0 violations、0 新增 ACCEPTED 例外）；
  - `CYCLE` 切换 `FILE` / `CONTEXT`，`CLEAR` 重置高亮与读数；点击有效项后 `highlight` signal 跟随更新，底部状态栏显示 `'sel: <label>'`，同时 `console.log('MENU ' + label)`（并兼容 `lume.log`）；
  - 全部文案纯 ASCII；缺 `shell.Menu` 时输出并渲染 `'menu n/a'` 兜底。
- 目录注册与守卫同步：`tools/playground/build.mjs`（122 apps）、`website/playground/page.js`（square，`MN` ASCII 图标）、`website/playground/index.html`（新增 `apps/menu_demo.js`）；重生成 `website/examples.html`（122 cards）与 `website/playground/{apps,sources}/*`；同步守卫 `tests/design_token_audit.js`（121 = 39+82 → 122 = 39+83，`audited === 122`，0 violations、0 新增 ACCEPTED 例外）与 `tests/ws_echo.js`（121 → 122）。

## 3. 验证（逐条原始输出）

### 3.1 新 harness、回归、设计令牌审计与元数据守卫

```text
$ node tests/r374_menu.js
PASS r374_menu 1 exports shell.Menu with View root, 0 Canvas, 0 timers, 0 effects and 0 extra onPause
PASS r374_menu 2 lays out flexDirection:column, alignItems:stretch, surface bg, borderRadius:8, 1px textDim border and defaults
PASS r374_menu 3 resolves width via props.width > style.width > default 220 clamped to [120, containerWidth]
PASS r374_menu 4 clamps rowHeight to [32, 64] and computes hint fontSize = max(11, fontSize - 2)
PASS r374_menu 5 renders optional 28px non-interactive textDim title row above items and omits when empty
PASS r374_menu 6 renders right-aligned hint Text when provided and creates no hint node when omitted
PASS r374_menu 7 truncates hint beyond 16 chars with dots while keeping <=16 verbatim and input unmutated
PASS r374_menu 8 draws 1px textDim dividerBefore above non-first items and ignores it on first valid item
PASS r374_menu 9 renders highlighted row with surfaceAlt + accent and 0 press handler, ignoring out-of-range
PASS r374_menu 10 renders disabled items in textDim with 0 press handler
PASS r374_menu 11 onSelect preserves original items index after skipping bad items and attaches 0 handlers without onSelect
PASS r374_menu 12 accepts 10 items and throws RangeError when items.length > 10
PASS r374_menu 13 returns legal empty View on missing/bad props or empty/all-bad items without throwing
PASS r374_menu 14 honors custom theme palette and literalizes style colors with 0 owned effects
PASS r374_menu 15 sets scroll:none, explicit borderRadius on all Views, longMode:dots on Texts and preserves column layout
PASS r374_menu 16 shell.dispose(root) removes full subtree, blocks post-dispose presses and is idempotent
PASS r374_menu 17 menu_demo selects items with highlight/log, cycles FILE<->CONTEXT, blocks disabled Paste and clears
PASS r374_menu 18 menu_demo renders and logs menu n/a without throwing when shell.Menu is absent
PASS r374_menu 18/18 cases

$ node tests/r373_breadcrumb.js
PASS r373_breadcrumb 1 exports shell.Breadcrumb with View root, 0 Canvas, 0 timers, 0 effects and 0 extra onPause
PASS r373_breadcrumb 2 lays out flexDirection:row, alignItems:center, gap:6, fontSize:14 and no trailing separator
PASS r373_breadcrumb 3 defaults current to last segment in accent with 0 press handler and handles single item
PASS r373_breadcrumb 4 honors explicit current index in accent with 0 press handler and clamps out-of-range
PASS r373_breadcrumb 5 invokes onSelect(item, index) with explicit or index-derived key without mutating items
PASS r373_breadcrumb 6 renders disabled segments in textDim with 0 handlers and attaches 0 handlers without onSelect
PASS r373_breadcrumb 7 honors custom separator and fontSize and falls back on empty/invalid values
PASS r373_breadcrumb 8 resolves width via props.width > style.width > declared[parent].width > __lumeScreen.w > 448
PASS r373_breadcrumb 9 collapses overflowing trail into first + non-interactive ellipsis + keepTail and preserves original index
PASS r373_breadcrumb 10 collapse:false renders every segment without ellipsis and clamps total width to rootWidth
PASS r373_breadcrumb 11 handles keepTail edge cases: oversized keepTail, 2-item trail and invalid keepTail fallback
PASS r373_breadcrumb 12 accepts 12 items and throws RangeError when items.length > 12
PASS r373_breadcrumb 13 returns legal empty View on missing/bad props or empty/all-bad items and skips malformed entries
PASS r373_breadcrumb 14 honors custom theme palette and literalizes style background/borderColor with 0 owned effects
PASS r373_breadcrumb 15 sets scroll:none, explicit borderRadius on all Views, longMode:dots on Texts and preserves row layout
PASS r373_breadcrumb 16 shell.dispose(root) removes full subtree, blocks post-dispose presses and is idempotent
PASS r373_breadcrumb 17 breadcrumb_demo selects segments, toggles NARROW 448<->360 collapse and cycles 3 presets
PASS r373_breadcrumb 18 breadcrumb_demo renders and logs breadcrumb n/a without throwing when shell.Breadcrumb is absent
PASS r373_breadcrumb 18/18 cases

$ node tests/r372_tree.js
PASS r372_tree 1 exports shell.Tree with View root, 0 Canvas, 0 timers, 0 effects and 0 extra onPause
PASS r372_tree 2 omitting expanded renders only root layer with default 40px rows, 16px indent and 15px font
PASS r372_tree 3 expands nodes in DFS pre-order matching explicit keys and dot-separated path keys
PASS r372_tree 4 enforces exact row y/width/height and deep-indent chevron/label x/width across 4 depths
PASS r372_tree 5 leaf rows render no chevron and register 0 press handlers
PASS r372_tree 6 expandable rows call onToggle(key, !expanded) without mutating expanded array
PASS r372_tree 7 missing or non-function onToggle attaches 0 press handlers
PASS r372_tree 8 honors custom chevronCollapsed/chevronExpanded glyphs and falls back on empty/non-string
PASS r372_tree 9 maps row tones, renders detail in textDim with max(11, fontSize-2) and longMode:dots
PASS r372_tree 10 honors custom theme palette and literalizes style colors with 0 owned effects
PASS r372_tree 11 resolves width via props.width > style.width > declared[parent].width > __lumeScreen.w > 448
PASS r372_tree 12 maxRows caps data rows and appends non-interactive textDim ellipsis row outside maxRows
PASS r372_tree 13 missing/non-object props and empty/bad items return legal empty View without throwing
PASS r372_tree 14 skips bad items and their subtrees, falls back non-positive metrics and guards cyclic items
PASS r372_tree 15 sets scroll:none, explicit borderRadius on all Views, longMode:dots on Texts and honors parent/style
PASS r372_tree 16 shell.dispose(root) removes full subtree, blocks post-dispose presses and is idempotent
PASS r372_tree 17 tree_demo toggles rows with status/log, EXPAND expands/collapses all and WIDE toggles 448/360
PASS r372_tree 18 tree_demo renders and logs tree n/a without throwing when shell.Tree is absent
PASS r372_tree 18/18 cases

$ node tests/r371_toolbar.js
PASS r371_toolbar 1 exports shell.Toolbar with View root, 0 Canvas, 0 timers, 0 effects and 0 extra onPause
PASS r371_toolbar 2 default {} renders headerless bar with width=screen.w, height=57 (56+1 divider), 0 texts and 0 handlers
PASS r371_toolbar 3 resolves width via props.width > style.width > declared[parent].width > __lumeScreen.w > 448
PASS r371_toolbar 4 aligns leading, titleCol and RTL actions flush with zero overlap and x + width <= rootWidth
PASS r371_toolbar 5 renders title (18px text) and subtitle (12px textDim below title), align=center keeps subtitle left, longMode=dots
PASS r371_toolbar 6 renders optional bottom status line with captionFontSize + textDim after subtitle and omits when empty
PASS r371_toolbar 7 honors explicit height (divider +1 outside height) and custom titleFontSize / captionFontSize
PASS r371_toolbar 8 divider:false omits bottom 1px divider and keeps rootHeight === barHeight
PASS r371_toolbar 9 maps action tones to theme hex, dims disabled actions and honors custom theme
PASS r371_toolbar 10 dispatches onAction(id || label) for leading/trailing actions and blocks disabled slots
PASS r371_toolbar 11 missing or non-function onAction attaches 0 press handlers
PASS r371_toolbar 12 throws RangeError when actions.length > 3 and treats non-array actions as empty
PASS r371_toolbar 13 skips malformed actions without throwing and keeps valid slots flush
PASS r371_toolbar 14 skips malformed leading silently and ignores extra leading entries beyond the first
PASS r371_toolbar 15 missing or non-object props returns legal empty View without throwing
PASS r371_toolbar 16 sets scroll:none, explicit borderRadius, literalizes theme style keys (0 effects) and honors parent/style
PASS r371_toolbar 17 shell.dispose(root) removes full subtree, blocks post-dispose presses and is idempotent
PASS r371_toolbar 18 toolbar_demo cycles INBOX/DETAIL/SELECT, logs/renders ACTION + last:, blocks disabled ARCH and handles fallback
PASS r371_toolbar 18/18 cases

$ node tests/r370_rating.js
PASS r370_rating 1 exports shell.Rating with View root, 0 Canvas, 0 timers, 0 effects and 0 extra onPause
PASS r370_rating 2 default {} renders 5 dim 24x24 stars with gap 6, width 144, fontSize 19 and 0 handlers
PASS r370_rating 3 aligns every star slot at x = k * (size + gap) with natural width = size*max + gap*(max-1)
PASS r370_rating 4 fills full, half (>=0.5 midpoint between textDim and tone), and dim stars with value clamping
PASS r370_rating 5 resolves accent/success/danger tones, falls back invalid tone to accent and honours custom theme
PASS r370_rating 6 resolves width with precedence props.width > style.width > natural width
PASS r370_rating 7 accepts boundary max 1..10 and size 12..48 cleanly
PASS r370_rating 8 throws RangeError on invalid max (outside integer 1..10) and size (outside 12..48)
PASS r370_rating 9 missing or non-object props returns legal empty View without throwing
PASS r370_rating 10 interactive mode wires onPress per star and calls onRate with 1-based index 1..max
PASS r370_rating 11 read-only mode and missing/non-function onRate attach zero press handlers
PASS r370_rating 12 sets scroll:none and explicit borderRadius on all Views, literalizes theme style keys with 0 effects
PASS r370_rating 13 mounts under parent and applies style overrides while keeping explicit width precedence
PASS r370_rating 14 shell.dispose(root) removes subtree, blocks post-dispose presses and is idempotent
PASS r370_rating 15 rating_demo cycles PRODUCT/SERVICE/SCORE, rates interactively, toggles SIZE 20/32 and TONE
PASS r370_rating 16 rating_demo renders and logs rating n/a when shell.Rating is absent
PASS r370_rating 16/16 cases

$ node tests/design_token_audit.js | tail -n 2
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=122 violations=0 (round=0 square=0) accepted=181 (round=59 square=122)

$ node tests/ws_echo.js
PASS stub API existence (8/8 lume.* paths + GOT_IP)
PASS honest defaults (no preset -> _connect -3 / state 0; scoped preset only)
PASS return codes (-1 URL / -1 third / -1 bad data / 0 send / 0 close)
PASS prelude callbacks: open -> async text echo -> binary echo -> close
PASS app full flow (GOT_IP -> connect -> send -> echo -> received)
PASS honest app without preset (no GOT_IP -> no connection attempt)
PASS registration metadata (122 apps / square / ASCII icon / generated artifacts)
PASS ASCII-only UI literals
```

### 3.2 全量 sweep、CLI 单测与 `lume check`

```text
$ fails=0; total=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "SWEEP total=$total fails=$fails"
SWEEP total=197 fails=0

$ npm test --prefix tools/lume
# tests 121
# suites 0
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 14148.926121

$ node tools/lume/lume.js check examples/menu_demo --no-emu
lume check examples/menu_demo

[PASS] bundle   195074 bytes (145 ms)
[PASS] composition 122 playground (39 round + 83 square), 0 problems
[PASS] contract 40 namespaces (105 JS, 273 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (38 ms)
[PASS] composition 122 playground (39 round + 83 square), 0 problems
[PASS] contract 40 namespaces (105 JS, 273 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
```

### 3.3 契约、文档、幂等、固件零改动与纯 ASCII 校验

```text
$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (105 JS, 273 d.ts, 0 warning(s))

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 122 apps

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (241 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (122 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 241 catalog entries, 241 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/menu_demo.js > /tmp/a && \
  node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/menu_demo.js > /tmp/b && \
  diff /tmp/a /tmp/b && echo IDEMPOTENT=OK && cat /tmp/a
IDEMPOTENT=OK
31cfabbcbb4e73ad44e8efb6072cd55df1c7d36a3fcffcfc9a382cc84108b39c  website/playground/sources/menu_demo.js

$ git diff --stat -- firmware/ sdkconfig*
(empty)

$ grep -P '[^\x00-\x7F]' tests/r374_menu.js examples/menu_demo/app.js && echo "NON-ASCII FOUND" || echo "ASCII-ONLY OK"
ASCII-ONLY OK

$ git diff -- runtime/shell.js runtime/types/lume.d.ts | grep '^+' | grep -P '[^\x00-\x7F]' && echo "NON-ASCII FOUND IN SHELL/DTS" || echo "SHELL+DTS ASCII-ONLY OK"
SHELL+DTS ASCII-ONLY OK
```

补充实证：`ls -d examples/*/ | wc -l` = `127`（126 -> 127），`grep -oE "shell\.[A-Z][A-Za-z]+ =" runtime/shell.js | sort -u | wc -l` = `50`（49 -> 50）。

## 4. 无真机 / 无模拟器验收

全部证据来自 host harness、`--no-emu` bundle check、playground 快照与静态契约检查；未跑 `idf.py build`（93% 磁盘），未跑 esp32sim，无物理板验收。CO5300 AMOLED 上 1px `textDim` 描边与 `borderRadius: 8` 贴合度、highlight 行 `surfaceAlt` 背景与圆角裁切（`View` 无 `clip` 属性）、1px `dividerBefore` 视觉清晰度、右对齐 `hint` 截断效果及默认 40px / demo 48px 行高在 CST9220 电容触控上的点击手感均 deferred to board bring-up。

## 5. 中断状态

无中断：所有 §3 验证项均已执行且全部通过；未 stash 任何已验证工作；未 push（下一轮主控独立复测后推送）。
