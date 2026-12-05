# r311 战报：锚点残余像素逐项归因 + 收敛（counter 98.46% / dashboard 97.53% → ≥99%）

基线 `origin/main` `7dc2870e`（r310 已 push）。开工 `git fetch origin`，`HEAD..origin/main` 为空，无 fw-sync 自动 commit 需 ff-only merge。全程主仓 `main`，未遇 429、未切模型。原始输出落在 `artifacts/r311/`，未跟踪的 `artifacts/r309-otafw/` 为既有文件、本轮未动。

> r312 注记：本报告 §2.2 指出 `lume_raster_mix565()` 的注释错误声称「bit-exact replica … 0 mismatches」。r312 已把该注释与 `lume_render.c` 的两处同类措辞更正为诚实描述（仅改注释/文档，不动可执行代码，像素/构建字节不变）。见 `docs/KNOWN-SIMPLIFICATIONS.md` 的 r312 条目。

## 1. 诊断：残余像素热图（先诊断，未改代码）

### 1.1 取帧方法

使用 `scripts/r304_sweep84.py`（r287 84-app inventory + r287 基线 CSV），OFF 固件 `/tmp/lume-r310-fw-off`（`sdkconfig.r309-off`，r310 终局 OFF），ON 固件 `/tmp/lume-r310-fw-on`（当前 HEAD `firmware/sdkconfig`，`CONFIG_LUME_RENDER_ENGINE=y`）。原始输出 `artifacts/r311/anchors-current-run.txt`（从 `artifacts/r307/anchors-current-run.txt` 复现）与 `anchors-current.csv`。两帧 TFT PNG 存 `artifacts/r311/{counter,dashboard}-{off,on}-tft.png`；一次性分析脚本 `/tmp/r311_diff_analysis.py`（未入库）。

### 1.2 空间分布（原始输出 `counter/dashboard-diff-rows.txt`、`-cols.txt`、`diff-analysis-stdout.txt`）

| app | H×W | 残余像素 | exact% | MAE | max delta |
|---|---|---:|---:|---:|---:|
| counter | 480×480 | 3546 | 98.46 | 0.19 | 239 |
| dashboard | 480×480 | 5680 | 97.53 | 0.38 | 239 |

counter 的 y 行峰值带（行区间:残余像素数）：`46-93:1256`、`400-413:820`、`255-268:473`、`421-430:359`、`193-202:289`、`382-392:154`。x 列峰值：`435:30`、`235:29`、`248:27`、`231:23`、`265:23`（单列均 <31，说明不是整条竖线，而是文字/轮廓的离散 AA 点）。

dashboard 的 y 行峰值带：`371-380:770`、`390-401:724`、`184-197:680`、`127-136:656`、`294-307:596`、`237-246:563`、`326-339:561`；x 列峰值 `107:53`、`119:51`、`97:50`、`118:46`。

### 1.3 delta 幅度分组（原始输出 `-diff-hist.txt`）

| bucket | counter | dashboard |
|---|---:|---:|
| delta<=2 | 0 | 0 |
| delta=3..8 | 2288 (64.52%) | 3650 (64.26%) |
| delta=9..32 | 899 (25.35%) | 1415 (24.91%) |
| delta>32 | 359 (10.12%) | 615 (10.83%) |

**关键结论：`delta<=2` 为 0** —— 残余不是 ±1 舍入噪声，而是结构性口径差异（AA 覆盖率与 mask 混合量化）。

### 1.4 PNG 目视（`artifacts/r311/counter-diff.png`、`dashboard-diff.png`）

diff mask（原图暗化 + 差异点红色）显示红色像素集中在：

