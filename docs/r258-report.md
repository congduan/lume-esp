# r258 报告：USB CDC 满负载传输可靠性（bad-crc / truncated / ACK timeout 收口）

基线 HEAD `origin/main = 1f28ec3`（2026-11-30，含 r257）；worktree `/tmp/lume-r258-wt`，
分支 `r258-usb-reliability`。按 feat / test / docs 拆分留档，**未 push**。本刀动了
`firmware/`，因此**已跑 `idf.py build` / `idf.py size`**；全部原始输出在
`artifacts/r258/`。

## 1. 先证后写：简报假设逐条核对

派发简报写于 r26 重构之前，部分描述与当前代码不符；先在 host 上复现，再决定动哪里。
原始输出：`artifacts/r258/baseline_parser_probe.txt`、`artifacts/r258/probe_after_change.txt`。

| 简报断言 | 实证（代码 + 运行探针） | 处置 |
|---|---|---|
| 「坏 CRC / 坏 magic 没逐字节 resync，丢一字节整帧报废」 | `lume_frame.c` 自 r26 起已有 `sync[4]` 滑动窗口 + `LUME_FRAME_ST_RESYNC`；探针 case1（垃圾字节）、case2（payload 丢 1 字节）、case4（坏 magic）都能在下一帧恢复，且 `tests/ota_protocol.c` §8 已有 drop/insert/flip fuzz | **不改状态机主线**，避免重复实现；真正缺口是「丢弃字节数无诊断」和「撕裂半帧时 ST_BODY 吞掉下一帧 magic」 |
| 「坏帧后干等超时」 | 探针 case3：撕裂 A（头 + 4B payload）后紧跟合法 B，**B 被 A 的 body 吃掉**，bad-crc 后要等 C 才恢复；USB RX 侧等 `USB_RX_FRAME_TIMEOUT_MS=1000` 才 abort | 保留 length-counted 语义（payload 合法包含 magic 字符串，不能推测式 resync，否则会误伤合法帧），改为 **保留滑动窗口的 abort** + host 重试 |
| 「abort 路径与 resync 交互」 | `usb_rx_task` 原用 `lume_frame_parser_init()` 全量重置，`sync` 窗口被 memset；跨超时边界的 magic 必然丢失 | 新增 `lume_frame_parser_abort_frame()`：只清帧状态、释放 staging，**保留窗口**，计数丢弃字节 |
| 「PAUS 真暂停帧泵？」 | `lume_hotreload.c:814` → `lume_engine_post_lifecycle(LUME_EVT_PAUSE)` → `lume_engine.c:4719` → `call_app_hook("__lume_pause")` → `prelude.js:437` 置 `__appPaused=true`，`__lume_tick()` 早退（`:487`）。**没有**停 LVGL task；`lume_display_sleep()` 才会停帧泵但会关面板 | 语义「应用 tick 停、面板与 LVGL task 不停」如实登记；本刀只在 host 传输窗口接 PAUS/RESM，不越界改 lume-board |
| 「truncated 可能是 shot.js 读循环 bug」 | `shot.js` 的 `SHOT_DATA` 行过滤 + CRC 校验 + `transport.js` 逐行 drain 均无 off-by-one；r223 已有整行丢失的负向用例。456240 = 460800 − 19×240，即 19 条 S64 整行丢失，符合 USB CDC TX 丢字节 | 不「修」读循环；改为可重试错误 + PAUS 降载 + 固件 TX 迭代上限修正 |
| device-sim 丢包注入 A/B | `tools/gateway/device-sim.js` 是语音网关 WS 模拟器（`--drop-after` 断连用），没有 USB 帧字节注入点 | 如实登记「device-sim 注入不可行」；改在**编解码器层**做 A/B 注入，见 §3 |

A/B 注入（`artifacts/r258/ab-drop-injection.txt`，旧代码取 `git show HEAD`）：

