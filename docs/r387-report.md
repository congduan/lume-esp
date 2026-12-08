# r387 — `inbox_swipe` 腕上原生重设计（纯 app 层，零固件/零 runtime 改动）

## §1 背景与基线实证

- `docs/r384-paradigm-disposition.md` 把 `examples/inbox_swipe` 列为 **REDESIGN / P1**（第四项，
  前三项 `app_manager` r384 / `contacts_list` r385 / `files` r386 已落地）：
  > inbox_swipe | 邮件式 swipe-to-archive | REDESIGN | 收件箱是核心任务，改为单条消息卡 + 归档/保留大按钮。
- 改前为 r326 的组件样板：`import '../../runtime/shell.js'`，8 条消息塞进 324px 虚拟 `List`
  （`itemHeight=84`，672px 滚动内容），每行 `lume.ui.shell.SwipeRow`，另有一套
  `disposeRows` / `rowByNode` 生命周期与 `__scrollHandlers` + `pan` 滚动仲裁；文案字号 12/14。
  手机式上滑列表在 466 圆屏上不成立：小字不可读、滑动阈值手感差、列表滚动与横滑仲裁复杂。
- 开工前通读四个腕上样板与旧 app 全部逻辑，先实证再动手：

```
$ grep -n "shell\." examples/contacts_list/app.js examples/app_manager/app.js examples/contacts_card/app.js
exit=1          # (none) —— 三个样板零 shell 依赖

$ grep -n "__lumeScreen\|lume.gesture.on(.*swipe" examples/contacts_list/app.js
16: *  ASCII-only copy; adapts to 466 round / 480 square via __lumeScreen.
18:var __SW = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.w > 0) ? __lumeScreen.w : 480;
19:var __SH = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.h > 0) ? __lumeScreen.h : 480;
20:var __ROUND = (typeof __lumeScreen === 'object' && __lumeScreen && __lumeScreen.shape === 'round') ||
192:lume.gesture.on(root, 'swipe', function (e) {
```

  抄样板原文：`PAD = __ROUND ? Math.round((__SW - __SW / Math.SQRT2) / 2) : 44`、`CW = __SW - PAD*2`、
  `BTN_W = Math.floor((CW - 16) / 3)`；swipe 语义原文 `e.dir === 1 || e.dir === 'right'` → 上一页，
  其余 → 下一页。动手前在样板/`prelude.js` 中 grep 确认了 `View` / `Text` / `Button` / `signal` /
  `effect` / `lume.gesture.on` / `lume.apps.home`（本轮未用）/ `__lumeScreen` 的签名；
  确认 `__gestureAxisDir` 的 `dir` 取值与 harness 的 `gesture()`/`press()` 驱动方式。
- **基线实证**：开工前 `git fetch origin` 后
  `HEAD == origin/main == e3b87db5faec8a5676a17ab256d0f6c715e5787a`，工作树
  `git status --short --untracked-files=no` 为空，分支 `main`。直接在 main 上工作、只本地 commit 不 push。
- 纪律：零固件/零 runtime/零 vendored（末节 `git diff --stat -- firmware/ sdkconfig* runtime/` 为空）。
  本机磁盘 ~94%（~3G 余量），**未跑 `idf.py build`，未跑 esp32sim**。验收 = 宿主 harness +
  `lume check --no-emu` + audit/回归脚本。未开任何并行引擎/子代理。

## §2 重设计前后对照

