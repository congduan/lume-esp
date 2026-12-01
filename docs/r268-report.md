# r268 报告：战役 N5 — 官网竞品对照页

- 基线：`origin/main` `d1831f8`（2026-12-01，Merge r266）；worktree `/tmp/lume-r268-wt`，分支 `r268-compare-page`。
- guard：`bash /home/ubuntu/.hermes/scripts/lume_model_guard.sh` 输出 `GUARD: model=hy4flash-free ✓ (settings + runtime audit clean)`，EXIT=0；开工时 worktree HEAD 与 origin/main 一致且工作树干净。
- 改动面：`website/compare.html`（新增）、`website/index.html` / `website/faq.html` / `website/sitemap.xml`（各加入口）、`docs/phase2-roadmap.md`（N5 收口）、本报告、`artifacts/r268/`（验证原始输出 + i18n 冒烟脚本）。`git diff origin/main --stat -- firmware/ runtime/ tools/ examples/ playground/` 为空，故未跑 `idf.py build`。未 push。

## 1. 写页前的实证（假设可能错先实证）

| 待验证假设 | 实证方式 | 结论 |
|---|---|---|
| 站内 i18n 实现 | 读 `website/faq.html` / `guide.html` 与 `website/assets/site.js:7-50` | 双语是 HTML 属性机制：`data-en` / `data-zh` 成对出现，`apply()` 对每个 `[data-en][data-zh]` 执行 `el.textContent = el.dataset[lang]`；语言存 `localStorage`，按钮 `#lang-toggle`，`<link rel="alternate" hreflang="zh">`。**因 textContent 整体替换，被翻译元素必须是叶子节点**——表格单元格里的正文放在 `<span>`，来源脚注 `<sup><a>` 作为兄弟节点，避免切换语言时把链接吃掉 |
| `scripts/check_website.py` 管什么 | 通读 `scripts/check_website.py:14-151` | 检查站内 href/src 与锚点、每页 canonical + og:title/description/image、API 目录对 `lume.d.ts`、sitemap 文件存在性、examples 画廊新鲜度。**带 scheme/netloc 的外链被跳过**，故页面外链另做 curl 状态检查；新增页面必须写 canonical 与 OG 标签 |
| 「Toit 已闭源/被收购路线」 | 抓 `https://toit.io/` 与 `https://docs.toit.io/getstarted` | **简报中的这条已过时，本轮不采用**：官网原文为 "Free and open source. Maintained by volunteers."，Toit v2.0.0 于 2026-10-31 发布；官方仓库 LICENSE 是 LGPL-2.1。页面按实证写成「非 JS 的高级语言 / LGPL-2.1 / 可选 Artemis 付费服务」，不写闭源或收购 |
| MicroPython「无声明式 UI / 无热更新分发」 | 抓官方总览、Library Reference、REPL 文档 | 官方核心库文档是 Python 模块与硬件库；REPL 文档描述交互式输入、paste/raw-paste 模式。页面表述为「官方核心库无声明式 UI 框架」「文档描述交互式输入，而非监听文件变化的推包流程」，并注明以所链接文档为准 |
| ESP-IDF 需 C 工具链 | 抓乐鑫产品页与 Get Started | 产品页原文 "using programming languages such as C and C++"；Get Started 列出 "Toolchain to compile code for ESP32"、CMake 与 Ninja。Apache 2.0 亦出自产品页与仓库 LICENSE |
| JerryScript「无 UI 框架无工具链」 | 抓官网与 Getting Started | 官网只描述引擎与外设访问；Getting Started 需要 `gcc`/C99 编译器与 CMake，用 `tools/build.py` / `tools/run-tests.py`。页面写「引擎 + C API 参考，文档无 UI 组件集/集成设备流程」 |
| Lume 自身论断 | 读仓库 `README.md:9-11,125-137`、`docs/build.md:82-94,201-213`、`LICENSE`、`docs/board-acceptance.md` | 声明式 signals + JS/TS + 无 C 工具链 + USB 秒级推送（文档口径）+ 13 个 shell 组件 + REPL/截图/模拟器 + MIT；真机指标待测。均引到 GitHub 官方仓库文件 |

