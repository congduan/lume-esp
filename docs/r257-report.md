# r257 报告：bridge 新增 `LUME_ATTR_TEXT_COLOR`（Text 前景色 ATTR）

基线 HEAD `origin/main = 822fadf`（2026-11-30）；worktree `/tmp/lume-r257-wt`，
分支 `r257-text-color-attr`。按 feat / test / docs 拆分留档，**未 push**。
本刀动了 `firmware/`，因此**已跑 `idf.py build` / `idf.py size`**；全部原始输出在
`artifacts/r257/`。

## 1. 先证后写：读码核对

| 简报断言 | 实证（以代码为准） | 处置 |
|---|---|---|
| bridge 无 TEXT_COLOR，Text 在 C 侧固定白字 | `lume_ui_bridge.c:465/473` `lv_obj_set_style_text_color(..., lv_color_white(), 0)`；全文无 TEXT_COLOR 分支 | 新增 ATTR + dispatch，用 `lv_color_hex((uint32_t)m->value)` |
| 两侧 ATTR 最大编号 57 | `lume_ui_bridge.h:92` `LUME_ATTR_LINE_SPACE`；`prelude.js:241` `ATTR_LINE_SPACE = 57`（手工枚举逐项核对） | 末尾追加 `= 58`，既有编号零改动 |
| prelude 有同构 color 管道 | `__color()` 在 `prelude.js:665-673` 解析 hex / theme token；`background` 的 bound-effect 写法在 `:746-754` | `style.color` 复用同构的 owned-effect 写法，仅对 Text 生效 |
| r256 登记的 ink 缺口 | `KNOWN-SIMPLIFICATIONS.md` r256 节；`shell.js:482-508` 的 `color` getter 已经写好，只是 prelude 不消费 | 补 prelude 消费端并更新失效注释；登记条目加「r257 已解除」 |
| guard harness 的 allowlist | 21 份 harness 内联 `R166_ALLOWED`，此前只列了 bridge 的 `.c` | 追加 `lume_ui_bridge.h` 路径，否则全量回归失败（已实测） |
| `prelude_runner.js` 钉住 prelude hash | 历史 r204/r221 先例：改 prelude 后必须重钉 SHA | 重钉为 `5c431cc5...`（新 hash） |

基线实测（改前）：`for t in tests/*.js` 123 份中 8 份 FAIL，7 份因 worktree 缺
`tools/lume/node_modules`（从主仓 `/home/ubuntu/lume` 只读软链后转 PASS），1 份
`playground_manifest` 因 origin/main 自带 `sources.js` 漂移（跑 `build.mjs` 后转 PASS）。
原始输出：`artifacts/r257/baseline_js_harnesses.txt`。

## 2. 实现

### 2.1 bridge ABI（`firmware/components/lume-ui-bridge/`）

- `include/lume_ui_bridge.h:93-95`：`lume_attr_t` 末尾追加 `LUME_ATTR_TEXT_COLOR`
  （值 58），注明 `msg.value` 为 0xRRGGBB、与 BG_COLOR 同通道。
- `lume_ui_bridge.c:639-643`：dispatch 新分支
  `lv_obj_set_style_text_color(obj, lv_color_hex((uint32_t)m->value), 0)`。
  创建路径不动：未指定 color 的 Text 仍由 `:465` 的 hardcode 白色渲染，
  **行为不回退**。

### 2.2 prelude（`firmware/components/lume-engine/prelude/prelude.js`）

- `:242-243`：ATTR 表末尾追加 `ATTR_TEXT_COLOR = 58`。
- `:758-771`：`__applyAttrs` 中仅当 `nodeType === NODE_TEXT && s.color !== undefined`
  时分派：函数 getter / theme 命名色字符串 → owned effect（随 theme.set 或依赖信号重发）；
  hex 字面量 → 单次 `setAttr`。复用 `__color()` 校验，非法值在发 wire 前抛错。
  View / Button / Arc 不消费 `style.color`，避免误伤 Arc 的 ring color 语义。

### 2.3 静态断言与 harness

- `tests/bridge_protocol.c:36-40`：新增
  `_Static_assert(LUME_ATTR_TEXT_COLOR == 58 && sizeof(msg.value) >= 3)`，锁住编号与
  0xRRGGBB 值域。gcc 编译 0 exit + 运行 0 exit。
- 新增 `tests/text_color_attr.js`：6 个 case（hex 直发 / theme 命名色 / theme.set 重发 /
  函数 getter / 未指定默认不发货 / 非 Text 不发货 / 非法值拒绝）。
- `tests/shell_segmented.js`：新增第 12 个 case，确认 SegmentedControl 三段的
  ATTR_TEXT_COLOR 事件随受控 value 与 theme.set 变化（深色 ink 落在选中段）。
- 21 份历史 guard harness 的 allowlist 追加 bridge 头文件路径；
  `tests/lib/prelude_runner.js` 重钉 prelude hash。两者都是预存 guard 的机械同步。

