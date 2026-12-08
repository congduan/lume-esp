# r377 Report: `lume.ui.shell.Chip` + `ChipGroup`（纯 JS runtime + 示例 app + host harness + 文档，零固件改动）

## §0 开场环境与基线（原始命令与输出）

```bash
cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
```

```text
f7c78263 (HEAD -> main, origin/main) docs(r376): add r376 report, roadmap result and known-simplifications entry
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.4G  93% /
```

基线与 `origin/main` 完全对齐（`f7c78263`，`0 0`），工作区干净，磁盘占用 93%（未跑 `idf.py build` 与 esp32sim）。

---

## §1 源码实证与设计取舍

开工前对照 `runtime/shell.js`、`firmware/components/lume-engine/prelude/prelude.js`、`website/playground/renderer.js` 与 `tests/design_token_audit.js` 核实了以下关键点（以源码实证为准）：

1. **Pill 圆角选型**：采用 `borderRadius: 999`（与 `Badge`/`Pill`/`IconButton` 保持一致）。`tests/design_token_audit.js:402` 对 `r >= 900` 直接按 pill 豁免 `card-radius <= 12px` 检查，且在 `minTouch: true`（48px 高）或自定义 `style.height` 下始终保持全胶囊圆角。
2. **选中态对比文字颜色**：构造期复用 r373 `bcThemeColors()` / `bcResolveStyleColor()` 将全部主题键与 `style.background`/`backgroundColor`/`borderColor` 静态字面量化为 `#RRGGBB`（0 owned effects）。选中态背景 `activeBg` 默认取 `colors.accent`（`#40D8B0`），文字颜色按相对亮度 `lum = (299R + 587G + 114B)/1000` 判定：`lum >= 128` 取 `colors.bg`（`#07111D`，与 `Badge`/`Pill` `badgeInverseHex()` 一致），深色自定义 `color`（如 `#112233`）自动切换为 `colors.text`（`#F2F7FB`），保证可读性。
3. **`removable: true` 删除位与点击分发**：实证 `website/playground/renderer.js:21` 在事件命中时自底向上找到第一个注册在 `press` 集合里的节点后立即 `break`（LVGL 亦默认关闭 `LV_OBJ_FLAG_EVENT_BUBBLE`）。因此 `Chip` 根 `View` 挂 `onPress(!selected)`，右端 `'x'` 删除位为独立子 `View`（14px 宽 + 4px `gap` = +18px）挂 `onRemove()`：点击 `'x'` 仅触发 `onRemove`，点击主体仅触发 `onPress(!selected)`，互不串扰；无有效回调或 `disabled: true` 时均挂 0 个 press handler。
4. **`ChipGroup` 流式换行布局（列容器套左对齐行容器，无绝对定位）**：根 `View` 为 `flexDirection: 'column', alignItems: 'start', gap: rowGap`，按 `innerW`（解析链 `maxWidth > style.width > declared[parent].width > __lumeScreen.w > 448` 扣除水平 `padding`）逐行累加 `chipEstimateWidth` 与 `gap`，超出则换新行；每行生成一个 `flexDirection: 'row', justifyContent: 'start', gap: gap, height: chipH` 的行 `View` 承载该行 `Chip`，根总高精确等于 `rows.length * chipH + (rows.length - 1) * rowGap + padT + padB`。无需 `position: 'absolute'`，LVGL 与浏览器模拟器 CSS flexbox 布局口径完全一致，且单枚超宽芯片自动钳位到 `innerW` 并以 `longMode: 'dots'` 截断。
5. **触控红线与 `minTouch: true`**：`tests/design_token_audit.js:340-360` 要求所有注册 `press` 的节点 `w >= 48 && h >= 48`，`Chip` 默认尺寸按简报实现 `sm`（28px 高 / 12px 字 / 10px 水平内边距）与 `md`（36px 高 / 14px 字 / 14px 水平内边距），并支持 `minTouch: true`（`ChipGroup` 同步透传）将宽高下限撑至 `>= 48x48`。消费方 `examples/chip_group_demo/app.js` 开启 `minTouch: true` 并遵守 14/20px 两级字号与等宽 `3x 144x48` 底部按钮，实现 `design_token_audit` 0 violations / 0 新增 ACCEPTED 例外。
6. **无 `Clickable` 现成组件**：实证 `runtime/shell.js` 中并无 `Clickable` 导出（简报为概念性表述），由 `minTouch: true`（在 `Chip` 与 `ChipGroup` 均支持）直接满足 >=48x48 触控需求。
7. **`single` 模式 `allowDeselect: false` 语义**：点击已选芯片时，`allowDeselect: true`（默认）向 `onChange` 交付新数组 `[]`；`allowDeselect: false` 向 `onChange` 交付新数组 `[key]`（保留当前选中键且永不修改调用方入参）。
8. **资源与销毁不变量**：零 `Canvas`、零 timer、零 owned effect、零新增 `onPause` 订阅；所有 `View` 显式写 `borderRadius` 与 `scroll: 'none'`（以及 `padding`/`gap`），所有 `Text` 显式写 `longMode: 'dots'` 与 `scroll: 'none'`；`ChipGroup` 的 `shell.dispose(root)` 逐个调用子 `Chip` 的 `dispose()` 再清理行容器与根节点，幂等且不残留 `cleanups` 或 `__pressHandlers` 项。

