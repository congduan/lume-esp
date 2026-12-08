# r388 — `wordle` 腕上原生重设计（纯 app 层，零固件/零 runtime 改动）

## §1 背景与基线实证

- `docs/r384-paradigm-disposition.md` 把 `examples/wordle` 列为 **REDESIGN / P1**（第五项，
  前四项 app_manager r384 / contacts_list r385 / files r386 / inbox_swipe r387 已落地）：
  > wordle | qwerty（5x6 QWERTY） | REDESIGN | 猜词是真实游戏任务，480 上 QWERTY 必小键，需换大键/滚轮输入。
- 改前为 r149/r153/r165 的实现：`import '../../runtime/shell.js'`，29 键 QWERTY
  （`keySize:44`、`keyHeight:48`、4 行、`x:16 y:240`，app.js:366-402），392x148 canvas 画
  5x6 判定网格，HUD 14px，常驻 72x48 NEW 按钮。腕上问题：四行 QWERTY 是手机输入法移植，
  44px 键在 466 圆屏边缘拇指命中面过小；猜词任务真正需要「大字母轮 + 少量大按钮」。
- 开工前先实证样板零 shell 依赖、swipe 签名与 `__lumeScreen` 几何：

```
$ grep -n "shell\." examples/contacts_list/app.js examples/inbox_swipe/app.js examples/files/app.js
examples/inbox_swipe/app.js:3: *  Replaces the r326 phone-style shell.SwipeRow inside a virtualised List

$ grep -n "lume.gesture.on(.*swipe" examples/contacts_list/app.js
192:lume.gesture.on(root, 'swipe', function (e) {

$ grep -n "__lumeScreen\|lume.theme.set" examples/files/app.js examples/contacts_list/app.js
examples/files/app.js:18:var __SW = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.w > 0) ? __lumeScreen.w : 480;
examples/files/app.js:19:var __SH = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.h > 0) ? __lumeScreen.h : 480;
examples/files/app.js:20:var __ROUND = (typeof __lumeScreen === 'object' && __lumeScreen && __lumeScreen.shape === 'round') ||
examples/files/app.js:34:lume.theme.set({
examples/contacts_list/app.js:18:var __SW = ...
examples/contacts_list/app.js:19:var __SH = ...
examples/contacts_list/app.js:20:var __ROUND = ...
examples/contacts_list/app.js:30:lume.theme.set({
```

  唯一 shell 命中是 inbox_swipe 头注释里对旧 r326 实现的说明，三个样板均无 live shell 依赖。
  动手前在样板与 `prelude.js` 中 grep 确认 `View`/`Text`/`Button`/`signal`/`effect`/
  `lume.gesture.on`/`lume.theme.set`/`__lumeScreen`/`__lume_dispatchGesture` 的签名；
  抄 contacts_list 原文 `PAD = __ROUND ? Math.round((__SW - __SW / Math.SQRT2) / 2) : 44`、
  `CW = __SW - PAD*2`；抄 swipe 原文 `e.dir === 1 || e.dir === 'right'` → 上一页，其余 → 下一页；
  长按用 `gesture.on(btn,'longpress')`，harness 用 `gesture(id,0/1/2,...)` 驱动 DOWN/MOVE/UP。

- **基线实证**：开工前 `git fetch origin` 后
  `HEAD == origin/main == f81b399934d33a0503e863191ed4e9eda4ef970e`，工作树
  `git status --short --untracked-files=no` 为空，分支 `main`。直接在 main 上工作、只本地 commit 不 push。
- 纪律：零固件/零 runtime/零 vendored；本机磁盘 ~94%（~3.2G 余量），**未跑 `idf.py build`，未跑 esp32sim**。
  验收 = 宿主 harness + `--no-emu` + audit/回归脚本。未开并行引擎/子代理。

### 字母轮 vs 大键格：几何实算（决定范式）