### 2.4 消费方与文档

- `runtime/shell.js:482-484`：更新失效注释（getter 本来就传 color，本刀让 prelude 真正消费）。
- `docs/KNOWN-SIMPLIFICATIONS.md` r256 节追加 r257 解除记录，原文保留。
- `docs/roadmap.md` 追加 r257 result 小节，未改任何里程碑 checkbox。
- `.d.ts` / `website/api.html` **未改**：JS 侧 `style.color` 的签名与取值域没有变化
  （`color?: string | (() => string)` 已在 Arc / Sparkline 等处使用），本刀只补齐 wire
  实现，不构成契约变更；`gen_api_docs.py --check` 仍绿（174 entries）。

## 3. 验证（原始输出在 `artifacts/r257/`）

### 3.1 固件构建（必跑项）

首次构建 600s 处被截断（`firmware-build.log`），增量重跑完成（`firmware-build-final.log`）：

```
[100%] Linking CXX executable lume.elf
[100%] Built target lume.elf
Generated /tmp/lume-r257-wt/firmware/build/lume.bin
lume.bin binary size 0x2e90c0 bytes. Smallest app partition is 0x640000 bytes. 0x356f40 bytes (53%) free.
Project build complete.
```

`idf.py size`（`idf-size.txt`）：

| 指标 | r255 基线 | r257 | 变化 |
|---|---:|---:|---:|
| Flash Code | 2,055,152 | 2,055,248 | +96 |
| Flash Data | — | 855,092 | — |
| DIRAM | 247,191 | 247,191 | 0（72.33%，Remain 94,569） |
| IRAM | 16,384 | 16,384 | 0，**Remain 0 硬线未破** |
| Total image | 3,050,523 | 3,051,595 | +1,072 |

增量来自新 dispatch case（Flash Code +96）与 prelude 嵌入字符串（Flash Data）。
无分区溢出、无 IRAM 挤占。

### 3.2 C ABI 断言

```
$ gcc -std=c11 -Wall -Wextra -Werror \
    -I firmware/components/lume-ui-bridge/include \
    -I firmware/components/lume-hotreload/include \
    -I firmware/components/lume-engine/include \
    tests/bridge_protocol.c -o /tmp/lume_bridge_protocol && /tmp/lume_bridge_protocol
bridge_protocol EXIT=0
```

### 3.3 Text color harness（`text-color-harnesses.txt`）

```
PASS text_color_attr hex literal posts ATTR_TEXT_COLOR exactly once
PASS text_color_attr named theme colour repaints on theme.set via the owned effect
PASS text_color_attr bound getter repaints on its own signal
PASS text_color_attr Text without color sends no ATTR_TEXT_COLOR (board default white)
PASS text_color_attr non-Text node does not claim the text-colour ATTR
PASS text_color_attr invalid Text colour is rejected before the wire
ALL TEXT COLOR ATTR CASES PASSED
PASS shell_segmented r257: selected-segment ink posts ATTR_TEXT_COLOR and repaints on theme.set
PASS 12 shell SegmentedControl cases
```

### 3.4 全量回归

```
# full tests/*.js after r257 changes (final), 124 files
real    4m5.597s
--- FAIL lines ---
(none)
```

`npm test --prefix tools/lume`（`npm-test.txt`）：
`# tests 87 / # pass 86 / # fail 0 / # skipped 1`。

`lume check --no-emu`：counter 与 timer_kit 均 `RESULT: PASS (4 steps, 0 failed; exit 0)`。

playground：`build.mjs` 输出 `PASS esbuild-wasm assets and 79 editable sources`、
`PASS prelude 69271 bytes; 79 apps`；`verify.mjs` 全 PASS，含
`PASS all 79 examples load at native 466 without runtime errors`。

站点脚本：`gen_api_docs.py --check` 绿（174 entries）、`check_website.py` 四类 none、
`gen_examples_gallery.py --check` 绿（79 cards）。

### 3.5 ASCII 纪律

`git diff -U0` 过滤新增手工代码行（排除 docs / 生成物）后 grep 非 ASCII：
`NO NON-ASCII IN ADDED CODE LINES`（`artifacts/r257/ascii-scan.txt`）。

## 4. 范围与未做事项

- 改动面：bridge h/c、prelude.js、Text color harness + guard allowlist、shell.js 注释、
  KNOWN-SIMPLIFICATIONS / roadmap / 本报告、artifacts/r257；
  另外重生成 `website/playground/prelude.js`（本刀 prelude 变更的派生）与
  `website/playground/sources.js`（origin/main 自带漂移的派生，跑 build.mjs 自动修正）。
- 未动 vendored（QuickJS / LVGL）、其他 examples 的 app.js、`tools/lume/` CLI。
- **未做真机验收**：本刀只证明 ATTR 链路与编译产物。CO5300 上文字对比度 / 观感、
  touch feel、sleep current、radio、bundle 推送等全部 deferred to board bring-up。
  未改里程碑 checkbox；未 push。
