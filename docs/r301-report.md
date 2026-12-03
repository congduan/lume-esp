# r301 战报：r299 Tier 3 总线竞争补测 + r300 P1 mobile_motion 原生动画迁移

> 基线：`origin/main` `ea9316f`（2026-12-04），直接主仓 main 工作。开工 `git fetch origin` 后 **`origin/main` 前进到 `81d1b2d`**（`chore(fw-sync): publish latest firmware trio for browser esp32sim`），只改 `website/wasm/fw/{bootloader.bin,lume.bin,lume.json}`，与本节改动面无交叠；按实施岗边界未 rebase/merge，留主控统一收口。git 身份 repo 级 `congduan` 已配。全程无 429。全部为主机/esp32sim 证据，**未上真机**。

## 任务 A（主）：r299 Tier 3 `--memory-contention` 补测

### A1 基线口径先实证（未拍脑袋造基线）

- 关 ring 的旋钮实证在固件侧：`CONFIG_LUME_RENDER_SRAM_STRIPE_LINES`（`firmware/components/lume-render/Kconfig:22`，`range 0 24 default 20`），编译门槛 `#if CONFIG_LUME_RENDER_SRAM_STRIPE_LINES > 0`（`firmware/components/lume-ui-bridge/lume_render_output.c:666`）。
- 基线镜像：`artifacts/r299/tier3-contention/sdkconfig.baseline` 从在役 `firmware/sdkconfig` 复制并把该值 20→0，独立 build 目录 `firmware/build-r301-baseline` 重建（`build-baseline.txt`，`MAKEFLAGS=-j2` 续跑）。**未改任何固件源码**；`git diff -- firmware/ runtime/` 为空。
- 日志实证：基线 12/12 run **无** `SRAM raster stripe ring=` 行；现行 12/12 run 打印 `SRAM raster stripe ring=20 lines (19200 B internal)`。
- QSPI window merge 在渲染器源码中无条件启用（`lume_render.c` / `lume_render.h`，无对应 Kconfig），两组配置都带，故本对比**隔离 SRAM ring 本身**，不是整包 r299 commit 回滚。

### A2 六 app × 8s 竞争口径原始输出

- 选型与 r299 Tier 1/2 同型：`counter/dashboard/invaders/launcher_grid/speedometer/watchface`（`artifacts/r299/spi2timing/` 即此六项）。
- 参数：`--spi2-timing --approximate-memory 12 --approximate-cache --memory-contention`（esp32sim 实际接受；产出 `approximate timing totals`）。
- 原始日志清单：`artifacts/r299/tier3-contention/emu-{baseline,current}/<app>/serial.log`（12 份）+ `emu-{baseline,current}-runlist.txt`（每次 `[emu] stop` 原始行）。
- 为做倍率对比，同法另跑 no-contention 12 份：`artifacts/r299/tier3-contention/emu-noc/{baseline,current}/<app>/serial.log` + `emu-noc-runlist.txt`。
- 计算：`artifacts/r299/tier3-contention/analyze.py`，原始输出 `analyze-output.txt`；结果 `tier3-contention.csv`（24 行 × 13 列）、`tier3-mode-compare.csv`（6 行）。倍率 = 基线 `frame_us` p50 / 现行 p50（>1 = ring 更快）。

稳态 p50 倍率（口径与数字见 `docs/r299-report.md` §2.4）：

| app | 无竞争 | 竞争 | 竞争−无竞争 |
|---|---:|---:|---:|
| counter | 1.642× | 1.040× | −0.602 |
| dashboard | 1.509× | 1.165× | −0.344 |
| invaders | 1.076× | 0.996× | −0.080 |
| launcher_grid | 1.642× | 1.040× | −0.602 |
| speedometer | 0.862× | 1.043× | +0.181 |
| watchface | 0.919× | 0.920× | +0.001 |

**如实结论（未达成预期）**：简报预期「竞争模式下 SRAM ring 收益显著大于无竞争场景」**未复现**——4/6 app 的竞争倍率反而更小，竞争口径全部落在 0.92–1.17×。`--memory-contention` 确实生效（counter 基线 PSRAM `wait_cycles` 0 → 29,335，`approximate memory totals` 对照），但相对总周期占比极小。counter/launcher_grid 的无竞争 1.642× 稳态样本各仅 1 帧，差异主要来自小脏区 `raster_us`（898→605 µs），不足以支撑硬件结论。**不修饰、不外推真机**。

### A3 文档与官网口径

- `docs/r299-report.md` 新增「§2.4 Tier 3 总线竞争口径」；「诚实边界」更新为三层近似已全部实跑，未建模项（面板自刷新相位 / TE 真实时序 / RF 干扰 / 80MHz 信号完整性）保留 deferred。
- 按追加指令 grep README/website：未发现引用 SRAM ring 数字的段落（命中项均为无关的 PSRAM 音频 RX ring / ringbuf / 历史文档），故**未改** README/官网。

## 任务 B（次）：mobile_motion Scene 2 原生动画迁移

### B1 改前/改后 `lume check` 原始输出

改前（`artifacts/r301/taskB/check-mobile-motion-before.txt`）：bundle 15,284 B；`[PASS] eval 2x`；perf fps 12 / render avg 11.0 ms / max 16.4 ms / eval avg 35.7 ms；`RESULT: PASS (4 steps, 0 failed; exit 0)`。