```
=== OLD (HEAD codec, parser_init on timeout) ===
  stream: torn A header+2 payload bytes, then first 3 bytes of B's magic, then rest of B and C
    state before timeout = 2
    parser_init: state=0 (window discarded)
    ERR bad-magic len=0
    DATA len=9
=== NEW (r258 codec, abort_frame keeps window) ===
    state before timeout = 2
    abort_frame: state=3 dropped=5
    DATA len=9
```

旧逻辑丢掉 B，新逻辑在同一注入流上直接解析 B。

## 2. 实现

### 2.1 固件收帧（`firmware/components/lume-hotreload/`）

- `include/lume_frame.h`：parser 增加 `size_t dropped_bytes`；新增
  `lume_frame_parser_take_dropped()`（读并清零）与 `lume_frame_parser_abort_frame()`。
  **线格式零改动**：magic / len / CRC / payload 布局与 LUME/LUMC/LUMB/LUMR 语义不变，
  控制帧仍只有 BACK/PAUS/RESM。
- `lume_frame.c`：坏 magic 计 4B、ST_RESYNC 每跳过 1B 计 1、empty/too-large 计 12B、
  OOM 与 bad-crc 计整帧 payload 长度。`abort_frame()` 释放 staging 后进入 RESYNC，
  保留 `sync` 窗口，因此跨 abort 边界的 magic 可继续完成。
- `lume_hotreload.c:usb_rx_task`：每批喂字节后读取并日志 `USB RX resync discarded %u
  byte(s)`；超时路径改用 `abort_frame()`，并在 abort 后**重置 `last_rx`**，避免落在
  ST_HDR 时每个空轮询都重复发 `RELOAD ERR timeout`。
- `lume_cmd.c:lume_tx_write_retry`：迭代上限从固定 `max_retries + 16` 改为
  `len + max_retries + 2`（带 INT_MAX 饱和）。旧上限在 USB 负载下把 325B 的 S64 行
  切成 >16 次短写时会误报 `shot-tx`。

### 2.2 host 传输（`tools/lume/`）

- `transport.js`：新增 opt-in `pauseWindow` / `pauseSettleMs`（默认关，mock 与旧行为
  字节一致）。开启时 `push` / `pushBytecode` / `command` / `commandReload` / `screenshot`
  用 `withPause()` 包住：raw 写 `PAUS` → 结算等待 → 操作 → `finally` raw 写 `RESM`。
  控制帧不进入重试状态、不发新帧类型。
- `transport.js:sendWithRetry`：重试判定泛化为「`err.retryable === true`，超时时再受
  `retryOnTimeout` 约束」；既有 frame-error / timeout 语义不变，新增可重试的非帧错误
  （截断截图）。
- `shot.js:decodeShot`：截断错误仍保持原文案，但置 `retryable=true` / `shotReason='truncated'`。
- `lume.js:openDevice`：USB 路径打开时传 `pauseWindow: true`；WiFi OTA 通道不动。

### 2.3 根因逐条对应

| 症状 | 根因 | 对应处置 |
|---|---|---|
| `frame rejected: bad-crc` | USB CDC RX 丢字节 → payload CRC 不匹配；codec 已有 resync，但诊断缺失，且撕裂帧场景会多丢一帧 | 丢弃字节计数 + 日志；abort 保留窗口；host 已有 RELOAD ERR bad-crc 重试 |
| `screenshot payload truncated 456240 != 460800` | USB CDC TX 丢整条 S64 行（19 × 240B），**不是** `shot.js` 读循环 bug | PAUS 降载；截断可重试（有界）；TX 迭代上限按长度计算 |
| launch ACK 超时 | 满帧率下引擎回复晚于 host 15s 窗口，或回复字节丢失后 host 只等不重试 | host `commandReload` 已有 timeout 重试；PAUS 降载；重试判定不再漏掉非帧错误 |

## 3. 测试

