# Lume r355 Report — `lume.ui.shell.Divider` 分割线（纯 JS runtime + 消费方 app + host harness + 文档，零固件改动）

## 0. 开场基线与工作树状态

开场命令与原始输出：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
f1d5f1f8 (HEAD -> main, origin/main) docs(r354): add r354 report, roadmap result and known-simplifications entry
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.6G  93% /
```

基线 `HEAD` 为 `f1d5f1f8`（r354 收口），与 `origin/main` 同步（`0/0`），跟踪文件干净；根分区使用率 93%（剩余 3.6G）。工作区内存在两处不属于本轮的预置未跟踪文件（`docs/WEARABLE-UI-SPEC.md`、`tests/wearable-spec-audit.js`），本轮保持原样未触动。

---

## 1. 源码实证与设计边界

动代码前核对无重复实现（原始输出）：

```text
$ grep -n "Divider\|divider\|Separator\|HorizontalRule" runtime/shell.js runtime/types/lume.d.ts
runtime/shell.js:3253:    var dividerY = Math.max(0, itemHeight - 1);
runtime/shell.js:3255:    var headerTextY = Math.max(0, Math.floor((dividerY - headerTextH) / 2));
runtime/shell.js:3269:          x: 0, y: dividerY, width: innerWidth, height: 1,
runtime/shell.js:3298:    var stickyDivider = View({ style: {
runtime/shell.js:3299:      x: 0, y: dividerY, width: innerWidth, height: 1,
runtime/shell.js:3307:    } }, [stickyText, stickyDivider]);
runtime/types/lume.d.ts:1173:     * divider row of height `itemHeight`. */
runtime/types/lume.d.ts:1593: * soc map); ADC2 GPIOs and board-specific dividers are out of scope. Each pin
```

### 实证核对与设计要点

| 检查项 | 真实源码位置 | 实证结果与处理 |
|---|---|---|
| 无重复 `Divider` 实现 | `runtime/shell.js`, `runtime/types/lume.d.ts` | 仅在 `ListView` 内部存在内联 `dividerY` / `stickyDivider` 1px `View` 写法，无 `shell.Divider` 导出。 |
| 纯 `View`、0 Canvas、0 固件/bridge 改动 | `runtime/shell.js` | `solid`（`margin === 0`）直接产出单个 `View`（`width`/`height` + `background` + `borderRadius: 0`）；`solid`（`margin > 0`）与 `inset` 为透明外框 `View`（承载 `padding` 留白与 `inset` 缩进）+ 1 个内线 `View`；`dashed` 为 `display: 'flex'` 容器 `View`（`gap: dashGap`）+ `Math.ceil(effLen / (dash + gap))` 个短 `View` 段（上限 512 防极端内存膨胀）。 |
| `shell.js` 包装版 `View` 间距防注入 | `runtime/shell.js:40-66` | 所有 `Divider` 创建的 `View` 均显式提供 `padding: 0`、`gap`、`borderRadius: 0`、`scroll: 'none'`，避免被 `spaced[id]` 注入主题 `spacing` 或触发 `prelude.js` 隐式圆角 effect。 |
| 颜色与单条 root owned-effect | `runtime/shell.js`, `prelude.js:1175-1204` | 缺省 `color` 读取 `lume.theme.get().colors.textDim`（缺省兜底 `'#9EB3C6'`），命名 token 支持 `colors[spec]` 与 `lume.theme.token(spec)`；仅在非静态 `#RRGGBB`（且未被 `p.style.background` 覆写）时在 `root` 挂**单条** `__ownedEffects[root]` effect，`lume.theme.set()` 时一次重绘所有着色节点（含 `dashed` 全部子段，子段自身 0 owned-effect）；静态 `#RRGGBB` 零 effect、免疫 `theme.set`。 |
| `dispose` 清理与 0 新增 `onPause` | `runtime/shell.js:768-771` | `Divider` 为无状态无 timer 装饰件，不注册任何 `lume.app.onPause`；`cleanups[root]` 依次对子段调用 `__lume_dispatchRemove(cid)`，对 `root` 调用 `__lume_dispatchRemove(root)` 解绑 owned effect 并调 `lume.removeChild(root)`，重复 `dispose(root)` 幂等。 |
| `examples/` 目录与 catalog 计数 | `examples/*/app.js`, `tools/playground/build.mjs`, `website/playground/page.js` | 新增第 `110` 个示例目录（第 `109` 个 `examples/*/app.js` / 第 `105` 个 catalog 条目，39 round + 66 square），同步 `tests/design_token_audit.js`（104 -> 105，65 -> 66）与 `tests/ws_echo.js`（104 -> 105）。 |