```
$ node -e '...'
ROUND safe square: PAD=68 CW=330 y=[68,398]
26-key >=72px grid: colsMax=floor(330/72)=4, rows=7, height=504px > safe 330 -> IMPOSSIBLE
Wheel design round: grid=88x106 hud=24 status=24 card=96 buttons=72 total=322 <= 330
4-button width round: floor((330-24)/4)=76 >=48
SQUARE safe: PAD=44 CW=392 grid=138x166 total=382 <= 392
4-button width square: floor((392-24)/4)=92
```

- **否决**「A-Z 三行大键格 26 键、每键 ≥72×72」：466 圆屏内切安全方形只有 330px；
  `floor(330/72)=4` 列 → 需 7 行 → 504px 高，超出 330px 安全高度 174px。即使 edge-to-edge
  用满 480px，`floor(480/72)=6` 列也需 5 行 = 360px，且键会压在圆屏切角外。
- **采用**字母轮：一屏一张 96px 大卡（44px 字形 + `A / 26` + 28px verdict 行），
  5x6 判定网格缩为 88x106（round）/138x166（square）canvas，HUD 48px，底部四个 72px 按钮。
  圆屏总高 322 ≤ 330，方屏 382 ≤ 392，全部落在 safe square 内。
- 按钮宽度从样板 `floor((CW-16)/3)` 改为 `floor((CW-24)/4)`：四个按钮沿用样板 8px gap，
  3 按钮公式在 330px 内容宽下会得到 4×125+3×8=524px 溢出；实算见上，76/92px 均 ≥48px 触控下限。
- 26 键 ≥72px 不可能 ⇒ 不保留 29 键 44px QWERTY（旧范式被实证否决，而非单纯缩小）。

## §2 重设计前后对照

| | 改前（r149 QWERTY） | 改后（r388 字母轮） |
|---|---|---|
| 输入范式 | `lume.ui.shell.Keyboard` 29 键 QWERTY（26 字母 + SPACE/BKSP/ENTER），44x48 键，4 行，y=240 | 一屏一张大字母卡（44px 字形）+ `A / 26` 位置 + verdict 行；swipe / 卡片左右半区 tap / PREV 按钮翻轮，A↔Z wrap |
| 动作入口 | 键帽 SPACE/BKSP/ENTER + 独立 72x48 NEW | 四个 72px 拇指按钮 **PREV / ADD / BKSP / ENTER**；长按 ADD=BKSP，长按 ENTER=NEW |
| 判定网格 | 392x148 canvas，CELL=22，网格放在 y=86，键盘在 y=240 | 88x106（round）/138x166（square）canvas，CELL=16/26，网格整体上移至 HUD 下方；**wdJudge/wdSubmit 两遍重复字母规则逐字保留** |
| 反馈呈现 | G/Y/X → `hit/present/miss` 染 26 个键帽 | 复用 `refreshKeyStates` + `wdLetterMarks`（G>Y>X），把当前字母最高 verdict 染到**字母轮大卡**背景与 28px verdict 行；修掉 r153 遗留的大写查小写 map 失配 |
| HUD / 状态 | 14px 双行 HUD + 14px NEW；note 文案 14px | 20px HUD + 20px 状态行；`SLOT n/5 = X` / `SLOT FULL - TAP ENTER` / `NEED 5 LETTERS` / `NOT IN WORD LIST` / `ALREADY TRIED` / `SOLVED - TAP NEW` / `GAME OVER - TAP NEW` 全部沿用旧文案 |
| 字号声明 | app 自身仅 `[14]`（键盘字号在 shell.js） | **`[20,28,44]`**（audit `typeLevels=3`）；字形 5x7 run-length spans 不占字号层级 |
| padding 网格 | `padding: 0` | 字面 `padding` 为 0 或 `PAD` 变量，`thinPads=[]` |
| 依赖 | `import runtime/shell.js` | **零 shell import**；`typeof lume.ui === 'undefined'` 由 harness 实证 |
| bundle（`lume check --no-emu`） | **215126 B**（用 `git show HEAD:...` 同 CLI 实测） | **12680 B** |
| handle | `wdGetGame/wdNewRound/wdKb/wdCanvas/wdKeyStates` | `wdGetGame/wdNewRound/wdCanvas/wdKeyStates` + `wordleWheel`（root/card/wheel/actions/verdict） |
| 数据/持久化 | 300 词、UTC 每日词、`hisc.wordle`/`wordle.cur`/`wr.day` | **逐字保留**，无改动 |
| 代码量 | 416 行 | 约 500 行（数据/判定原样，输入层重写） |