- **文字字形边缘**：counter 的 `Counter / A little daily tally / Dark / Light / TOTAL TAPS / 0 / Every touch counts / Add one / TAP TO INCREMENT`；dashboard 的四个面板标题与数值（`BATTERY / TEMPERATURE / USB POWER / UPTIME / ... / tickle / accelerometer live / x, q...`）。
- **按钮外沿与下侧阴影**：counter 的底行 `Add one` 上下边（y≈382-413）；dashboard 的 `GAUGE / TRACE / SYSTEM` 底边（y≈371-401）。
- **圆角/边框轮廓**：counter 大卡片四角（y≈118-128 / 382-392），dashboard 四个面板圆角边框。
- 无大面积背景色块差异 → 排除面板底色/opacity 合成路径。

这与 `docs/archive/r307-report.md` §1.2/§3 既有结论一致：**counter 的 `app.js` 无 `borderWidth`，残余来自 button shadow + 文字 AA/blend 舍入**，不推翻该结论。

## 2. 逐项证伪（每项单变量对照数据）

### 2.1 shadow（临时关闭，不提交）

临时在 `lume_render_output.c` 的 `case LUME_LAYOUT_NODE_BUTTON` 中把 `push_shadow()` 调用改为 `#if 0`（备份 `/tmp/r311-output.c.orig`，实验后已还原），重编 ON 固件 `/tmp/lume-r311-on-noshadow` 并跑 A/B（`artifacts/r311/expC-noshadow-run.txt`）：

| app | 有 shadow | 无 shadow | Δexact | ΔMAE |
|---|---:|---:|---:|---:|
| counter | 99.60 | 99.28 | **−0.32pp** | 0.15 → 0.37 |
| dashboard | 99.39 | 99.17 | **−0.22pp** | 0.30 → 0.46 |

关掉反而降、MAE 反而升 → **shadow 几何/alpha 口径净正确**（r307 §1.1 的 LIGHT 主题 `core_area=coords+ofs`、内缩 1px、2px 偏移、grey 0x9E9E9E/50% 语义无需再修）。残余中的按钮下沿部分属于 50% 灰阴影的 mask 量化，不是几何错位。

### 2.2 blend / LVGL-exact mix（主因）

当前 HEAD 的 `lume_raster_mix565()` 是 8-bit 通道 `+128>>8` 直混，与其自身注释声称的「bit-exact replica of `lv_color_16_16_mix`」**不符**。宿主 Python 对 11 色 × 256 alpha（30976 组）实测：与 vendored `lv_color.c:316-334` 公式不匹配 **21455 组（69.26%）**。r307 夜间保存的 `/tmp/r307_raster_lvgl_exact.h`（20:33）里有真正的 5-bit 口径：`mix=(a+4)>>3`，packed 5/6/5 内 `ch = bg + ((fg-bg)*mix>>5)`。

**实验 A/B（整体换回 LVGL-exact，`artifacts/r311/expA-lvglmix-run.txt` / `expB-anchors-run.txt`）**：

| app | 当前 HEAD | 整体 LVGL-exact | Δ |
|---|---:|---:|---:|
| counter | 98.46 / 0.19 | 99.60 / 0.15 | **+1.14pp** |
| dashboard | 97.53 / 0.38 | 99.39 / 0.30 | **+1.86pp** |
| launcher_grid | 97.81 / 0.15 | 96.48 / 0.18 | −1.33pp |
| watchface | 99.49 / 0.06 | 99.89 / 0.05 | +0.40pp |
| wordle | 99.12 / 0.17 | 99.71 / 0.15 | +0.59pp |

该结果与 `artifacts/r307/all-anchors-v2.csv`（counter 99.60 / dashboard 99.39 / launcher_grid 96.48 / watchface 99.89）逐项相同，证明 `all-anchors-v2` 变体与当前 HEAD 的**唯一代码差异就是 `lume_raster_mix565()` 的混合口径**。r307 终局 WIP 选了 `noblend`（8-bit 口径）而以 launcher_grid 为优先，正是任务书所指「中间变体比终局 WIP 更好」的来源。