### Canvas 预算与固件范围

- **Canvas 占用：`0` px**（纯 `NODE_VIEW` / 示例含 `NODE_TEXT`、`NODE_BUTTON`，零 `NODE_CANVAS`）。
- **固件 / C / prelude 改动：`0` 行**（`git diff --stat -- firmware/ sdkconfig*` 为空）。

---

## 2. Host Harness 用例矩阵（`tests/r355_divider.js`，15/15 PASS）

| # | 用例 | 验证契约 |
|---|---|---|
| 1 | 导出、单 `View` 根、默认值、0 Canvas、0 `onPause` | `typeof lume.ui.shell.Divider === 'function'`，默认 `horizontal` + `solid` 产出单 `View`（`100%` 宽、`1px` 高、`textDim` `0x9EB3C6`、`borderRadius: 0`），0 Canvas、0 新增 `onPause` |
| 2 | `orientation` 朝向影响真实宽高 | `horizontal` vs `vertical` 互换拉伸轴（`ATTR_WIDTH_PCT` / `ATTR_HEIGHT_PCT`）与显式 `length`/`thickness`（`ATTR_WIDTH` / `ATTR_HEIGHT`） |
| 3 | `solid` 厚度 `1..8` 与 `#RRGGBB` | `thickness: 1..8` 与显式十六进制色精准写入 `ATTR_HEIGHT`/`ATTR_BG_COLOR` |
| 4 | `inset` 横竖两端缩进与零夹紧 | 默认 `12` px / 自定义 `inset` 写入 `ATTR_PAD_LEFT`/`RIGHT`（horizontal）或 `ATTR_PAD_TOP`/`BOTTOM`（vertical），显式 `length` 扣减 `2*inset` 并在 `2*inset > length` 时夹紧至 `0` |
| 5 | `dashed` 横竖段数与节奏 | `Math.ceil(length / (dash + gap))` 个纯 `View` 段，每段长 `dash`、厚 `thickness`、容器 `ATTR_GAP = gap` 与 `ATTR_FLEX_FLOW` 0/1，0 Canvas / 0 Text |
| 6 | `dashed` 缺省 `length` 推断与 `length: 0` | 从 `declared[parent]` 推断父宽/父高、回落 `__lumeScreen.w/.h`；`length: 0` 产出 0 段合法空容器 |
| 7 | `margin` 通过 `View` padding 留白 | 横向写 `ATTR_PAD_TOP`/`BOTTOM`、竖向写 `ATTR_PAD_LEFT`/`RIGHT`，容器交叉轴 `thickness + 2*margin`，内线厚度保持不变，覆盖 `solid`/`inset`/`dashed` |
| 8 | live theme `textDim` 与命名 token 单条 root effect 重绘 | `solid` / 命名 token `'accent'` / `dashed` 均仅在 `root` 挂 1 条 `__ownedEffects[root]`（`dashed` 子段 0 effect），`lume.theme.set()` 一次重绘所有着色节点；缺 `textDim` 兜底 `#9EB3C6` |
| 9 | 静态 `#RRGGBB` 零 effect 隔离主题 | `__ownedEffects[root]` 长度 0，后续 `lume.theme.set()` 零 `ATTR_BG_COLOR` 写入 |
| 10 | `shell.dispose(root)` 清理链与幂等 | 清理 `root` 与 `dashed` 全部子段、解绑 owned effect，重复调用仅删 1 次，dispose 后 `theme.set()` 零写入 |
| 11 | 缺省与非对象 `props` 健壮性 | `undefined`/`null`/`42`/`'horizontal'`/`[1,2]` 均不抛错，降级为默认 `horizontal` + `solid` |
| 12 | 数值校验带字段名 `RangeError` | `length`/`thickness`(1..8)/`inset`/`margin`/`dash`(1..32)/`gap`(1..32) 对负数、越界、浮点、`NaN`、`Infinity`、非数字均抛带字段名的 `RangeError`；合法边界全通过 |
| 13 | `color`/`orientation`/`variant` `TypeError` | 非字符串/空串/非法 `#` 十六进制 `color` 及非法 `orientation`/`variant` 均抛带字段名的 `TypeError` |
| 14 | `parent` 透传与 `p.style` 覆写 | `parent` 挂载正确；`p.style.background` 在单节点 `solid` 上优先生效且不再被主题覆写 |
| 15 | 消费方 `examples/divider_demo/app.js` 冒烟 | 纯 ASCII、0 Canvas、字号严格 `14/20/32`；`Card` 三种 variant + 横向 `Stack` 内 `vertical` 分割线、`CYCLE VARIANT` 轮换并 dispose 旧节点、`TOGGLE THEME` 实时重绘分割线、缺 `shell.Divider` 兜底 `'divider n/a'` |

