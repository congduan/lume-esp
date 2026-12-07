# Lume r359 Report — `lume.ui.shell.Avatar` 头像组件（纯 JS runtime + 消费方 app + host harness + 文档，零固件改动）

## 0. 开场基线与工作树状态

开场命令与原始输出：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
f607ec36 (HEAD -> main, origin/main) docs(r358): add r358 report, roadmap result and known-simplifications entry
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.5G  93% /
```

基线 `HEAD` 为 `f607ec36`（r358 收口），与 `origin/main` 同步（`0/0`），跟踪文件干净；根分区使用率 93%（剩余 3.5G），本轮不跑 `idf.py build` 与 esp32sim。

---

## 1. 源码实证与设计边界

动代码前实证无重复组件并核对既有契约（原始输出）：

```text
$ grep -n "Avatar" runtime/shell.js runtime/types/lume.d.ts
runtime/shell.js:3699:    var isAvatar = preset === 'avatar';
runtime/shell.js:3727:      flexDirection: isAvatar ? 'row' : 'column',
runtime/shell.js:3734:    if (isAvatar) rootStyle.alignItems = 'center';

$ grep -n "isAvatar" -A6 runtime/shell.js
3699:    var isAvatar = preset === 'avatar';
3700-    if (preset === 'lines') {
3701-      for (var li = 0; li < defaultLines.length; li++) children.push(makeBlock(defaultLines[li]));
3702-    } else if (preset === 'card') {
3703-      children.push(makeBlock({ variant: 'rect', width: '100%', height: 96, radius: 12 }));
3704-      for (var ci = 0; ci < defaultLines.length; ci++) children.push(makeBlock(defaultLines[ci]));
3705-    } else if (preset === 'avatar') {
--
3727:      flexDirection: isAvatar ? 'row' : 'column',
3728-      width: '100%',
3729-      padding: 0,
3730-      gap: gap,
3731-      borderRadius: 0,
3732-      scroll: 'none'
3733-    };
3734:    if (isAvatar) rootStyle.alignItems = 'center';

$ grep -n -A 16 "function Image" firmware/components/lume-engine/prelude/prelude.js
1537:function Image(props) {
1538-  if (!props || !(props.src instanceof ArrayBuffer)) return -1;
1539-  var size = lume.image.sizeOf(props.src);
1540-  if (typeof size === 'number') return size;
1541-  var style = {}, input = props.style || {};
...
1546-  var id = lume.createNode(NODE_IMAGE, props.parent || 0);
1547-  var own = {}; for (var name in props) own[name] = props[name]; own.style = style;
1548-  __applyAttrs(id, own, NODE_IMAGE);
1549-  var rc = lume.image._setSource(id, props.src, style.width, style.height);
1550-  if (rc < 0) { lume.removeChild(id); return rc; }
1551-  return id;
1552-}

