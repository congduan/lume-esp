# r340 Report — `shell.Tabs` 分段页签容器（含滑动指示条动画）+ 消费方 app + host harness

## 0. 开工前现场核对

原始输出：

```
$ git fetch origin
$ git log -1 --oneline
a8c69d81 docs(r339): add DatePicker implementation report
$ git status --short
$ git rev-list --left-right --count HEAD...origin/main
0	0
```

基线 = `a8c69d81`，工作树干净，本地 main 与 origin/main 完全同步（0/0），无需 merge。全程在主仓 main 直接工作，未 rebase。

## 1. 实证对照表（先读码，后实现）

| 项 | 实证位置 | 读到的内容 / 对 Tabs 的影响 |
|---|---|---|
| `SegmentedControl` 先例 | `runtime/shell.js:816-859` | 选中态由 `selected(i) === index` 的 bound getter 驱动背景/文字色；`p.onChange(i)` 只上报；`cleanups[root]` 统一 `lume.removeChild`。Tabs 复用同一组 token：`accent #40D8B0` / `surfaceAlt #1C3449` / `bg #07111D` / `text #F2F7FB`（`shell.js:831-832`）、48px 头高、2px gap。 |
| `ActionSheet` overlay 单例 | `runtime/shell.js:86-...`，mask 在 `shell.js:198-206`，模块级 `actionSheet` 在 `shell.js:76` | ActionSheet 是模态 overlay，需 mask + 单例替换 + PAUS 关闭（`shell.js:330`）。**结论：Tabs 是内联容器，不覆盖全屏、不阻塞背景、无需 mask；不引入单例注册表，也不参与 `lume.app.onPause`。** 多个 Tabs 实例可共存。 |
| `Props` 归一化风格 | `shell.js:62-68` (`Card`)、`shell.js:1782-1786` (`Progress`) | 统一 `p = p || {};` + 默认值 + `Object.keys(p.style || {}).forEach(...)` 覆盖；Tabs 照抄。 |
| 导出区 | `shell.js:2367-2393`（改后 `shell.Tabs = Tabs;` 在 `shell.js:2526`，紧跟 `shell.DatePicker`） | 新导出按组件时间序插入 DatePicker 之后、ClickWheel 之前。 |
| `.d.ts` 声明风格 | `runtime/types/lume.d.ts:361-381` (`SegmentedControlProps` + 完整 JSDoc)、`:483-523` (`DatePickerProps/Instance`) | Tabs 声明插在 DatePicker 之后、ClickWheel 之前（改后 `TabsProps :533`、`TabsInstance :551`、`function Tabs :577`），采用同等 JSDoc 密度（页签数、index 夹紧、onChange 条件、pan 阈值、懒挂载/缓存、dispose 幂等、圆屏内缩）。 |
| API 文档条目数 | `website/api.html` 改前 `grep -c '<tr data-api='` = **201**（r339 的 200+）；改后 **202** | `gen_api_docs.py --check`、`check_website.py` 均绿。 |
| `lume.anim` 补间能力 | `prelude.js:751-758` 属性映射含 `width`、`translateX`、`x`；`prelude.js:831-847` 原生动画通道；`lume_engine.c:1495-1498` 原生只接受 X/Y/WIDTH/HEIGHT/OPACITY/BG_COLOR；`shell.js:449-450` translateX；`examples/games_2048/app.js:76`、`examples/mobile_motion/app.js:885` width；`examples/list_swipe/app.js:89` translateX | **结论：对 `width`/`translateX` 的插值可用，且对 `x` 也可用。** 指示条按等分算宽度（不测量文本），用 `lume.anim.to(indicator, {attr:'x', from, to, durationMs:180, easing:'ease-out'})`；`lume.anim.to` 缺失时退化 `lume.setAttr(indicator, 18, toX)` 瞬时切换（harness 第 9 项覆盖）。未自造 anim 机制。 |
| 手势 pan 语义 | `prelude.js:1848-1849` kind 0/1/2/3；`prelude.js:1861-1864` `dx/dy` 是相对 DOWN 的总位移（非逐帧）；`prelude.js:1904-1908` panstart/pan；`:1923` panend；`shell.js:465-501` SwipeRow；`shell.js:1378-1395` DatePicker | 页签头用 `View.onPress`（tap 路径）；内容区用 `lume.gesture.on(host, 'panstart'/'pan'/'panend')`，按 `dx/dy` 总位移判定。速度阈值未单独接：`swipe` 与 `panend` 同在 UP 帧产生，双流有重复切换风险；40px 位移门限已覆盖慢扫与快扫。 |
| 内容区滚动 | `shell.js:2321-2356`，`lume.setAttr(id, 22, y)` 在 `:2353` | ListView 的滚动偏移由 `ATTR_SCROLL_DIR=20` + 内部 `__scrollHandlers` 管。Tabs 内容区是固定高度普通 View（`scroll:'none'`），不同页高度由 app 自行约束；**取舍：本轮不做跨页共享滚动/自动高度，页面内容各自按固定高度布局**，避免引入 ListView 的 owned effect 生命周期与缓存节点冲突。 |
| 重复实现检查 | `grep -rn '\bTabs\b\|tabBar\|tabIndex' runtime/ examples/ tests/ tools/` | 改前 4 个目录均无匹配，无半实现或命名冲突。 |
| 目录计数守卫 | `tests/design_token_audit.js:136-151` 解析 `page.js` 的 `const examples = [...]`，断言 `92 (39+53)`；`:449` 断言 `audited === 92` | 本轮需改为 `93 (39+54)` 与 `audited === 93`；另 `tests/ws_echo.js:220,238` 的 92 同步为 93。 |
| 圆/方自适应 shim | `examples/date_picker_demo/app.js:6-30` 为核心，`1-98` 为完整可运行块 | 完整照抄 `examples/date_picker_demo/app.js:1-98`（其中任务点名的 `6-30` 逐字保留），落在 `examples/tabs_demo/app.js:1-98`。 |
| 圆屏内缩出处 | `shell.js:337-345` `safeInsets('round', size)`；`shell.js:141-147` ActionSheet 的 `insets + 8px` | Tabs 在圆屏（含 466×466 口径）用 `safeInsets('round', min(w,h))` + 8px margin，内容区从 `y = 48` 起，不压状态区。 |

