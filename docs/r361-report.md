# Lume r361 Report — `lume.ui.shell.Table` 数据表格（自适应列宽 text 列，纯 JS runtime + 消费方 app + host harness + 文档，零固件改动）

## 0. 开场基线与工作树状态

开场命令与原始输出：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
365d0469 (HEAD -> main, origin/main) docs(r360): add r360 report, roadmap result and known-simplifications entry
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.6G  93% /
```

基线 `HEAD` 为 `365d0469`（r360 收口），与 `origin/main` 同步（`0/0`），跟踪文件干净；根分区使用率 93%（剩余 3.6G），本轮不跑 `idf.py build` 与 esp32sim。

---

## 1. 源码实证与设计边界

动代码前实证无重复组件并核对 `prelude.js` / `runtime/shell.js` 真实契约（原始输出）：

```text
$ grep -n "function Table\|shell.Table" runtime/shell.js runtime/types/lume.d.ts; echo "EXIT=$?"
EXIT=1
```

### 实证核对与设计要点

| 检查项 | 真实源码位置 | 实证结果与处理 |
|---|---|---|
| 无重复 `Table` 实现 | `runtime/shell.js`, `runtime/types/lume.d.ts` | `grep` 返回空（`EXIT=1`），零重复实现。 |
| 样式键名与零 effect 契约 | `firmware/components/lume-engine/prelude/prelude.js:1319-1417` | `prelude.js` 仅接受 `style.background`（非 `backgroundColor`）；若 `View` 省略 `borderRadius` 或使用命名色字符串（非 `#RRGGBB`），会分配 `__ownedEffects`。`Table` 对所有 `View` 显式声明 `borderRadius: 0`、`padding: 0`、`gap: 0`，所有颜色经 `lume.theme.get().colors` 快照解析为 `#RRGGBB` 常量，确保 `__allEffects.length` 增量为 `0`。 |
| 主题真实键名 | `runtime/shell.js:9-11` | 默认主题真实 9 键：`bg` / `primary` / `surface` / `surfaceAlt` / `text` / `textDim` / `accent` / `danger` / `success`。`row.tone` 映射 `surface -> surfaceAlt`、`accent -> accent`、`danger -> danger`、`success -> success`，前景色采用与 r360 `EmptyState` 同款的亮度对比阈值（`(R*299 + G*587 + B*114)/1000 >= 128 ? bg : text`）。 |
| 宽度解析优先级 | `runtime/shell.js:7,45,4082-4088` | 优先顺序：`props.width` > `props.style.width` > `declared[props.parent].width`（与 `Divider` 实证做法一致） > `__lumeScreen.w` > 兜底 `448`。 |
| 列宽分配与严格 `x` 对齐 | `runtime/shell.js` (`tableAllocateColumns`) | 先满足所有固定 `width > 0` 列；剩余宽度 `Math.max(0, totalWidth - fixedSum)` 按 auto 列数 `Math.floor` 整除均分，取整余数由最后一列 auto 列吸收。表头行与每一表体行的每个单元格 `View` 显式写入 `x: colX[c], y: 0, width: colW[c], height: rowHeight`，保证逐列 `ATTR_X` / `ATTR_WIDTH` 严格相等；单元格 `Text` 按 `col.align`（`left`/`center`/`right`）写入 `ATTR_TEXT_ALIGN`（`0`/`1`/`2`），不做数字类型猜测。 |
| 滚动容器真实契约 | `prelude.js:1383-1384`, `runtime/shell.js:364-371` | `prelude.js` 原生滚动契约为 `View` 上的 `scroll: 'vertical'`（`ATTR_SCROLL_DIR=1`）+ `scrollbar: 'auto'`（`ATTR_SCROLLBAR_MODE=1`）。当 `maxHeight > 0 && contentHeight > maxHeight` 时，`Table` 用一层 `height: maxHeight, scroll: 'vertical', scrollbar: 'auto'` 的 `View` 包裹内部 `height: contentHeight` 内容 `View`；否则直接返回普通 `View`（`scroll: 'none'`）。 |
| 为何无需新增 `lume.app.onPause` 订阅 | `runtime/shell.js` (`Table`), `tests/r351_skeleton.js:417-421` | `Table` 是纯静态布局（仅 `View` + `Text`），不持有任何 `setInterval`/`setTimeout`、手势监听、动画或 effect，应用暂停（PAUS）时无后台活动需要挂起；销毁生命周期由调用方经 `shell.dispose(root)` 幂等完成（同时清理所有后代节点的 `declared` 登记）。零新增 `onPause` 订阅，同时通过 `tests/r351_skeleton.js` 的结构守卫。 |
| `gen_api_docs.py` 计数口径实证 | `scripts/gen_api_docs.py:84-90` | `gen_api_docs.py` 仅统计 `declare namespace lume...` 下的 `function` 声明条目；本轮在 `runtime/types/lume.d.ts` 新增 4 个类型/接口声明（`TableAlign`、`TableColumn`、`TableRow`、`TableProps`）与 1 个函数声明（`function Table`），`website/api.html` 函数条目由 `227 -> 228`（与 r360 `226 -> 227` 同口径）。 |

