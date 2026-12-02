# r285 K4 — raw point + 逆绘制序命中 + 事件重定向（host 验证口径）

## 0. 分支与 rebase（任务 0）

- 工作树 `/tmp/lume-r274-wt`，分支 `r274-render-engine`，基线 `3a60ce6`（r283）。`git fetch origin` 后 `origin/main = 13a87e4`（r284：20 份 harness 内联 `R166_ALLOWED` 收敛为 `tests/lib/r166_guard.js`）。
- `git rebase origin/main`：24 个提交逐个重放，第 4 个 `300e989` 在 20 份 harness 上冲突（main 侧为共享模块 require，分支侧为旧内联数组）。按简报规则**以 main 的共享模块结构为准**：20 份文件取 main 版（`git checkout --ours`），分支新增条目并入共享模块。
- 实证：分支新增条目恰为 `tests/lib/r274_allowed.js` 的 13 条渲染路径；rebase 后 `gitChanged('3514c76', ['firmware/','runtime/'])` 为 47 项，其中 13 项未在新 ALLOWED 中。`tests/lib/r166_guard.js` 的 ALLOWED 由 58 → 71，`tests/r166_guard.js` 计数 34→47、45→58；`node tests/r166_guard.js` 7/7 PASS。
- 未收敛的 4 份 harness（`controls_demo` / `sd_files` / `sd_gallery` / `sntp_consumers`，路径过滤参数与 BASE 未动）仍消费分支私有 `r274_allowed.js`；`4bc7c4d` 的 `...require('./lib/r274_allowed.js')` 在 rebase 后自动落到 `controls_demo.js:26` 的 `R173_FIRMWARE`，无需手改。
- rebase 后基线全量回归：139 份 JS harness（`for t in tests/*.js; do node $t || echo FAIL $t; done`）0 FAIL；C sweep 0 FAIL；`npm test --prefix tools/lume` 0 fail。原始输出见 `artifacts/r285/baseline-js-sweep.log`、`baseline-c-sweep.log`、`baseline-npm-test-lume.log`。（K4 新增 `tests/lume_k4_touch.js` 后总数变为 140。）

## 1. 实证摸底（简报 file:line 逐个复核，假设有误先实证）

| 简报引用 | 复核结果（rebase 后当前行号） | 实证结论 |
|---|---|---|
| `docs/lume-render-design.md`「Touch and events」/「Target pipeline」第 2 条 | design.md:9-14、:28-30 | 设计只要求「raw read 独立于 indev、逆绘制序命中、存 ID/parent/hit/clip/paint order、重定向到最深 eligible 并冒泡、复用 anchor/align-target ID、保持手势阈值、三类 golden」；未要求改协议记录。 |
| `lume_touch.c:136-239,324-407` 走 indev | 当前 `lume_touch.c:164-267`（CST9220）、`:352-413`（CST816S）两个 `indev_read_cb` | 两路都把 `LUME_TOUCH_MAP_X/Y` + clamp 内联在回调里；没有独立读点函数。 |
| `lume_board.c:56-65` 缺 raw point | 当前 `lume_board.c:56-`，`hal_touch_read()` 原样返回 `LUME_BOARD_ERR_NOT_SUPPORTED` | 断言成立。 |
| `lume_ui_bridge.c:1229-1294,1365-1480` | 当前 `press_cb:1263`、`gesture_obj_cb:1361` | `press_cb` 丢弃冒泡副本（`target_obj != current_target_obj` 即 return）；`gesture_obj_cb` 的 DOWN/MOVE/UP 记录 kind=0/1/2，滚动捕获用 10px latch，`UP` 带 `cancelled`。 |
| `lume_ui_bridge.c:1322-1455,1495-1524` | `gesture_obj_cb` 滚动 latch 段、`trans_input_cb:1526` | 滚动/释放/覆盖层三类语义均有现成代码可对照。 |
| `prelude.js:1234-1243` 手势阈值 | 当前 `prelude.js:1237-1245` `GESTURE`：`tapMovePx 10 / tapMaxMs 400 / longpressMs 400 / panMinPx 12 / swipeMinPx 50 / swipeMinVel 0.1` | 成立；未改一行。 |
| `lume_ui_bridge.h:49-52,98-136` | `LUME_ALIGN_TARGET_PARENT 0` 在 :100，`LUME_ATTR_ALIGN_TARGET` 在 :75；协议 ID 最大 ATTR=58、OP=19（`tests/bridge_protocol.c` 的 `_Static_assert`） | 可直接复用，**无需新增字段**。 |

## 2. 实现与取舍