$ grep -n "onPause" runtime/shell.js
722:  lume.app.onPause(function () { dialogs.slice().forEach(closeDialog); clearToast(); if (actionSheet) closeActionSheet(actionSheet); if (tooltip) closeTooltip(tooltip); if (activeTextField) activeTextField.close(); if (activeDatePicker) activeDatePicker.close(); skeletons.slice().forEach(disposeSkeleton); });
```

### 实证核对与设计要点

| 检查项 | 真实源码位置 | 实证结果与处理 |
|---|---|---|
| 无重复 `Avatar` 实现 | `runtime/shell.js`, `runtime/types/lume.d.ts` | 仅 `Skeleton` 内部存在 `isAvatar` preset 局部变量（48px 圆形占位块 `radius: 24`），无 `shell.Avatar` 导出。 |
| 尺寸与整数像素约束 | `prelude.js:1228-1231`, `runtime/shell.js:3642,3706` | `prelude.js` 的 `__pixel()` 要求非负整数像素。`'sm'=32`、`'md'=48`（默认，与 `Skeleton` avatar preset 48px 对齐）、`'lg'=72`；正有限数字 `Math.round(Math.max(24, Math.min(96, raw)))`；非正/非有限/非数字降级为 `48`。圆形 `borderRadius = Math.floor(px / 2)`（奇数尺寸如 `33 -> 16` 不抛错）；`'rounded'` 为 `Math.round(px * 0.28)`。 |
| 内容优先级与 `Image` 真实签名 | `prelude.js:1537-1552`, `lume.d.ts:1927-1987` | 原生 `Image({ src })` 接受 `ArrayBuffer` 并在失败时返回负错误码。`Avatar` 对非空字符串 `src` 优先尝试 `lume.storage.Sd.readBinary` / `lume.storage.Fs.readBinary` 读取字节再调 `Image({ src, style: { width, height, borderRadius, scroll: 'none' } })`；若 `Image` 返回 `> 0` 节点 id 则挂载并跳过首字母 `Text`；若失败或抛错则平滑降级到 `initials` -> `label` 推导（词首字母最多 2 字符大写）-> 空头像（仅底色）。 |
| 字号三档纪律 | `prelude.js:1362-1370`, `docs/WEARABLE-UI-SPEC.md` | 仅输出 `{14, 20, 32}`：`px < 40 -> 14`（`sm=32`）、`40 <= px < 64 -> 20`（`md=48`）、`px >= 64 -> 32`（`lg=72`）。 |
| 确定性主题底色与单 effect | `runtime/shell.js:9-11`, `runtime/shell.js:4442-4480` | 由 `initials`/`label`（回退 `''`）大写字符串 char-sum `% 5` 确定性选取 5 档主题混色槽（`accent`/`danger`/`success`/`surfaceAlt`/`textDim` 混合 `surface`/`surfaceAlt`，即使默认 OCEAN 主题下 `accent === success` 五槽仍互异）；显式 `#RRGGBB` 直接采用并按亮度自动切换前景墨色，坏 `color` 不抛错降级。整组件仅挂**单条** `__ownedEffects[root]`，在 `lume.theme.set()` 时一次重绘底色（未给显式 `color` 且未被 `style.background` 覆写时）、文本色、状态点色与 2px 描边环。 |
| 在线状态点 | `prelude.js:1351-1354`, `runtime/shell.js:9-11` | `status` 仅接受 `'online' | 'offline' | 'busy' | 'away'`（对应 `success`/`textDim`/`danger`/`accent`）；圆点尺寸 `Math.max(8, Math.round(px * 0.28))`，`position: 'absolute'`（`ATTR_IGNORE_LAYOUT=1`）定位在 `(px - dotSize, px - dotSize)`，带 2px `bg` 描边环。缺省或非法 `status` **零额外节点**。 |
| `dispose` 与单一 `onPause` 行 | `runtime/shell.js:201,722`, `tests/r351_skeleton.js:417-421` | `shell.dispose(root)` 幂等停掉 owned effect、派发 `__lume_dispatchRemove` 并移除子树；将 `avatars.slice().forEach(disposeAvatar)` 并入既有第 722 行单一 `lume.app.onPause`（零新增 `onPause` 订阅；同时规避了 `r351_skeleton.js` 对 `Skeleton..StatusBar` 区间源码中 `onPause` 子串的静态守卫）。 |
| 目录与计数同步 | `examples/avatar_demo/app.js`, `tools/playground/build.mjs`, `website/playground/page.js` | 新增第 107 个 catalog 条目（39 round + 68 square），同步 `tests/design_token_audit.js`（106 -> 107，67 -> 68 square）与 `tests/ws_echo.js`（106 -> 107），重生成 playground bundle 与 `website/examples.html`（107 cards）。 |

### Canvas 预算与固件范围

- **Canvas 占用：`0` px**（纯 `NODE_VIEW` / `NODE_TEXT`，可选 `NODE_IMAGE`，零 `NODE_CANVAS`）。
- **Timer 占用：`0`**（零 `setTimeout`/`setInterval`）。
- **固件 / C / prelude 改动：`0` 行**（`git diff --stat -- firmware/ sdkconfig*` 为空）。

---

## 2. Host Harness 用例矩阵（`tests/r359_avatar.js`，18/18 PASS）

