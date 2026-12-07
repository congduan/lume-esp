# Lume r358 Report — Wearable-UI-SPEC 安全边距收敛（`root padding < 40px`：45 → 8，纯 app 层，零固件/零 runtime 改动）

## 0. 开场基线与工作树状态

开场命令与原始输出：

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
08b43088 (HEAD -> main, origin/main) docs(r357): add r357 report, roadmap result and known-simplifications entry
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.6G  93% /
```

基线 `HEAD` 与 `origin/main` 均为 `08b43088`（`0 0`），跟踪文件工作区干净；根分区使用率 93%（剩余 3.6G），本轮严格仅跑 `--no-emu` 与 host 回归，不跑 `idf.py build` 与 esp32sim。

---

## 1. 实时基线清单与动手前实证

### 1.1 `wearable-spec-audit.js --json` 实时基线清单（45 个 app）

```text
THIN 45
accordion_demo square 0
banner_demo square 0
contacts_list square 0
control_center round 0
controls_demo round 0
date_picker_demo square 0
fitness round 0
hr_monitor round 0
inbox_swipe square 0
ipod_music round 0
music_player round 0
skeleton_demo square 0
spinner_demo square 0
storybook square 0
text_field_demo square 0
timer_kit round 0
wordle square 4
launcher_grid round 8
settings round 8
spring_tuner square 8
stack_demo square 8
archive_view round 10
device_monitor round 10
tooltip_demo square 10
actionsheet_demo square 12
color_demo round 12
dashboard round 12
divider_demo square 12
files round 12
icon_button_demo square 12
keyboard_demo square 12
range_slider_demo square 12
shell_demo round 12
sparkline_demo square 12
speedometer round 12
card_demo square 14
prefs_demo square 16
tabs_demo square 16
badge_pill_demo square 20
ai_chat square 24
async_demo square 24
web_config square 24
ws_echo square 24
typewriter square 28
compress_roundtrip square 36
```

基线分布（106 apps）：`null: 52`、`thin (< 40px): 45`（其中 `0px` 实际为 **16** 个，比简报参考值多出 `fitness`；`4..16px` 22 个；`20..36px` 7 个）、`ok (>= 40px): 9`。

### 1.2 动手前关键机制实证（避免误改导致真机/浏览器偏移）

1. **LVGL 与浏览器渲染器在 `padding` + `x/y` 组合下的坐标差异**：
   - LVGL（`firmware/components/lvgl/src/core/lv_obj_pos.c:577-584`）：`lv_obj_set_x/y` 相对父节点**内容区**（加上 `pad_left`/`pad_top`）。
   - 浏览器渲染器（`website/playground/renderer.js:83,91-92`、`tools/simulator/renderer.js:82,90-91`）：`x`/`y` 映射为 CSS `position: absolute; left; top`，相对父节点 **padding box**，忽略父节点 `padding`。
   - **收敛解法**：对于绝对定位布局的 app，不在直接承载 `x/y` 子节点的容器上直接改 `padding`，而是采用「外层 `display: 'flex'` 安全边距框（`padding: 40/42/44/76/80`） + 内层 `width: '100%', height: '100%', padding: 0` 内容画布（无 `x/y`）」两层结构，并将内层子节点坐标同步减去对应边距。因 `tools/simulator/index.html:5` 启用 `box-sizing: border-box`，外层 flex padding 在 LVGL 与浏览器 CSS 下**像素级一致**。
2. **`r230 __A_style` 在 `466x466` 圆屏下的缩放取整**：
   - `wearable-spec-audit.js:38` 以 `466x466` 运行 `shape === 'round'` app。经 `__A_SX(40) = Math.round(40 * 466 / 480) = 39 < 40`，因此使用 `__A_View` 的圆屏 app（如 `music_player`）需取逻辑 `padding: 42`（实测 `41 >= 40`）或保留原有 `76`（实测 `74 >= 40`）。
3. **屏幕绝对坐标手势组件**：
   - `runtime/shell.js:2588,2606` (`ClickWheel`) 与 `runtime/shell.js:2696-2715` (`ColorPicker`) 将全局手势坐标 `(e.x, e.y)` 直接与传入的 `(cx, cy)` / `(x, y)` 比较，在 `ipod_music` 与 `color_demo` 中保持屏幕根挂载（`parent` 留空，坐标仍落在 `[75, 405]` 圆屏安全区内），避免破坏手势命中与单测。
4. **`lume.ui.shell.SafeArea` 位置留白与 `ATTR.PADDING` 口径差异**：
   - `runtime/shell.js:762-763` 实现 `SafeArea({ shape: 'round' })` 的方式是 `View({ parent: p.parent, style: { x: insets.left, y: insets.top, width: side, height: side, padding: 0 } })`（在 480px 为 **70px**、466px 为 **68px**，即 `0.146D`，已大幅高于 `0.083D = 40px`）。
   - 若在 `SafeArea` 的父节点上加 `padding: 40`，LVGL 会将 `SafeArea` 叠加偏移到 `x/y = 110px`，导致圆屏内容区整体溢出右/下边界，且 `tests/control_center.js:64`、`tests/timer_kit.js:77`、`tests/launcher_grid.js:70` 静态锁定了精确的 `SafeArea` 调用，`fitness` 与 `timer_kit` 还挂载全屏 `480x480` 径向表盘 Canvas。按硬约束（不得改 `runtime/`、`tests/`，不得用无关装饰节点塞假 `padding: 40` 骗 audit），这 6 个 `SafeArea` 圆屏 app 诚实登记为 **`SafeArea` 位置留白例外**。
5. **10 列 QWERTY 软键盘物理宽度约束**：
   - `wordle`（`width: 448 = 10*44 + 2*4`）与 `keyboard_demo`（`width: 466 = 10*44 + 9*2 + 2*4`）的顶部展示区本身已在 `[44, 436]`（44px 边距），但底部 10 列 `shell.Keyboard` 物理宽度超过 400px 内容区（与 `tests/design_token_audit.js:90-98` r235 几何豁免同源），按 §1.1 第 3b 条登记为 **QWERTY 空间约束例外**。

---

## 2. 收敛结果、连带几何调整与硬约束证据

### 2.1 45 个目标 app 改前/改后全表（`45 -> 8`）

| App | Shape | Before `rootPad` | After `rootPad` | 处理方式 / 备注 |
|---|---|---:|---:|---|
| `accordion_demo` | square | 0 | 40 | 外层 flex `padding: 40` + 内层画布，`SAFE 76->36`、`y -= 40`（屏幕坐标不变） |
| `banner_demo` | square | 0 | 40 | 外层 flex `padding: 40` + 内层画布，`CONTENT_W 432->400`（详见 §2.2） |
| `contacts_list` | square | 0 | 40 | 外层 flex `padding: 40` + 内层画布，`SAFE 76->36`、`LIST_Y 134->94`（屏幕坐标不变） |
| `date_picker_demo` | square | 0 | 40 | 外层 flex `padding: 40` + 内层画布，`SAFE 76->36`、`y -= 40`（屏幕坐标不变） |
| `inbox_swipe` | square | 0 | 44 | 外层 flex `padding: 44` + 内层画布，`SAFE 44->0`、`LIST_Y 112->68`（屏幕坐标不变） |
| `ipod_music` | round | 0 | 40 | 外层 flex `padding: 40` + 内层画布，子元素 `x/y -= 40`，`ClickWheel` 保持屏幕根 `(240,342)` |
| `music_player` | round | 0 | 41 | 共享圆表圈底图层，两页面外层 flex `padding: 42`（466px 缩放为 `41`）+ 内层 `x/y -= 42` |
| `skeleton_demo` | square | 0 | 40 | 外层 flex `padding: 40` + 内层画布，`SAFE 76->36`、`y -= 40`（屏幕坐标不变） |
| `spinner_demo` | square | 0 | 40 | 外层 flex `padding: 40` + 内层画布，`SAFE 76->36`，底部按钮收敛至 `y=352..400`（详见 §2.2） |
| `storybook` | square | 0 | 44 | `sbShelfNode`/`sbReadNode` 外层 flex `padding: 44` + 内层画布，`x/y -= 44`（屏幕坐标不变） |
| `text_field_demo` | square | 0 | 40 | 外层 flex `padding: 40` + 内层画布，`SAFE 76->36`、`y -= 40`（屏幕坐标不变） |
| `settings` | round | 8 | 74 | `dialBezel` 独立底图层，内容根容器 flex `padding: 76`（466px 缩放为 `74`），页面 `x/y -> 0` |
| `spring_tuner` | square | 8 | 40 | 外层 flex `padding: 40` + 内层画布，`SAFE_X 76->36`、`y -= 40`（屏幕坐标不变） |
| `stack_demo` | square | 8 | 40 | 外层 flex `padding: 40` + 内层画布，`CONTENT_W 432->400`（详见 §2.2） |
| `archive_view` | round | 10 | 74 | 圆表圈独立底图层，内容根容器 flex `padding: 76`（466px 缩放为 `74`）包裹 `328x328` 安全区 |
| `device_monitor` | round | 10 | 58 | `screenRoot` 补显式 `padding: PAD_Y`（466px 缩放为 `58`，原有四边 `PAD_X=80/PAD_Y=60` 像素不变） |
| `tooltip_demo` | square | 10 | 40 | 外层 flex `padding: 40` + 内层画布，`SAFE 76->36`、`y -= 40`（回退锚点保留屏幕坐标） |
| `actionsheet_demo` | square | 12 | 40 | 外层 flex `padding: 40` + 内层画布，`SAFE 76->36`、`y -= 40`（屏幕坐标不变） |
| `color_demo` | round | 12 | 40 | 外层 flex `padding: 40` + 内层画布，子元素 `x/y -= 40`，`ColorPicker` 保持屏幕根 `(135,104)` |
| `dashboard` | round | 12 | 40 | `backdrop` 改为 flex `padding: SAFE(40)` + `dashRoot`，所有页面/卡片/tab 子坐标减 `SAFE` |
| `divider_demo` | square | 12 | 40 | 外层 flex `padding: 40` + 内层画布，`CONTENT_W 432->400`、`INNER_W 408->376`（详见 §2.2） |
| `files` | round | 12 | 74 | 圆表圈独立底图层，`root` 改为 flex `padding: 76`（466px 缩放为 `74`）包裹 `328x328` 安全区 |
| `icon_button_demo` | square | 12 | 40 | 外层 flex `padding: 40` + 内层画布，`SAFE 48->8`，四条工具栏重排进 `y=0..392`（详见 §2.2） |
| `range_slider_demo` | square | 12 | 40 | 外层 flex `padding: 40` + 内层画布，`SAFE 76->36`、`y -= 40`（屏幕坐标不变） |
| `shell_demo` | round | 12 | 40 | 根容器 `padding: 0` -> `padding: 40`（保留 `paddingTop: 144, paddingBottom: 76`） |
| `sparkline_demo` | square | 12 | 44 | 外层 flex `padding: 44` + 内层画布，所有子元素 `x/y -= 44`（屏幕坐标不变） |
| `speedometer` | round | 12 | 80 | 432x344 径向表盘画布与三段 Arc 不动，HUD 叠层归入 flex `padding: 80` 容器（`x/y -= 80`） |
| `card_demo` | square | 14 | 40 | 外层 flex `padding: 40` + 内层画布，`CONTENT_W 432->400`、`CARD_W 210->194`（详见 §2.2） |
| `prefs_demo` | square | 16 | 40 | 外层 flex `padding: 40` + 内层画布，`SAFE 76->36`、`y -= 40`（屏幕坐标不变） |
| `tabs_demo` | square | 16 | 40 | 外层 flex `padding: 40` + 内层画布，`Tabs` 显式 `x: 0, width: 400`（详见 §2.2） |
| `badge_pill_demo` | square | 20 | 40 | 根容器 `padding: 20->40, gap: 10->6`，子行 `width: 440/416 -> '100%'`，按钮 `214->194`（详见 §2.2） |
| `ai_chat` | square | 24 | 40 | 根容器 `padding: 24->40, gap: 12->8`，卡片文本 `width: 400->'100%'`，底栏占位 `272->240`（详见 §2.2） |
| `async_demo` | square | 24 | 40 | 根容器 `padding: 24->40` |
| `web_config` | square | 24 | 40 | 根容器 `padding: 24->40` |
| `ws_echo` | square | 24 | 40 | 根容器 `padding: 24->40` |
| `typewriter` | square | 28 | 40 | 根容器 `padding: 28->40` |
| `compress_roundtrip` | square | 36 | 40 | 根容器 `padding: 36->40`，`BAR_MAX: 368->360`（详见 §2.2） |
| `control_center` | round | 0 | 0 | **例外（`SafeArea` 位置留白 68px + 静态合约锁定）** |
| `controls_demo` | round | 0 | 0 | **例外（`SafeArea` 位置留白 70px）** |
| `fitness` | round | 0 | 0 | **例外（全屏 480x480 径向表盘 Canvas + `SafeArea` 70px）** |
| `hr_monitor` | round | 0 | 0 | **例外（`SafeArea` 位置留白 70px）** |
| `timer_kit` | round | 0 | 0 | **例外（全屏 480x480 径向表盘 Canvas + `SafeArea` 70px + 静态合约锁定）** |
| `launcher_grid` | round | 8 | 8 | **例外（`SafeArea` 位置留白 68px + 圆表圈 + 静态合约锁定）** |
| `wordle` | square | 4 | 4 | **例外（10 列 QWERTY `shell.Keyboard` 物理宽度 448px > 400px，同 r235 几何豁免）** |
| `keyboard_demo` | square | 12 | 12 | **例外（10 列 QWERTY `shell.Keyboard` 物理宽度 466px > 400px，同 r235 几何豁免）** |

### 2.2 加 40px 边距后的防溢出连带几何调整清单（§1.1 第 3a 条）

共 10 个原边距小于 40px 的方屏 app 因内容区从 `432x432`/`440x440`/`408x408` 收缩到 `400x400`，按优先级 (a) 同步调整了内部固定宽高以防溢出（所有触控目标仍保持 `>= 48px`，零元素删除、零字号改动）：

1. **`banner_demo`**：`CONTENT_W 432 -> 400`；标题宽 `176 -> 164`、`restoreBtn` `x: 212, w: 118 -> x: 172, w: 110`、`themeBtn` `x: 338, w: 118 -> x: 290, w: 110`（右缘 `400`）；`bannerStack` 滚动视口 `y: 72, h: 344 -> y: 58, h: 292`；`footer` `y: 426 -> 360`（底缘 `400`）。
2. **`spinner_demo`**：原底部按钮 `y: 400, h: 48` 底缘 `448`（距底仅 32px）；调整后 `SPEED SELECT` / `SegmentedControl` / `HIDE` 按钮与 `speedText` 位于内层 `y: 274..400`（屏底边距补足至 40px）。
3. **`stack_demo`**：`CONTENT_W 432 -> 400`；色块宽 `120 -> 112`、动态项宽 `112 -> 108`、底栏三按钮宽 `124/124/148 -> 112/112/140`（总宽 `380 <= 384`）；纵轴四段高微调至 `y: 0..398 <= 400`。
4. **`divider_demo`**：`CONTENT_W 432 -> 400`、`INNER_W 408 -> 376`；左右分栏文字宽 `176 -> 164`；底栏两按钮宽 `200 -> 184`（总宽 `396 <= 400`）；三卡片纵轴收敛至 `y: 0..400`。
5. **`icon_button_demo`**：`SAFE 48 -> 8`（`8 + 384 = 392 <= 400`）；四条卡片纵轴由 `y: 24..446` 紧凑收敛至内层 `y: 0..392 <= 400`（`mediaBar` 高 `118 -> 112`、`actionBar` 高 `84 -> 78`）。
6. **`card_demo`**：`CONTENT_W 432 -> 400`、`CARD_W 210 -> 194`（`194*2 + 12 = 400`）、`CARD_H 136 -> 122`；底栏两按钮宽 `204/196 -> 186/186`（总宽 `400`）；纵轴收敛至 `y: 0..392 <= 400`。
7. **`tabs_demo`**：标题与页脚 `x: 24, w: 432 -> x: 0, w: 400`；`shell.Tabs` 显式传 `x: 0, y: 44, width: 400, height: 316`（避免缺省 `x=16, w=448` 溢出 `400px` 内框）；`LIST` 页 `Progress` 宽 `360 -> 340`。
8. **`badge_pill_demo`**：根容器 `gap: 10 -> 6`；全部行容器与卡片宽 `440/416 -> '100%'`；底栏两按钮宽 `214 -> 194`（`194*2 + 12 = 400`）；总高 `378 <= 400`。
9. **`ai_chat`**：根容器 `gap: 12 -> 8`（总高 `384 <= 400`）；两张气泡卡片内 `Text` 宽 `400 -> '100%'`（防止超出 `400 - 32 = 368` 卡片内宽）；底栏占位胶囊宽 `272 -> 240`（`88 + 8 + 240 + 8 + 56 = 400`）。
10. **`compress_roundtrip`**：进度条满宽 `BAR_MAX: 368 -> 360`（匹配外框 `400` 减中卡内边距 `20*2 = 360`）。

### 2.3 硬约束逐条证据

1. **零受限目录改动**：`git diff --stat 08b43088..HEAD -- firmware/ runtime/ tools/lume/ sdkconfig* tests/` 输出完全为空（见 §3.7）。
2. **零新增非 ASCII 字节**：对 `git diff 08b43088..HEAD -- examples/` 全部新增行扫描结果 `ADDED_NON_ASCII 0`（见 §3.6）。
3. **零元素删除 / 零字号回归**：`wearable-spec-audit.js` 中 `primary CTA < 72px` 保持 `0`、`font-size levels > 3` 保持 `1`（仅 r357 `watchface` 例外），`design_token_audit.js` 106 apps 0 violations。
4. **仅跑 `--no-emu`**：未执行 `idf.py build` 与 esp32sim，磁盘使用率保持安全。

---

## 3. 全量验证与原始输出

> **边界说明（§1.2）**：`rootPad === null` 的 **52 个 app 未经本刀修改与验证**（这些 app 在当前 `wearable-spec-audit.js` 的根节点 `ATTR.PADDING` 采样下返回 `null`，其收敛属于后续 audit 精度改进与布局审计任务，本轮不把 `null` 组算作已验证合规）。

### 3.1 改前/改后 `rootPad` 分布对比与 `wearable-spec-audit.js` 原始输出

- **改前（`08b43088`）**：`total: 106 | null: 52 | thin(<40): 45 | ok(>=40): 9`
  - `ok pads`: `[(40, 1), (44, 6), (76, 2)]`
  - `thin pads`: `[(0, 16), (4, 1), (8, 4), (10, 3), (12, 11), (14, 1), (16, 2), (20, 1), (24, 4), (28, 1), (36, 1)]`
- **改后（`67adf08a`）**：`total: 106 | null: 52 | thin(<40): 8 | ok(>=40): 46`
  - `ok pads`: `[(40, 29), (41, 1), (44, 9), (58, 1), (74, 3), (76, 2), (80, 1)]`
  - `thin list`: `[('control_center', 'round', 0), ('controls_demo', 'round', 0), ('fitness', 'round', 0), ('hr_monitor', 'round', 0), ('timer_kit', 'round', 0), ('wordle', 'square', 4), ('launcher_grid', 'round', 8), ('keyboard_demo', 'square', 12)]`

原始输出：

```text
$ node tests/wearable-spec-audit.js
lume: Card rendered without children or a11yLabel
Wearable-UI-SPEC audit: 106 apps
  primary CTA < 72px (G2 0.15D): 0 apps
  font-size levels > 3 (G1):      1 apps
  root padding < 40px (G1/G2):    8 apps

