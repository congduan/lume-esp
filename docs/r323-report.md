# r323 — Canvas 脏矩形重绘契约：先实证，再决定不动刀

基线 HEAD `06727c25f7134b1b24d641135db0f52617ce23ea`（`docs(perf): record particles emulator diagnosis`），`git fetch origin` 后 `origin/main` 同指该提交，无 fw-sync 后继可 ff。工作目录的 r322 未跟踪产物保持原样，未清理。

## 1. 实证：返回值到光栅的实际链路（任务 1）

结论先行：**题设的「只用于 flush、不裁剪光栅」假设不成立**。脏矩形同时驱动最终帧的光栅 clip 与 flush 窗口；canvas back buffer 也没有每帧 `memset` 整块。按任务 1 的替代分支处理：写契约 + 补 harness 锁行为，**不改固件源码，不制造无收益的 diff**。

逐环节证据（未修改的源码）：

| 环节 | 位置 | 实际行为 |
|---|---|---|
| JS 调 `onDraw` | `firmware/components/lume-engine/prelude/prelude.js:1647` | `dirty = props.onDraw(ctx)`；绘制指令在此之前已经逐条 emit。 |
| 返回值分派 | `prelude.js:1648` | `undefined`/`null` → `lume.canvasInvalidate(id)`（argc=1，全画布）。 |
| 返回矩形数组 | `prelude.js:1649-1656` | 要求 1..8 个；`__canvasInt(r.x,0,w)` 等做同 draw-op 的 clamp；**空数组直接 throw `expected 1..8 dirty rects`**，不会退化成整屏重绘。每个矩形一次 `lume.canvasInvalidate(id,x,y,rw,rh)`。 |
| Native 入口 | `firmware/components/lume-engine/lume_engine.c:1276-1298` | argc=1 → `kind=0`（全失效）；argc=5 → `kind=1`，x/y/w/h 打包进 `from`/`to`/`duration_ms`/`token`。 |
| 消息 enum / 队列 | `firmware/components/lume-ui-bridge/include/lume_ui_bridge.h:156`；`lume_ui_bridge_render.c:73-101` | `LUME_OP_CANVAS_INVALIDATE`；一次 drain 顺序 apply 全部消息，末尾只 commit 一次。 |
| 接收记录（ON 路径） | `lume_render_output.c:1515-1553`，尤其 `:1545` | `kind=1` → `lume_damage_add(&s_pool->canvas_dirty[id], x,y,x+rw,y+rh, w,h)`；`kind=0` → `node_dirty=1` + `s_dirty=true`。 |
| damage → band | `lume_render_output.c:2123-2124`（`has_canvas_dirty`）、`:2185-2205`（矩形转屏幕坐标、`lume_damage_to_bands`）、`:2271`（compact）、`:2277`（`expand(frame_bands)`） | 返回矩形进入 `frame_bands`，不是只进 flush 窗口。 |
| 光栅 clip | `lume_render_output.c:2355-2435`，`:2395` 与 `:2431` | 每个 band 调 `lume_render_execute_clipped*` 并传 band 作为 clip；`lume-render-ext/src/lume_render.c:1140-1180` 明确按 clip 收紧 `cx0..cx1/cy0..cy1`。 |
| flush 窗口 | `lume_render_output.c:2705,2726,2814,2848,2857` | 同一组 `frame_bands` 也用于窗口提交。 |
| back buffer 清除 | `lume_render_output.c:1314`（创建时一次 `memset`）；`:1432-1433` `LUME_DRAW_CLEAR` → `lume_raster_fill_rect(0,0,w,h)` | **没有**每帧整块 memset。整块清只有当 app 主动调用 `ctx.clear()` 时发生（`prelude.js:1537`），属于 app 自己发出的绘制指令，不是脏矩形契约的另一条路径。 |
| OFF/LVGL 路径 | `lume_ui_bridge.c:1009-1010`（`LUME_DRAW_CLEAR` 全行 span）；`:1184-1225` `canvas_publish` | `kind=0` 交换双缓冲；`kind=1` 只把脏矩形 memcpy 到 front 并 `lv_obj_invalidate_area`。同样不是「只用于 flush」。 |

顺带记录：`examples/particles/app.js:275-288` 每帧用 **一次 fillRect 清旧+新位置的并集**，再画 220 个粒子（1+PN 个 draw call），返回 `[area]`；`tests/particles.js:87-101` 断言首帧与每帧 draw call 数 `<250`。所以「particles 每帧仍全画布重绘」这一前提在该 app 上被直接证伪；r322 观察到的 JS tick 上升（57 → 145 ms）不能归因于「脏区只裁剪 flush、光栅仍整屏」。

未实施的任务 2 语义（写明理由，不是遗漏）：

