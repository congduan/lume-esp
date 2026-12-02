# r286 K5 第一刀 — lume-render 画列输出接入 firmware 显示链路（option-on 端到端）

## 0. 基线、分支与纪律

- `git fetch origin` 后 `origin/main = c0d6965`（无新远端 commit），本地 HEAD 同为 `c0d6965`。
- 新 worktree `/tmp/lume-r286-wt`，分支 `k5-bridge`（跟踪 origin/main），全程只在该 worktree 实施；未推送。
- `bash /home/ubuntu/.hermes/scripts/lume_model_guard.sh` 输出 `GUARD_RC=0`。
- 红线遵守：未改 wire 记录 / ATTR/OP ID / `lume_ui_msg_t` / align target ID；未改 `tools/`、`examples/`、`website/`、`runtime/` 非类型部分、vendored `quickjs-ng/`/`lvgl/`。新增 C 代码行均为 ASCII。

## 1. 先证后写（三项实证，原始输出 `artifacts/r286/evidence-*.txt`）

### 1a. lume-ui-bridge 的 LVGL 输出调用面（`evidence-a-lvgl-surface.txt`）

对 `firmware/components/lume-ui-bridge/lume_ui_bridge.c` 做源码级 `lv_*(` 统计（注释/字符串未剥离，是超集）：
**315 个调用点，144 个不同 token**。按调用点最多的 token 包括 `lv_color_hex`(12)、
`lv_obj_add_event_cb`(10)、`lv_obj_add_flag`/`lv_obj_delete`/`lv_obj_remove_flag`/`lv_pct`(各 7)。
按函数分组覆盖 `apply_reset`/`apply_create`/`apply_set_attr`/`apply_canvas_draw`/
`apply_canvas_batch`/`apply_image_source`/`press_cb`/`gesture_obj_cb`/`transition_*`/
`drain_timer_cb` 等。这一整面就是 option-on 需要绕开的 LVGL 输出面；本轮做法是
在 `lume_ui_bridge_drain()` 的队记录分发处按编译开关改道，而不是逐个替换 315 个调用点。

### 1b. `CONFIG_LUME_RENDER_ENGINE` 生效范围（`evidence-b-config-scope.txt`）

开关定义在 `firmware/components/lume-render/Kconfig:1`。开工时生效范围仅：
`lume-render/CMakeLists.txt:1`（SRCS 门控）、`lume-board/CMakeLists.txt:7`（`lume_touch_raw.c`）、
`lume-board/lume_board.c:58`（HAL `touch_read`）、`lume_touch.c:96`、`include/lume_board.h:12`、
`sdkconfig.lume-render:2669`。**显示/flush 链完全未门控**：`lume_display.c` 中该宏出现 0 次，
`esp_lcd_panel_io_tx_color` 在 `:371`，`lv_display_set_flush_cb` 在 `:502`；bridge 的
`CMakeLists.txt` 与 `.c` 中该宏也均为 0 次。结论：K1-K4 的画列/布局/命中代码在 option-on
构建里没有 firmware caller，符合 r285 的 `--gc-sections` 观察。

### 1c. r285 ON 构建符号链接对照（`evidence-c-on-nm.txt`）

用 `xtensa-esp-elf-nm --defined-only` 对照 r274 worktree 的基线 ON ELF
（`/tmp/lume-r274-wt/firmware/build/lume.elf`，同为 `c0d6965`，`CONFIG_LUME_RENDER_ENGINE=y`）
与各 `.obj`：`lume-render` + `lume_touch_raw` 共定义 58 个符号，ELF 中仅有 4 个同名符号，
其余 54 个被 gc-sections 丢弃。`lume_render_init/push/execute`、
`lume_layout_node_init/tree_add/render_layout`、`lume_font_*`、四个字体表、
`lume_hit_*`、`lume_render_draw_text` 全部未链接；仅 `lume_touch_raw_read/point_read`
与从 `lume_raster.h` 经 bridge canvas 路径带入的 `lume_arc_sincos` 等少数符号在 ELF 中。
（注：按符号名比较，同名 static  helper 可能与 LVGL 的符号重合，报告不把它当作精确链接证据。）
这给出接线前的尺寸基线：ON 2,062,028 / 237,479 / 16,384-0，且画列/布局/字体/命中代码几乎为零成本。
接线后预期这些符号全部进入 ELF，Flash Data 因字体表增加约 45 KB，Flash Code 增加数 KB。

