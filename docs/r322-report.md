# r322 — particles 帧率诊断

基线 `cb8eac7b`；目标板配置为 Waveshare ESP32-S3-Touch-AMOLED-2.16，`CONFIG_LUME_RENDER_ENGINE=y`、`CONFIG_LUME_PERF_PROFILE=y`。未修改 `examples/particles/app.js`，也未修改 `lume-render-ext` API 或子模块。诊断提交为 `4ccb51df`。

## 测量口径

`lume_render_output.c` 在普通 commit 每 100 帧输出一次 `R322`。`dirty_px` 是实际 flush 窗口面积之和，合并窗口的空白像素也计入；不是粒子实际着色像素数。`bands` 是 `render_prepare_scene()` 最终的 band 数。`execute` 只计 `lume_render_execute_clipped*`；`raster` 还包括填充与缓冲复制；`raster_flush` 是 TE 等待结束后，所有 `raster_and_flush_*` 调用到返回的累计墙钟时间，含光栅和 DMA **提交**，不含异步 DMA 完成。tick 间隔是相邻普通 commit 入口间隔；FPS 是首末 commit 相隔 99 个间隔计算的百帧平均。另有每 100 个 M3 记录一行的异步 DMA 汇总，不再逐帧写串口。

首轮误用了 `firmware/build`，其 CMake 缓存固定为 `sdkconfig.r309-off`，因此该轮 OFF 日志不用于瓶颈判断。随后以独立 `build-r322-on-perf` 和显式 `SDKCONFIG=artifacts/r322/sdkconfig-on-perf` 构建并运行未修改的 particles，emu 时长 20 秒，日志在 `artifacts/r322/particles-on-perf/serial.log`。emu 执行真实固件，但 **不模拟实际 QSPI SPI 时序**；下表时间是 esp32sim 的 emulated clock，不是真机测量。

| 指标 | ON + PERF emu，首个普通 commit 百帧窗口 |
|---|---:|
| `dirty_px` 累计 / 每帧均值 | 3,248,644 / 32,486 px |
| band 数均值 / 最大值 | 1.28 / 3 |
| 全屏单矩形帧 | 2 / 100 |
| band 上限 32 命中 | 0 / 100（最终 band 最大仅 3） |
| `lume_render_execute*` 每帧均值 | 325 μs |
| 光栅段每帧均值 | 342 μs |
| 光栅 + flush 提交每帧均值 | 1,224 μs |
| commit 入口间隔均值 | 119,468 μs |
| commit 速率 | 8.37 fps |

原始串口行：

```text
I (13540) lume-perf: R322 frames=100 dirty_px=3248644 dirty_avg=32486 bands_avg_x100=128 bands_max=3 full_bbox_frames=2 execute_avg_us=325 raster_avg_us=342 raster_flush_avg_us=1224 tick_avg_us=119468 fps_x100=837
I (11224) lume-perf: R322_M3 frames=100 frame_avg_us=10845 dma_avg_us=99 overlap_avg_us=0 last_dt_us=150816
I (4792) lume-engine: js: PARTICLES PERF js_avg_ms=57.40 js_max_ms=58
I (6801) lume-engine: js: PARTICLES PERF js_avg_ms=60.00 js_max_ms=68
I (9591) lume-engine: js: PARTICLES PERF js_avg_ms=91.04 js_max_ms=115
I (13741) lume-engine: js: PARTICLES PERF js_avg_ms=145.52 js_max_ms=190
```

`R322_M3` 包括过渡帧，窗口与普通 commit 百帧窗口不同；其中 99 μs 的模拟 DMA 时间 **不能**用来推断真机 QSPI 带宽。后续 emu 的一秒 `lume-perf: fps=` 记录降至约 3–5 fps，且 JS tick 计时上升；这表明该模拟环境中的帧间隔主要耗在渲染提交之外。JS 自带计时涵盖 `particleTick()` 路径，不能单独归因到物理计算某一函数。

## 瓶颈判定与方向

particles 每帧将全部粒子的旧、新位置合成 **一个**大盒并清除，再重画 220 个粒子；固件并没有收到 220 个独立的小脏矩形。百帧中仅两次全屏单矩形，不能把它们视为 band 溢出回退。最终 band 最大 3；结合该 app 的单 canvas 失效形状，本次没有发现退化成 full bbox 的帧。`dirty_px` 均值只占 480×480 屏幕的 14.1%，`OUT_FLUSH_MERGE_MAX_WASTE_PX=256` 也没有合并出接近全屏的窗口。

因此 **不执行任务二A/B/C**：32 band 上限没有成为 particles 的瓶颈；脏区合并未产生巨大面积；光栅段 0.342 ms、`lume_render_execute*` 0.325 ms，远低于触发双核方案的 30 ms。把光栅任务放到 Core1 还会与现有 pinned Core1 的 JS engine 竞争。现有 slice k+1 光栅与 slice k 异步 GDMA 重叠机制已在固件中，无需再造。下一步真机诊断应同时采集 JS tick、commit 间隔、TE 等待与 SPI DMA 完成时间，确认实际 <10 fps 的主要等待位置；在此之前不改双缓冲和 TE 顺序。

题述 466×466 = 434,312 B 属于仓库的 **1.75c 板**配置；本轮 2.16 板配置为 **480×480**。按 RGB565 和理想 40 MHz quad（20 MB/s）估算，全屏 460,800 B 需约 23.04 ms，平均脏区 64,972 B 需约 3.25 ms；这只是链路下限，未计窗口命令、TE、DMA 等待和面板行为。若将来确需把 band 上限升到 128，`lume_render_dirty_t` 实际是五个 32 位字段（含 `valid`），每项 20 B，`lume_damage_bands_t` 为 644 B → 2,564 B；每个实例增加 1,920 B，不能按题述的 16 B/项预算。由于本次未触发上限，也没有为 128 窗口测量 CASET/RASET 开销。

## 验证与边界

- 同一 ON + PERF 配置下，先编译 `cb8eac7b` 原 `lume_render_output.c`，再与诊断版各运行四锚点：counter、dashboard、watchface、launcher_grid，四张 480×480 截图均 **0 / 230,400 像素差异，bit-exact**。旧 r303 图与当前 HEAD 本身已有差异，未作为本轮基线。捕获在 `artifacts/r322/anchors-baseline/` 和 `artifacts/r322/anchors/`。
- `tests/*.js` 当前为 **150 个**，全量 **0 FAIL**（`artifacts/r322/js-sweep.log`）；题述 142 是旧口径。`npm test --prefix tools/lume`：**90/90 PASS**（`artifacts/r322/npm-test.log`）。
- `idf.py build` ON + PERF、OFF 双配置：构建日志在 `artifacts/r322/build-on-perf-final.log`、`build-off-final.log`。
- 真机帧率、SPI 窗口命令耗时、TE 等待、撕裂与 Core0/Core1 并发收益仍需板上实测。本报告的 emu FPS 不等于真机 FPS，也未声称完成板级验收。

门禁原始输出摘要：

```text
counter: diff=0/230400 bit_exact=True
dashboard: diff=0/230400 bit_exact=True
watchface: diff=0/230400 bit_exact=True
launcher_grid: diff=0/230400 bit_exact=True
JS files=150 failures=0
# tests 90
# pass 90
# fail 0
ON + PERF: lume.bin binary size 0x280660 bytes; Project build complete.
OFF: lume.bin binary size 0x2f0560 bytes; Project build complete.
```