## 2. API 契约与关键取舍

契约：`lume.ui.shell.Tabs({tabs, index?, onChange?, height?})` 返回 `{root, setIndex, getIndex, dispose}`。
`setIndex` 越界夹紧到 `[0, n-1]`，同值 no-op，恒返回 0；`onChange` 仅在索引真的变化时触发；空数组/单项不抛错，单项隐藏指示条。

1. **指示条动画可用性与退化路径**：原生 `lume.anim.to` 支持 `x`（`prelude.js:751-758`、`lume_engine.c:1495-1498`），因此用 180ms `ease-out` 从旧 tab 的 x 滑到新 tab 的 x；指示条宽度 = `floor((width - 2*(n-1))/n)`，不依赖任何文本度量 API（仓库无稳定度量接口）。若 `lume.anim.to` 不存在，直接 `lume.setAttr(indicator, 18, toX)`；若 anim 调用本身抛错，catch 后同样瞬时落位并打一行日志。harness 第 3 项断言 `animate` 消息 `attr=18, to=第二页 x, duration=180`，第 9 项断言退化路径下无 `animate` 消息且 `ATTR_X` 立即写入。
2. **懒挂载 + 缓存的泄漏面分析**：`content` 工厂每个索引最多调用一次，节点缓存在 `cache[i]`。切走时**不调用** `lume.removeChild`，而是把节点 `visible=0` 后 `ATTR_PARENT` 改到 root 下隐藏的 `parking` 容器；切回时改回 `host` 并 `visible=1`。理由（实证）：`lume_ui_bridge.c:1254-1268` 的 OP_REMOVE 会删除整个 LVGL 子树，`prelude.js:1175-1198` 的 `__dispose` 同时清掉绑定 effect 与手势，缓存节点将无法复用。Park 方案保留节点身份与状态；唯一泄漏面是 `dispose()` 必须把 root 一起删掉（parking 是 root 子节点，随 root 递归删除），harness 第 10 项遍历 root 子树逐节点断言已删除，并验证重复 `dispose()` 安全。
3. **pan 单次切换的防抖**：`panstart` 重置 `panFired=false`；`pan` 帧仅在 `!panFired && |dx| >= 40 && |dx| >= |dy|` 时提交一次，并立即把 `panFired` 置 1；后续 move 与 `panend` 不再切换。`dx/dy` 用相对 DOWN 的总位移（`prelude.js:1861-1864`），横向占优判定让纵向滚动不被吞。harness 第 5 项一次 DOWN + 多次 MOVE + UP 后断言索引只变 1、`onChange` 只调用一次。
4. `onChange` 抛异常：`try/catch` 吞掉并 `console.log('lume: Tabs onChange: ' + err)`；渲染与状态更新在调用回调之前完成，后续仍可切换（harness 第 7 项）。

## 3. Host harness 原始输出

```
$ node tests/r340_tabs.js
PASS 1. shell.Tabs is a function and returns the four-member handle
PASS 2. three pages start at index 0 with only page 0 content mounted
PASS 3. tapping the second header switches once, parks old content and animates the indicator
PASS 4. setIndex clamps both ends and a same-value set does not call onChange
PASS 5. one horizontal pan switches one page; extra moves in the same pan switch nothing
PASS 6. switching back reuses the cached content node (same id, no rebuild)
lume: Tabs onChange: Error: boom
lume: Tabs onChange: Error: boom
PASS 7. a throwing onChange does not stop the index update or later switches
PASS 8. empty and single-page arrays do not throw; indicator hidden below two pages
PASS 9. without anim support the indicator snaps instantly
PASS 10. dispose removes every node and is idempotent
PASS 11. existing shell exports and declarations remain intact
PASS r340_tabs: 11 checks
```

