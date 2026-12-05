# r307 战报：ON 渲染器已知语义缺口收口（border stroke + button drop shadow + 圆角 feathering + RGB565 blend rounding）

基线 `origin/main` `54c90428`（r306 + fw-sync / artifacts cleanup 三个直接后代；开工前 `git fetch origin` 核对 `HEAD..origin/main` 为空，HEAD `efe83f21` 已是 origin/main 顶端，无需 ff-only merge）。全程主仓 `main`，未遇限流、未切模型。原始验证证据落在 `artifacts/r307/`。

> r310 收口：r307 的 WIP 从未提交，于 2026-12-05 在含 r309 OTA-FW/分区表变更的 HEAD 上原样恢复、重验并提交。当前基线 HEAD `c709a9f9`（r309）→ `b3cbc66e`（本轮主仓代码 commit）。§1 实证分析保留不变；§2–§5 为 r310 重跑后补齐的终局记录。

## 1. 先实证：LVGL / 应用语义量化（假设可能被推翻）

### 1.1 `lv_button` 阴影：任务书“默认暗主题 2 px 偏移阴影”的口径需要修正

- `firmware/components/lvgl/src/display/lv_display.c:115-119`：LVGL 9.3.0 默认主题由 `lv_theme_default_init(..., LV_THEME_DEFAULT_DARK, LV_FONT_DEFAULT)` 创建。
- `firmware/components/lvgl/src/lv_conf_internal.h:2553-2570`：`LV_USE_THEME_DEFAULT` 默认 1，`LV_THEME_DEFAULT_DARK` 默认 **0**；仓库 `firmware/sdkconfig` 无任何 `CONFIG_LV_*` 键、`firmware/components/lvgl/lv_conf.h` 亦未覆盖 → **Lume OFF 路径实际使用 LIGHT 主题**，不是暗主题。
- `firmware/components/lvgl/src/themes/default/lv_theme_default.c:283-288`：阴影只在 `!(flags & MODE_DARK)`（即 LIGHT 主题）下设置——**阴影确实存在**，任务书结论（要画阴影）正确，但“暗主题”因子不成立；实证口径为 LIGHT。
- 参数实证（`LV_DPI_DEF=130`，`lv_display.c` 未调 `lv_display_set_dpi`；`LV_DPX_CALC(dpi,n) = max((dpi*n+80)/160, 1)`，`lv_display.h:680-681`）：
  - `shadow_width = LV_DPX(3) = (130*3+80)/160 = 2` px
  - `shadow_offset_y = LV_DPX_CALC(130, LV_DPX(4)) = LV_DPX_CALC(130,3) = 2` px，`offset_x = 0`（默认）
  - `shadow_color = lv_palette_main(LV_PALETTE_GREY) = 0x9E9E9E`（`lv_palette.c:37-43` 第 19 项）
  - `shadow_opa = LV_OPA_50 = 128/255 ≈ 50%`
  - `radius = LV_DPX_CALC(130, 12) = 10` px（DISP_MEDIUM，480×480），但 app 的 `borderRadius` 会覆盖（如 counter = 12）。
- `lv_draw_sw_box_shadow.c:60-75`：`core_area = coords + ofs`，`shadow_area = core ± (width/2+1)`；`lv_draw_sw_box_shadow.c:82-89`：`bg_area = coords` 内缩 1 px，半径遮罩剔除按钮本体内的阴影。结论：阴影是按钮外框（含 2 px 模糊边）下移 2 px、与按钮本体求差后的可见部分；矩形近似 + 圆角遮罩即可，无需逐位复刻 `SHADOW_UPSCALE_SHIFT=6` 的角缓冲。

### 1.2 Border stroke：Lume 默认 lv_obj 无 border，app 显式设置才有

- `lume_ui_bridge.c:446-448`：VIEW 创建时强制 `border_width=0 / radius=0 / bg_opa=TRANSP`，覆盖主题的 `card` 样式（主题给所有裸 lv_obj 加 card，含 2 px border + 20 px padding，Lume 已清零）。
- `lume_ui_bridge.c:767-772`：`LUME_ATTR_BORDER_WIDTH/COLOR` 由 app 显式下发才生效。
- 实证归因：
  - `wordle` NEW 按钮 `examples/wordle/app.js:361-363` 明确 `borderWidth:1, borderColor:'#FFD78E'` → **是 app 的 1 px 边框，不是 LVGL focus style**。r306 `residual-diff-attribution.txt` 记录 NEW 按钮 405 px 差异 = 1 px 金边 + 阴影。
  - `counter` app.js 无任何 `borderWidth` → counter 残余不来自 border；其 0.80% 归 **button 阴影 + 文字 AA/blend 舍入**（待 §3 逐项量化拆分）。
  - `dashboard` tab 边框 / `launcher_grid` EDIT 边框同理为 app 显式 border（待 §3 量化）。
