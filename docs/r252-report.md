# r252 报告：app 切换旧屏快照 -> 快照驻留 -> crossfade -> 释放

基线 `origin/main 13e3b3d`，worktree 分支 `r252-snapshot-crossfade`。本刀是 r251 GO
裁决后的实施刀：把 `LV_USE_SNAPSHOT` 接进 app 切换路径，不改里程碑定义，不碰真机验收。

## 范围

- 改动：`firmware/components/lume-engine/lume_engine.c`（切换起点重排）、
  `firmware/components/lume-ui-bridge/lume_ui_bridge.c`（快照拍摄 / lv_image 直挂 /
  crossfade / 释放 / 失败降级）。
- 机械 allowlist 修正：`tests/board_abi.js` 的 zero-diff 排除表补入 r251 的
  `firmware/components/lvgl/VENDOR.md`（与 r251 对另外 23 份 harness 的处理同型，
  断言的语义和阈值均不变）。
- 新增：`docs/r252-report.md`、`artifacts/r252/`（build / size / harness / 回归 /
  sim 原始 log）。
- 未做：vendored lvgl 源码零改；无新 OP（复用 r46 COVER 触发点），无 Kconfig
  新增，无 prelude / `lume.d.ts` / examples / tools 改动；profile 镜像本轮未单独构建
  （未动 perf/profile 代码，台账沿用 r251 profile 实测值）。

## 关键实证：r251 台账的一处假设被证伪并已修正

r251 台账第 1 节写「`lv_draw_buf_create(w,h,cf,AUTO)` 一次性分配 460,800 B，PSRAM」。
本轮第一次接线后 esp32sim 实测：屏幕 `w=480 h=480`，但
`lv_snapshot_create_draw_buf()` 返回 `0x0`，快照降级为黑幕
（`artifacts/r252/emu-snapshot-dbg/serial.log:159-161`、`emu-snapshot/serial.log:159`）。
读码根因：`firmware/components/lvgl/lv_conf.h:30-33` 把 `LV_MEM_CUSTOM_ALLOC` 设为
libc `malloc`；该路径在 esp32sim 下拿不到这块连续帧缓冲。

修正方式（仍全部走 r251 已开启的公共 API，vendored 源码零改）：用
`heap_caps_malloc(need, MALLOC_CAP_SPIRAM)` 显式按次申请同一块 460,800 B，
`lv_draw_buf_init()` 包装成 draw buffer，再交给 `lv_snapshot_take_to_draw_buf()`；
`lv_image_set_src()` 直挂该 draw buffer。字节容量、连续块要求和生命周期都与
r251 账一致，仅分配入口由 LVGL 默认 `malloc` 改为显式 PSRAM caps。修正后同一
sim 场景出现完整链路（`artifacts/r252/emu-snapshot2/serial.log:159-211`）。

## 实现

1. **引擎任务切换起点**（`lume_engine.c:4746` 起）：`lume_perf_switch_begin()` 之后、
   COVER 握手之前，把原 teardown 里的 `lume_webserv_stop()` / `__lume_shutdown` /
   `lume_audio_record_stop_stream()` + `audio_record_drain()` / `lume_net_ws_close_all()`
   整体前移（相对顺序不变），落实台账「先停后拍」。mp3 / UI RESET / `JS_FreeRuntime`
   顺序原样保留。快照由引擎任务在此点通过既有 `LUME_OP_TRANSITION_COVER` 触发，
   **不引入 RX task 独立事件**；LVGL 任务在 `transition_start_cover()` 的最开头、
   遮罩创建/淡入之前调用 `lv_snapshot_take_to_draw_buf()`，因此拍到的是未遮盖的旧屏。
2. **LVGL 侧**：有快照时创建 `lv_image` 覆盖层并直挂 draw buffer，COVER 淡入后
   新 app 构建期间显示冻结旧屏；`LUME_OP_FIRSTFRAME` 到达时既有 `transition_reveal()`
   把覆盖层 255->0 淡出，即快照 -> 新屏 crossfade；`trans_reveal_completed()` 删除
   覆盖层后 `heap_caps_free()` 释放 PSRAM 缓冲（`s_snap_pixels` 每切换一个，不常驻）。
