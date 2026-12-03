# r295 报告：文档与静态网站全面更新（战役 K 成绩单收录与文档化收口）

> **战役 K 文档化完成声明**：战役 K（r274–r294 自研渲染引擎替代 LVGL）的代码实施、仿真验证、固件瘦身与文档/官网对外同步已全部收口。**真机验收仍为 deferred**——全部指令数、M3 帧时延、GDMA 重叠率与像素审计数据均来自 `esp32sim` 与 `idf.py size`，未声称任何真机实测结果（追踪台账见 `docs/board-acceptance.md`）。

## 1. 基线与实施范围

- **基线**：`origin/main = 26217d3`（已含 r294 代码与 `fw-sync` Run 106 同步的 `website/wasm/fw/lume.bin`），主仓 `main` 直接实施。
- **WASM 浏览器固件实证核对**（`website/wasm/fw/lume.json` + `.github/workflows/firmware.yml`）：
  - `lume.json` `_note`：`Lume real firmware (Build firmware run 106, base commit 20e5a5df). Launch: run.html?wasm&fw=lume`；
  - `website/wasm/fw/lume.bin` 大小为 `2,993,072 B`，由 `firmware.yml` 以默认 `sdkconfig.defaults`（`CONFIG_LUME_RENDER_ENGINE` 默认 `n`，即 OFF/LVGL 构建）编译。
  - 因此在官网 gallery、Playground Firmware 标签页与双语 README 的「浏览器真实固件」表述中，统一改为 **real firmware render pipeline / 真实固件渲染管线**，既消除过时的单引擎绑定措辞，也不误称当前浏览器 WASM 固件已为 LVGL-free 构建。
- **红线与纪律**：
  - 仅引用已合入 `main` 的报告与原始 CSV/构建日志，未现场编造任何数字；区间化表述优先；
  - 全文零夸大词汇（不含「碾压/crush/超越」）；
  - 全部真机 deferred 声明原样保留；
  - `docs/roadmap.md` M1–M5 里程碑定义与 checkbox 零修改；`docs/KNOWN-SIMPLIFICATIONS.md` 核对确认已由 r290/r291/r294 完整维护，本轮未重写；
  - 不重构官网结构与样式体系，仅追加 27 行 `.perf-*` 卡片样式并复用既有 `.feature-grid` / `.card`。

---

## 2. 改动清单

### 2.1 文档与 README（commit `cd3bb94`）

- `README.md` / `README.zh-CN.md`：
  - **Renderer choice / 渲染器选择**：保留 `CONFIG_LUME_RENDER_ENGINE=y` vs 默认 LVGL 回退（四类延后 wire op）的事实表述，补充 Core 0 指令缩减 `1.67–2.66×`（r294/r290）与总镜像 `-17.3%` / DIRAM `-41.1%`（r290）定位及真机 deferred 说明。
  - **Architecture / 架构**：ASCII 图 `Lume renderer or LVGL fallback · ESP-IDF` 保持不变。
  - **新增 `## Performance` / `## 性能表现` 小节**：4 条核心实测区间（Core 0 指令数、M3 帧时延与 GDMA 重叠率、固件体积与 DIRAM、84 应用像素保真与 60 FPS 快照 crossfade），逐项标注报告出处与真机验收边界。
  - **Real firmware in your browser / 浏览器中的真实固件**：`same LVGL rendering pipeline` → `real firmware rendering pipeline` / `真实固件渲染管线`。
- `docs/roadmap.md`：在 `## Rendering backlog` 的 `r290 terminal note` 后追加保守的 `r294/r295 Campaign K closure note`，不动任何里程碑定义与 checkbox。
- `docs/phase2-roadmap.md`：在 `## Phase 0 复盘` 的「引擎与基建」条目下追加一行「战役 K 终章注记（r274–r294 实施 / r295 文档化收口）」，不动任何 checkbox。

### 2.2 官网静态站点（commit `9fb2bd6`）

- `website/index.html` + `website/assets/style.css`：
  - Hero 段保留「QuickJS-NG and a native renderer behind the scenes」；
  - Gallery 段（`#screenshots`）：`same QuickJS-NG engine and LVGL pipeline` → `same QuickJS-NG engine and real firmware render pipeline`（中英双语同步）；
  - Architecture 段（`#architecture`）：保留 r290 准确的 renderer/LVGL fallback 表述，在其下方新增 `#performance` 3 张性能数字卡片（`1.7–2.7×` Core 0 指令缩减、`up to −90%` / `最高 −90%` 帧时延降幅、`−17%` 固件镜像瘦身），每卡附 GitHub blob 报告出处链接与底部真机验收待完成注记；中英切换遵循 `site.js` 叶子节点 `data-en`/`data-zh` 约定，链接不丢失。