### K4.1 Board raw point（`firmware/components/lume-board/`）
- 新增 `include/lume_touch_raw.h` + `lume_touch_raw.c`：freestanding（`stdint.h`/`stddef.h` only）。帧解析逐字节照抄 `lume_touch.c:164-186` 的 CST9220 规则（ACK `frame[6]==0xAB`、非空点数 `frame[5]&0x7F`、状态 `frame[0]&0x0F==0x06`、`x=(p1<<4)|(p3>>4)`、`y=(p2<<4)|(p3&0x0F)`）。
- 校准/旋转**不重写**：以 `lume_touch_raw_map_fn` 注入板级变换，firmware 侧 glue（`lume_touch.c:117`）直接传 `LUME_TOUCH_MAP_X/Y`；host 测试则注入三块板子的原始公式（2.16 `x=V_RES-ty, y=tx`、1.75c `x=H_RES-1-tx, y=V_RES-1-ty`、1.8 identity）。这样 host 验证的是**与现路径同一公式**，不是另造一套。
- 点状态为 in/out：无触摸时 `pressed=0` 且保留 x/y（与 indev 的「保留上一个点」策略一致）；I2C 错误返回负值且不伪造点。
- `hal_touch_read()` 仅在 `CONFIG_LUME_RENDER_ENGINE=y` 时调用 raw read；默认构建保持 `NOT_SUPPORTED`，LVGL indev 回调**一行未改**。CMake 同样按开关决定是否链接 `lume_touch_raw.c`。

### K4.2 命中数据结构与逆绘制序（`firmware/components/lume-render/`）
- `lume_layout_node_t` 末尾追加 `node_id` / `hit_flags` / `paint_order` / `scroll_clip` / `hit_bounds` / `scroll_dir` / `scroll_range_v/h`；`lume_layout_node_init()` 全部清零。`lume_layout_rect_t` 定义前移（无语义变化）。
- `lume_render_hit.h/.c` 新增 `lume_hit_node_t` / `lume_hit_index_t` / `lume_hit_pointer_t`。`lume_hit_index_build()` 消费 K3 求解后的 `rects`，按祖先 bounds 求交得到 clip 后 bounds，继承最近可滚动祖先的 clip；paint order 直接取节点数组下标（K3 `tree_add` 是前序：父先于子、兄弟按序），因此逆序扫描即「从最上层往下」。
- `lume_hit_test()` 逆 paint order 找第一个 `CLICKABLE & VISIBLE` 且 bounds 含点的节点，即最深可命中节点。`lume_hit_resolve()` 沿 `BUBBLE` 链找最近带目标 flag 的 self/ancestor 并回填冒泡链。

### K4.3 事件重定向（host 层，不接 bridge）
- `lume_hit_click_target()` 复刻 `press_cb`：仅 exact target 且有 `PRESS` handler 才产出点击，冒泡副本丢弃。
- `lume_hit_pointer_down/move/up()` 复刻 `gesture_obj_cb`：DOWN 锁 target（pointer capture）与滚动候选祖先；MOVE 沿轴累计位移，**严格超过 10px** 后滚动捕获、MOVE 被抑制；UP 永远释放给锁定的 target，滚动时 `cancelled=1`。
- 顶层覆盖层带 `OVERLAY` 且无 handler 时命中它但不向 app 发事件（对照 `trans_input_cb` 空回调）。
- 阈值宏与 `prelude.js GESTURE` 逐项对齐，`tests/lume_k4_touch.js` 对两边源码做双向断言，防漂移。
- **未新增 ATTR/OP、未改 `lume_ui_msg_t` 记录布局、未改 anchor/align-target ID、未 include 到 bridge**；bridge 侧零改动，K5 才接输出。

### 取舍
- 把可测逻辑放 freestanding 层、ESP-IDF 依赖注入，是为了「host 可验证优先」，代价是 firmware glue 需要多一层函数指针（约 433 B unlinked code）。
- 命中记录单独成 `lume_hit_node_t` 而非塞进 `lume_draw_cmd_t`：与 K3 拒绝膨胀 draw command 的理由一致（一个 UI 节点可产出 0..n 个图元）。
- 未实现 LVGL 的精确 gesture 方向/速度判定（`swipeMinPx/Vel`）：K4 只锁阈值和 down/move/up 重定向；真机手势验收仍 deferred。

## 3. 验证（原始输出均在 `artifacts/r285/`）

### 3.1 新增/改动 host 测试单跑
`artifacts/r285/k4-host-tests-raw.log`：