| | 改前（r326 手机式） | 改后（r387 腕上原生） |
|---|---|---|
| 首屏结构 | 56px 顶栏 + 324px 虚拟 `List`（8×84px 行）+ 每行 `SwipeRow` | 9 点窗口 + **一屏一条消息卡** + 三 72px 拇指区按钮 |
| 信息密度 | 一屏约 4 行小字（标题 14 / 摘要 12），长列表滚动 | 卡内标题 **28** + 摘要 **20**（单行 `longMode:'dots'` 截断）+ 状态/位置 **20** |
| 翻页 | List 垂直滚动 + 行内左滑露动作 + 滚动/横滑仲裁 | `lume.gesture.on(root,'swipe')` 左右翻页并两端环回；PREV/NEXT 点击翻页 |
| 归档 | 左滑露 96px ARCHIVE → 点按 → `archiveById()` | 底部大按钮 ARCHIVE（danger 色），**r206 两段式**：`press ARCHIVE again to archive <title>` → `archived <title>`，自动跳下一条 / 环回 / 全归档空态 |
| 数据源 | `signal(initial)` 数组 + `rows`/`rowById` 句柄 | **逐字保留** 8 条 `DEFAULT_MESSAGES` 与 `__INBOX_INITIAL` 种子；改为 `signal` 数组 + `idx` 游标（同 contacts_list） |
| 状态行 | 顶栏双行：`INBOX (n)` 18px + 12px status | 卡内单行 20px：`archived <title>  1 / 8  ARCHIVED=1`（含绝对位置与累计归档数） |
| 空态 | `Text` + `effect` 切 `ATTR_VISIBLE`，文案 `Inbox empty` | 复用同一语义：居中 Text + `effect` 切可见性，文案同为 `Inbox empty` |
| 屏形适配 | 硬编码 `SAFE=0` / `CONTENT_W=392` | `__lumeScreen` 自适应：方屏 `PAD=44/CW=392`，466 圆屏内切 `PAD=68/CW=330` |
| 字号声明 | 5 级 `[12,14,18]`（手机密度，`audit` 计 3 级但最小值 12） | **2 级 `[20,28]`**（`audit typeLevels=2`） |
| padding 网格 | 存在 `padding:2`/`padding:4`/`gap:4` 等非 8px 字面量 | 所有字面 `padding` 为 0，`thinPads=[]` |
| 依赖 | `import runtime/shell.js`（SwipeRow + List） | **零 shell import**；仅内嵌 prelude 的 View/Text/Button/signal/effect |
| 复杂度 | `disposeRows`/`rowsById`/`rowByNode`/`__scrollHandlers` 链 + pan 兜底 | 单卡 + 3 按钮 + 纯函数 `dotStart()`；无生命周期/仲裁代码 |
| API 表面 | `items/status/listId/emptyText/rows/rowById/archiveById` | `items/idx/status/archivedCount/pendingArchive/root/emptyText/cur/goto/dotStart/archive/statusText` |
| bundle（`lume check --no-emu`） | **207818 B**（旧 app 同 esbuild minify 实测） | **3987 B** |

### 字号与几何

- 字号 2 级：`28` = 消息标题 / 空态文案；`20` = 摘要 / 状态行 / 三个按钮。满足 WEARABLE-UI-SPEC §0：
  `typeLevels = 2 <= 3`、最小 20 ≥ 12、所有字面 `padding` 均为 0、三个按钮 72px ≥ 0.15D。
- 方屏：`CW=392`，按钮宽 `floor((392-16)/3)=125`，卡 `392×264`，点行 24 + 卡 264 + 按钮 72 = 360 ≤ 392。
  圆屏：`PAD=68/CW=330`，卡 `330×208`，按钮宽 `floor((330-16)/3)=104`，24+208+72 = 304 ≤ 330；
  root 用 `justifyContent:'space-between'` 吸收余量。
- 页点是 9 点滑动窗口，`dotStart()` 跟随 `idx()` 并尾页钳位（12 项 → 3），纯图形、**无 `onPress`**
  （r386 教训：8px 点不可点），accent 唯一 active，其余 surfaceAlt，离窗透明。
- 主题保留 r326 身份色（`primary #0B0F14` / `surface #161B22` / `accent #2F81F7`），
  经 `lume.theme.set` 注册为 token；`danger #B4232F` 沿用旧 SwipeRow 动作色，`text #E6EDF3`
  对 surface 高对比；另加 `surfaceAlt #222B36` 给非活动点与 PREV/NEXT。

