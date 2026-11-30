# r259 报告：PAUS 语义固件侧补齐 —— 控制帧驱动的渲染暂停窗

基线 HEAD `origin/main = a195497`（2026-11-30，含 r258）；worktree
`/tmp/lume-r259-wt`，分支 `r259-paus-fw-window`。按 feat / test / docs 拆分留档，
**未 push**。本刀动了 `firmware/`，因此**已跑 `idf.py build` / `idf.py size`**；
全部原始输出在 `artifacts/r259/`。

## 1. 先证后写：简报给定的代码事实逐条核对

| 简报断言 | 实证（动刀前读码） | 处置 |
|---|---|---|
| PAUS 只停 app tick，不停 LVGL task | `lume_hotreload.c:814` → `lume_engine_post_lifecycle(LUME_EVT_PAUSE)` → prelude `__lume_pause` → `__appPaused=true`；`lvgl_task` 只看 `s_frame_paused`，当时只有 `lume_display_sleep()` 置位 | 保留现有生命周期调用，在 dispatch 处**再加**渲染暂停；不动 prelude / engine |
| `s_frame_paused` 在暂停分支跳过三件事 | `lume_board.c:197-203` 的 paused 分支 give `s_pause_ack` 后 10 ms 通知感知轮询，`continue` 之前跳过 `invalidate_all` / `capture_tick` / `lv_timer_handler` | 在 paused 分支**只补 capture 所需的两步**，正常帧路径零回退 |
| SHOT 与 capture_tick 的关键耦合 | `handle_shot`（`lume_hotreload.c:402`）调 `lume_display_capture()` 后等 `done`；完成信号 `capture_refr_event_cb` 挂在 `LV_EVENT_REFR_READY`，而 REFR_READY 只由 `lv_timer_handler()` 内的刷新周期发出。`lume_display_capture_tick()` 负责把 `s_cap_req` 变成 `s_cap_copying=true` + 全屏 invalidate | 见 §2 的取舍：选「paused 分支仍服务 capture」，新增 harness 证明窗内 SHOT 不超时 |
| host 侧 `pauseWindow` 已接 PAUS/RESM | `transport.js` 的 `withPause()` 把 **SHOT 本身也包在 PAUS/RESM 里**（`screenshot()` → `withPause(...)`）。因此「窗内来 SHOT」不是边缘情况，而是 CLI 的**常规路径** | 死锁防线是硬要求；若漏掉，所有带 pauseWindow 的截图都会撞 5 s shot-timeout |
| r258 的 dropped_bytes / abort_frame 不重做 | `lume_hotreload.c:877-901` 已有日志与 abort 路径 | 仅在 abort 路径追加一次幂等的渲染窗释放，不改帧解码 |

补充实证（不是简报原文，但决定实现细节）：

- `lv_inv_area()` 只发 `LV_EVENT_REFR_REQUEST` → `lv_timer_resume(refr_timer)`，
  **不把刷新计时器改成立即 due**（`firmware/components/lvgl/src/core/lv_refr.c:260-325`、
  `src/display/lv_display.c:1343-1346`）。因此一次 `lv_timer_handler()` 未必刷新；
  paused 分支必须**持续轮询** `capture_tick()` 返回的 pending 状态并驱动
  `lv_timer_handler()`，直到 REFR_READY 到达。本实现按 10 ms 轮询，约 4 次（≈40 ms）
  完成，远低于 `SHOT_TIMEOUT_MS=5000`。
- `lv_display_refr_timer()` 的 REFR_READY 在 `inv_p==0` 时也会发，但 capture 依赖
  `flush_cb` 的 shadow copy，所以仍由 `capture_tick()` 的全屏 invalidate 保证。

## 2. 设计与取舍

### 2.1 死锁防线：三种候选，选「paused 分支仍服务 capture」