**但整体换口径有副作用**：15 个曾 ≥99% app 抽查（`artifacts/r311/regression-15-apps-run.txt`）中 `clock 99.63→98.87 (−0.76)`、`clock_round 99.51→96.16 (−3.35)`、`launcher 99.08→98.74 (−0.34)`，连跑 2 次结果完全一致（`regression-recheck-{1,2}.csv`），非抖动。空间诊断（`regression-spatial.txt`）：clock_round 的 8903 个变化像素 bbox `x[16,464] y[16,464]`，即 Canvas 圆形表盘外圈（半径≈220）。

**根因**：OFF 参考侧是 LVGL 桥，但 Canvas（`arc/circle/line`）走的是与主仓 ON 侧**同一份** `lume_raster_*` 光栅器（legacy 口径）；只有文字/按钮阴影/边框在 OFF 侧走 `lv_draw_sw_blend_to_rgb565` → `lv_color_16_16_mix`。所以 LVGL-exact 只应作用于 ON 的文字与 LVGL 语义图元，Canvas 必须保留 legacy。

### 2.3 opacity（已证伪为 counter 残余来源）

`lume_render_output.c:1848-1850`：`node_opacity = o->opacity`（默认 255），`opacity = node_opacity == 255 ? 0 : ...`。counter card 的 `opacity: dim()?0.7:1` 在 A/B 时初值为 1 → `node_opacity=255` → `opacity=0`，ON 侧不进入任何额外混合路径。r307 变体 `noopacity-probe.csv`（20:44，移除 opacity 处理）counter 仍为 99.60（与 `all-anchors-v2.csv` 相同），launcher_grid 反降至 95.81（−0.67pp）。**结论：counter 残余不来自 node opacity 合成**，排除 opafix 线索中的 opacity 路径。

### 2.4 文字 AA（主因之一，与 2.2 同源）

热图 §1.4 显示文字边缘是最大残余区；counter 的 `46-93` 行带（顶部标题/按钮文字）与 `255-268`（`TOTAL TAPS`）在整体 LVGL-exact 后分别降到 679/57（`residual-attribution.txt`：旧→新 1256→679、825→57，固定 587/768 像素）。`lume_render_text.c` 的字形覆盖经 `lume_raster_put()` → `lume_raster_blend()`；文字 AA 属 LVGL 参考帧的 `lv_color_16_16_mix` 路径，因此采用 LVGL-exact 是正确口径。

### 2.5 收敛方案：ON-only 定点 LVGL-exact（实验 D）

按 §2.2 根因，把 LVGL-exact 限定在「ON 文字字形覆盖 + ON 专属 border/shadow 图元」，Canvas 与 image-A8 仍走 legacy（与 OFF 参考一致）：

- `firmware/components/lume-render/CMakeLists.txt`：`if(CONFIG_LUME_RENDER_ENGINE)` 分支内 `target_compile_definitions(${COMPONENT_LIB} PRIVATE LUME_R311_LVGL_EXACT_MIX=1)`；OFF 分支无此定义。
- 子模块 `lume_raster.h`：新增 `lume_raster_mix565_lvgl()`（`#if defined(LUME_R311_LVGL_EXACT_MIX)`）与 `lume_raster_put_lvgl()`；`draw_border()` / `draw_shadow()` 的 blended 像素在同宏下走 LVGL-exact。`fill_rounded_rect()` 与 `lume_raster_mix565()` 本身保持 legacy（Canvas 共用路径）。
- 子模块 `lume_render_text.c`：同宏下字形覆盖改调 `lume_raster_put_lvgl()`，否则保持原路径。

原始输出 `artifacts/r311/expD-targeted-run.txt` / `expD-targeted-anchors.csv`。

## 3. 收敛结果

### 3.1 五锚点 before/after（同一 OFF 固件，逐项）