（第 7 项的两行 `lume: Tabs onChange: Error: boom` 是被测的异常回调被吞掉后主动打印的日志，符合契约。）

## 4. 全量回归数字

```
$ fails=0; for f in tests/*.js; do node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "TOTAL_FAIL=$fails"
TOTAL_FAIL=0

$ npm test --prefix tools/lume
1..90
# tests 90
# suites 0
# pass 90
# fail 0
# cancelled 0
# skipped 0
# todo 0

$ node tools/lume/lume.js check examples/tabs_demo --no-emu
lume check examples/tabs_demo

[PASS] bundle   67618 bytes (38 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/date_picker_demo --no-emu
[PASS] bundle   67107 bytes (34 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)

$ node tools/playground/build.mjs            # 第一次
PASS bundle tabs_demo 67618 bytes
PASS esbuild-wasm assets and 93 editable sources
PASS prelude 102632 bytes; 93 apps
$ echo "before=$(git diff | sha256sum)" && node tools/playground/build.mjs >/dev/null && echo "after=$(git diff | sha256sum)"
before=c1128b102187148b5cebe2139e0dd88cf3b2de6023de926a7d5279d551e12fe5  -
after=c1128b102187148b5cebe2139e0dd88cf3b2de6023de926a7d5279d551e12fe5  -

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (202 entries)
examples.html gallery up to date (93 cards)
$ python3 scripts/check_website.py
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base 03eec045, 4/4 files ok)
API: 202 catalog entries, 202 type declarations, 38 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tests/design_token_audit.js
PASS catalog has 93 apps (39 round + 54 square)
PASS audited every catalog app via real prelude
AUDIT apps=93 violations=0 (round=0 square=0) accepted=164 (round=59 square=105)
```

注：`build.mjs` 重生成使 26 个既有多语言 app bundle 发生变化，原因是这些 app 的 bundle 内嵌了本轮改动的 `runtime/shell.js`；其 source 快照未变，且第二次运行 `git diff` 哈希一致。

## 5. 计数守卫改动点清单（92 → 93）

| 文件 | 行 | 改动 |
|---|---|---|
| `tests/design_token_audit.js` | 146 | check 名称 `92 apps (39 round + 53 square)` → `93 apps (39 round + 54 square)` |
| `tests/design_token_audit.js` | 149-150 | `catalog.length === 92 && roundCount === 39 && squareCount === 53` → `93 / 39 / 54`，错误文案同步 |
| `tests/design_token_audit.js` | 449 | `audited === 92` → `audited === 93`（该断言未被题面给的 grep 模式命中，逐行核对时补出） |
| `tests/ws_echo.js` | 220 | `apps.length === 92` → `93`，消息文案同步 |
| `tests/ws_echo.js` | 238 | `PASS registration metadata (92 apps ...)` → `93 apps` |
| `tools/playground/build.mjs` | manifest 末 | 追加 `'tabs_demo'`（第 93 项） |
| `website/playground/page.js` | `const examples` 内 `date_picker_demo` 之后 | 追加 7 元组，`shape` = **`square`**（固定三段式布局；未实测圆屏自洽，不声称 round） |
| `website/playground/index.html` | app 脚本列尾 | 追加 `<script defer src="apps/tabs_demo.js"></script>` |
| `website/examples.html` | gallery 末 | 追加第 93 张卡（`93 / EXAMPLE`），由 `scripts/gen_examples_gallery.py` 生成 |
| `website/playground/sources/tabs_demo.js`、`website/playground/apps/tabs_demo.js`、`website/playground/sources.js` | 生成物 | 由 `tools/playground/build.mjs` 生成，未手改 |

`tests/round_corner_audit.js` 只断言 39 个 round app，本轮新增的是 square，无需改动。

## 6. 零固件改动与非 ASCII 纪律

```
$ git diff --stat -- firmware/
（空输出）

$ git diff | grep '^+' | grep -P '[^\x00-\x7F]' | wc -l
9
$ grep -P '[^\x00-\x7F]' examples/tabs_demo/app.js tests/r340_tabs.js | wc -l
0
```

9 行全部属于排除项：`website/examples.html` 的 7 行双语卡片元数据、`website/playground/page.js` 的 1 行双语目录元数据、`website/playground/sources.js` 的 1 行生成快照（内嵌既有 app 中文文案）；手工代码（shell.js / lume.d.ts / harness / app.js / build.mjs / 测试守卫）新增非 ASCII 为 0。与 r337/r338/r339 先例一致。

## 7. 未做真机验收声明

本轮为纯 runtime + app + host harness + docs 改动，未跑 `idf.py build`（按任务要求），未跑 emu/profile，未上板。所有结论仅来自 host harness 与生成器/静态检查。显示方向、触摸手感、CO5300 对比度、sleep current、无线电等指标全部保持 deferred；`lume check --no-emu` 的 PASS 不等于硬件验证。圆屏自洽性未实测，因此 `tabs_demo` 在 playground 注册为 `square`。
