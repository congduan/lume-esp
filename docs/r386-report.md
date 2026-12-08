# r386 — `files` 文件管理器腕上原生重设计（纯 app 层，零固件/零 runtime 改动）

## §1 背景与基线

- `docs/r384-paradigm-disposition.md` 把 `examples/files` 列为 **REDESIGN / P1**（第三项，位于
  `app_manager` r384 与 `contacts_list` r385 之后）：
  > files | breadcrumb（文件管理器） | REDESIGN | 文件浏览是核心任务，改为「返回 + 当前目录 + 大图标格」。
- 开工前先读 `docs/WEARABLE-UI-SPEC.md` §0（字号层级 ≤3、主 CTA ≥72px、8px 网格、
  安全区、状态图形化）、`docs/UI-PARADIGM-AUDIT.md` 的 files 段落，以及三个腕上样板
  `examples/contacts_card/app.js`（r377）、`examples/app_manager/app.js`（r384）、
  `examples/contacts_list/app.js`（r385）。先实证
  `grep -n "shell\." examples/contacts_list/app.js examples/app_manager/app.js examples/contacts_card/app.js`
  输出 `(none)`，确认样板零 shell 依赖；swipe 签名与 `__lumeScreen` 字段（PAD/CW/AV、
  `shape === 'round'`）抄样板原文：`lume.gesture.on(root, 'swipe', ...)` 中
  `e.dir === 1 || e.dir === 'right'` → 上一页，其余 → 下一页。
- **基线实证**：开工前 `git fetch origin` 后
  `HEAD == origin/main == c9b2d26bb1bab7aba13c8d9c0832399964dbd785`，工作树
  `git status --short --untracked-files=no` 为空，分支 `main`。符合「直接在 main 上工作、
  只 commit 不 push」。
- 纪律：零固件/零 runtime/零 vendored 改动（末节 diff 为空）；本机磁盘 ~3.2G 余量，
  **未跑 `idf.py build`，未跑 esp32sim**。验收 = 宿主 harness + `lume check --no-emu`
  + audit/回归脚本。未开任何并行引擎/子代理。

## §2 重设计前后对照

| | 改前（手机式文件管理器） | 改后（腕上原生范式） |
|---|---|---|
| 首屏结构 | 320×48 面包屑条 + `shell.ListView` 虚拟列表（ROW_H=52）+ 底部 88×48 三小按钮 | 当前目录行(56, 28px) + 9 点窗口(8) + **2×2 大图标格(2×96)** + 拇指区(72) |
| 内容密度 | 一屏约 4 行小字，多行小字状态堆叠 | **一屏可见 4 格**：每格 64px ASCII 字形盘 + 20px 名称，触控目标 ≥96×96 |
| 翻页 | ListView 滚动 + swipe down 返回 | `lume.gesture.on(root,'swipe')` 左右翻页并两端环回；UP/DEL **长按**翻页；页点 9 点滑动窗口 |
| 主操作 | 每行 48×48 DEL + 88×48 NEW/VIEW/DEL | 底部 3 个 72px 大按钮：`UP` / `OPEN` / `DEL` |
| 新建目录 | 独立 NEW 按钮 | **长按 OPEN**（低频入口收进大按钮，避免四个按钮挤占拇指区） |
| 删除确认 | `shell.Dialog` 弹窗 + Delete 按钮 + Toast | 两段式状态行：`press DEL again to delete <name>` → `Deleted <name>`（r206 语义原样恢复） |
| 文件预览 | 浮层 7 行 14px 小字 + 12px 提示 | 浮层 28px 标题 + 5 行 20px 正文 + 20px `TAP TO CLOSE`，无 12px 堆叠 |
| SD 状态 | `statusLabel()` 双行（目录 14px + 状态 12px） | 单行 20px 状态文本（`SD ready` / `internal` / `items` / 动作反馈） |
| 数据源 | `sdOrFs` / `Fs.*` 访问层 | **逐字保留**：`sdOrFs`/`listDir`/`readText`/`removeAt`/`mkdirAt`/`pathExists`/`isDirPath`/`loadDir`/`goUp`/`openEntry`/`removeTree`/`deleteEntry`/`makeDir`/`previewSelected` 语义不变；仅 `loadDir` 增加 `cursor.set(0)` 光标复位（呈现状态，非数据语义） |
| 屏形适配 | 硬编码 480 方屏 + `SAFE=36` + `__A_*` 缩放壳 | `__lumeScreen` 自适应：方屏 `PAD=44/CW=392`，466 圆屏内切 `PAD=68/CW=330` |
| 字号声明 | 5 级 `[12,14,16,18,14]`（手机密度） | 3 级 `[20,28,44]` |
| 依赖 | `import runtime/shell.js`（ListView + Toast + Dialog） | 无 shell import；仅内嵌 prelude 的 View/Text/Button/Canvas 能力 |
| bundle（`lume check --no-emu`） | ~214 KB（同 esbuild minify 配置实测 214654 B） | **8859 B** |

