# Lume r371 Report — `lume.ui.shell.Toolbar` 顶部工具条（纯 JS runtime + 消费方 app + host harness + 文档，零固件改动）

## 0. 开场基线与工作树状态

开场命令与原始输出（原样）：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
230a20de (HEAD -> main, origin/main) docs(r370): add r370 report, roadmap result and known-simplifications entry
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.4G  93% /
```

基线 `HEAD = 230a20de`（r370 收口），与简报一致。`HEAD...origin/main` 为 `0 0`：本地与 `origin/main` 同步，无前进、无需 `git pull`，跟踪文件干净；根分区 93%（剩余 3.4G）。按简报不跑 `idf.py build`、不跑 esp32sim emu，只跑 Node 校验链。

## 1. 动手前实证（源码是唯一真相）

### 1.1 无重复实现

```text
$ grep -n "function Toolbar\|shell.Toolbar" runtime/shell.js runtime/types/lume.d.ts; echo "GREP_EXIT=$?"
GREP_EXIT=1
```

`runtime/shell.js` 与 `runtime/types/lume.d.ts` 均无 `Toolbar` 实现或声明。

### 1.2 主题色、样式属性与既有组件约束实证

- **主题 9 键**（`runtime/shell.js:7596-7600`）：`bg/primary/surface/surfaceAlt/text/textDim/accent/danger/success`（**无 `warning`**）。动作 `tone` 仅接受 `'text' | 'accent' | 'danger' | 'success'`，非法值回落 `'text'`（不抛）；全部颜色（含 `style.background` / `style.borderColor` 主题键）在构造期解析为 `#RRGGBB` 字面量。
- **prelude 样式属性**（`firmware/components/lume-engine/prelude/prelude.js:1319-1451`）：确认 `View` 支持 `background`、`width`/`height`/`x`/`y`、`borderRadius`/`borderWidth`/`borderColor`、`flexGrow`（`ATTR_FLEX_GROW = 39`）、`scroll: 'none'` 与 `onPress`；`Text` 支持 `color`、`fontSize`、`textAlign`（`'left'|'center'|'right'|'auto'`，`ATTR_TEXT_ALIGN = 53`）与 `longMode: 'dots'`（`ATTR_TEXT_LONG_MODE = 54`）。
- **宽度解析链**（`runtime/shell.js:6551-6568` `descriptionResolveWidth` 先例）：严格按 `props.width > style.width > declared[parent].width > __lumeScreen.w > 448` 顺序解析。
- **结构性回归（`tests/r351_skeleton.js:417-421`）**：该用例对 `function Skeleton(p)` 到 `shell.StatusBar = StatusBar;` 之间的 `shell.js` 源码做 `includes('onPause')` 断言；新增 `Toolbar` 源码与注释均使用 `pause hooks` 避开误伤。

## 2. 组件实现（`runtime/shell.js`，零 C / 零 prelude 改动）

- **空/坏输入与参数校验**：
  - `props` 缺省（`undefined`/`null`）或非对象/数组 → 返回合法空 `View`（`width: 0, height: 0, borderRadius: 0, scroll: 'none'`，0 子节点，不抛，可幂等 `dispose`）。
  - `{}` → 无标题工具条，宽度按 chain 解析（480px 屏下 480px），高度 `56 + 1 = 57px`（含 1px `textDim` 底部分割线），0 文本节点、0 press handler。
  - `actions`：`Array.isArray(p.actions)` 且 `p.actions.length > 3` → 抛 `RangeError`（先于坏项过滤检查）；非数组按空数组处理；数组中坏项（非对象、`label` 非字符串或空串）静默跳过，其余合法项保持紧贴右缘无空洞。
  - `leading`：单对象或数组时仅取第 1 项并静默忽略超出第 1 项的额外项；非对象或坏 `label` 静默跳过不抛。
  - `onAction`：非函数时挂 **0 个** `onPress` handler；有效函数且 `!disabled` 时挂 `onPress` 并触发 `onAction(id || label)`。