- 新增 `tests/usb_reliability.c` + `tests/usb_reliability.js`：编译固件同款
  `lume_frame.c`，14 项断言覆盖合法帧 / 垃圾字节 / 单字节丢失 / 撕裂半帧 / abort 保留
  窗口 / ST_HDR abort / PAUS-RESM-BACK，逐条断言 resync 与丢弃字节数。
- `tests/shot_tx.c` 增 2 项：325B S64 行按 1B/次写出仍完整，消除误报 `shot-tx`。
- `tools/lume/lume.test.js` 增 3 项：PAUS/RESM 包裹 SHOT（失败也发 RESM）、包裹 LAUNCH
  且默认零控制字节、丢失 S64 行时重试一次成功后返回完整帧（maxRetries=0 仍按 r223
  契约干净失败）。
- 23 份 guard harness 的 allowlist 追加 `lume_frame.h` / `lume_frame.c`（r257 先例），
  否则 `git diff` 守卫会误判。

## 4. 验证原始输出

全部在 `artifacts/r258/`；摘要如下。

**固件构建**：首次构建在 600s 截断于 `Linking CXX executable lume.elf`
（`idf-build.txt`），增量重跑完成（`idf-build-incremental.txt`）：

```
Generated /tmp/lume-r258-wt/firmware/build/lume.bin
lume.bin binary size 0x2e91e0 bytes. Smallest app partition is 0x640000 bytes. 0x356e20 bytes (53%) free.
Project build complete.
```

**`idf.py size`**（`idf-size.txt`）：

| 指标 | r257 基线 | r258 | 变化 |
|---|---|---|---|
| Flash Code | 2,055,248 | 2,055,420 | +172 |
| Flash Data | 855,092 | 855,204 | +112 |
| DIRAM | 247,191 | 247,199 | +8（72.33%，Remain 94,561） |
| IRAM | 16,384 | 16,384 | 0，**Remain 0 硬线未破** |
| Total image | 3,051,595 | 3,051,879 | +284 |

**其它**（原始输出见同名文件）：

- `node tests/usb_reliability.js`：`usb_reliability: 14 checks, 0 failures`
- `node tests/shot_tx.js`：`SUMMARY: 27 checks, 0 failures`
- `for t in tests/*.js; do node $t || echo "FAIL $t"; done`：0 FAIL
- `npm test --prefix tools/lume`：90 pass / 0 fail
- `lume check --no-emu examples/counter` / `examples/timer_kit`：均 `RESULT: PASS`
- `node tools/playground/build.mjs`：PASS（79 apps）；`verify.mjs`：PASS all 79
- `gen_api_docs.py --check` / `check_website.py` / `gen_examples_gallery.py --check`：全绿
- 新增手工代码行非 ASCII：0（`nonascii-check.txt`；`idf-size.txt` 的框线字符是工具输出，非代码）

## 5. 登记与未验收项

- **板上验收 pending**：真机 USB-Serial/JTAG 电气层、满帧率下的真实丢字节率、bad-crc
  复现、截图实测吞吐、PAUS 对实际帧泵的影响均**无法在本环境验收**。交付物是固件编译绿
  + host/编解码器全链路证据 + 状态机正确性证明，**不假称已修复真机问题**。
- **PAUS 语义不完整（r258 当时状态）**：只停应用 JS tick，不停 LVGL task / 面板（需
  lume-board 层改动，超出 r258 改动面）；已通过 host 窗口接出。固件侧渲染暂停窗已在
  **r259** 补齐，见 `docs/r259-report.md` 与 `docs/roadmap.md` 的 `### r259 result`。
- **device-sim 注入不可行**：无 USB 帧字节注入点；以编解码器层 A/B 注入替代，见 §1。
- **未改帧线格式、未新增帧类型、未改里程碑 checkbox、未 push**；`docs/build.md`
  cross-check 表无需变更（协议描述未变）。