### 字号与几何

- 字号 3 级：`44` = 当前字母大字形；`28` = verdict 行；`20` = HUD / 状态 / 位置 / 四个按钮。
  满足 WEARABLE-UI-SPEC §0：`typeLevels = 3 <= 3`、最小 20 ≥ 12、字面 `padding` 均为 0、`thinPads=[]`。
- 圆屏：`PAD=68/CW=330`，canvas `88x106`，四按钮宽 76，布局合计 `48+106+96+72=322 ≤ 330`。
- 方屏：`PAD=44/CW=392`，canvas `138x166`，四按钮宽 92，合计 `48+166+96+72=382 ≤ 392`。
- root 用 `justifyContent:'space-between'` 吸收余量；canvas 为唯一绘制节点，脏矩形始终在画布内。
- 主题沿用旧主题色（`#0D1420/#16202E/#1F2C3D/#9EB3C6/#117B69/#FF6B79/#40D8B0`），
  格子/卡片三态色沿用 `#166B3E/#8A6A12/#30343E` 与亮边 `#4FE08A/#F2CE45/#6E7585`，对比度未做真机核验。

### 改动文件与提交（全部本地，未 push）

| 提交 | 内容 |
|---|---|
| A `feat(r388)` | `examples/wordle/app.js`（纯 ASCII 重写输入层） |
| B `test(r388)` | `tests/wordle.js`（Part 1 逻辑保留 + Part 2 十例新范式 + Part 3 静态/变异守卫） |
| C `test(r388)` | `tests/design_token_audit.js`（移除 wordle QWERTY 豁免）+ `tests/fixtures/design_token_accepted_baseline.json`（重生成）+ `website/playground/page.js` 元数据 + 重生成 `website/examples.html` 与 playground 产物（两轮幂等） |
| D `docs(r388)` | 本报告 + roadmap r388 result + KNOWN-SIMPLIFICATIONS r388 段 + r384 处置表行备注 |

app 计数保持 125；`gen_examples_gallery.py --check` 125 cards、`check_website.py` 三项 none、
`gen_api_docs.py --check` 均绿。**未推送**：`origin/main` 仍为 `f81b3999`。

## §3 harness 迁移逐条旧→新断言映射（`tests/wordle.js`）