## 2. 交付内容

- `website/compare.html`：静态单文件、零依赖、零构建，复用 `assets/style.css`（`page-intro` / `callout` / `table-scroll` / `prose` / `site-footer`）与站内 en/zh 双语机制。表为 **6 维度 × 5 方案**（Lume / MicroPython / ESP-IDF / Toit / JerryScript 裸机）；每个非 Lume 单元格至少带一个来源脚注，共 **19 条来源**，全部指向官方文档或官方仓库。
- 事实纪律：页面顶部写明核验日期与「官方文档未描述的能力就直说，不猜测」；表下注明时间表述引自文档、本页未实测；底部「验收边界」按 r267 发布说明口径写明 Lume 真机指标仍按 `docs/board-acceptance.md` 待测，本表是文档级事实对照而非跑分。
- 入口：`index.html` 与 `faq.html` 各加 2 处链接（顶部导航 + footer 文档列），`sitemap.xml` 加 1 条 URL；共 10 行新增，未重排现有版式。
- ASCII 纪律：未新增任何 JS/字符串字面量；新增可见英文均为 ASCII，中文只存在于 `data-zh` 属性。唯一非 ASCII 的 `data-en` 是站点各页沿用的间隔号 `·`（与 `faq.html` footer / 各页 title 一致）。
- `docs/phase2-roadmap.md`：N5 行按 r266 标 N4 的先例补一行「对照页已建于 r268」并保留战役定义。
- **战役 N DoD 达成（文档交付口径）**：N1 脚手架与十分钟教程（r264）、N2 React 概念映射（r262）、N3 agent 指南与 prompt 模板（r263）、N4 playground lessons（r266）、N5 竞品对照页（r268）五项齐备，DoD 中「对照表与 agent 模板发布」已完成；「30 分钟不求助」是体验目标，尚无第三方用户实测证据，继续由战役 Q 的真机验收台账跟踪，不在本轮冒充已验证。

## 3. 验证（原始输出见 `artifacts/r268/`）

### 3.1 `python3 scripts/check_website.py`（`check-website.txt`）

```
examples.html gallery up to date (79 cards)
HTML pages: 8; internal href/src and anchors checked
API: 176 catalog entries, 176 type declarations, 35 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
CHECK_WEBSITE_EXIT=0
```

### 3.2 来源 URL 逐条 HEAD（`source-urls.txt`）

从 `compare.html` 的 19 个脚注自动提取 URL 后逐条 `curl -sIL`；首次 SRC10 出现一次瞬时 `HTTP=000`（非 4xx/5xx），HEAD/GET/带 UA 三种重试均为 200：

```
SRC01 HTTP=200 https://docs.micropython.org/en/latest/index.html
SRC02 HTTP=200 https://docs.micropython.org/en/latest/reference/repl.html
SRC03 HTTP=200 https://docs.micropython.org/en/latest/library/index.html
SRC04 HTTP=200 https://docs.micropython.org/en/latest/license.html
SRC05 HTTP=200 https://docs.espressif.com/projects/esp-idf/en/stable/esp32/index.html
SRC06 HTTP=200 https://docs.espressif.com/projects/esp-idf/en/stable/esp32/get-started/index.html
SRC07 HTTP=200 https://www.espressif.com/en/products/sdks/esp-idf
SRC08 HTTP=200 https://github.com/espressif/esp-idf/blob/master/LICENSE
SRC09 HTTP=200 https://toit.io/
SRC10 HTTP=000 https://docs.toit.io/getstarted   <- transient, retried below
SRC11 HTTP=200 https://github.com/toitlang/toit/blob/master/LICENSE
SRC12 HTTP=200 https://jerryscript.net/
SRC13 HTTP=200 https://jerryscript.net/getting-started/
SRC14 HTTP=200 https://github.com/jerryscript-project/jerryscript/blob/master/LICENSE
SRC15 HTTP=200 https://github.com/congduan/lume-esp/blob/main/README.md
SRC16 HTTP=200 https://github.com/congduan/lume-esp/blob/main/docs/build.md
SRC17 HTTP=200 https://github.com/congduan/lume-esp/blob/main/docs/reactivity-design.md
SRC18 HTTP=200 https://github.com/congduan/lume-esp/blob/main/LICENSE
SRC19 HTTP=200 https://github.com/congduan/lume-esp/blob/main/docs/board-acceptance.md
HTTP=200 time=0.410987s                      <- RETRY SRC10 HEAD
HTTP=200 time=1.238836s url=https://docs.toit.io/getstarted/   <- RETRY SRC10 GET
HTTP=200                                     <- RETRY SRC10 with UA
=== SUMMARY: 19/19 source URLs return HTTP 200 (SRC10 after retry); no 4xx/5xx ===
```