- LVGL 边框几何（`lv_draw_sw_border.c:54-84, 296-342`）：radius=0 时上/下/左/右各画 `width` px（内缩 `inner = outer ± width`）；radius>0 时用 outer/inner 双圆角 mask 画圆环。复刻口径：按 K3 布局盒内缩 `border_width` px 画描边，纯色 + node opacity。

### 1.3 圆角 feathering：LVGL 用 4× AA 圆 mask，非硬边

- `lv_draw_sw_mask_rect.c:83-95` + `lv_draw_sw_mask.c:352 circ_calc_aa4()`：圆角按 4× 超采样 mask 做 1 px 过渡；`lume_raster_fill_rounded_rect` 当前用整数 `isqrt` span 判定（硬边）。复刻口径：半径 >0 时 span 边界做 1 px alpha 过渡（不要求逐位对齐 AA 表）。

### 1.4 RGB565 blend：任务书“LVGL 8-bit RGB888→565 rounding”与 vendored 源码不符（重要）

- `firmware/components/lvgl/src/draw/sw/blend/lv_draw_sw_blend_to_rgb565.c:309-376`：纯色 + mask（文字 AA / border / shadow 的路径）统一走 `lv_color_16_16_mix(color16, dest, mask)`。
- `firmware/components/lvgl/src/misc/lv_color.c:316-334`：`lv_color_16_16_mix()` **直接在 5/6/5 通道内混合**，先把 8-bit mix 量化到 5-bit：`mix = (mix + 4) >> 3`（0..31），再 `ch = bg + ((fg - bg) * mix) >> 5`，**没有 8-bit RGB888 展开、没有 +16 round-to-nearest**。
- 当前 `lume_raster_blend` 用 `a/256` + `+128>>8`（5/6/5 直混，8-bit 精度）。两者差异来自 LVGL 的 5-bit mix 量化与算术右移取整；任务书描述的“8-bit blend + LVGL 同款 round-to-nearest 压回 565”**在 vendored LVGL 9.3.0 中不存在**。
- 实施决策：按任务书“先实证再动手 + 若锚点 exact% 下降则先回退 blend rounding”执行。先按任务书口径实现 8-bit 通道 blend，跑 A/B；若 exact% 不升反降，改为**实证对齐 `lv_color_16_16_mix` 的 5-bit 量化口径**再跑，最终以 A/B 数据决定并在 §5 诚实登记实际采用的口径（不强行匹配一个不存在的 8-bit LVGL 语义）。

### 1.5 r306 clip 体系复用

- `lume_render.h:32-35`：`lume_draw_cmd_t` 已有 `clip_x0/y0/x1/y1` + `has_clip`；`execute_one_clip_dst()`（`lume_render.c:999-1121`）对 5 类图元求交后设子表面 `epx` 并收紧 `mark_dirty`，tile/stripe 位一致。
- `lume_render_output.c:1754-1783` `apply_cmd_clip()` 仅在 `node_clip` 真缩窄命令盒时置 `has_clip`；`expand()` 全图元统一调用。border/shadow 新命令必须同样经此路径，超出 node bbox 的阴影与 `node_clip ∩ band` 求交，禁止绕过脏带。

## 2. 实现摘要（全部 ON-only，OFF 字节零影响）

本轮是 **WIP 原样恢复**，不是重新实现。唯一真源 `/tmp/lume-r310-wip/` 与 `/tmp/r307-saved/` 五个文件逐字节相同；按任务映射覆盖 4 个文件（`lume_render_text.c` 与 HEAD 一致，未拷贝）。覆盖前逐一 `diff -u` 审阅：

- 主仓 `lume_render_output.c` 共 7 个 hunk：新增 `border_color` 字段与 `LUME_ATTR_BORDER_COLOR` 解码、默认 `0xEEEEEE`；button 的 paint bbox 下沿 +2 px；新增 `push_border()` / `push_shadow()`（复用 r306 `apply_cmd_clip()` 的 `has_clip` 脏带裁剪）；VIEW / TEXT / BUTTON 的 `expand()` 分支调用；以及 `node_opacity = o->opacity`（静态 opacity 按 LVGL `lv_obj_set_style_opa` 口径参与 border/shadow 混合，属 r307 既定改动，非调试残留）。
- 子模块 `lume_render.h`：`lume_draw_kind_t` 末尾追加 `LUME_DRAW_BORDER` / `LUME_DRAW_SHADOW`，`lume_draw_cmd_t` 尾部追加 `int32_t border_width`（零初始化安全）；未改动既有 ID 或队列记录，`tests/bridge_protocol.c` 静态断言无需同步。
- 子模块 `lume_render.c`：`blend_a8()` / `blend_rgb565_px()` / `blend_rgb565_black_px()` 统一走 `lume_raster_mix565()`；`execute_one_clip_dst()` 新增两个图元分支，均走 `mark_dirty()` 收紧脏带。
- 子模块 `lume_raster.h`：新增 `lume_raster_round_cov_at()`（像素中心采样 8.8 定点覆盖）、`lume_raster_mix565()`（packed 5/6/5 直混，符合 §1.4 实证口径），`lume_raster_fill_rounded_rect()` 圆角行改为 1 px alpha 过渡（中间直边仍走 word-pair 快路径），新增 `lume_raster_draw_border()`（外减内覆盖圆环）与 `lume_raster_draw_shadow()`（LIGHT 主题 +2 px y 偏移、grey 50%）。

