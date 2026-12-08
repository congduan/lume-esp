# r379 Report: `wearable-spec-audit` `thinPad` 遮蔽盲区修正 + 3 app 真违规清零（纯 app/测试层，零固件改动）

## §0 基线与开场实证（原始命令与输出）

```bash
git rev-parse HEAD && git status -s && node tests/wearable-spec-audit.js --json | head -8 && grep -n "padding: [1-7][^0-9]" examples/*/app.js
```

```text
be5e6c93d570d00ec18e5e634eec7ea8cd29c35d
{
 "total": 124,
 "smallCta": 0,
 "manyType": 0,
 "thinPad": 0,
 "results": [
  {
   "name": "counter",
examples/control_center/app.js:366:    padding: 7, gap: 0, borderRadius: 12, borderWidth: 1,
examples/control_center/app.js:377:    padding: 7, gap: 0, borderRadius: 12, borderWidth: 1,
examples/device_monitor/app.js:241:    alignItems: 'center', padding: 6, scroll: 'none'
examples/divider_demo/app.js:326:    padding: 6,
```

全量 124 个 playground catalog app 按 `/padding\s*:\s*(\d+)/g` 扫描实证：

```text
control_center round thin: [ 7, 7 ] all: [ 0, 0, 8, 8, 7, 7, 0 ]
divider_demo square thin: [ 6 ] all: [ 40, 0, 0, 12, 12, 6 ]
device_monitor round thin: [ 6 ] all: [ 40, 6, 0 ]
```

**盲区确认**：三个 app 同文件内均存在合法的 `padding: 0`，原 `tests/wearable-spec-audit.js` 用 `minPad = Math.min(...pads)` + `0 < minPad < 8` 判定导致三者 `minPad = 0` 被静默吞掉，审计假绿（`thinPad: 0`）。

磁盘 93%（剩 3.5G），本轮零固件/零 runtime 改动，未跑 `idf.py build` 与 esp32sim。

---

## §1 改动内容与尺寸核算（含简报假设实证纠偏）

### 1.1 `tests/wearable-spec-audit.js` 判定与输出修正（commit `5ae7cd6b`）

- **口径修正**：将 `isThinPad` 从 `r.minPad !== null && r.minPad > 0 && r.minPad < 8` 改为逐声明过滤 `const thinPads = pads.filter(p => p > 0 && p < 8)`、`const isThinPad = r => Array.isArray(r.thinPads) && r.thinPads.length > 0`。
- **边界保持**：`padding: 0` 仍合法不违规；仅检测字面量 `padding: N`（不扩展到 `paddingLeft`/`paddingTop` 等分边属性，避免引入假阳性）。
- **向后兼容**：保留既有 JSON 顶层字段（`total`, `smallCta`, `manyType`, `thinPad`, `results`）与 `results[i].minPad`，新增 `results[i].thinPads` 数组；文本 / `--json` / `--check` 三个输出均列出具体违规值（如 `thinPads=[7,7]px`）；`--json --check` 保持 stdout 为合法 JSON 且有违规时 `exit 1`。
- **头注释同步**：更新规则说明为逐条 `padding: N`（`0` 或 `>= 8px`）。

**仅修审计脚本、尚未改 3 个 app 时的原始输出（证明盲区已消除）：**

```text
=== default ===
Wearable-UI-SPEC audit: 124 apps
  primary CTA < 72px (G2 0.15D): 0 apps
  font-size levels > 3 (G1):      0 apps
  padding < 8px (G1/G2 grid):     3 apps

worst primary-CTA offenders (first 20):

font-level >3 (first 20):

padding <8px (0 < pad < 8, first 20):
  control_center [round] thinPads=[7,7]px
  divider_demo [square] thinPads=[6]px
  device_monitor [round] thinPads=[6]px
exit=0
=== --check ===
Wearable-UI-SPEC audit: 124 apps
  primary CTA < 72px (G2 0.15D): 0 apps
  font-size levels > 3 (G1):      0 apps
  padding < 8px (G1/G2 grid):     3 apps

worst primary-CTA offenders (first 20):

font-level >3 (first 20):

padding <8px (0 < pad < 8, first 20):
  control_center [round] thinPads=[7,7]px
  divider_demo [square] thinPads=[6]px
  device_monitor [round] thinPads=[6]px

FAIL wearable-spec-audit: 3 violation(s) across 124 apps
  [thin-pad] control_center [round] thinPads=[7,7]px
  [thin-pad] divider_demo [square] thinPads=[6]px
  [thin-pad] device_monitor [round] thinPads=[6]px
exit=1
=== --json --check ===
exit=1
JSON valid, thinPad=3
```