---

## 3. 验证原始输出

### 3.1 `runtime/` Diff、API 文档与契约检查

```text
$ git diff --stat -- runtime/shell.js runtime/types/lume.d.ts
 runtime/shell.js        | 212 ++++++++++++++++++++++++++++++++++++++++++++++++
 runtime/types/lume.d.ts |  40 +++++++++
 2 files changed, 252 insertions(+)

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (224 entries)

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (88 JS, 256 d.ts, 0 warning(s))

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 105 apps
```

### 3.2 Host Harnesses 与全量 `tests/*.js` Sweep

```text
$ node tests/r355_divider.js
PASS r355_divider 1 exports shell.Divider returning View node with horizontal solid defaults, 0 Canvas and 0 onPause
PASS r355_divider 2 orientation horizontal vs vertical swaps width/height for stretch and explicit length + thickness
PASS r355_divider 3 solid variant honors thickness 1..8 and explicit #RRGGBB color
PASS r355_divider 4 inset variant applies start/end padding and shrinks inner line length cleanly
PASS r355_divider 5 dashed variant creates Math.ceil(length/(dash+gap)) View segments with dash length and gap
PASS r355_divider 6 dashed infers length from parent style or __lumeScreen and handles length=0
PASS r355_divider 7 margin applies cross-axis View padding and expands container without thickening the line
PASS r355_divider 8 live theme textDim and named token repaint all painted nodes via one root-owned effect
PASS r355_divider 9 static #RRGGBB color creates 0 owned effects and ignores lume.theme.set
PASS r355_divider 10 shell.dispose(root) cleans up subtree and owned effect cleanly and is idempotent
PASS r355_divider 11 missing or non-object props degrade safely to default horizontal solid divider
PASS r355_divider 12 non-integer or out-of-range numeric props throw RangeError naming the field
PASS r355_divider 13 invalid color, orientation, and variant throw TypeError
PASS r355_divider 14 parent forwards to root View and caller style overrides derived keys
PASS r355_divider 15 divider_demo Card+Stack showcase, CYCLE VARIANT, TOGGLE THEME repaint, and divider n/a fallback
ALL r355_divider CHECKS PASSED (15 cases)

$ node tests/r354_stack.js
...
ALL r354_stack CHECKS PASSED (16 cases)

$ node tests/r353_card.js
...
ALL r353_card CHECKS PASSED (16 cases)

$ node tests/design_token_audit.js | tail -n 2
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=105 violations=0 (round=0 square=0) accepted=164 (round=59 square=105)

$ node tests/ws_echo.js | tail -n 2
PASS registration metadata (105 apps / square / ASCII icon / generated artifacts)
PASS ASCII-only UI literals

$ node tests/r166_guard.js | tail -n 1
ALL R166 GUARD SELF-TEST CASES PASSED

$ total=0; fails=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "SWEEP total=$total fails=$fails"
SWEEP total=180 fails=0
```