## 2. 接线架构（option-on）

```
JS app -> prelude wire records (lume_ui_msg_t, 无协议改动)
       -> Queue A -> lume_ui_bridge_drain()
       -> #if CONFIG_LUME_RENDER_ENGINE: lume_render_output_apply(msg)
            -> retained node model (node_id/parent/attrs, PSRAM pool)
       -> lume_render_output_commit()
            -> lume_layout_tree (preorder, root=480x480)
            -> lume_render_layout()            [K3 整数求解]
            -> lume_draw_list (lume_render_push) [K1]
            -> lume_render_execute()           [K1 rect/arc + K2 text + image blit]
            -> 480x480 RGB565 frame            [PSRAM]
       -> lume_display_flush_rgb565()          [lume-board: 复用 CO5300 QSPI 路径,
                                                 40 行内部 DMA 带 + 字节交换 + 完成信号量]
       -> esp_lcd_panel_io_tx_color (CASET/RASET/RAMWR, quad_mode) -> CO5300/emu TFT

touch: lume_touch_raw_point_read() [K4] -> lume_hit_index_build/pointer_* [K4]
       -> press/gesture sink -> engine task -> JS onPress/onGesture
```

关键工程点（均逐条对应代码）：

1. **改道点**：`lume_ui_bridge.c` 的 drain 循环在 `#if CONFIG_LUME_RENDER_ENGINE` 下把记录送
   `lume_render_output_apply()` 并释放 owned payload，不再调用任何 `lv_*` apply；drain 末尾 commit，
   `drain_timer_cb` 每次 tick 驱动 K4 hit 管线。所有新增分支在 OFF 下编译为空。
2. **节点模型**：`lume_render_output.c` 以 node_id 为键保存 CREATE/SET_ATTR/REMOVE 状态，
   PSRAM 单次分配 594,564 B（节点/矩形/work/hit/384 条 draw cmd/整帧）。
   `LUME_ATTR_*` 逐项映射到 K3 的 `lume_layout_node_t`；未映射项登记在 KNOWN-SIMPLIFICATIONS。
3. **绘制序修正（实测发现）**：引擎按后序分配 node id（子节点先于父节点），直接按 CREATE 顺序
   入树会让父节点背景最后绘制、盖住全部子内容（首轮 emu 截图为纯背景色）。改为 `add_subtree()`
   深度优先前序入树，兄弟保持 CREATE 顺序，使 solver 下标顺序等于绘制序/z 序，也满足 K4
   `lume_hit_index_build()` 的 paint-order 假设。
4. **枚举命名冲突**：`lume_ui_bridge.h` 与 `lume_render.h` 都定义 `LUME_DRAW_RECT/ARC/TEXT`
   与 `lume_text_align_t`，不能同 TU 包含。新增内部 `lume_render_compat.h` 只在该 TU 把
   render 侧重命名为 `LUME_RKIND_*` / `lume_render_text_align_t`，宏随即 `#undef`；
   bridge 侧 canvas opcode 保持原名与 wire 值。未改任何公开 wire ID。
5. **IDF 依赖**：`lume-render` 的 K1 CMake 以 `PRIV_INCLUDE_DIRS ../lume-ui-bridge/include`
   引用 bridge 头文件，IDF 组件求解器因此未把 `REQUIRES lume-render` 传播给 bridge。
   option-on 分支显式 `PRIV_INCLUDE_DIRS ../lume-render/include` 并用
   `idf_component_get_property(... COMPONENT_LIB)` + `target_link_libraries` 直接链 `liblume-render.a`；
   OFF 下这些语句不执行。
