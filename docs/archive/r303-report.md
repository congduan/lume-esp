# r303 战报：ON 渲染器补齐最后两族 deferred wire op（CANVAS_PATH_* + RAYCAST_*）

基线 `origin/main` `808de417`（r302 + fw-sync 三件套，父提交 `5b9b8eac`）。开工前 `git fetch origin`，`HEAD..origin/main` 与 `origin/main..HEAD` 均为空，无撞车、无需 merge；全程主仓 `main`，未遇 429，未切模型。完成后按 feat / tests+docs 分 commit，**不 push**。原始证据全部落在 `artifacts/r303/`。

## 0. 结论摘要

| 项 | 结果 |
|---|---|
| `LUME_OP_CANVAS_PATH_DEFINE/DRAW` ON 接线 | 已实现：PSRAM retained 段数组（owned）+ 逐帧回放到 canvas + 并入 r298 脏带体系 |
| `LUME_OP_RAYCAST_RENDER/BARRIER` ON 接线 | RENDER 已实现：owned 帧描述符 → canvas blit；BARRIER 沿用 r286 的 drain 侧 signal，未回退 |
| `lcd_dual` 像素收敛 | **87.84% → 97.8850%**（diff 28,014 → 4,873 / 230,400，+10.0450 pp） |
| `raycast` 像素收敛 | **8.40% → 99.2270%**（diff 210,657 → 1,781 / 230,400，+90.8270 pp） |
| 四锚点 bit-exact | counter / dashboard / watchface / launcher_grid 均 **0 / 230,400**（对 r302 基线） |
| `invaders`（r298 static layer 消费方） | 本轮 ON 前后仅 256 px 变化，无回归 |
| C sweep / JS sweep / npm test | 全 PASS（`r303_wire_ops` 8/8 断言通过） |
| OFF 字节影响 | **r303 自身零改动**：HEAD 与 r303 OFF 二进制 sha256 完全相同；对 r290 基线的历史漂移见 §5 |
| 固件 size | Flash Code +6,900 B，DIRAM +8,296 B（raycast scratch BSS 首次被链接），IRAM **16,384 / Remain 0** 硬线未破 |

## 1. 动手前实证（假设先验证）

1. **OFF/LVGL 消费端**（`firmware/components/lume-ui-bridge/lume_ui_bridge.c`）：
   - `s_path_lines[LUME_MAX_NODES][LUME_CANVAS_PATHS]` / `s_path_count` / `s_path_bytes`（L77-79）：DEFINE 接管堆数组并计入 `LUME_CANVAS_PATH_BUDGET = 32 KiB`，REDEFINE 释放旧数组，canvas 消亡时 `canvas_release_paths()`（L879）释放全部槽。
   - DRAW（L1104-1122）用 `lume_raster_line()` 把段数组画进 `s_canvas_work[id]`，`canvas_line()`（L988）只是 `lume_raster_line` 的薄封装——因此 ON 可直接复用同一光栅器，像素口径一致。
   - RAYCAST（L1804-1834）：帧描述符由引擎 `calloc` 持有，`map`/`textures` 借用；消费端把 `pixels/width/height/stride` 指向 canvas work buffer，**强制 `quality = 4`**，并 `free(frame)`；BARRIER 对引擎持有的信号量 `xSemaphoreGive`。
2. **r297 ON 接线模式**（`lume_render_output.c:1412-1475`）：IMAGE_SOURCE / SPRITE_DEFINE 在成功时 `return true` 表示 payload 所有权转入输出层，拒绝路径 `break` + `false` 让 drain 走原有 free；`lume_ui_bridge_render.c:93-99` 正是按这个 bool 决定是否 `heap_caps_free`。r303 PATH 沿用该契约。
3. **r298 静态层不变式**（`lume_render_output.c:566-605`）：`live_dyn` 是当前 canvas 上动态像素的严格超集，`RESTORE` 只回拷该集合并并入 `dirty_since_commit`。CANVAS_BATCH（L1359-1366）与 SPRITE_DRAW（L1470-1472）都逐绘制调用 `static_layer_record_dyn()`。
4. **调用面 / 预算**：`examples/lcd_dual/app.js:174-197` 每帧 `retainSegments` 两个 path（A/B），段数上限受 `LUME_CANVAS_PATH_SEG_MAX = 240` 约束、8 槽/画布、总预算 32 KiB；`examples/raycast/app.js:157` 每 40 ms 一帧 480×460 raycast（≤230,400 px），贴图 768 B、精灵 ≤8。两条路径的合法流量都远低于预算，因此超限只作保守降级。
5. **文件编译口径**：`firmware/components/lume-ui-bridge/CMakeLists.txt:11-18` 明确 OFF 只编 `lume_ui_bridge.c`，ON 编 `lume_ui_bridge_render.c` + `lume_render_output.c`。r303 的唯一固件源码改动在 ON-only 的 `lume_render_output.c`，OFF 二进制零影响。

