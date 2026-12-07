# Lume r360 Report — `lume.ui.shell.EmptyState` 空状态组件（纯 JS runtime + 消费方 app + host harness + 文档，零固件改动）

## 0. 开场基线与工作树状态

开场命令与原始输出：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
ed7e3756 (HEAD -> main, origin/main) docs(r359): add r359 report, roadmap result and known-simplifications entry
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.6G  93% /
```

基线 `HEAD` 为 `ed7e3756`（r359 收口），与 `origin/main` 同步（`0/0`），跟踪文件干净；根分区使用率 93%（剩余 3.6G），本轮不跑 `idf.py build` 与 esp32sim。

---

## 1. 源码实证与设计边界

动代码前实证无重复组件并核对 `prelude.js` / `runtime/shell.js` 真实契约（原始输出）：

```text
$ grep -n "EmptyState\|emptyState" runtime/shell.js runtime/types/lume.d.ts || true
(empty)

$ grep -n "function Button\|function Text\|function View\|backgroundColor\|function dispose" firmware/components/lume-engine/prelude/prelude.js runtime/shell.js
firmware/components/lume-engine/prelude/prelude.js:1447:function View(props, children) {
firmware/components/lume-engine/prelude/prelude.js:1460:function Text(props) {
firmware/components/lume-engine/prelude/prelude.js:1526:function Button(props) {
runtime/shell.js:768:  function dispose(id) {
runtime/shell.js:1401:  function TextField(p) {
runtime/shell.js:3595:  function disposeSkeleton(entry) {
runtime/shell.js:4630:  function disposeAvatar(entry) {
```

### 实证核对与设计要点

| 检查项 | 真实源码位置 | 实证结果与处理 |
|---|---|---|
| 无重复 `EmptyState` 实现 | `runtime/shell.js`, `runtime/types/lume.d.ts` | `grep` 为空，零重复实现。 |
| 样式键名实证 | `firmware/components/lume-engine/prelude/prelude.js:1319-1406` | Lume 样式使用 `style.background`（非 `backgroundColor`），`padding` / `borderRadius` / `fontSize` 均要求整数像素；`EmptyState` 对正有限数值做 `Math.max(1, Math.round(raw))`，`borderRadius = Math.floor(badgeSize / 2)`，非有限或 `<= 0` 安全回退默认值（`badgeSize=96`、`padding=32`）。 |
| `Button` 真实签名 | `firmware/components/lume-engine/prelude/prelude.js:1526-1536` | 原生 `Button(props)` 接受 `title`（非 `label`）与 `onPress`，无内置 `variant` 字段。`EmptyState` 将 `action.label` 映射至 `Button({ title })`，按 `variant` 设色（`primary` 取 `accent` 底色；`secondary` 取 `surfaceAlt` 底色 + `1px` `textDim` 边框），宽度 `100%`、高度 `48px`（满足 `DESIGN-TOKENS.md` 48px 触控底线）。 |
| 根布局与子节点固定顺序 | `runtime/shell.js:4795-5005` | root 为 `NODE_VIEW`（`display: 'flex'`、`flexDirection: 'column'`、`justifyContent: 'center'`、`alignItems: 'center'`、`width: '100%'`、`height: '100%'`、`padding`、默认 `gap: 12`、`borderRadius: 0`、`scroll: 'none'`）。子节点严格按 `glyph badge（若有） -> title -> description（若有） -> actions（0..2 个 Button）` 排列；缺 `glyph` 时子节点数严格少 1。 |
| 零 Canvas / 零 timer / 零 effect / 零 `onPause` 订阅 | `runtime/shell.js:4795-5005`, `tests/r351_skeleton.js:417-421` | 全组件仅创建 `NODE_VIEW` / `NODE_TEXT` / `NODE_BUTTON`；所有颜色解析为 `#RRGGBB` 静态快照且显式传入 `borderRadius`/`padding`/`gap`，因此在 `prelude.js` 中不产生任何 `__ownedEffects` 订阅，也不注册 `lume.app.onPause` 或定时器。`shell.dispose(root)` 幂等释放所有子节点与 `root`（含 `__lume_dispatchRemove` 清理按键回调）。 |
| 目录与计数同步 | `examples/empty_state_demo/app.js`, `tools/playground/build.mjs`, `website/playground/page.js`, `website/playground/index.html` | 新增第 113 个 `examples/` 目录与第 108 个 catalog 条目（39 round + 69 square），同步 `tests/design_token_audit.js`（107 -> 108，68 -> 69 square）与 `tests/ws_echo.js`（107 -> 108），重生成 playground bundle 与 `website/examples.html`（108 cards）。 |

### 资源预算与固件范围

- **Canvas 占用：`0` px**（纯 `NODE_VIEW` / `NODE_TEXT` / `NODE_BUTTON`，零 `NODE_CANVAS`）。
- **Timer / Effect / `onPause` 增量：`0` / `0` / `0`**。
- **固件 / C / prelude 改动：`0` 行**（`git diff --stat -- firmware/ sdkconfig*` 为空）。

---

## 2. Host Harness 用例矩阵（`tests/r360_empty_state.js`，15/15 PASS）

| # | 用例 | 验证契约 |
|---|---|---|
| 1 | 导出、View root、默认参数、0 Canvas/timer/effect/`onPause` | `typeof lume.ui.shell.EmptyState === 'function'`，默认 `title='Nothing here'`、`padding=32`、`width='100%'`、`height='100%'`、`flexDirection='column'` 居中，1 个子节点，0 Canvas / 0 timers / 0 effects / 0 新增 `onPause` |
| 2 | 自定义 `padding` 与根布局 | 自定义 `padding: 20` 写入整数 `ATTR_PADDING`，居中列布局与 `width='100%'` 保持不变 |
| 3 | 子节点固定顺序 | `glyph` + `title` + `description` + 2 `actions` 时严格为 `[View(badge), Text(title), Text(desc), Button(0), Button(1)]` |
| 4 | `glyph` badge 渲染与缺省隐藏 | 默认 96x96 圆标（`radius=48`、`fontSize=round(96*0.42)=40`）；缺省或纯空白 `glyph` 时子节点数严格少 1 且不创建 badge `View` |
| 5 | 自定义 `badgeSize` 整数圆角与字号缩放 | `76 -> r=38, font=32`；奇数 `55 -> r=27, font=23`；小尺寸 `20 -> r=10, font=12`（不低于 `MIN_FONT=12`） |
| 6 | 可选 `description` 隐藏与显示 | 缺省 `description` 不创建第二行 `Text`；传入时在 `title` 下方渲染 `textDim` 文本 |
| 7 | 默认主题四色 tone 映射与对比墨色 | 实证默认主题无 `warning` 键：`neutral->surfaceAlt(#1C3449)+浅字#F2F7FB`、`info->accent(#40D8B0)+深字#07111D`、`warning->回退accent(#40D8B0)+深字#07111D`、`error->danger(#FF6B79)+深字#07111D` |
| 8 | 自定义主题 `warning` 令牌与未知 tone 回退 | `lume.theme.set` 显式提供 `colors.warning='#F59E0B'` 时优先采用；未知 tone 安全回退 `surfaceAlt` |
| 9 | `actions` 上限 2 项及 `variant` 默认/覆写 | 传入 3 项仅渲染前 2 个全宽 `48px` `Button`；默认首项 `primary`（`accent`）、次项 `secondary`（`surfaceAlt`+1px 边框）；显式 `variant` 覆写生效 |
| 10 | `actions` 点击回调真触发 | 通过 `__lume_dispatchPress(btnId)` 真正触发两个按钮 `onPress`，各自计数准确递增（2 / 1） |
| 11 | 非数组 / 空数组 / 坏项 `actions` 降级 | `null`/字符串/对象/`[]`/含 `null`/缺 `label`/空白 `label` 均不抛异常，仅渲染合法项 |
| 12 | 缺省/坏 `props` 与非法 `badgeSize`/`padding` | `undefined`/`null`/数字/数组及 `NaN`/`Infinity`/`0`/`-10` 均零异常降级为 `badgeSize=96`、`padding=32`、`title='Nothing here'` |
| 13 | `shell.dispose(root)` 子树清理与幂等 | 移除根与全部后代、清理 `onPress`（dispose 后点击不触发）、二次调用幂等零消息 |
| 14 | `parent` 挂载与 `p.style` 覆写 | `parent` 透传生效，`style.background` 覆写生效 |
| 15 | 消费方 `examples/empty_state_demo/app.js` 冒烟 | 纯 ASCII、0 Canvas、3 场景轮换（`NO MESSAGES`/`NO RESULTS`/`OFFLINE`）、`TOGGLE ACTIONS` 显隐按钮、点击操作按钮计数递增、切换时 `dispose` 旧实例、缺 `shell.EmptyState` 时输出并渲染 `'empty state n/a'` |

---

## 3. 验证原始输出

### 3.1 新 Harness、回归 Harness 与 Audits

```text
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

$ node tests/r359_avatar.js
PASS r359_avatar 1 exports shell.Avatar with View root, default md 48px circle, 0 Canvas, 0 timers and 0 extra onPause
PASS r359_avatar 2 size presets sm/md/lg map to 32/48/72 px and font sizes 14/20/32
PASS r359_avatar 3 numeric sizes clamp to 24..96 and bad numbers degrade to 48 with {14,20,32} font scale
PASS r359_avatar 4 circle and rounded shapes compute integer borderRadius cleanly
PASS r359_avatar 5 initials truncate to 2 uppercase chars and empty whitespace falls through
PASS r359_avatar 6 label derives word initials (max 2) and explicit initials overrides label
PASS r359_avatar 7 src takes precedence over initials/label via Image spy and forwards storage ArrayBuffer
PASS r359_avatar 8 failed Image call falls back to initials and empty src never invokes Image
PASS r359_avatar 9 deterministic background color matches across repeated calls and varies across inputs
PASS r359_avatar 10 explicit color override applies directly with contrast ink and bad color degrades safely
PASS r359_avatar 11 single root-owned effect repaints bg/text/dot on lume.theme.set while preserving explicit color
PASS r359_avatar 12 status dot renders all 4 status colors at bottom-right with 8px minimum size
PASS r359_avatar 13 omitted or invalid status creates no dot child node
PASS r359_avatar 14 shell.dispose(root) removes subtree, tears down theme effect and is idempotent
PASS r359_avatar 15 existing single lume.app.onPause disposes all live avatars and stops theme updates
PASS r359_avatar 16 malformed props degrade to safe defaults without throwing
PASS r359_avatar 17 parent mounting and p.style override take highest priority
PASS r359_avatar 18 avatar_demo sizes/status/label/rounded, CYCLE STATUS, ROTATE, TOGGLE THEME and avatar n/a fallback
ALL 18 r359_avatar checks passed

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

$ node tests/design_token_audit.js | grep -E "^PASS|^AUDIT"
PASS catalog has 108 apps (39 round + 69 square)
PASS self-check catches all 4 violation types and passes compliant fixture
PASS audited every catalog app via real prelude
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=108 violations=0 (round=0 square=0) accepted=164 (round=59 square=105)

$ node tests/wearable-spec-audit.js
lume: Card rendered without children or a11yLabel
Wearable-UI-SPEC audit: 108 apps
  primary CTA < 72px (G2 0.15D): 0 apps
  font-size levels > 3 (G1):      1 apps
  root padding < 40px (G1/G2):    8 apps

worst primary-CTA offenders (first 20):

font-level >3 (first 20):
  watchface [round] 4 levels: 14,20,32,48

$ node tests/ws_echo.js
PASS stub API existence (8/8 lume.* paths + GOT_IP)
PASS honest defaults (no preset -> _connect -3 / state 0; scoped preset only)
PASS return codes (-1 URL / -1 third / -1 bad data / 0 send / 0 close)
PASS prelude callbacks: open -> async text echo -> binary echo -> close
PASS app full flow (GOT_IP -> connect -> send -> echo -> received)
PASS honest app without preset (no GOT_IP -> no connection attempt)
PASS registration metadata (108 apps / square / ASCII icon / generated artifacts)
PASS ASCII-only UI literals

$ total=0; fails=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "SWEEP total=$total fails=$fails"
SWEEP total=183 fails=0
```

### 3.2 CLI、Contract、Composition、Docs、Website 与幂等性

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
ℹ duration_ms 12548.593653

$ node tools/lume/lume.js check examples/empty_state_demo --no-emu
lume check examples/empty_state_demo

[PASS] bundle   121334 bytes (42 ms)
[PASS] composition 108 playground (39 round + 69 square), 0 problems
[PASS] contract 40 namespaces (91 JS, 259 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (14 ms)
[PASS] composition 108 playground (39 round + 69 square), 0 problems
[PASS] contract 40 namespaces (91 JS, 259 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (91 JS, 259 d.ts, 0 warning(s))

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 108 apps

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (227 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (108 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 227 catalog entries, 227 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/empty_state_demo.js > /tmp/a && \
  node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/empty_state_demo.js > /tmp/b && \
  diff /tmp/a /tmp/b && cat /tmp/a && echo IDEMPOTENT=OK
0bb63faebfb8798b9cce0df2a1cd039f4566b2b5f02e059d5fc2e571ce60ea4d  website/playground/sources/empty_state_demo.js
IDEMPOTENT=OK

$ git diff --stat -- firmware/ sdkconfig*
(empty)

$ git diff --stat -- runtime/shell.js runtime/types/lume.d.ts
 runtime/shell.js        | 211 ++++++++++++++++++++++++++++++++++++++++++++++++
 runtime/types/lume.d.ts |  39 +++++++++
 2 files changed, 250 insertions(+)
```

ASCII 检查：`examples/empty_state_demo/app.js` 0 非 ASCII，`tests/r360_empty_state.js` 0 非 ASCII，`runtime/shell.js` 0 非 ASCII，`runtime/types/lume.d.ts` 本轮新增 diff 0 非 ASCII。

---

## 4. 已知简化与待接板验收项（详见 `docs/KNOWN-SIMPLIFICATIONS.md`）

- **`warning` 主题令牌缺省回退**：默认主题不含 `warning` 键；`EmptyState` 在 `tone === 'warning'` 时优先读取 `lume.theme.get().colors.warning`，缺失时回退至 `accent`（`#40D8B0`）。
- **静态主题快照（零 effect / 零 timer）**：按本轮契约，`EmptyState` 保持纯布局、零 timer、零 effect、零新增 `lume.app.onPause` 订阅；颜色在构造时从 `lume.theme.get().colors` 快照解析为 `#RRGGBB` 常量，动态切主题场景由调用方通过 `shell.dispose(root)` 重建。
- **验证口径**：No on-device or emulator acceptance — 纯 host harness + `--no-emu` + playground 快照验证，未跑 `idf.py build` 与 esp32sim，CO5300 AMOLED 实屏居中观感、按钮视觉层次与圆标对比度留待接板验收。

---

## 5. `lume.theme.get().colors` 真实键名清单与提交拆分

### `lume.theme.get().colors` 实证键名（`runtime/shell.js:9-11` `nativeThemeSet`）

默认主题共 **9** 个真实键：

| 键名 | 默认值 | `EmptyState` 使用位置 |
|---|---|---|
| `bg` | `#07111D` | 高亮 badge（`info`/`warning`/`error`）的深色对比前景墨色 |
| `primary` | `#07111D` | （默认主题主底色键，本组件未直接使用） |
| `surface` | `#132435` | `EMPTY_STATE_FALLBACK` 保留键 |
| `surfaceAlt` | `#1C3449` | `tone='neutral'` badge 底色、`secondary` 按钮底色 |
| `text` | `#F2F7FB` | `title` 文本色、深色 badge（`neutral`）浅色前景墨色 |
| `textDim` | `#9EB3C6` | `description` 文本色、`secondary` 按钮 1px 边框色 |
| `accent` | `#40D8B0` | `tone='info'` badge 底色、`tone='warning'` 缺省回退色、`primary` 按钮底色 |
| `danger` | `#FF6B79` | `tone='error'` badge 底色 |
| `success` | `#40D8B0` | （本组件未直接使用） |

> 注：`warning` **不在**默认 `nativeThemeSet` 的 9 个键中；`EmptyState` 先检查 `cols.warning` 是否合法 `#RRGGBB`，缺失时回退 `accent`（`#40D8B0`）。

### 提交拆分（本地提交，未推送）

1. `feat(r360): add lume.ui.shell.EmptyState component`
2. `test(r360): add host harness for shell.EmptyState`
3. `feat(r360): add empty_state_demo example and register 108th catalog entry`
4. `chore(r360): regenerate playground bundles and examples gallery for empty_state_demo`
5. `docs(r360): declare EmptyState in lume.d.ts and regenerate api.html`
6. `docs(r360): add r360 report, roadmap result and known-simplifications entry`
