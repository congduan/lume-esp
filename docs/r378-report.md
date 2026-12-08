# r378 Report: Wearable-UI-SPEC 字号层级收敛第 4 波（8 app 字号收敛 + `image_gallery` 8px 网格对齐 + `wearable-spec-audit.js` guard 升级，纯 app 层，零固件改动）

## §0 开场环境与基线（原始命令与输出）

```bash
git fetch origin && git status && git log -n 3 --oneline && git rev-parse HEAD origin/main && df -h /
```

```text
On branch main
Your branch is ahead of 'origin/main' by 5 commits.
  (use "git push" to publish your local commits)

nothing to commit, working tree clean
abdef094 (HEAD -> main) docs(r377): add r377 report, roadmap result and known-simplifications entry
e92e0b4e test(r377): add r377_chip host harness (20/20 cases)
3f1d3bf8 feat(r377): add chip_group_demo, register 124th catalog entry and rebuild playground
abdef09432904b429bbabaf13418120a39b48902
f7c7826383bfed097d3e7b683abca3879a7255ac
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.5G  93% /
```

`origin/main`（`f7c78263`）为本地 `main`（`abdef094`）的严格祖先（无新远端提交），工作区干净；磁盘占用 93%（剩余 3.5G），未跑 `idf.py build` 与 esp32sim。

---

## §1 背景与源码实证

对照 `docs/WEARABLE-UI-SPEC.md` 第 0 节硬红线第 4 条（字号层级 ≤3 级，参考 G1 主标题/次级/小标签 `1 : 0.7 : 0.45`）与第 9 条（8px 网格），以及 `tests/wearable-spec-audit.js` 源码实证结果如下：

1. **基线审计实测（收敛前）**：124 个 playground app 中，`font-size levels > 3` 为 **8 apps**（`watchface`, `text_field_demo`, `pagination_demo`, `gauge_demo`, `rating_demo`, `toolbar_demo`, `tree_demo`, `breadcrumb_demo`），`padding < 8px (0 < minPad < 8)` 为 **1 app**（`image_gallery`）。
2. **JSON 与文本口径核实**：实证 `tests/wearable-spec-audit.js` 原第 59 行已对文本和 JSON 统一采用 `minPad !== null && minPad < 8 && minPad > 0`（基线文本与 JSON 均为 `thinPad: 1`），但文本输出未打印 `thinPad` 违规清单、且脚本恒 `exit 0` 缺少 `--check` guard 模式。本轮抽离共享谓词 `isThinPad`、补齐文本与 `--check` 的 `thinPad` 违规输出，并在 `--check` 下对任何违规返回 `exit 1`（同时保持 `--json --check` 的 stdout 为合法 JSON）。
3. **1 处 `thinPad` 违规实证与修复**：唯一触发 `0 < minPad < 8` 的 `examples/image_gallery/app.js` 第 235 行 2×2 缩略图卡片容器（`155×110`, `borderWidth: 1`）设 `padding: 6`。将其调整为 `padding: 8` 贴合 8px 网格，同时将卡片内底部 12px 标签尺寸由 `width: 140, height: 18` 收敛为 `width: 136, height: 16`（满足 `96×76` 缩略图 + `16px` 标签 = `92px == 110 - 2 - 16`、`136 <= 155 - 2 - 16 = 137`，零溢出且不改解码缩略图 `96×76` 契约）。
4. **顺带观察（未扩编范围）**：扫描全部 124 个 app 源码发现另有 3 个 app（`control_center` 含 `padding: 7`、`divider_demo` 含 `padding: 6`、`device_monitor` 含 `padding: 6`）因同文件存在 `padding: 0` 被 `Math.min(...pads)` 遮蔽而未计入 `minPad > 0`；按本轮最小改动纪律未改动这 3 个无关 app，记入 `KNOWN-SIMPLIFICATIONS.md` 供后续按需评估。
5. **零 harness 断言改动**：全部 8 个字号 app 与 `image_gallery` 的专属 host harness（`watchface.js`, `sntp_consumers2.js`, `round_corner_audit.js`, `r338_textfield.js`, `r368_pagination.js`, `r369_gauge.js`, `r370_rating.js`, `r371_toolbar.js`, `r372_tree.js`, `r373_breadcrumb.js`, `image_gallery.js`, `sd_gallery.js`, `image_mapping.js`）均未改一行代码即全绿。

---

## §2 逐 app 收敛前后字号表、取舍与提交拆分（全部本地 commit，未推送）

### 收敛前后对照表

