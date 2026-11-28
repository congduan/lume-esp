# r238 — 新 app `examples/simon`：四色序列记忆（纯 app + test + docs，无真机验收）

Baseline: `origin/main` `2e85cd6`（2026-11-29，r237 已推送）。
Worktree: `/tmp/lume-r238-wt`，分支 `r238-simon-memory-game`（派发脚本从 origin/main 新建）。
Scope: `examples/simon/app.js` + `tests/simon.js` + 注册/守卫同步 + playground/gallery 重建产物 + docs + `artifacts/r238/`。
禁改层 `firmware/`、`runtime/`、`tools/lume/` 零 diff（`git diff origin/main -- ... | wc -c` = **0**）；未 push；未跑 `idf.py build`。

## 1. 先实测基线：简报中的「81 → 82」假设不成立

按简报「先跑一遍记录当前真值再改」，在动任何文件前采集真值（`artifacts/r238/baseline.log`）：

| 口径 | 简报假设 | **实测基线** |
|---|---|---|
| `examples/*/` 目录数 | 81 | **83** |
| `tools/playground/build.mjs` 的 `apps[]` | 81 → 82 | **74** |
| `website/playground/page.js` 目录 | 未给 | **74**（37 round + 37 square） |
| `gen_examples_gallery.py --check` | 未给 | **74 cards** |
| `playground/verify.mjs` | 未给 | **74 examples / native 466** |
| `design_token_audit.js` | 未给 | **apps=74, violations=0, accepted=163** |
| `round_corner_audit.js` | 未给 | **round_apps=37, risks=0** |

因此本轮实际级联 **74 → 75**（不是 81 → 82）、**37 → 38** round、`accepted` 数量保持 **163** 不增。
基线全量循环首次出现 8 个 FAIL，根因全部是 worktree 未安装 CLI 依赖（缺 `tools/lume/node_modules/esbuild`），`npm ci --prefix tools/lume` 后归零；这与代码无关，已在报告中留痕。

## 2. 玩法内核与取舍

### 2.1 状态机（纯逻辑，宿主可测）
`simonNew(rnd)` → `simonAdvance(s,rnd)` 追加一步并进入 `replay`；`simonTick(s)` 依次 `on`/`off` 高亮，走完 `begin` 进入 `input`；`simonTap(s,q,rnd)` 在 `input` 相位接受 0..3，全对 `clear` 后再次 `simonAdvance`（轮数 +1），错一位 `wrong` 结束并把 `reveal` 指向**正确的下一位**。`replay`/`over` 相位的 tap 一律 `ignore`，状态逐字节不变（宿主 harness 用 `JSON.stringify(state)` 断言，且经真实 prelude 手势路径在 480/466 各测一次）。序列用可注入 `rnd()` 的 Fisher–Yates 风格取模实现，固定种子可复现；非整数/越界 pad 被拒。

### 2.2 canvas 预算算式（先算再画）
- 逻辑画布：`IW*IH = 480*480 = 230,400 px`，**恰好贴满** 230,400 px 单 app 预算，无溢出。
- 原生 466（r227 shim）：`__A_SX(480)=466`、`__A_SY(480)=466` → `466*466 = 217,156 px`，比预算低 **13,244 px**。
- 选「单块全屏 canvas」而非矩形分区：四象限是同一圆环的四段扇区，分区会引入四块画布的管理与额外边界；单画布用**预计算行跨度**（`QUAD_SPANS`，360 段，每象限 90 段，eval 时解码一次，之后只重放）即可把任意象限提亮为整块重绘。
- 高亮走脏区：`dirtyRects()` 返回「上一次 reveal 的 bbox ∪ 当前 reveal 的 bbox ∪ 中心 hub」的并集；`frame.set()` 触发 `onDraw` 重放该区域，首帧全屏。颜色切换只改 `fillColor`，不改节点树。