---

## §2 交付物与提交拆分（未推送）

1. `b9a05efa` — `feat(r377): add lume.ui.shell.Chip and ChipGroup` (`runtime/shell.js`, +435 lines)
2. `e98e8f39` — `docs(r377): declare Chip and ChipGroup in lume.d.ts and regenerate api.html` (`runtime/types/lume.d.ts`, `website/api.html`, 242 -> 244 API entries)
3. `3f1d3bf8` — `feat(r377): add chip_group_demo, register 124th catalog entry and rebuild playground` (`examples/chip_group_demo/app.js`, `tools/playground/build.mjs`, `website/playground/page.js` icon `CH` / square, `website/playground/index.html`, `website/examples.html` 124 cards, `tests/design_token_audit.js` 124 = 39 round + 85 square, `tests/ws_echo.js` 124 apps, playground bundles & sources)
4. `e92e0b4e` — `test(r377): add r377_chip host harness (20/20 cases)` (`tests/r377_chip.js`)
5. 文档提交 — `docs(r377): add r377 report, roadmap result and known-simplifications entry` (`docs/r377-report.md`, `docs/roadmap.md`, `docs/KNOWN-SIMPLIFICATIONS.md`)

---

## §3 验证原始输出（纯宿主 + `--no-emu` + playground，无真机验收）

### 1. `node tests/r377_chip.js`

```text
PASS r377_chip 1 exports shell.Chip & shell.ChipGroup with View roots, no leaked helpers, 0 Canvas/timers/effects/onPause
PASS r377_chip 2 Chip applies md/sm sizes, width formula, pill radius 999, longMode:dots and minTouch:true floor
PASS r377_chip 3 Chip renders unselected surfaceAlt/textDim, selected accent/contrast, and custom color contrast
PASS r377_chip 4 Chip removable:true adds +18px width, renders ASCII x slot and triggers onRemove independently
PASS r377_chip 5 Chip onPress reports toggled target state without internal flip and guards disabled/bad callbacks
PASS r377_chip 6 Chip returns legal empty View for null/non-object props and throws TypeError on bad label/size
PASS r377_chip 7 Chip literalizes custom theme & style colors with 0 owned effects and honors style escape-hatch
PASS r377_chip 8 Chip shell.dispose(root) removes subtree, blocks post-dispose presses and is idempotent
PASS r377_chip 9 ChipGroup single mode takes first matching key and replaces selection with new array
PASS r377_chip 10 ChipGroup single mode honors allowDeselect true (clears) and false (retains key)
PASS r377_chip 11 ChipGroup multiple mode adds/removes keys cleanly without mutating frozen inputs
PASS r377_chip 12 ChipGroup attaches 0 press handlers when onChange is missing or non-function
PASS r377_chip 13 ChipGroup wraps rows by maxWidth, computes exact height with gap/rowGap and resolves width chain
PASS r377_chip 14 ChipGroup validates items 1..12, unique keys, mode/size TypeError and gap/rowGap RangeError
PASS r377_chip 15 ChipGroup skips malformed items and returns legal empty View when all items are bad
PASS r377_chip 16 ChipGroup renders disabled chips in textDim with 0 press handler while siblings remain active
PASS r377_chip 17 ChipGroup enforces scroll:none, explicit borderRadius, longMode:dots, 0 effects and passthrough props
PASS r377_chip 18 ChipGroup shell.dispose(root) removes full subtree, clears all chip handlers and is idempotent
PASS r377_chip 19 chip_group_demo toggles chips, enforces disabled OTA, switches MODE single/multiple, cycles and resets
PASS r377_chip 20 chip_group_demo renders and logs chip n/a without throwing when shell.ChipGroup is absent
PASS r377_chip 20/20 cases
```