6. **面板占用**：option-on 下 LVGL display 仍保留（panel IO、capture hooks、drain timer），
   但 `lv_timer_pause(refr_timer)` 且 `flush_cb` 直接 `lv_display_flush_ready()` 返回，
   避免空 LVGL 对象树把 lume-render 帧覆盖（实测曾观察到 LVGL 用 0x0083 全屏覆盖）。
7. **PSRAM 配置缺口**：仓库携带的 `sdkconfig.lume-render` 是 r274 快照，`CONFIG_SPIRAM` 未启用，
   该镜像连 JS runtime 都无法分配（`RELOAD ERR oom`）。为跑 emu A/B，在
   `artifacts/r286/sdkconfig.lume-render-psram` 中以当前默认 `firmware/sdkconfig` 为底、
   仅翻 `CONFIG_LUME_RENDER_ENGINE=y`；未修改仓库自带 sdkconfig 文件。

## 3. 验证（原始输出均在 `artifacts/r286/`）

### 3.1 固件双构建与尺寸

| 配置 | Flash Code (B) | Flash Data (B) | DIRAM (B) | IRAM (B) |
|---|---:|---:|---:|---:|
| OFF 默认 `sdkconfig`（K4 基线） | **2,055,728** | 855,204 | **247,191** | 16,384 / 16,384 (0 free) |
| ON `sdkconfig.lume-render`（r285 口径） | **2,063,672** | 900,268 | **202,415** | 16,384 / 16,384 (0 free) |
| ON `sdkconfig.lume-render-psram`（emu 可运行口径） | 2,057,756 | 900,372 | 212,119 | 16,384 / 16,384 (0 free) |

- **OFF 逐字节同尺寸保住**：Flash Code 2,055,728 / DIRAM 247,191 / IRAM 16,384-0，
  与简报 K4 基线完全一致；全部新增代码在 OFF 下 `#if` 掉或不进 SRCS。
  原始输出：`build-off-r286.txt`、`build-off-final.txt`。
- ON 对 r285 ON（2,062,028 / 855,100 / 237,479 / 16,384-0）增量：
  Flash Code **+1,644 B**，Flash Data **+45,168 B**（K2 字体表首次被链接），
  DIRAM **-35,064 B**（LVGL 大对象/样式代码大量 gc），IRAM 0。
  原始输出：`build-on-final.txt`（`Built target size` / rc=0）。
- 全量重编译两次因单次命令时限被 SIGTERM（94/96%），按 r45/r285 先例先单独编译
  `quickjs.c.obj`，再 `make -j4` 续跑并以 `Built target size` 收尾。
- 运行期分配（`artifacts/r286/emu-on/*/serial.log`）：PSRAM 5,386,336/5,386,688 B ->
  4,780,124/4,780,476 B，池 594,564 B；QSPI 内部 DMA 带 40 行 = 38,400 B。

### 3.2 C / JS / npm / lume check

- C sweep（`c-sweep.txt`）：`lume_render`、`lume_render_text`、`lume_render_layout`、
  `lume_render_hit`、`lume_touch_raw`、`bridge_protocol`、`canvas_aa`、
  `canvas_aa_quality`、`canvas_blit`、`canvas_prims` 逐个 `EXIT ... rc=0`（10/10）。
- JS sweep（`js-npm-lume-check.txt`，提交后最终口径）：`JS_SWEEP total=140 fail=0`。
  中间过程：未提交时 `tests/r166_guard.js` 的 HEAD-only 与 worktree diff 自测试报 1 FAIL；
  提交后暴露 compat 头未列入 ALLOWED 与计数过期，补 `63fcae0` 后 140 个 harness 全绿。
- `npm test --prefix tools/lume`：`# tests 90 / # pass 89 / # skip 1 / # fail 0`。
- `node tools/lume/lume.js check examples/counter --no-emu`：RESULT: PASS；
  同 `examples/dashboard --no-emu`：RESULT: PASS。
- 配套测试改动：`tests/lib/r166_guard.js` 的 ALLOWED 由 77 增至 80、两处 diff 计数由 53/64
  增至 54/65；`tests/lib/r274_allowed.js` 追加 7 条 K5 firmware 路径；
  `tests/r166_guard.js` 自测试计数同步更新。未改任何 ABI `_Static_assert`。