| app | before exact / MAE | after exact / MAE | Δexact | 门槛 | 判定 |
|---|---:|---:|---:|---:|---|
| counter | 98.46 / 0.19 | **99.57 / 0.15** | +1.11pp | ≥99 | 达标，MAE 降 |
| dashboard | 97.53 / 0.38 | **99.34 / 0.30** | +1.81pp | ≥99 | 达标，MAE 降 |
| watchface | 99.49 / 0.06 | 99.90 / 0.05 | +0.41pp | ≥99 | 达标不退 |
| wordle | 99.12 / 0.17 | 99.69 / 0.15 | +0.57pp | ≥99 | 达标不退 |
| launcher_grid | 97.81 / 0.15 | 98.67 / 0.09 | +0.86pp | ≥96 | 达标不退 |

最终残余：`counter 993 px（99.57%）`、`dashboard 1522 px（99.34%）`，`delta<=2` 仍为 0（`final-residual-summary.txt`）。counter 残余集中在 `46-93:705`（顶部文字/按钮 AA），dashboard 集中在 `371-380:603`、`392-401:192`（底部按钮 AA/阴影）。这些是 mask 量化残点，已低于 1%，按任务门槛接受。

### 3.2 84-app 抽查（15 个曾 ≥99%，原始输出 `final-regression-15-run.txt` / `final-regression-15.csv`）

对照 `artifacts/r307/pixel-ab-final.csv`：

| app | before | after | Δ | app | before | after | Δ |
|---|---:|---:|---:|---|---:|---:|---:|
| abc123 | 99.25 | 99.63 | +0.38 | games_breakout | 99.15 | 99.57 | +0.42 |
| app_manager | 99.57 | 99.78 | +0.21 | games_snake | 99.42 | 99.81 | +0.39 |
| archive_view | 99.52 | 99.87 | +0.35 | golf | 99.23 | 99.63 | +0.40 |
| calculator | 99.11 | 99.19 | +0.08 | gravity_ball | 100.00 | 100.00 | 0.00 |
| clock | 99.63 | 99.87 | +0.24 | keyboard_demo | 99.06 | 99.69 | +0.63 |
| clock_round | 99.51 | 99.52 | +0.01 | launcher | 99.08 | 99.77 | +0.69 |
| color_demo | 99.38 | 99.90 | +0.52 | dashboard_round | 99.52 | 99.87 | +0.35 |
| flapdot | 99.56 | 99.84 | +0.28 | | | | |

**REGRESSED_APPS=0**：15/15 均不降（整体 LVGL-exact 变体的 3 项退化已被定点方案消除）。未改 A/B 阈值、未换数据集、未改参考帧。

## 4. 全量验证证据索引

