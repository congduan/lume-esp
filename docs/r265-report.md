# r265 报告 — 战役 Q1：建立「board acceptance 台账」

- 基线：`origin/main 3f4b4d6`（2026-12-01，r264 收口后）
- worktree：`/tmp/lume-r265-wt`，分支 `r265-q1-acceptance-ledger`（由派发脚本从基线新建）
- 守卫：`bash /home/ubuntu/.hermes/scripts/lume_model_guard.sh` →
  `GUARD: settings.json model=hy4flash-free ✓` / `GUARD: model=hy4flash-free ✓ (settings + runtime audit clean)` / `GUARD_EXIT=0`
- 刀型：纯文档刀（无板、无固件/runtime/CLI 改动、无前置依赖）
- 红线遵守：未 push、未跑 codex review、未改 `firmware/`、`runtime/`、`tools/`、`examples/`、
  `website/`、prelude；ASCII 纪律对中文正文不适用（本轮未新增英文代码字面量）

## 1. 产出

| 文件 | 改动 |
|---|---|
| `docs/board-acceptance.md` | 新建台账：14 类 / 82 项 checklist，每项含来源、验证方法、预期值/定标说明、当前状态、留空结果栏 |
| `docs/phase2-roadmap.md` | 战役 Q1 行下加一行台账交叉引用（指到 `docs/board-acceptance.md`） |
| `README.md` | Honesty note 的逐项跟踪链接改指台账，roadmap 保留为历史登记（最小改动） |
| `README.zh-CN.md` | 同上中文版最小改动 |
| `docs/r265-report.md` | 本报告 |
| `artifacts/r265/` | grep 原始输出、命中数、台账自查、check_website、全量回归、diff 空证明 |

台账十类覆盖战役 Q 点名的视觉色彩 / 触摸手感 / 功耗电流 / WiFi 稳定性 / OTA 端到端 /
音频输出 / TF 卡 / 录音 / light sleep 电流 / IMU 方向；收编中据实增设渲染性能与资源、
USB CDC 热更新、持久化与多 app、其他板型四类。台账第 0 节专门登记了 r27-r30/r35 的
**部分真机证据**，避免把已有证据误标为完全 pending，也避免把部分证据当整机验收。

## 2. 收编方法与原始输出（证明没漏扫）

主 grep 文件集：`docs/roadmap.md`、`docs/KNOWN-SIMPLIFICATIONS.md`、`docs/hardware-api.md`、
`README.md`、`README.zh-CN.md`、`docs/r*-report.md`。原始输出见
`artifacts/r265/grep-pending-board-raw.txt`（748 命中），pattern 与命中数见
`artifacts/r265/grep-patterns-counts.txt`：

```
=== PATTERN: pending[ -]?(board|device|hardware)|真机|on[- ]device|deferred to board|bring[- ]?up|待板|待真机|未上板|硬件验收|实机|设备上验证|board acceptance|retest on (board|device)|need(s|ed)? (a )?board|真实硬件 ===
HITS=748
    351 docs/KNOWN-SIMPLIFICATIONS.md
    208 docs/roadmap.md
      9 README.zh-CN.md
      6 README.md
      5 docs/r263-report.md
      5 docs/r242-report.md
      5 docs/r214-report.md
      4 docs/r221-report.md

=== PATTERN: 接板|板级|待验|未验|unsourced|TODO\(board\)|未实测|未量化|待接板 ===
HITS=236
    159 docs/KNOWN-SIMPLIFICATIONS.md
     40 docs/roadmap.md
      6 README.zh-CN.md
      3 docs/r228-report.md
      2 docs/r245-report.md
      1 docs/r263-report.md
      1 docs/r262-report.md
      1 docs/r260-report.md

=== PATTERN: 相机|camera|摄像头 ===
HITS=4
      2 docs/roadmap.md
      1 docs/r204-translate-report.md
      1 docs/KNOWN-SIMPLIFICATIONS.md

=== PATTERN: 手机.{0,30}(部署|推包|deploy)|LumeBridge ===
HITS=0

=== PATTERN: lume screenshot --scan|lume repl|lume deploy --ota|lume fput|idf.py monitor ===
HITS=11
      5 docs/r223-report.md
      2 docs/roadmap.md
      2 docs/KNOWN-SIMPLIFICATIONS.md
      1 README.md
      1 docs/r263-report.md
```

实证纠偏（「假设可能错先实证」）：

- 「相机」4 处命中全部是游戏镜头滚动（`docs/roadmap.md:615,619`、
  `docs/KNOWN-SIMPLIFICATIONS.md:1252`）与启动器图标（`docs/r204-translate-report.md:16`），
  **没有任何相机硬件 pending 登记**，故不设相机类，并在台账附录写明。
- 手机部署链路在主 grep 文件集内 0 命中；登记源是 `docs/phase2-roadmap.md:48`（Q3）。
  而且 Q3 原文引用「r236-r238 的手机部署链路」，但仓内这三轮报告主题是
  DESIGN-TOKENS / watchface ASTRO / simon，故台账 O5 已注明**执行前需向用户确认实际链路入口**，
  没有据错误引用编造细节。