- **几何布局与文本排版**：
  - 左侧 `leading` 槽：`x = 0, width = slotW`（`leadingSize` 默认 `40`，当所有槽宽总和超过 `rootWidth` 时按 `floor(rootWidth / totalSlots)` 等比收窄保证永不溢出）。
  - 右侧 `actions` 槽区：按数组顺序从右向左排布（`actions[0]` 最靠右 `x = rootWidth - slotW`，`actions[k]` 位于 `x = rootWidth - (k + 1) * slotW`），每个槽显式 `borderRadius: 8` + 居中 `Text`（`longMode: 'dots'`），`disabled: true` 固定着色 `textDim` 且不挂 press handler。
  - 中部标题列 `titleCol`：`x = leadingW, width = rootWidth - leadingW - actionsW, flexGrow: 1`，与左右槽严丝合缝，不重叠不溢出。标题采用 `titleFontSize`（默认 `18`）+ `text` + `textAlign: align`；副标题采用 `captionFontSize`（默认 `12`）+ `textDim` + 恒 `'left'` 对齐，位于标题下方并计入默认 bar 高度（`+ (captionFontSize + 6)`）。
  - 底部可选 `status` 摘要行：非空时排在顶部行（及 subtitle）正下方，`captionFontSize` + `textDim` + `'left'` + `longMode: 'dots'`，计入默认 bar 高度（`+ (captionFontSize + 8)`）。
  - 底部分割线：`divider !== false` 时在 `y = barHeight` 处绘制 1px `textDim` 横线 `View`，根高度为 `barHeight + 1`（不计入 `height`）；`divider: false` 时不渲染且根高度等于 `barHeight`。
- **dispose 与零 `onPause` 订阅说明**：
  - `shell.dispose(root)` 设 `disposed = true`，对全部子节点与 `root` 调用 `__lume_dispatchRemove` 并 `lume.removeChild(root)`，注销所有 `onPress` handler，重复调用幂等且阻断 dispose 后的回调。
  - **为何无需新增 `lume.app.onPause` 订阅**：`Toolbar` 是纯静态受控快照（零 Canvas、零 timer、零 effect、零 gesture、零后台异步订阅），应用进入 `PAUS` 时不存在需要暂停或释放的活动后台资源，因此不新增任何 `onPause` 订阅。
- **类型与文档**：`runtime/types/lume.d.ts` 补齐 `ToolbarAlign`、`ToolbarAction`、`ToolbarProps`（逐字段 JSDoc，含 `leadingSize`/`parent`/`style`）与 `function Toolbar`，重生成 `website/api.html`（函数条目 **237 -> 238**）。

## 3. 消费方示例与目录注册

- `examples/toolbar_demo/app.js`（第 **124** 个 examples 目录，第 **119** 个 catalog 条目）：
  - 顶部复刻 `examples/rating_demo/app.js` 的 r230 自适应 shim（含 `__A_style` / `__A_Text` 包装）；
  - 三种工具条场景通过 `CYCLE` 切换：
    1. `INBOX`：`title:'INBOX'`、`subtitle:'12 unread'`、`leading:{label:'<'}`、`actions:[{label:'SRCH'},{label:'EDIT'}]`、`status:'SYNC 09:41'`
    2. `DETAIL`：`title:'ORDER #4417'`、`align:'center'`、`leading:{label:'<'}`、`actions:[{label:'SHARE'},{label:'DEL', tone:'danger'}]`
    3. `SELECT`：`title:'3 SELECTED'`、`leading:{label:'X'}`、`actions:[{label:'DEL', tone:'danger'},{label:'ARCH', disabled:true}]`、`divider:false`
  - 每次 `onAction(id)` 调用 `lume.log('ACTION ' + id)` 并同步更新屏上动作回显 Text（`'ACTION ' + id`）与状态栏 Text（`'last: ' + id`，初值 `'last: none'`），`RESET` 一键重置回 `'last: none'`；
  - 演示页传 `leadingSize: 56` 使所有可点动作槽均为 `>= 56x56`（满足 `>=48x48` 触控红线），`CYCLE`/`RESET` 按钮为 `194x48`，全部文案纯 ASCII；缺 `shell.Toolbar` 时输出并渲染 `'toolbar n/a'` 兜底且不抛。
