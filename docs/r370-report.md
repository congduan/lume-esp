# Lume r370 Report — `lume.ui.shell.Rating` 星级评分条（纯 JS runtime + 消费方 app + host harness + 文档，零固件改动）

## 0. 开场基线与工作树状态

开场命令与原始输出（原样）：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
9defbbd8 (HEAD -> main, origin/main) docs(r369): add r369 report, roadmap result and known-simplifications entry
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.4G  93% /
```

基线 `HEAD = 9defbbd8`（r369 收口），与简报一致。`HEAD...origin/main` 为 `0 0`：本地与 `origin/main` 同步，无前进、无需 `git pull`，跟踪文件干净；根分区 93%（剩余 3.4G）。按简报不跑 `idf.py build`、不跑 esp32sim emu，只跑 Node 校验链。

## 1. 动手前实证（源码是唯一真相）

### 1.1 无重复实现

```text
$ grep -n "function Rating\|shell.Rating\|function Stars" runtime/shell.js runtime/types/lume.d.ts || echo "(no matches)"
(no matches)
```

`runtime/shell.js` 与 `runtime/types/lume.d.ts` 均无 `Rating` / `Stars` 实现或声明。

### 1.2 零 Canvas（纯 View + Text）与固件字形实证

- **Canvas API 检查**（`firmware/components/lume-engine/prelude/prelude.js:1679-1785`）：`Canvas` 仅提供 `clear`、`fillRect`、`line`、`polyline`、`retainPath`、`retainSegments`、`drawPath`、`retainImage`、`drawImage`、`circle`、`fillCircle`、`ellipse`、`fillEllipse`、`arc`（线宽 `1..16`）、`text`；**无** `polygon` / 填充路径原语。若用 Canvas 画 5–10 颗五角星需额外分配 `__canvasBytes` PSRAM 预算与 1 个 Canvas owned effect。
- **固件字体 ASCII `'*'` 字形实证**：检查 LVGL 内置 Montserrat 字体表（`firmware/components/lvgl/src/font/lv_font_montserrat_{10,12,14,16,18,20,22,24,26,28,30,32,34,36,38,40,42,44}.c`）：
  ```text
  firmware/components/lvgl/src/font/lv_font_montserrat_14.c:1696:        .range_start = 32, .range_length = 95, .glyph_id_start = 1,
  firmware/components/lvgl/src/font/lv_font_montserrat_20.c:2722:        .range_start = 32, .range_length = 95, .glyph_id_start = 1,
  firmware/components/lvgl/src/font/lv_font_montserrat_32.c:5717:        .range_start = 32, .range_length = 95, .glyph_id_start = 1,
  ```
  全系列固件字体均覆盖完整可打印 ASCII `32..126`（含 `'*'` = `0x2A` = 42），无 r64 式非 ASCII 豆腐块风险。
- **最终选型**：采用更省资源的**纯 View + Text**实现（零 Canvas、零 PSRAM 预算、零 timer、零 effect、零额外 `onPause` 订阅）。

### 1.3 主题键、View `onPress` 与结构性回归实证

- **主题 9 键**（`runtime/shell.js:9-11`）：`bg/primary/surface/surfaceAlt/text/textDim/accent/danger/success`（**无 `warning`**）。`RatingTone = 'accent' | 'success' | 'danger'`，非法 tone 回落 `'accent'`（不抛）；全部颜色（含 `style.background` / `style.borderColor` 主题键）在构造期解析为 `#RRGGBB` 字面量。
- **View `onPress` 契约**（`prelude.js:1451`）：`View` 直接支持 `props.onPress`（写入 `__pressHandlers[id]` 并注册 `lume.setPressEvent(id)`），`__lume_dispatchRemove(id)` 会移除对应 handler。
- **结构性回归（`tests/r351_skeleton.js:417-421`）**：该用例对 `function Skeleton(p)` 到 `shell.StatusBar = StatusBar;` 之间的 `shell.js` 源码做 `includes('onPause')` 断言；新增 `Rating` 注释使用 `pause hooks` 避开误伤。

## 2. 组件实现（`runtime/shell.js`，零 C / 零 prelude 改动）

