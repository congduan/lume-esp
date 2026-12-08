# r376 — UI 巡检剩余真实问题修复（app 级，按 WEARABLE-UI-SPEC 逐个修）

## §0 开场必做（原样输出）

```bash
cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
```

```text
0dc3aae6 (HEAD -> main, origin/main) fix(perf,r375): simulator border-box parity fixes 60% of apparent layout bugs
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.4G  93% /
```

基线精确落在 `0dc3aae6`，与 `origin/main` 为 `0 0`，开场工作区干净，磁盘 93%（3.4G 可用）。

> 注：本轮执行期间外部流程在 `runtime/shell.js:3488-3504` 合入了一笔 `LineChart` 首尾 X 轴标签向内夹紧的修复（避免 `line_chart_demo` 的 `T6` 溢出右边界）。按 §0 纪律未回退他人改动，核验 `line_chart_demo` DOM（`rectClips=0`, `T6:(410..480)`）并同步更新 `tests/r365_line_chart.js` 断言（17/17 PASS）。

---

## §1.0 巡检基线（动手前实证）

通过本地静态 HTTP 服务加载 `website/playground/index.html`（含 r375 的 `.lume-node { box-sizing: border-box }` 修复），使用 Playwright（`/home/ubuntu/.npm/_npx/705bc6b22212b352/node_modules/playwright`）渲染目标 app 及全量 123 app DOM 扫描，截图与拼图保存在 `/tmp/r376/`（不污染 `artifacts/`）：

- 目标基线拼图：`/tmp/r376/before/montage.png`
- 扩扫候选用例拼图：`/tmp/r376/extra/montage.png`
- DOM 原始测量：`/tmp/r376/before/report.json`、`/tmp/r376/round-scan/report.json`

### 修复前五维巡检判定表（视觉 + DOM 实测联合佐证）

| app | 屏幕形态 | 重叠 | 裁切 | 未居中 | 按钮大小 | 边距/分布 | 实证结论 |
|---|---|---|---|---|---|---|---|
| `adc_meter` | round 466 | 紧密（TREND底311 vs 按钮顶319，视觉紧贴；按钮底367 vs footer 371仅4px） | OK（圆内 d≤221） | OK | OK（151×48 等宽） | 底部仅4px紧贴 | **真问题（间距过紧，不符8px网格）** |
| `dashboard` | round 466 | **4张卡片底行溢出9.3px**；canvas `X 0.00` 漏出压在标签按钮后 | **底栏青块 64×24 @ y=442..466 (d=235.2>233) 裁切**；`SYSTEM` 右下角 d=233.4>233 | 整体右偏7px（84..396 on 466） | OK（98×48 等宽） | 卡片内边距12px致内容爆高 | **真问题（4处叠加）** |
| `date_picker_demo` | square 480 | OK | OK（仅隐藏锚点 0,480） | `OPEN` 左对齐半宽(200px vs 328px) | — | **底部留白134px（y=346..480）** | **真问题（垂直分布失衡+主操作过小）** |
| `device_monitor` | round 466 | **底卡第2行 `Storage...` y=382..402 溢出底卡底边395（7.3px）** | **`Device` 标题 d=237.3>233 超出可见圆** | OK | — | PAD_Y=60 偏顶 | **真问题（圆屏裁切+底卡溢出）** |
| `spectrum` | round 466 | OK | **底部提示 `TAP START...` y=382..404 d=236.2>233 裁切** | 右偏7px（84..396 on 466） | — | — | **真问题（圆屏裁切）** |
| `particles` | square 480（切圆屏时） | OK | 方屏 OK；**`__A_View/__A_Button` 误传 `__A_style(p)` 致切圆屏466不缩放、四角越界** | OK | OK（190×48 等宽） | — | **真问题（圆屏切换 shim 缺口）** |
| `perf_jsstats` | square 480 | OK | OK | 内容收在 [76,404] | **`START SOFT ANIM`=168×48 vs `+TIMER`=72×48 vs `-TIMER`=72×48** | — | **真问题（同级按钮宽差2.33倍）** |
| `sokoban` | square 480 | OK | OK | OK | **实测已等宽：`< PREV`/`RESET`/`NEXT >` 均为 124×48** | OK（44..436） | **r375修后已无问题（无需硬改）** |
| `pagination_demo` | square 480 | OK | OK | OK | **实测已等宽：5槽均为 80×48，`CYCLE`/`SIZE` 均为 194×48** | OK（40..440） | **r375修后已无问题（无需硬改）** |
| `calculator` *(扩扫)* | square 480 | OK | OK | — | **`AC`=97.2 `DEL`=106.7 `/`=80.8 `*`=83.4，列不对齐** | OK | **真问题（`flexGrow:1` 无显式宽）** |
| `ble_uart` *(扩扫)* | square 480 | OK | OK | — | **`Ping`=107.4 `Advertise`=141.2 `Stop`=111.3** | OK | **真问题（`flexGrow:1` 无显式宽）** |
| `files` *(扩扫)* | round 466 | OK | OK | — | **`NEW`=85.8 `VIEW`=89.1 `DEL`=80.1** | OK | **真问题（`flexGrow:1` 无显式宽）** |
| `img_view` *(扩扫)* | round 466 | OK | OK | — | **`NEXT`=146.6 `MODE`=154.4** | OK | **真问题（`flexGrow:1` 无显式宽）** |