### 资源预算与固件范围

- **Canvas 占用：`0` px**（纯 `NODE_VIEW` / `NODE_TEXT`，零 `NODE_CANVAS`）。
- **Timer / Effect / `onPause` 增量：`0` / `0` / `0`**。
- **固件 / C / prelude 改动：`0` 行**（`git diff --stat -- firmware/ sdkconfig*` 为空）。

---

## 2. Host Harness 用例矩阵（`tests/r361_table.js`，15/15 PASS）

| # | 用例 | 验证契约 |
|---|---|---|
| 1 | 导出、View root、默认参数、0 Canvas/timer/effect/`onPause` | `typeof lume.ui.shell.Table === 'function'`，默认 `rowHeight=44`、`headerFontSize=13`、`bodyFontSize=15`、`dividers=true`、`striped=false`、`scroll='none'`，表头 `textDim`、表体 `text`，0 Canvas / 0 timers / 0 effects / 0 新增 `onPause` |
| 2 | 宽度解析优先级 | `props.width` > `props.style.width` > `declared[parent].width` > `__lumeScreen.w` > 兜底 `448` |
| 3 | 固定/自适应列宽分配与跨行 `style.x` 严格对齐 | 全 auto（`448/3 -> [149,149,150]`）、固定+多 auto（`360-70=290 -> [70,96,96,98]`）、auto+固定（`449-100=349 -> [174,175,100]`），逐行逐列断言 `ATTR_X` 与表头严格相等 |
| 4 | 单元格对齐与禁止数字类型猜测 | `left`/`center`/`right` 映射 `ATTR_TEXT_ALIGN` `0`/`1`/`2`，数字字符串未显式指定 `align:'right'` 时保持左对齐 |
| 5 | 无表头表格与部分无表头列 | 全列省略/`''` `label` 时不渲染表头行；部分列空 `label` 时保留表头行且空列仍与表体列 `x` 对齐 |
| 6 | 行长补齐、截断与坏行降级 | 短行补 `''`、长行截断至 `columns.length`；非字符串单元、非数组 `cells`、`null`/原始值行逐格转 `''` 且不抛 |
| 7 | 空 / 缺省 / 非数组 `rows` 占位 | 有表头时渲染表头 + 单行 `textDim` `'No data'`；无表头时仅渲染 `'No data'` 行 |
| 8 | `striped` 斑马纹 | 仅奇数表体行（index 1, 3, ...）施以 `surfaceAlt` 底色；表头与偶数行保持透明（`ATTR_BG_COLOR === undefined`） |
| 9 | 四色 `row.tone` 与亮度对比墨色 | `surface -> surfaceAlt`、`accent -> accent`、`danger -> danger`、`success -> success`，亮度 `>=128` 取 `bg`、`<128` 取 `text`（默认与自定义主题均实测），`row.tone` 优先于 `striped` |
| 10 | `dividers` 1px `textDim` 分隔线与总高 | `dividers: true` 在相邻行间插 `1px` `textDim` 横线 View，不侵占 `rowHeight`，计入总高 `visualRows * rowHeight + (visualRows - 1)`；`dividers: false` 零分隔线且总高为 `visualRows * rowHeight` |
| 11 | `maxHeight` 垂直滚动包裹 | `maxHeight > 0 && contentHeight > maxHeight` 时外包 `scroll: 'vertical'` / `scrollbar: 'auto'` View（`height=maxHeight`），内嵌 `height=contentHeight` 内容 View；未超出或 `maxHeight=0` 时直接返回普通 View |
| 12 | 空/坏 `props`、`columns` 与 `>6` 列上限 | `undefined`/`null`/`[]`/非数组 `columns`/空 `columns` 返回合法空 View 不抛；6 列合法；7 列抛 `RangeError`；非法 `rowHeight`/`headerFontSize`/`bodyFontSize` 安全回退默认值 |
| 13 | `shell.dispose(root)` 清理与幂等 | 普通表格、带滚动包裹表格及空兜底 View 的整棵子树完全移除，二次调用幂等零消息 |
| 14 | `parent` 挂载与 `props.style` 覆写 | `parent` 透传并继承父宽，`style.background`/`borderRadius` 最高优先级生效 |
| 15 | 消费方 `examples/table_demo/app.js` 冒烟 | 纯 ASCII、0 Canvas、`CYCLE` 轮换 `RECEIPT`/`LEADERBOARD`/`SETTINGS`、`STRIPED` 切换斑马纹、`WIDTH` 在 `448`/`360` 间切换并验证列宽重分配（`288 -> 200`）与旧实例 `dispose`、缺 `shell.Table` 时日志并渲染 `'table n/a'` |

