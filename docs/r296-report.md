# r296 报告：战役 S1——独立渲染库 `lume-render` 开源建仓与子模块接入

> **证据口径**：主仓基线 `origin/main = 1b67909`；Linux ESP-IDF v5.5.5、Waveshare ESP32-S3-Touch-AMOLED-2.16 配置；所有指令数、像素对比与构建体积均来自 `esp32sim` 与 `idf.py size`，宿主机单测来自 GCC 13.3 + CMake + ASan。**真机验收仍为 deferred**，未声称任何真机实测结果。

---

## 1. 任务一：独立开源库 `github.com/congduan/lume-render`

- **仓库 URL**：https://github.com/congduan/lume-render（Public，MIT License，Copyright (c) 2026 congduan）
- **首个提交**：`c9b52c1`（39 files, 14,597 insertions）
- **仓库描述**：*Zero-malloc, integer-only, draw-list 2D render engine for MCUs. RGB565, flex layout, UTF-8 text, damage tracking. Up to 2.7× faster than LVGL with 41% less RAM.*
- **目录结构与分层**：
  - `include/lume/`：公共头（`lume_render.h`, `lume_render_font.h`, `lume_render_layout.h`, `lume_render_hit.h`, `lume_raster.h` 及短名别名 `render.h`, `text.h`, `font.h`, `layout.h`, `hit.h`, `transition.h`, `raster.h`）。
  - `src/`：纯算法实现（`lume_render.c`, `lume_render_text.c`, `lume_render_font.c`, `lume_render_fonts.c`, `lume_render_layout.c`, `lume_render_hit.c`），零 `malloc`、零浮点、零 ESP-IDF/FreeRTOS 头文件。
  - `platform/`：最小 3 注入点平台抽象接口（`lume_plat_now_us()`、`lume_plat_flush_rect()`、`lume_plat_log()` + `lume_plat_ops_t` 函数指针表 + GCC/Clang 弱符号支持）；提供宿主机实现 `platform/host/`（单调时钟、stderr 日志、帧缓冲与 P6 PPM 导出）与 ESP32-S3 异步 QSPI GDMA 环形队列参考 port `platform/esp32/`（提炼自 `lume_display_render.c`）。
  - `fonts/gen_fonts.py`：独立参数化 LVGL 字体 C 数组转 `lume_font_t` 工具（支持 `--lvgl-font-dir` / `--charset-dir` / `--output` / `--check`）。
  - `tests/`：6 个 freestanding 引擎 harness（`lume_render`, `lume_render_text`, `lume_render_layout`, `lume_render_hit`, `lume_render_transition`, `lume_damage_band`）+ `lume_platform_test` + `run_all.sh` CI 脚本。
  - `examples/hello_ppm.c`：零堆分配 480×480 仪表盘示例（Flex 布局 + 圆角卡片 + 抗锯齿圆弧 + UTF-8 文本 + Y-X 脏带 + 平台 flush → 二进制 P6 PPM）。
  - `CMakeLists.txt`：双模式构建（独立宿主机 CMake 静态库/CTest/示例 + ESP-IDF 原生组件模式）。
  - `README.md`：中英双语，含方法论概述、性能表（全部指向 `lume-esp` 已合入报告链接，区间化表述 `1.7–2.7×` / `-41% DIRAM` / `-17% image` / 84-app 像素审计）与 `esp32sim` 口径/真机 deferred 声明。
- **不搬清单（留在 `lume-esp`）**：`lume_render_output.c`、`lume_ui_bridge_render.c`、`lume_display_render.c`、`lume_touch_render.c`（Lume 专有 wire 协议编排与板级装配）。

### 本地与远端 CI 验证

- **Release (`-O2 -Wall -Wextra -Werror`)**：CTest **7/7 PASS**（0.19 s）；`hello_ppm` 输出 480×480 P6 PPM（`691,215 B`，83 种采样颜色，耗时 946 µs）。
- **ASan (`-O1 -g -fsanitize=address -fno-omit-frame-pointer`)**：CTest **7/7 PASS**（0.31 s）；`hello_ppm` 验证通过（1,502 µs）。
- **`fonts/gen_fonts.py --check`**：4 套字体（157 / 157 / 157 / 447 glyphs）与 LVGL 源逐字节一致。
- **GitHub 可见性与 CI**：`curl -sfI https://github.com/congduan/lume-render` 返回 `HTTP/2 200`；GitHub Actions `CI` workflow（`release` + `asan` 两档矩阵）运行 `4709359...` **全绿通过（23 s）**。

---

## 2. 任务二：Lume 主仓子模块接入与双构建验证