| 旧断言 | 新断言 | 理由 |
|---|---|---|
| Part 1 全部 15 例（判定/重复字母/streak/词典 hygiene/字形/NVS/每日词） | **逐字保留** | 核心游戏语义不变；仅 #13 几何断言随 canvas 改动更新，并新增 #16 wheel wrap 纯函数例 |
| #13 `canvas 58016/230400px`、`CANVAS_Y+CANVAS_H<=240`、`240+4*48<=480` | `canvas 22908/230400px`（方屏 138x166）、`CANVAS_Y+CANVAS_H<=480`；圆屏几何改在 Part 2 实测 `68+48+106+96+72<=398` | QWERTY 已删除，「给键盘让位」的断言失效；改为「网格在安全方形内」的更强断言 |
| `probe()` 前置 `shell.js` | `probe()` 只跑 app 源码；断言 `typeof lume.ui === 'undefined'` | 零 shell import 的新契约 |
| 按 `shell.Keyboard` 节点树找 4 行 29 键、labels == QWERTY+SPACEBKSPENTER | 找四个 72px Button，labels == PREV/ADD/BKSP/ENTER；圆屏 `BTN_W=76` | 输入控件被字母轮替代 |
| `pressKey('Q'/'W')` → state；SPACE 忽略；BKSP/ENTER 回调 | 按 ADD 填槽、满 5 给 `SLOT FULL`；BKSP 按钮 + 长按 ADD 两条删除路径；ENTER 走 wdSubmit 全部分支 | 等价语义，驱动方式改为真按钮/长按 |
| 无 wheel 覆盖 | PREV 点击/wrap、swipe 双向、卡片左右半区 tap、Z→A wrap 共 1 例 | 新范式主交互 |
| 键盘上方 26 字母自绘状态条亮边进 draw stream | 删除该断言；新增 `wdLetterMarks → hit/present/miss → 字母卡 ATTR_BG_COLOR`，断言 `0x8A6A12`(Y) 被 `0x166B3E`(G) 覆盖 | 反馈从键帽/状态条迁移到大卡；G>Y>X 优先级不变 |
| `shell.dispose(wdKb)` 33 节点 | 删除（无 shell 节点）；改为 `wdNewRound` handle 清空断言 | 生命周期对象不存在 |
| 静态 `shell.Keyboard = Keyboard;` 注册 + mutation | 静态「零 shell import / lume.ui.shell usage」+ mutation（重新注入 import 必须 FAIL） | wordle 不再是 Keyboard 消费者 |
| 静态 `keySize:44, gap:0, x:16, y:240` + mutation | 静态 `BTN_W = floor((CW-24)/4)` 与 4×72px + mutation（改回 3 按钮公式必须 FAIL） | 几何契约迁移 |
| r165 五条静态/mutation、ASCII、playground 字节同一、manifest、零固件 diff | **逐字保留** | 数据/纪律契约不变 |

Part 2 十例：首屏几何与零 shell、ADD 填槽/满槽、BKSP 双路径、wheel wrap 四入口、网格着色、
胜负文案、NEW 重置（长按 + handle）、keyStates 染色 G>Y>X、~60s smoke、r165 live 每日词。
`app.gesture`/`app.tap`/`app.drag` 基建保留（probe 注入），`shell.Keyboard` 专属 helper 已删。

```
$ node tests/wordle.js | head -30
PASS wordle UI strings ASCII-only (r64)
PASS wordle dictionary 300 unique five-letter ASCII words, all self-green
PASS wordle 26 five-by-seven glyphs decoded to valid spans
PASS wordle verdict green/yellow/grey, inputs immutable
PASS wordle repeated letters: two-pass count, no over-awarding
PASS wordle new game defaults + KV load + event
PASS wordle letter input: lowercase, full/space/ignore guards, backspace
PASS wordle submit guards: short / non-dictionary / duplicate
PASS wordle win: verdict all green, streak + best persisted
PASS wordle loss: 6 tries, streak reset, board fully locked
PASS wordle streak transitions: best is the longest run
PASS wordle letter marks: highest feedback priority G > Y > X
PASS wordle KV keys <= 15 chars, storage failures non-fatal
PASS wordle canvas budget 22908/230400 px, grid in bounds
PASS wordle r165 wdDayIndex + deterministic daily pick (no random path)
PASS wordle r165 streak gap: 2+ days since last win breaks the run
PASS wordle wheel wraps A<->Z in both directions
PASS wordle prelude boot: grid + letter card + 4x72px buttons (no shell)
PASS wordle ADD fills slots, sixth press reports SLOT FULL
PASS wordle BKSP deletes: dedicated button + long-press ADD
PASS wordle wheel wraps via PREV, swipe and card tap
PASS wordle feedback colors reach the grid draw stream
PASS wordle win and loss show SOLVED / GAME OVER status lines
PASS wordle NEW resets grid, slot and wheel
PASS wordle letter card shows highest verdict: G > Y > X
PASS wordle ~60 s smoke (adds=84, bksp=19, wheels=17, submits=39, restarts=14, draws=19573, paints=113)
PASS wordle ~60 s smoke: bounded state, draws and invalidates in canvas
PASS wordle r165 live: same clock same word, +1 day new word, DAY #N in HUD
PASS wordle static: zero shell import / lume.ui.shell usage
PASS wordle static: wheel actions forward to wdKey / wdBackspace / wdSubmit
```

