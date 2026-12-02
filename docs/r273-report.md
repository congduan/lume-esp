# r273 — playground 新 app 补位：流体粒子 SPH 正式版

## 结论

`examples/fluid_sph/` 已落地为正式 playground app：真正的 2D SPH 求解（poly6/spiky 核 +
双密度松弛 + 粘滞冲量 + 容器碰撞），纯 JS / 保守 `var`/`function` 语法，只使用现有 app
已用过的 Canvas 与 `lume.*` API。浏览器 playground、host simulator 与真固件 emu 三条路径
均渲染出粒子，全量门禁绿。**未做真机验收**（触摸手感、功耗、帧率等仍按 AGENTS.md 划归接板）。

基线 `origin/main 455cb5b`（开工前 `git fetch` 确认无新 commit）。实施期间另一路 r281
并发提交并 push，本地 HEAD 前移到 `0ac1438`；`git diff 455cb5b..origin/main --name-only`
与本轮改动文件零重叠，rebase 需求为零。

## 实现要点

- **求解器**：Clavet 式 double density relaxation。spiky `q^2` 得密度、poly6 `q^3` 得
  near-density（`q = 1 - r / h`，核归一化到峰值 1，质量并入刚度），压力
  `K*(rho-rho0)` + 近压力 `KNear*rhoNear` 产生对称位置松弛；线性 + 二次粘滞冲量只作用于
  接近中的粒子对；半隐式积分后用 restitution 做四壁约束。
- **参数**：`N=120`，`h=26 px`，网格 `19x19`（cell = h），`K=60`，`KNear=120`，
  `rho0=10`，`sigma=0.06`，`beta=0.12`，`dt=0.05 s`（20 Hz / `setInterval 50ms`）。
  重力：有 IMU 时用 `lume.imu.read()` 的 m/s²  lateral 分量 + 固定下偏置；无 IMU 时
  慢速旋转的 demo 向量；swipe 锁定重力方向，pan 搅动，tap 径向扰动，MODE 切换
  AUTO/GESTURE。
- **渲染**：一个 union dirty rect 用 `fillRect` 清屏，随后每粒子一次 `fillCircle(r=3)`；
  无 retained sprite、无额外 canvas。HUD 与按钮全部 ASCII，中文只出现在
  `website/playground/page.js` 的 en/cn 显示元数据里。
- **边界**：未改 `firmware/`、`runtime/`、prelude、`types`。Canvas 已绑定所需原语，
  无需降级（也没有新增绑定需求）。

## 粒子数 / 帧耗时取舍

| 项 | 数字 | 出处 |
|---|---|---|
| 正式粒子数 | 120（h=26，19x19 网格） | `examples/fluid_sph/app.js` |
| Node spike 稳态 | 300 tick / 522 ms wall = 1.74 ms/tick（含启动），独立计时稳态约 1.4 ms/tick | `artifacts/r273/` 记录，spike 脚本 `/tmp/sph_spike3.js` |
| 浏览器 simulator 首窗 | `js_avg_ms=6.84 js_max_ms=33`（含首帧/预热） | `artifacts/r273/simulator-shot.txt` |
| 浏览器 simulator 稳态 | `2.88/8` → `2.28/4` ms（avg/max，每 25 tick 一窗） | 同上 |
| emu | 8 s emu 窗口内只跑到 T=16，未凑满 25 tick 的 perf 窗口，无 `SPH PERF` 行；eval 与截图正常 | `artifacts/check/fluid_sph/serial.log` |

先做数值 spike 再定参数：初版压力式（K=100..1000）在 120 粒子下持续撞速度上限、密度
飙到 70+，弃用；改用双密度松弛后，120 / 160 / 200 粒子在 300 tick 内均保持有限值且
最大速度回落到 30–40 px/s。虽然 160/200 在 Node 下也稳，但每帧要为每个粒子发一次
`fillCircle`，20 Hz tick 叠加绘制成本，按「先小规模跑通」的纪律保留 120，未上调。

## 验证（原始输出在 `artifacts/r273/`）