## 2. 设计口径与实现

- **PATH 回放归属：动态绘制，不进静态层。** retained 段数组常驻输出层 path pool（PSRAM，复用 `LUME_CANVAS_PATH_BUDGET`），每帧 DRAW 回放到 `o->canvas` 并对每条线记录 `static_layer_record_dyn()`。理由：OFF 路径本身每帧从 C 重放且带 `dx/dy`，不是一次性静态像素；冻结进 `sl->px` 会让静态快照与真实回放顺序脱钩。该口径保证 r298 的零残影不变式继续成立。
- **RAYCAST 输出契约**：帧描述符保持引擎所有（drain 用 `free()` 释放），消费端只借用 map/textures；写入目标为 `o->canvas`，`stride = canvas_w`，`quality = 4`（与 OFF 的 r80 档位一致，JS 侧 `calloc` 后 quality=0 会走全列慢路径，故必须显式设置）。全画布重绘同样记入 `live_dyn`/`dirty_since_commit`。
- **BARRIER 不回退**：`lume_ui_bridge_render.c` 在 `lume_render_output_apply` 之前拦截 BARRIER 并 `xSemaphoreGive`，且不释放 engine-owned 信号量指针。r303 没有改该文件；新增 host harness 用同样的 drain 形状断言该语义。
- **显式上限与降级**：PATH 复用 `LUME_CANVAS_PATH_BUDGET`（32 KiB）+ `LUME_CANVAS_PATH_SEG_MAX`（240 段）+ 8 槽；raycast 新增 ON-only `CONFIG_LUME_RAYCAST_FRAME_MAX_PX = 480*480`（可被 Kconfig 覆盖）。超限走 `ESP_LOGE` + 丢弃 payload，返回 `false` 让 drain 释放，不写画布。入档：本轮两个目标 app 均**未触发**降级，降级路径由 `tests/r303_wire_ops.c` 白盒覆盖。
- **ABI**：`tests/bridge_protocol.c` 新增断言 `LUME_OP_RAYCAST_RENDER == 16`、`LUME_OP_RAYCAST_BARRIER == 17`，以及 path 槽数/段数/预算/`sizeof(lume_canvas_line_t) == 16`。

## 3. 像素收敛与残余 diff 归因

| App | r287 审计 | r303 改前 ON | r303 改后 ON | Δ vs r287 |
|---|---:|---:|---:|---:|
| `lcd_dual` | 87.84% | 87.8411%（28,014 diff） | **97.8850%（4,873 diff）** | **+10.0450 pp** |
| `raycast` | 8.40% | 8.5690%（210,657 diff） | **99.2270%（1,781 diff）** | **+90.8270 pp** |
| `invaders` | 95.76% | 93.9353%（13,973 diff） | 93.9640%（13,907 diff） | -1.7960 pp（本轮 ON 前后仅 +66 px 改善，非 r303 回归） |

- `lcd_dual` 残余 4,873 px 全部在 canvas 区 (84,80)-(396,371)，采样显示 OFF 为暗 ghost `(0,8,0)`、ON 为亮段 `(90,170,49)` 的**游戏状态/相位差异**：该 app 用 `Math.random()` 决定 bread/obstacle 生成，两次 8 s 仿真无法逐 pixel 同步；retained path 的 ghost 线段本身已被 ON 正确重放（截图目视 dim outline 与 lit segment 均在）。
- `raycast` 残余 1,781 px 全部在 3D canvas 内（1,781/220,800 = 0.81%），HUD/footer 区 **0/9,600** 完全一致；3D 场景已完整呈现墙面、纹理与 billboard（见 `artifacts/r303/emu-on/raycast/tft.png`）。残余来自 OFF/ON 指令数差异导致的 8 s 时点相位差（OFF core0 923.75 M vs ON 767.79 M）与 RGB565 量化，不是黑屏或 wire op 缺失。
- `invaders` 对 r287 基线的 -1.80 pp 在改前即已存在（r299-r302 的 ON 侧变更），r303 本身把 diff 从 13,973 降到 13,907，无回归。

四锚点以 r302 的 `artifacts/r302/anchors/` 为基线，counter / dashboard / watchface / launcher_grid 均 **0 / 230,400 bit-exact**，MAE 0.0000（原始输出 `artifacts/r303/pixel-scoreboard.txt`）。

## 4. 验证证据（原始输出在 `artifacts/r303/`）