改后（`artifacts/r301/taskB/check-mobile-motion-after.txt`）：bundle 16,849 B；`[PASS] eval 2x`；perf fps 12 / render avg 11.0 ms / max 17.1 ms / eval avg 37.8 ms；`RESULT: PASS (4 steps, 0 failed; exit 0)`。

### B2 改动内容

- 按压（scale 0.92×）/ 涟漪（半径扩散）/ 透明度淡出改为 retained View 节点上的 `lume.anim.to`（x/y/width/height/opacity + 4 easing + `onComplete` token），Scene 2 的 16 ms `setInterval` + `sPressPack` 信号退出该场景；Canvas 只保留静态卡片与 telemetry 帧。
- 涟漪半径扩散用 width/height 增长表达（原生支持）；急停/离场用 `lume.anim.cancel`。dip→release 链路由 `onComplete` 驱动，重复按压用 seq 防串扰。
- 断言级联：`tests/mobile_motion.js` 改为验证原生 ANIMATE 意图（480/466 各 16 个 animate op、0 空闲 draw）；`tools/playground/build.mjs` 重生成 `website/playground/{apps,sources}/mobile_motion.js` 与 `sources.js` 以保持镜像一致（生成物，无网站语义改动）。

### B3 esp32sim 动画帧实证

程序化探针（同 r300 `artifacts/r300/anim_probe/` 做法）：派生 app + auto-trigger，产物在 `artifacts/r301/taskB/anim_probe/`（`app.js`、`emu/actions.txt`、`emu/serial.log`、`emu/tft.png`）。`serial.log` 原始行：

```
I (3127) lume-engine: js: MM PROBE scene=2
I (3482) lume-engine: js: MM PRESS NATIVE seq=1 hold=0
I (3484) lume-engine: js: MM PROBE press triggered
I (3612) lume-engine: js: MM ANIM_COMPLETE phase=dip seq=1
I (3809) lume-engine: js: MM ANIM_COMPLETE phase=ripple seq=1
I (3845) lume-engine: js: MM ANIM_COMPLETE phase=release seq=1
```

三个 completion token 在不同模拟时刻触发，证明帧真实推进而非仅注册；`tft.png` 目视确认 TAP 场景选中、teal 按钮与 `TAP OR HOLD` 文字由原生节点渲染。

### B4 全量回归与四锚点

- `for t in tests/*.js; do node $t || echo "FAIL $t"; done`：`JS_SWEEP_TOTAL=141 FAIL=0`（`artifacts/r301/taskB/js-sweep.txt`）。中途曾出现 2 个断言级联 FAIL（mobile_motion / playground_manifest）与 1 个 design-token FAIL（borderRadius 14 > 12），均已按 harness/token 规则修复后归零。
- `npm test --prefix tools/lume`：90/90 pass，0 fail（`artifacts/r301/taskB/npm-test.txt`）。
- 四锚点 bit-exact（r300 `artifacts/r300/p2/` 对照）：counter/dashboard/watchface/launcher_grid 各 **0 / 230,400** diff px（`artifacts/r301/taskB/bit-exact-anchors.csv`、`bit-exact-output.txt`）。mobile_motion 改动只影响自身。

### B5 构建与 size

`artifacts/r301/taskB/build-size.txt`（钦定 wrapper）：Flash Code **1,804,740 B**（r300 1,804,696）、Flash Data 613,956 B、DIRAM 172,379 B、IRAM **16,384 / 16,384 Remain 0**、RTC FAST 72 B、Total image **2,559,827 B**（r300 2,559,735）。同量级；IRAM 满线与 r300 一致，未破。固件/runtime 源码零 diff，size 的 +44/+92 B 属构建噪声（未借此声称任何固件收益）。

## 未达成 / 缺口（登记后续）

1. **任务 A 预期未达成**：竞争模式未放大 SRAM ring 收益（见 A2）。真机 PSRAM 总线仲裁下的收益仍 deferred。
2. **精确整数 RGB 混色未迁移**：`mmBlendHex`（`(s*a+d*(256-a)+128)>>8`）不是 `lume.anim` 属性，按简报「不硬套、不扩 scope」保留为**预着色深青层的 opacity 交叉淡入**近似，非逐像素等价；登记为后续项（需 anim 支持 color attr 或跨层混合协议）。
3. **涟漪颜色渐变**：白色外环 + 警示黄内环用两个预着色 View 的 opacity 近似，未做逐帧色值插值。
4. **原生覆盖层的触摸命中**：native View 未带 `onPress`；hit index 是否让触摸穿透到 Canvas（以及 466 圆屏坐标缩放与 anim 目标值的一致性）未在真机验证，deferred to board bring-up。
5. esp32sim 已建模时序/内存/竞争三层近似；面板自刷新相位、TE 真实时序、AMOLED 响应、RF 干扰、80MHz 信号完整性仍未建模。

## 证据索引

- `artifacts/r299/tier3-contention/`：sdkconfig.baseline、build-baseline.txt、run_one.sh、analyze.py、analyze-output.txt、tier3-contention.csv、tier3-mode-compare.csv、emu*/（24 组 serial.log/tft.png/actions.txt）。
- `artifacts/r301/taskB/`：改前/后 check、js-sweep.txt、npm-test.txt、bit-exact-anchors.csv、build-size.txt、anim_probe/、anchors/、playground-build.txt。