- **子模块挂载**：移除原内嵌的 11 个核心文件，执行 `git submodule add https://github.com/congduan/lume-render firmware/components/lume-render/lume-render-ext`（固定 commit `c9b52c1`），置于 `firmware/components/lume-render/` 之下以避免 ESP-IDF 在 `firmware/components/` 顶层重复发现额外组件。
- **薄封装组件**：
  - `firmware/components/lume-render/CMakeLists.txt` 改为薄封装，按 `CONFIG_LUME_RENDER_ENGINE` 门控注册 `lume-render-ext/src/*.c` 与 `include` / `include/lume`；`Kconfig` 留在主仓不动。
  - `firmware/components/lume-ui-bridge/CMakeLists.txt` 更新 `PRIV_INCLUDES` 指向子模块头目录。
  - `firmware/components/lume-ui-bridge/include/lume_raster.h` 收敛为转发头（`#include "../../lume-render/lume-render-ext/include/lume/lume_raster.h"`），确保 OFF/LVGL 桥接与所有 C host 测试路径零破坏。

### 2.1 固件双构建与五维账本

原始日志：`artifacts/r296/build-off.txt`、`artifacts/r296/off-byte-audit.txt`、`artifacts/r296/build-on.txt`、`artifacts/r296/lvgl-link-audit.txt`。

| 维度 (B) | OFF 基线 (r290/r294) | r296 OFF (子模块) | Delta | r294 ON | r296 ON (子模块) | Delta vs r294 ON | Delta vs r290 ON |
|---|---:|---:|---:|---:|---:|---:|---:|
| Flash Code | 2,055,728 | **2,055,728** | **0** | 1,781,096 | **1,781,096** | **0** | +9,832 (r291–r294) |
| Flash Data | 855,204 | **855,204** | **0** | 611,012 | **611,012** | **0** | -208 |
| DIRAM | 247,191 | **247,191** | **0** | 146,023 | **146,023** | **0** | +352 |
| IRAM | 16,384 | **16,384** | **0** | 16,384 | **16,384** | **0** | 0 |
| 总镜像 | 3,052,187 | **3,052,187** | **0** | 2,533,139 | **2,533,139** | **0** | +9,496 (r291–r294) |
| `.bin` | 3,052,304 | **3,052,304** | **0** | 2,533,264 | **2,533,264** | **0** | — |

- **OFF 字节审计**：`bin_len=3052304`, `baseline_len=3052304`, `outside_appdesc_and_footer=5`（与 `artifacts/r294/off-byte-audit.txt` 完全相同的 5 处版本/时间戳偏移 `[982569, 982684, 982728, 982841, 982889]`）。
- **ON LVGL 链接审计**：`lume-render type=LIBRARY sources=6 lvgl_reqs=0`、`lvgl type=CONFIG_ONLY sources=0`、`link_map_liblvgl_occurrences=0`、`global_lv_symbols=0`、`sdkconfig_LV_USE_entries=0`。子模块薄封装引入 **0 B** 额外开销。

### 2.2 四锚点 App 像素 Bit-Exact 门禁

原始输出：`artifacts/r296/bit-exact-4anchors.csv`。

| App | vs r290 ON | vs r291 ON | vs r294 ON | PNG 逐字节一致 (vs r294) |
|---|---:|---:|---:|---:|
| `counter` | **100.0000%** | **100.0000%** | **100.0000%** | **1** |
| `dashboard` | **100.0000%** | **100.0000%** | **100.0000%** | **1** |
| `watchface` | **100.0000%** | **100.0000%** | **100.0000%** | **1** |
| `launcher_grid` | **100.0000%** | **100.0000%** | **100.0000%** | **1** |

### 2.3 全量回归

- **C sweep**（`scripts/r290_c_sweep.sh`，`artifacts/r296/c-sweep.txt`）：全部 13 个 C harness（含 7 个指向 `lume-render-ext` 子模块的渲染 harness + `lume_touch_raw` + `bridge_protocol` + 4 个通过转发头编译的 `canvas_*` harness）全部 `EXIT rc=0`。
- **JS host harnesses**（`artifacts/r296/js-sweep.txt`）：**141/141 PASS**（0 失败；含同步后的 `tests/lume_k4_touch.js`、`tests/r166_guard.js`、`tests/board_abi.js`）。
- **CLI unit tests**（`npm test --prefix tools/lume`，`artifacts/r296/npm-test.txt`）：**90/90 PASS**。
- **`lume check` ×2**（`artifacts/r296/check-counter.txt`, `artifacts/r296/check-dashboard.txt`）：`counter`、`dashboard` 均 4/4 PASS（R1–R7 全绿）。
- **Docs/Website**（`artifacts/r296/website-check.txt`）：`gen_api_docs.py --check`（176 entries）与 `check_website.py`（8 pages, 81 cards）全绿。

---

## 3. 任务三：双仓 CI

- `congduan/lume-render`：新增 `.github/workflows/ci.yml`（`release` + `asan` 双矩阵，编译核心库 + 7 CTest harness + `hello_ppm` 渲染与 PPM 头/像素断言），首次 push 已全绿通过。
- `congduan/lume-esp`：在 `.github/workflows/{firmware.yml, tests.yml, emu.yml}` 的 `actions/checkout@v4` 均补充 `submodules: recursive`；`tests.yml` 路径过滤补充 `firmware/components/lume-render/**`、`firmware/components/lume-ui-bridge/**` 与 `.gitmodules`。