| # | App | 形状 | 收敛前（层级 / 字号） | 改动位置与映射 | 收敛后（层级 / 字号） | 视觉层级语义（主 / 次 / 标签）与取舍 |
|---|---|---|---|---|---|---|
| 1 | `watchface` | round | 4 级 `[14, 20, 32, 48]` | L247 数字面秒数 `20->14`；L281 modularCard 数值 `20->14`（零 canvas/面数改动） | 3 级 `[14, 32, 48]` | `48` digital/modular 主时钟、`32` rings/goals/astro 中心时钟、`14` 日期/角标/秒数/卡片值（卡片值以 `accent`/`text` 区别 `textDim` 标签与说明，避免 `14->20` 导致 18–22px 高度容器截断） |
| 2 | `text_field_demo` | square | 4 级 `[14, 16, 18, 24]` | L154 兜底分支 `'textfield n/a'` `16->18` | 3 级 `[14, 18, 24]` | `24` 标题、`18` 问候读数与兜底提示、`14` 按钮与字符计数（正常主视图零视觉变化） |
| 3 | `pagination_demo` | square | 4 级 `[13, 14, 20, 28]` | L231 操作提示 `'TAP PAGE NUMBER OR < > ARROWS'` `13->14` | 3 级 `[14, 20, 28]` | `28` `PAGE x / y` 主读数、`20` 标题、`14` 元信息/提示/按钮/页脚（比例 `1 : 0.71 : 0.50`） |
| 4 | `gauge_demo` | square | 4 级 `[13, 14, 20, 22]` | L256 顶部 `metaText` `13->14` | 3 级 `[14, 20, 22]` | `22` 仪表中心主读数、`20` 标题、`14` 元信息/按钮/页脚 |
| 5 | `rating_demo` | square | 4 级 `[13, 14, 20, 22]` | L286 场景 `caption` `13->14` | 3 级 `[14, 20, 22]` | `22` 星级读数、`20` 标题、`14` 元信息/说明/按钮/页脚 |
| 6 | `toolbar_demo` | square | 5 级 `[12, 13, 14, 20, 22]` | L244 `metaText` `13->14`；L271 `desc` & L280 提示 `12->14` | 3 级 `[14, 20, 22]` | `22` 动作回显、`20` 标题、`14` 元信息/说明/提示/按钮/页脚（40 字符 `desc` 在 368px 内宽下仍不截断且带 `longMode: 'dots'`） |
| 7 | `tree_demo` | square | 4 级 `[13, 14, 15, 20]` | L228 `metaText` `13->14`；L265 `shell.Tree` `fontSize` `15->16` | 3 级 `[14, 16, 20]` | `20` 标题、`16` 树节点标签（对齐 DESIGN-TOKENS 偶阶且 `Tree` 内部 `detail = max(11, 16-2) = 14` 与标签统一）、`14` 元信息/按钮/页脚 |
| 8 | `breadcrumb_demo` | square | 4 级 `[13, 14, 18, 20]` | L222 `metaText`、L240 & L257 分节标题 `13->14` | 3 级 `[14, 18, 20]` | `20` 标题、`18` `accent` 选中回显、`14` 元信息/分节标题/面包屑/按钮/页脚 |
| 9 | `image_gallery`（8px 网格） | round | 2 级 `[12, 20]`，`minPad: 6` | L235 卡片 `padding: 6->8`；L242 标签 `140×18 -> 136×16` | 2 级 `[12, 20]`，`minPad: 8` | 卡片内边距对齐 8px 网格，`76+16=92 <= 110-2-16=92`，零截断 |

### 提交拆分清单（本地 `main`，未推送）

1. `fbddad7b` — `fix(r378): collapse watchface font-size levels to 3 per WEARABLE-UI-SPEC`
2. `c37b384d` — `fix(r378): collapse text_field_demo font-size levels to 3 per WEARABLE-UI-SPEC`
3. `65460d4f` — `fix(r378): collapse pagination_demo font-size levels to 3 per WEARABLE-UI-SPEC`
4. `7d960384` — `fix(r378): collapse gauge_demo font-size levels to 3 per WEARABLE-UI-SPEC`
5. `8e938345` — `fix(r378): collapse rating_demo font-size levels to 3 per WEARABLE-UI-SPEC`
6. `0d833f97` — `fix(r378): collapse toolbar_demo font-size levels to 3 per WEARABLE-UI-SPEC`
7. `5ff7e6b3` — `fix(r378): collapse tree_demo font-size levels to 3 per WEARABLE-UI-SPEC`
8. `0e260766` — `fix(r378): collapse breadcrumb_demo font-size levels to 3 per WEARABLE-UI-SPEC`
9. `8bc5c6c2` — `fix(r378): align image_gallery card padding to 8px grid per WEARABLE-UI-SPEC`
10. `0f78e326` — `feat(r378): upgrade wearable-spec-audit.js to --check guard mode`
11. `16bcc83d` — `chore(r378): rebuild playground bundles for 9 updated apps`
12. 文档提交 — `docs(r378): add r378 report, roadmap result and known-simplifications entry`