**圆屏几何**：逻辑圆心 `(240,240)`，`R0=74`（hub 孔）、`R1=186`（pad 外缘）、十字缝半宽 `CROSS=5`。象限定义为 `{|dx|>5, |dy|>5, 74²≤dx²+dy²≤186²}` 加符号对，天然是 2×2 圆环扇区 + 中心小圆。绘制像素最大半径 `R1*466/480 = 180.57 px < 233 px`，远小于原生可见圆半径；harness 对 360 段跨度的每个角点做 `hypot(x-233,y-233) ≤ 233` 断言。HUD 文字 `SIMON` / `ROUND n BEST m` / 中心轮数 / 状态行全部完整入圆，Playwright 原生 466 截图目视无裁切（`artifacts/r238/shots/simon-native-466.png`，`#device` 466px / `transform matrix(1,0,0,1,0,0)`）。

### 2.3 音频与降级
四象限基频 `QF = [262, 330, 392, 523] Hz`（C4/E4/G4/C5，音程合理且互不相同）。`simonBuildPcm(i)` 生成 16 kHz / 16-bit / 立体声交织 PCM：`TONE_MS=220` → `floor(16000*220/1000)*4 = 14,080 B`。包络 `min(1,t/0.006)*exp(-t/0.07)`：6 ms 起音 + 70 ms 指数衰减，首样本落在起音斜坡内（harness 断言 `|first|<2000`），避免爆音。`simonPlay(i)` 先做 `typeof lume.audio !== 'undefined' && lume.audio.play` 判存，缺失时返回 `'mute'` 静默降级，play 抛错时返回 `'err'`，均不影响游戏逻辑。**宿主/harness 只能验证调用参数合法性（频率数值范围、时长有限、PCM 长度），无法验证真实听感**；包络形状属照 piano 先例的工程推断。

### 2.4 进度与难度
最长纪录走 KV，key `hisc.simon`（10 字符 ≤ 15 NVS 硬上限），仅严格更高的轮数覆盖；`clear` 与 `wrong` 两条路径都会持久化。回放间隔 `max(180, 520 - (round-1)*8) ms`，每轮缩短 8 ms、下限 180 ms；`onTicks = max(2, round(interval/30))`，下限 2 tick。对 `round=0/-5/NaN/undefined/null` 均回落到 520 ms，不除零、不为负。

### 2.5 自适应 shim
照 `examples/memory/app.js` 原样引入 r227 `__A_*` 家族（`__A_SX/SY/style/ctx/Canvas/View/Text/Button/Image`）。480 下 `__A_ADAPT=false`、所有 wrapper 逐位恒等（harness 断言 `__A_SX(0..480)` 恒等、`__A_style` 深等、9 个几何抽样 `simonCellAt` 不变）；466 下走缩放路径。示例 app 语法为保守 `var`/`function` 全局脚本，无 import/export；新增字面量 ASCII-only。

## 3. 注册与断言级联（先实证再改）

- `tools/playground/build.mjs`：`apps[]` 追加 `'simon'`（74 → 75）。
- `website/playground/page.js`：追加 7 元组 `['simon','SM','Simon','西蒙',...,'round']`；`website/playground/index.html` 追加 `<script defer src="apps/simon.js">`（否则 `LUME_APPS` 缺 bundle，首次 `verify.mjs` 实测报 `FAIL ... Missing bundle: simon`，已修后复跑全 PASS）。
- `tests/design_token_audit.js`：74 → 75、round 37 → 38、三处标签/注释同步；**accepted 列表零新增**（仍 163）。
- `tests/round_corner_audit.js`：round 37 → 38、catalog/visited 断言与注释同步；`simon` 进入 round 审计集，任意裁切风险仍直接 fail。
- `tools/playground/verify.mjs`：label/comment 74 → 75（断言本身读 `LUME_SOURCES` 动态值）。
- `python3 scripts/gen_examples_gallery.py` 与 `node tools/playground/build.mjs` 重建产物，`gen_examples_gallery.py --check` PASS。

## 4. 验证原始输出索引