审阅结论：4 项语义齐备，**未发现半截实现或调试残留**，无需修正 WIP；在当前 HEAD（含 r309 分区表/OTA-FW 变更）上首次编译即通过，无接口签名漂移。

提交落地：子模块 `82228b4 feat(r307): border stroke, corner feathering, LVGL-exact RGB565 blend`（已 push 到 `congduan/lume-render`，保证主仓指针可解析）；主仓 `b3cbc66e feat(r307): restore ON renderer border/shadow semantics in output layer`（子模块 bump + output 层）。改动全部位于 ON-only 文件：`firmware/components/lume-ui-bridge/CMakeLists.txt:17` 仅在 `CONFIG_LUME_RENDER_ENGINE` 下编译 `lume_render_output.c`，OFF 构建不包含该翻译单元。

## 3. 像素收敛与锚点归因

当前 HEAD（`b3cbc66e`）重跑 OFF/ON esp32sim A/B，固件为 `firmware/build-r310-off-base2`（render engine OFF，`sdkconfig.r309-off`）与 `firmware/build-r310-on`（`CONFIG_LUME_RENDER_ENGINE=y`），两者均使用 r309 新分区表（sha256 `a7c54c29...d81`）。原始输出 `artifacts/r307/anchors-current-run.txt` / `anchors-current.csv`。

| app | 当前 HEAD exact% | MAE | 相对 r287 基线 | r307 终局 `pixel-ab-final*.csv` | 判定 |
|---|---:|---:|---:|---:|---|
| counter | 98.46 | 0.19 | +0.09pp | 98.46 | 与终局 WIP 完全一致 |
| dashboard | 97.53 | 0.38 | +0.31pp | 97.53 | 与终局 WIP 完全一致 |
| watchface | 99.49 | 0.06 | +0.03pp | 99.49 | ≥99%，与任务书引用一致 |
| launcher_grid | 97.81 | 0.15 | +0.31pp | 97.81 | ≥96%（scroll app） |
| wordle | 99.12 | 0.17 | **+16.13pp** | 99.12 | ≥99%，border 归因明确 |

归因说明（不推翻 §1 实证）：

- `wordle` 的 +16.13pp 与 r307 终局一致，确认 `LUME_ATTR_BORDER_COLOR` 的 1 px 金边 + 阴影语义已落地（r306 时为 98.99%，r307 后 99.12%）。
- 当前重跑的 `exact_px` / `unique_on` 与 `artifacts/r307/noblend-anchors.csv`、`pixel-ab-final.csv` 逐项相同（counter 226854/110、dashboard 224720/140、watchface 229231/56、launcher_grid 225356/394），即 **当前 HEAD 的 ON 侧像素与 r307 终局 WIP 像素完全一致**，r310 未引入渲染回归。
- 任务书引用的 `counter 99.60% / dashboard 99.39% / watchface 99.89%` 出自 `artifacts/r307/all-anchors-v2.csv`（12-04 20:43 的中间变体）；r307 最后一次 84-app 全量 sweep（`pixel-ab-final.csv`，21:03）及随后封存的 WIP 给出的就是上表数值。两者差异来自 r307 当晚的变体迭代，不是 r309/r310 造成的回退。
- **未达成项**：以封存 WIP 为唯一真源，counter 98.46% / dashboard 97.53% 低于任务书「三锚点 ≥99%」的门槛。本轮按「实施岗不重写 WIP」红线保持原样，未通过改代码追数；该门槛的后续处置（接受终局 WIP 数据，或另起一轮从 `opafix`/`all-anchors-v2` 变体中重新定稿）交由主控决策。

## 4. 全量验证证据索引

全部原始输出落在 `artifacts/r307/`（当前 HEAD 重跑文件带 `-current` 后缀；r307 原始 A/B CSV 保留）：

