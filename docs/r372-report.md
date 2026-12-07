# Lume r372 Report — `lume.ui.shell.Tree` 层级树（纯 JS runtime + 消费方 app + host harness + 文档，零固件改动）

## 0. 开场基线与工作树状态

开场命令与原始输出（原样）：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
1196f882 (HEAD -> main) docs(r371): add r371 report, roadmap result and known-simplifications entry
6	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.4G  93% /
```

基线 `HEAD = 1196f882`（r371 收口），与简报一致；`HEAD...origin/main` 为 `6 0`（本地领先 r371 6 个提交，不落后 `origin/main`，无需 `git pull`），跟踪文件干净；根分区 93%（剩余 3.4G）。按简报不跑 `idf.py build`、不跑 esp32sim emu，只跑 Node 校验链。

## 1. 动手前实证（源码是唯一真相）

### 1.1 无重复实现与现有导出计数

```text
$ grep -n "function Tree\|shell.Tree" runtime/shell.js runtime/types/lume.d.ts || true
(empty)

$ grep -n "shell\.[A-Z][A-Za-z]* = " runtime/shell.js | wc -l
47
```

动手前 `runtime/shell.js` 与 `runtime/types/lume.d.ts` 均无 `Tree` 实现或声明，现有大写组件导出共 47 个（本次新增后为 48 个）。

### 1.2 主题色、样式属性与既有守卫实证

- **主题 9 键**（`runtime/shell.js:7774-7795`）：`bg/primary/surface/surfaceAlt/text/textDim/accent/danger/success`（**无 `warning`**）。行 `tone` 接受 `'text' | 'textDim' | 'accent' | 'danger' | 'success'`，非法值回落 `'text'`；全部颜色（含 `style.background` / `style.borderColor` 主题键）在构造期解析为 `#RRGGBB` 字面量。
- **prelude 样式与事件契约**（`firmware/components/lume-engine/prelude/prelude.js:223-243, 1323-1451, 1967-2013`）：确认 `View` 支持 `x`/`y`/`width`/`height`/`background`/`borderRadius`/`borderColor`/`scroll: 'none'` 与 `onPress`（注册于 `__pressHandlers[id]` 并由 `__lume_dispatchRemove(id)` 清理）；`Text` 支持 `color`/`fontSize`/`textAlign`/`longMode: 'dots'`/`scroll: 'none'`。
- **宽度解析链**（`runtime/shell.js:7802-7819` `toolbarResolveWidth` 先例）：严格按 `props.width > style.width > declared[parent].width > __lumeScreen.w > 448` 解析。
- **结构性回归（`tests/r351_skeleton.js:417-421`）**：该守卫扫描 `function Skeleton(p)` 到 `shell.StatusBar = StatusBar;` 间源码是否含 `onPause` 字面量；新增 `Tree` 源码与注释均避开该字面量（改用 `pause hooks`）。
- **目录守卫位置**：`grep -rn "119" tests/ | grep -i "catalog\|apps\|audited"` 实证命中 `tests/design_token_audit.js:163,166,167,466` 与 `tests/ws_echo.js:220,238`，图标 `'TE'` 在 `website/playground/page.js` 未被占用。

## 2. 组件实现（`runtime/shell.js`，零 C / 零 prelude 改动）

- **展平与受控展开模型**：
  - 深度优先前序遍历 `items`；节点若缺 `key` 或 `key` 为空串，自动派生点分路径键（`'0'`、`'0.1'`、`'0.1.2'`）。
  - 仅当 `expanded` 数组包含节点 `key` 或其路径键 `pathKey` 时展开子树；`expanded` 缺省或非数组时默认全折叠（仅渲染根层）。
  - 受控组件：内部不维护展开状态，也不修改调用方传入的 `expanded` 数组；带自引用循环的 `children` 经祖先集合与最大深度 32 保护防止死循环。
- **几何布局**：
  - 每行均为绝对定位 `View`：`x = 0`、`y = index * rowHeight`（默认 `40`）、`width = rootWidth`、`height = rowHeight`。
  - 可展开行（含至少一个合法子节点）在 `x = depth * indent`（默认 `16`）、宽 `indent` 绘制居中 ASCII chevron `Text`（默认折叠 `'+'` 用 `textDim`，展开 `'-'` 用 `accent`）；无子节点或 `children` 非数组/全坏项的叶子行不画 chevron，且**注册 0 个 `onPress` handler**。
  - `label` 槽固定在 `x = depth * indent + indent`、宽 `Math.max(0, rootWidth - (depth * indent + indent))`：`detail` 缺省时直接由单行 `Text`（`fontSize` 默认 `15`、`tone` 默认 `'text'`、`longMode: 'dots'`）占据该槽；`detail` 非空时以同名几何 `labelSlot` `View` 容纳左侧 `label` 与右侧 `detail`（`textDim`、`Math.max(11, fontSize - 2)`、`longMode: 'dots'`），保证不重叠、不溢出。