| # | 检查 | 原始结果（详见 artifacts） | Artifact |
|---|---|---|---|
| 1 | `node tests/simon.js` | 8 行 PASS + `ALL tests/simon.js PASS`，`SIMON_EXIT=0` | `artifacts/r238/01-simon-harness.log` |
| 2 | 全量 `for t in tests/*.js; do node "$t" ...; done` | `TESTLOOP_DONE`，**0 FAIL** | `artifacts/r238/02-all-tests.log` |
| 3 | `npm test --prefix tools/lume` | `# tests 87 / # pass 86 / # fail 0 / # skipped 1`，`NPM_EXIT=0` | `artifacts/r238/03-npm-test.log` |
| 4 | `NODE_PATH=... node tools/playground/verify.mjs` | `PASS all 75 examples load at native 466 without runtime errors`，`VERIFY_EXIT=0` | `artifacts/r238/04-playground-verify.log` |
| 5 | `node tools/playground/build.mjs` | `PASS bundle simon 7971 bytes` / `75 apps`，`BUILD_EXIT=0` | `artifacts/r238/05-playground-build.log` |
| 6 | `python3 scripts/check_website.py` | missing / invented / duplicates / signatures not found 均 **none**，`WEBSITE_EXIT=0` | `artifacts/r238/06-check-website.log` |
| 7 | `python3 scripts/gen_examples_gallery.py --check` | `75 cards`，`GALLERY_EXIT=0` | `artifacts/r238/07-gallery-check.log` |
| 8 | `node tools/lume/lume.js check examples/simon --no-emu` | `RESULT: PASS (4 steps, 0 failed; exit 0)` | `artifacts/r238/08-lume-check.log` |
| 9 | `node tests/round_corner_audit.js` | `AUDIT round_apps=38 risks=0 watchface=0`，`ROUND_EXIT=0` | `artifacts/r238/09-round-audit.log` |
| 10 | `node tests/design_token_audit.js` | `AUDIT apps=75 violations=0 (round=0 square=0) accepted=163 (round=59 square=104)`，`TOKEN_EXIT=0` | `artifacts/r238/10-design-token.log` |
| 11 | 禁改层 diff + ASCII | forbidden diff `wc -c = 0`；新增行非 ASCII **0** | `artifacts/r238/11-diff-ascii.log`、`12-ascii-real.log` |
| 12 | Playwright native 466 截图 | `NATIVE466_PROBE {"width":"466px","height":"466px","transform":"matrix(1, 0, 0, 1, 0, 0)","nodes":6}`、`PAGE_ERRORS []` | `artifacts/r238/13-screenshot.log`、`shots/simon-native-466.png` |

关键原始行：

```
PASS simon deterministic sequence + per-round +1
PASS simon clear advances / wrong ends + reveals correct pad
PASS simon negative: replay input suppressed + range guards
PASS simon KV best: 10-char key, read / write / record update
PASS simon speed ramp: monotonic with finite 180ms / 2-tick floor
PASS simon audio: 4 legal pitches, finite PCM, no-audio + error degrade
PASS simon budget: 230400 logical / 217156 native, spans in circle, 480 shim no-op
PASS simon prelude_runner: eval + replay gesture suppression at 480 / 466
ALL tests/simon.js PASS
```

```
AUDIT round_apps=38 risks=0 watchface=0
AUDIT apps=75 violations=0 (round=0 square=0) accepted=163 (round=59 square=104)
PASS all 75 examples load at native 466 without runtime errors
```

ASCII 纪律：因新文件未跟踪，`git diff origin/main -- ...` 不会显示新增行，改用 `git diff --no-index /dev/null <file>` 与直接扫描双向核对，两者均为空（见 `artifacts/r238/12-ascii-real.log`）。

## 5. 未验收项 / 简化

见 `docs/KNOWN-SIMPLIFICATIONS.md` 的 r238 节。要点：音频为 DEMO 级短音合成，宿主无真音频；无真机验收；不发 commit 以外的外部写操作；未 push。
