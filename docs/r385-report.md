# r385 — `contacts_list` 腕上原生重设计（纯 app 层，零固件/零 runtime 改动）

## §1 背景与基线

- `docs/r384-paradigm-disposition.md` 把 `examples/contacts_list` 列为 **REDESIGN / P1**：
  > 通讯录是核心任务，应改成一屏数张大行卡、上滑翻页。
  这是 `app_manager`（r384）之后的第二个 REDESIGN 落地。
- 改前先读 `docs/WEARABLE-UI-SPEC.md` §0（字号层级 ≤3、主 CTA ≥72px、
  8px 网格、安全区、状态图形化）、`docs/UI-PARADIGM-AUDIT.md` 的 contacts_list
  段落，以及两个实证样板 `examples/app_manager/app.js`（r384）与
  `examples/contacts_card/app.js`（r377）。swipe API 抄样板中实证可用的
  `lume.gesture.on(root, 'swipe', ...)`，未臆造事件名。
- 开工前 `git fetch origin`：`origin/main == HEAD == f50d65c4`，无需 rebase。
- 工作纪律：只在 main 上工作、只 commit 不 push；零固件/零 runtime/零 vendored
  改动；本机磁盘 ~94%，**未跑 `idf.py build`**。
- 工作树协同事故：本轮进行中，另一个进程把本轮尚未提交的 app/harness 改动
  一并卷入它自己的 `docs(r380)` 提交（`56e1afe5`）。已用 `git reset --soft`
  非破坏性拆回：先以原提交信息恢复该进程的 2 个文件（新哈希 `23c97bc2`，
  内容不变），再单独提交本轮各逻辑变更。未 push、未改 git 身份/配置。

## §2 重设计前后对照

| | 改前（分组长列表） | 改后（腕上原生范式） |
|---|---|---|
| 首屏结构 | 顶部 52px 读数条 + 210px 虚拟列表 + 48px 双按钮 | 页点行(24) + 英雄卡(264 方 / 208 圆) + 拇指区(72) |
| 内容密度 | 一屏 4 行 × 52px，吸顶段头，滚动条 | **一屏一个联系人**：88px 首字母盘 + 28px 名称 + 20px 电话/分组/页码/状态 |
| 翻页 | `shell.ListView` 滚动 + FILTER 三段切换 | `lume.gesture.on(root,'swipe',...)` + 滑动页点窗口（PREV/NEXT 按钮也可翻） |
| 主操作 | 每行 92×48 小按钮 + ADD/FILTER 48px | 底部 3 个 72px 大按钮：PREV / CALL / NEXT |
| 数据源 | 3 段 22 人（A-F / G-M / N-Z） | 同样 22 人姓名/电话原样保留，段名降为卡片上的 group 标签 |
| 屏形适配 | 硬编码 480 方屏、`SAFE=36`、`CONTENT_W=328` | `__lumeScreen` 自适应：`PAD` 内切算法、466 圆屏头像 64px / 卡高 208 |
| 字号声明 | 2 级 `[14,16]`（手机密度） | 3 级 `[20,28,44]`（与两个参考 app 同款） |
| 依赖 | `import runtime/shell.js` + `shell.ListView` + `Toast` | 仅用内嵌 prelude API（无 shell import，bundle 4275 B） |

### 字号表（改后）

| 级别 | 字号 | 用途 |
|---|---:|---|
| 显示级 | 44 | 首字母头像盘 |
| 主文本级 | 28 | 联系人名称 |
| 次级/标签级 | 20 | 电话、分组+页码、呼叫状态、三个按钮 |

满足 WEARABLE-UI-SPEC §0：主数值一屏一个（28 名称）、≤3 级字号、
最小字号 20 ≥ 12、所有字面量 padding 为 0（无 `0 < pad < 8`）、
三个按钮 72px ≥ 0.15D、相邻中心距 125+8=133 ≥ 125px。

### 交互语义

- swipe 左/右与 PREV/NEXT 都按 22 人环形翻页；CALL 在卡内状态行显示
  `calling <phone>`，翻页即清除。原 ADD / FILTER / 空态 / Toast 语义随
  ListView 一起移除（长列表范式的组成部分，非腕上卡片能力）。
- 页点是 9 点滑动窗口，`dotStart()` 跟随 `idx()` 并在尾页钳位；每点用
  `makeDot(i)` 工厂创建，避免样板里 `for (var i...)` 闭包共享 `i` 的隐患。

### 改动文件

- `examples/contacts_list/app.js`（重写，纯 ASCII）
- `tests/contacts_list.js`（新建宿主 harness，8 例）
- `tests/r336_listview.js`（仅迁移 case 11：contacts_list 是唯一 ListView
  真实消费者，改后不再有 `shell.ListView`；其余 10 个 ListView 用例不变）
- `website/playground/page.js` 元数据描述同步 + `scripts/gen_examples_gallery.py`
  重生成的 `website/examples.html` + `node tools/playground/build.mjs`
  重生成的 `apps/` / `sources/` / `sources.js` 产物
- 注册点（build.mjs manifest、index.html script tag、examples.html 卡片）均已存在并同步；
  app 数量保持 125 不变。

## §3 验证（原始输出）

### 3.1 字号红线与全量 audit