- **构建 / size**：`build-on-current.txt`（ON，`idf.py build && idf.py size`，EXIT 0；Flash Code `1,829,980 B`、Flash Data `620,052 B`、DIRAM `181,215 B`、IRAM `16,384 B` / Remain `0`、RTC FAST `72 B`、RTC SLOW `32 B`、Total image `2,591,335 B`、bin `2,591,456 B`）。相对 r306 ON 基线 Flash Code `1,816,488 B`，增量 **+13,492 B（< +30 KB）**；IRAM 保持 `16,384/16,384`，硬线未破。`size-off-current.txt` 为 OFF 五维（Flash Code `2,056,384 B`、Flash Data `856,148 B`、DIRAM `247,847 B`、IRAM `16,384 B`、Total `3,053,787 B`）。`firmware-sha-current.txt` 记录 ON/OFF lume.bin 与分区表 sha256。
- **双 OFF 字节审计**：`build-off-base-current.txt` / `build-off-after-current.txt` / `off-byte-audit-current.txt`。两次独立 OFF 构建（`sdkconfig.r309-off`，clean tree 与 `-dirty` tree，`git describe` 分别为 `v0.5.0-160-gb3cbc66e` / `-dirty`）均为 `3,053,904 B`；差异 73 B 全部位于 appdesc 区间（< `0x1000`）与尾部校验和/SHA-256（≥ `len-0x1000`），`outside_appdesc_and_footer=0`，payload SHA-256 两侧同为 `adc999ae0f734bae93aa3003b59696d5f2e8243c733d7eef3584aa7fb08cc317`，`PAYLOAD_BIT_EXACT=True`。
- **C sweep**：`c-sweep-current.txt`，`bash scripts/r290_c_sweep.sh` EXIT 0，17/17 harness（含 `ota_fw`、7 个 render、bridge_protocol、3 个 ON output、`canvas_*` 4 个）全部 `rc=0`。
- **子模块 CTest**：`ctest-current.txt`，重建后 7/7 Passed；`hello_ppm` EXIT 0。
- **JS / CLI / website / ASCII**：`js-sweep-current.txt`（142 harness，0 FAIL；首次 sweep 中 `tests/music_player.js` 出现一次 1 ms 计时抖动 `12003 !== 12002`，standalone 连跑 3/3 PASS 后整轮复跑 0 FAIL）、`npm-test-current.txt`（90/90 pass，0 fail）、`website-check-current.txt`（81 cards / 177 API entries 全绿）、`ascii-check-current.txt`（主仓新增 48 行、子模块新增 177 行，`NON_ASCII_ADDED_LINES=0`）。
- **锚点 A/B**：`anchors-current-run.txt` / `anchors-current.log` / `anchors-current.csv`；`anchors-abconfig-*` 为换用 `sdkconfig.r299-orig-off` 构建 OFF 侧的复核，结果逐项相同，证明 A/B 结论对 OFF 配置不敏感。
- **esp32sim 冒烟**：`emu-smoke-current.txt`，使用 r309 新分区表 + ON 固件，`RELOAD` / `<embedded-demo>` / `app eval ok` 全链路成功，TFT PNG 产出。

## 5. 诚实登记

- **三锚点门槛未达成**：以封存 WIP 为唯一真源，counter 98.46% / dashboard 97.53% < 99%；watchface 99.49% 达标。`wordle` 99.12%（+16.13pp）与 `launcher_grid` 97.81% 达标。详见 §3，未改代码追数。
- **OFF 字节口径**：审计比较的是「clean tree vs dirty tree 的两次 OFF 构建」，不是「r307 WIP 前 vs 后」。r309 的分区表/OTA 变更使 OFF bin 从 `3,053,504 B` 变为 `3,053,904 B`，但本轮改动对 OFF payload 的影响为 0 B（payload SHA-256 严格一致、`outside_appdesc_and_footer=0`）。
- **配置 quirk**：r309 新增的 `firmware/boards/waveshare_esp32_s3_touch_amoled_2_16/sdkconfig.defaults` 会在全新 configure 时给 `firmware/sdkconfig` 补上 `CONFIG_LUME_OTA_FW=y`；这属于 r309 行为，本轮构建后已把该文件还原到 HEAD 内容，未把 OTA 配置变更带到提交里。ON 构建因此包含 r309 OTA-FW 代码（解释其 instruction 数与 r307 中间变体的差异），不影响渲染像素。
- **blend 口径**：按 §1.4 实证，在 packed 5/6/5 空间直混、不做 8-bit RGB888 展开；验收以 A/B exact% 为准，未把任何 LVGL alpha 量化表逐位复制到渲染器。
- **无真机验收**：全部像素、性能、启动数据来自 esp32sim 与宿主 harness。真机显示观感、触摸手感、QSPI 时序、睡眠电流、WiFi/OTA 射频等继续 **deferred to board bring-up**，本轮不声称任何硬件验证。
- **范围边界**：未碰 `examples/`、`runtime/`、`playground`、`website` 内容，未碰 r309 OTA 相关代码，未动 milestone checkbox，未物理删除 LVGL/OFF 后端。
