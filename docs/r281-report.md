# r281 报告：KNOWN-SIMPLIFICATIONS 周期性复审（散点池第 5 项）

基线：`origin/main 455cb5b`（docs(r272)）。开工前 `git fetch origin` 无新远端 commit，主仓 `main` 工作树干净。本轮零代码改动，只动 `docs/KNOWN-SIMPLIFICATIONS.md`、`docs/phase2-roadmap.md`、本报告与 `artifacts/r281/`。

## 复审口径

全文通读 `docs/KNOWN-SIMPLIFICATIONS.md` 的 164 个 `##` 条目（不含本轮新增的摘要节）。逐条分类：

- **A**：结论仍成立 / 历史快照口径明确 → 不动。
- **B**：已被后续轮解决或实证推翻 → 原条目末尾追加 `> **r281 复审**：已被 rN 解决/推翻，证据：…`，原文不改写。
- **C**：带重启/触发条件的暂缓项 → 核对条件；未触发追加「重启条件未触发，维持暂缓」；已触发则升级说明并立项散点池。
- **D**：登记描述与当前代码/后续实证矛盾 → 条目内修正并注明 `r281 复审修正` 与证据。

判定只采信实证（后续 `docs/r*-report.md` 结论行、当前代码文件+行号、宿主/模拟输出）；拿不准一律归 A。完整逐条分类表见 `artifacts/r281/00-classification.md`。

## 分类统计

| 分类 | 条数 | 处置 |
|---|---|---|
| A | 149 | 不动 |
| B | 11 | 追加复审注记，原文保留 |
| C | 3 | 2 条维持暂缓，1 条已触发并立项 |
| D | 1 | 条目内修正 |

合计 164 条。

## B 类逐条（11 条，均已解决/推翻）

| 条目 | 一句话结论 | 证据 |
|---|---|---|
| r46（C2 子项） | 「真快照 crossfade 放弃」的两项前提被推翻且已实施 | r251 PSRAM 台账 `artifacts/r251/psram-peak-ledger.md`（22.74% ≥ 20%）、`lv_conf.h:14` `LV_USE_SNAPSHOT 1`；r252 `lume_ui_bridge.c:1541-1590`、`lume_engine.c:4786-4840`，commit `cca8185`/`b94d5f9` |
| r84 | 「gallery 缩略未接入」已由 r85 落地 | `examples/image_gallery/app.js:101-102,169-185` 的 `lume.image.decode(bytes,96,76)` → `Canvas.retainImage` |
| r126 | 「须另刀把 image_gallery 加入 playground」已由 r127 兑现 | `tools/playground/build.mjs:14` 含 `'image_gallery'`；r127 节 45 bundles/sources |
| r139 | 「denials=0 未证实」已由 r140 收口 | `tools/emu/check_oom_inject.py:129-131` 断言 `[1-9]\d* denials`，r140 实跑 `after 6 denials` |
| r146（Part B） | 「Board HAL 留独立固件刀」已由 r147 实施 | `firmware/components/lume-board-hal/` 三件套已存在，四 op 返回 -1，size 增量 0 B |
| r148 | 「完整解锁仍需真实 Wordle app」已由 r149（+r165 每日一题）解决 | `examples/wordle/app.js`；`docs/roadmap.md:976` P2 行「原 🔴 blocked 缺口已解除」 |
| r149 | 「键级染色缺口、须另起 runtime 刀」已由 r153 解决 | `runtime/shell.js:290-304,362-373` 的 `keyStates`/`KEY_STATE_TINTS`；`examples/wordle/app.js:262-268,373`；自绘字母条已删 |
| r193 | 「存量替换留后续刀」已由 r194 完成、r198 文档收口 | `examples/dashboard/app.js:406-413`、`examples/hr_monitor/app.js:191-194`、`examples/heart_curve/app.js:7-11`；commit `776dd62`/`e1e0b27`/`c97d028` |
| r244 | 「IIR 未实现」已由 r245/r247/r249 解决 | `lume_dsp.c:502-504` 注册 `iirCoef`/`iirFilter`/`iirState`；`:134-411` 含级联与 `iirReset`；`.d.ts:1509-1519` |
| r247 | 「级联 biquad + 独立 iirReset 未做」已由 r249 结账 | `lume_dsp.c:134-135,339-411`（`iirState(sections)`、`iirInit`/`iirReset` 共用体）；r249 22 PASS + 2 PERF |
| r251 | 「快照 crossfade follow-up 不做」已由 r252 完成 | `lume_ui_bridge.c:1541-1590`、`lume_engine.c:4786-4840`；`docs/r252-report.md` sim 链 159→211、0 FAIL / 1712 PASS |

## C 类逐条（3 条）