### 字号表（改后）

| 级别 | 字号 | 用途 |
|---|---:|---|
| 图标字形级 | 44 | 格内 ASCII 双字母字形（`PH` / `DE` / `SD`） |
| 主文本级 | 28 | 当前目录行（`/`、`/photos/`、`SD:/`） |
| 次级/标签级 | 20 | 文件名、单行状态/反馈、三个按钮、预览正文与关闭提示 |

A.1 建议目录行 20px；本轮按 A.5 的分级定义（28 = 目录/主文本）让目录吃主文本级，
使抬腕一眼能读到当前位置，状态与文件名单独 20px。取舍已在此说明。满足
WEARABLE-UI-SPEC §0：`typeLevels = 3`、最小 20 ≥ 12、所有字面量 `padding` 均为 0、
三个按钮 72px ≥ 0.15D，页点是纯图形状态（非文本页码）。

### 几何与交互语义

- 方屏：内容宽 `CW=392`，格宽 `(392-8)/2=192`、格高 96（触控目标 192×96）；
  两行共 192 + 按钮 72 + 头 56 + 点行 8 = 328 ≤ 392。
  圆屏：`CW=330`，格宽 161、格高 96；同样 328 ≤ 330 —— 页点行取 8px（即 8px 点本身）、
  格行间距取 0（两行 96+96），root 用 `justifyContent:'space-between'` 吸收方屏余量；
  `tests/files_dialog.js` 圆屏用例断言 `格宽*2+8 === CW`、按钮 ≥72，且
  `56+8+192+72 <= CW` 保证无纵向溢出。
- 选中态：点击格 → `selected` 绑定该名称，格 `borderColor` 由 `surfaceAlt` 变 `accent`、
  背景由 `surface` 变 `surfaceAlt`（harness 断言 borderColor attr）。
- `OPEN` 点击：`openEntry` 原语义不变——目录进入、文件选中、`SD/` 切 SD 模式。
- `DEL` 点击：`removeSelected` → `askDelete` 两段式；`SD/` 不可删（保留原保护）。
- 翻页两端环回；长按 `UP` 上一页、长按 `DEL` 下一页，满足「底部大按钮也翻页」
  且不牺牲 UP/DEL 的点击语义；这是与「3 个 72px 按钮 + 2×2 ≥96px 格」
  在 466 圆屏上几何兼容的解法（四按钮 2×2 需 152px 按钮高，加 200px 格已超 330）。
- 页点是 9 点滑动窗口，`dotStart()` 跟随 `page()` 并尾页钳位（1000 项 = 250 页时
  钳位 241），与 contacts_list 写法一致。

### 改动文件与提交（全部本地，未 push）

| 提交 | 内容 |
|---|---|
| A | `feat(r386): wrist-native redesign of files` — `examples/files/app.js`（纯 ASCII 重写；含设计令牌守卫的双字母字形与页点纯图形、466 圆屏 8px 点行） |
| B | `test(r386): migrate files harnesses to wrist icon grid` — `tests/files_dialog.js`、`tests/sd_files.js`、`tests/list_virtualization.js` |
| C | `chore(r386): files metadata and playground rebuild` — `website/playground/page.js`、`website/examples.html`、playground 产物（两轮幂等） |
| D | `docs(r386): report, roadmap result and known simplifications` — 本报告 + roadmap r386 result + KNOWN-SIMPLIFICATIONS r386 段 |