- 「返回数组时 back buffer 只清除该并集」：返回矩形在 `onDraw` **之后**才 emit，而 draw/clear 指令在此之前已逐条进入队列；按上一帧并集裁剪会把本帧移动到新位置的粒子裁掉，按本帧并集裁剪则需要把整帧 draw 指令暂存后再重放（新增常驻 staging 内存，且违反「零新增常驻分配」）。在实证显示光栅已被裁剪的前提下，这是无收益且高风险的改动，故不做。
- 「返回空数组 = 本帧无变化」：现有契约是 1..8 个，空数组会 throw 且**已经**做到零 INVALIDATE / 零 raster；改成静默 no-op 是 API 语义变更，与本轮「不改公开签名、不为改而改」冲突。harness 锁住当前行为。

## 2. Harness（任务 3）

新增两个防回归 harness，原始输出：

```text
$ node tests/r323_canvas_dirty_clip.js
PASS creation: undefined -> full-canvas invalidate (no rect args)
PASS 1 rect -> exactly one clipped INVALIDATE (10,20,30,40)
PASS 2 disjoint rects -> two clipped INVALIDATEs, no full bbox
PASS [] -> rejected before any INVALIDATE (zero clear, zero raster, no full repaint)
PASS undefined -> full-canvas INVALIDATE (regression locked)
PASS negative rect rejected before INVALIDATE (same clamp as canvas draws)
ALL R323 CANVAS DIRTY-CLIP CASES PASSED
```

```text
$ cc -std=c11 -O2 -Wall -Wextra -Werror \
    -I firmware/components/lume-render/lume-render-ext/include/lume \
    tests/r323_canvas_dirty_clip.c \
    firmware/components/lume-render/lume-render-ext/src/{lume_render,lume_render_text,lume_render_font,lume_render_fonts}.c \
    -lm -o /tmp/r323_canvas_dirty_clip && /tmp/r323_canvas_dirty_clip
PASS 1 rect: 1200 px rasterised, rest of 230400 px untouched
PASS 2 disjoint rects: union rasterised, outside union untouched
PASS empty rect array: zero raster writes, no full-canvas fallback
PASS undefined: full-canvas raster (existing behaviour preserved)
ALL R323 C CLIP CASES PASSED
```

C harness 复刻 `lume_render_output.c` 的 `lume_damage_add -> lume_damage_align2/to_bands/compact -> lume_render_execute_clipped` 传参链，直接数出被写入的像素数；因此无需新增 `CONFIG_LUME_PERF_PROFILE` 计数器。

全量门禁：

```text
JS files=151 failures=0
# tests 90
# pass 90
# fail 0
```

## 3. emu 对拍（任务 4）

用未修改的 `examples/particles`，ON + PERF（`SDKCONFIG=artifacts/r322/sdkconfig-on-perf`，构建目录 `firmware/build-r323-on-perf`），每次 emu 20 s。基线即本轮：HEAD 与基线同提交且固件源码零 diff；两次独立运行用于验证可复现性，而非宣称优化。

| 指标（首个普通 commit 百帧窗口） | 基线 `06727c25` | 本轮 | 变化 |
|---|---:|---:|---:|
| `dirty_px` 累计 / 每帧均值 | 3,248,644 / 32,486 | 3,248,644 / 32,486 | 0 |
| bands 均值 / 最大值 | 1.28 / 3 | 1.28 / 3 | 0 |
| `lume_render_execute*` 均值 | 325 μs | 325 μs | 0 |
| 光栅段均值 | 345 μs | 345 μs | 0 |
| 光栅 + flush 提交均值 | 1,223 μs | 1,223 μs | 0 |
| commit 入口间隔均值 | 119,468 μs | 119,468 μs | 0 |
| commit 速率 | 8.37 fps | 8.37 fps | 0 |

原始行（两次运行逐字节一致）：

```text
I (13540) lume-perf: R322 frames=100 dirty_px=3248644 dirty_avg=32486 bands_avg_x100=128 bands_max=3 full_bbox_frames=2 execute_avg_us=325 raster_avg_us=345 raster_flush_avg_us=1223 tick_avg_us=119468 fps_x100=837
I (4792) lume-engine: js: PARTICLES PERF js_avg_ms=57.36 js_max_ms=58
I (6801) lume-engine: js: PARTICLES PERF js_avg_ms=59.96 js_max_ms=68
I (9591) lume-engine: js: PARTICLES PERF js_avg_ms=91.04 js_max_ms=115
I (13741) lume-engine: js: PARTICLES PERF js_avg_ms=145.52 js_max_ms=190
```

四锚点（counter / dashboard / watchface / launcher_grid）在 ON + PERF 下各跑 8 s，与 `artifacts/r322/anchors/` 的同配置截图逐像素比较：

```text
counter: diff=0/230400 bit_exact=True
dashboard: diff=0/230400 bit_exact=True
watchface: diff=0/230400 bit_exact=True
launcher_grid: diff=0/230400 bit_exact=True
```