- **交互与零处理器保证**：
  - 可展开行且 `typeof onToggle === 'function'` 时，行 `View` 挂 `onPress` 调用 `onToggle(key, !isExpanded)`；`onToggle` 缺失或非函数时，整棵树挂 **0 个** `onPress` handler。
- **`maxRows` 截断口径（明确定义并由 harness 断言）**：
  - `maxRows` 为正数时（按 `Math.floor` 取整），若展平后的数据行数 `flat.length > maxRows`，则渲染前 `maxRows` 条数据行（索引 `0 .. maxRows - 1`），并在索引 `maxRows`（`y = maxRows * rowHeight`）处**额外追加 1 行**非交互 `'...'` 行（`textDim`，不挂 `onPress`），即 `'...'` **不计入** `maxRows` 配额，总行数为 `maxRows + 1`、根高 `(maxRows + 1) * rowHeight`（这样即使 `maxRows === 1` 也保留 1 条数据行 + 1 行 `'...'`，且与 `Toolbar` 底部分割线外置口径一致）。
  - 当 `flat.length <= maxRows` 或 `maxRows <= 0` / 非有限正数时，不截断、不追加 `'...'`。
- **坏输入兜底**：
  - `props` 缺省/非对象/数组，或 `items` 非数组/空数组/全坏项 → 返回合法空 `View`（`width: 0, height: 0, borderRadius: 0, scroll: 'none'`，0 子节点，0 handler，不抛，可幂等 `dispose`）。
  - 数组中非对象或 `label` 非字符串/空串的坏 item 连同其子树静默跳过；非正数/非有限 `indent`/`rowHeight`/`fontSize` 回落默认 `16`/`40`/`15`。
- **dispose 与零 `onPause` 订阅说明**：
  - `shell.dispose(root)` 置 `disposed = true`，对全部子节点与 `root` 执行 `__lume_dispatchRemove` 并 `lume.removeChild(root)`，卸载所有 press handler 并阻断 dispose 后回调，二次调用幂等（0 新增消息、不抛）。
  - **为何无需新增 `lume.app.onPause` 订阅**：`Tree` 为纯静态受控快照（0 Canvas、0 timer、0 effect、0 gesture、0 后台异步资源），应用进入 `PAUS` 时无活动后台任务需要暂停或释放，因此不新增任何 `onPause` 订阅。
- **类型与文档**：`runtime/types/lume.d.ts` 声明 `TreeItem`、`TreeProps`（逐字段 JSDoc，含可选 `parent`/`style`）与 `function Tree`，重生成 `website/api.html`（条目 **238 -> 239**）。

## 3. 消费方示例与目录注册

- `examples/tree_demo/app.js`（第 **125** 个 examples 目录，第 **120** 个 catalog 条目）：
  - 顶部照抄 `examples/toolbar_demo/app.js` 的 r230 自适应 shim（含 `__A_style`/`__A_Text` 包装）；
  - 演示 3 层、共 **13 个节点** 的文件浏览器树（`src/` 下 `runtime/`、`components/`、`main.js`，加 `docs/`、`package.json`），首屏展开 `['src', 'src/runtime']` 同步呈现 3 层缩进、`+`/`-` 双态 chevron、叶子行、`detail` 与 `maxRows: 5` 省略行；
  - 受控信号驱动 `effect` 重建：`EXPAND` 按钮在全部展开（4 个目录）与全部折叠（`[]`）之间切换；`WIDE` 按钮在 `width: 448` 与 `width: 360` 之间切换展示深层缩进与截断；
  - 点击任意可展开行调用 `lume.log('onToggle ...')` 并同步回显状态栏 `'toggle: <key>'`（初值 `'toggle: none'`）；
  - 演示页传 `rowHeight: 48`（满足 `>=48x48` 触控红线，`EXPAND`/`WIDE` 按钮为 `218x48`，字号 `>=13px`），全部文案纯 ASCII；缺 `shell.Tree` 时输出并渲染 `'tree n/a'` 兜底。