中途修正（双字母字形、页点去 `onPress`、8px 点行）已在提交前并入对应 A/B/C，
最终本地历史严格为 A/B/C/D 四个 commit；全部未 push。

app 数量保持 125，未新增/删除 examples 目录；`gen_examples_gallery.py --check` 125 cards 绿。

### Harness 断言「旧 → 新」逐条说明（`tests/files_dialog.js`）

| 旧断言（改前） | 新断言 | 理由 |
|---|---|---|
| 旧 app `askDelete("demo.txt")` → `status() === 'press DEL again to delete demo.txt'`，`Fs.list('/')` 仍含该项，二次调用后消失 | **保留**（case 4，`__r386AskDelete` 入口），含首次仅布防、二次删除、列表消失 | 两段式删除是核心语义，与范式无关，原样迁移 |
| 新 app 找 `Dialog` 的 `Delete` 按钮文本并 `press(deleteText[1])` 后条目消失 | 改为断言内联状态行 `'press DEL again to delete demo.txt'` 与第二次触发后 `Deleted demo.txt` | shell import 已删，`shell.Dialog` 不复存在；内联状态行是等价确认通道 |
| `Toast` 消息 `Deleted demo.txt`（`messages` 中的 attr 0） | 改为 `textIds(s,'Deleted demo.txt').length === 1`（绑定状态 Text） | Toast 是 shell 组件；改后反馈由卡内状态行承担 |
| 1000 项滚动 ≤240 draw calls（`__r206Seed` + `draw` 消息计数） | **保留**（case 11，`__r386Seed`），固定 4 格后实测 `draw calls=0` | 帧预算不因范式切换放宽，反而更强 |

额外迁移的两个旁支守卫（非放宽断言）：

- `tests/sd_files.js`：「single shared delete Dialog」→「single shared two-stage delete flow」
  （`askDelete` 仅一份 + `pendingDelete() === name` + 确认文案 + 零 `lume.ui.shell.`）。
  理由同上：Dialog 随 shell 移除，单一删除流程不变。
- `tests/list_virtualization.js`：1000 项重建断言由 `made > 0 && made < 60` 改为
  `made >= 0 && made < 60`；实测 `made=0`。理由：固定 4 格后重建不再创建行节点，
  0 节点是比原虚拟列表上界更强的保证。

## §3 验证（原始输出）

### 3.1 `lume check`、字号红线与全量 audit

```
$ node tools/lume/lume.js check examples/files --no-emu 2>&1 | tail -3
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
```

完整一行：`[PASS] bundle 8859 bytes (15 ms)`，composition 125 / contract 0 problems。

```
$ node tests/wearable-spec-audit.js            # 首 6 行
Wearable-UI-SPEC audit: 125 apps
  primary CTA < 72px (G2 0.15D): 0 apps
  font-size levels > 3 (G1):      0 apps
  padding < 8px (G1/G2 grid):     0 apps

worst primary-CTA offenders (first 20):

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

$ node tests/wearable-spec-audit.js --json | head -6
{
 "total": 125,
 "smallCta": 0,
 "manyType": 0,
 "thinPad": 0,
 "results": [
```

files 条目实证：`"typeLevels": 3`、`"fontSizes": [20,28,44]`、`"minPad": 0`、
`thinPads: []`。

### 3.2 宿主 harness

```
$ node tests/files_dialog.js 2>&1 | tail -6
PASS files thumb zone has three 72px buttons and UP still goes to the parent
PASS files 466 round geometry keeps the 2x2 grid and 72px buttons inside the safe square
       draw calls=0
PASS files 1000-entry grid stays within the r206 frame budget (old assertion 4)
PASS files BACK closes preview or goes up, and is swallowed at root
ALL FILES CASES PASSED (13)

$ node tests/contacts_list.js >/dev/null && echo contacts_list_ok      # 确认没碰坏旁边样板
contacts_list_ok
```

### 3.3 全量 `tests/*.js` sweep 与中途失败说明

```
$ for f in tests/*.js; do node "$f" >/tmp/r386-$$.out 2>&1 || echo "FAIL $f"; done; echo DONE
DONE
```

最终三轮（提交后）均为 **harnesses=206 fails=0**。中途失败均已修复，非放宽：