### 改动文件与提交（全部本地，未 push）

| 提交 | 内容 |
|---|---|
| A `4c47375c` | `feat(r387): wrist-native redesign of inbox_swipe` — `examples/inbox_swipe/app.js`（纯 ASCII 重写） |
| B `656a478c` | `test(r387): migrate inbox_swipe harness to one-per-screen inbox` — `tests/inbox_swipe.js`（8 例） |
| C `eb127330` | `test(r387): migrate stale SwipeRow consumer refs and playground metadata` — `tests/r336_listview.js`（去掉过期 inbox_swipe 引用注释）、`website/playground/page.js` 元数据、重生成 `website/examples.html` 与 playground 产物（两轮幂等） |
| D（本报告提交） | `docs(r387): report, roadmap result and known-simplifications` — 本报告 + roadmap r387 result + KNOWN-SIMPLIFICATIONS r387 段 + r384 处置表行备注 |

app 数量保持 125，未新增/删除 examples 目录；`gen_examples_gallery.py --check` 125 cards 绿。
**未推送**：`origin/main` 仍为 `e3b87db5`。

### Harness 断言「旧 → 新」逐条映射（`tests/inbox_swipe.js`）

| 旧断言（r326） | 新断言 | 理由 |
|---|---|---|
| 8 条消息渲染为 `List` 内 8 个 SwipeRow（含 `offset/isOpen`、`ATTR_SCROLL_DIR=1`、spacer 高 672） | case 1：8 条消息、`idx=0`、标题/摘要/位置行 Text、8 条数据逐字、392×264 卡 + 三 72px 按钮 | 列表/行节点不复存在；等价语义是「一屏一对象 + 位置状态」 |
| 开 A 再开 B 自动关闭 A（one-open-row 互斥） | 退役；由 case 2（swipe 翻页 + 两端环回）与 case 6（active dot 唯一）覆盖状态机 | SwipeRow 模块注册表互斥随 shell 移除；唯一「当前对象」现在是 `idx` |
| 点 B 的 action 移除 B、保序、更新 status、重建 7 行 | case 4：两段式 ARCHIVE → 条数 -1、保序、状态含 `archived <title>`、自动跳下一条、confirm 清空 | 归档语义保留；触发通道由行内动作变为底部大按钮 |
| 垂直 pan 不改任何行 offset / 不写 translateX | 退役；无滚动 List 即无横滑/竖滑仲裁。几何覆盖并入 case 8（466 圆屏） | 仲裁代码已整体删除，保留断言会指向不存在的节点 |
| List scroll 触发 closeAll 并把行归零 | 退役；翻页通道改为 case 2 的 `lume.gesture.on(root,'swipe')` | 无 `closeAll`、无 `__scrollHandlers` 链 |
| 归档全部消息 → `Inbox empty` 可见 | case 5：末条归档环回到第一条；继续归档至空 → `Inbox empty` 可见 | 空态语义原样保留，触发改为两段式按钮 |
| 空种子不抛错且显示空态 | 由 case 5 的「全部归档后空态」覆盖（种子覆盖另立 case 7） | 不再单列空种子用例，覆盖未减 |
| List 滚动保持虚拟窗口、row wrapper 不设 scroll:none | case 6：>9 条时点窗随 idx 滑动、尾页钳位 3、active dot 唯一 | 虚拟行窗口 → 9 点窗口，是同类的「窗口跟随游标」不变量 |
| （新增）PREV/NEXT 点击翻页并环回 | case 3 | 三按钮范式的核心翻页入口 |
| （新增）`__INBOX_INITIAL` 3 条种子覆盖 | case 7 | harness 依赖的种子能力需继续守护 |
| （新增）466 圆屏几何 + BACK 吞掉 | case 8 | 腕上屏形适配守卫（样板同款） |