### 3.3 emu A/B 像素对照（4 个 app，同一 image/仿真器/8 秒口径）

A=默认 LVGL OFF 镜像，B=option-on（PSRAM 可运行配置）镜像；两者均用
`EMU_SKIP_BUILD=1`、`EMU_BIN=/home/ubuntu/lume/tools/emu/.cache/bin/esp32sim`、
`EMU_ROM=.../esp32s3_rev0_rom.elf`，8 次 run.sh 全部 rc=0。
产物：`artifacts/r286/emu-{off,on}/<app>/{tft.png,serial.log}`、
`emu-diff-<app>.png`（4 倍放大差异）、`pixel-ab.csv`。

| app | 完全相同的像素 | exact % | MAE (0-255) | 最大通道差 | 独特颜色 OFF/ON |
|---|---:|---:|---:|---:|---:|
| counter | 179,617 / 230,400 | 77.96% | 6.83 | 239 | 136 / 81 |
| dashboard | 222,998 / 230,400 | 96.79% | 1.07 | 239 | 134 / 106 |
| controls_demo | 211,675 / 230,400 | 91.87% | 2.82 | 238 | 74 / 46 |
| watchface | 229,047 / 230,400 | 99.41% | 0.08 | 202 | 54 / 52 |

两张代表性截图说明：counter 的标题/计数/按钮/文案全部出现，但卡片与按钮的相对位置、
圆角与字号仍有差异；dashboard 的四张卡片与三段式底部标签正确出现，圆角与间距仍有差异。
这不是 K5 完整验收的「83 app 零未解释回归」，只是本轮范围内的第一刀 A/B 证据。

### 3.4 调试过程中的实证（保留为诚实记录）

- 首轮 ON 截图纯背景：先怀疑 LVGL 覆盖，实测 `flush_cb` 仍被调用；最终定位为绘制序问题
  （父背景最后绘制），而非 QSPI 时序。相关中间日志和结论保留在本节与 KNOWN-SIMPLIFICATIONS。
- 原始 `sdkconfig.lume-render` 无 PSRAM 导致 `RELOAD ERR oom`，已用独立 artifact 配置绕过，
  未静默跳过 emu。
- worktree 的 `tools/lume/node_modules` 从主仓符号链接；注入输入沿用 run.sh 生成的
  `actions.txt`（2.5 秒后分片注入 `LUME` 帧），未把 actions 写进仓库目录。

## 4. 诚实边界

- **没有真机验收**。480×480 图像来自 esp32sim 的 CO5300 模型，不是物理面板；触摸手感、
  实际 QSPI 时序、睡眠电流、音频、WiFi 均 deferred。
- 默认 OFF 的 LVGL 行为未变（尺寸逐项一致，代码路径未改），但 option-on 的行为只证明
  「JS 树 -> wire -> bridge -> K3/K1/K2/K4 -> QSPI -> 图像」这条链在仿真器里跑通。
- 未做 M1 指令数 A/B、M3 dirty-repaint p50/p95、83 app 全量像素 diff；这些是 K5 后续范围。
- 未接的 wire op、未建模的滚动/手势、整帧 flush 与 PSRAM 一次性分配已逐条登记
  `docs/KNOWN-SIMPLIFICATIONS.md`（r286 段）。

## 5. commits（不推送）

`git log --oneline origin/main..HEAD`（本文件随最后一条 docs commit 一起提交）：

- `48abc3b` evidence(r286): bridge LVGL surface, render-engine gate scope, ON gc-sections nm
- `b1fed9b` feat(r286): wire lume-render draw-list output into option-on QSPI display path
- `ca65c02` test(r286): allow K5 firmware paths in guards and archive C sweep
- `63fcae0` test(r286): cover the compat header in guards and fix post-commit diff counts
- docs(r286): report, A/B artifacts and final verification logs（本 commit）

未推送；工作树中另有可再生的 build-on / build-on-psram 目录与 images-off / images-on
镜像副本，不作为提交内容。
