# r271 / rendering backlog #4 结论落档 + harness 覆盖缺口审计补齐

基线：`origin/main cd5be2f`（2026-12-02）。worktree `/tmp/lume-r271-wt`，分支 `r271-harness-coverage`。
本轮零 firmware / runtime / prelude / `examples/*/app.js` 改动；全部证据为宿主 harness / CLI / 站点脚本，**未做真机验收**。

## 1. 基线实证（改动前）

```
$ for d in examples/*/; do n=$(basename "$d"); [ -f "tests/$n.js" ] || echo "$n"; done | wc -l
28
$ ls tests/*.js | wc -l
128
$ ls -d examples/*/ | wc -l
84
```

28 个缺口与派发单逐名一致。逐个读 `examples/<name>/app.js` 后先列全分类，再动手补 harness。

## 2. 28 个 example 分类表（先列后做）

A = 新增同名 harness（有可宿主断言的行为/渲染结构，且不重复既有覆盖）；B = 登记跳过（理由逐条）。

| # | example | 类 | 理由（一句话） |
|---|---|---|---|
| 1 | `app_manager` | **A** | 两级 UNINSTALL 确认 + `lume.apps.remove()` 成功/失败状态机 + 列表重建，宿主 apps stub 可直接断言。 |
| 2 | `async_demo` | B | `tests/async_jobs.js` 已实跑本 app 的按钮→等待→await 完成→日志/文本更新全链路。 |
| 3 | `ble_uart` | B | Nordic-UART 握手/断连语义依赖真实 BLE 链路，`tests/ble.js` 只覆盖 API 桩返回码。 |
| 4 | `calculator` | **A** | `acc/op/cur/fresh/err` 四则运算状态机（含除零错误闩锁、精度收敛、DEL/AC）完全可在宿主断言。 |
| 5 | `clock` | **A** | `digital/polar/pad2` 纯函数 + SNTP-first→HTTP 源回退/时区 kv 持久化尚未被 `tests/sntp_consumers.js` 的静态检查覆盖。 |
| 6 | `counter` | B | 布局/几何已由 `tools/emu/layout_expectations.json` 覆盖；计数与主题切换是单行 signal 写入，无分支状态机。 |
| 7 | `dashboard` | B | 三页几何已由 `tools/emu/layout_expectations.json` 覆盖；画面为遥测渲染，真实读数只能真机验收。 |
| 8 | `files` | B | `tests/files_dialog.js`（删除对话框+帧预算）、`tests/sd_files.js`（TF 回退）、layout spec 三处已覆盖。 |
| 9 | `games_2048` | B | `tests/games.js` 已断言 `moveBoard` 四向合并、计分、game over 与 hiscore KV。 |
| 10 | `games_breakout` | B | `tests/games.js` 已断言墙反弹、砖块/关卡/失败状态与 hiscore KV。 |
| 11 | `games_snake` | B | `tests/games.js` 已断言转向、进食、撞墙/撞身、IMU 阈值与 hiscore KV。 |
| 12 | `games_tetris` | B | `tests/games.js` + `tests/tetris_dirty.js` 已断言 wall kick、消行、锁定计分与脏矩形。 |
| 13 | `heart_curve` | B | 组件行为由 `tests/shell_sparkline.js` 覆盖，app 只是 signal→组件接线；布局在 layout spec 中。 |
| 14 | `image_gallery` | **A** | `tests/sd_gallery.js`/`image_mapping.js` 只做静态源码与 PNG 字节断言；sd→Fs 回退、缩略图解码路径与导航索引未实跑。 |
| 15 | `imu_poll` | B | 布局在 layout spec；1 Hz 轮询+IMU 读数是 `tests/dashboard_round.js` 同类的薄逻辑，无线传感器读数待真机。 |
| 16 | `launcher` | B | `tests/apps.js` 已实跑本 app 的 boot pin/编辑退出/home 流程；shell.Launcher 组件另有覆盖。 |
| 17 | `mario` | **A** | 平台物理、金币/砖块/踩敌/受伤/过关与脏矩形返回均为纯函数，可宿主实跑断言。 |
| 18 | `mochi` | **A** | `samplePose/blinkAt/mixColor` 等姿态数学与状态切换是确定性的，宿主可断言。 |
| 19 | `net_check` | B | headless WiFi/HTTP 验收 app，依赖真实射频与 ESP-EMU 注入配置，宿主无网络栈。 |
| 20 | `nettest_open` | B | 开放网络关联测试桩，状态文本只反映 `lume.net` 真机返回值。 |
| 21 | `power_demo` | B | 布局在 layout spec；15 s 休眠/唤醒电流只能在板上测量。 |
| 22 | `raycast` | B | `tests/raycast_game.js` 已断言三关卡连通性、碰撞、门/拾取/敌人 AI、射击与音频帧长度。 |
| 23 | `settings` | B | `tests/settings_dialog.js` + `tests/confirm_sweep.js` 已覆盖危险动作、五页导航与静态节点预算。 |
| 24 | `sparkline_demo` | **A** | 组件虽已覆盖，但本 app 的三图表接线、300 ms 定长窗口、PAUSE/RESUME 按钮状态尚未实跑断言。 |
| 25 | `speedometer` | **A** | 脏矩形双框策略、`speedClamp/speedAngle/speedPolar` 与 trip 累计/kv 持久化未有任何 harness。 |
| 26 | `svg_icon` | B | 纯静态 SVG 字节→Image 渲染，除 `icon > 0` 外无逻辑分支。 |
| 27 | `typewriter` | **A** | 分段渲染边界、光标闪烁、skip/replay 状态机与段间 setTimeout 均可宿主断言。 |
| 28 | `typewriter_min` | B | 6 行单 interval 重复字符串，无分支状态；同族完整状态机由新增 `tests/typewriter.js` 覆盖。 |