| 方案 | 改动面 | 取舍 |
|---|---|---|
| **A. paused 分支仍服务 capture_tick + lv_timer_handler**（采用） | `lume_board.c` paused 分支 + `lume_display.c` 让 `capture_tick()` 返回 pending | 改动最小、无竞态、无死锁；窗内 SHOT 仍会渲染一帧（约 40 ms 的额外 core0 工作），但 SHOT 本来就是 debug 低频操作，且 CLI 的 `screenshot()` 恒带窗口 |
| B. SHOT 进入时临时解除暂停，完成后重暂停 | `handle_shot()` 需新增 `is_paused` / 成对 pause/resume；RESM 可能在 SHOT 中途到达，重暂停会与 RESM 竞态 | 放弃：状态竞态更难证明，且窗口语义被 SHOT 打断 |
| C. capture 改用别的完成路径（如 `lv_refr_now()`） | 绕过既有 REFR_READY 链，新增一条 completion 路径 | 放弃：引入第二套完成语义，违反「只跳 lv_timer_handler + invalidate」的最小改动原则 |

paused 分支的新逻辑：give `s_pause_ack`（保持 `lume_display_sleep()` 的握手不变）→
`lume_display_capture_tick()` 返回 pending → 若 pending 则 `lv_timer_handler()` →
10 ms 通知感知轮询。**没有 capture 时仍完全跳过渲染**，窗口降载收益不变。

### 2.2 与 `lume_display_sleep/wake` 的交互

暂停状态机集中在新增的 `firmware/components/lume-board/lume_render_pause.h`
（C11 stdatomic/stdbool，零平台依赖），由 `lume_board.c` 与 host harness 共用同一份
生产代码，杜绝「模型与实现漂移」：

- `render_window`（PAUS/RESM 拥有）与 `panel_asleep`（power 路径拥有）分开记录；
  `frame_paused` 是二者共享的单一 LVGL 读位。结束一个 owner 不会误清另一个。
- `lume_board_pause_rendering()`：置 `render_window` + `frame_paused`，`lume_lvgl_wake()`
  剪短当前 deadline sleep。**不碰 panel DCS、不写 `panel_asleep`**。PAUS 幂等。
- `lume_board_resume_rendering()`：清 `render_window`；**若 panel 正睡着则保留
  `frame_paused`**（不能通过 RESM 把面板唤醒）；否则清 `frame_paused` 并 wake。
  重复 RESM 无副作用。
- `lume_render_panel_wake_done()`（仅 `lume_display_wake()` 的 DCS sleep-out 成功后）：
  清 `panel_asleep`、清 `frame_paused`、置 `s_redraw_pending=true`、取消可能残留的
  render window —— 屏幕点亮事件优先于过期的 TX 窗口。
- **恢复渲染窗不强制全量重绘**：面板没睡、LVGL 对象状态在窗口内未改变，已有 dirty
  area 与 drain timer 在恢复后自然被处理；强制重绘只会在窗口结束瞬间多塞一帧，
  与目标（降低 core0 争用）相悖。`s_redraw_pending` 仍归 panel wake 独占。

### 2.3 断连兜底

没有 RESM 的传输窗不能永久停帧。选点（均调用同一个幂等 `lume_board_resume_rendering()`，
不会唤醒睡着的面板）：

- `usb_rx_task` 的 `USB_RX_FRAME_TIMEOUT_MS` abort 路径（cable pull / host crash）；
- `ota_handle_client()` 入口（新连接接管旧窗口）与 `done:` 标签（EOF / recv timeout）。

`SHOT` 完成本身**不**释放窗口：它只是窗口内的一次 capture，RESM 到达前窗口应保持。

### 2.4 帧格式零改动

magic / len / CRC / payload 与 LUME/LUMC/LUMB/LUMR 语义不变；控制帧仍只有
BACK/PAUS/RESM。本轮只是给已有 PAUS/RESM 补固件侧动作，`docs/build.md` cross-check
表无需变更。

## 3. 实现落点

- `firmware/components/lume-board/lume_render_pause.h`（新）：生产状态机，host 可编译。
- `lume_board.c`：用 `s_render` 替换三个散落静态位；paused 分支补 capture 服务；
  `lume_display_sleep/wake` 改用状态机过渡；新增两个公开 API；`lume_board_init()`
  显式 `lume_render_pause_init()`。
