# r307 战报：ON 渲染器已知语义缺口收口（border stroke + button drop shadow + 圆角 feathering + RGB565 blend rounding）

基线 `origin/main` `54c90428`（r306 + fw-sync / artifacts cleanup 三个直接后代；开工前 `git fetch origin` 核对 `HEAD..origin/main` 为空，HEAD `efe83f21` 已是 origin/main 顶端，无需 ff-only merge）。全程主仓 `main`，未遇限流、未切模型。原始验证证据落在 `artifacts/r307/`。

> 本文件为实施中草稿；§3 起的 before/after 数据待每轮 sweep 后补齐（红线条目以“诚实登记”为准）。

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

（待实施后补齐：子模块 commit / 主仓 bump / 各命令与 attr 改动点）

## 3. 像素收敛与锚点归因

（待每轮 sweep 后补齐：4 项 before/after exact%、锚点四格表、逐项回退归因登记）

## 4. 全量验证证据索引

（待补齐：C sweep / CTest / JS / CLI / website / 双 OFF 字节审计 / size / 性能）

## 5. 诚实登记

（待补齐：未达成项、降级口径、范围边界、无真机验收）