```
$ node tests/wordle.js | tail -3
PASS wordle mutation: HUD drops the DAY #N label -> FAIL as expected
ALL WORDLE HARNESS CASES PASSED
exit=0
```

计数：27 个 `check()` + 16 静态守卫 + 16 mutation 反例 = **59 个断言 / 60 行 PASS**
（含 1 行 smoke 明细），其中 Part 2 新范式 **10 例**。

### 旁支引用迁移（C 提交）

- `tests/design_token_audit.js`：删掉两条 `app:'wordle'` 的 QWERTY `letter-icon`/`touch-target`
  豁免（旧理由「10x48=480 / keySize=44」已不存在），保留 `keyboard_demo` 的两条真实豁免；
  同步删掉注释里的 wordle 几何。重生成 `tests/fixtures/design_token_accepted_baseline.json`：
  129 accepted / 7 rules，`--check` 输出 `matches committed baseline (7 rule(s))`。
- `website/playground/page.js`：wordle 描述 `on-screen keyboard` / `屏幕键盘猜词` →
  `wrist letter wheel` / `腕上字母轮猜词`；重生成 `website/playground/apps/wordle.js`、
  `sources/wordle.js`、`sources.js` 与 `website/examples.html`，两轮 build 幂等。
- `tests/keyboard_states.js:75` 仅用「Wordle verdicts」描述 shell 通用三态染色表（API 仍存在，
  别的 app 仍可用），不是 wordle 消费者，**保持原样不改断言**。
- `tools/playground/build.mjs` manifest 已含 wordle，app 计数 125 不变，未改。

## §4 验证原始输出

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

$ node tests/wearable-spec-audit.js --check; echo "exit=$?"
...
PASS wearable-spec-audit: 0 violations across 125 apps
exit=0

$ node tools/lume/lume.js check examples/wordle --no-emu 2>&1 | tail -3
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
# bundle 行：[PASS] bundle   12680 bytes (16 ms)

$ node tests/wordle.js; echo "exit=$?"
ALL WORDLE HARNESS CASES PASSED
exit=0

$ npm test --prefix tools/lume 2>&1 | tail -6
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 22964.218171

$ node tools/lume/lume.js contract 2>&1 | tail -2
contract: 0 problem(s) across 40 namespaces (108 JS, 276 d.ts, 0 warning(s))
props-drift (r382): 51 shell component(s) checked (27 forward whole props to helpers and are skipped), 0 with declared-unread props

$ node tests/design_token_audit.js 2>&1 | tail -3
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=125 violations=0 (round=0 square=0) accepted=129 (round=59 square=70)

$ node tests/design_token_audit.js --check 2>&1 | tail -2
PASS design-token-audit --check: 0 unaccepted violations across 125 apps (accepted=129)
     exemption baseline: matches committed baseline (7 rule(s))

$ python3 scripts/gen_examples_gallery.py --check
examples.html gallery up to date (125 cards)

$ python3 scripts/check_website.py | tail -5
API: 244 catalog entries, 244 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (244 entries)

$ node tools/playground/build.mjs >/dev/null && node tools/playground/build.mjs >/dev/null && git status --short --untracked-files=no
 M examples/wordle/app.js
 M tests/design_token_audit.js
 M tests/fixtures/design_token_accepted_baseline.json
 M tests/wordle.js
 M website/examples.html
 M website/playground/apps/wordle.js
 M website/playground/page.js
 M website/playground/sources.js
 M website/playground/sources/wordle.js
