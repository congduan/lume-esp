# r320 — 主题过渡引擎化：`theme.set(theme, {transitionMs})` 真正做颜色过渡

## 0. 基线与纪律

开工前 `git fetch origin` 实测：

```
## main...origin/main [behind 1]
--- HEAD ---
b2d27e0ef2ba4dc887ae07de0ff3dd5943130e15
--- FETCH ---
--- origin/main ---
2f5428e0c946099c8d3c2c2c69cec907eb3436b9
--- LOG ---
b2d27e0e docs(r319): implementation report with raw verification output
91117226 example(r319): color_demo consumes component tokens and extend; refresh snapshots
c6304c4a docs(r319): theme API types, generated api.html and capability boundary
b4386549 feat(theme): component tokens, deep-merge extend and transition intent
76baaca7 chore(fw-sync): publish latest firmware trio for browser esp32sim
```

`b2d27e0e..origin/main` 只有一个提交：

```
2f5428e0 chore(fw-sync): publish latest firmware trio for browser esp32sim
 website/wasm/fw/bootloader.bin      | Bin 22288 -> 22368 bytes
 website/wasm/fw/lume.bin            | Bin 3014176 -> 3092736 bytes
 website/wasm/fw/lume.json           |   2 +-
 website/wasm/fw/partition-table.bin | Bin 3072 -> 3072 bytes
```

`git merge-base --is-ancestor b2d27e0e origin/main` 为真，确为本分支直接后代的 fw-sync 自动提交，按指令 `git merge --ff-only origin/main` 纳入，工作基线为 `2f5428e0c946099c8d3c2c2c69cec907eb3436b9`（本地 HEAD 与 origin/main 一致后开工）。全程主仓 main、引擎 codebuddy（hy4free），git 身份 repo 级 congduan，按任务分 commit 后 `git push origin main`。

## 1. 实证现状（先复核，再动手）

### 1.1 `lume.setAttr` 是 native，不能从 JS 层包装

```
$ grep -n '\.setAttr\s*=\|setAttr:' firmware/components/lume-engine/prelude/prelude.js
（无赋值命中；命中项全是调用点）

$ grep -n 'setAttr' firmware/components/lume-engine/lume_engine.c
1453:        ESP_LOGE(TAG, "setAttr: ui queue full after retries (id=%u); "
3470:    JS_SetPropertyStr(ctx, lume, "setAttr",
3471:                      JS_NewCFunction(ctx, js_set_attr, "setAttr", 3));
3513:     * createNode / setAttr are attached directly (natives self-register, so
```

结论：`setAttr` 是 C 函数，创建时直接挂在 `lume` 上，prelude 没有 JS 赋值。**不覆盖 native**；按任务建议方案在**颜色写入调用点**拦截，包装内部 `__writeColor`。附带好处：host harness 各自注入 `setAttr` mock（`tests/lib/prelude_runner.js:441`），调用点拦截对它们完全透明。

### 1.2 颜色 ATTR 全量写入点

```
$ grep -n 'ATTR_.*_COLOR' firmware/components/lume-engine/prelude/prelude.js  # 含写入点
223:var ATTR_TEXT = 0, ATTR_BG_COLOR = 1, ...
227:    ATTR_BORDER_COLOR = 14, ...
231:    ATTR_ARC_THICKNESS = 27, ATTR_ARC_TRACK = 28, ATTR_ARC_COLOR = 29;
243:var ATTR_TEXT_COLOR = 58;   /* r257: 0xRRGGBB value */
...
1121/1124/1125  ATTR_BG_COLOR    (getter / 具名 token / 字面量)
1135/1138/1139  ATTR_TEXT_COLOR  (getter / 具名 token / 字面量)
1222/1224       ATTR_BORDER_COLOR
1303/1304       ATTR_ARC_COLOR
1310            ATTR_ARC_TRACK   (第五个颜色 ATTR；本轮一并纳入影子表)
690             __animSoftTick 的 lume.setAttr(a.node, a.attr, value) 也会写颜色
```

四条主题色确实全部经同一套 `lume.setAttr(id, ATTR_*_COLOR, value)`，且写入前过 `__color()`（Arc ring 走 `__color()`）。`ATTR_ARC_TRACK` 虽不在任务点名的四条内，但同为 24-bit 颜色，纳入影子表以免留不一致；它没有订阅 effect，故不会过渡。

### 1.3 `__animSoftTick` 对非 bg 颜色 ATTR 的处理（确认是错的）