- **空/坏输入与参数校验**：
  - `props` 缺省（`undefined`/`null`）或非对象/数组 → 返回合法空 `View`（`width: 0, height: 0, borderRadius: 0, scroll: 'none'`，0 子节点，不抛，可幂等 `dispose`）。
  - `{}` → 默认 5 颗 24x24 暗星（`value: 0, max: 5, size: 24, gap: 6, tone: 'accent', interactive: false`）。
  - `max` 非整数或不在 `1..10` → `RangeError`；`size` 非有限数或不在 `12..48` → `RangeError`；`value` 非有限数按 `0` 处理并 clamp 到 `[0, max]`；`tone` 非法值回落 `'accent'`；`gap` 默认 `Math.max(2, Math.round(size * 0.25))`（支持显式 `gap >= 0`，含 `0`）；`onRate` 非函数视为未传。
- **分数填充与半星色混合**：
  - `fullCount = Math.floor(clamped)` 颗星使用 `tone` 色（`#RRGGBB`）。
  - `hasHalf = clamped < max && (clamped - fullCount) >= 0.5` 时，第 `fullCount` 颗星渲染为 `'*'` 并着色为 `textDim` 与 `tone` 的 50% sRGB 中点色 `ratingBlendHex(dimHex, toneHex)`（例如默认主题下 `#9EB3C6` 与 `#40D8B0` 混合为 `#6FC5BB`，严格区分于实心与空心）。
  - 其余星使用 `textDim`。
- **布局与交互**：
  - 每颗星为固定 `size`x`size` 的 `View` 槽，显式设置 `style.x = k * (size + gap)`、`y: 0`、`borderRadius: 0`、`scroll: 'none'`，内含居中 `Text('*')`（`fontSize = Math.max(12, Math.round(size * 0.8))`，保证即便 `size = 12` 仍满足 `>= 12px` 字号红线）。
  - root 显式 `width = size * max + gap * (max - 1)`（除非调用方传正有限 `props.width` 或 `style.width`，且 `props.width` 优先于 `style.width`），`height = size`。
  - `interactive: true` 且 `typeof onRate === 'function'` 时，第 `k` 颗槽挂 `onPress` 触发 `onRate(k + 1)`（1 起）；`interactive: false` 或未传有效 `onRate` 时零 press handler。组件不持有内部 signal，纯受控快照。
- **dispose 与 `onPause` 说明**：
  - `shell.dispose(root)` 设 `disposed = true`，对全部槽 `View`、`Text` 与 `root` 调用 `__lume_dispatchRemove` 并 `lume.removeChild(root)`，同时注销所有 `onPress` handler，重复调用幂等。
  - **为何无需新增 `lume.app.onPause` 订阅**：组件无任何 timer、动画循环、signal effect 或后台异步资源，应用进入 `PAUS` 时不存在需要暂停或释放的运行期活动资源，因此零额外 `onPause` 订阅。
- **类型与文档**：`runtime/types/lume.d.ts` 补齐 `RatingTone`、`RatingProps`（逐字段 JSDoc）与 `function Rating`，重生成 `website/api.html`（函数条目 **236 -> 237**；`gen_api_docs.py` 仅统计命名空间函数，以工具实测值为准）。

## 3. 消费方示例与目录注册

- `examples/rating_demo/app.js`（第 **123** 个 examples 目录，第 **118** 个 catalog 条目）：
  - 前 98 行逐字复刻 `examples/gauge_demo/app.js` 的 r230 自适应 shim（`SHIM_DIFF=0`）；
  - 三组评分通过 `CYCLE` 切换：`PRODUCT`（5 星 4.5，只读）、`SERVICE`（5 星 `interactive: true`，点击第 k 颗实时回显 `RATED k/5`）、`SCORE`（10 星，`max: 10`，默认 `size: 20`）；
  - `SIZE` 在 `size: 20` 与 `size: 32` 间切换展示布局重算（10 星下总宽 245px / 392px，均落在 400px 安全区内）；
  - `TONE` 在 `accent`/`success`/`danger` 间循环；
  - 全部按钮 128x48（满足 `>=48x48` 触控红线），全部字号 `>=13px`，纯 ASCII 文案，缺 `shell.Rating` 时输出 `'rating n/a'` 并渲染兜底文案。
