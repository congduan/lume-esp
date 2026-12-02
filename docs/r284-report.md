# r284 报告：R166_ALLOWED 镜像守卫收敛为共享模块

基线：`origin/main` `89f45fc`（开工前 `git fetch origin` 确认无新远端 commit）。
工作位置：主仓 `main` 分支。本轮纯测试基建改动，固件/运行时/工具/示例/网站代码面零改动。

## 1. 先证后写：20 份 harness 摸底表

实测脚本输出见 `artifacts/r284/survey-raw.txt`，整理表见 `artifacts/r284/survey-table.md`。
所有 20 份在改造前单跑均 EXIT=0/PASS（合计 649 条 PASS 行）。

| file | BASE | path filter | 数组条数(unique) | gitChanged 形态 | 单跑 rc | PASS 行 |
|---|---|---|---|---|---|---|
| `tests/adc_meter.js` | `3514c76` | `['firmware/','runtime/']` | 44 (43) | `(paths)` | 0 | 19 |
| `tests/archive_view.js` | `3514c76` | `['firmware/','runtime/','tools/lume/']` | 53 (52) | `(paths)` | 0 | 21 |
| `tests/confirm_sweep.js` | `3514c76` | `['firmware/','runtime/']` | 44 (43) | `(paths)` | 0 | 32 |
| `tests/control_center.js` | `3514c76` | `['firmware/','runtime/','tools/lume/']` | 53 (52) | `(paths, base)` | 0 | 48 |
| `tests/controls_demo.js` | `3514c76` | `['firmware/','runtime/']` | 44 (43) | `(paths, base)` | 0 | 36 |
| `tests/crypto_check.js` | `3514c76` | `['firmware/','runtime/','tools/lume/']` | 53 (52) | `(paths)` | 0 | 24 |
| `tests/fitness.js` | `3514c76` | `['firmware/','runtime/','tools/lume/']` | 53 (52) | `(paths, base)` | 0 | 23 |
| `tests/hr_monitor.js` | `3514c76` | `['firmware/','runtime/','tools/lume/']` | 53 (52) | `(paths)` | 0 | 24 |
| `tests/img_view.js` | `3514c76` | `['firmware/','runtime/','tools/lume/']` | 53 (52) | `(paths)` | 0 | 20 |
| `tests/keyboard_demo.js` | `3514c76` | `['firmware/','runtime/']` | 44 (43) | `(paths, base)` | 0 | 37 |
| `tests/keyboard_states.js` | `3514c76` | `['firmware/','runtime/','tools/lume/']` | 53 (52) | `(paths, base)` | 0 | 26 |
| `tests/launcher_grid.js` | `3514c76` | `['firmware/','runtime/','tools/lume/']` | 53 (52) | `(paths, base)` | 0 | 50 |
| `tests/ota_consumers.js` | `94f5d4e` | `['firmware/','runtime/','tools/lume/']` | 62 (58) | `(paths)` + `-M` | 0 | 36 |
| `tests/reboot_consumers.js` | `3514c76` | `['firmware/','runtime/','tools/lume/']` | 53 (52) | `(paths)` | 0 | 19 |
| `tests/settings_dialog.js` | `3514c76` | `['firmware/','runtime/']` | 44 (43) | `(paths)` | 0 | 32 |
| `tests/sntp_consumers2.js` | `3514c76` | `['firmware/','runtime/','tools/lume/']` | 53 (52) | `(paths)` | 0 | 36 |
| `tests/timer_kit.js` | `3514c76` | `['firmware/','runtime/','tools/lume/']` | 53 (52) | `(paths, base)` | 0 | 58 |
| `tests/vec_demo.js` | `3514c76` | `['firmware/','runtime/','tools/lume/']` | 53 (52) | `(paths)` | 0 | 26 |
| `tests/weather_sntp.js` | `3514c76` | `['firmware/','runtime/','tools/lume/']` | 53 (52) | `(paths)` | 0 | 30 |
| `tests/wordle.js` | `3514c76` | `['firmware/','runtime/','tools/lume/']` | 53 (52) | `(paths, base)` | 0 | 52 |