基线 `prelude.js:679-690`：

```
value = t === 0 ? a.from : t === 1 ? a.to : Math.round(a.from + (a.to - a.from) * eased);
if (a.attr === ATTR_BG_COLOR && t !== 0 && t !== 1) {
  ... R/G/B 三通道分别 lerp + clamp 0..255 ...
}
...
lume.setAttr(a.node, a.attr, value);
```

只有 `ATTR_BG_COLOR` 走三通道；`ATTR_TEXT_COLOR` / `ATTR_BORDER_COLOR` / `ATTR_ARC_COLOR` 若进入软调度会被当成普通整数线性插值，24-bit 值会在通道间产生进位串色。同理 `__animEvalKeyframes` 只对 bg 用 `__animColorLerp`。本轮统一改为 `__animIsColor(attr)` 判定。

### 1.4 `theme.set` 的 drain 是同帧同步

```
337 function signal(value) { ...
346   read.set = function (v) {
347     if (v === value) return;
351     for (var i = 0; i < subs.length; i++) __enqueue(subs[i]);
352     __drain();                          /* single batched drain */
...
309 function __drain() {
310   if (__draining) return;  /* batches, not nested drains / no microtask */
315   while (__batch.length) { var eff = __batch.shift(); ... __runEffect(eff); }
```

无 microtask / setTimeout，`__theme.set(snapshot)` 返回前所有订阅 effect 已重跑。因此过渡窗口可精确框在 `theme.set` 内：`__themeFadeMs` 置位 → `__theme.set(...)` → `finally` 复位。进一步用 `prevFade` 保存/恢复，避免 drain 中嵌套 `theme.set` 提前关掉外层窗口。

### 1.5 颜色存储格式

`ATTR_TEXT_COLOR` 注释（243 行）写明 `0xRRGGBB value`；r257 起 text 与 bg 同值域；`__color()` 对 `#RRGGBB` 返回 `parseInt(v.slice(1), 16)`，对数值直接透传；`lume.anim` r302 已把 bg 定义为精确 24-bit 整数。四条颜色均为 24-bit RGB、无 alpha，可共用 `__animColorLerp`（逐通道 clamp 0..255）。

### 1.6 无现成「读旧值」机制

```
$ grep -n "getAttr\|shadowAttr\|__attrShadow\|__attrCache" prelude.js
NO MATCH — no existing old-value readback mechanism
```

`__ownedEffects` 只是 node→effect 单向映射，effect `{fn,dirty,_deps}` 不携带 node/attr，`__theme._subs` 无法反查写入属性。故采用任务推荐的「写入点拦截 + 颜色影子表」，不改 effect 协议。

### 1.7 shutdown / dispose 的软调度清理（实证缺口）

基线 `__lume_shutdown`（598-626 行）清 `__timers`、`__animActive` 的 native 动画、owned effects，但**不清 `__animSoft` / `__animTimer`**（timer 被 `__timers={}` 间接清掉，软状态表仍在）。`__dispose`（976-1002 行）只遍历 `__animActive` 的 `id + ':'` 键。本轮补上两处清理，并由 harness 第 8 条覆盖。

## 2. 实现设计

- **过渡窗口**：`__themeFadeMs`。`theme.set` 先做全套校验（失败原子性不变），随后以 `__themeColorChanged(flat)` 判断是否有颜色字符串变化；仅当 `transitionMs>0` 且确有颜色变化才开窗。`__themeFlat` 与 `__themeTransitionMs` 在 drain 前更新，`try/finally` 用 `prevFade` 恢复，保证 `transitionMs:0` 时该值恒 0。
- **`__themeColorChanged(next)`**：比较新旧扁平表字符串值（含键被移除的情况），不把 radius/fontScale/number token 当颜色变化。
- **颜色影子表 `__colorShadow`**：键 `node:attr`，值最后一次写入的 24-bit 颜色。`__writeColor(id, attr, value, fromAnim)`：
  - 窗口内 + 是颜色 ATTR + 有旧值 + 旧≠新 + 两端合法 24-bit → 调 `__animSoftTo(id, attr, old, new, __themeFadeMs)`，不硬写；
  - 否则更新影子表并直接 `lume.setAttr`。`transitionMs:0` 走这条快路径，零额外开销。
