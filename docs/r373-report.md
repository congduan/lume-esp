# Lume r373 Report — `lume.ui.shell.Breadcrumb` 面包屑路径导航条（纯 JS runtime + 消费方 app + host harness + 文档，零固件改动）

## 0. 开场基线与工作树状态

开场命令与原始输出（原样）：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
23ce13c5 (HEAD -> main) docs(r372): add r372 report, roadmap result and known-simplifications entry
12	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.4G  93% /
```

基线 `HEAD = 23ce13c5`（r372 收口），与简报一致；`HEAD...origin/main` 为 `12 0`（本地领先 12 个提交，不落后 `origin/main`，无需 `git pull`），跟踪文件干净；根分区 93%（剩余 3.4G）。按简报不跑 `idf.py build`、不跑 esp32sim emu，只跑 Node 校验链。

## 0.5 基线实证（动手前源码核验，原样输出）

```text
$ grep -n "Breadcrumb\|breadcrumb" runtime/shell.js | head
(empty)

$ grep -oE "shell\.[A-Z][A-Za-z]+ =" runtime/shell.js | sort -u | wc -l
48

$ ls -d examples/*/ | wc -l
125
```

补充实证：
- `runtime/types/lume.d.ts` 中仅 L1340 存在一处比喻性注释（`a scroll-linked breadcrumb`），无 `Breadcrumb` 组件或类型声明。
- **主题 9 键**（`runtime/shell.js:9-11`）：`bg/primary/surface/surfaceAlt/text/textDim/accent/danger/success`（**无 `warning`**）。所有颜色（含 `style.background`/`style.backgroundColor`/`style.borderColor` 主题键）在构造期解析为 `#RRGGBB` 字面量。
- **prelude 样式契约**（`firmware/components/lume-engine/prelude/prelude.js:1319-1427`）：确认 `View` 支持 `display:'flex'`、`flexDirection:'row'`、`alignItems:'center'`、`gap`、`width`、`height`、`background`、`borderRadius`、`borderColor`、`scroll:'none'` 与 `onPress`；`Text` 支持 `color`、`fontSize`、`textAlign`、`longMode:'dots'`、`scroll:'none'`。所有 `View` 显式写 `borderRadius`、所有颜色字面量化即可保证 **0 owned effects**。
- **结构性回归（`tests/r351_skeleton.js`）**：扫描 `Skeleton` 至 `shell.StatusBar = StatusBar;` 间源码的 `onPause` 字面量，新增 `Breadcrumb` 源码与注释均避开该字面量（改用 `pause hooks`）。
- **目录守卫与图标实证**：`tests/design_token_audit.js:163-167,466`（120 = 39 round + 81 square，`audited === 120`）与 `tests/ws_echo.js:220,238`（120 apps）；`website/playground/page.js` 中 `'BR'` 图标未被占用（`'BC'` 已由 `bar_chart_demo` 使用）。

## 1. 组件实现（`runtime/shell.js`，零 C / 零 prelude 改动）

- **纯 View + Text 水平路径条**：
  - Root `View`：`display: 'flex'`、`flexDirection: 'row'`、`alignItems: 'center'`、`gap: segmentGap`（默认 `6`，支持 `style.gap` 覆盖）、`background: colors.surface`、`borderRadius: 0`、`scroll: 'none'`，高 `barHeight`（默认 `Math.max(48, fontSize + 16)`，满足 48px 触控红线）。
  - 宽度解析链：`props.width > style.width > declared[parent].width > __lumeScreen.w > 448`（对齐 r361/r371/r372 `bcResolveWidth`）。
  - 每段为 `View` 容器（显式 `borderRadius: 0`、`padding: 0`、`gap: 0`、`scroll: 'none'`）内含单行居中 `Text`（`fontSize` 默认 `14`，`longMode: 'dots'`、`scroll: 'none'`）；相邻段间紧随 `textDim` 分隔符 `Text`（默认 `'/'`，空串/非字符串回落 `'/'`），**最后一段后不画分隔符**。
- **current / disabled / onSelect 契约**：
  - `current` 默认为最后一段（`valid.length - 1`）；显式传入有限数值时按整数钳位到 `[0, valid.length - 1]`。current 段使用 `colors.accent`，注册 **0 个** press handler。
  - `disabled: true` 段使用 `colors.textDim`，注册 **0 个** press handler。
  - 非 current、非 disabled 段仅在 `typeof onSelect === 'function'` 时挂 `onPress` → `onSelect({ label, key, disabled }, index)`（`key` 缺省/空串时默认派生为字符串索引 `String(index)`，不修改调用方入参对象；折叠状态下保留的尾段仍回传其在有效路径中的原始 `index`）。缺省或非函数 `onSelect` 时整条注册 **0 个** press handler。
- **自动折叠与水池宽度收敛**：
  - 段自然宽按 `Math.max(48, Math.ceil(label.length * fontSize * 0.65) + 12)` 估算（单段默认满足 48px 最小触控宽），分隔符宽 `Math.max(10, Math.ceil(sep.length * fontSize * 0.65) + 4)`，`'...'` 段宽 `Math.max(24, Math.ceil(3 * fontSize * 0.65) + 8)`。
  - 当 `collapse !== false` 且完整路径总宽超出可用内宽，且存在可折叠中间段（`1 + keepTail < valid.length`）时，保留首段（索引 `0`）+ 1 个非交互 `textDim` `'...'` 段 + 末尾 `keepTail` 段（默认 `1`，非法/非正数回落 `1`）。
  - 当 `collapse: false` 或折叠后仍超宽时，`bcFitWidths` 按水池算法优先收缩最宽段使全部子节点 + gap 总宽严格不超过容器内宽，配合 `longMode: 'dots'` 避免溢出且尽量保留短段完整显示。
- **坏输入与上限守卫**：
  - `props` 缺省/非对象/数组、或 `items` 非数组/空数组 → 返回合法空 `View`（`width: 0, height: 0, borderRadius: 0, scroll: 'none'`，0 子节点，0 handler，不抛）。
  - `items.length > 12` → 立即抛 `RangeError`（先于坏项过滤，对齐 `Toolbar` `actions.length > 3` 先例）。
  - 非对象 / `label` 非字符串 / `label` 空串的坏 item 静默跳过；全被跳过时返回合法空 `View`。
- **dispose 与零 `onPause` 订阅说明**：
  - `shell.dispose(root)` 置 `disposed = true`，对全部子节点与 `root` 执行 `__lume_dispatchRemove` 并 `lume.removeChild(root)`，卸载全部 press handler 并阻断 dispose 后回调，二次调用幂等（0 新增消息、不抛）。
  - **为何无需新增 `lume.app.onPause` 订阅**：`Breadcrumb` 为纯静态布局快照（0 Canvas、0 timer、0 effect、0 gesture、0 后台异步资源），应用进入 `PAUS` 时无任何活动定时/动画任务需要暂停或释放，因此不新增任何 `onPause` 订阅。
- **类型与文档**：`runtime/types/lume.d.ts` 新增 `BreadcrumbItem`、`BreadcrumbProps`（逐字段 JSDoc）与 `function Breadcrumb`，重生成 `website/api.html`（条目 **239 -> 240**）。

## 2. 消费方示例与目录注册

- `examples/breadcrumb_demo/app.js`（第 **126** 个 examples 目录，第 **121** 个 catalog 条目）：
  - 顶部照抄 `examples/tree_demo/app.js` 的 r230 自适应 shim（含 `__A_style`/`__A_Text` 包装）；
  - 三套路径预设：`DEEP 5`（5 级路径 `Home / Projects / Lume / Shell / Path`，448px 全显、360px 自动折叠为 `Home / ... / Path`）、`DISABLED`（含禁用段 `Locked` 的 `Root / Locked / Docs / Guide`）、`NARROW 360`（超长 5 级路径在 360px 折叠为 `Home / ... / Breadcrumb`），舞台另附 `>` 分隔符的 360px 折叠预览条；
  - `CYCLE` 按钮轮换三套预设，`NARROW` 按钮在 `448 <-> 360` 间切换宽度，点击非 current 非 disabled 段时日志记录 `onSelect` 且屏幕回显 `'sel: <label>'`（初值 `'sel: none'`）；
  - 全部文案纯 ASCII；缺 `shell.Breadcrumb` 时输出并渲染 `'breadcrumb n/a'` 兜底。
- 目录注册与守卫同步：`tools/playground/build.mjs`（121 apps）、`website/playground/page.js`（square，`BR` ASCII 图标）、`website/playground/index.html`（新增 `apps/breadcrumb_demo.js`）；重生成 `website/examples.html`（121 cards）与 `website/playground/{apps,sources}/*`；同步守卫 `tests/design_token_audit.js`（120 = 39+81 → 121 = 39+82，`audited === 121`，0 violations、0 新增 ACCEPTED 例外）与 `tests/ws_echo.js`（120 → 121）。

## 3. 验证（逐条原始输出）

### 3.1 新 harness、回归、设计令牌审计与元数据守卫

```text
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

$ node tests/design_token_audit.js | tail -n 3
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=121 violations=0 (round=0 square=0) accepted=181 (round=59 square=122)

$ node tests/ws_echo.js
PASS stub API existence (8/8 lume.* paths + GOT_IP)
PASS honest defaults (no preset -> _connect -3 / state 0; scoped preset only)
PASS return codes (-1 URL / -1 third / -1 bad data / 0 send / 0 close)
PASS prelude callbacks: open -> async text echo -> binary echo -> close
PASS app full flow (GOT_IP -> connect -> send -> echo -> received)
PASS honest app without preset (no GOT_IP -> no connection attempt)
PASS registration metadata (121 apps / square / ASCII icon / generated artifacts)
PASS ASCII-only UI literals
```

### 3.2 全量 sweep、CLI 单测与 `lume check`

```text
$ fails=0; total=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "SWEEP total=$total fails=$fails"
SWEEP total=196 fails=0

$ npm test --prefix tools/lume
ℹ tests 121
ℹ suites 0
ℹ pass 121
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 10737.771835

$ node tools/lume/lume.js check examples/breadcrumb_demo --no-emu
lume check examples/breadcrumb_demo

[PASS] bundle   189698 bytes (65 ms)
[PASS] composition 121 playground (39 round + 82 square), 0 problems
[PASS] contract 40 namespaces (104 JS, 272 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (20 ms)
[PASS] composition 121 playground (39 round + 82 square), 0 problems
[PASS] contract 40 namespaces (104 JS, 272 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
```

### 3.3 契约、文档、幂等、固件零改动与纯 ASCII 校验

```text
$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (104 JS, 272 d.ts, 0 warning(s))

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 121 apps

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (240 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (121 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 240 catalog entries, 240 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/breadcrumb_demo.js > /tmp/a && \
  node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/breadcrumb_demo.js > /tmp/b && \
  diff /tmp/a /tmp/b && echo IDEMPOTENT=OK && cat /tmp/a
IDEMPOTENT=OK
5a8d50ac6c54f881aff66bef536244a6b5bab332154094797317c1992c33670e  website/playground/sources/breadcrumb_demo.js

$ git diff --stat -- firmware/ sdkconfig*
(empty)

$ grep -P '[^\x00-\x7F]' tests/r373_breadcrumb.js examples/breadcrumb_demo/app.js && echo "NON-ASCII FOUND" || echo "ASCII-ONLY OK"
ASCII-ONLY OK

$ git diff -- runtime/shell.js runtime/types/lume.d.ts | grep '^+' | grep -P '[^\x00-\x7F]' && echo "NON-ASCII FOUND IN SHELL/DTS" || echo "SHELL+DTS ASCII-ONLY OK"
SHELL+DTS ASCII-ONLY OK
```

补充实证：`ls -d examples/*/ | wc -l` = `126`（125 -> 126），`grep -oE "shell\.[A-Z][A-Za-z]+ =" runtime/shell.js | sort -u | wc -l` = `49`（48 -> 49）。

## 4. 无真机 / 无模拟器验收

全部证据来自 host harness、`--no-emu` bundle check、playground 快照与静态契约检查；未跑 `idf.py build`（93% 磁盘），未跑 esp32sim，无物理板验收。CO5300 AMOLED 上水平路径段居中排布、ASCII `'/'` / `'>'` 分隔符与 `'...'` 折叠段视觉间距、窄宽下 `longMode: 'dots'` 截断效果及 CST9220 电容触控在 48px 段槽上的点击手感均 deferred to board bring-up。

## 5. 中断状态

无中断：所有 §3 验证项均已执行且全部通过；未 stash 任何已验证工作；未 push（下一轮主控独立复测后推送）。