### 2. 回归 harness（`r373_breadcrumb` / `r375_number_input` / `r374_menu` / `r370_rating`）

```text
PASS r373_breadcrumb 18/18 cases
PASS r375_number_input 18/18 cases
PASS r374_menu 18/18 cases
PASS r370_rating 16/16 cases
```

### 3. 全量 `tests/*.js` sweep（含 `design_token_audit` 124 apps / 0 violations 与 `ws_echo` 124 apps）

```text
total=200 fail=0
```

`tests/design_token_audit.js` 末尾汇总：

```text
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=124 violations=0 (round=0 square=0) accepted=181 (round=59 square=122)
```

### 4. `npm test --prefix tools/lume`

```text
1..121
# tests 121
# suites 0
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 10945.888136
```

### 5. `lume check --no-emu`（`chip_group_demo` 与 `counter`）

```text
lume check examples/chip_group_demo

[PASS] bundle   209827 bytes (68 ms)
[PASS] composition 124 playground (39 round + 85 square), 0 problems
[PASS] contract 40 namespaces (108 JS, 276 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
lume check examples/counter

[PASS] bundle   2249 bytes (17 ms)
[PASS] composition 124 playground (39 round + 85 square), 0 problems
[PASS] contract 40 namespaces (108 JS, 276 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
```

### 6. `lume contract` / `lume composition` / `gen_api_docs.py --check` / `check_website.py`

```text
contract: 0 problem(s) across 40 namespaces (108 JS, 276 d.ts, 0 warning(s))
composition: 0 problem(s) across 124 apps
api.html is up to date with lume.d.ts (244 entries)
examples.html gallery up to date (124 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 244 catalog entries, 244 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
```

### 7. 零固件改动检查

```bash
git diff --stat -- firmware/ sdkconfig*
```

```text
(empty output)
```

### 8. ASCII-only 自查（新增文件 + `shell.js` + `lume.d.ts` 新增行）

```bash
LC_ALL=C grep -nP '[^\x00-\x7F]' runtime/shell.js examples/chip_group_demo/app.js tests/r377_chip.js || echo "NEW_AND_SHELL_ASCII_CLEAN"
git diff -U0 -- runtime/types/lume.d.ts | grep '^+' | LC_ALL=C grep -nP '[^\x00-\x7F]' || echo "DTS_DIFF_ASCII_CLEAN"
```

```text
NEW_AND_SHELL_ASCII_CLEAN
DTS_DIFF_ASCII_CLEAN
```

（注：`runtime/types/lume.d.ts` 历史旧行 2..574/2508..3048 原有非 ASCII 注释未动；本轮新增的 `Chip`/`ChipGroup` 声明全部纯 ASCII。）

### 9. Playground 构建两轮幂等

```bash
node tools/playground/build.mjs >/dev/null && \
node tools/playground/build.mjs >/dev/null && \
timeout 20 git status --short --untracked-files=no && echo "GIT_STATUS_CLEAN_AFTER_2X_BUILD"
```

```text
GIT_STATUS_CLEAN_AFTER_2X_BUILD
```

---

## §4 未验项与边界说明

- **No on-device or emulator acceptance**：本轮全部为纯宿主（Node `prelude_runner` + `lume check --no-emu` + playground bundle 构建与静态校验），未跑 `idf.py build` 与 esp32sim（磁盘 93%），未进行物理 ESP32-S3-Touch-AMOLED-2.16 真机验收。
- **Deferred to board bring-up**：CO5300 480×480 AMOLED 上 `borderRadius: 999` 胶囊圆角与 `0.62 * fontSize` 字符宽估算在不同字体缩放下的实际贴合度、`sm`（28px）/ `md`（36px）/ `minTouch`（48px）芯片及 `removable` 14px `'x'` 删除位在 CST9220 电容触控上的点击手感与误触率均留待接板实测。
- 未改动 `docs/roadmap.md` 中任何 milestone checkbox，未改动 vendored 组件（QuickJS-NG / LVGL）。