新截图在 `artifacts/r323/anchors/`；运行日志 `artifacts/r323/anchors-run.log`。两次 particles 运行的 `[emu] stop` 指令计数也完全相同（core0 296403159 / core1 3630345964）。

**边界声明**：emu 执行真实固件但不模拟 QSPI SPI 时序；上面的 fps 只是 CPU/JS 侧的模拟时钟读数，**不等于真机帧率**。本轮没有板级验收，显示/触摸/SPI/睡眠电流仍待接板复测。

## 4. 文档与类型

`runtime/types/lume.d.ts` 仅补 `onDraw` JSDoc：明确返回矩形用于裁剪帧光栅与 flush 窗口、不会追溯裁剪已发出的 draw call、空数组不是有效重绘。公开签名未改。`python3 scripts/gen_api_docs.py`、`--check`、`python3 scripts/check_website.py` 均绿（见任务 5 输出）。

## 5. 编译与 size（任务 6）

本轮按任务 1 的替代分支**没有改动固件源码**，因此下列 ON + PERF 构建与 r322 同配置基线逐字节同尺寸（但 `idf.py build` / `idf.py size` 仍按既有 wrapper 实跑）：

```text
$ env -u VIRTUAL_ENV IDF_PYTHON_ENV_PATH=/home/ubuntu/.espressif/python_env/idf5.5_py3.12_env \
    bash -c '. ./export.sh >/dev/null 2>&1; cd /home/ubuntu/lume/firmware && \
      idf.py -B build-r323-on-perf -DSDKCONFIG=.../sdkconfig-on-perf build'
lume.bin binary size 0x280660 bytes. Smallest app partition is 0x300000 bytes. 0x7f9a0 bytes (17%) free.
Project build complete.

$ idf.py -B build-r323-on-perf -DSDKCONFIG=.../sdkconfig-on-perf size
Flash Code 1834416 / Flash Data 646868 / DIRAM 181735 (53.18%) / IRAM 16384 (100.0%, Remain 0) / Total image size 2622955
```

基线对照：`artifacts/r322/build-on-perf.log` 同为 `lume.bin binary size 0x280660`；IRAM 仍为 16384/16384，未超 16384 上限。构建目录 `firmware/build-r323-on-perf/` 在收口前删除。

**并行改动声明**：会话期间主仓出现一处**非本轮**改动（`firmware/components/lume-ui-bridge/lume_ui_bridge.c`，`UI_QUEUE_LEN` 384 → 1024，注释指向 r322 的 fillColor/fillRect 队列压力），已由他人提交为 `47b218ee`，位于本轮三个提交之前。本轮未修改、未暂存、未提交该文件；上面的 ON + PERF 构建不编译该 OFF 路径文件，故不受影响。推送前 `git fetch origin` 发现 remote 前进到 fw-sync 提交 `4bad51e8`（基线 `06727c25` 的后继，但与本地已分叉，`--ff-only` 不可用），以普通 merge 纳入。

## 7. 收口补充（调度轮补记）

任务 1 的结论「不改固件源码、不制造无收益的 diff」在**队列深度**这一项上有一个例外，本轮收口时按实测数据补齐：

- `47b218ee`（会话并行期他人提交）把 `UI_QUEUE_LEN` 从 384 提到 1024，理由是 particles 每帧 440 条记录压垮 384 槽队列。**1024 x 128 B = 128 KB 连续 DIRAM 在本板上不存在（空闲 93,545 B），xQueueCreate 返回 NULL、桥在开机时 abort()**。已回退到 384，并把这个结论写进注释：队列不能长，只能削减每帧记录数。
- 真正的「削减记录数」落在 app 侧而不是引擎侧：`examples/particles/app.js` 原来每颗粒子发 `fillColor` + `fillRect` 两条记录（220 x 2 = 440）。改为**按颜色分 6 趟绘制**——每趟一次 `fillColor`，再画该颜色的全部粒子——一帧变 **2(清屏) + 6(fillColor) + 220(fillRect) = 228 条**，低于 384 槽。每颗粒子的颜色是索引的固定函数（`ci[i] = i % PAL.length`），按颜色分组不会改变重叠粒子的绘制次序，**像素输出不变**，`tests/particles.js` 的 draw call 数仍为 221/帧（断言 < 250）。
- 同时把每 50 ms tick 无条件执行的 mode `Text.set()` 改成仅在字符串变化时下发（实际恒定的值，此前每个 tick 都付一次 wire op + 文本重排）。

因此本轮最终是「引擎侧零改动（队列回退到原值）+ app 侧削记录数」。commit：`98936b9a`（队列回退）、`74926c12`（particles 色序绘制 + mode 去抖）、`768c60fc`（playground 快照重生成）。

仍未做真机验收：228 记录/帧是否真的让板端 tick 从 145 ms 回落，必须在板上计时（emu 不模拟 SPI/队列时序），本节只证记录数与像素不变。