### 3.3 全量 JS 回归（`tests-all.txt`）

命令：`for t in tests/*.js; do node "$t" || echo "FAIL $t"; done`

```
TEST_FILES=128
OUTPUT_LINES=2265
PASS_LINES=1802
FAIL_LINES=0
REGRESSION_EXIT=0
```

### 3.4 改动面（`diff-scope.txt`）

```
=== git diff origin/main --stat -- firmware/ runtime/ tools/ examples/ playground/ ===
=== END (empty output above means no changes) ===
=== full change surface ===
 M docs/phase2-roadmap.md
 M website/faq.html
 M website/index.html
 M website/sitemap.xml
?? artifacts/r268/
?? website/compare.html
```

### 3.5 i18n 双语切换冒烟（`i18n-smoke.txt` / `i18n_smoke.py`）

站内无现成 i18n 自动化（`check_website.py` 不检查双语，`tools/simulator/verify.js` 走 Playwright 且属 `tools/` 禁改范围），因此构造了零依赖的 `artifacts/r268/i18n_smoke.py`。**放在 artifacts 而非 tests/**：本轮改动面只允许 website/docs/artifacts，tests/ 不在授权范围。脚本按 `site.js apply()` 的实际语义检查每个 `[data-en][data-zh]` 成对非空、被翻译元素为叶子节点，并打印 en → zh → en 的替换证据。

```
compare.html i18n pairs: 92
compare.html non-leaf translated elements: none
compare.html required hooks: ['hreflang-zh', 'lang-toggle', 'site-js']
RENDER h1: ENABLED=Choose your ESP32 workflow.
RENDER h1: ZH=选择你的 ESP32 开发路线。
RENDER h1: BACK_TO_EN=Choose your ESP32 workflow.
RENDER span: ENABLED=Acceptance boundary: this is a documentation-level fact table, not a benchmark. Lume board metrics remain pending in docs/board-acceptance.md; no row here claims on-device verification.
RENDER span: ZH=验收边界：本表是文档级事实对照，不是跑分。Lume 的真机指标仍按 docs/board-acceptance.md 台账待测；表中任何一行都不代表已通过真机验收。
RENDER span: BACK_TO_EN=Acceptance boundary: this is a documentation-level fact table, not a benchmark. Lume board metrics remain pending in docs/board-acceptance.md; no row here claims on-device verification.
RENDER a: ENABLED=Comparison
RENDER a: ZH=竞品对照
RENDER a: BACK_TO_EN=Comparison
compare.html entry links in index.html + faq.html: 4
index.html i18n pairs: 103
faq.html i18n pairs: 37
I18N_SMOKE: PASS
I18N_EXIT=0
```

## 4. 提交拆分

- feat：`8dfd397 feat(website): add sourced ESP32 comparison page`
- docs：本报告提交（roadmap N5 收口 + r268 报告 + artifacts），未 push。

## 5. 边界

本轮均为文档与静态站证据：官方源站的现状、站点结构与脚本回归。**不涉及任何真机验收**；Lume 的显示、触摸、功耗、射频、音频等指标仍按 `docs/board-acceptance.md` 台账待测，对照表不是跑分。