### 1.2 3 个 app 的 8px 网格对齐与尺寸核算（commit `39987ba6`）

| App | 改前 | 改后 | 容器内尺寸与整屏布局核算 | 简报纠偏 / 备注 |
|---|---|---|---|---|
| `examples/control_center/app.js` | `brtCard` (`y:138, 320x66, padding:7, borderWidth:1`)、`volCard` (`y:210, 320x66, padding:7, borderWidth:1`)；`brtCanvas`/`volCanvas` `296x52`、`ry=35`、阴影 `ry+2` | `brtCard` (`y:138, 320x68, padding:8, borderWidth:1`)、`volCard` (`y:212, 320x68, padding:8, borderWidth:1`)；`brtCanvas`/`volCanvas` `296x50`、`ry=33`、阴影 `ry+1` | **卡片内 border-box 严格零溢出**：高 `50 + 2*8(padding) + 2*1(border) = 68 == 68`，宽 `296 + 16 + 2 = 314 <= 320`。<br>**Canvas 内零裁切**：顶部太阳/喇叭图标与文字仍在 `y=3..17`；`r=15` 滑块（`tests/control_center.js:74` 静态断言强约束 `c.fillCircle(tx, ry, 15,`）占 `33-15=18` 至 `33+15=48`，与顶部文案留 1px 间隙；阴影 `ry+1=34, r=15` 占 `19..49 < 50`。<br>**SafeArea（339x339 @ 480 / 329x329 @ 466）零溢出**：`brtCard 138..206`，6px 间距，`volCard 212..280`，6px 间距，`resetBtn 286..334 <= 339`（466 下 `278+48=326 <= 329`）。Canvas 总面积微降（`30784 -> 29600`），远低于 `CANVAS_BUDGET=230400`。 | 组合采用「卡片 `66->68` + canvas `52->50`」，相比单改 canvas `52->50` 额外消除了 `borderWidth: 1`（2px）在 border-box 下的 2px 纵向紧绷，且 `tests/control_center.js` 零断言改动全绿。 |
| `examples/divider_demo/app.js` | `controls` Stack (`y:336, 400x64, padding:6, gap:12`)；`variantBtn`/`themeBtn` `184x52` | `controls` Stack (`y:336, 400x64, padding:8, gap:12`)；`variantBtn`/`themeBtn` `184x48` | **横向**：`400 - 2*8 = 384 >= 184 + 12 + 184 = 380`（4px 裕量）。<br>**纵向**：改前按钮高 `52` 在 `padding:8` 下会 `52 + 16 = 68 > 64` 溢出 4px；同步将按钮高由 `52 -> 48` 后 `48 + 16 = 64 == 64` 零溢出，`controls` 底部仍为 `336 + 64 = 400 == 400`，且 `48 >= 48` 满足触控红线。 | 实证发现若只改 `padding: 6->8` 会导致 52px 按钮纵向溢出 4px，同步将两按钮改为 `height: 48` 解决。 |
| `examples/device_monitor/app.js` | `card()` L241 `padding: 6`（`ROW_H = 38`, `borderWidth: 1`） | `card()` L241 `padding: 8`（`ROW_H = 38` 不变） | **卡片内**：`38 - 2*1(border) - 2*8(padding) = 20px`（不计 border 为 `22px`），内部两 `Text` 为默认 14px 字号，`14 <= 20`（6px 裕量，不溢出）。<br>**整屏 `screenRoot` 纵向核算**：480 方屏 `2*24 + 40 + 2*131 + 56 + 3*24 = 478 <= 480`；466 圆屏逻辑 `2*70 + 28 + 2*104 + 58 + 3*12 = 470`（物理约 `456 <= 466`），均无变化。 | **实证纠偏**：源码检查确认 `card()`（L236–246）是未被 `screenRoot` 调用的遗留辅助函数（`screenRoot` 使用 `monitorMetric()`，esbuild 构建 playground 时已将 `card()` tree-shake，故 `website/playground/apps/device_monitor.js` 零字节变动），且其内部 Text 未设 `fontSize: 12` 而是默认 14px。另注 L154 `FOOT_PAD = IS_ROUND ? 6 : 12` 为 r376 Playwright 实测调优的动态变量引用（非字面量 `padding: N`），本轮有意不改动以保留 r376 圆屏实测结果。 |