### 3.3 CLI 单测、`lume check --no-emu`、站点校验、Playground 幂等与边界核查

```text
$ npm test --prefix tools/lume
ℹ tests 121
ℹ suites 0
ℹ pass 121
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 14582.807578

$ node tools/lume/lume.js check examples/divider_demo --no-emu
lume check examples/divider_demo

[PASS] bundle   108844 bytes (70 ms)
[PASS] composition 105 playground (39 round + 66 square), 0 problems
[PASS] contract 40 namespaces (88 JS, 256 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (29 ms)
[PASS] composition 105 playground (39 round + 66 square), 0 problems
[PASS] contract 40 namespaces (88 JS, 256 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ python3 scripts/check_website.py
examples.html gallery up to date (105 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 224 catalog entries, 224 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/divider_demo.js website/playground/apps/divider_demo.js > /tmp/r355_a && \
  node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/divider_demo.js website/playground/apps/divider_demo.js > /tmp/r355_b && \
  diff /tmp/r355_a /tmp/r355_b && cat /tmp/r355_a && echo IDEMPOTENT=OK
400773fb639c305eb79161980451fbc02e1e4e5269eae903d7fec24fa9ce6ea3  website/playground/sources/divider_demo.js
53744d6a87fe4cf449edadd8e527f648454624e58e19e0e809e287859c444b31  website/playground/apps/divider_demo.js
IDEMPOTENT=OK

$ git diff --stat -- firmware/ sdkconfig*
(empty)

$ examples_dirs=110 examples_appjs=109

$ python3 non-ASCII check
examples/divider_demo/app.js: non_ascii=0
tests/r355_divider.js: non_ascii=0
runtime/shell.js (added lines): non_ascii=0
runtime/types/lume.d.ts (added lines): non_ascii=0
```

---

## 4. 设计取舍与已知简化

1. **`dashed` 缺省 `length` 的静态推断与上限**：当 `variant === 'dashed'` 且未传 `length` 时，依次从 `p.style[width|height]`、`declared[p.parent][width|height]` 与 `__lumeScreen.w/.h`（兜底 `480`）读取主轴跨度计算 `Math.ceil(effLen / (dash + gap))`；不动态监听父尺寸变化，段数上限 512 防超大 `length` 耗尽节点内存。
2. **`solid` 在 `margin === 0` 时单节点、`margin > 0` 与 `inset` 时外框承载 padding**：LVGL 背景色会填充节点自身 padding 区域，因此 `margin === 0` 的 `solid` 保持单 `View` 最小节点开销，而 `margin > 0` 或 `inset` 由透明外框 `View` 承载 `padding` 留白/缩进、内层 1 个 `View` 绘制实际线条，确保线宽与留白互不混淆。
3. **单条 root owned-effect 与无 `onPause` 订阅**：仅在默认主题 `textDim` 或命名 token 下于 `root` 挂 1 条 `__ownedEffects[root]` 重绘所有着色节点（静态 `#RRGGBB` 零 effect）；作为无 timer 装饰件不订阅 `lume.app.onPause`。
4. **纯挂载期几何属性**：`orientation`/`variant`/`length`/`thickness`/`inset`/`margin`/`dash`/`gap` 为挂载期静态参数；需要运行时切换 variant 时如 `divider_demo` 所示通过 `shell.dispose(prev)` 重建。

---

## 5. 验证口径边界

纯 host + `--no-emu` + playground 快照验证；未跑 `idf.py build`，未跑 esp32sim，无真机验收。CO5300 AMOLED 上 1px/2px 实线与虚线分段在暗色/亮色主题下的抗锯齿与对比度观感留待接板验收。
