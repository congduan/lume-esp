# r251 PSRAM 峰值叠加台账（LV_USE_SNAPSHOT 翻案门禁）

基线：`origin/main fbffd4f`（r250 merge tip）。测量环境：esp32sim（pinned
`56ea9b2` + Lume patch），`--psram-mb 8`，固件为 worktree 内以
`sdkconfig.r54-profile`（`CONFIG_LUME_PERF_PROFILE=y`）构建的 profile 镜像。
所有 sim 原始输出见同目录 `emu-{counter,watchface,image_gallery}/serial.log`。

口径声明：本文数字分两类，逐项标注来源。**[源]** = 源码行号直接给出的容量上限；
**[测]** = esp32sim profile 计数器实测（模拟硬件口径，非真机墙钟/真机内存验收）。
r33 叠加纪律：峰值按「同时存活的最大集合」核算，不冒充、不漏项。

## 1. 快照缓冲本身

- `lv_snapshot_take()` 调 `lv_snapshot_create_draw_buf()` → `lv_draw_buf_create(w, h, cf, LV_STRIDE_AUTO)`
  （`firmware/components/lvgl/src/others/snapshot/lv_snapshot.c:47-58,142-154`）。
- RGB565 为 16bpp（`lv_conf.h:6`），480×480 一帧 = **480×480×2 = 460,800 B**，
  必须由**单个连续块**承载（`lv_draw_buf_create` 一次性分配）。
- host harness `tests/lv_snapshot.c` 的 `create_draw_buf` / `take_480x480` /
  `take_to_buf_480x480` 三关逐字节锁定该尺寸（输出见 `lv_snapshot-run.log`）：
  `snapshot buffer = 480x480x2 = 460800 bytes`，ALL PASS。

## 2. 静态 / 常驻项（快照拍摄时必然存活）

| 项 | 容量 | 出处 | 说明 |
|---|---|---|---|
| Canvas 共享池上限 | 921,600 B | [源] `lume_ui_bridge.c:89` `CANVAS_BUDGET = H_RES*V_RES*(BPP/8)*2` = 480×480×2×2 | 简报「230,400 px / 460,800 B」是单帧简写；源码真值为双帧 921,600 B（等价 230,400「加权 px」×4 B，与 r225 口径一致） |
| watchface 实际占用 | 183,472 加权 px = 733,888 B | [源] `tests/watchface.js` r225 断言；`KNOWN-SIMPLIFICATIONS.md:2636` | 余量 45,072 px = **180,288 B**（1x work 缓冲红利） |
| LVGL 绘制缓冲 | 2 × (480×20×2) = 38,400 B | [源] `lume_display.c:471-495` | `MALLOC_CAP_INTERNAL|MALLOC_CAP_DMA`，**内部 SRAM，不进 PSRAM 账** |
| 显示截图影子缓冲 | 460,800 B | [源] `lume_display.c:216-217`（首次截图时分配，永不释放）；`lume_board.h:48` | esp32sim 的 TFT PNG 由模拟器直接抓，不触发此分配；host `lume check --visual` 截图路径会计入，保守纳入最坏组合 |
| 引擎 staged source 槽 | ≤ 262,144 B (256 KiB) | [源] `lume_engine.c:4118`；`lume_frame.h:70` `LUME_FRAME_MAX_PAYLOAD`；`tools/lume/protocol.js:3` `MAX_PAYLOAD` | 下一 app 的 framer 在 RX task 收到后驻留，快照时可能已存在（`take_staged` 在 teardown 之后，`lume_engine.c:4829`） |
| 字节码缓存 | 106,811 B | [源] `lume_engine.c:514-516,547-561`（PSRAM 常驻，永不释放）；[测] r46 登记 | 已包含在 sim 基线内 |
| JS 堆 / 引擎分配器 | alloc.net 450,928 B / alloc.live 153；js_heap_hwm 307,937 B | [测] watchface 稳态 `lume-perf: alloc.net=450928 alloc.live=153`、`js_heap_hwm=307937`；[源] `lume_engine.c:267-280,4627-4634`，`lume_perf.c:34-51` | QuickJS 分配器走 `heap_caps_malloc(MALLOC_CAP_SPIRAM)`；计数为 engine-task-only 快照 |

## 3. 瞬时项与「快照同帧并存」读码判定

快照拍摄点在 app 切换起点：`lume_engine.c:4742-4744`（`lume_perf_switch_begin`）到
`lume_engine.c:4782-4807`（teardown）之间；r46 的 COVER 握手
（`lume_engine.c:4746-4779`）是天然同步点——快照应在 post COVER 之前拍，否则拍到黑幕。
teardown 顺序（`lume_engine.c:4787-4798`）：`lume_webserv_stop()` →
`call_app_hook("__lume_shutdown")` → `lume_audio_record_stop_stream()` /
`audio_record_drain()` → `lume_net_ws_close_all()` → UI RESET → `JS_FreeRuntime`。
因此这些资源在快照时**仍存活**，但**可在 r252 设计里先停后拍**（存在规避设计）。