# 两轮 build 产物字节一致（第二次无新增变化），以上为提交前工作树

$ git diff --stat -- firmware/ sdkconfig* runtime/
# (empty)

$ for f in tests/*.js; do node "$f" >/tmp/r388-$$.out 2>&1 || echo "FAIL $f"; done; echo DONE
# 提交前：FAIL tests/r381_docs_freshness.js / FAIL tests/r383_design_guard.js / DONE
# 两条均为 clean-tree 守卫（r381 见未提交的 website/examples.html；r383 见未提交的 8 个文件），
# 与本轮功能无关；提交 D 后重跑最终 sweep：0 FAIL / DONE（见下方附录）。
```

### 附录：提交后最终 sweep（raw）

```
$ for f in tests/*.js; do node "$f" >/tmp/r388-final-$$.out 2>&1 || echo "FAIL $f"; done; echo DONE
DONE
# 0 FAIL（提交 A/B/C/D 之后、工作树 git status 干净）

$ node tests/r381_docs_freshness.js 2>&1 | tail -2
PASS r381_docs_freshness no residual drift after restore (git status clean on tracked docs)
r381_docs_freshness: 7/7 PASS

$ node tests/r383_design_guard.js 2>&1 | tail -3
PASS tree has no unintended drift after all injections

9/9 PASS

$ git diff --stat -- firmware/ sdkconfig* runtime/
# (empty)

$ git log --oneline -4   # 四个本地 commit 主题见 §2 表格；origin/main 仍为 f81b3999，未 push
```

## §5 未验项 / 取舍登记

- **无真机 / 无模拟器验收**：未跑 `idf.py build`、未跑 esp32sim（磁盘 ~94%，~3.2G 余量）。
  44px 字母字形在 CO5300 466 圆屏的可读性、88x106 网格里 5x7 字形放大 2 倍后的清晰度、
  72px 按钮与长按 ENTER/ADD 的手感、swipe 方向与误触率全部未实测。板级验收 deferred，
  **不声称真机验证**。
- **字母轮输入速度 vs QWERTY**：每个字母需「翻轮 + ADD」两步（连续同字母可连按 ADD），
  相比熟悉 QWERTY 的盲打更慢；换来的是拇指区无小键、26 字母 wrap 一屏可见可扫。未做用户测试。
- **NEW 交互变更**：从常驻 72x48 NEW 按钮改为长按 ENTER（另可用 `wdNewRound` handle）；
  失败结算文案仍提示 `TAP NEW`，发现性与长按手感待接板验证。
- **BKSP 双路径**：四个 72px 按钮里保留专用 BKSP，同时长按 ADD 也删除；状态行只在下列情形给出提示：
  `SLOT FULL - TAP ENTER` / `SLOT EMPTY` / 胜负文案。长按 ADD 的默认提示依赖按钮区旁的大卡，
  真机长按是否被系统手势吞掉未验证。
- **网格字号**：canvas 内 5x7 字形不占 `fontSize` 层级（audit 计 3 级），
  它是位图放大而非 `Text` 节点，真机抗锯齿/观感需截图确认。
- **swipe 方向**沿用三个腕上样板 `e.dir === 1 || 'right'` → 上一字母，其余 → 下一字母；
  与 LVGL `LV_DIR_LEFT/RIGHT` 直觉可能相反，为保持交互语言一致本轮不改。
- **旧截图未重拍**：`website/assets/shots/wordle.webp` 仍是改前 QWERTY 截图（gallery 按文件存在
  自动挂图）；本轮无渲染条件，新描述配旧图是已知展示层不一致，待接板重拍。
- **milestone checkbox 未改**；`docs/roadmap.md` 只追加 r388 result。
