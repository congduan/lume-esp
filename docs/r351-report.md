# Lume r351 Report — `lume.ui.shell.Skeleton` 骨架屏加载占位

## 0. 开场基线与无重复实现实证

开场命令与原始输出：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
e1cfcb6b (HEAD -> main, origin/main) docs(r350): add r350 report, roadmap result and known-simplifications entry
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.7G  93% /
```

基线 `HEAD` 为 `e1cfcb6b`，与 `origin/main` 完全同步（`0/0`），工作区干净；根分区使用率 93%（剩余 3.7G），本轮纯 JS runtime 改动不跑完整固件 `idf.py build` 与 `esp32sim`。

无重复实现实证（开工前 grep）：

```text
$ grep -n "Skeleton\|Shimmer\|Placeholder" runtime/shell.js runtime/types/lume.d.ts || echo "(no matches, exit=$?)"
(no matches, exit=1)
```

---

## 1. 源码实证与设计边界

动代码前核对真实实现：

| 检查项 | 真实源码位置 | 实证结果 |
|---|---|---|
| 无同类骨架屏组件 | `runtime/shell.js`, `runtime/types/lume.d.ts` | `grep` 返回 0 条匹配（exit 1），无重复实现。 |
| 定时器真实签名 | `firmware/components/lume-engine/prelude/prelude.js:570-574` | 全局无 `setInterval`/`setTimeout`，定时器在 `lume.system.setInterval` / `clearInterval` / `setTimeout` / `clearTimeout`；`__lume_tick()` 在 `:609` 跳过过期重复 tick（无连发），故 shimmer 用 `lume._nowMs() - startMs` 推进相位与 `shimmerCount` 计数，大步假时钟推进同样精确。 |
| 主题配色与响应式订阅 | `prelude.js:376-466`; `runtime/shell.js:6-30` | `lume.theme.onChange` 不存在；`lume.theme.get()` 读取响应式信号 `__theme()`，默认键含 `surface` (`#132435`)、`textDim` (`#9EB3C6`)。在 `root` 上挂单条 `effect(...)`（并登记到 `__ownedEffects[root]`）同时订阅 `lume.theme.get()` 与 `phase()`，theme 变更立即重算 8% 混合色并更新全部占位块 `ATTR_BG_COLOR`。 |
| `View` 样式字段与 spacing 继承 | `prelude.js:1282-1445`; `runtime/shell.js:34-60` | 背景色字段为 `style.background`（非 `backgroundColor`），尺寸接受非负整数 px 或 `'0%'..'100%'`；`shell.js` 的 `View` 包装会在 `padding`/`gap` 缺省时注入 `theme.spacing`，因此 root、avatar 列容器与所有占位块显式设 `padding: 0` 与 `gap`。 |
| `shell.dispose` 与 `lume.app.onPause` | `runtime/shell.js:76, 597, 643-646` | 既有单一模块级 `lume.app.onPause` 订阅在 `:597` 统一清场。新增模块级 `skeletons = []` 列表，将 `skeletons.slice().forEach(disposeSkeleton)` 一行式并入 `:597`（零新增 `onPause` 订阅），同时注册 `cleanups[root]` 供 `shell.dispose(root)` 幂等清理（停定时器、解绑 effect、从 `skeletons` 摘除、`lume.removeChild(root)`）。 |
| Catalog 计数守卫与 `r166_guard` | `tests/design_token_audit.js:146,449`; `tests/ws_echo.js:220,238`; `tests/lib/r166_guard.js:44-45` | `runtime/shell.js` 与 `runtime/types/lume.d.ts` 已在 `r166_guard` 白名单内（无需修改 `r166_guard.js`）；新增第 101 个 catalog 条目 `skeleton_demo`（39 round + 62 square）需同步 `tools/playground/build.mjs`、`website/playground/page.js`、`website/playground/index.html`、`tests/design_token_audit.js` 与 `tests/ws_echo.js`。 |

### Canvas 预算与固件范围