### 1.1 主控数字与实测的差异（以实测为准）

1. **并集条数**：实测 **58**（去重后 58；各数组原始总条数 44×5 + 53×14 + 62 = 1084）。简报未给并集数。
2. **漂移量**：5 份落后文件（adc_meter / confirm_sweep / controls_demo / keyboard_demo / settings_dialog）各 44 条（43 unique），相对 14 份多数派的 52 unique **少 9 条**，不是简报所说的 13 条。少的 9 条为：
   `tools/lume/create.js`、`tools/lume/scan_specs.json`、`tools/emu/layout_expectations.json`（简报点名的 3 条），
   另加 `tools/lume/context.js`、`context.test.js`、`mcp.js`、`mcp.test.js`、`examples.js`、`examples.test.js` 共 6 条。
   相对完整并集则少 15 条（另 6 条为全仓仅 ota_consumers 持有的 ws_echo/docs/artifacts 登记项）。
3. **gitChanged 形态有 3 种**（简报只提一两种）：11 份 `(paths)` 用模块级 BASE、8 份 `(paths, base)` 带 `base || BASE` 回退、1 份（ota_consumers）在两条 `git diff` 里都带 `-M`。
4. **第二处 BASE 钉扎**：`tests/controls_demo.js:25` 另有 `const HEAD_BASE = '3514c76'`，其 `:141` 调用 `gitChanged(['firmware/'], HEAD_BASE)`。本轮逐字保留，未重钉。
5. ota_consumers 的谓词锚文本确为 `674684a`（check 名称），BASE 确为 `94f5d4e`，与简报一致。

## 2. 共享模块与取舍

新增 `tests/lib/r166_guard.js`：导出 `ALLOWED`（58 条去重并集，逐条保留 round 注释归属；同一路径在不同 harness 有不同归属时并列标注）与 `gitChanged(base, paths)`。原文照抄多数派实现：`git diff --name-only BASE HEAD` + `git diff --name-only BASE`，去重合并。**模块不导出 BASE**，BASE 由各 harness 作为参数传入，逐文件原值保留（`3514c76` / `94f5d4e` / `HEAD_BASE`）。

关键取舍：

- **采用单一扁平并集，而不是按路径域分层导出**。实证脚本 `artifacts/r284/union-safety.txt` 对 20 份逐一检查「并集新增条目是否落进该文件自己的路径过滤域」：`WIDENED_FILES=0`。5 份漂移文件新增的 9 条全部在 `tools/` 下，而它们的 filter 只有 `firmware/`、`runtime/`；6 条 ws_echo 项在 `examples/ tests/ website/ docs/ artifacts/`，不在任何 harness 的 `firmware/ runtime/ tools/lume/` 域内。因此判定域不变，修复漂移而非放宽。无需分层列表。
- **`-M` 统一为多数派的无 `-M` 实现**。实测 `artifacts/r284/guard-selftest.txt` 第 5 项：`git diff --name-only -M 94f5d4e HEAD -- firmware/ runtime/ tools/lume/` 与共享 helper 返回逐字节相同（45 条），ota_consumers 改后仍 PASS，语义无变化。
- **谓词/断言逐字节等价**：`artifacts/r284/predicate-equivalence.txt` 对 20 份做规范化比对（仅把 `gitChanged` 调用归一为路径参数、剔除被删除的镜像定义），结果 `NON_EQUIV=0`。
- 5 份漂移文件收敛后自动获得完整 58 条并集；其 `gitChanged(BASE, ['firmware/','runtime/'])` 过滤域未变，判定结果改前改后相同。

## 3. 新模块自测

`tests/r166_guard.js` 共 7 项，原始输出见 `artifacts/r284/guard-selftest.txt`：

```
PASS r166_guard: union has 58 entries and no duplicates
PASS r166_guard: BASE is not exported (stays per-harness)
PASS r166_guard: gitChanged(baseA, firmware+runtime) returns the real 34-file diff
PASS r166_guard: gitChanged(baseB, 3 paths) returns the real 45-file diff
PASS r166_guard: path filters stay scoped
PASS r166_guard: ota -M diff is byte-identical to the shared helper
PASS r166_guard: non-allowlisted real change is caught (red stays red)
ALL R166 GUARD SELF-TEST CASES PASSED
EXIT_CODE=0
```