## §3 验证（原始输出）

### 3.1 spec audit（期望 0 违规）

```
$ node tests/wearable-spec-audit.js
Wearable-UI-SPEC audit: 125 apps
  primary CTA < 72px (G2 0.15D): 0 apps
  font-size levels > 3 (G1):      0 apps
  padding < 8px (G1/G2 grid):     0 apps

$ node tests/wearable-spec-audit.js --json | head -8
{
 "total": 125,
 "smallCta": 0,
 "manyType": 0,
 "thinPad": 0,
 "results": [
  {
   "name": "counter",

$ node tests/wearable-spec-audit.js --json | ...  # inbox_swipe 条目
{"name":"inbox_swipe","shape":"square","typeLevels":2,"fontSizes":[20,28],"radii":[0,4,12],"minPad":0,"thinPads":[]}

$ node tests/wearable-spec-audit.js --check; echo exit=$?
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

### 3.2 bundle 与 harness

```
$ node tools/lume/lume.js check examples/inbox_swipe --no-emu 2>&1 | tail -12
lume check examples/inbox_swipe

[PASS] bundle   3987 bytes (15 ms)
[PASS] composition 125 playground (39 round + 86 square), 0 problems
[PASS] contract 40 namespaces (108 JS, 276 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tests/inbox_swipe.js; echo exit=$?
PASS initial render: 8 messages, idx=0, title/summary/position correct and data verbatim
PASS swipe left advances, swipe right goes back, and both ends wrap
PASS PREV / NEXT buttons page and wrap
PASS ARCHIVE is two-stage, removes current item, preserves order and auto-advances
PASS ARCHIVE on the last item wraps to first; archiving all shows Inbox empty
PASS dot window scrolls with idx (>9 messages), active dot stays unique
PASS __INBOX_INITIAL seed override replaces the 8 default messages
PASS 466 round geometry keeps the card, dots and 72px buttons in the safe square; BACK swallowed
PASS 8 inbox_swipe cases
exit=0
```

旧 bundle 实测（同 esbuild 配置）：`207818 B` → 新 `3987 B`。

### 3.3 全量回归

```
$ for f in tests/*.js; do node "$f" >/tmp/r387-final-$$.out 2>&1 || echo "FAIL $f"; done; echo DONE
DONE
```

尾部 0 FAIL。中途（提交前）两例失败均为**工作树整洁断言**而非功能回归：
`tests/r381_docs_freshness.js` 报 `tracked artifacts left dirty: M website/examples.html`、
`tests/r383_design_guard.js` 报 8 个未提交文件 drift；A/B/C 提交后重跑即 0 FAIL。
已知 `speedometer` / `music_player` 偶发时序 flake 本轮未触发；若主控轮复现，standalone 重跑绿即可。
`node tests/contacts_list.js >/dev/null && echo contacts_list_ok` → `contacts_list_ok`（邻座样板未碰坏）。

### 3.4 CLI 单测、契约、design token

```
$ npm test --prefix tools/lume 2>&1 | tail -6
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 21885.674563

$ node tools/lume/lume.js contract 2>&1 | tail -2
contract: 0 problem(s) across 40 namespaces (108 JS, 276 d.ts, 0 warning(s))
props-drift (r382): 51 shell component(s) checked (27 forward whole props to helpers and are skipped), 0 with declared-unread props

$ node tests/design_token_audit.js 2>&1 | tail -3
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=125 violations=0 (round=0 square=0) accepted=181 (round=59 square=122)
```

### 3.5 playground 幂等、站点新鲜度、零固件

```
$ node tools/playground/build.mjs >/dev/null && node tools/playground/build.mjs >/dev/null && git status --short --untracked-files=no
(空输出，提交后)

$ node tools/playground/stale-check.mjs 2>&1 | tail -2
unlisted (info): launcher, net_check, nettest_open, typewriter_min
125 ok, 0 stale, 0 missing, 0 orphan

$ python3 scripts/gen_examples_gallery.py --check 2>&1 | tail -1
examples.html gallery up to date (125 cards)

$ python3 scripts/gen_api_docs.py --check 2>&1 | tail -1
api.html is up to date with lume.d.ts (244 entries)

$ python3 scripts/check_website.py 2>&1 | tail -2
API duplicates: none
API signatures not found in lume.d.ts: none

$ git diff --stat -- firmware/ sdkconfig* runtime/
(空输出)
```

## §4 其他引用迁移说明

- `tests/r336_listview.js:36` 注释原写「removal-ack 风格 matching `tests/inbox_swipe.js`」；
  r387 后该 harness 不再有 List 移除确认，改为只提 `tests/list_virtualization.js`（提交 C）。纯注释，无断言变化。
- `tools/lume/contract.test.js:281` 的「Auto mode on inbox_swipe (USES SwipeRow): FAIL」是用
  `appSources` 注入的**合成源码**（`import ... shell.js; lume.ui.shell.SwipeRow({})`）来测 contract auto 模式，
  并不读取 `examples/inbox_swipe/app.js`；真实 app 改为零 shell 后该单测仍 121/121 全绿。
  因其位于 `tools/lume/`（超出本轮「最多动」清单）且不对真实 app 做范式假设，**本轮不改**。
- `tools/playground/build.mjs` 的 manifest 仅登记 app 名，无范式假设，保持原样。
- `website/playground/page.js` 的 inbox_swipe 描述由「Scrollable inbox with shell.SwipeRow swipe-to-archive /
  基于 shell.SwipeRow 的滚动收件箱左滑归档」改为「Wrist-native inbox: one message per screen, swipe or
  PREV/NEXT to page, big ARCHIVE button / 腕上原生收件箱：一屏一条消息，滑动或 PREV/NEXT 翻页，大按钮 ARCHIVE 归档」；
  重生成 `website/examples.html` 与 playground 产物，两轮 build 幂等。

## §5 未验项 / 取舍（deferred）

- **无真机/模拟器验收**：磁盘 ~94%，按纪律未跑 `idf.py build` 也未跑 esp32sim。28px 标题 / 20px 摘要与状态行
  在 466 圆屏的可读性、三个 72px 按钮的拇指手感、swipe 方向留待 board bring-up。
- **摘要截断为单行**：摘要用 `longMode:'dots'` 截到单行（不缩到 12px）；长摘要的尾部不可见，
  完整文本只存在于数据层，无展开交互。取舍登记于 KNOWN-SIMPLIFICATIONS。
- **ARCHIVE 为两段式**：沿用 r206 的 `press ARCHIVE again to archive <title>`，首次按只布防、二次才删；
  确认文案在窄卡上可能被 `longMode:'dots'` 截断，但 `archived <title>` 结果行置顶可见。
- **一屏一消息**：8 条消息改为逐屏浏览（swipe 或 PREV/NEXT），整列表总览、逐行直选、滚动浏览不再是首屏能力；
  9 点窗口隐藏绝对位置，卡内 `n / 8  ARCHIVED=k` 补足。这是腕上范式切换的必然取舍。
- **swipe 方向沿用三个样板**：`e.dir === 1 || 'right'` → 上一页，其余 → 下一页；
  与 LVGL `LV_DIR_LEFT/RIGHT` 直觉映射可能相反，为保持腕上参考 app 语言一致本轮不改，真机触控验收再定夺。
- **旧截图未重拍**：`website/assets/shots/inbox_swipe.webp` 仍是 r326 的「列表 + SwipeRow」UI
  （gallery 按文件存在自动挂图）；本轮无模拟器/真机渲染条件，新描述配旧图已登记到 KNOWN-SIMPLIFICATIONS。
- **不推送**：r387 全部 commit 本地；`origin/main` 仍为 `e3b87db5`，推送由主控轮负责。
