# r384 — app_manager 腕上原生重设计 + 范式处置表

## §1 背景

- `docs/UI-PARADIGM-AUDIT.md`（r377）把 128 个 app 初筛为 NATIVE 78 /
  ANTIPATTERN 50：约 50 个 app 用桌面/平板范式（多列表格、面包屑、标签栏、
  工具条、下拉菜单、密集表单、QWERTY、调试面板）硬塞进 480px 圆屏。
  这是**范式层**问题，不是 r375/r376 修的像素裁切问题。
- r377 已产出审计 + `examples/contacts_card` 腕上原生参考（一屏一大项 +
  大按钮 + swipe 翻页 + 页点指示），r378 follow-up 把它的字号从 5 级收敛到
  `[20,28,44]` 三级（WEARABLE-UI-SPEC §0 红线 #4）。
- 本轮把 `examples/app_manager` 做成**第二个**腕上原生参考：把「已装应用列表」
  这个手机设置范式改成一屏一个大卡片，并把审计的 50 项落成可执行 backlog
  （`docs/r384-paradigm-disposition.md`）。两件事都只在 app 层/文档层，
  零固件、零 runtime、零 vendored 改动。

开工基线说明：任务给出的 `d5192805` 之后远端还有 `bd76992e`
（r378 follow-up: isolate app list）。`git fetch origin` 后本地与
`origin/main` 同为 `bd76992e`，无需 rebase；本轮基于该 HEAD 开工。

## §2 app_manager 重设计前后对照

### 布局

| | 改前（手机设置范式） | 改后（腕上原生范式） |
|---|---|---|
| 首屏结构 | 全屏底 + 56px 顶栏 + 324px 虚拟列表 | 页点行(48) + 英雄卡(248 方 / 200 圆) + 拇指区(72) |
| 内容密度 | 一屏 6~7 行、每行 48px、`Text` + `UNINSTALL` 92x48 | **一屏一个已装 app**：88px 字母盘 + 名称 + id + 状态 |
| 批操作 | 并排每行的 UNINSTALL 小按钮（易误触） | 底部 3 个 72px 大按钮：`< HOME` / `UNINSTALL`-`SURE` / `NEXT` |
| 翻页 | `List` 滚动（overscan 1） | `lume.gesture.on(root,'swipe',...)` + 页点指示（照 contacts_card） |
| 屏形适配 | 硬编码 480 方屏、`SAFE=44` | `__lumeScreen` 自适应：`PAD` 内切算法、466 圆屏 `CARD_H=200` |
| 视觉语言 | 自有深蓝主题（`#0B0F14`/`#2F81F7`） | 与 contacts_card 完全同款 theme 与 PAD/CW 几何 |
| 字号声明 | 0 级（依赖 shell 默认文本） | 3 级 `[20,28,44]` |

交互语义保持不变：第一次点 `UNINSTALL` 只武装确认（按钮变 `SURE`、状态行提示），
第二次点才调用 `lume.apps.remove()`；`< HOME` 走 `lume.apps.home()`，
硬件 BACK 由 app 吞掉。新增 swipe 翻页会清掉待确认状态，避免跨页误删。
页点用 `opacity` 绑定 `rows().length`，卸载后多余的点自动熄灭。

### 字号表（改后）

| 级别 | 字号 | 用途 |
|---|---:|---|
| 显示级 | 44 | 大卡片首字母盘 |
| 主文本级 | 28 | app 名称 |
| 次级 | 20 | app id、状态/提示、三个 72px 按钮 |

满足 WEARABLE-UI-SPEC §0：主数值一屏一个（28 名称）、≤3 级字号、
最小字号 20 ≥ 12、padding 全部为 0 或 8 的倍数（无 `0 < pad < 8`）、
主 CTA 72px ≥ 0.15D。

### 改动文件

- `examples/app_manager/app.js`（重写）
- `tests/app_manager.js`（宿主 harness 同步：一屏一个大按钮 + swipe 用例；
  AGENTS.md §5 要求 UI 行为改动同步宿主 harness）
- `website/playground/page.js` 元数据 + `scripts/gen_examples_gallery.py`
  重生成的 `website/examples.html` + `node tools/playground/build.mjs`
  重生成的 `apps/` / `sources/` / `sources.js` 产物
- 注册点已全部覆盖：`tools/playground/build.mjs` manifest、
  `website/playground/index.html` 的 `<script>` 列表、`website/examples.html`
  卡片、`tests/design_token_audit.js` 的 125 app 基线未变。

## §3 处置表分类统计

`docs/r384-paradigm-disposition.md` 逐条覆盖审计的 50 个 ANTIPATTERN app
（脚本核对：表格 50 行、与审计 50 项集合完全相等、无遗漏无多余）。

| 处置 | 数量 | app |
|---|---:|---|
| `REDESIGN` | 6 | app_manager, contacts_list, files, inbox_swipe, wordle, wordring |
| `NATIVE-FIX` | 2 | crypto_check, settings |
| `DEMO-KEEP` | 29 | 27 个 `*_demo` + list_reorder, list_swipe |
| `DEV-KEEP` | 13 | adc_meter, archive_view, bezier_picker, compress_roundtrip, device_monitor, frame_budget, img_view, imu_poll, perf_jsstats, spring_tuner, svg_icon, web_config, ws_echo |
| **合计** | **50** | — |