1. 首轮 `list_virtualization.js`（旧断言要求 seed 后 `made>0`，固定 4 格后 `made=0`）
   与 `sd_files.js`（旧断言要求恰好一个 `shell.Dialog`）——按 §2 表格迁移后复测绿。
2. 次轮 `design_token_audit.js` / `r383_design_guard.js` 报 11 项 files 违规：
   页点加了 `onPress` → 被当作 8×8 触控目标；单字母 `P`/`D` 落在 56×56 图标盘 →
   命中 letter-icon 占位符规则。改为页点纯图形（翻页交给 swipe + UP/DEL 长按）、
   字形改双字母 ASCII 且盘放大到 64×64，复测 `AUDIT apps=125 violations=0`。
3. `speedometer` / `music_player` 的已知定时器 flake 本轮未触发；若主控轮复现，按既往
   口径 standalone 重跑绿即可。

### 3.4 CLI 单测、契约、零固件

```
$ npm test --prefix tools/lume 2>&1 | tail -6
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 21918.044741

$ node tools/lume/lume.js contract 2>&1 | tail -2
contract: 0 problem(s) across 40 namespaces (108 JS, 276 d.ts, 0 warning(s))
props-drift (r382): 51 shell component(s) checked (27 forward whole props to helpers and are skipped), 0 with declared-unread props

$ git diff --stat -- firmware/ sdkconfig*
(空输出)

$ git diff --stat -- runtime/
(空输出)
```

### 3.5 playground 幂等 + 站点新鲜度

```
$ node tools/playground/build.mjs    # 连跑两次
$ node tools/playground/build.mjs
$ git status --short --untracked-files=no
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

$ git status --short --untracked-files=no
(空输出)
```

## §4 未验项 / 取舍（deferred）

- **无真机/模拟器验收**：磁盘 ~94%，按纪律未跑 `idf.py build` 也未跑 esp32sim。
  64px 字形盘/44 号双字母、28px 目录行、20px 名称与三个 72px 按钮在 466 圆屏上的
  可读性、拇指手感、swipe/长按方向留待 board bring-up。
- **一屏可见条目上限 = 4**（2×2 格），其余条目通过 swipe 或 UP/DEL 长按逐屏获得；
  1000 项 = 250 页。这是从虚拟长列表切到腕上图标格的必然取舍，不是功能回归。
- **NEW / 预览入口位置变化**：NEW 从独立 88×48 按钮变为「长按 OPEN」；预览从独立
  VIEW 按钮变为「选中文件后 OPEN」。两个入口不再占拇指区按钮位，换取三个 72px
  大按钮与 ≥125px 的中心距；发现性靠长按与状态行，真机长按手感待验。
- **SD 状态压成单行**：`statusLabel()`/`cardInfoText()` 原先在面包屑条里堆 14+12px
  两行，现合并为单行 20px 状态文本（items / SD 状态 / 动作反馈共用），不再显示
  `SD xxMB FREE` 与目录信息同屏的细粒度细节。`sd.statvfs()` 的失败退化路径与
  `NO CARD` 文案由 `tests/sd_files.js` 继续守护。
- **swipe 方向沿用三个样板**：`e.dir === 1 || 'right'` → 上一页，其余 → 下一页；
  与 LVGL `LV_DIR_LEFT/RIGHT` 的直觉映射可能相反，为保持视觉/交互语言一致本轮不改，
  真机触控验收时再定夺。
- **旧截图未重拍**：`website/assets/shots/files.webp` 仍是改前「面包屑 + 虚拟列表」
  的 UI（gallery 按文件存在自动挂图）；本轮无模拟器/真机渲染条件，新描述配旧图已
  登记到 `docs/KNOWN-SIMPLIFICATIONS.md`。
- **测试面外溢的两处守卫迁移**：`tests/sd_files.js`、`tests/list_virtualization.js`
  虽不在「最多动」清单内，但旧断言引用已删除的 Dialog / 虚拟行节点，不改则全量
  sweep 无法 0 FAIL；两处只同步范式不变量，语义覆盖未减少（详见 §2）。
- **不推送**：r386 全部 commit 本地；推送由主控轮负责。