- **Canvas 占用：`0` px**（全部占位块均为纯 `View`，零 `NODE_CANVAS`）。
- **固件 / C / prelude 改动：`0` 行**（`git diff --stat -- firmware/ sdkconfig*` 为空）。

---

## 2. Host Harness 用例矩阵（`tests/r351_skeleton.js`，14/14 PASS）

| # | 用例 | 验证契约 |
|---|---|---|
| 1 | 导出、View 根、0 Canvas、零交互 | `typeof lume.ui.shell.Skeleton === 'function'`，返回 `NODE_VIEW` 节点 id，0 Canvas，0 `press` / 非根节点 `gesture` 事件 |
| 2 | 默认 `'lines'` 预设 | 3 条 text 占位块，宽 `100% / 100% / 60%`，高 `14px`，圆角 `4px`，列布局 `gap=8` |
| 3 | `'card'` 预设 | 首块 `100% x 96px`（`radius=12`）rect + 3 条 text（`100% / 100% / 60%`），自定义 `gap` 生效 |
| 4 | `'avatar'` 预设 | 横向 flex 行：`48x48` circle（`radius=24`）+ `flexGrow:1` 纵向列内 3 条 text（`100% / 100% / 60%`） |
| 5 | `'custom'` 预设与非 custom 忽略 `items` | 严格按 `items` 顺序渲染 `circle`/`rect`/`text`；空 `items: []` 返回合法空 `View` 且 0 timer；非 `'custom'` 忽略 `items` |
| 6 | `shimmerMs > 0` 单定时器颜色呼吸 | spy 校验 4 块 `'card'` 仅 1 次 `setInterval`；半周期到达高亮色（22% 混合），整周期回到底色（8% 混合）且持续运行 |
| 7 | `shimmerMs === 0` 静态零定时器 | spy 断言 `setInterval` 调用次数为 `0`，推进 10s 无任何 bridge 消息 |
| 8 | `shimmerCount > 0` 满遍自动停表 | `shimmerMs: 400, shimmerCount: 2`：750ms 仍运行，800ms 自动 `clearInterval` 一次并回落精确底色，后续无更新 |
| 9 | 默认 8% 主题混合色与 live `theme.set` 重绘 | 校验 `textDim` 8% 叠 `surface` 精确 RGB 值，`lume.theme.set` 后实时重绘所有块 |
| 10 | 显式 `color` 直用与 theme 隔离 | 传入 `#2A3B4C` 直接使用且不受 `theme.set` 覆盖，shimmer 仍按亮度方向呼吸并返回原色 |
| 11 | `shell.dispose(root)` 完整清理与幂等 | 停 interval、移除 root 及子树、dispose 后 `theme.set`/tick 零 `setAttr` 泄漏、二次调用幂等 |
| 12 | `lume.app.onPause`（PAUS）共线清理 | 源码断言 `Skeleton` 未新增 `onPause` 订阅；PAUS 一次清掉 2 个共存实例的定时器与子树，后续 `dispose` 无副作用 |
| 13 | 坏参健壮性 | 缺省/`null`/原始值/数组 props、未知 preset、非数组 `items`、含 `null`/`undefined`/非法尺寸项、负/`NaN`/`Infinity` `shimmerMs` 均不抛异常且非法 `shimmerMs` 0 timer |
| 14 | 消费方 `examples/skeleton_demo/app.js` 冒烟 | 初始 `card` 骨架态 -> 1500ms 切真实 `shell.Card` 并释放定时器 -> `RELOAD` 重入加载 -> `CYCLE PRESET` 轮换 `card/lines/avatar` -> 缺 `shell.Skeleton` 输出 `'skeleton n/a'` |

---

## 3. 验证原始输出

### 3.1 `runtime/` Diff、API 文档与契约检查

