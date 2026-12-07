# Lume r356 Report — `lume.ui.shell.Banner` 通知横幅（纯 JS runtime + 消费方 app + host harness + 文档，零固件改动）

## 0. 开场基线与工作树状态

开场命令与原始输出：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
5f1bf166 (HEAD -> main, origin/main) docs(r355): add r355 report, roadmap result and known-simplifications entry
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.6G  93% /
```

基线 `HEAD` 为 `5f1bf166`（r355 收口），与 `origin/main` 同步（`0/0`），跟踪文件干净；根分区使用率 93%（剩余 3.6G），本轮不跑 `idf.py build` 与 esp32sim。

---

## 1. 源码实证与设计边界

动代码前实证无重复组件并核对 `shell.Toast`（原始输出）：

```text
$ grep -n "Banner\|Snackbar\|Notification\|AlertBar\|InlineMessage" runtime/shell.js runtime/types/lume.d.ts
(empty — 0 matches)

$ grep -n "shell.Toast\|function Toast" runtime/shell.js | head
4191:  shell.Toast = Toast;
```

源码实证 `runtime/shell.js:431-454,722`：`Toast` 以 `var Toast = { show: function (message, options) { ... } }` 实现，是**单例浮层**（绝对定位 `x: 24, y: 48 | h-80`），依赖两个 `lume.system.setTimeout`（展示定时 + 180ms 淡出销毁），无交互按钮，并通过 `lume.app.onPause` 调用 `clearToast()` 回收定时器与节点。
对比之下，本轮新增的 `lume.ui.shell.Banner(props)` 是**内联文档流里的常驻可关闭通知条**：
- 随父容器（如 `shell.Stack`）自然排版，不占用浮层/单例预算；
- 零 `setTimeout`/`setInterval` 定时器，支持内联 `action` 按钮与手动关闭 `X`；
- 因无定时器、无模块级单例、无浮层遮罩，**故意不加入 `lume.app.onPause` 清理行**（避免无意义的生命周期订阅与节点引用滞留），统一走 `shell.dispose(root)` 幂等清理。

### 实证核对与设计要点

| 检查项 | 真实源码位置 | 实证结果与处理 |
|---|---|---|
| 无重复 `Banner` 实现 | `runtime/shell.js`, `runtime/types/lume.d.ts` | 0 匹配。 |
| 默认主题 9 键（无 `warning` 键） | `runtime/shell.js:9-11` | 默认主题仅含 `bg, primary, surface, surfaceAlt, text, textDim, accent, danger, success`。tone 映射：`info` -> 底色 `surfaceAlt` / 强调 `accent`；`success` -> `success` 16% 混合 `surface` / 强调 `success`；`warning` -> `accent` 22% 混合 `surface` / 强调 `accent`（主题无独立 `warning` 键，登记为已知简化）；`danger` -> `danger` 16% 混合 `surface` / 强调 `danger`。所有缺键回落内置常量：`surface='#132435'`、`surfaceAlt='#1C3449'`、`text='#F2F7FB'`、`textDim='#9EB3C6'`、`accent='#40D8B0'`、`success='#40D8B0'`、`danger='#FF6B79'`。 |
| 纯 `View`/`Text`、0 Canvas、0 固件改动 | `runtime/shell.js`, `prelude.js:1270-1466` | 整条横幅仅创建 `NODE_VIEW` 与 `NODE_TEXT`（连内联 `action` 按钮也采用带 `onPress` 的 `View` + `Text`，既保证 0 `NODE_BUTTON` 局部白字覆盖问题，又满足 `>=48x48` 触控红线）；`git diff --stat -- firmware/ sdkconfig*` 为空。 |
| 整条 Banner 仅 1 条 root-owned effect | `runtime/shell.js`, `prelude.js:1320-1427` | 全部节点均传入显式 `#RRGGBB` 十六进制色、显式 `borderRadius`/`padding`/`gap`，避免 `prelude.js` 与 `shell.js` 包装版 `View` 在子节点上隐式创建主题圆角/命名色/间距 effect；仅在 `root` 挂**单条** `__ownedEffects[root]`，`lume.theme.set()` 时一次重绘底色（未被 `p.style.background` 覆写时）、左侧色条、标题/正文、`action` 文本/边框及关闭 `X` 笔画（子节点 0 effect）。 |
| 纯 `View` 笔画 `X` 关闭按钮与隐藏顺序 | `runtime/shell.js`, `lume_ui_bridge.c:807-813`, `website/playground/renderer.js:78` | bridge 无 CSS `rotate` 变换，右侧 48x48 关闭按钮以 9 个 `3x3` 绝对定位 `View` 拼出对称 45 度对角 `X`（0 Unicode、0 Text）。点击先对 `root` 依次写 `ATTR_HEIGHT(3)=0`、`ATTR_OPACITY(15)=0`、`ATTR_VISIBLE(5)=0`（LVGL `LV_OBJ_FLAG_HIDDEN` / 浏览器渲染器 `display: 'none'`），再调用 `onDismiss` 至多一次；`dismissible: false` 完全不渲染该按钮与 handler。 |
| `title`/`message` 排版与字体能力边界 | `prelude.js:1358,1370` | bridge 无 `fontWeight` 属性；`title` 与 `message` 均使用 `fontSize: 14`，通过亮度层级（`text` vs `textDim`）与截断模式（`title` `longMode: 'dots'` 单行、`message` `longMode: 'wrap'` 换行）区分；两者皆缺或空串时抛 `TypeError`。 |
| `examples/` 目录与 catalog 计数 | `examples/banner_demo/app.js`, `tools/playground/build.mjs`, `website/playground/page.js` | 新增第 `111` 个示例目录（第 `110` 个 `examples/*/app.js` / 第 `106` 个 catalog 条目，39 round + 67 square），同步 `tests/design_token_audit.js`（105 -> 106，66 -> 67）与 `tests/ws_echo.js`（105 -> 106）。 |