---

## 3. 验证原始输出

### 3.1 新 Harness、回归 Harness、Audits 与全量 `tests/*.js` Sweep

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

$ node tests/r351_skeleton.js
PASS r351_skeleton 1 exports shell.Skeleton returning View root with 0 Canvas and no interaction
PASS r351_skeleton 2 default lines preset renders 3 text blocks (100%, 100%, 60%) with 14px height and 4px radius
PASS r351_skeleton 3 card preset renders 96px rect (radius 12) followed by 3 text lines
PASS r351_skeleton 4 avatar preset renders 48px circle beside 3 stacked text lines
PASS r351_skeleton 5 custom preset renders exact items in order; empty items returns empty View; non-custom ignores items
PASS r351_skeleton 6 shimmerMs > 0 uses a single setInterval across all blocks and breathes bg color
PASS r351_skeleton 7 shimmerMs === 0 starts zero interval timers
PASS r351_skeleton 8 shimmerCount > 0 auto-clears interval after exact pass count and settles at base color
PASS r351_skeleton 9 default color is live 8% textDim-over-surface blend and repaints on theme.set
PASS r351_skeleton 10 explicit color hex is used directly and survives theme.set unchanged
PASS r351_skeleton 11 shell.dispose(root) stops interval, removes subtree, blocks post-dispose repaints, and is idempotent
PASS r351_skeleton 12 PAUS clears all live Skeleton instances via existing single onPause hook
PASS r351_skeleton 13 missing/malformed props, bad items, and invalid shimmerMs degrade gracefully without throwing
PASS r351_skeleton 14 skeleton_demo loading->card transition, RELOAD, CYCLE PRESET, and skeleton n/a fallback
ALL r351_skeleton CHECKS PASSED (14 cases)