---

## §1.1 契约实证与逐 app 修复（DOM 前后数值对照）

### 契约实证（动手前已核验源码）

1. **`__lumeScreen.shape`**：`website/playground/runtime.js:1225` 仅注入 `{ w: screen.w, h: screen.h }`（466×466 或 480×480），并未挂载 `shape` 字段；与 `runtime/shell.js:2185/2366`（`Tabs`/`Accordion`）一致，圆屏判定必须同时兼容 `screen.shape === 'round' || (sw === 466 && sh === 466)`。
2. **`safeInsets('round', size)` 与 `SafeArea`**：`runtime/shell.js:729-764` 计算内切正方形 `side = Math.floor(size / Math.SQRT2)`（466→`insets={68,69,69,68}, side=329`；480→`insets={70,71,71,70}, side=339`）。`SafeArea` 不透传 `style` 且未 `import shell.js` 的纯全局脚本（如 `device_monitor`、`tests/device_monitor.js` 直接 `vm` 执行裸 `app.js`）不可新增 ESM `import`，因此能导入 `shell.js` 的 app（如 `dashboard`）直接调用 `lume.ui.shell.safeInsets('round', size)`，裸脚本优先调用 `lume.ui.shell.safeInsets` 并带等价公式兜底。
3. **同级按钮宽不一根因**：`perf_jsstats` 为显式不等宽（168 vs 72）；`calculator`/`ble_uart`/`files`/`img_view` 均因仅写 `flexGrow: 1` 而无显式 `width`，浏览器 CSS 默认 `flex-basis: auto` 把文字固有宽叠加进等分空间，改为按行内净宽计算的显式等宽即可同时在 LVGL 与浏览器像素级对齐。

### 修复前后 DOM Bounding Box 对照

- 修复后拼图：`/tmp/r376/after/montage.png`、`/tmp/r376/after-extra/montage.png`