| 项 | 容量上限 | 出处 | 同帧并存 | 结论 |
|---|---|---|---|---|
| Image 全屏解码（临时峰值） | 输出 `count*3` = 691,200 B + lodepng RGBA `count*4` = 921,600 B = 峰值 1,612,800 B | [源] `lume_image.c:57,60` | **排除**：解码是 engine-task JS 同步路径；切换仅在引擎内层循环取到 RELOAD/LAUNCH 后启动（`lume_engine.c:4641-4646,4742-4744`），该点无 JS callback 在跑。前提：r252 必须从引擎任务（COVER 握手点）触发快照，不能由 RX task 独立事件触发 | 不入最坏组合；若违反该接线条件须重算 |
| Image 全屏解码后驻留像素 | 691,200 B（RGB565A8） | [源] `lume_image.c:57`；释放于 UI RESET `lume_engine.c:4794-4798` | **是**，旧 app 图像直到 teardown 才释放 | 入账 |
| audio 录音 RX 环 | 65,536 B (64 KiB) | [源] `lume_audio.c:36,105-107` | **是**；`record_stop` 不释放（`lume_audio.c:119-124`），属一次性常驻 | 入账 |
| audio playStream 队列 | ≤ 16 × 4,608 = 73,728 B | [源] `lume_audio.c:329,338` | **是**（未在 teardown 前强制排空）；保守按满队列 | 入账 |
| web 请求缓冲 | 9,216 B | [源] `lume_webserv.c:33,135`；`lume_webserv.h:47-48` | **是**（`lume_webserv_stop()` 在 teardown `:4787`） | 入账 |
| WS 重组缓冲 | ≤ 2 × 65,536 = 131,072 B | [源] `lume_ws.c:8` (`WS_SLOTS 2`)，`lume_ws_frame.c:4` (`WS_MAX_MESSAGE 64 KiB`) | **是**（`lume_net_ws_close_all()` 在 teardown `:4791`）；可先关后拍 | 入账 |
| HTTP body 缓冲 | 32,768 B | [源] `lume_net.c:508` (`LUME_HTTP_BODY_MAX`) | 保守入账 | 入账 |

## 4. 实测（esp32sim profile，`CONFIG_LUME_PERF_PROFILE=y`）

原始行摘录（完整逐秒序列见各 `serial.log`；启动前 3 行来自 boot/home 段）：

```
I (1739) lume-perf: fps=1 flush=24 tx=72 psram_largest=5242880 psram_free=5431476 psram_min_free=5431476 ...
```

| 场景 | 稳态 psram_free | 稳态 psram_largest | psram_min_free | alloc.net / alloc.live | js_heap_hwm |
|---|---|---|---|---|---|
| counter | 4,945,292 | 4,849,664 | 4,847,712 | 355,872 / 127 | 260,663 |
| **watchface（最差）** | **4,094,440** | **3,997,696** | ~4,069,980 | **450,928 / 153** | **307,937** |
| image_gallery | 4,922,540 | 4,849,664 | 4,847,712 | 372,192 / 131 | 259,241 |

（单位 B。启动瞬间 free=5,431,476 / largest=5,242,880；watchface 的 canvas 双缓冲是大头，
与 r225 的 183,472 加权 px 口径吻合。）

## 5. 最坏组合账与 GO / NO-GO 裁决

最坏基线取 watchface 稳态：`free = 4,094,440`，`largest = 3,997,696`。
叠加第 3 节判定为「同帧存活」的瞬时项（保守全部计入，即便彼此难以同时打满）：

```
staged source              262,144
audio RX ring               65,536
audio play queue            73,728
web buffer                   9,216
WS reassembly (2 slots)    131,072
HTTP body                   32,768
full-screen image pixels   691,200
capture shadow             460,800
--------------------------------
transient subtotal       1,726,464
snapshot buffer             460,800
--------------------------------
total extra              2,187,264
```

- 最坏组合后剩余 free = 4,094,440 − 2,187,264 = **1,907,176 B**
  = 名义 8 MiB (8,388,608 B) 的 **22.74%**；相对 emu 启动可用量 5,431,476 B 为 35.1%。
- 单块约束：即便把所有额外分配都从基线最大块切走，剩余最大块
  = 3,997,696 − 2,187,264 = **1,810,432 B > 460,800 B**（3.93× 余量），
  460,800 B 连续块可装入。
- 实测三个场景的 `psram_largest` 最小值为 **3,997,696 B**，均 > 460,800 B；
  不存在「实测最大块 < 460,800 B 且无法排除」的场景。

### 规则对照（简报明文授权）

- NO-GO (a) 余量 < 20%？→ **否**（22.74% ≥ 20%）。最大块 < 460,800 B 且无错峰证据？→ **否**。
- NO-GO (b) 不可错峰同帧冲突且无规避设计？→ **否**：audio/WS/web 均在 teardown 中停止
  （`lume_engine.c:4787,4789,4791`），快照点在 teardown 之前，可在 r252 先停后拍；
  满屏解码为引擎同步路径，在切换起点不可能在飞（读码出处见第 3 节）。生命周期互斥/可错峰成立。

### 裁决：**GO**

仅落机制片；app 切换快照 crossfade 接线明确不做（r252 follow-up）。
登记前提：本结论是 **esp32sim 模拟口径**，不构成真机 PSRAM/画面验收；22.74% 的余量偏薄，
r252 拍摄点必须遵守第 3 节的引擎触发约束，不得在快照前新增常驻 PSRAM 消费者而不重算本账。

## 6. 构建 / sim 兼容性备注

- profile 镜像与默认镜像均 `idf.py build` exit 0；默认镜像 `idf.py size` 与 r249 基线
  **逐字段零增量**（Flash Code 2,051,852 / Flash Data 853,492 / DIRAM 247,159 /
  Total 3,046,599；IRAM 16384/16384 Remain 0 未破）。
- 零增量的原因：开启 `LV_USE_SNAPSHOT` 后 `lv_snapshot.c` 确实以开关=1 编译
  （`nm` 见 `nm-lv-snapshot-obj.log`），但当前无调用点，`-Wl,--gc-sections` 把函数从最终
  ELF 移除；r252 接线后会产生实际增量，届时必须重跑 size。
- esp32sim 三场景均跑满 13 s 模拟时间、无指令爆炸/不支持路径；快照 API 本身尚未被 app 调用，
  故 sim 只验证基线内存，不验证快照渲染时序（host harness 覆盖 API round-trip）。