- `lume_display.c` / `lume_board_internal.h`：`lume_display_capture_tick()` 返回
  `bool`（armed/copying 为 pending），供 paused 分支驱动刷新。
- `lume_hotreload.c`：PAUS = 现有生命周期 + 渲染暂停；RESM = 渲染恢复 + 现有生命周期
  （先渲染后 app tick，避免 RESUME 时的 JS 重绘没人服务）；三处断连兜底。
- `tools/lume/transport.js`：两处 `pauseWindow` 注释同步为「app tick + LVGL frame pump」。
  `lume.test.js` 的字节级断言仍成立（线格式未变），无需改断言。

## 4. 验证（原始输出见 `artifacts/r259/`）

### 4.1 固件构建与 size

`idf.py build` 一次通过（`idf-build.txt` 尾部）：

```
[100%] Linking C object ... liblume-hotreload.a
[100%] Linking CXX executable lume.elf
Generated /tmp/lume-r259-wt/firmware/build/lume.bin
lume.bin binary size 0x2e9310 bytes. Smallest app partition is 0x640000 bytes. 0x356cf0 bytes (53%) free.
Project build complete.
```

`idf.py size`（`idf-size.txt`）：

| 指标 | r258 基线 | r259 | 增量 |
|---|---:|---:|---:|
| Flash Code | 2,055,420 | 2,055,728 | +308 |
| Flash Data | 855,204 | 855,204 | 0 |
| DIRAM | 247,199 | 247,191 | -8 |
| IRAM | 16,384 / Remain 0 | 16,384 / Remain 0 | **硬线未破** |
| Total image | 3,051,879 | 3,052,187 | +308 |

### 4.2 harness 与回归

- `node tests/r259_paus_window.js`：C 状态机 47 checks + 源码接线断言全 PASS；覆盖
  上电默认态、PAUS/RESM、幂等 PAUS（3 次）、断连兜底、面板休眠交互、窗内 SHOT
  （4 次轮询完成 vs 500 次超时上界）以及无修复时的死锁对照用例。
- 全量 `for t in tests/*.js; do node $t || echo "FAIL $t"; done`：**0 FAIL**
  （`all-tests.txt`）。为让既有的「firmware 零差异」守卫接受本刀改动，22 个 harness
  的 allowlist 增补了 5 个 lume-board 文件；`ota_consumers.js` 的变异证明用例改用
  `lume_math.c` 作为「禁止改动」的哨兵。
- `npm test --prefix tools/lume`：**90 pass / 0 fail**。
- `lume check --no-emu examples/counter`：PASS；`examples/timer_kit`：PASS。
- playground build PASS（79 apps）+ verify PASS（79 apps load at native 466）。
- `gen_api_docs.py --check` / `check_website.py` / `gen_examples_gallery.py --check`：全绿。
- 新增手工代码行非 ASCII：0（`nonascii-check.txt`）。

## 5. 收益口径与未验收项

- **可测结论**：窗口语义正确、幂等与断连兜底成立、暂停窗内 SHOT 不死锁、size 增量
  +308 B 且 IRAM 硬线不破。
- **真实丢字节率改善 deferred**：满帧率 app 运行时大块 TX 期间停渲染对 core0 争用与
  日志交织的实际改善、USB-Serial/JTAG 电气层行为，**只能板上验收**。本轮不假称已修复。
- **emu 实证不可行**：与 r258 同款口径 —— 现有 device-sim 是语音网关 WS 模拟器，
  没有 USB 帧字节注入点，无法做设备级「窗口内截图」smoke。以 **host 生产状态机
  C 层 A/B**（有修复 vs 去掉 paused-branch 刷新的对照死锁用例）替代。
- 未改帧线格式、未新增帧类型、未碰 vendored / prelude / ui-bridge ABI / website、
  未改里程碑 checkbox、未 push。