- `website/compare.html`：第一行 Lume 列「Declarative UI framework」细化为与 README 对齐的「a selectable native renderer (recommended Lume renderer or LVGL fallback) stays hidden from apps」；完整保留 `Acceptance boundary` 真机待验收声明。
- `website/faq.html`：新增「Which renderer does Lume use? / Lume 使用什么渲染器？」问答条目，说明自研渲染器 vs 默认 LVGL 回退与真机验收边界。
- `website/playground/index.html`：Firmware 标签页说明由 `same LVGL rendering pipeline` 更新为 `real firmware rendering pipeline`（中英双语）。
- `website/guide.html`：grep 复核无过时或含糊的 LVGL/渲染器表述，保持不变。

---

## 3. 上墙数字与原始出处索引表

| 对外展示数字 / 表述 | 出现位置 | 报告出处 | 原始数据 / 构建日志 | 口径与备注 |
|---|---|---|---|---|
| **Core 0 指令缩减 1.7–2.7×**（详细 `1.67–2.28×` / `1.94–2.66×`） | `README.md`, `README.zh-CN.md`, `website/index.html`, `website/faq.html`, `docs/roadmap.md` | `docs/r294-report.md` §3.2、`docs/r290-report.md` | `artifacts/r294/m1-scoreboard.csv`（1.67×–2.28×，含 r291 60 FPS 快照过渡）；`artifacts/r290/m1-scoreboard.csv`（1.94×–2.66×，无过渡基线） | `esp32sim` 8.000 s 窗口，10 app 对照默认 OFF/LVGL；r288 后 82/82 可运行 app 全部领先 LVGL（`docs/r288-report.md`） |
| **帧时延稳态 p95 最高 −90.8%**（卡片 `up to −90%` / `最高 −90%`；稳态 p50 `watchface` 347 µs / `mario` 121 µs / `games_breakout` 267 µs；全帧 p95 −55% 至 −98.7%） | `README.md`, `README.zh-CN.md`, `website/index.html`, `website/faq.html`, `docs/roadmap.md` | `docs/r289-report.md` §3.1、`docs/r288-report.md` §3.2 | `artifacts/r289/m3-latency.csv`（0 DMA OOM 干净基线）；`artifacts/r288/m3-latency.csv`（r288 首次 M3 探针） | `CONFIG_LUME_PERF_PROFILE=y`，`esp32sim` 仿真 µs |
| **`--spi2-timing` 稳态 p50 `114–926 µs`、全屏 CPU/GDMA 重叠率 `83–92%`** | `README.md`, `README.zh-CN.md`, `website/index.html`, `docs/roadmap.md` | `docs/r294-report.md` §3.1 | `artifacts/r294/spi2-timing-compare.csv`（`mario` 114 µs / `breakout` 279 µs / `watchface` 324 µs / `speedometer` 926 µs；`first_app` `ov/min` 82.7%–91.7%） | `esp32sim --spi2-timing` 建模 40 MHz QSPI 线速（20 MB/s）；真机 QSPI 时序 deferred |
| **固件瘦身 −17%**（总镜像 `3,052,187 → 2,523,643 B`，−528,544 B / −17.3%；Flash Code `2,055,728 → 1,771,264 B`，−284,464 B / −13.8%；DIRAM `247,191 → 145,671 B`，−101,520 B / −41.1%；r294 终态总镜像 `2,533,139 B`，−519,048 B / −17.0%） | `README.md`, `README.zh-CN.md`, `website/index.html`, `website/faq.html`, `docs/roadmap.md` | `docs/r290-report.md` 五维总账、`docs/r294-report.md` §3.3 | `artifacts/r290/build-on.txt`、`artifacts/r289/build-off.txt`、`artifacts/r294/build-{off,on}.txt` | ESP-IDF v5.5.5 `idf.py size`，Waveshare ESP32-S3-Touch-AMOLED-2.16 配置 |
| **84 应用像素审计 65 个 ≥95%、15 个 `<90%` 全归因、锚点 app vs 上一轮 ON 终帧 100.0000%** | `README.md`, `README.zh-CN.md`, `website/index.html`, `docs/roadmap.md` | `docs/r287-report.md` §3、`docs/r294-report.md` §3.2 | `artifacts/r287/pixel-ab-84.csv`、`artifacts/r294/m1-scoreboard.csv` | 65/84 ≥95%、69/84 ≥90%、0 未解释回归；5 锚点 app 与 r293 ON 100.0000% 一致 |
| **原生快照 crossfade 60 FPS（过渡帧 p50 `10.5–13.5 ms`）** | `README.md`, `README.zh-CN.md`, `docs/roadmap.md` | `docs/r291-report.md` §3 | `artifacts/r291/m3-transition.csv`（6 常规 UI app 全帧 p50 `10,552–13,525 µs`，14 帧 @ 16 ms 节拍） | ON 路径原生 band-pipelined 混合，OFF 零改动 |

---

## 4. LVGL 表述前后对照审计

原始输出：`artifacts/r295/grep-before.txt`（更新前）与 `artifacts/r295/grep-after.txt`（更新后）。