```
$ node tests/wearable-spec-audit.js --json | grep -A16 '"name": "contacts_list"'
   "name": "contacts_list",
   "shape": "square",
   "typeLevels": 3,
   "fontSizes": [
    20,
    28,
    44
   ],
   "radii": [
    0,
    4,
    12
   ],
   "minPad": 0,
   "thinPads": []
  },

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

### 3.2 宿主 harness

```
$ node tests/contacts_list.js 2>&1 | tail -9
PASS contacts_list source is ASCII-only and the original 22-contact sample is preserved
PASS contacts_list first screen shows the name, phone, group and initial disc
PASS contacts_list hero card and thumb buttons fit the square safe area
PASS contacts_list page dots are graphical and track the cursor
PASS contacts_list swipe left/right pages and wraps at both ends
PASS contacts_list PREV / NEXT buttons page and CALL is actionable
PASS contacts_list 466 round geometry stays inside the inscribed safe square
PASS contacts_list BACK is swallowed by the app
ALL CONTACTS_LIST CASES PASSED (8)
```

### 3.3 app bundle（宿主）

```
$ node tools/lume/lume.js check examples/contacts_list --no-emu 2>&1 | tail -12
lume check examples/contacts_list

[PASS] bundle   4275 bytes (15 ms)
[PASS] composition 125 playground (39 round + 86 square), 0 problems
[PASS] contract 40 namespaces (108 JS, 276 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
```

### 3.4 全量 `tests/*.js` sweep 尾部

```
$ for f in tests/*.js; do node "$f" >/tmp/r385-$$.out 2>&1 && echo "OK $f" || echo "FAIL $f"; done | tail -8; echo DONE
OK tests/weather_sntp.js
OK tests/web_config.js
OK tests/webserver.js
OK tests/wordle.js
OK tests/wordring.js
OK tests/wrist_density_audit.js
OK tests/ws_echo.js
OK tests/ws.js
DONE
```

`fails=0 total=206`。本轮最终三轮 sweep 均为 0 FAIL；中途首轮因
`tests/r336_listview.js` 的旧 ListView 集成用例引用已移除的
`api.visibleTotal()` 而失败（已迁移该用例后复测全绿），另两轮中
`tests/r383_design_guard.js` 因 r336 修改尚未提交而报 tree drift（提交后复测全绿）。
本轮未出现已知 `speedometer` / `music_player` 定时器 flake；若主控轮复现，
按既往口径 standalone 重跑绿即可。

### 3.5 CLI 单测

```
$ npm test --prefix tools/lume 2>&1 | tail -6
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 22977.449075
```

### 3.6 契约 + 零固件

```
$ node tools/lume/lume.js contract 2>&1 | tail -2
contract: 0 problem(s) across 40 namespaces (108 JS, 276 d.ts, 0 warning(s))
props-drift (r382): 51 shell component(s) checked (27 forward whole props to helpers and are skipped), 0 with declared-unread props

$ git diff --stat -- firmware/ sdkconfig*
(空输出)
```

### 3.7 playground 幂等 + 新鲜度

```
$ node tools/playground/build.mjs >/dev/null && node tools/playground/build.mjs >/dev/null && git status --short --untracked-files=no
(空输出，提交后)

$ node tools/playground/stale-check.mjs 2>&1 | tail -2
unlisted (info): launcher, net_check, nettest_open, typewriter_min
125 ok, 0 stale, 0 missing, 0 orphan
stale_exit=0

$ python3 scripts/gen_api_docs.py --check | tail -1
api.html is up to date with lume.d.ts (244 entries)
api_exit=0

$ python3 scripts/gen_examples_gallery.py --check | tail -1
examples.html gallery up to date (125 cards)
gallery_exit=0

$ python3 scripts/check_website.py 2>&1 | tail -2
API duplicates: none
API signatures not found in lume.d.ts: none
website_exit=0
```

## §4 未验项（deferred）

- **无真机/模拟器验收**：磁盘 ~94%，按纪律未跑 `idf.py build`，也未跑 esp32sim。
  88px 头像盘/44 号首字母、20px 次级行、三个 72px 按钮在 466 圆屏拇指区的
  实际手感与可读性留待 board bring-up。
- **`website/assets/shots/contacts_list.webp` 仍是旧分组列表 UI 截图**：
  gallery 按文件存在自动挂图，本轮无渲染条件重拍，新描述配旧图已登记到
  `docs/KNOWN-SIMPLIFICATIONS.md`。
- **swipe 方向沿用 contacts_card / app_manager**：`e.dir === 1 || 'right'`
  → 上一页，其余 → 下一页；与 LVGL `LV_DIR_LEFT/RIGHT` 直觉映射可能相反。
  为保持两个参考 app 的视觉/交互语言一致本轮不改，真机触控验收时再定夺。
- **信息量取舍**：一屏只显示一个联系人（电话 + group + 页码 + 状态），
  原 ADD / FILTER / 空态 / 分组总览不再是首屏能力；22 人全量通过 swipe 或
  PREV/NEXT 逐屏获得。9 点窗口在 22 人时隐藏绝对位置，卡内 `n/22` 补足。
- **Toast 改为卡内状态行**：去掉 shell import 后 bundle 从 ~208KB 降到 4275B，
  呼叫反馈由卡内 `calling <phone>` 文本承担；这是腕上单卡范式的取舍。
- **不推送**：所有 r385 commit 全部本地；推送由主控轮负责。