1. **C sweep**：`bash scripts/r290_c_sweep.sh` → 16 个 `EXIT … rc=0`，含新并入的 `r297_payload`（allocs=10 frees=8）与 `r303_wire_ops`（allocs=11 frees=9，8 条 PASS）；`bridge_protocol` ABI 断言编译通过（`c-sweep.txt`）。
2. **JS / CLI**：`for t in tests/*.js; do node $t || echo "FAIL $t"; done` → 142 文件、**0 FAIL**（`js-sweep.txt`）；`npm test --prefix tools/lume` → **90 pass / 0 fail**（`npm-test.txt`）。
3. **esp32sim**：改前/改后 ON 与 OFF 三 app 截图、四锚点、raw 日志分别在 `emu-on-before/`、`emu-on/`、`emu-off/`；像素打分 `pixel-scoreboard.txt` / `.csv`；残余分布 `residual-diff-analysis.txt`、`residual-regions.txt`。
4. **OFF 字节审计**：见 §5。r303 自身零 OFF 影响的直接证据是两次 OFF 构建的 `lume.bin` sha256 完全相同：`off-with-r303-sha.txt` 与 `off-head-baseline-sha.txt` 均为 `ad82cd57…d130b2`（A/B 过程记录 `off-ab-stash.txt`、pristine HEAD OFF 构建 `build-off-head-base.txt`）。
5. **固件 build / size**：钦定 wrapper `idf.py build` EXIT=0（`build-off.txt`、`build-off-head-base.txt`、`build-on.txt`）。ON `idf.py size`（`size-on.txt`）：Flash Code **1,812,856 B**（r302 1,805,956，+6,900）、Flash Data 616,180 B（+1,824）、DIRAM 180,675 B（+8,296，全部来自 raycast scratch BSS 首次被链接）、IRAM **16,384 / 16,384 Remain 0**（硬线未破）、Total image **2,570,167 B**（r302 2,561,443，+8,724），与 r302 同量级。OFF 本轮 `lume.bin` 3,052,912 B（r290 基线 3,052,304 B，+608 B 为 r299-r302 历史漂移，r303 增量 0 B）。
6. **网站 / ASCII**：`python3 scripts/check_website.py` 绿（81 cards / 177 APIs，`website-check.txt`）；所有新增/修改 C/H/JS/shell 行 non-ASCII = 0（§4 扫描）。

## 5. 未达成 / 诚实登记

1. **对 `artifacts/r290/off-baseline.bin` 无法得到 `EXPECTED_OFFSETS_MATCH=True`。** 实测 `bin_len=3,052,912`、`baseline_len=3,052,304`、`outside_appdesc_and_footer=2,696,935`（`off-byte-audit.txt`）。根因不是 r303：r299 的 `7d0659ff` 改写了 `firmware/sdkconfig`（新增 `CONFIG_LUME_RENDER_*` / TE 项并默认切 ON），r302 又给 `prelude.js` 的 `__animAttr` 加了 `bg`（会改 OFF 的 `lume_scripts.c`）。这两项都在本次基线之前已落地。r303 自身用 pristine HEAD 与带 r303 改动的两次 OFF 构建做了 sha256 A/B，结论是**逐字节相同**，满足「OFF/LVGL 路径零改动」红线。若要恢复对 r290 基线的 True，须由主控决定是否在独立轮次重设 OFF 基线。
2. **未做 84-app 全量 A/B 重审。** 本轮只跑了 lcd_dual / raycast / invaders + 四锚点；`KNOWN-SIMPLIFICATIONS.md` 的 r290 条已把该项保留为下一轮独立工作，本轮不物理删除 LVGL / OFF 后端，也不改任何 roadmap milestone checkbox。
3. **`raycast` 残余 0.81% / `lcd_dual` 残余 2.12%** 未追求 100%：两者均为 8 s 终帧相位/RNG 差异，进一步压缩需要确定性种子或固定步进，超出本轮最小改动面。
4. **DIRAM +8,296 B**：来自 `lume_raycast.c` 的 480 宽静态 scratch 数组在 ON 首次被实际链接；IRAM 硬线未破、DIRAM 余量 161,085 B，不宣称任何性能收益。
5. **真机验收仍未进行**：全部像素与内存数据来自 esp32sim / host harness；面板观感、触摸、QSPI 时序、电流与 RF 仍 deferred to board bring-up。

## 6. 证据索引

- `artifacts/r303/c-sweep.txt`、`r303-wire-ops-host.txt`、`r297-payload-host.txt`
- `artifacts/r303/js-sweep.txt`、`npm-test.txt`、`website-check.txt`
- `artifacts/r303/emu-on-before/`、`emu-off/`、`emu-on/`（含四锚点 counter/dashboard/watchface/launcher_grid）
- `artifacts/r303/pixel-scoreboard.txt` / `.csv`、`residual-diff-analysis.txt`、`residual-regions.txt`
- `artifacts/r303/build-off.txt`、`build-off-head-base.txt`、`build-on.txt`、`size-on.txt`
- `artifacts/r303/off-byte-audit.txt`、`off-with-r303-sha.txt`、`off-head-baseline-sha.txt`、`off-ab-stash.txt`