**汇总：A = 9（app_manager, calculator, clock, image_gallery, mario, mochi, sparkline_demo, speedometer, typewriter），B = 19。**
落在「A 类预计 8-15 个」区间内；没有为凑数给纯视觉/纯硬件 app 写空壳 harness。

## 3. A 类 harness 实跑结果

9 份新增 harness 均为 standalone CommonJS，读真实 `examples/*/app.js` 进 `tests/lib/prelude_runner`
（或 `vm` 纯函数区），每份 ≥4 个独立检查块 / 至少 3 条真实行为断言，没有「加载不报错」空壳：

| harness | 检查块数 | 断言对象（节选） |
|---|---:|---|
| `tests/app_manager.js` | 5 | entries→rows、一次点击仅上锁、二次点击真删除、失败码回显、HOME/BACK |
| `tests/calculator.js` | 6 | 四则运算/链式、Error 闩锁、DEL/AC、0.1+0.2→0.3、12 位封顶、18 个按钮 |
| `tests/clock.js` | 5 | polar/pad2/digital、单次重绘预算与无 NaN、三源解析、HTTP 回退/kv、SNTP 短路 |
| `tests/image_gallery.js` | 6 | Sd 优先→Fs 兜底、statvfs 格式、缩略图解码、解码失败直出 Image、双向索引环绕 |
| `tests/mario.js` | 7 | 碰撞几何、金币、顶砖、踩敌/侧撞、无敌帧/重开、过关、脏矩形 |
| `tests/mochi.js` | 5 | blinkAt、姿态差异、混色/多边形采样、状态循环与平滑、绘制管线 |
| `tests/sparkline_demo.js` | 4 | 三画布、3 系列优先级、300 ms 定长窗口、PAUSE/RESUME |
| `tests/speedometer.js` | 5 | clamp/angle/polar、针框边界、首帧/双脏矩形、trip 累计与 kv、定时器生命周期 |
| `tests/typewriter.js` | 5 | 分段边界、光标、tick 推进/skip、tap 跳过/重播、tick 无长字符串重建 |