- **ON 构建 / size**：`size-on-final.txt`（`firmware/sdkconfig`，`CONFIG_LUME_RENDER_ENGINE=y`，fresh build dir `/tmp/lume-r311-on-d`；r310 留在 `firmware/build` 的 OFF 缓存不能用，故按同一 sdkconfig 另起 build dir）：Flash Code **1,830,040 B**、Flash Data **620,052 B**、DIRAM **181,215 B**、IRAM **16,384 B / Remain 0**、RTC FAST **72 B**、RTC SLOW **32 B**、Total image **2,591,395 B**。相对 r310 `1,829,980 B` 增量 **+60 B（< +30 KB）**；IRAM 硬线未破。`build-on-final.log`。
- **OFF 构建 / 双 OFF 字节审计**：`build-off-final.log`（`sdkconfig.r309-off`），`off-byte-audit-final.txt`：`bin_len=3053904/3053904`、`total_diff_bytes=84`（全部在 appdesc `<0x1000` 与 footer `>=len-0x1000`）、`outside_appdesc_and_footer=0`、payload sha256 两侧同为 `adc999ae0f734bae93aa3003b59696d5f2e8243c733d7eef3584aa7fb08cc317`、`PAYLOAD_BIT_EXACT=True`。基线为 r310 clean-tree OFF，当前为 r311 dirty-tree OFF。
- **ON-only 红线**：`LUME_R311_LVGL_EXACT_MIX` 仅在 `firmware/components/lume-render/CMakeLists.txt` 的 `if(CONFIG_LUME_RENDER_ENGINE)` 分支定义；ON 构建 `compile_commands.json` 命中 3 次，OFF 构建 0 次。OFF 未包含 `lume_render_output.c` / `lume-render` 翻译单元。
- **C sweep**：`c-sweep.txt`（`bash scripts/r290_c_sweep.sh`，EXIT 0，全部 harness `rc=0`）。
- **子模块 CTest**：`ctest-build.txt` + `ctest.txt`（重建后 7/7 Passed，0 failed）。
- **JS / CLI / website / ASCII**：`js-sweep.txt`（142 harness，0 FAIL）、`npm-test.txt`（90 pass / 0 fail）、`website-check.txt`（177 API entries 全绿）、`ascii-check.txt`（`ADDED_LINES=61`、`NON_ASCII_ADDED_LINES=0`）。
- **esp32sim 冒烟**：`emu-smoke.txt`（r309 新分区表 + ON 固件，`engine recv RELOAD` / `<embedded-demo>` / `app eval ok` 全链路成功，TFT PNG 产出）。
- **诊断产物**：`{counter,dashboard}-diff-{rows,cols,hist}.txt`、`-diff.png`、`residual-attribution.txt`、`regression-spatial.txt`、`final-residual-summary.txt`；实验 CSV：`expA-lvglmix-*`、`expB-*`、`expC-noshadow-*`、`expD-targeted-*`、`regression-15-apps.csv`、`regression-recheck-{1,2}.csv`、`final-regression-15.csv`。

## 5. 诚实登记

- **残余接受**：counter 993 px（0.43%）/ dashboard 1522 px（0.66%）仍为文字 AA 与按钮阴影/边框的 mask 量化残点（`delta<=2=0` 表明是结构性口径差而非随机舍入）。两锚点 MAE 均**下降**，且 ≥99% 门槛已达成，按任务目标接受；**未通过改阈值/换数据集/改参考帧凑数**。
- **定点取舍**：LVGL-exact 只用于 ON 文字与 ON 专属 border/shadow，Canvas（arc/circle/line）与 image-A8 保留 legacy —— 因为 OFF 参考侧的 Canvas 走同一份 `lume_raster_*`，整体换口径会让 `clock_round` −3.35pp（§2.2 实证）。此取舍使 15 个曾 ≥99% app 零退化。
- **opafix 未采纳**：`opafix-anchors.csv`（counter 99.70 / dashboard 99.56）比本轮定点方案略高 0.13/0.22pp，但 r307 未留下其源码，且其 `noopacity-probe` 对照证明提升不来自 opacity 路径；按「最小 diff + 零退化」原则采用可复现的定点方案（与 `all-anchors-v2` 口径同源）。
- **shadow 口径**：r307 §1.1 的 LIGHT 语义实证保留；单变量关闭 shadow 反降，故未改 shadow 几何/alpha。
- **OFF 字节口径**：比较 r310 clean-tree OFF 与 r311 dirty-tree OFF，payload SHA-256 严格一致、`outside_appdesc_and_footer=0`（不是「r307 WIP 前后」比较）。构建过程的 `sdkconfig` 自动补 `CONFIG_LUME_OTA_FW=y` 属 r309 行为，已 `git checkout --` 还原，未入提交。
- **无真机验收**：全部像素、性能、启动数据来自 esp32sim 与宿主 harness。真机显示观感、触摸手感、QSPI 时序、睡眠电流、WiFi/OTA 射频继续 **deferred to board bring-up**，本轮不声称任何硬件验证。
- **范围边界**：未碰 `examples/`、`runtime/`、`playground`、`website` 内容，未碰 r309 OTA 相关代码，未动 milestone checkbox，未物理删除 LVGL/OFF 后端。