---

## §3 audit guard 升级与验证原始输出（纯宿主 + `--no-emu` + playground，无真机验收）

### 1. 收敛前后 `node tests/wearable-spec-audit.js` 对比

**收敛前（基线 `abdef094`）：**

```text
Wearable-UI-SPEC audit: 124 apps
  primary CTA < 72px (G2 0.15D): 0 apps
  font-size levels > 3 (G1):      8 apps
  padding < 8px (G1/G2 grid):     1 apps

worst primary-CTA offenders (first 20):

font-level >3 (first 20):
  watchface [round] 4 levels: 14,20,32,48
  text_field_demo [square] 4 levels: 14,16,18,24
  pagination_demo [square] 4 levels: 13,14,20,28
  gauge_demo [square] 4 levels: 13,14,20,22
  rating_demo [square] 4 levels: 13,14,20,22
  toolbar_demo [square] 5 levels: 12,13,14,20,22
  tree_demo [square] 4 levels: 13,14,15,20
  breadcrumb_demo [square] 4 levels: 13,14,18,20
```

**收敛后（当前 HEAD）：**

```text
Wearable-UI-SPEC audit: 124 apps
  primary CTA < 72px (G2 0.15D): 0 apps
  font-size levels > 3 (G1):      0 apps
  padding < 8px (G1/G2 grid):     0 apps

worst primary-CTA offenders (first 20):

font-level >3 (first 20):

padding <8px (0 < minPad < 8, first 20):
```

### 2. guard 模式退出码（正例 exit 0 + 负向变异 exit 1）

```bash
node tests/wearable-spec-audit.js --check; echo "exit=$?"
```

```text
Wearable-UI-SPEC audit: 124 apps
  primary CTA < 72px (G2 0.15D): 0 apps
  font-size levels > 3 (G1):      0 apps
  padding < 8px (G1/G2 grid):     0 apps

worst primary-CTA offenders (first 20):

font-level >3 (first 20):

padding <8px (0 < minPad < 8, first 20):

PASS wearable-spec-audit: 0 violations across 124 apps
exit=0
```

负向变异自测（内存中给 `examples/counter/app.js` 注入 `fontSize: 13, fontSize: 15`，未改动磁盘文件）：

```text
Wearable-UI-SPEC audit: 124 apps
  primary CTA < 72px (G2 0.15D): 0 apps
  font-size levels > 3 (G1):      1 apps
  padding < 8px (G1/G2 grid):     0 apps

worst primary-CTA offenders (first 20):

font-level >3 (first 20):
  counter [square] 5 levels: 12,13,15,20,48

padding <8px (0 < minPad < 8, first 20):

FAIL wearable-spec-audit: 1 violation(s) across 124 apps
  [type-levels] counter [square] 5 levels: 12,13,15,20,48
mutation_exit=1
```

### 3. JSON 口径一致性

```bash
node tests/wearable-spec-audit.js --json | head -6
```

```text
{
 "total": 124,
 "smallCta": 0,
 "manyType": 0,
 "thinPad": 0,
 "results": [
```

### 4. 逐 app `lume check --no-emu`（8 个字号收敛 app + `image_gallery`）

```text
watchface: RESULT: PASS (7 steps, 0 failed; exit 0)
text_field_demo: RESULT: PASS (7 steps, 0 failed; exit 0)
pagination_demo: RESULT: PASS (7 steps, 0 failed; exit 0)
gauge_demo: RESULT: PASS (7 steps, 0 failed; exit 0)
rating_demo: RESULT: PASS (7 steps, 0 failed; exit 0)
toolbar_demo: RESULT: PASS (7 steps, 0 failed; exit 0)
tree_demo: RESULT: PASS (7 steps, 0 failed; exit 0)
breadcrumb_demo: RESULT: PASS (7 steps, 0 failed; exit 0)
image_gallery: RESULT: PASS (7 steps, 0 failed; exit 0)
```

### 5. 全量 `tests/*.js` 回归与 `design_token_audit` 汇总

```text
DONE total=200 fail=0
```

`tests/design_token_audit.js` 尾部：

```text
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=124 violations=0 (round=0 square=0) accepted=181 (round=59 square=122)
```