- **11 个颜色写入点全部改为 `__writeColor`**：bg×3、text×3、border×2、arc×2、arc track×1；`__animSoftTick` 的帧写入也走 `__writeColor(..., true)`（`fromAnim` 跳过再次开启动画，仅刷新影子表）。
- **四色 lerp**：`__animIsColor(attr)` 覆盖 BG/TEXT/BORDER/ARC/TRACK；`__animSoftTick` 与 `__animEvalKeyframes` 的 bg 专属条件统一改为它，沿用既有 `__animColorLerp` 逐通道 clamp 与 `ease-in-out`。keyframes 的入参校验同步扩展。
- **软调度复用**：`__animSoftTo` 直接写 `__animSoft[key]`（token 取 `__animSoftToken--`），只调 `lume.nativeAnimateCancel` + `__animForget(key)` + `__animSoftStart()`，**不写 `__animActive` / `__animKey` 的 native token 表**，不新建 interval。同一 `node:attr` 后发覆盖，天然避免双动画叠加。
- **连续 `theme.set`**：每帧 `__writeColor(..., true)` 刷新影子表 → 第二次 `theme.set` 从当前插值色起新过渡（harness 第 5 条断言 `from === 0x800000` 且无跳变写）。
- **清理**：`__dispose(id)` 增补遍历 `__animSoft` 的 `id + ':'` 键并 `__animForget`；`__lume_shutdown` 增补 `__animSoft = {}; __animTimer = 0; __colorShadow = {}; __themeFadeMs = 0;`。
- **Arc 具名 token 订阅缺口**：r319 的 arc ring 只有 getter 形式建 effect，写 `background:'ring'` 这类具名 token 时不订阅主题，会硬切。本轮补齐为与 bg/text/border 一致的规则（3 行），否则 arc 的第四色过渡对常见写法无效。
- **未做**：reduced-motion / 无障碍偏好、逐 app easing 选择、Canvas 绘制色过渡、style 级 `transition:{property:'bg'}` 语义（仍走 native 路径）、真机观感验收。

## 3. 验证（原始输出）

### 3.1 新增 host harness

```
$ node tests/r320_theme_transition.js
PASS transitionMs:0 / default: immediate hard cut, zero soft entries and timers
PASS transitionMs>0: old -> interpolated -> exact new color, 200 ms
PASS bg(1) / text(58) / border(14) / arc(29) all lerp 24-bit RGB channels
PASS radius/fontScale-only theme.set with transitionMs>0 starts no animation
PASS mid-fade theme.set: shadow keeps continuity, no double animation
PASS crossfade uses the existing __animTimer; timer count restored after finish
PASS theme.transition() reflects the last requested duration
PASS dispose / shutdown stop soft fades and clear the shadow
ALL R320 THEME TRANSITION CASES PASSED
```

第 3 条取的是四色中点精确值：`bg=0x800000`、`text=0x008000`、`border=0x000080`、`arc=0x808080`（黑→红/绿/蓝/白，200 ms，`ease-in-out` 在 t=0.5 时 k=0.5）。第 6 条同时用 `__lume_tick()` 验证共享 16 ms interval 真能驱动帧。

### 3.2 全量 JS harness

```
$ for f in tests/*.js; do node "$f" || echo "FAIL $f"; done
FAIL_COUNT=0
TAIL:
PASS honest app without preset (no GOT_IP -> no connection attempt)
PASS registration metadata (82 apps / square / ASCII icon / generated artifacts)
PASS ASCII-only UI literals
WebSocket host prelude: PASS
```

`tests/*.js` 共 149 个文件，0 FAIL。补充记录：先前用 `xargs -P 8` 并行跑时出现过一次 `tests/clock.js` 的 `nextSyncMs >= _nowMs()+600000-5` 断言失败（并行负载下两次 `_nowMs()` 间隔 >5 ms）；该用例不读 prelude，单独 `node tests/clock.js` 为 `ALL CLOCK CASES PASSED (5)`。上表为任务指定的**串行**循环，0 FAIL。

### 3.3 CLI 单测与 `lume check`

```
$ npm test --prefix tools/lume
1..90
# tests 90
# suites 0
# pass 90
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5614.911121

$ node tools/lume/lume.js check examples/color_demo --no-emu
lume check examples/color_demo

[PASS] bundle   37418 bytes (26 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)
```

完整 emu check **未跑**：`tools/emu/.cache/esp32sim -> /tmp/esp32sim` 是悬空符号链接，本机没有 esp32sim 二进制（`setup.sh` 需拉源码并用 cargo 编译），条件「若能跑 emu」不成立。因此也未触发固件重编（r319 教训：emu 读 build 出的 prelude，本轮纯 JS 改动若跑 emu 必须先 `idf.py build`）。