原始逐份输出：`artifacts/r271/new-harnesses.log`（9 份全部以 `ALL ... PASSED` 结束，退出码 0）。
计数：harness 128 → **137**，example 84 不变，同名缺口 28 → **19**（全部为 B 类登记项）。

## 4. 全量验证（原始输出在 `artifacts/r271/`）

1. 全量回归 `for t in tests/*.js; do node $t || echo "FAIL $t"; done`，137 份 0 FAIL、
   1789 条 `PASS` 行：`artifacts/r271/full-regression.log`，末尾 `EXIT=0`。
   - 首次运行在全新 worktree 报 8 个 `MODULE_NOT_FOUND`（`tools/lume/node_modules/esbuild`
     未安装），按 AGENTS.md 前置 `npm ci --prefix tools/lume` 后（日志 `npm-ci.log`，EXIT=0）
     重跑即为 0 FAIL；不是本轮代码回归。
2. `npm test --prefix tools/lume` → `EXIT=0`；90 tests / 89 pass / 0 fail / 1 skipped
   （`artifacts/r271/npm-test.log`）。
3. `python3 scripts/gen_api_docs.py --check` → `EXIT=0`：
   `api.html is up to date with lume.d.ts (176 entries)`（`artifacts/r271/gen-api-docs-check.log`）。
   未动 `runtime/types`。
4. `python3 scripts/check_website.py` → `EXIT=0`：`HTML pages: 8`、`API: 176/176`、
   missing/invented/duplicates/signatures-not-found 全 none（`artifacts/r271/check-website.log`）。

改动面核对：`git diff --name-only origin/main -- firmware/ runtime/ examples/` 为空；
未跑 `idf.py build/size`（本轮无固件改动）；**未做真机验收**。

## 5. backlog #4 结论落档

- `docs/KNOWN-SIMPLIFICATIONS.md` 新增 r271 条：48 行（每缓冲 46,080 B、双缓冲 92,160 B）
  **当前明确不做**；重启门槛 = 启动时单个内部 DMA 连续块 ≥46,080 B/缓冲、整机预算
  ≈141,312 B（UI 队列 384 条：宿主 64 位实测 128 B/条，设备 32 位按字段推算约 116 B，未实测）；逐途径评估：Queue A 瘦身 **需实测**、
  LVGL 对象池缩容 **不可行**（`LV_MEM_CUSTOM 1` 无固定池）、Canvas 挪移 **不可行**（本就在
  PSRAM）、任务栈裁剪 **需实测**（水位未测）、PSRAM buffer **不可行**（r29/r180 两次否决）、
  单缓冲 **需实测**（破坏 frame atomicity）、USB RX 回退 **需实测**（仅 3 KiB）。
  单一路径最多约 43 KB，补不上 92,160 B 缺口，须多条同时兑现并重跑 r180 矩阵。
- `docs/roadmap.md:181-185` 该条目仅加一句交叉引用；`docs/phase2-roadmap.md` 散点池 3、4 划项。

## 6. 改动清单与 commit

- 新增：`tests/{app_manager,calculator,clock,image_gallery,mario,mochi,sparkline_demo,speedometer,typewriter}.js`、
  `docs/r271-report.md`、`artifacts/r271/{full-regression,new-harnesses,npm-ci,npm-test,
  gen-api-docs-check,check-website}.log`。
- 修改：`docs/KNOWN-SIMPLIFICATIONS.md`、`docs/roadmap.md`（仅 #4 交叉引用一句）、
  `docs/phase2-roadmap.md`（散点池划项）。
- 未改：`firmware/`、`runtime/`、prelude、`examples/*/app.js`。没有发现需要单独立项的 app 真 bug。
- commit 拆分（不 push）：`test(r271)` 收 9 份 harness；`docs(r271)` 收报告 + 结论落档 + 原始输出。