- 目录注册与守卫同步：`tools/playground/build.mjs`（118 apps）、`website/playground/page.js`（square，`RT` ASCII icon）、`website/playground/index.html`（新增 `apps/rating_demo.js` script tag）；重生成 `website/examples.html`（118 cards）与 `website/playground/{apps,sources}/*`；同步守卫 `tests/design_token_audit.js`（117 = 39+78 → 118 = 39+79，`audited === 118`，0 violations、0 新增 ACCEPTED 例外）与 `tests/ws_echo.js`（117 → 118）。

## 4. 验证（逐条原始输出）

### 4.1 新 harness、回归、设计令牌审计与元数据守卫

```text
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
PASS catalog has 118 apps (39 round + 79 square)
PASS self-check catches all 4 violation types and passes compliant fixture
PASS audited every catalog app via real prelude
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=118 violations=0 (round=0 square=0) accepted=181 (round=59 square=122)

$ node tests/ws_echo.js
PASS stub API existence (8/8 lume.* paths + GOT_IP)
PASS honest defaults (no preset -> _connect -3 / state 0; scoped preset only)
PASS return codes (-1 URL / -1 third / -1 bad data / 0 send / 0 close)
PASS prelude callbacks: open -> async text echo -> binary echo -> close
PASS app full flow (GOT_IP -> connect -> send -> echo -> received)
PASS honest app without preset (no GOT_IP -> no connection attempt)
PASS registration metadata (118 apps / square / ASCII icon / generated artifacts)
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
ℹ duration_ms 11238.395536

$ node tools/lume/lume.js check examples/rating_demo --no-emu
lume check examples/rating_demo

[PASS] bundle   172527 bytes (68 ms)
[PASS] composition 118 playground (39 round + 79 square), 0 problems
[PASS] contract 40 namespaces (101 JS, 269 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (23 ms)
[PASS] composition 118 playground (39 round + 79 square), 0 problems
[PASS] contract 40 namespaces (101 JS, 269 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
```

### 4.3 契约、文档、幂等、固件零改动与纯 ASCII 校验

```text
$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (101 JS, 269 d.ts, 0 warning(s))

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 118 apps

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (237 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (118 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 237 catalog entries, 237 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/rating_demo.js > /tmp/a && \
  node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/rating_demo.js > /tmp/b && \
  diff /tmp/a /tmp/b && echo IDEMPOTENT=OK && cat /tmp/a
IDEMPOTENT=OK
4cf9eae1da682a21dc49aec0d7a6db9353911b88b394e2856db622050756f4c2  website/playground/sources/rating_demo.js

$ git diff --stat -- firmware/ sdkconfig*
(empty)

$ grep -P '[^\x00-\x7F]' tests/r370_rating.js examples/rating_demo/app.js && echo "NON-ASCII FOUND" || echo "ASCII-ONLY OK"
ASCII-ONLY OK
```

补充实证：`ls -d examples/*/ | wc -l` = `123`（122 -> 123），`runtime/shell.js` 新增行 0 非 ASCII（`SHELL_DIFF_ASCII_OK`），r230 shim 与 `examples/gauge_demo/app.js` 前 98 行 `diff` 完全一致（`SHIM_DIFF=0`）。

## 5. 无真机 / 无模拟器验收

全部证据来自 host harness、`--no-emu` bundle check、playground 快照与静态契约检查；未跑 `idf.py build`（93% 磁盘），未跑 esp32sim，无物理板验收。CO5300 AMOLED 上 Montserrat `'*'` 字形在不同 `size`（12–48px）槽位中的垂直基线居中、半星 50% sRGB 混色在 OLED 暗底上的区分度，以及 `interactive: true` 下 20–32px 星槽在 CST9220 电容触控上的点击手感均 deferred to board bring-up。

## 6. 中断状态

无中断：所有 §3 验证项均已执行且通过；未 stash 任何已验证工作；未 push（下一轮主控独立复测后推送）。