| 条目 | 条件 | r281 判定与证据 |
|---|---|---|
| r144 | 上游模拟器 >1.2.0 / 定位具体子系统 / 真机接板 | **未触发，维持暂缓**：`~/.local/bin/esp-emu --version` = `esp-emu 1.2.0`；`tools/emu-net/README.md:34` 仍记 1.2.0 行为；无接板数据 |
| r206 | 「若再现第三次应评估把 14 份镜像 allowlist 收敛成共享模块」 | **已触发，升级并立项**：r207/r245/r251/r252/r254/r257/r259/r264 反复机械追加；`grep -rl R166_ALLOWED tests/*.js` = 20 份；散点池新增第 8 项，**本轮只立项不实施** |
| r271 | 大 draw buffer 的量化重启门槛（连续 DMA 块 ≥46,080 B/缓冲 + UI 队列不 OOM + 矩阵重跑） | **未触发，维持暂缓**：`firmware/sdkconfig:2695` 仍 `CONFIG_LUME_DRAW_BUF_LINES=20`；`lume_ui_bridge.c:39` 仍 `UI_QUEUE_LEN 384`；`lume_perf.c:54` 仅为诊断读数，无 48 行矩阵重跑或 ≥92,160 B 连续块实测 |

## D 类逐条（1 条）

- **r123**（minigolf）：原登记称 `HIT` 按钮是为「规避 prelude 节点 0 全局 swipe-up 抢同一 UP 事件」，该理由被 r124 实证推翻——`firmware/components/lume-engine/prelude/prelude.js:1295` 的 `panend` 在 `:1310` 的 `swipe` 前入队，app pan 与节点 0 手势状态独立；r124 明确「否决按钮兜底」。`HIT` 仍在 `examples/minigolf/app.js:464`，已改为「保留的 demo 手感选择」而非冲突 workaround。原文保留，条目内追加 `r281 复审修正`。

## 未列为 B/C/D 的重点核查（维持 A）

- **r17**：`BACK` 触摸返回手势「后续接入」——后续确有全局 swipe-up home（`prelude.js:1385`，commit `47c8e7a`），但它直接调 `lume.apps.home()`、不经 `onBack` 拦截，不等价于 BACK 帧语义 → 拿不准，维持 A。
- **r157**：「干净基线 6426f7b 上 17 个 FAIL」——条目明确限定在该历史基线，后续 0 FAIL 不推翻当时的快照 → A。
- **r199**：「差集 9 个」——当前 `lume context --json` 为 5 个（`games`/`launcher`/`net_check`/`nettest_open`/`typewriter_min`），但条目明确限定基线 `83fd750`，且未立刀清 0 → A。
- **r165 / r118**：每日一题只落在 `examples/wordle`；`examples/wordring/app.js` 仍用 `Math.random()`，r118「无每日一题」仍成立 → A。
- **r82/r83、r251 余量偏薄**等无新触发条件的条目一律 A。

## 验证记录（原始输出见 `artifacts/r281/`）

- 分类统计全表：`artifacts/r281/00-classification.md`（164 条，A=149 / B=11 / C=3 / D=1）。
- B/C/D 判定证据原始 grep/报告输出：`artifacts/r281/01-evidence.txt`。
- 文档轮例行回归：`artifacts/r281/02-doc-checks.txt`
  - `python3 scripts/gen_api_docs.py --check` → `api.html is up to date with lume.d.ts (176 entries)`，`GEN_EXIT=0`
  - `python3 scripts/check_website.py` → `examples.html gallery up to date (80 cards)`；API missing/invented/duplicates/signatures 均 none，`WEB_EXIT=0`
- 拆分 commit 清单：`artifacts/r281/03-commits.txt`（见下节）。
- push 输出：`artifacts/r281/04-push.txt`。

## 拆分 commits

`git log --oneline origin/main..HEAD` 原始输出见 `artifacts/r281/03-commits.txt`：

```
af574bc docs(r281): report and verification evidence for the backlog review
b1a4e57 docs(r281): periodic KNOWN-SIMPLIFICATIONS review annotations
```

清单在最后的证据索引提交之前抓取，故不含该索引提交本身；两条均为 docs-only，未夹带工作树中并行进行的 r273 流体粒子改动。

## 完成口径

- 只动了 `docs/KNOWN-SIMPLIFICATIONS.md`、`docs/phase2-roadmap.md`、`docs/r281-report.md`、`artifacts/r281/`；`firmware/`、`runtime/`、`tools/`、`tests/`、`website/`、`examples/` 零改动。
- 未跑 `idf.py build/size`（本轮零代码改动，预期不需要）。
- 散点池第 5 项已追加「已收于 r281」；r206 触发项只立项、未实施。
- 所有板级指标（显示/触摸/功耗/WiFi/OTA/音频）仍 deferred to board bring-up；本轮不构成硬件验收。