| app | 指标 | 修复前 DOM | 修复后 DOM | 结果 |
|---|---|---|---|---|
| `adc_meter` | TREND 底 → 按钮顶 / 按钮底 → footer 顶 | `311 → 319` (8px) / `367 → 371` (4px)；按钮 151×48 | `295 → 311` (**16px**) / `359 → 369` (**10px**)；按钮 148×48 等宽，d≤220.6 | PASS |
| `dashboard` | 底部青块 (`id=28`) | `(201,442) 64×24 -> (265,466) d=235.2` **[CIRC_CLIP]**（缺 `padding:0` 被 theme.spacing=12 撑高至 24px） | `(205,401) 56×4 -> (261,405) d=174.3` | PASS |
| `dashboard` | 4张卡片底行文字 & `SYSTEM` 按钮 | 卡片底 `210` vs 文字底 `219.3`（**溢出9.3px**）；`SYSTEM` `(298,352) d=233.4`；canvas `X 0.00` 漏出 | 卡片底 `196` vs 文字底 `193.3`（**0溢出**）；`GAUGE/TRACE/SYSTEM` `77..389` 居中 `d=214.3`；cover 扩至 `H=360` 零漏字 | PASS |
| `date_picker_demo` | 垂直覆盖 & 主操作 CTA | 内容 `y=48..346`（底部空 134px）；`OPEN` `(76,236) 200×56` | `[44,436]` 对称铺满 `y=44..428`；新增值卡片；`OPEN` `(44,308) 392×72`（符合 G2 ≥72px 拇指区规范） | PASS |
| `device_monitor` | 标题 `Device` & 底卡第2行 | `Device` `(78,53.3) d=237.3` **[CIRC_CLIP]**；底卡 `350..395` vs `Storage...` `382.2..402.3`（**溢出7.3px**） | `Device` `(80,66.7) d=226.0`；底卡内 `341.8..384.2`（**0溢出**）；`circleClips=0`；4张卡片仍为 `143×101`（480 为 `204×127`） | PASS |
| `spectrum` | 圆屏居中 & 底提示 | `TAP START...` `(84,382) d=236.2` **[CIRC_CLIP]** | `(77,372) d=224.2`，`circleClips=0`，左右对称 77px | PASS |
| `particles` | 切圆屏 466 适配 | `__A_Button` 未缩放 `p.style`，圆屏越界 | 修复 `__A_props` + 圆屏安全区布局：466 下全部 HUD/按钮 `d≤222.7 < 233`，方屏 480 零变动 | PASS |
| `perf_jsstats` | 底部3按钮宽度 | `168×48`, `72×48`, `72×48` | **`124×48`, `124×48`, `124×48`**（严格等宽，单行不折行） | PASS |
| `calculator` | 4列键盘宽度 | `97.2, 106.7, 80.8, 83.4`（错列） | 全部单格 **`92×56`**，`0` 为 **`292×56`**（四列像素级对齐） | PASS |
| `ble_uart` | 底部3按钮宽度 | `107.4, 141.2, 111.3` | 全部 **`120×48`**（保留 `Stop` 16px 危险隔离距） | PASS |
| `files` | 底部3按钮宽度 | `85.8, 89.1, 80.1` | 全部 **`85×48`**（`90..377`，与列表右缘 `376` 齐平） | PASS |
| `img_view` | 底部2按钮宽度 | `146.6, 154.4` | 全部 **`150×48`**（左右对称 78px） | PASS |
| `sokoban` | 底部3按钮宽度 | `124×48, 124×48, 124×48` | 未改动（实测已严格等宽） | VERIFIED OK |
| `pagination_demo` | 页码槽 & 底部按钮 | 5槽 `80×48`；`CYCLE`/`SIZE` `194×48` | 未改动（实测已严格等宽） | VERIFIED OK |

---

## §2 验收原始输出

### 1) 受影响 app 的 host 校验（`lume check --no-emu`）

