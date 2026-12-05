# r306 战报：lume-render parent-box overflow clipping 补齐

基线 `origin/main` `cac0a0c2`（r305 + fw-sync 三件套）。开工前 `git fetch origin` 核对 `HEAD..origin/main` 为空；全程主仓 `main`，未遇限流、未切模型。原始验证证据全部落在 `artifacts/r306/`。

## 0. 结论摘要

| 项 | r304 基线 | r306 结果 | 变化 / 结论 |
|---|---:|---:|---|
| `keyboard_demo` OFF vs ON exact% | 81.32% (MAE 4.29) | **98.81% (MAE 0.28)** | **+17.49 pp**（`0/0`，溢出归零） |
| `wordle` OFF vs ON exact% | 82.99% (MAE 2.96) | **98.99% (MAE 0.48)** | **+16.00 pp**（`0/0`，Canvas 0 px 差异，溢出归零） |
| `controls_demo` OFF vs ON exact% | 97.81% (MAE 1.35) | **98.70% (MAE 0.12)** | **+0.89 pp**（Progress 轨道溢出顺带收口） |
| 四锚点 bit-exact（ON vs r302 & r303） | 4/4 | **4/4 = 0 / 230,400** | `counter` / `dashboard` / `watchface` / `launcher_grid` 全 `BIT_EXACT=True` |
| 静态层 + 物理消费方（`fluid_sph` / `invaders`） | 96.78% / 93.95% | **96.78% / 94.21%** | `+0.00 pp` / `+0.26 pp`（无回归） |
| 84-app 残余 `<90%` 渲染器语义缺口 | 2（`keyboard_demo`, `wordle`） | **0** | r304 登记的两项渲染器溢出缺口全部收口（仅余非渲染器 `aurora_clock`/`games_2048`） |
| C / Submodule / JS / CLI / Website | — | **全绿** | C 17/17 PASS；submodule CTest 7/7 + `hello_ppm`；JS 142/142（0 FAIL）；npm 90/90；website 81 cards / 177 APIs |
| ON 固件 size（`idf.py size`） | Total 2,570,923 B | **Total 2,574,407 B** | Flash Code **+3,484 B**，Flash Data **+0 B**，DIRAM **+0 B**，IRAM **16,384 / Remain 0**（硬线未破） |
| OFF 逐字节审计（双 OFF 构建） | — | **payload 0 B 差异** | `bin_len=3,053,456 B` (+0 B)，`outside_appdesc_and_footer=0`，payload sha256 完全一致 |
| ASCII 纪律（新增 C/JS 行） | — | **0 处非 ASCII** | `NON_ASCII_ADDED_LINES=0` |

## 1. LVGL / 应用实证与裁剪口径决定

1. **LVGL/OFF 实际裁剪语义（源码实证）：**
   - `firmware/components/lvgl/src/core/lv_refr.c:134-166`：`lv_obj_redraw()` 对所有**未设置 `LV_OBJ_FLAG_OVERFLOW_VISIBLE`** 的容器节点，无条件将子节点裁剪区设为 `layer->_clip_area ∩ obj->coords`（外盒 `[x, x+w) × [y, y+h)` 递归求交）。
   - `firmware/components/lume-ui-bridge/lume_ui_bridge.c` 从未设置 `LV_OBJ_FLAG_OVERFLOW_VISIBLE`，也从未设置 `LV_STYLE_CLIP_CORNER`；`lv_theme_default.c` 仅对 `dropdownlist`/`msgbox`/`win`/`menu`/`list_bg` 开启 `clip_corner`，而 Lume 只创建 `lv_obj`/`lv_label`/`lv_button`/`lv_canvas`/`lv_arc`/`lv_image`。
   - **口径决定**：ON 侧对所有容器父节点默认启用**纯轴对齐矩形父链累积裁剪**（`node_clip[child] = node_clip[parent] ∩ rects[parent]`），不引入圆角遮罩裁剪（与 LVGL OFF 行为严格一致；隐藏或零尺寸父节点产生空裁剪盒并连带裁空子树）。
2. **`keyboard_demo` / `wordle` 实证根因：**
   - `runtime/shell.js:341-348` 的 `Keyboard` 行容器 `row`（`View`）未显式声明 `width`/`height`，在 `alignItems:'center'` 下取 LVGL/K3 默认盒 `130×130`；4 行总高 `4×130 + 3×2 = 526 px` 远超 `Keyboard` 容器高 `206 px`，行内 10 键总宽 `~458 px` 远超 `130 px`。
   - OFF 路径下 LVGL 按 `Keyboard ∩ row` 双层矩形盒裁剪溢出的行与键；r304 前 ON 路径仅在 K3 算对了同一布局坐标，但 `lume_render_output.c` 展开 draw list 时未附带父盒裁剪，导致全部 4 行溢出绘制到全屏。