负例做法：临时向未被 allowlist 收录的受跟踪文件 `firmware/components/lume-adc/lume_adc.c` 追加注释，制造真实工作树 diff；断言过滤谓词留下且只留下该路径，finally 恢复后断言重新为空。守卫仍能抓红。

## 4. 验证原始输出

### 4.1 20 份 harness 逐一单跑

`artifacts/r284/harness-runs.txt`（改造后）与 `artifacts/r284/harness-runs-postcommit.txt`（两笔 commit 后再跑）均 0 FAIL。退出码汇总：

```
     20 EXIT_CODE=0
```

各份末行均为 `ALL ... HARNESS CASES PASSED` 或 `PASS ... harness: all ... checks green`；完整输出见 artifacts 文件。两份合计 PASS 行分别为 649（20 份）与 656（含新自测 7 项）。

### 4.2 全量回归

```
$ for t in tests/*.js; do node $t || echo "FAIL $t"; done
FULL_LOOP_FAILS=0
PASS_LINES=1858
```

原始输出 `artifacts/r284/full-regression.txt`。基线对照：在 `89f45fc` 临时 worktree（symlink 主仓 `tools/lume/node_modules`）跑同一循环，`BASELINE_FAILS=0`、`BASELINE_PASS_LINES=1851`；差值 +7 恰为新自测的 7 条 PASS。简报给的「约 1730 PASS」是旧快照，本轮实测基线为 1851。

### 4.3 npm CLI 单测

```
$ npm test --prefix tools/lume
1..90
# tests 90
# suites 0
# pass 90
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

原始输出 `artifacts/r284/npm-test.txt`。简报基线「90 tests / 89 pass / 1 skipped」在干净 worktree 复现（`89 / 0 / 1`）；本仓多出的 1 条 pass 是 `qjsc compiles an esbuild bundle to loadable bytecode`——其 skip 条件为 `existsSync(tools/lume/bin/qjsc)`，该未跟踪二进制只存在于主仓、不在干净 worktree。与本次 `tests/` 改动无关，`tools/` 零 diff。

### 4.4 CLI 例行双检

```
$ node tools/lume/lume.js check examples/counter --no-emu
[PASS] bundle   2249 bytes (16 ms)
RESULT: PASS (4 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/dashboard --no-emu
[PASS] bundle   42604 bytes (25 ms)
RESULT: PASS (4 steps, 0 failed; exit 0)
```

原始输出 `artifacts/r284/check-counter.txt`、`artifacts/r284/check-dashboard.txt`。

### 4.5 零代码面改动

```
$ git diff origin/main --stat -- firmware/ runtime/ tools/ examples/ website/
（无输出）
```

`tests/` 新增代码行非 ASCII 命中 0（`git diff -- tests/ | grep '^+' | grep -P '[^\x00-\x7F]'` 与两个新文件检查均为空）。本轮未跑 `idf.py build`（固件零改动，不适用）。

### 4.6 commits

```
$ git log --oneline origin/main..HEAD
9d8af94 test(r166): migrate 20 harnesses to shared r166_guard
7239589 test(r166): extract shared allowlist guard module and self-test
```

第三笔为本报告与文档收口提交（`docs/r284-report.md`、`docs/phase2-roadmap.md`、`docs/KNOWN-SIMPLIFICATIONS.md`、`artifacts/r284/`）。不推送。

## 5. 完成标志

- 镜像份数：**20 → 1**（`tests/lib/r166_guard.js`）；新增 1 份模块自测 harness。
- 并集：**58** 条，去重、注释归属保留。
- 最重要取舍：单一扁平并集（实测 0 文件判定域被放宽）；BASE 不集中、逐文件原值保留；ota 的 `-M` 统一为无 `-M`（实测输出逐字节相同）。
- 全量回归：0 FAIL / 1858 PASS（基线 0 FAIL / 1851 PASS），npm 90/90/0，两例 CLI check 双 PASS，禁止目录 diff 为空。未推送。