### 6. CLI 单测

```bash
npm test --prefix tools/lume 2>&1 | tail -6
```

```text
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 11655.65392
```

### 7. 契约、站点校验、ASCII-only 与零固件/零 runtime 改动

```bash
node tools/lume/lume.js contract 2>&1 | tail -2
node tools/lume/lume.js composition 2>&1 | tail -2
python3 scripts/check_website.py
git diff --stat abdef094 -- firmware/ sdkconfig* runtime/
```

```text
contract: 0 problem(s) across 40 namespaces (108 JS, 276 d.ts, 0 warning(s))
composition: 0 problem(s) across 124 apps
examples.html gallery up to date (124 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 244 catalog entries, 244 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
```

`git diff --stat abdef094 -- firmware/ sdkconfig* runtime/`：

```text
(empty output)
```

ASCII-only 检查（全部改动 diff 新增行 + 8 个纯 ASCII app 与 `tests/wearable-spec-audit.js`）：

```text
DIFF_ASCII_CLEAN
FILES_ASCII_CLEAN
```

（注：`examples/watchface/app.js` 历史已有中文日期/步数字面量，本轮仅改两处数字 `20 -> 14`，未引入任何非 ASCII 字节。）

### 8. Playground 构建两轮幂等

```bash
node tools/playground/build.mjs >/dev/null && node tools/playground/build.mjs >/dev/null && git status --short --untracked-files=no && echo "PLAYGROUND_2X_CLEAN"
```

```text
PLAYGROUND_2X_CLEAN
```

---

## §4 未验项与边界说明

- **No on-device or emulator acceptance**：本轮验收全部为纯宿主（`wearable-spec-audit.js --check` + 200/200 `tests/*.js` + 121/121 CLI 单测 + `lume check --no-emu` + playground 重建幂等），未跑 `idf.py build` 与 esp32sim（磁盘 93%），未进行物理 ESP32-S3-Touch-AMOLED-2.16 真机验收。
- **Deferred to board bring-up**：`watchface` 的 `digital` 秒数与 `modularCard` 数值由 20px 并入 14px 后在 CO5300 AMOLED 圆屏上的主次易读性、`tree_demo` 的 16px 行标题与 14px `detail` 截断观感、`toolbar_demo` 升至 14px 的说明行视觉密度、以及 `image_gallery` 2×2 缩略图卡片 `padding: 8` + `136×16` 标签的实屏紧凑度均留待接板验收。
- 未改动 `docs/roadmap.md` 中任何 milestone checkbox，未改动 `firmware/`、`runtime/`、`runtime/types/lume.d.ts` 或 vendored 组件。

---

## §5 Follow-up: `contacts_card` font-size convergence (r377 reference app)

r377 added `examples/contacts_card` (wrist-native one-contact-per-screen reference) at **5 font levels** (`14, 18, 20, 28, 44`), violating the WEARABLE-UI-SPEC §0 hard red line #4 (`<=3 levels`). It landed after this round's app sweep, so the audit flagged it: `font-level >3: contacts_card [square] 5 levels`.

**Convergence to 3 levels** (app-layer only, `examples/contacts_card/app.js`):

| Role | Before | After |
|---|---|---|
| Avatar initial (disc glyph, 96px) | 44 | 44 |
| Contact name (primary) | 28 | 28 |
| Phone number (secondary) | 20 | 20 |
| CALL / NEXT button labels | 18 | **20** (merged into secondary) |
| "swipe to change" hint | 14 | **20** (merged into secondary; height 22 -> 26 to fit) |

Result: `fontSizes [20, 28, 44]`, `typeLevels = 3`. The avatar `44` remains the single display tier (disc glyph), `28` the primary text tier, and `20` now carries phone + button labels + hint (one shared secondary/body tier). The hint grew from 14 to 20 - consistent with wrist-native "readable at a glance" sizing rather than a dense phone layout.

**Verification** (raw):

```text
$ node tests/wearable-spec-audit.js --check
Wearable-UI-SPEC audit: 125 apps
  font-size levels > 3 (G1):      0 apps
  padding < 8px (G1/G2 grid):     0 apps
PASS wearable-spec-audit: 0 violations across 125 apps
exit=0

$ node tools/lume/lume.js check examples/contacts_card --no-emu
RESULT: PASS (7 steps, 0 failed; exit 0)
```

Playground rebuilt 2x idempotent (`tools/playground/build.mjs`), zero firmware/runtime changes. Deferred to board bring-up: 20px button labels + 20px hint on the 466-round disc for legibility. Report owner: r378 follow-up.