## 2. 实现摘要（100% ON-only，OFF 零影响）

1. **`lume-render` 子模块（`firmware/components/lume-render/lume-render-ext`）：**
   - `include/lume/lume_render.h`：在 `lume_draw_cmd_t` 尾部追加可选逐命令 scissor 字段 `int32_t clip_x0, clip_y0, clip_x1, clip_y1; uint8_t has_clip;`（零初始化即 `has_clip = 0`，完全向后兼容）。
   - `src/lume_render.c`：
     - `cmd_covers_opaque()`：若 `c->has_clip` 且命令裁剪盒未完整覆盖查询区域 `[cx0, cx1) × [cy0, cy1)`，返回 `0`，避免误剔除被裁区域下的底层命令。
     - `execute_one_clip_dst()`：对每条带 `has_clip` 的命令，在当前 band/stripe 裁剪区 `[cx0, cx1) × [cy0, cy1)` 上求交得到有效子表面 `[ex0, ex1) × [ey0, ey1)` 与偏移指针 `epx`，覆盖全部五类图元（`RECT` / `ROUNDED_RECT` / `ARC` / `TEXT` / `IMAGE` 含 RGB565A8），并收紧 `mark_dirty()` 到裁剪交集；整帧、分块 tile 与 r299 SRAM stripe 输出保证逐像素位一致。
2. **ON 输出层（`firmware/components/lume-ui-bridge/lume_render_output.c`，OFF 不编译此文件）：**
   - `out_pool_t` 新增 `node_clip[LUME_MAX_NODES]`（PSRAM 池内，内部 SRAM 零增量）；布局求解后由 `compute_node_clips()` 按先序遍历一次计算全树累积祖先裁剪盒。
   - `node_paint_bbox_clipped()` 与 `render_prepare_scene()`：节点绘制包围盒与脏带检测均与 `node_clip[i]` 求交，且 `changed` 纳入 `prev_bbox != curr_bb` 比较，确保父容器缩放/隐藏时旧新裁剪包围盒都被准确标脏（无残影）。
   - `node_opaque_rect()`：高 z 不透明遮挡体与 `node_clip[j]` 求交后再内缩 2 px 对齐，防止被裁剪的遮挡体误消低 z 脏带。
   - `expand()` 与 `apply_cmd_clip()`：仅当 `node_clip[i]` 实际缩窄命令原始包围盒时才置 `has_clip = 1`（正常未溢出节点零额外分支）；对带 `has_clip` 的静态层 Canvas 禁用 `cmd_direct_canvas` 直通捷径，并将 Canvas 脏矩/静态提交带约束到 `node_clip[i]`；`cmd_intersects_clip()` 同步检查命令裁剪交集。

## 3. 像素收敛与残余 diff 归因（`artifacts/r306/pixel-ab.csv`、`residual-diff-attribution.txt`）

| App | r304 exact% | r306 exact% | Delta vs r304 | r306 MAE | rc (OFF/ON) | 备注 |
|---|---:|---:|---:|---:|---|---|
| `keyboard_demo` | 81.32% | **98.81%** | **+17.49 pp** | 0.28 | 0/0 | 溢出清零；2,739 diff px 中 1,664 px `<=16/255`（文字 AA 舍入）+ 按钮默认阴影/圆角 feathering |
| `wordle` | 82.99% | **98.99%** | **+16.00 pp** | 0.48 | 0/0 | 溢出清零；Canvas 区 `0 px` 差异；键盘外侧 `0 px` 差异；残余为 HUD/`NEW` 1 px 金色边框（405 px）+ 按钮阴影/文字 AA/圆角 |
| `controls_demo` | 97.86% | **98.70%** | **+0.84 pp** | 0.12 | 0/0 | `Progress` 填充条溢出 12 px 轨道被正确裁剪 |
| `counter`（锚点） | 98.37% | **98.37%** | +0.00 pp | 0.46 | 0/0 | 对 r302 & r303 ON 均 **0/230,400 BIT_EXACT** |
| `dashboard`（锚点） | 97.22% | **97.22%** | +0.00 pp | 0.69 | 0/0 | 对 r302 & r303 ON 均 **0/230,400 BIT_EXACT** |
| `watchface`（锚点） | 99.46% | **99.46%** | +0.00 pp | 0.07 | 0/0 | 对 r302 & r303 ON 均 **0/230,400 BIT_EXACT** |
| `launcher_grid`（锚点） | 97.50% | **97.50%** | +0.00 pp | 0.50 | 0/0 | 对 r302 & r303 ON 均 **0/230,400 BIT_EXACT** |
| `fluid_sph`（物理+静态层） | 96.78% | **96.78%** | +0.00 pp | 2.44 | 0/0 | 无回归 |
| `invaders`（物理+静态层） | 93.95% | **94.21%** | +0.26 pp | 4.98 | 0/0 | 无回归（<=1.5 pp 正常快照相位差内） |