$ FAILS=0; TOTAL=0; for f in tests/*.js; do TOTAL=$((TOTAL+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; FAILS=$((FAILS+1)); }; done; echo "SWEEP total=$TOTAL fails=$FAILS"
SWEEP total=184 fails=0

$ node tests/design_token_audit.js | tail -4
ACCEPTED [square] text_field_demo examples/text_field_demo/app.js (View#1/View#2/View#4/Button#6) letter-icon: got="X" req=non-placeholder icon or descriptive label text="X" -- ASCII 'X' clear glyph on shell.TextField, not an icon placeholder
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=109 violations=0 (round=0 square=0) accepted=164 (round=59 square=105)

$ node tests/ws_echo.js
PASS stub API existence (8/8 lume.* paths + GOT_IP)
PASS honest defaults (no preset -> _connect -3 / state 0; scoped preset only)
PASS return codes (-1 URL / -1 third / -1 bad data / 0 send / 0 close)
PASS prelude callbacks: open -> async text echo -> binary echo -> close
PASS app full flow (GOT_IP -> connect -> send -> echo -> received)
PASS honest app without preset (no GOT_IP -> no connection attempt)
PASS registration metadata (109 apps / square / ASCII icon / generated artifacts)
PASS ASCII-only UI literals

$ node tests/wearable-spec-audit.js | tail -10
Wearable-UI-SPEC audit: 109 apps
  primary CTA < 72px (G2 0.15D): 0 apps
  font-size levels > 3 (G1):      1 apps
  root padding < 40px (G1/G2):    9 apps

worst primary-CTA offenders (first 20):

font-level >3 (first 20):
  watchface [round] 4 levels: 14,20,32,48
```

### 3.2 CLI 单测、`lume check`、`contract`、`composition`、API/站点与幂等检查

```text
$ npm test --prefix tools/lume
...
ℹ tests 121
ℹ suites 0
ℹ pass 121
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 10636.773219

$ node tools/lume/lume.js check examples/table_demo --no-emu
lume check examples/table_demo

[PASS] bundle   127398 bytes (52 ms)
[PASS] composition 109 playground (39 round + 70 square), 0 problems
[PASS] contract 40 namespaces (92 JS, 260 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (16 ms)
[PASS] composition 109 playground (39 round + 70 square), 0 problems
[PASS] contract 40 namespaces (92 JS, 260 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (92 JS, 260 d.ts, 0 warning(s))

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 109 apps

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (228 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (109 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 228 catalog entries, 228 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/table_demo.js > /tmp/a && \
  node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/table_demo.js > /tmp/b && \
  diff /tmp/a /tmp/b && cat /tmp/a && echo IDEMPOTENT=OK
bb57f0ea8f6df4a312b513016a0a88babc92532b54c9aabc5d82ec0224fdd868  website/playground/sources/table_demo.js
IDEMPOTENT=OK

$ git diff --stat -- firmware/ sdkconfig*
(empty)

$ git diff --stat -- runtime/shell.js runtime/types/lume.d.ts
 runtime/shell.js        | 364 ++++++++++++++++++++++++++++++++++++++++++++++++
 runtime/types/lume.d.ts |  47 +++++++
 2 files changed, 411 insertions(+)

$ grep -P '[^\x00-\x7F]' tests/r361_table.js examples/table_demo/app.js && echo "NON-ASCII FOUND" || echo "ASCII-ONLY OK"
ASCII-ONLY OK
```

ASCII 检查：`examples/table_demo/app.js` 0 非 ASCII，`tests/r361_table.js` 0 非 ASCII，`runtime/shell.js` 本轮新增 diff 0 非 ASCII，`runtime/types/lume.d.ts` 本轮新增 diff 0 非 ASCII。

---

## 4. 已知简化与待接板验收项（详见 `docs/KNOWN-SIMPLIFICATIONS.md`）

- **纯静态快照布局（零 effect / 零 timer / 零交互）**：`Table` 严格仅使用 `View` + `Text`，颜色在构造时从 `lume.theme.get().colors` 快照解析为 `#RRGGBB` 常量，显式声明 `borderRadius`/`padding`/`gap`，实现零 Canvas、零 timer、零 `__ownedEffects` 订阅与零新增 `lume.app.onPause` 订阅；动态切换主题或数据由调用方经 `shell.dispose(root)` 重建。
- **列宽余数归最后一列 auto 列与单行省略**：固定列宽优先满足，剩余宽度 `Math.max(0, totalWidth - fixedSum)` 按 auto 列数 `Math.floor` 整除分配，余数归最后一列 auto 列（全固定列不二次拉伸）；单元格文本统一采用 `longMode: 'dots'` 单行省略，不跨行折行撑高 `rowHeight`。
- **`table_demo` 外边距说明**：因简报明确要求 `WIDTH` 在 `448` 与 `360` 间切换，480px 方屏上容纳 `448px` 表格需要 `16px` 侧边距（`16 + 448 + 16 = 480`），因此 `wearable-spec-audit.js` 的 `root padding < 40px` 计数由 8 增至 9；字号档位严格收敛在 3 档（`13 / 15 / 20`），`primary CTA < 72px` 为 `0`，`DESIGN-TOKENS` 0 违规。
- **验证口径**：No on-device or emulator acceptance — 纯 host harness + `--no-emu` + playground 快照验证，未跑 `idf.py build` 与 esp32sim，CO5300 AMOLED 实屏网格对齐观感、1px `textDim` 分隔线清晰度、长文本省略及 `maxHeight` 触控滚动手感留待接板验收。

---

## 5. 提交拆分（本地提交，未推送）

1. `feat(r361): add lume.ui.shell.Table data table component`
2. `test(r361): add host harness for shell.Table`
3. `feat(r361): add table_demo example and register 109th catalog entry`
4. `chore(r361): regenerate playground bundles and examples gallery for table_demo`
5. `docs(r361): declare Table in lume.d.ts and regenerate api.html`
6. `docs(r361): add r361 report, roadmap result and known-simplifications entry`