- r27-r30/r35 含真实板级证据（非全量验收）：r27 最小闭环、r28 perf 数字、r29 新配置启动、
  r30 多 app 命令通道、r35 USB 截图。逐条回源文件核对后写入台账第 0 节与相关条目的状态栏。

收编后逐条回源文件核对引用行号，共 138 个唯一 `文件:行号` 引用，全部有效
（`artifacts/r265/ledger-selfcheck.txt`）。

## 3. 台账自查（分类别计数 + 字段完整性）

原始输出：`artifacts/r265/ledger-selfcheck.txt`。

```
## 分类别条目计数
## 1. 视觉色彩（V） -> 9
## 2. 触摸手感（T） -> 6
## 3. 渲染性能、帧率与资源（P） -> 5
## 4. 功耗电流（POW） -> 8
## 5. light sleep 电流（SLP） -> 5
## 6. WiFi 稳定性（W） -> 9
## 7. OTA 端到端（O） -> 6
## 8. 音频输出（A） -> 5
## 9. TF 卡（TF） -> 6
## 10. 录音（REC） -> 4
## 11. IMU 方向（IMU） -> 6
## 12. USB CDC / 热更新真机（USB） -> 6
## 13. 持久化与多 app（STO） -> 4
## 14. 其他板型与板级启动（B） -> 3
TOTAL=82

## 每字段命中数（应等于 TOTAL）
来源： 82
验证方法： 82
预期值/定标说明： 82
当前状态： 82
结果： 82

## 结果栏留空检查（非空结果行应为 0）
0

## 源文件引用行号有效性（138 unique refs）
UNIQUE_REFS=138
BAD_REFS= none
```

自查结论：82 项 × 5 字段 = 410 个字段全部存在；结果栏 82/82 留空，供 Q2 回填；
DoD 分母为 82（≥90% ⇒ 至少 74 项需有真机数据）。

预期值纪律：有实证的数字才写并标出处（r28 的 20 FPS / 39-40 ms / 28-29 ms、
`lume.d.ts`/r9 的 az≈9.81、WHO_AM_I 0x05/0xFD、gesture 默认阈值 10/400/12/50 px、
OTA 端口 8765、audio 1 s=64,000 B、canvas 预算 921,600 B 等）；主观/缺规格项一律写
「实测后定标」并说明原因（缺板、依人眼、依电池实物、依麦克风增益等），未编造竞品数字或规格。

验证方法纪律：全部映射到本仓现有工具——`lume deploy/dev/screenshot --scan/repl/apps/fput/fls`、
`idf.py monitor`、`idf.py build/size`、宿主 harness、esp32sim、AXP2101 寄存器
（0x34/0x35 VBAT、0xA4 电量、0x38/0x39 VBUS、0x3C/0x3D 温度、0x00/0x01 状态、0x10 PWROFF）
与 QMI8658 WHO_AM_I（寄存器 0x00，已回 `lume_imu_hw.c:109,244-266` 核对）。

## 4. 验证（原始输出）

### 4.1 `python3 scripts/check_website.py` → PASS（EXIT=0）

```
examples.html gallery up to date (79 cards)
HTML pages: 7; internal href/src and anchors checked
API: 176 catalog entries, 176 type declarations, 35 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
```

### 4.2 全量回归 → 0 FAIL

命令：`for t in tests/*.js; do node $t || echo "FAIL $t"; done`
原始输出：`artifacts/r265/full-regression.txt`。

```
# r265 全量回归：for t in tests/*.js; do node $t || echo "FAIL $t"; done
# baseline: 3f4b4d604a3cec844690c55ceab3f7ac0602cb9a
TOTAL_JS=128 FAIL_JS=0
```

首次前台运行撞 120 s 默认超时被 SIGTERM（未产出结论）；改 600000 ms 超时重跑完整通过。
fresh worktree 按既有环境事实从主仓软链 gitignore 的 `tools/lume/node_modules` 与
`tools/lume/bin`（软链不进提交）。

R166 守卫对 docs 改动**未报警**：相关 app-only 守卫的 diff scope 是
`firmware/ runtime/ tools/lume/`（`tests/ota_consumers.js:152`），本轮零改动，
故未补 allowlist，也未放宽任何断言。

### 4.3 纯文档刀证明

```
$ git diff origin/main --stat -- firmware/ runtime/ tools/lume/
（空）
DIFF_EXIT=0
```

原始输出：`artifacts/r265/firmware-runtime-tools-diff.txt`。
因代码路径零改动，按 AGENTS.md 流程**未跑** `idf.py build` / `idf.py size`；
本轮不产出任何板级或尺寸数字。

## 5. 取舍与未做

- 台账只登记债务，不代替 Q2 执行；82 项结果栏全部留空，状态栏不得因宿主/emu 证据改为已验证。
- 不把战役 P/R/S 的产品工作（语音上游凭证、第二板采购、应用商店）计入 Q1；只在 O5/B1-B3
  登记与真机债务交叉的部分。
- 明确不做/另案项在台账附录列出（TLS/ed25519、相机、深睡设计、战役 P/R/S），避免误计 pending。
- 未 push；commit 按 docs 与 artifacts 两类拆开，交由主控轮做 review/push。
- 429/额度纪律：本轮开场守卫与额度均正常，未触发提前退出。
