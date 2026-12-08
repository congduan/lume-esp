# Lume r375 Report — `lume.ui.shell.NumberInput` 数值输入控件（纯 JS runtime + 示例 app + host harness + 文档，零固件改动）

## 0. 开场基线与工作树状态

开场命令与原始输出（原样）：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head
e99dfde7 (HEAD -> main, origin/main) docs(r374): add r374 report, roadmap result and known-simplifications entry
0	0

$ df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.4G  93% /
```

基线 `HEAD = e99dfde7`（r374 收口），与 `origin/main` 完全对齐（`0 0`，无需 `git pull`），跟踪文件干净；根分区 93%（剩余 3.4G）。按简报不跑 `idf.py build`、不跑 esp32sim emu，仅跑 Node `--no-emu` 校验链。

## 0.5 基线实证（动手前源码核验，原样输出）

```text
$ grep -n "NumberInput" runtime/shell.js runtime/types/lume.d.ts
(empty)

$ grep -oE "shell\.[A-Z][A-Za-z]+ =" runtime/shell.js | sort -u | wc -l
50

$ ls -d examples/*/ | wc -l
127

$ grep -c "'NI'" website/playground/page.js
0

$ sed -n '1,40p' runtime/shell.js
/* Optional shell components. Import this file into an app bundle after the embedded prelude. */
(function () {
  var shell = lume.ui && lume.ui.shell || {};
  var cleanups = {};
  /* Shell-owned spacing extension: the embedded prelude remains unchanged. */
  var nativeThemeSet = lume.theme.set, nativeThemeGet = lume.theme.get;
  var spacing, spaced = {}, declared = {};
  if (!Object.keys(nativeThemeGet().colors).length) {
    nativeThemeSet({colors:{bg:'#07111D',primary:'#07111D',surface:'#132435',
      surfaceAlt:'#1C3449',text:'#F2F7FB',textDim:'#9EB3C6',accent:'#40D8B0',
      danger:'#FF6B79',success:'#40D8B0'},radius:12,fontScale:1});
    spacing = 12;
  }
...

$ grep -n "clip" firmware/components/lume-engine/prelude/prelude.js
1267: * They skip implicit theme-radius inheritance: a rounded clip rect combined
1358:  if (s.longMode !== undefined) choice(s.longMode, ['wrap','dots','scroll','scroll-circular','clip'], ATTR_TEXT_LONG_MODE);
```

补充实证：
- **主题 9 键**（`runtime/shell.js:9-11`）：`bg/primary/surface/surfaceAlt/text/textDim/accent/danger/success`（无其他语义色）。所有颜色（含 `style.background`/`style.backgroundColor`/`style.borderColor`）在构造期通过 `bcThemeColors()` / `bcResolveStyleColor()` 解析为 `#RRGGBB` 字面量。
- **`View` 不支持 `clip` 属性**：`grep -n "clip" prelude.js` 仅命中 `ATTR_TEXT_LONG_MODE` 的 `'clip'` 选项；因此 `NumberInput` 不下发 `clip: true`，改由显式像素宽度（`innerWidth`、`btnW`、`centerW`、`valW`、`unitW`）配合全部 `Text` 的 `longMode: 'dots'` 防溢出。
- **长按连步实证**：核查 `prelude.js` 可知 `onPress` 为单次点击，`longpress` 在 400ms 后仅触发一次且无内置重复节拍；在受控静态快照（每次 `onChange` 由调用方 dispose 并重建节点）下无法以零 timer 干净实现长按连步，按简报跳过并登记至 `docs/KNOWN-SIMPLIFICATIONS.md`。
- **目录守卫与图标实证**：`tests/design_token_audit.js:163-167,466`（122 = 39 round + 83 square，`audited === 122`）与 `tests/ws_echo.js:220,238`（122 apps）；`website/playground/page.js` 中 `'NI'` 未占用。

## 1. 组件实现（`runtime/shell.js` 与消费方 `examples/number_input_demo/app.js`，零 C / 零 prelude 改动）

### 1.1 `lume.ui.shell.NumberInput(props?)`（`runtime/shell.js`）

- **纯 View + Text 受控静态快照**：0 Canvas、0 timer、0 effect、0 新增 pause 订阅、0 C/prelude 改动；所有内部 helper（`niCleanFloat`、`niClampToRange`、`niStepValue`）保留在 IIFE 闭包内，不泄漏到公开 `lume.ui.shell` 对象。
- **三段水平 flex-row 布局**：
  - Root `View`：`display: 'flex'`、`flexDirection: 'row'`、`alignItems: 'center'`、`justifyContent: 'space-between'`、`background: colors.surface`、`borderWidth: 1`、`borderColor: colors.textDim`、`borderRadius: 8`、`padding: 4`、`scroll: 'none'`。
  - **宽度解析链**：直接复用 r373 已有 helper `bcResolveWidth(p, userStyle)`，优先级 `props.width > style.width > declared[parent].width > __lumeScreen.w > 448`（不新造 helper）。
  - 左 `-` 按钮槽：固定 `buttonSize`（默认 `40`，窄宽时自适应防溢出），ASCII `'-'` 居中 `Text`；右 `+` 按钮槽：固定 `buttonSize`，ASCII `'+'` 居中 `Text`。
  - 中 `valueCol`（`flexGrow: 1`、`flexDirection: 'column'`、`justifyContent: 'center'`）：可选上方 `label`（`labelFontSize` 默认 `12`、`textDim`、`longMode: 'dots'`），下方 `valueText`（`fontSize` 默认 `18`、`text`、`longMode: 'dots'`）；无 `label` 时 `valueText` 垂直居中；有 `unit` 且无 `suffix` 时在 `valueText` 右侧水平并排渲染 `textDim` 单位 `Text`（字号 `Math.max(11, fontSize - 4)`）。
- **步进、钳制、回绕与校验**：
  - `step` 默认 `1`，必须为有限正数，否则抛 `RangeError`；`min`/`max` 可选，`min > max` 抛 `RangeError`；`value` 非有限数按 `min ?? 0` 处理并经 `niClampToRange` 钳制。
  - `niCleanFloat` 消除 IEEE-754 浮点漂移（如 `0.2 + 0.1 -> 0.3`）并归一 `-0 -> 0`。
  - `wrap === true` 且 `min < max` 均有限时，边界按钮保持可点，跨越边界从另一端回绕（`max + step -> min`、`min - step -> max`；超范围步进用取模 O(1) 归一，无循环）。
- **禁用态与回调**：
  - `disabled === true` 时两按钮均为 `textDim` 且 0 press handler；非回绕模式下 `value <= min` 禁用 `-`（`textDim` + 0 handler）、`value >= max` 禁用 `+`（`textDim` + 0 handler）；无边界则均启用。
  - `onChange` 仅在非禁用且为函数时绑定，传入步进后（含钳制/回绕）`nextValue`，不修改入参对象；`onChange` 非函数时 0 press handler。
- **格式与兜底**：
  - `format(v)` 可选自定义；缺省按 `decimals`（默认 `0`，越界钳制 `0..3`，非数字回落 `0`）使用 `toFixed`。
  - `prefix`/`suffix` 可选字符串拼至 `valueText`，同时传 `suffix` 与 `unit` 时以 `suffix` 优先（不建 `unit` 节点）。
  - `props` 缺失/非对象/数组 → 返回合法空 `View`（`0x0`、`borderRadius: 0`、`scroll: 'none'`、0 子节点、0 handler，不抛）。
  - 所有 View 显式设置 `borderRadius` 与 `scroll: 'none'`；`shell.dispose(root)` 幂等卸载全部子节点、清空 press handler 并阻断 dispose 后点击。
- **类型与文档**：`runtime/types/lume.d.ts` 新增 `NumberInputProps`（逐字段 JSDoc，含 `parent`/`style`）与 `function NumberInput`，重生成 `website/api.html`（**241 -> 242** 条目）。

### 1.2 示例 app 与目录注册

- `examples/number_input_demo/app.js`（第 **128** 个 examples 目录，第 **123** 个 catalog 条目）：
  - 顶部逐字复用 `examples/menu_demo/app.js` 的 r230 自适应 shim；
  - 三场景通过 `CYCLE` 切换：`QTY`（1..99、step 1、label `QTY`、显示 `QTY: n`）、`PRICE`（0..999.9、step 0.1、decimals 1、prefix `$`）、`TEMP`（-20..60、step 5、unit `C`、wrap 关闭、初值 `-20` 立即可见 `MIN` 禁用态）；
  - `SIZE` 切换 `buttonSize` 52↔40（首屏 52px 满足 `design_token_audit` `>= 48x48` 触控红线，0 violations、0 新增 ACCEPTED 例外）；`RESET` 恢复当前场景初值；
  - signal 驱动受控重渲染，底部显示 `'val: <formatted>'` 并输出 `console.log('NUMBERINPUT ' + formatted)`；缺 `shell.NumberInput` 时显示并输出 `'numberinput n/a'`。
- 目录注册与守卫同步：`tools/playground/build.mjs`（123 apps）、`website/playground/page.js`（square，`NI` 图标）、`website/playground/index.html`；重生成 `website/examples.html`（123 cards）与 `website/playground/{apps,sources}/*`；同步 `tests/design_token_audit.js`（122 -> 123 = 39 round + 84 square，`audited === 123`，0 violations、0 新增 ACCEPTED）与 `tests/ws_echo.js`（122 -> 123）。

## 2. 验证（逐条原始输出）

### 2.1 新 harness、回归、设计令牌审计与元数据守卫

```text
$ node tests/r375_number_input.js
PASS r375_number_input 1 exports shell.NumberInput with View root, no leaked helpers, 0 Canvas/timers/effects/onPause
PASS r375_number_input 2 applies defaults (step 1, buttonSize 40, decimals 0, fontSize 18) and 3-segment flex-row layout
PASS r375_number_input 3 resolves width via props.width > style.width > declared[parent].width > __lumeScreen.w > 448
PASS r375_number_input 4 renders optional label above valueText in textDim 12px with longMode:dots and omits when empty
PASS r375_number_input 5 clamps to [min,max], falls back non-finite value to min??0 and disables boundary buttons with 0 handlers
PASS r375_number_input 6 wrap:true wraps across boundaries both ways and modulo-normalizes oversized steps without looping
PASS r375_number_input 7 throws RangeError on invalid step (<=0 or non-finite) and min > max
PASS r375_number_input 8 formats decimals 0..3 via toFixed, clamps out-of-range decimals and normalizes -0
PASS r375_number_input 9 handles prefix/suffix/unit with suffix priority over unit and unit fontSize = max(11, fontSize - 4)
PASS r375_number_input 10 uses custom format(v) callback for display text
PASS r375_number_input 11 disabled:true dims both buttons to textDim and attaches 0 press handlers
PASS r375_number_input 12 delivers exact clamped/float-clean nextValue to onChange without mutating caller props
PASS r375_number_input 13 missing or non-function onChange renders buttons with 0 press handlers
PASS r375_number_input 14 missing or non-object props return legal empty View without throwing
PASS r375_number_input 15 literalizes theme colors with 0 effects, sets scroll:none, explicit borderRadius and longMode:dots
PASS r375_number_input 16 shell.dispose(root) cleans subtree, blocks post-dispose presses and is idempotent
PASS r375_number_input 17 number_input_demo steps QTY/PRICE/TEMP, disables TEMP MIN, toggles SIZE 52<->40 and resets
PASS r375_number_input 18 number_input_demo renders and logs numberinput n/a without throwing when shell.NumberInput is absent
PASS r375_number_input 18/18 cases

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

$ node tests/design_token_audit.js | tail -n 2
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=123 violations=0 (round=0 square=0) accepted=181 (round=59 square=122)

$ node tests/ws_echo.js
PASS stub API existence (8/8 lume.* paths + GOT_IP)
PASS honest defaults (no preset -> _connect -3 / state 0; scoped preset only)
PASS return codes (-1 URL / -1 third / -1 bad data / 0 send / 0 close)
PASS prelude callbacks: open -> async text echo -> binary echo -> close
PASS app full flow (GOT_IP -> connect -> send -> echo -> received)
PASS honest app without preset (no GOT_IP -> no connection attempt)
PASS registration metadata (123 apps / square / ASCII icon / generated artifacts)
PASS ASCII-only UI literals
```

### 2.2 全量 sweep、CLI 单测与 `lume check`

```text
$ fails=0; total=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "SWEEP total=$total fails=$fails"
SWEEP total=198 fails=0

$ npm test --prefix tools/lume
ℹ tests 121
ℹ suites 0
ℹ pass 121
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 15117.09564

$ node tools/lume/lume.js check examples/number_input_demo --no-emu
lume check examples/number_input_demo

[PASS] bundle   201618 bytes (100 ms)
[PASS] composition 123 playground (39 round + 84 square), 0 problems
[PASS] contract 40 namespaces (106 JS, 274 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (25 ms)
[PASS] composition 123 playground (39 round + 84 square), 0 problems
[PASS] contract 40 namespaces (106 JS, 274 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
```

## 3. 契约、文档、幂等、固件零改动与纯 ASCII 校验

```text
$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (106 JS, 274 d.ts, 0 warning(s))

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 123 apps

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (242 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (123 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 242 catalog entries, 242 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/number_input_demo.js > /tmp/a && \
  node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/number_input_demo.js > /tmp/b && \
  diff /tmp/a /tmp/b && echo IDEMPOTENT=OK && cat /tmp/a
IDEMPOTENT=OK
8ff7556931dd049adbe111eb620fa728908152de70e753bddeced8186c19c200  website/playground/sources/number_input_demo.js

$ git diff --stat -- firmware/ sdkconfig*
(empty)

$ grep -P '[^\x00-\x7F]' tests/r375_number_input.js examples/number_input_demo/app.js && echo "NON-ASCII FOUND" || echo "ASCII-ONLY OK"
ASCII-ONLY OK

$ git diff -- runtime/shell.js runtime/types/lume.d.ts | grep '^+' | grep -P '[^\x00-\x7F]' && echo "NON-ASCII FOUND IN SHELL/DTS" || echo "SHELL+DTS ASCII-ONLY OK"
SHELL+DTS ASCII-ONLY OK
```

补充实证：`ls -d examples/*/ | wc -l` = `128`（127 -> 128），`grep -oE "shell\.[A-Z][A-Za-z]+ =" runtime/shell.js | sort -u | wc -l` = `51`（50 -> 51）。

## 4. 无真机 / 无模拟器验收

全部证据来自 host harness、`--no-emu` bundle check、playground 快照与静态契约检查；未跑 `idf.py build`（磁盘 93%，剩 3.4G），未跑 esp32sim，无物理板验收。CO5300 AMOLED 上 1px 边框与圆角贴合度、`-`/`+` 按钮在 CST9220 电容触控上的点击手感（默认 40px 与 demo 52/40px 切换）、`decimals` 数值字形宽度及 `flexGrow` 中列在窄宽度下的截断效果均 deferred to board bring-up。

## 5. 中断状态

无中断：所有 §2/§3 验证项均已执行且全部通过；未 stash 任何已验证工作；未 push（待收口轮统一推送）。