| # | 用例 | 验证契约 |
|---|---|---|
| 1 | 导出、默认 `md` 48px 圆、0 Canvas、0 timer、0 新增 `onPause` | `typeof lume.ui.shell.Avatar === 'function'`，空调用返回 48x48 `radius=24` `NODE_VIEW`，0 子节点、0 Canvas、0 timers、0 新增 `onPause` |
| 2 | 尺寸预设 `sm`/`md`/`lg` 与三档字号 | `32/48/72` px、`radius=16/24/36`、`fontSize=14/20/32` |
| 3 | 数值尺寸 clamp 与非正/非有限降级 | `10->24`、`24->24`、`55->55`、`96->96`、`240->96`；`0/-12/NaN/Infinity -> 48`；字号严格落在 `{14, 20, 32}` |
| 4 | 圆形与圆角形状 | `circle` 奇数像素 `33 -> 16`（整数不抛错）；`rounded` 为 `round(size * 0.28)`（`sm=9, md=13, lg=20`） |
| 5 | `initials` 截断与大写 | `'ab'->'AB'`、`'wxyz'->'WX'`、`'  q  '->'Q'`、纯空白不创建 `Text` |
| 6 | `label` 词首推导与 `initials` 优先级 | `'Ada Lovelace'->'AL'`、`'Alan Mathison Turing'->'AM'`、`'plato'->'P'`、多空格规范化；`initials` 覆盖 `label`；空 `initials` 回退 `label` |
| 7 | `src` 图像优先与存储 `ArrayBuffer` 透传 | `Image` spy 验证 `src` 覆盖 `initials`/`label`（0 `Text` 子节点），透传 `width/height/borderRadius` 及 `Sd.readBinary` 返回的 `ArrayBuffer` |
| 8 | `src` 失败降级与空串跳过 | `Image` 返回负码或抛异常时无异常并降级到 `initials`；`src: ''`/`'   '` 不调用 `Image` |
| 9 | 确定性主题底色 | 同 `initials`（含大小写）/同 `label` 两次调用同色；不同输入覆盖全部 5 个互异主题混色槽 |
| 10 | 显式 `color` 与亮度自适应墨色 | `#223344` 配浅色字 `#F2F7FB`，`#F0F4F8` 配深色字 `#07111D`；非法 `color` 不抛错降级 |
| 11 | 单条 root-owned effect 主题实时重绘 | `__ownedEffects[root].length === 1`；`lume.theme.set()` 同步重绘底色、文字、状态点与描边环；显式 `color` 零写入覆写 |
| 12 | 四种状态点颜色、右下绝对定位与 8px 下限 | `online=success`、`busy=danger`、`away=accent`、`offline=textDim`；`ATTR_IGNORE_LAYOUT=1`、`x=y=size-dotSize`；`size=24` 时 `dotSize=8` |
| 13 | 缺省或非法 `status` 零节点 | 省略或传 `'invisible'`/`123` 时不创建状态点子节点 |
| 14 | `shell.dispose(root)` 清理与幂等 | 移除根与全部子节点、拆解 owned effect（后续 `theme.set` 零 `setAttr`）、重复调用幂等 |
| 15 | 单一 `lume.app.onPause` 生命周期回收 | 结构断言复用第 722 行单一 `onPause`；`__lume_pause()` 回收全部存活 Avatar 并停止主题重绘 |
| 16 | 坏输入健壮性 | `undefined`/`null`/`[]`/`42` 及各类错类型字段均零异常降级为 48x48 默认圆 |
| 17 | `parent` 挂载与 `p.style` 最高优先 | `parent` 透传生效，`p.style` 的 `x`/`y`/`background`/`opacity` 覆盖默认值，且 `style.background` 不被后续 `theme.set` 改写 |
| 18 | 消费方 `examples/avatar_demo/app.js` 冒烟 | 纯 ASCII、0 Canvas、字号严格 `14/20/32`；5 个示例头像（`sm`/`md+status`/`lg+status`/`label+status`/`rounded`）；`CYCLE STATUS`/`ROTATE`/`TOGGLE THEME` 全链路及缺 `shell.Avatar` 兜底 `'avatar n/a'` |

---

## 3. 验证原始输出

### 3.1 新 Harness 与 Audits