3. **失败降级**：`lv_scr_act()==NULL`、零尺寸、PSRAM 分配失败、draw init/take 失败
   各有一条 `ESP_LOGW`，随后走原 r46 黑幕 crossfade，切换不阻塞。另留编译期测试钩子
   `LUME_SNAPSHOT_FORCE_FAIL`（默认 0），仅用于复现降级路径取证。
4. **关断门**：所有快照代码在 `#if !CONFIG_LUME_APP_TRANSITION_DISABLE` 内；该配置
   打开时全路径不编译。实测 `build-no-trans/lume.elf` 中 `transition: snapshot` 字符串
   0 条、`lv_snapshot` 符号 0 个（`artifacts/r252/no-trans-symbols.log`）。

## 台账复核（r251 口径）

快照缓冲 460,800 B 已在 r251 最坏组合账内（`total extra = 2,187,264 B`，剩余
`1,907,176 B` = 22.74% ≥ 20%）。本轮新的时序口径只会**减少**快照时刻的瞬时存活集：

- web 请求缓冲 9,216 B 与 WS 重组 131,072 B 的 stop 已前移到快照之前；
- audio 录音环 65,536 B 按 r251 台账 `record_stop` 不释放，仍按常驻入账；
- audio play 队列 73,728 B 不在前移集合（play stream reset 仍在 teardown），仍入账；
- staged source / 字节码缓存 / JS 堆 / 满屏驻留像素 / capture shadow 均未变；
- 新增唯一静态项：`s_snap_draw_buf` 描述符约 48 B，内部 BSS，**不进 PSRAM 账**。

因此 r252 在快照点的存活集是 r251 最坏组合的子集，22.74% 是保守上界，未变小；
未新增任何常驻 PSRAM 消费者。约束「必须由引擎任务在切换起点触发、不得由 RX task
独立事件触发」得到满足，满屏解码仍不可能在飞。真机 PSRAM 峰值仍 deferred。

## 验证（原始输出均在 `artifacts/r252/`）

- `idf.py build` exit 0；`idf.py size` 对比 13e3b3d（`size-compare.log`）：
  Flash Code 2,051,852 -> 2,052,604 (+752)；Flash Data 853,492 -> 853,988 (+496)；
  DIRAM 247,159 -> 247,191 (+32)；Total 3,046,599 -> 3,047,847 (+1,248)。
  **IRAM 16384/16384 Remain 0**（`idf-build-size-final.log:359`），硬线未破。
- 新路径 sim log 链（`emu-snapshot2/serial.log`）：159 拍摄 480x480 / 460800 B ->
  160 快照覆盖层 -> 161 covered -> 210 revealed -> 211 缓冲释放；TFT 终帧正常渲染
  counter app（`emu-snapshot2/tft.png`）。
- 降级路径 sim log（`emu-fallback/serial.log:159-160`）：强制失败 -> 黑幕覆盖层 ->
  covered -> revealed，且无缓冲释放行（符合未分配即不释放）。
- 切换顺序前基线 sim（`emu-baseline/serial.log`）：原黑幕 COVER 链路完整，作为改动前对照。
- `tests/lv_snapshot.c` host harness 7 关 ALL PASS / `snapshot buffer = 480x480x2 =
  460800 bytes`（`lv_snapshot-run.log`）。本机 gcc 把 `LV_LOG_LEVEL` 重定义告警升级为
  error，编译命令加 `-Wno-error` 仅降级告警，与 r251 原始 log 同为 warning 口径。
- 全量回归 `for t in tests/*.js; do node "$t" || echo "FAIL $t"; done`：**0 FAIL**
  / 1712 PASS 行（`js-regression.log`）。`npm test --prefix tools/lume`：87 tests /
  86 pass / 0 fail / 1 skipped（`npm-test.log`）。
- `CONFIG_LUME_APP_TRANSITION_DISABLE=y` 构建 exit 0（`idf-build-no-trans.log`），
  快照路径零分配零符号（上文第 4 点）。
- 新增手工代码行 `grep -Pn '[^\x00-\x7F]'`：命中 0（`nonascii-new-lines.log`）。

## 未验收

- 所有数字仍是 esp32sim 模拟口径 + host 编译口径；快照渲染观感、切换丝滑度、
  触摸遮挡、真机 PSRAM 峰值全部 deferred to board bring-up，本刀不构成硬件验收。
- 未 push；commit 按 feat / test / docs 拆分。