| 文件与位置 | 更新前表述 | 处理决策 | 理由 |
|---|---|---|---|
| `website/index.html:151`（gallery） | `same QuickJS-NG engine and LVGL pipeline` | **已改** → `same QuickJS-NG engine and real firmware render pipeline` | 避免把浏览器/CI 仿真展示绑死在 LVGL 名称上，同时忠实反映当前 CI 默认固件为 OFF 构建 |
| `website/playground/index.html:6`（Firmware tab） | `same QuickJS-NG engine, same LVGL rendering pipeline` | **已改** → `same QuickJS-NG engine and real firmware rendering pipeline` | 同上，与首页及 README 统一口径 |
| `README.md:280` / `README.zh-CN.md:195`（Real firmware in your browser） | `same QuickJS-NG engine, same LVGL rendering pipeline` | **已改** → `same QuickJS-NG engine and real firmware rendering pipeline` | 同上 |
| `README.md:13` / `README.zh-CN.md:13`（Renderer choice） | 仅说明 `CONFIG_LUME_RENDER_ENGINE=y` 与 LVGL fallback | **保留事实 + 补性能区间** | LVGL fallback 现状属实（待补四类 wire op），补充 r294/r290 性能区间 |
| `README.md:127,132` / `README.zh-CN.md:73,77`（Why Lume） | `Traditional (C + LVGL)` | **保留** | 描述传统嵌入式开发方式，事实准确 |
| `README.md:159,165` / `README.zh-CN.md:103,109`（Architecture） | `Lume renderer or LVGL fallback` | **保留** | 准确反映双后端现状 |
| `website/index.html:320,337`（ARCHITECTURE） | `excludes LVGL ... default LVGL build remains a fallback` / `Lume renderer / LVGL fallback` | **保留** | r290 已同步准确表述，与 README 一致 |
| `website/compare.html:72`（Lume 列） | `the native render backend stays hidden` | **微调对齐** → `a selectable native renderer (recommended Lume renderer or LVGL fallback) stays hidden` | 与 README/首页口径一致，保留真机待验收声明 |
| `website/faq.html:60-63` | 原无渲染器 FAQ 条目 | **新增条目** | 直接说明自研渲染器、LVGL 回退、实测数据与真机待验收边界 |
| `website/workbench.js:48` | `panel: ['Swipe between pages on the real LVGL UI', ...]` | **保留未改** | 上游 `esp32sim` 自带 `panel` 演示固件提示文案，非 Lume 固件 |

---

## 5. 本地验证与线上 Pages 复验证据

### 5.1 本地检查（原始输出 `artifacts/r295/`）

- `python3 scripts/check_website.py`（`artifacts/r295/check-website.txt`）：
  ```text
  examples.html gallery up to date (81 cards)
  HTML pages: 8; internal href/src and anchors checked
  API: 176 catalog entries, 176 type declarations, 35 function namespaces
  API missing: none
  API invented: none
  API duplicates: none
  API signatures not found in lume.d.ts: none
  ```
- `python3 scripts/gen_api_docs.py --check`（`artifacts/r295/gen-api-docs-check.txt`）：
  `api.html is up to date with lume.d.ts (176 entries)`
- 回归抽检：`node tests/board_abi.js` PASS、`node tests/examples_gallery.js` PASS（81/81）、`node tests/playground_manifest.js` PASS（81/81）、`npm test --prefix tools/lume` 90/90 PASS。

### 5.2 GitHub Pages 部署与线上复验（硬门禁）

- **Pages workflow**：`Deploy website to Pages` run [`47090181293`](https://github.com/congduan/lume-esp/actions/runs/47090181293)（`headSha: 9fb2bd6236f20a6c8af14d35b93b1cd70fc30a7f`）→ **`completed` / `success`**（耗时 26 s，`artifacts/r295/pages-deploy.json`）。本轮未改动 `firmware/**`，故无需等待 `fw-sync`。
- **线上 `curl` 复验**（`artifacts/r295/live-curl-index.txt`）：
  - `https://congduan.github.io/lume-esp/` 命中 `real firmware render pipeline`、`id="performance"`、3 张 `.perf-value`（`1.7–2.7×` / `up to −90%` / `−17%`）与 `docs/r294-report.md` / `docs/r290-report.md` / `docs/r289-report.md` 链接；
  - 旧文案 `same QuickJS-NG engine and LVGL pipeline` 命中为 0（`OK: stale LVGL pipeline wording gone`）。
- **线上 Playwright 复验**（`artifacts/r295/live-playwright.json` + 线上实截 `artifacts/r295/live-architecture-{en,zh}.png`）：
  - `index.html` / `compare.html` / `faq.html` / `playground/index.html` 均返回 HTTP 200，`pageErrors: []`；
  - EN & ZH 切换后 3 张性能卡片标题、区间数字、6 个 GitHub 报告链接均完整渲染；
  - `compare.html` 真机验收边界声明与 `faq.html` 新增渲染器条目在线可见；
  - `playground/index.html` Firmware 面板已切换为「真实固件渲染管线」。