### 1.3 提交拆分清单（全部本地 `main`，未推送）

1. `5ae7cd6b` — `test(r379): fix thinPad masking blind spot in wearable-spec-audit`
2. `39987ba6` — `fix(r379): align control_center, divider_demo and device_monitor padding to 8px grid`
3. 文档与 playground 提交 — `docs(r379): rebuild playground bundles and add r379 report, roadmap and known-simplifications updates`

---

## §2 验证原始输出（纯宿主 + `--no-emu` + playground，无真机验收）

### 1. `node tests/wearable-spec-audit.js`（修复后）

```text
Wearable-UI-SPEC audit: 124 apps
  primary CTA < 72px (G2 0.15D): 0 apps
  font-size levels > 3 (G1):      0 apps
  padding < 8px (G1/G2 grid):     0 apps

worst primary-CTA offenders (first 20):

font-level >3 (first 20):

padding <8px (0 < pad < 8, first 20):
exit=0
```

### 2. `node tests/wearable-spec-audit.js --check`

```text
Wearable-UI-SPEC audit: 124 apps
  primary CTA < 72px (G2 0.15D): 0 apps
  font-size levels > 3 (G1):      0 apps
  padding < 8px (G1/G2 grid):     0 apps

worst primary-CTA offenders (first 20):

font-level >3 (first 20):

padding <8px (0 < pad < 8, first 20):

PASS wearable-spec-audit: 0 violations across 124 apps
exit=0
```

### 3. 负向变异自测（临时向 `examples/counter/app.js` 注入 `/* mutation: padding: 0, padding: 6 */`，随后 `git checkout --` 还原）

同时注入 `padding: 0` 与 `padding: 6` 以验证 `padding: 0` 不再遮蔽 `padding: 6`：

```text
=== Negative mutation test (inject padding: 0 + padding: 6 into examples/counter/app.js) ===
Wearable-UI-SPEC audit: 124 apps
  primary CTA < 72px (G2 0.15D): 0 apps
  font-size levels > 3 (G1):      0 apps
  padding < 8px (G1/G2 grid):     1 apps

worst primary-CTA offenders (first 20):

font-level >3 (first 20):

padding <8px (0 < pad < 8, first 20):
  counter [square] thinPads=[6]px

FAIL wearable-spec-audit: 1 violation(s) across 124 apps
  [thin-pad] counter [square] thinPads=[6]px
mutation_check_exit=1
mutation_json_check_exit=1
json_valid=true thinPad=1 counter={"name":"counter","shape":"square","typeLevels":3,"fontSizes":[12,20,48],"radii":[0,12,999],"minPad":0,"thinPads":[6]}
after_revert_diff=0 lines
```

### 4. `node tests/wearable-spec-audit.js --json | head -8`

```text
{
 "total": 124,
 "smallCta": 0,
 "manyType": 0,
 "thinPad": 0,
 "results": [
  {
   "name": "counter",
```

### 5. `lume check --no-emu`（3 个改动 app）

```text
--- control_center ---
lume check examples/control_center

[PASS] bundle   215904 bytes (66 ms)
[PASS] composition 124 playground (39 round + 85 square), 0 problems
[PASS] contract 40 namespaces (108 JS, 276 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
--- divider_demo ---
lume check examples/divider_demo

[PASS] bundle   209336 bytes (61 ms)
[PASS] composition 124 playground (39 round + 85 square), 0 problems
[PASS] contract 40 namespaces (108 JS, 276 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
--- device_monitor ---
lume check examples/device_monitor

[PASS] bundle   9056 bytes (16 ms)
[PASS] composition 124 playground (39 round + 85 square), 0 problems
[PASS] contract 40 namespaces (108 JS, 276 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
```