- 目录注册与守卫同步：`tools/playground/build.mjs`（120 apps）、`website/playground/page.js`（square，`TE` ASCII 图标）、`website/playground/index.html`（新增 `apps/tree_demo.js`）；重生成 `website/examples.html`（120 cards）与 `website/playground/{apps,sources}/*`；同步守卫 `tests/design_token_audit.js`（119 = 39+80 → 120 = 39+81，`audited === 120`，0 violations、0 新增 ACCEPTED 例外）与 `tests/ws_echo.js`（119 → 120）。

## 4. 验证（逐条原始输出）

### 4.1 新 harness、回归、设计令牌审计与元数据守卫

```text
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

$ node tests/design_token_audit.js | grep -E "^(PASS|FAIL|AUDIT)"
PASS catalog has 120 apps (39 round + 81 square)
PASS self-check catches all 4 violation types and passes compliant fixture
PASS audited every catalog app via real prelude
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=120 violations=0 (round=0 square=0) accepted=181 (round=59 square=122)

$ node tests/ws_echo.js
PASS stub API existence (8/8 lume.* paths + GOT_IP)
PASS honest defaults (no preset -> _connect -3 / state 0; scoped preset only)
PASS return codes (-1 URL / -1 third / -1 bad data / 0 send / 0 close)
PASS prelude callbacks: open -> async text echo -> binary echo -> close
PASS app full flow (GOT_IP -> connect -> send -> echo -> received)
PASS honest app without preset (no GOT_IP -> no connection attempt)
PASS registration metadata (120 apps / square / ASCII icon / generated artifacts)
PASS ASCII-only UI literals
```

### 4.2 全量 sweep、CLI 单测与 `lume check`

```text
$ for f in tests/*.js; do timeout 90 node "$f" >/dev/null 2>&1 || echo "FAIL $f"; done && echo "SWEEP_DONE"
SWEEP_DONE

$ npm test --prefix tools/lume
ℹ tests 121
ℹ suites 0
ℹ pass 121
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 13296.017642

$ node tools/lume/lume.js check examples/tree_demo --no-emu
lume check examples/tree_demo

[PASS] bundle   183373 bytes (61 ms)
[PASS] composition 120 playground (39 round + 81 square), 0 problems
[PASS] contract 40 namespaces (103 JS, 271 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (17 ms)
[PASS] composition 120 playground (39 round + 81 square), 0 problems
[PASS] contract 40 namespaces (103 JS, 271 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
```

### 4.3 契约、文档、幂等、固件零改动与纯 ASCII 校验

```text
$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (103 JS, 271 d.ts, 0 warning(s))

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 120 apps

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (239 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (120 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 239 catalog entries, 239 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/tree_demo.js > /tmp/a && \
  node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/tree_demo.js > /tmp/b && \
  diff /tmp/a /tmp/b && echo IDEMPOTENT=OK && cat /tmp/a
IDEMPOTENT=OK
8adc2d749e68cc0d4540d6837247cd7b7064e390baaad6b1e3944052dfbffa5e  website/playground/sources/tree_demo.js

$ git diff --stat -- firmware/ sdkconfig*
(empty)

$ grep -P '[^\x00-\x7F]' tests/r372_tree.js examples/tree_demo/app.js && echo "NON-ASCII FOUND" || echo "ASCII-ONLY OK"
ASCII-ONLY OK
```

补充实证：`ls -d examples/*/ | wc -l` = `125`（124 -> 125），`grep -n 'shell\.[A-Z][A-Za-z]* = ' runtime/shell.js | wc -l` = `48`（47 -> 48），`runtime/shell.js` 新增行 0 非 ASCII（`SHELL_DIFF_ASCII_OK`）。

## 5. 无真机 / 无模拟器验收

全部证据来自 host harness、`--no-emu` bundle check、playground 快照与静态契约检查；未跑 `idf.py build`（93% 磁盘），未跑 esp32sim，无物理板验收。CO5300 AMOLED 上深层缩进视觉层次、ASCII `'+'`/`'-'` chevron 与标签的基线对齐、长标签 + 右侧 `detail` 在 360px 窄宽下的 `longMode: 'dots'` 截断效果、默认 40px 行高与 demo 48px 行高在 CST9220 电容触控上的点击手感均 deferred to board bring-up。

## 6. 中断状态

无中断：所有 §3 验证项均已执行且通过；未 stash 任何已验证工作；未 push（下一轮主控独立复测后推送）。