```text
$ git diff --stat -- runtime/shell.js runtime/types/lume.d.ts
 runtime/shell.js        | 225 +++++++++++++++++++++++++++++++++++++++++++++++-
 runtime/types/lume.d.ts |  48 +++++++++++
 2 files changed, 271 insertions(+), 2 deletions(-)

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (222 entries)

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (86 JS, 254 d.ts, 0 warning(s))

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 101 apps
```

### 3.2 Host Harnesses 与全量 `tests/*.js` Sweep

```text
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

$ node tests/r350_tooltip.js
PASS r350_tooltip 1 exports shell.Tooltip returning idempotent close() with 0 Canvas nodes
PASS r350_tooltip 2 missing/empty text and invalid props throw TypeError
PASS r350_tooltip 3 durationMs throws RangeError on non-integer/out-of-range; auto 1800/2600 and 0 manual
PASS r350_tooltip 4 auto placement picks side with most room (top/bottom/right/left + tie) on 480x480 square
PASS r350_tooltip 5 auto placement stays strictly inside 466x466 round inscribed safe square [76..389]
PASS r350_tooltip 6 preferred placement flips to opposite side on overflow and centers if all 4 overflow
PASS r350_tooltip 7 showArrow:false omits arrows; modal:false has no mask and modal:true adds 0.35 mask
PASS r350_tooltip 8 singleton replacement closes prior tooltip cleanly and prevents coexistence
PASS r350_tooltip 9 auto-dismiss runs 180ms opacity fade-out and handles missing lume.anim gracefully
PASS r350_tooltip 10 PAUS clears active tooltip and bubble tap closes once without double onClose
PASS r350_tooltip 11 theme color updates repaint Tooltip text and surface reactively
PASS r350_tooltip 12 rapid 5x Tooltip opens keep exactly 1 live bubble and 0 Canvas nodes
PASS r350_tooltip 13 tooltip_demo card tap, SHOW ALL singleton replace, CLOSE idempotency, and n/a fallback
ALL r350_tooltip CHECKS PASSED (13 cases)

$ node tests/r349_badge_pill.js
PASS r349_badge_pill 1 exports Badge and Pill returning numeric node ids without Canvas
PASS r349_badge_pill 2 Badge value formatting (3, 0, undefined/null dot, 150->99+, 99->99, safe fallbacks)
PASS r349_badge_pill 3 Badge dot:true ignores value/max and renders 8x8 circle with no Text child
PASS r349_badge_pill 4 Badge visible:false sets ATTR_VISIBLE=0 and anchor sets absolute x/y
PASS r349_badge_pill 5 Pill renders text and throws TypeError on missing/non-string/empty text
PASS r349_badge_pill 6 Pill tone resolves from lume.theme.get().colors and repaints on theme.set
PASS r349_badge_pill 7 Pill fill solid vs soft uses ATTR_BG_COLOR without ATTR_OPACITY
PASS r349_badge_pill 8 Pill size tiers map height, bundled font face (14/14/20) and horizontal padding
PASS r349_badge_pill 9 Pill maxChars truncates ASCII length > maxChars with ".." and leaves exact limit intact
PASS r349_badge_pill 10 Pill icon:"dot" prepends dot View child; icon:undefined has Text only
PASS r349_badge_pill 11 multiple Badges and Pills coexist with distinct ids and reactive getters
PASS r349_badge_pill 12 repeated Badge calls leave lume.theme.get() unchanged and leak no top-level symbols
PASS r349_badge_pill 13 badge_pill_demo interactive buttons and shell n/a fallback guard
ALL r349_badge_pill CHECKS PASSED (13 cases)

$ total=0; fails=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "SWEEP total=$total fails=$fails"
SWEEP total=175 fails=0
```

`tests/design_token_audit.js` 摘要（含在 175 项全量 sweep 内）：

```text
PASS catalog has 101 apps (39 round + 62 square)
PASS self-check catches all 4 violation types and passes compliant fixture
PASS audited every catalog app via real prelude
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=101 violations=0 (round=0 square=0) accepted=164 (round=59 square=105)
```

### 3.3 CLI 单测、`lume check --no-emu`、站点校验与 Playground 幂等