### Canvas 预算与固件范围

- **Canvas 占用：`0` px**（纯 `NODE_VIEW` / `NODE_TEXT`，零 `NODE_CANVAS`）。
- **固件 / C / prelude 改动：`0` 行**（`git diff --stat -- firmware/ sdkconfig*` 为空）。

---

## 2. Host Harness 用例矩阵（`tests/r356_banner.js`，15/15 PASS）

| # | 用例 | 验证契约 |
|---|---|---|
| 1 | 导出、纯 `View`/`Text`、默认 `info`、0 Canvas、0 `onPause` | `typeof lume.ui.shell.Banner === 'function'`，返回 `NODE_VIEW` 根，`surfaceAlt` 底色，0 Canvas / 0 Button / 0 新增 `onPause` |
| 2 | 四种 `tone` 色彩与 hex 混合公式 | `info`/`success`/`warning`/`danger` 底色与左侧色条前景色逐项精确匹配预期值 |
| 3 | 主题缺键兜底常量 | `lume.theme.set({ colors: {} })` 后四种 tone 均无异常并精准回落内置 fallback 常量 |
| 4 | 非法 `tone` 抛 `TypeError` | `'warn'`/`'error'`/`''`/`'INFO'`/`123`/`null`/`{}` 全部抛 `TypeError` 且消息点名四个允许值 |
| 5 | 内容四条路径 | 仅 `title`（`dots`）、仅 `message`（`wrap`）、`title`+`message`（`title` 在上 `message` 在下）、两者都缺或空串/非串抛 `TypeError` |
| 6 | 主题活性与单条 root-owned effect | `__ownedEffects[root].length === 1` 且全部子节点 effect 数为 `0`；`lume.theme.set()` 一次重绘底色、色条、标题、正文、`action` 文本/边框与关闭 `X` 笔画 |
| 7 | `action` 按钮渲染、点击与校验 | `>=48x48` 触控目标、标签色匹配 tone、点击调用 `onPress` 一次；空 `label`/非函数 `onPress`/非对象 `action` 抛 `TypeError` |
| 8 | 默认 `dismissible` 纯 `View` `X` 与先隐藏后回调 | 右侧 48x48 关闭按钮含 9 个 `NODE_VIEW` 笔画块（0 Text/Unicode）；点击先发 `ATTR_HEIGHT=0`、`ATTR_OPACITY=0`、`ATTR_VISIBLE=0` 再调 `onDismiss` |
| 9 | 重复 dismiss、缺省 `onDismiss` 与关闭后屏蔽 `action` | 重复点击仅回调一次，无 `onDismiss` 不抛错，关闭后再点 `action` 被忽略 |
| 10 | `dismissible: false` 完全移除关闭控件 | 仅剩色条 + 文案列，0 press handler |
| 11 | 零 timer spy | 全生命周期（挂载、换主题、点 action、点 dismiss、dispose）`setInterval`/`setTimeout` 调用次数为 `0` |
| 12 | `shell.dispose(root)` 清理链与幂等 | 清理全部子节点、press handler 与 owned effect，重复调用仅 `removeChild` 一次，dispose 后 `theme.set()` 零 `setAttr` 写入 |
| 13 | 缺省/非对象 `props` 与坏 `style` 健壮性 | `undefined`/`null`/`42`/`'hello'`/`[1,2]`/`true` 抛出规范 `lume: Banner ...` `TypeError`（非未捕获属性错误）；坏 `style` 安全忽略 |
| 14 | `parent` 透传与 `p.style` 最高优先级覆写 | `parent` 正确挂载；`p.style.background`/`borderRadius`/`padding`/`marginTop` 优先生效，且显式 `background` 不被后续 `theme.set()` 覆盖 |
| 15 | 消费方 `examples/banner_demo/app.js` 冒烟 | 纯 ASCII、0 Canvas、字号严格 `14/20/32`；四色横幅在 `shell.Stack` 内排列、点击 `action`/`dismiss` 更新底部 signal 状态行、`RESTORE` dispose 并恢复四条横幅、`THEME` 实时重绘、缺 `shell.Banner` 兜底 `'banner n/a'` |