```text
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

$ node tests/design_token_audit.js | grep -E "^PASS|^AUDIT"
PASS catalog has 107 apps (39 round + 68 square)
PASS self-check catches all 4 violation types and passes compliant fixture
PASS audited every catalog app via real prelude
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=107 violations=0 (round=0 square=0) accepted=164 (round=59 square=105)

$ node tests/wearable-spec-audit.js
lume: Card rendered without children or a11yLabel
Wearable-UI-SPEC audit: 107 apps
  primary CTA < 72px (G2 0.15D): 0 apps
  font-size levels > 3 (G1):      1 apps
  root padding < 40px (G1/G2):    8 apps

worst primary-CTA offenders (first 20):

font-level >3 (first 20):
  watchface [round] 4 levels: 14,20,32,48

$ FAILS=0; TOTAL=0; for f in tests/*.js; do TOTAL=$((TOTAL+1)); out=$(node "$f" 2>&1) || { echo "FAIL $f"; echo "$out" | tail -n 15; FAILS=$((FAILS+1)); }; done; echo "SWEEP total=$TOTAL fail=$FAILS"
SWEEP total=182 fail=0
```

### 3.2 CLI、Contract、Composition、Docs、Website 与幂等性

```text
$ npm test --prefix tools/lume | tail -n 10
  ...
1..121
# tests 121
# suites 0
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 13281.424438

$ node tools/lume/lume.js check examples/avatar_demo --no-emu
lume check examples/avatar_demo

[PASS] bundle   119269 bytes (72 ms)
[PASS] composition 107 playground (39 round + 68 square), 0 problems
[PASS] contract 40 namespaces (90 JS, 258 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (23 ms)
[PASS] composition 107 playground (39 round + 68 square), 0 problems
[PASS] contract 40 namespaces (90 JS, 258 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (90 JS, 258 d.ts, 0 warning(s))

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 107 apps

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (226 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (107 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 226 catalog entries, 226 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/avatar_demo.js > /tmp/a && \
  node tools/playground/build.mjs >/dev/null && sha256sum website/playground/sources/avatar_demo.js > /tmp/b && \
  diff /tmp/a /tmp/b && echo IDEMPOTENT=OK
IDEMPOTENT=OK

$ git diff --stat -- firmware/ sdkconfig*
(empty)

$ git diff --stat -- runtime/shell.js runtime/types/lume.d.ts
 runtime/shell.js        | 306 +++++++++++++++++++++++++++++++++++++++++++++++-
 runtime/types/lume.d.ts |  31 +++++
 2 files changed, 335 insertions(+), 2 deletions(-)
```

ASCII 检查：`runtime/shell.js` 0 非 ASCII，`examples/avatar_demo/app.js` 0 非 ASCII，`tests/r359_avatar.js` 0 非 ASCII，`runtime/types/lume.d.ts` 本轮 diff 0 非 ASCII。

---

## 4. 已知简化与待接板验收项（详见 `docs/KNOWN-SIMPLIFICATIONS.md`）

- **`Image` 路径加载与圆角裁切边界**：`prelude.js` 原生 `Image` 仅接受 `ArrayBuffer`；`Avatar` 通过 `lume.storage.Sd`/`Fs.readBinary` 读取路径字节并在失败时平滑降级到 `initials`/`label`/空底色；LVGL `NODE_IMAGE` 在 CO5300 上按圆角半径裁切的实际渲染效果留待接板验收。
- **5 档确定性主题混色槽**：在默认 OCEAN 主题下 `accent` 与 `success` 同为 `#40D8B0`，`Avatar` 使用 5 档与 `surface`/`surfaceAlt` 混合的主题槽以保证各槽互异且文本高对比度；CO5300 AMOLED 实际色彩与可读性留待接板验收。
- **验证口径**：No on-device or emulator acceptance — 仅完成 host harness + `--no-emu` + playground 快照验证，未跑 `idf.py build` 与 esp32sim，无真机验收。

---

## 5. 提交拆分（本地提交，未推送）

1. `feat(r359): add lume.ui.shell.Avatar component`
2. `test(r359): add host harness for shell.Avatar`
3. `feat(r359): add avatar_demo example and register 107th catalog entry`
4. `chore(r359): regenerate playground bundles and examples gallery for avatar_demo`
5. `docs(r359): declare Avatar in lume.d.ts and regenerate api.html`
6. `docs(r359): add r359 report, roadmap result and known-simplifications entry`