worst primary-CTA offenders (first 20):

font-level >3 (first 20):
  watchface [round] 4 levels: 14,20,32,48
```

### 3.2 `design_token_audit.js` 与 `ws_echo.js`

```text
$ node tests/design_token_audit.js
PASS catalog has 106 apps (39 round + 67 square)
PASS self-check catches all 4 violation types and passes compliant fixture
lume: Card rendered without children or a11yLabel
PASS audited every catalog app via real prelude
... (164 pre-existing ACCEPTED entries) ...
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=106 violations=0 (round=0 square=0) accepted=164 (round=59 square=105)

$ node tests/ws_echo.js
PASS stub API existence (8/8 lume.* paths + GOT_IP)
PASS honest defaults (no preset -> _connect -3 / state 0; scoped preset only)
PASS return codes (-1 URL / -1 third / -1 bad data / 0 send / 0 close)
PASS prelude callbacks: open -> async text echo -> binary echo -> close
PASS app full flow (GOT_IP -> connect -> send -> echo -> received)
PASS honest app without preset (no GOT_IP -> no connection attempt)
PASS registration metadata (106 apps / square / ASCII icon / generated artifacts)
PASS ASCII-only UI literals
```

### 3.3 全量 `tests/*.js` sweep 与 CLI 单测

```text
$ total=0; fails=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "SWEEP total=$total fails=$fails"
SWEEP total=181 fails=0

$ npm test --prefix tools/lume
...
1..121
# tests 121
# suites 0
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 10465.680086
```

### 3.4 37 个修改 app 的 `lume check --no-emu` 循环

```text
$ pass=0; fail=0; for app in $(git diff --name-only 08b43088..HEAD -- examples/ | sed 's|^examples/\([^/]*\)/app.js|\1|' | sort); do
    out=$(node tools/lume/lume.js check examples/$app --no-emu 2>&1)
    if [ $? -eq 0 ]; then pass=$((pass+1)); else fail=$((fail+1)); echo "FAIL $app"; echo "$out"; fi
  done; echo "LUME_CHECK pass=$pass fail=$fail"
LUME_CHECK pass=37 fail=0
```

### 3.5 `composition` / `contract` / `gen_api_docs` / `check_website`

```text
$ node tools/lume/lume.js composition
composition: 0 problem(s) across 106 apps

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (89 JS, 257 d.ts, 0 warning(s))

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (225 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (106 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e1cfcb6b, 4/4 files ok)
API: 225 catalog entries, 225 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
```

### 3.6 Playground 两轮构建幂等与新增 ASCII 检查

```text
$ node tools/playground/build.mjs && sha256sum website/playground/apps/counter.js > /tmp/p1 && \
  node tools/playground/build.mjs && sha256sum website/playground/apps/counter.js > /tmp/p2 && \
  diff /tmp/p1 /tmp/p2 && echo IDEMPOTENT=OK
...
PASS esbuild-wasm assets and 106 editable sources
PASS prelude 102632 bytes; 106 apps
IDEMPOTENT=OK

$ git diff 08b43088..HEAD -- examples/ | python3 -c "
import sys
bad=[l.strip() for l in sys.stdin if l.startswith('+') and not l.startswith('+++') and any(ord(c)>127 for c in l)]
print('ADDED_NON_ASCII', len(bad))
"
ADDED_NON_ASCII 0
```

### 3.7 受限目录空 diff 与全量 `git diff --stat`

```text
$ git diff --stat 08b43088..HEAD -- firmware/ runtime/ tools/lume/ sdkconfig* tests/
(empty)

$ git diff --stat 08b43088..HEAD -- examples/
 37 files changed, 512 insertions(+), 331 deletions(-)

$ git diff --stat 08b43088..67adf08a
 112 files changed, 1062 insertions(+), 700 deletions(-)
```

修改范围严格限定于 `examples/<37 apps>/app.js`、`website/playground/{apps,sources,sources.js}`（构建产物）与本收尾 commit 的 `docs/{r358-report.md,roadmap.md,KNOWN-SIMPLIFICATIONS.md}`。

---

## 4. 提交序列与验收边界

- `51b15d43` `style(r358): add 40px safe-area padding to accordion_demo/banner_demo/contacts_list/date_picker_demo/inbox_swipe`
- `8af133c6` `style(r358): add 40px safe-area padding to ipod_music/music_player/skeleton_demo/spinner_demo/storybook/text_field_demo`
- `1daed67d` `style(r358): add 40px safe-area padding to stack_demo/tooltip_demo/actionsheet_demo/divider_demo/icon_button_demo/range_slider_demo`
- `eaa79034` `style(r358): add 40px safe-area padding to card_demo/prefs_demo/tabs_demo/sparkline_demo/color_demo/spring_tuner`
- `435495b5` `style(r358): add 40px safe-area padding to device_monitor/shell_demo/archive_view/files/settings/dashboard/speedometer`
- `53bce9e6` `style(r358): add 40px safe-area padding to badge_pill_demo/ai_chat/async_demo/web_config/ws_echo/typewriter/compress_roundtrip`
- `67adf08a` `chore(r358): regenerate playground bundles for safe-area padding`
- 本收尾 commit：`docs(r358): add r358 report, roadmap result and known-simplifications entry`

**No on-device or emulator acceptance**：本轮为纯 host + `--no-emu` + playground bundle 验证，未跑 `idf.py build` 与 esp32sim，无真机验收。CO5300 480x480 AMOLED 实屏安全区观感、圆屏边缘裁切与 CST9220 触控体验留待接板验收；`docs/roadmap.md` 里程碑勾选保持不变。