口径：`*_demo` 与 in-context 组件样板（`list_swipe`/`list_reorder`）归 DEMO-KEEP，
标注 "non-wrist showcase"；非 demo 后缀的工程工具归 DEV-KEEP；
`crypto_check`/`settings` 是原生任务但偏密，归 NATIVE-FIX（只减密度，
不改范式）；6 个真·手机范式且值得腕上重做的归 REDESIGN，按 P1 优先。
本轮只实施 `app_manager` 一项，其余 49 项纯规划。

## §4 验证（原始输出）

### 4.1 字号红线与全量 audit

```
$ node tests/wearable-spec-audit.js --json | node -e '...'
levels=3 sizes=[20,28,44]

$ node tests/wearable-spec-audit.js --check; echo "exit=$?"
Wearable-UI-SPEC audit: 125 apps
  primary CTA < 72px (G2 0.15D): 0 apps
  font-size levels > 3 (G1):      0 apps
  padding < 8px (G1/G2 grid):     0 apps

worst primary-CTA offenders (first 20):

font-level >3 (first 20):

padding <8px (0 < pad < 8, first 20):

PASS wearable-spec-audit: 0 violations across 125 apps
exit=0
```

### 4.2 app bundle（宿主）

```
$ node tools/lume/lume.js check examples/app_manager --no-emu
lume check examples/app_manager

[PASS] bundle   3464 bytes (21 ms)
[PASS] composition 125 playground (39 round + 86 square), 0 problems
[PASS] contract 40 namespaces (108 JS, 276 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
```

### 4.3 全量 `tests/*.js` sweep 尾部

```
$ for f in tests/*.js; do ...; done; echo DONE
OK tests/weather_sntp.js
OK tests/web_config.js
OK tests/webserver.js
OK tests/wordle.js
OK tests/wordring.js
OK tests/ws_echo.js
OK tests/ws.js
DONE
```
最终一轮：`OK_count=204`、无 `FAIL` 行。另有两轮 sweep 出现
`FAIL tests/speedometer.js`（20ms 定时器时序 flake，与 app_manager 无关）；
standalone 重跑：

```
$ node tests/speedometer.js
PASS speedometer speed clamp, angle domain and polar mapping
PASS speedometer needle boxes stay inside the dial and away from the ticks
PASS speedometer first frame paints the dial; later frames use two bounded rects
PASS speedometer demo tick smooths speed, accumulates trip and persists every 10 s
PASS speedometer start/pause/resume own the 20 ms timer and persist the trip
ALL SPEEDOMETER CASES PASSED (5)
exit=0
```

`tests/app_manager.js` 本轮输出：

```
PASS app_manager rows mirror lume.apps.entries() with a live count
PASS app_manager swipe pages between installed apps and wraps
PASS app_manager NEXT button pages without a swipe
PASS app_manager first tap only arms the confirmation, nothing is removed
PASS app_manager second tap removes, clears the arm and rebuilds the list
PASS app_manager a failed remove is reported and the row stays
PASS app_manager HOME button and BACK both route to the shell
ALL APP_MANAGER CASES PASSED (7)
```

### 4.4 CLI 单测

```
$ npm test --prefix tools/lume 2>&1 | tail -6
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 22251.690312
```

### 4.5 契约 + 零固件

```
$ node tools/lume/lume.js contract 2>&1 | tail -2
contract: 0 problem(s) across 40 namespaces (108 JS, 276 d.ts, 0 warning(s))
props-drift (r382): 51 shell component(s) checked (27 forward whole props to helpers and are skipped), 0 with declared-unread props

$ git diff --stat -- firmware/ sdkconfig*
(空输出)
```

### 4.6 playground 幂等 + stale-check

```
$ node tools/playground/build.mjs >/dev/null && node tools/playground/build.mjs >/dev/null && git status --short --untracked-files=no
(空输出，提交后)

$ node tools/playground/stale-check.mjs 2>&1 | tail -2
unlisted (info): launcher, net_check, nettest_open, typewriter_min
125 ok, 0 stale, 0 missing, 0 orphan
```

## §5 未验项（deferred）

- **无真机/模拟器验收**：磁盘 94%（3.3G 余量），按纪律未跑 `idf.py build`，
  也未跑 esp32sim。72px 按钮在 466 圆屏拇指区的实际手感、swipe 方向、
  44 号字母盘与 20 号状态行的可读性留待 board bring-up。
- **`website/assets/shots/app_manager.webp` 是旧版列表 UI 的截图**：
  gallery 由该 webp 是否存在自动挂图，本轮没有重拍（无模拟器/真机渲染），
  新描述配旧图，已登记到 `docs/KNOWN-SIMPLIFICATIONS.md`。
- **处置表是规划**：49 个 REDESIGN/NATIVE-FIX/KEEP 项本轮未改代码；
  分类基于源码范式 + 模拟器视觉的启发式初筛，个别 app 需按实际视觉复核。
- **swipe 方向语义沿用 contacts_card**：`dir === 1 || 'right'` -> 上一页，
  否则下一页；与 LVGL `LV_DIR_LEFT/RIGHT` 的直觉映射可能有差异，
  真机触控验证前不调整，以保持两个参考 app 视觉语言一致。
- **不推送**：两个 commit 全部本地；推送由主控轮负责。