| 命令 | 结果 | 日志 |
|---|---|---|
| `node tools/lume/lume.js check examples/fluid_sph` | PASS：`bundle 9154 bytes`、`eval 2x app eval ok`、`layout` skipped（无 expectations）、`perf` skipped（无 profile），exit 0 | `check-emu.txt` |
| `node tools/simulator/sim.js examples/fluid_sph/app.js` + Playwright 截图 | PASS：`480x480` canvas，`distinctColors=19`；截图 `simulator-fluid-sph.png` 可见青色粒子 | `simulator-shot.txt`、`simulator-probe.json` |
| `NODE_PATH=... node tools/playground/verify.mjs` | 全 PASS，含新增的 `fluid_sph loads from the editor source picker and renders canvas particles`；80 apps 在 480 与 466 两轮全载 | `playground-verify.txt` |
| `node tools/playground/build.mjs` | PASS：`PASS esbuild-wasm assets and 80 editable sources` / `PASS prelude 69271 bytes; 80 apps` | `playground-build.txt` |
| `for t in tests/*.js; do node $t ...; done` | 0 FAIL | `tests-regression.txt` |
| `python3 scripts/gen_api_docs.py --check` / `scripts/check_website.py` / `scripts/gen_examples_gallery.py --check` | 全绿：API 176 entries、gallery 80 cards、8 页链接检查 | `website-checks.txt` |

emu 截图 `artifacts/check/fluid_sph/tft.png`：T=16 时两团粒子在屏中央，HUD 为
`AUTO IMU N=120`；host simulator 截图 T=76 时粒子被旋转 demo 重力推到右侧与底部，
说明重力输入路径生效。

**构建环境注记**：本地 `firmware/build/lume.bin` 在基线时缺失。`idf.py build` 两次都在
10 分钟前台上限处被杀在 `quickjs.c` 的 `-O2` 编译（make 随即删除半成品 .obj）。按
`docs/build.md` / 既往经验，先在隔离步骤里把该 .obj 以 `-O1` 编出，再 `idf.py build`
链接成功。曾试 `-O0`，可快速编出但触发 `lume-js` task 栈溢出，已弃用并重建为 `-O1`。
全过程**没有改任何 firmware 源文件**；`git status --short firmware/` 为空。该优化级别只
影响本地 emu 用的镜像，不进入提交。

## 注册级联

- `tools/playground/build.mjs` apps 数组 79 → **80**（追加 `fluid_sph`）。
- `website/playground/page.js` examples 元数据补 7 元组（`square`，icon `FS`，中英标题/描述）；
  `website/playground/index.html` 补 bundle script tag。
- `tests/design_token_audit.js`：catalog 79 → 80（39 round + **41** square），audit 数 80。
- `tests/ws_echo.js`：manifest 断言与日志 79 → 80。
- `tools/playground/verify.mjs`：新增新 app 的 editor 加载 + canvas 断言；把带旧数字
  「79」的 check 名改为不写死数字。
- 生成物：`node tools/playground/build.mjs` 重建 `website/playground/{sources.js,apps/fluid_sph.js,sources/fluid_sph.js}`；
  `python3 scripts/gen_examples_gallery.py` 重建 `website/examples.html` 80 张卡。
- `tests/` 的 `R166_ALLOWED` 守卫只检查 `firmware/`、`runtime/`、`tools/lume/`，本轮
  均未触碰，无需也不应补条目；`tests/examples_gallery.js` 的计数是从 manifest 动态读取的，
  已随 80 自动对齐。

简报里写的「66 → N」与当前代码不符：基线 `build.mjs`、`page.js`、`design_token_audit.js`
和 `ws_echo.js` 一致记录的是 **79**，故实际级联为 **79 → 80**。

## 改动面

`examples/fluid_sph/`（新增）、`tools/playground/`、`website/playground/`、`website/examples.html`、
`tests/design_token_audit.js`、`tests/ws_echo.js`、`docs/r273-report.md`、`artifacts/r273/`。
未动 firmware / runtime / prelude / types。