## 4. 全量验证证据索引（`artifacts/r306/`）

1. **C 宿主单测 + ABI + 子模块 CTest**：
   - `c-sweep.txt`：`bash scripts/r290_c_sweep.sh` 17/17 `EXIT ... rc=0`（含 `bridge_protocol`、新增 `lume_render` 逐命令 scissor 五图元 + tile/stripe 位一致断言、新增 `r306_parent_clip` 6 关父盒/嵌套/隐藏/动态缩放脏带/遮挡体/静态层 Canvas 测试）。
   - `lume-render-ext-tests.txt`：子模块 `tests/run_all.sh` 7/7 CTest PASS + `hello_ppm` PASS。
2. **JS / CLI / Website**：
   - `js-sweep.txt`：142/142 JS harness **0 FAIL**（另附机械维护：`tests/board_abi.js` 补齐 r304 遗漏的 `:!scripts/r304_sweep84.py` 排除项；首轮并发构建期间 `tests/clock.js` 因 CPU 抢占触发 5 ms 墙钟抖动，空载复跑全绿）。
   - `npm-test.txt`：`npm test --prefix tools/lume` **90 pass / 0 fail**。
   - `website-check.txt`：`gen_api_docs.py --check`（177 entries）+ `check_website.py`（81 cards / 177 APIs）全绿；未修改 `prelude.js`。
3. **esp32sim 对照与锚点位一致**：
   - `pixel-ab.csv` / `sweep.log` / `anchors-bit-exact.txt` / `residual-diff-attribution.txt`。
4. **固件构建、size 与双 OFF 字节审计**：
   - `build-on.txt` / `on-sha.txt`（ON `idf.py build && idf.py size` EXIT=0：Flash Code `1,816,488 B` [+3,484 B vs r305 `1,813,004 B`]，Flash Data `616,788 B` [+0 B]，DIRAM `180,675 B` [+0 B]，IRAM `16,384 / 16,384 B` Remain `0`，Total `2,574,407 B`）。
   - `build-off-base.txt` / `off-base-sha.txt` / `build-off-after.txt` / `off-after-sha.txt` / `off-byte-diff.txt` / `off-byte-audit.txt`：双独立 OFF 构建均为 `3,053,456 B`（`+0 B`），总差异仅 74 字节且 100% 落于 `esp_app_desc_t`（`cac0a0c2` vs `cac0a0c2-dirty`、编译时间戳、`app_elf_sha256`）与尾部 33 B 校验和/SHA-256；`outside_appdesc_and_footer = 0`，payload SHA-256 严格一致（`fb323c966798183bd212a41003484fdf8cc27158bd225fa9bfbe656af6b6afd8`）。
   - `ascii-check.txt`：`NON_ASCII_ADDED_LINES=0`；所有 `/tmp/r306-*` 临时构建与仿真目录已删除。

## 5. 诚实登记（范围边界与待板验项）

- **范围外视觉项未动**：border stroke、静态 `style.opacity`、LVGL 默认 `lv_button` 2 px 投影、圆角 1 px feathering、RGB565 文字 AA 舍入均不在 r306 范围，构成 `keyboard_demo`（1.19%）与 `wordle`（1.01%）的全部残余差异。
- **`shell.Keyboard` 自身行高/行宽未改**：本轮仅按职责补齐渲染器与 LVGL 一致的 parent-box overflow clipping 语义，不改 `runtime/shell.js` 或 example app 布局（若后续产品希望键盘显示完整 4 行按键，属于独立的 `shell.Keyboard` 布局修复项）。
- **无真机验收**：全部像素与性能数据来自 `esp32sim` 与宿主单测；真机 ESP32-S3 AMOLED 面板观感、触摸手感、QSPI 时序、睡眠电流、射频等继续 deferred to board bring-up。