---

## 3. 验证原始输出

### 3.1 `runtime/` Diff、API 文档与契约检查

```text
$ git diff --stat -- runtime/shell.js runtime/types/lume.d.ts
 runtime/shell.js        | 338 ++++++++++++++++++++++++++++++++++++++++++++++++
 runtime/types/lume.d.ts |  41 ++++++
 2 files changed, 379 insertions(+)

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (225 entries)

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (89 JS, 257 d.ts, 0 warning(s))

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 106 apps
```

### 3.2 Host Harnesses 与全量 `tests/*.js` Sweep

```text
$ node tests/r356_banner.js
PASS r356_banner 1 exports shell.Banner returning View root with pure View/Text, default info tone, 0 Canvas and 0 onPause
PASS r356_banner 2 all four tones (info/success/warning/danger) resolve expected bg and accent stripe colors
PASS r356_banner 3 missing theme keys fall back cleanly to built-in constants for all tones
PASS r356_banner 4 illegal tone values throw TypeError naming allowed tone values
PASS r356_banner 5 content covers title-only, message-only, title+message ordering, and neither throws TypeError
PASS r356_banner 6 lume.theme.set repaints all banner elements via a single root-owned effect (0 descendant effects)
PASS r356_banner 7 action renders tone-colored >=48x48 button calling onPress once and rejects invalid specs with TypeError
PASS r356_banner 8 dismissible default renders pure View-stroke X glyph and hides root before invoking onDismiss
PASS r356_banner 9 repeated dismiss clicks and missing onDismiss are safe; action is ignored after dismiss
PASS r356_banner 10 dismissible=false removes dismiss button, stroke nodes, and handler entirely
PASS r356_banner 11 zero setInterval/setTimeout calls across mount, theme switch, action, dismiss, and dispose
PASS r356_banner 12 shell.dispose(root) removes subtree and owned effect cleanly and is idempotent
PASS r356_banner 13 missing/non-object props throw clean content TypeError and malformed style degrades safely
PASS r356_banner 14 parent forwards to root View and caller style overrides derived keys including background
PASS r356_banner 15 banner_demo 4-tone Stack, action/dismiss status, RESTORE, THEME repaint, and banner n/a fallback
ALL r356_banner CHECKS PASSED (15 cases)

$ node tests/r355_divider.js
...
ALL r355_divider CHECKS PASSED (15 cases)

$ node tests/r354_stack.js
...
ALL r354_stack CHECKS PASSED (16 cases)

$ node tests/design_token_audit.js | tail -n 2
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=106 violations=0 (round=0 square=0) accepted=164 (round=59 square=105)

$ node tests/ws_echo.js | tail -n 2
PASS registration metadata (106 apps / square / ASCII icon / generated artifacts)
PASS ASCII-only UI literals

$ node tests/r166_guard.js | tail -n 1
ALL R166 GUARD SELF-TEST CASES PASSED

$ total=0; fails=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "SWEEP total=$total fails=$fails"
SWEEP total=181 fails=0
```