- 目录注册与守卫同步：`tools/playground/build.mjs`（119 apps）、`website/playground/page.js`（square，`TR` ASCII icon）、`website/playground/index.html`（新增 `apps/toolbar_demo.js` script tag）；重生成 `website/examples.html`（119 cards）与 `website/playground/{apps,sources}/*`；同步守卫 `tests/design_token_audit.js`（118 = 39+79 → 119 = 39+80，`audited === 119`，0 violations、0 新增 ACCEPTED 例外）与 `tests/ws_echo.js`（118 → 119）。

## 4. 验证（逐条原始输出）

### 4.1 新 harness、回归、设计令牌审计与元数据守卫

```text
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
PASS catalog has 119 apps (39 round + 80 square)
PASS self-check catches all 4 violation types and passes compliant fixture
PASS audited every catalog app via real prelude
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=119 violations=0 (round=0 square=0) accepted=181 (round=59 square=122)

$ node tests/ws_echo.js
PASS stub API existence (8/8 lume.* paths + GOT_IP)
PASS honest defaults (no preset -> _connect -3 / state 0; scoped preset only)
PASS return codes (-1 URL / -1 third / -1 bad data / 0 send / 0 close)
PASS prelude callbacks: open -> async text echo -> binary echo -> close
PASS app full flow (GOT_IP -> connect -> send -> echo -> received)
PASS honest app without preset (no GOT_IP -> no connection attempt)
PASS registration metadata (119 apps / square / ASCII icon / generated artifacts)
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
ℹ duration_ms 17662.101826

$ node tools/lume/lume.js check examples/toolbar_demo --no-emu
lume check examples/toolbar_demo

[PASS] bundle   177886 bytes (140 ms)
[PASS] composition 119 playground (39 round + 80 square), 0 problems
[PASS] contract 40 namespaces (102 JS, 270 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (48 ms)
[PASS] composition 119 playground (39 round + 80 square), 0 problems
[PASS] contract 40 namespaces (102 JS, 270 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
```

### 4.3 契约、文档、幂等、固件零改动与纯 ASCII 校验

```text
$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (102 JS, 270 d.ts, 0 warning(s))

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 119 apps

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (238 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (119 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 238 catalog entries, 238 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/toolbar_demo.js > /tmp/a && \
  node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/toolbar_demo.js > /tmp/b && \
  diff /tmp/a /tmp/b && echo IDEMPOTENT=OK && cat /tmp/a
IDEMPOTENT=OK
49763082587617ea280348d537b2965cbe922932f5e4885d218b82e644c214e9  website/playground/sources/toolbar_demo.js

$ git diff --stat -- firmware/ sdkconfig*
(empty)

$ grep -P '[^\x00-\x7F]' tests/r371_toolbar.js examples/toolbar_demo/app.js && echo "NON-ASCII FOUND" || echo "ASCII-ONLY OK"
ASCII-ONLY OK
```

补充实证：`ls -d examples/*/ | wc -l` = `124`（123 -> 124），`runtime/shell.js` 新增行 0 非 ASCII（`SHELL_DIFF_ASCII_OK`），`examples/toolbar_demo/app.js` 的 r230 shim 与 `examples/rating_demo/app.js` 前 98 行代码完全一致（仅第 5 行注释出处由 `avatar_demo` 更新为 `rating_demo`）。

## 5. 无真机 / 无模拟器验收

全部证据来自 host harness、`--no-emu` bundle check、playground 快照与静态契约检查；未跑 `idf.py build`（93% 磁盘），未跑 esp32sim，无物理板验收。CO5300 AMOLED 上标题/副标题/状态行三行叠加的垂直视觉重心、默认 40px 槽宽与 `leadingSize: 56` 在 CST9220 电容触控上的点击手感、长标题 `longMode: 'dots'` 截断效果以及 1px `textDim` 底部分割线的暗底对比度均 deferred to board bring-up。

## 6. 中断状态

无中断：所有 §3 验证项均已执行且通过；未 stash 任何已验证工作；未 push（下一轮主控独立复测后推送）。