### 3.4 站点脚本

```
$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (183 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (82 cards)
HTML pages: 8; internal href/src and anchors checked
API: 183 catalog entries, 183 type declarations, 36 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
```

`python3 scripts/gen_api_docs.py`（无 `--check`）已实际执行：输出 `wrote website/api.html: 183 API rows, 9 global helpers`，但该文件与 HEAD 无 diff —— 生成器只输出签名/目录，不输出 JSDoc 正文，故 `set()` / `transition()` 的说明变更只落在 `runtime/types/lume.d.ts`。`--check` 已绿。

### 3.5 非 ASCII 与固件范围

```
$ git diff -U0 -- <手工文件...> | grep '^+' | grep -P '[^\x00-\x7F]'
manual_non_ascii_added=0

$ python3 - <比较生成文件非 ASCII 字符集与 HEAD>
website/playground/prelude.js       charset_same= True
website/playground/sources.js       charset_same= True
website/playground/apps/color_demo.js charset_same= True
website/playground/sources/color_demo.js charset_same= True

$ git diff --stat -- firmware/
 firmware/components/lume-engine/prelude/prelude.js | 117 ++++++++++++++++-----
 1 file changed, 89 insertions(+), 28 deletions(-)
```

生成文件整行重写（prelude.js / sources.js 单行 JSON、color_demo bundle），逐字符比对非 ASCII 字符集与 HEAD 完全相同；其非 ASCII 来自其他既有 app 的中文文案，**本轮手工新增代码非 ASCII = 0**。`examples/color_demo/app.js` 保持纯 ASCII。playground 快照由 `node tools/playground/build.mjs` 脚本重生成（`PASS prelude 96612 bytes; 82 apps`），未手改生成文件。

### 3.6 生成物同步

- `tests/lib/prelude_runner.js` 的 SHA-256 基准重钉为 `e9b094584ba91049ced699160632a8f8d2421c9a9ce338d674bd7f4f8df1d5af`（r319 既有约定：重钉后 `preludeChangesSince3514c76()` 返回空）。
- `website/playground/prelude.js` 的 theme/anim 段随 `prelude.js` 同步；`website/playground/sources/color_demo.js`、`apps/color_demo.js` 随示例的 240 ms 变更同步；`website/playground/sources.js` 为全量源快照。
- `runtime/types/lume.d.ts`：JSDoc 改为「引擎层颜色过渡（bg/text/border/arc），0=硬切换」，`transition()` 说明同步更新。
- `docs/KNOWN-SIMPLIFICATIONS.md`：r319 的「无视觉过渡」条目标注被 r320 取代，新增 r320 段列明能力边界与未做项。

## 4. 固件改动

仅 `firmware/components/lume-engine/prelude/prelude.js`（JS 源）。**未改任何 C 源 / 桥 ABI / ATTR ID**，未跑 `idf.py build` / `idf.py size`（本轮无 emu、无 C 改动；构建环境 quirk 无需触发）。`git diff --stat -- firmware/` 证据见 3.5。

## 5. 未做真机验收声明

本轮只证明**逻辑与 harness**：颜色影子表、四色 24-bit 通道插值、同步 drain 窗口、连续 set 覆盖、软调度复用与清理。渐变观感、切换流畅度/掉帧、AMOLED 实际颜色与功耗**均未在板上验收**，留主控轮或用户接板验证。`docs/KNOWN-SIMPLIFICATIONS.md` 的 r320 段已记录该 deferred 状态。

## 6. 战报（run log）

```
baseline      b2d27e0e -> ff-only 2f5428e0 (fw-sync auto commit)
r320 harness  8/8 PASS (ALL R320 THEME TRANSITION CASES PASSED)
full tests    149 files, FAIL=0
npm test      90 pass / 0 fail
lume check    PASS (bundle 37418 bytes, --no-emu)
site scripts  gen_api_docs --check PASS, check_website PASS
hygiene       manual non-ASCII added=0; generated charset unchanged; firmware C diff=0
emu           skipped (esp32sim binary missing at /tmp/esp32sim)
push          origin/main 2f5428e0..6328db4f main -> main (pushed)
commits       88f3170c feat(r320): engine-side theme color crossfade on the shared soft scheduler
              32675b70 feat(r320): document color transition, refresh color_demo and generated snapshots
              6328db4f docs(r320): implementation report with raw verification output
              <report addendum> docs(r320): append run log summary
engine_exit=0
```