### 3.3 CLI 单测、`lume check --no-emu`、站点校验、Playground 幂等与边界核查

```text
$ npm test --prefix tools/lume
# tests 121
# suites 0
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 11033.526611

$ node tools/lume/lume.js check examples/banner_demo --no-emu
lume check examples/banner_demo

[PASS] bundle   113606 bytes (54 ms)
[PASS] composition 106 playground (39 round + 67 square), 0 problems
[PASS] contract 40 namespaces (89 JS, 257 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (16 ms)
[PASS] composition 106 playground (39 round + 67 square), 0 problems
[PASS] contract 40 namespaces (89 JS, 257 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ python3 scripts/check_website.py
examples.html gallery up to date (106 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 225 catalog entries, 225 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/banner_demo.js website/playground/apps/banner_demo.js > /tmp/r356_a && \
  node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/banner_demo.js website/playground/apps/banner_demo.js > /tmp/r356_b && \
  diff /tmp/r356_a /tmp/r356_b && cat /tmp/r356_a && echo IDEMPOTENT=OK
5eb1b408110b0148443bf56aeafcff2b4824901198f7d8559727dea243aa161c  website/playground/sources/banner_demo.js
7285bdb7d535c451796dc38e9caaefbc2816f0f9980d896014902524e88ffbff  website/playground/apps/banner_demo.js
IDEMPOTENT=OK

$ git diff --stat -- firmware/ sdkconfig*
(empty)

$ examples_dirs=111 examples_appjs=110

$ grep -c -P '[^\x00-\x7F]' examples/banner_demo/app.js tests/r356_banner.js
examples/banner_demo/app.js:0
tests/r356_banner.js:0

$ runtime/shell.js (added lines): non_ascii=0
$ runtime/types/lume.d.ts (added lines): non_ascii=0
```

---

## 4. 设计取舍与已知简化

1. **`warning` tone 复用 `accent` 色键**：默认主题（`runtime/shell.js:9-11`）仅含 9 个色键且无独立 `warning` 键；`warning` 前景色取 `accent`（兜底 `#40D8B0`），底色由 `accent` 与 `surface` 按 22% 混合推导（与 `success` 的 16% 混合区分），不修改主题 schema 或默认调色板。
2. **关闭 `X` 字形由 9 块纯 `View` 阶梯对角线拼出**：bridge 不支持 CSS `transform: rotate`，故在 48x48 关闭按钮内以 9 个 `3x3` 绝对定位 `View` 绘制 15x15 对称 `X` 图标，满足零 Canvas、零 Unicode 字形与 `>=48x48` 触控目标红线。
3. **`title` 无独立字重通道**：LVGL bridge 当前仅支持 `fontSize`（14/20/32 三档）而无 `fontWeight` 属性；`title` 与 `message` 均以 14px 渲染，靠颜色亮度（`text` vs `textDim`）与截断模式（`dots` 单行 vs `wrap` 多行）区分层级。
4. **隐藏关闭走 `ATTR_HEIGHT=0` + `ATTR_OPACITY=0` + `ATTR_VISIBLE=0`**：`prelude.js:1385` 的 `style.display` 仅接受 `'flex'`，隐藏由 `ATTR_VISIBLE(5)=0` 实现（LVGL 中写入 `LV_OBJ_FLAG_HIDDEN` 退出 flex 排版，浏览器渲染器中直接设为 `display: 'none'`），并同步清零 `height` 与 `opacity`。
5. **不订阅 `lume.app.onPause`**：`Banner` 为内联常驻条、零 timer、零浮层单例，加入 `onPause` 只会徒增订阅与引用；资源回收完全由 `shell.dispose(root)` 幂等负责。

---

## 5. 验证口径边界

**No on-device or emulator acceptance**：本轮仅完成纯 host harness（`tests/*.js` 181/181）、CLI 单测（121/121）、`lume check --no-emu`、API/站点契约检查与 playground 两轮幂等快照验证；未跑 `idf.py build`，未跑 esp32sim，无真机验收。CO5300 AMOLED 上四色低混合比底色对比度、3x3 阶梯 `X` 关闭字形观感与 CST9220 触控手感留待接板验收。