```text
PASS parse CST9220 nibble-packed x/y matches indev formula
PASS 2.16 orientation: x = V_RES - ty, y = tx
PASS 2.16 upper-edge clamp x=479 (off-by-one preserved)
PASS 1.8 orientation: identity
PASS release clears pressed, retains last point
lume_touch_raw: 12 checks PASS
PASS reverse paint order picks deepest child over screen/list
PASS DOWN targets cell A and latches scrollable list ancestor
PASS drag past 10px latch captured by scroll: MOVE suppressed
PASS UP still releases to latched node with cancelled flag
PASS clipped-out cell cannot be hit; falls through to screen
PASS transition overlay is the topmost hit target
lume_render_hit: 19 checks PASS
PASS prelude GESTURE thresholds stay at LVGL-derived values
PASS bridge wire IDs unchanged: anchor/align-target reuse, no new attrs/ops
PASS no K4 hit code included by the bridge (K5 owns output wiring)
PASS lume_k4_touch harness: all source invariants green
PASS r166_guard: union has 77 entries and no duplicates
ALL R166 GUARD SELF-TEST CASES PASSED
```

### 3.2 全量回归
`artifacts/r285/full-verification.log`：

```text
JS_SWEEP total=140 fail=0
# fail 0
```

C sweep（K1 `lume_render.c` / K2 `lume_render_text.c` / K3 `lume_render_layout.c` / K4 `lume_render_hit.c` / `canvas_aa.c` / `bridge_protocol.c` ABI `_Static_assert` / K4 `lume_touch_raw.c`）：**0 FAIL**，全部原始输出见 `artifacts/r285/full-verification.log` 与 `baseline-c-sweep.log`（新测试段摘录：`ALL PASS: 33 checks, 0 FAIL`、`lume_render_hit: 19 checks PASS`、`lume_touch_raw: 12 checks PASS`）。`npm test --prefix tools/lume`：`# fail 0`。

中途发现 4 份未收敛 harness（`controls_demo` / `sd_files` / `sd_gallery` / `sntp_consumers`）的窄 firmware guard 看不到 K4 新文件；把同一组 6 条路径补进 `tests/lib/r274_allowed.js` 后复跑全绿（`0f352ea`）。20 份收敛 harness 的共享 guard 保持 77 条去重并集。

### 3.3 固件双构建
原始输出：`artifacts/r285/build-off-k4.txt`、`build-on-k4.txt`；归档尺寸：`k4-archive-size.txt`、`size-summary.txt`。

| 构建配置 | Flash Code (B) | Flash Data (B) | DIRAM (B) | IRAM (B) | 结论 |
|---|---:|---:|---:|---:|---|
| 默认 OFF（`sdkconfig`） | **2,055,728** | 855,204 | **247,191** | 16,384 / 16,384 | 对 K3 基线 **0 B 变化** |
| ON（`sdkconfig.lume-render`） | **2,062,028** | 855,100 | **237,479** | 16,384 / 16,384 | 对 K3 ON：Flash Code **+404 B**，DIRAM/IRAM **0 B** |

- OFF 构建 `CONFIG_LUME_RENDER_ENGINE` 未定义，K4 代码全部 `#if` 掉 / 不进 SRCS，链接与 r274/r283 基线逐字节同尺寸。
- ON 构建的 +404 B 来自 HAL `touch_read` 现在引用 `lume_touch_raw_point_read()`：`lume_touch_raw.c` unlinked 代码 116+82+235 = 433 B（含 glue）。`lume_render_hit.c`（991 B unlinked）暂无 firmware caller，`--gc-sections` 丢弃；`xtensa-esp-elf-nm build/lume.elf` 只显示 `lume_touch_raw_point_read` / `lume_touch_raw_read`。
- ON 构建首次因全量重编译超过单次命令时限，日志分两段追加到同一文件，第二段增量完成并以 `Built target size` / rc=0 收尾。

## 4. commits（不推送）

1. `26290ed` test(r285): merge branch renderer allowlist into shared r166 guard（rebase 冲突收口）
2. `3e159cb` feat(k4): raw touch point API and reverse paint-order hit pipeline
3. `783dcfb` test(k4): host golden tests for raw point and hit pipeline
4. `0f352ea` test(k4): allow K4 firmware paths in the four non-converged guards
5. 本文件与 `artifacts/r285/` 剩余产物：docs commit

## 5. 诚实边界

- **未做真机触摸验收**。所有断言都是 host C/JS harness 与固件构建/尺寸；显示方向、触摸手感、实际 I2C 帧、睡眠电流、音频、WiFi 均 deferred（`docs/KNOWN-SIMPLIFICATIONS.md`）。
- raw point 路径只在 `CONFIG_LUME_RENDER_ENGINE=y` 时接进 HAL；默认固件仍是 LVGL indev 单路径，行为未变。
- 命中层是 host 可验证的纯逻辑，**未接 bridge 输出**（K5）；wire 记录、ATTR/OP、align target ID 均未改。
- 滚动捕获 golden 只覆盖「轴候选 + 10px latch + MOVE 抑制 + UP cancelled」；LVGL 的 gesture 方向/速度、长按、双击未建模。
- 1.75c/1.8 板的 raw read firmware glue 未单独实机编译（默认板为 2.16 CST9220）；其映射公式仅在 host 层等价验证。