```text
$ npm test --prefix tools/lume
ℹ tests 121
ℹ suites 0
ℹ pass 121
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 11207.583982

$ node tools/lume/lume.js check examples/skeleton_demo --no-emu
lume check examples/skeleton_demo

[PASS] bundle   97054 bytes (52 ms)
[PASS] composition 101 playground (39 round + 62 square), 0 problems
[PASS] contract 40 namespaces (86 JS, 254 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (17 ms)
[PASS] composition 101 playground (39 round + 62 square), 0 problems
[PASS] contract 40 namespaces (86 JS, 254 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ python3 scripts/check_website.py
examples.html gallery up to date (101 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e960e097, 4/4 files ok)
API: 222 catalog entries, 222 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/skeleton_demo.js > /tmp/a && \
  node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/skeleton_demo.js > /tmp/b && \
  diff /tmp/a /tmp/b && cat /tmp/a && echo IDEMPOTENT=OK
57eb53747492f0acfd1a6466e85aaffcfe9e0c1a2c9689b2d9483f82185e734d  website/playground/sources/skeleton_demo.js
IDEMPOTENT=OK

$ git diff --stat -- firmware/ sdkconfig*
(empty)
```

手写代码零非 ASCII 校验：

```text
runtime/shell.js: added_non_ascii=0 (full file: 0)
runtime/types/lume.d.ts: added_non_ascii=0
examples/skeleton_demo/app.js: non_ascii_bytes=0
tests/r351_skeleton.js: non_ascii_bytes=0
tests/design_token_audit.js: added_non_ascii=0
tests/ws_echo.js: added_non_ascii=0
tools/playground/build.mjs: added_non_ascii=0
```

---

## 4. 设计取舍与已知简化

1. **颜色呼吸替代渐变扫光**：LVGL bridge 无 `linear-gradient` 属性且禁用 Canvas，故 shimmer 采用单一 `lume.system.setInterval` 驱动余弦相位，在默认 8% 底色（`textDim` 叠 `surface`）与 22% 高亮色之间同步更新各占位块 `ATTR_BG_COLOR`；不调用 `lume.anim` 以避免引入额外 16ms `__animTimer`，确保每实例严格至多 1 个 interval timer（`shimmerMs === 0` 或空 `items: []` 时严格 0 timer）。
2. **基于时钟差值的相位与次数判定**：`elapsed = lume._nowMs() - startMs` 避免 20ms tick 跳过漏帧导致的计数漂移；满 `shimmerCount * shimmerMs` 后自动 `clearInterval` 并将占位块落回精确底色。
3. **单一 owned effect + 共享 `onPause`**：所有占位块共享挂在 `root` 上的单条 `effect`，`shell.dispose(root)` 与既有 `lume.app.onPause` 回调（`runtime/shell.js:597`）均经 `disposeSkeleton()` 停表、解绑 effect、移除子树，防止 dispose 后残留定时器或主题变更写死节点。
4. **未覆盖范围**：未改任何固件 / prelude / CLI / `sdkconfig` 代码，未跑 `idf.py build` 与 `esp32sim`，未新增 `tools/emu/layout_expectations.json` 条目（与 `tooltip_demo`/`badge_pill_demo`/`accordion_demo` 口径一致）。

---

## 5. 验证口径边界（无模拟器 / 无真机验收）

本轮为纯 JS runtime + `.d.ts` + host harness + 消费方示例 + playground 快照改动，**零固件改动**（`git diff --stat -- firmware/ sdkconfig*` 为空）。全部验证均在宿主机 Node.js 环境完成（`tests/*.js` 175/175、`npm test --prefix tools/lume` 121/121、`lume check --no-emu`、`lume contract`、`lume composition`、`check_website.py` 与两轮 playground 幂等）；**未运行 esp32sim，也未进行真机上板验收**，CO5300 AMOLED 上 8%/22% 灰阶对比度与呼吸观感留待接板验收。
