# Lume r363 Report — `lume.ui.shell.DescriptionList` 键值描述列表组件（纯 JS runtime + 消费方 app + host harness + 文档，零固件改动）

## 0. 开场基线与工作树状态

开场命令与原始输出（原样）：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h / | tail -1
b93f409d docs(r362): add r362 report, roadmap result and known-simplifications entry
0	0
/dev/vda2        50G   44G  3.5G  93% /
```

基线 `HEAD` 为 `b93f409d`（r362 收口），与 `origin/main` 完全一致（`0 0`，无前后差异，无需 `pull`），跟踪文件干净；根分区 93%（剩余 3.5G），本轮不跑 `idf.py build`、不跑 esp32sim emu，仅用 Node 校验链（无需 esp-idf 环境）。

---

## 1. 源码实证与设计边界

动手前实证无重复实现、计数守卫位置与真实契约（原始输出）：

```text
$ grep -n "function DescriptionList\|shell.DescriptionList" runtime/shell.js runtime/types/lume.d.ts; echo "EXIT=$?"
EXIT=1

$ grep -rn "110\|109" tests/ tools/playground/ website/playground/ | grep -i "count\|apps\|catalog"
tests/design_token_audit.js:146:check('catalog has 110 apps (39 round + 71 square)', () => {
tests/design_token_audit.js:149:  assert(catalog.length === 110 && roundCount === 39 && squareCount === 71,
tests/design_token_audit.js:150:    `expected 110 (39+71), got ${catalog.length} (${roundCount}+${squareCount})`);
tests/design_token_audit.js:449:check('audited every catalog app via real prelude', () => assert(audited === 110, `got ${audited}`));
tests/ws_echo.js:220:  assert.equal(apps.length, 110, 'playground manifest must have 110 apps');
tests/ws_echo.js:238:  console.log('PASS registration metadata (110 apps / square / ASCII icon / generated artifacts)');
```

（该 grep 还命中 `website/playground/vendor/esbuild.wasm` 与 `website/playground/sources.js` 等生成物中的 `110` 字面量，均非计数守卫，未改动。）除简报列出的 `design_token_audit.js:146,149` 与 `ws_echo.js:220,238` 之外，额外发现 `design_token_audit.js:449` 的 `audited === 110` 守卫，已同步为 `111`；`tools/lume/composition.js` 也会解析这些守卫，实测 `composition: 0 problem(s)`。

### 实证核对与设计要点

| 检查项 | 真实源码位置 | 实证结果与处理 |
|---|---|---|
| 无重复 `DescriptionList` 实现 | `runtime/shell.js`, `runtime/types/lume.d.ts` | `grep` 无输出、`EXIT=1`，零重复实现。 |
| 主题真实键名 | `runtime/shell.js:9-11` 与 `Table`/`Timeline` 调色板 | 默认主题 9 键：`bg` / `primary` / `surface` / `surfaceAlt` / `text` / `textDim` / `accent` / `danger` / `success`，**无 `warning`**。tone 白名单为 `text` / `textDim` / `accent` / `danger` / `success` + `#RRGGBB`；非法 tone 回退 `textDim` 不抛。颜色在构造期快照为整数，故零新增 effect。 |
| 行布局 | `firmware/components/lume-engine/prelude/prelude.js:1351-1393` | `Text` 支持 `style.x` / `style.width` / `textAlign` / `fontSize`；行容器 `display:'flex', flexDirection:'row', alignItems:'center'` 合法。每行 = 行 `View` + 两个 `Text`，label `x=0,width=labelWidth`、value `x=labelWidth,width=contentWidth-labelWidth`，逐行完全相等且两列宽度和恰为内容宽度。 |
| 列宽与余数 | `runtime/shell.js` (`descriptionResolveWidth`, `DescriptionList`) | 对齐 r361 `tableResolveWidth`：`props.width` > `props.style.width` > `declared[parent].width` > `__lumeScreen.w` > `448`；默认 `labelWidth = Math.floor(contentWidth * 0.4)`，取整余数全部归 value 列；显式 `labelWidth` 向下取整并夹到 `[1, contentWidth]`。 |
| 滚动容器契约 | `runtime/shell.js` (`Table` r361, `maxHeight` 分支) | `maxHeight > 0 && contentHeight > maxHeight` 时包一层 `View`：`scroll:'vertical', scrollbar:'auto'`，内层 content View 高 `contentHeight`；否则直接返回列 View。总高 = `rows * rowHeight + (rows - 1)`（dividers 开启时）。 |
| 空/坏输入口径 | `runtime/shell.js` (`Stack`/`Table`/`Timeline` 既有风格) | `props` 非对象按 `{}` 处理；`items` 非数组/空/过滤后无有效项 → 单行 `13px textDim` 的 `'No items'`；`items.length > 32` 抛 `RangeError`；坏项（非对象、`label` 非字符串或 `trim` 后为空）静默跳过；数字 value 走 `String(value)`，空串合法。 |
| 为何无需新增 `lume.app.onPause` 订阅 | `runtime/shell.js` (`DescriptionList`) | 组件为纯静态 View/Text 布局，不持有 `setInterval`/`setTimeout`、手势、动画或 effect，PAUS 时无后台状态需要挂起；销毁由调用方经既有 `shell.dispose(root)` 幂等完成。harness 以 spy 断言 0 timer / 0 effect / 0 `onPause` 增量。 |
| `gen_api_docs.py` 计数口径 | `scripts/gen_api_docs.py:84-90` | 仅统计 `declare namespace lume...` 下的 `function` 声明；本轮新增 `DescriptionAlign` / `DescriptionItem` / `DescriptionListProps` / `function DescriptionList` 四条声明，但仅函数产生 API 行，故 `website/api.html` 条目 `229 -> 230`（与 r361 `227->228`、r362 `228->229` 同口径，非 `233`）。 |

### 资源预算与固件范围

- **Canvas 占用：`0` px**（纯 `NODE_VIEW` / `NODE_TEXT`，零 `NODE_CANVAS`）。
- **Timer / Effect / `onPause` 增量：`0` / `0` / `0`**。
- **固件 / C / prelude 改动：`0` 行**（`git diff --stat -- firmware/ sdkconfig*` 为空）。

---

## 2. Host Harness 用例矩阵（`tests/r363_description_list.js`，18/18 PASS）

| # | 用例 | 验证契约 |
|---|---|---|
| 1 | 导出、View root、默认值、0 Canvas/timer/effect/`onPause` | 根为 `column` View，2 行默认高 `2*36+1=73`，0 Canvas / 0 timers / 0 effects / 0 新增 `onPause` |
| 2 | 宽度解析优先级 | `props.width` > `style.width` > `declared[parent].width` > `__lumeScreen.w` > `448` |
| 3 | 40% 下取整 label 列与余数 | `width:449 -> label=179,value=270`；显式 `labelWidth:100`、超宽夹取与 `width:1` 下限均逐行验证 |
| 4 | 逐行 `style.x` / `style.width` 对齐 | 3 行 `x=[0,137]`、`width=[137,263]` 完全一致，和恰为内容宽，行 `flexDirection:row` + `alignItems:center` |
| 5 | 文本排版、数字与空串 | label `14px/textDim/left`、value `14px/text/right`；`-52`、`3725` 被字符串化，`''` 仍创建 Text |
| 6 | `valueAlign` 切换 | `right -> 2`、`left -> 0`、非法值回退 `right`；label 恒 `left` |
| 7 | tone 白名单/hex/坏值 | 默认 + 自定义主题下五个语义 token、`#aabbcc -> #AABBCC`、非白名单/非 hex 回退 `textDim` |
| 8 | 斑马纹 | 奇数行 `surfaceAlt`，偶数行无底色；行高 36 且垂直居中 |
| 9 | 1px 分隔线 | 3 行插 2 条 `textDim` 横线（宽 = 内容宽，高 1），总高 `3*36+2=110`；`dividers:false` 为 0 条、总高 108 |
| 10 | 空/坏输入 | 缺省、`null`、非数组、空数组、全坏项均返回合法 View 内嵌单行 `'No items'`（13px textDim），不抛 |
| 11 | 32 项上限 | 32 行合法；第 33 项抛 `RangeError` |
| 12 | 坏项跳过 | 非对象/空白 label/非字符串 label 全部跳过，合法项保留并正确字符串化 |
| 13 | `maxHeight` 滚动 | 5 行*`20`+4 分隔线=104 > `maxHeight:60` → `scroll:'vertical'` + `scrollbar:'auto'` + 内层 content View；200/0 时普通 View |
| 14 | `shell.dispose(root)` | 普通/滚动/空态三种根的整棵子树全部移除，二次调用零消息幂等 |
| 15 | `parent` 挂载与 `style` 覆写 | 继承父宽 320，`background`/`borderRadius` 最高优先级生效 |
| 16 | 数值 props 覆写 | `rowHeight:24`、`labelFontSize:11`、`valueFontSize:17` 生效 |
| 17 | 数字强转边界 | `0`、`-5`、`3.5`、`1e3` → `'0'`/`'-5'`/`'3.5'`/`'1000'` |
| 18 | 消费方 app 冒烟 | 纯 ASCII、0 Canvas；`CYCLE` 轮换 8/5/6 行并 dispose 旧实例；`ALIGN` 切左右、`STRIPED` 切斑马纹；缺组件时日志并渲染 `'list n/a'` |

---

## 3. 验证原始输出

### 3.1 新 Harness、回归 Harness 与全量 Sweep

```text
$ node tests/r363_description_list.js
PASS r363_description_list 1 exports shell.DescriptionList with View root, defaults, 0 Canvas, 0 timers, 0 effects and 0 extra onPause
PASS r363_description_list 2 width resolves explicit > style.width > parent width > screen width > 448 fallback
PASS r363_description_list 3 label width defaults to floor(40% of content), explicit labelWidth is floored and clamped
PASS r363_description_list 4 every row uses identical label and value style.x / style.width
PASS r363_description_list 5 label uses textDim/14px/left, value uses text/14px, numbers stringify and empty strings stay visible
PASS r363_description_list 6 valueAlign switches right/left while label stays left and invalid falls back to right
PASS r363_description_list 7 tone maps whitelist, #RRGGBB and bad values to resolved theme colors
PASS r363_description_list 8 striped paints odd rows surfaceAlt and leaves even rows unainted
PASS r363_description_list 9 dividers insert 1px textDim lines between rows and add to total height
PASS r363_description_list 10 missing, non-array, empty and all-bad items render a dim 13px No items line without throwing
PASS r363_description_list 11 accepts 32 items and throws RangeError on the 33rd item
PASS r363_description_list 12 non-object items, blank/non-string labels are skipped while valid rows remain
PASS r363_description_list 13 maxHeight wraps overlong content in a vertical auto-scroll container else returns plain View
PASS r363_description_list 14 shell.dispose removes every node of plain, scroll and empty roots and is idempotent
PASS r363_description_list 15 parent mounting and style overrides apply with highest priority
PASS r363_description_list 16 rowHeight and per-column font sizes are honored
PASS r363_description_list 17 zero, negative and fractional numeric values stringify verbatim
PASS r363_description_list 18 description_list_demo cycles 3 lists, toggles ALIGN/STRIPED and handles missing DescriptionList
ALL 18 r363_description_list checks passed

$ node tests/r362_timeline.js
PASS r362_timeline 15 parent mounting and style overrides apply with highest priority
PASS r362_timeline 16 timeline_demo cycles 3 feeds, toggles line and railWidth 20/32, and handles missing Timeline
ALL 16 r362_timeline checks passed

$ node tests/r361_table.js
PASS r361_table 14 parent mounting and style overrides apply with highest priority
PASS r361_table 15 table_demo cycles 3 tables, toggles striped and width 448/360, and handles missing Table
ALL 15 r361_table checks passed

$ for f in tests/*.js; do node "$f" >/dev/null 2>&1 || echo "FAIL $f"; done
SWEEP_DONE
```

（回归两条仅贴末尾 3 行原始输出；全量 sweep 没有任何 `FAIL` 行，故 `SWEEP_DONE` 即 0 FAIL。）

### 3.2 CLI 单测、`lume check`、契约与组成门禁

```text
$ npm test --prefix tools/lume 2>&1 | tail -25
  ---
  duration_ms: 27.183079
  type: 'test'
  ...
# Subtest: scan() fails cleanly when a frame is missing
ok 120 - scan() fails cleanly when a frame is missing
  ---
  duration_ms: 1.021483
  type: 'test'
  ...
# Subtest: CLI: --scan with no spec fails with exit 1 and parseable JSON
ok 121 - CLI: --scan with no spec fails with exit 1 and parseable JSON
  ---
  duration_ms: 149.040418
  type: 'test'
  ...
1..121
# tests 121
# suites 0
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 10935.741406

$ node tools/lume/lume.js check examples/description_list_demo --no-emu
lume check examples/description_list_demo

[PASS] bundle   137267 bytes (63 ms)
[PASS] composition 111 playground (39 round + 72 square), 0 problems
[PASS] contract 40 namespaces (94 JS, 262 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
EXIT=0

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (22 ms)
[PASS] composition 111 playground (39 round + 72 square), 0 problems
[PASS] contract 40 namespaces (94 JS, 262 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
EXIT=0

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (94 JS, 262 d.ts, 0 warning(s))
EXIT=0

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 111 apps
EXIT=0
```

### 3.3 文档站点、幂等与 ASCII/固件边界

```text
$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (230 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (111 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 230 catalog entries, 230 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
EXIT=0

$ node tools/playground/build.mjs >/tmp/build1.log && sha256sum website/playground/sources/description_list_demo.js > /tmp/a && \
  node tools/playground/build.mjs >/tmp/build2.log && sha256sum website/playground/sources/description_list_demo.js > /tmp/b && \
  diff /tmp/a /tmp/b && echo IDEMPOTENT=OK
IDEMPOTENT=OK
653b41fbe8d0d7b2ec2ce60ba076f12af49e101d124626065c36ddb0aa541cd9  website/playground/sources/description_list_demo.js

$ git diff --stat -- firmware/ sdkconfig*
(empty)

$ grep -P '[^\x00-\x7F]' tests/r363_description_list.js examples/description_list_demo/app.js && echo "NON-ASCII FOUND" || echo "ASCII-ONLY OK"
ASCII-ONLY OK

$ git diff HEAD -- runtime/shell.js runtime/types/lume.d.ts | grep '^+' | grep -P '[^\x00-\x7F]' && echo "NON-ASCII IN DIFF" || echo "DIFF-ASCII-ONLY OK"
DIFF-ASCII-ONLY OK
```

`gen_api_docs.py` 生成前先以 `git show HEAD:website/api.html | grep -c '<tr data-api='` 取得 before 值 `229`，再运行 `python3 scripts/gen_api_docs.py` 得到 `wrote website/api.html: 230 API rows, 9 global helpers`；after 为 `230 entries`。

---

## 4. 变更清单与提交拆分

- `runtime/shell.js`：新增 `DescriptionList` 及 `description*` 辅助函数，导出 `shell.DescriptionList`。
- `runtime/types/lume.d.ts`：新增 `DescriptionAlign` / `DescriptionItem` / `DescriptionListProps` / `DescriptionList` 全套 JSDoc。
- `tests/r363_description_list.js`：18 用例 host harness。
- `examples/description_list_demo/app.js`：第 111 个示例目录，顶部 1-98 行逐字复制 r230 自适应 shim（`cmp` 校验一致）。
- 注册：`tools/playground/build.mjs`、`website/playground/page.js`（square）、`website/playground/index.html`；重生成 `website/examples.html`（111 cards）、playground bundles 与 `sources.js`；计数守卫 `tests/design_token_audit.js:146,149,449` 与 `tests/ws_echo.js:220,238` 改为 111（39 round + 72 square）。
- 文档：`docs/r363-report.md`、本轮 `docs/roadmap.md` 与 `docs/KNOWN-SIMPLIFICATIONS.md` 记录；`website/api.html` 重生成。
- 提交拆分（**不推送**）：feat(component) / test(harness) / feat(example + catalog) / chore(generated artifacts) / docs(types + api.html) / docs(report + roadmap + known-simplifications)。
- `website/playground/apps/*.js` 中多个既有 bundle 随 `runtime/shell.js` 变化被 `build.mjs` 重生成（它们内联了 shell.js），属预期生成物变更。

---

## 5. 未完成与真机验收边界

- **No on-device or emulator acceptance**：本轮在 93% 磁盘占用环境下仅执行纯 host + `--no-emu` + playground 快照验证，未跑 `idf.py build` 与 esp32sim，无物理开发板接板验收。
- CO5300 480x480 AMOLED 实屏上左右两列的视觉对齐、1px 分隔线清晰度、长文本 `dots` 省略效果、`maxHeight` 触控滚动手感与斑马纹对比度均留待接板验收。
- `docs/roadmap.md` 里程碑勾选框未修改。
- 推送由下一轮主控独立复测后执行；本轮 `pushed=false`。

## 6. 中断状态

无中断：所有要求验证项均完成且通过（18/18 新 harness、16/16 与 15/15 回归、全量 sweep 0 FAIL、121/121 CLI 单测、两个 `lume check`、contract/composition、api 文档与网站检查、playground 两轮幂等、固件 diff 为空、ASCII 全绿）。