### 6. 专项 harness + 全量 `tests/*.js` sweep

专项 harness（`control_center`, `r355_divider`, `device_monitor`, `design_token_audit`）：

```text
ALL CONTROL CENTER HARNESS CASES PASSED
ALL r355_divider CHECKS PASSED (15 cases)
PASS stub API existence (19/19 lume.* paths are functions)
PASS signal refresh path (PMIC/IMU/net/BLE/storage -> text signals, 5 press targets)
PASS 480 geometry (canvas=196x140,196x140, cards=4x204x127, minFont=12)
PASS 466 geometry (canvas=190x136,190x136, cards=4x143x101, minFont=12)
PASS ASCII-only source
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=124 violations=0 (round=0 square=0) accepted=181 (round=59 square=122)
```

全量 `tests/*.js` sweep：

```bash
for f in tests/*.js; do node "$f" >/dev/null 2>&1 || echo "FAIL $f"; done; echo DONE
```

```text
DONE
```

（200/200 全部通过，无 FAIL 行；注：首次与 `lume check` 并行串联跑时 `tests/music_player.js` 偶发一次计时抖动，随后单独 3x 复测与全量串行 sweep 均 0 FAIL。）

### 7. `npm test --prefix tools/lume`

```text
# tests 121
# suites 0
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 10834.906473
```

### 8. Playground 重建（两轮幂等）+ 站点校验 + ASCII 检查 + 零固件/零 runtime 改动

`node tools/playground/build.mjs` 连续运行两遍摘要：

```text
PASS bundle control_center 215904 bytes
PASS bundle device_monitor 9056 bytes
PASS bundle divider_demo 209336 bytes
PASS esbuild-wasm assets and 124 editable sources
PASS prelude 102632 bytes; 124 apps
```

playground 产物仅涉及上述 3 个 app（`website/playground/apps/{control_center,divider_demo}.js`、`website/playground/sources/{control_center,device_monitor,divider_demo}.js`、`website/playground/sources.js`；`apps/device_monitor.js` 因 `card()` 被 tree-shake 零变化）。

`python3 scripts/check_website.py` 与 ASCII 检查：

```text
examples.html gallery up to date (124 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 244 catalog entries, 244 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
FILES_ASCII_CLEAN
```

零固件/零 runtime 改动核查：

- 相对本轮基线 `be5e6c93`：`git diff --stat be5e6c93..HEAD -- firmware/ runtime/ sdkconfig*` 为空（本轮零固件/零 runtime 改动）。
- 相对 `origin/main`（`f7c78263`，落后本地未推送的 r377/r378 共 17 个 commit）：`git diff --stat origin/main..HEAD -- firmware/ sdkconfig*` 为空；`origin/main..HEAD -- runtime/` 仅包含 r377 未推送的 `runtime/shell.js` 与 `runtime/types/lume.d.ts`（本轮零改动）。

---

## §3 未验项与边界说明

- **No on-device or emulator acceptance**：本轮验证全部为纯宿主机（`wearable-spec-audit.js --check` + 负向变异 + `lume check --no-emu` + 200/200 `tests/*.js` + 121/121 CLI 单测 + `check_website.py` + playground 两轮幂等），未跑 `idf.py build` 与 esp32sim（磁盘 93%），未进行物理 ESP32-S3-Touch-AMOLED-2.16 真机验收。
- **Deferred to board bring-up**：`control_center` 8px 内边距滑块卡片与 6px 卡片/按钮间距在 CO5300 AMOLED 圆屏上的实屏紧凑度与触控拖动体验、`divider_demo` 48px 底部按钮在 CST9220 上的点击手感，均留待接板轮验收。
- 未改动 `docs/roadmap.md` 中任何 milestone checkbox；未改动 vendored（QuickJS/LVGL）、bridge ABI、`.d.ts` 或 prelude C 字符串。