```text
=== lume check adc_meter ===
[PASS] bundle   7446 bytes (18 ms)
[PASS] composition 123 playground (39 round + 84 square), 0 problems
[PASS] contract 40 namespaces (106 JS, 274 d.ts), 0 problems
RESULT: PASS (7 steps, 0 failed; exit 0)

=== lume check dashboard ===
[PASS] bundle   204776 bytes (66 ms)
[PASS] composition 123 playground (39 round + 84 square), 0 problems
[PASS] contract 40 namespaces (106 JS, 274 d.ts), 0 problems
RESULT: PASS (7 steps, 0 failed; exit 0)

=== lume check date_picker_demo ===
[PASS] bundle   199755 bytes (58 ms)
[PASS] composition 123 playground (39 round + 84 square), 0 problems
[PASS] contract 40 namespaces (106 JS, 274 d.ts), 0 problems
RESULT: PASS (7 steps, 0 failed; exit 0)

=== lume check device_monitor ===
[PASS] bundle   9056 bytes (16 ms)
[PASS] composition 123 playground (39 round + 84 square), 0 problems
[PASS] contract 40 namespaces (106 JS, 274 d.ts), 0 problems
RESULT: PASS (7 steps, 0 failed; exit 0)

=== lume check particles ===
[PASS] bundle   8839 bytes (17 ms)
[PASS] composition 123 playground (39 round + 84 square), 0 problems
[PASS] contract 40 namespaces (106 JS, 274 d.ts), 0 problems
RESULT: PASS (7 steps, 0 failed; exit 0)

=== lume check spectrum ===
[PASS] bundle   3840 bytes (14 ms)
[PASS] composition 123 playground (39 round + 84 square), 0 problems
[PASS] contract 40 namespaces (106 JS, 274 d.ts), 0 problems
RESULT: PASS (7 steps, 0 failed; exit 0)

=== lume check sokoban ===
[PASS] bundle   11255 bytes (18 ms)
[PASS] composition 123 playground (39 round + 84 square), 0 problems
[PASS] contract 40 namespaces (106 JS, 274 d.ts), 0 problems
RESULT: PASS (7 steps, 0 failed; exit 0)

=== lume check pagination_demo ===
[PASS] bundle   200799 bytes (62 ms)
[PASS] composition 123 playground (39 round + 84 square), 0 problems
[PASS] contract 40 namespaces (106 JS, 274 d.ts), 0 problems
RESULT: PASS (7 steps, 0 failed; exit 0)

=== lume check perf_jsstats ===
[PASS] bundle   5332 bytes (17 ms)
[PASS] composition 123 playground (39 round + 84 square), 0 problems
[PASS] contract 40 namespaces (106 JS, 274 d.ts), 0 problems
RESULT: PASS (7 steps, 0 failed; exit 0)

=== lume check calculator ===
[PASS] bundle   3055 bytes (15 ms)
[PASS] composition 123 playground (39 round + 84 square), 0 problems
[PASS] contract 40 namespaces (106 JS, 274 d.ts), 0 problems
RESULT: PASS (7 steps, 0 failed; exit 0)

=== lume check ble_uart ===
[PASS] bundle   3129 bytes (13 ms)
[PASS] composition 123 playground (39 round + 84 square), 0 problems
[PASS] contract 40 namespaces (106 JS, 274 d.ts), 0 problems
RESULT: PASS (7 steps, 0 failed; exit 0)

=== lume check files ===
[PASS] bundle   206848 bytes (62 ms)
[PASS] composition 123 playground (39 round + 84 square), 0 problems
[PASS] contract 40 namespaces (106 JS, 274 d.ts), 0 problems
RESULT: PASS (7 steps, 0 failed; exit 0)

=== lume check img_view ===
[PASS] bundle   8689 bytes (15 ms)
[PASS] composition 123 playground (39 round + 84 square), 0 problems
[PASS] contract 40 namespaces (106 JS, 274 d.ts), 0 problems
RESULT: PASS (7 steps, 0 failed; exit 0)
```

### 2) 全量回归

```text
TESTS_SWEEP total=199 fail=0
```

```text
ℹ tests 121
ℹ suites 0
ℹ pass 121
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 10782.818571
```

```text
contract: 0 problem(s) across 40 namespaces (106 JS, 274 d.ts, 0 warning(s))
composition: 0 problem(s) across 123 apps
examples.html gallery up to date (123 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 242 catalog entries, 242 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
```

```text
AUDIT apps=123 violations=0 (round=0 square=0) accepted=181 (round=59 square=122)
Wearable-UI-SPEC audit: 123 apps
  primary CTA < 72px (G2 0.15D): 0 apps
  font-size levels > 3 (G1):      8 apps
  padding < 8px (G1/G2 grid):     1 apps
PASS browser audit visited all 39 round apps
PASS watchface has zero round-corner clipping risks
AUDIT round_apps=39 risks=7 watchface=0
```

### 3) 零固件改动 & 纯 ASCII 自查

```text
=== firmware diff ===
(empty)
=== ascii check ===
ASCII-ONLY OK
```

---

## §3 诚实边界（No on-device acceptance）

本轮全部验证在宿主环境完成（Node `--no-emu`、199 项 host harness、121 项 CLI 单测、Playwright 网页 playground DOM + 视觉拼图对照）；磁盘 93% 未执行 `idf.py build` 与 esp32sim。真机 CO5300 AMOLED 480×480 方屏与 466×466 圆屏上的实际像素清晰度、字号行高、触摸手感及热更新加载表现均留待接板验收。
