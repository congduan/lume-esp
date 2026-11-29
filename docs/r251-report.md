# r251 报告：LV_USE_SNAPSHOT 翻案门禁刀（PSRAM 峰值叠加细账 + GO 裁决 + 机制片）

基线 `origin/main fbffd4f`（r250 merge tip），worktree 分支 `r251-snapshot-gate`。
本刀是实施刀：简报明文授权按数据执行 GO / NO-GO，不做决策性放宽。

## 范围

- 新增：`artifacts/r251/`（台账 + 三场景 esp32sim 原始 serial.log + harness 原始输出 +
  size / npm / docs / 回归日志）、`tests/lv_snapshot.c`（freestanding host harness）、
  `docs/r251-report.md`。
- 改动：`firmware/components/lvgl/lv_conf.h`（一行 `#define LV_USE_SNAPSHOT 1`）、
  `firmware/components/lvgl/VENDOR.md`（r251 登记）、
  `docs/KNOWN-SIMPLIFICATIONS.md`（翻案复核条目）、`docs/roadmap.md`（仅魔改候选 #2 状态行）。
- 23 份 `tests/*.js` 的固件冻结白名单补入 `lv_conf.h` / `VENDOR.md` 两个路径（纯机械 allowlist
  维护，不断言语义、不放宽阈值；与 r2452 的 `ota_consumers.js ALLOWED` 先例同型）。
- **未做**：app 切换快照 crossfade 接线（r252 follow-up）、prelude / ui-bridge / lume-engine C
  主体 / `lume.d.ts` / examples / tools / vendored 源码。无 profile 门控打印新增——
  `lume_perf_log_second()`（`lume_perf.c:42-58`）已输出 `psram_largest/psram_free/psram_min_free/
  js_heap_hwm`，`lume_engine.c:4631-4634` 已输出 `alloc.net/alloc.live`，直接复用，零源码增量。

## 裁决依据（全额台账见 artifacts/r251/psram-peak-ledger.md）

- 快照缓冲：480×480×2 = **460,800 B** 单连续块（`lv_snapshot.c:47-58,142-154`），
  host harness 逐字节对拍锁定。
- 实测（esp32sim，`--psram-mb 8`，`CONFIG_LUME_PERF_PROFILE=y`，13 s）：三场景
  counter / watchface / image_gallery 的稳态 `psram_largest` 分别为 4,849,664 /
  **3,997,696** / 4,849,664 B，最小者仍为 460,800 B 的 8.68 倍。
- 最坏组合（watchface 基线 + staged source + audio RX 环 + play 队列 + web + WS +
  http body + 满屏图像驻留像素 + capture shadow + 快照本身）：额外 2,187,264 B，
  剩余 1,907,176 B = 名义 8 MiB 的 **22.74% ≥ 20%**；保守单块余量 1,810,432 B > 460,800 B。
- 同帧冲突读码：audio/WS/web 均在快照点之后的 teardown 中停止
  （`lume_engine.c:4787,4789,4791`），可先停后拍；满屏解码是 engine-task JS 同步路径，
  切换于 RELOAD/LAUNCH 出队后启动（`lume_engine.c:4641-4646,4742-4744`），无在飞解码。
  两条 NO-GO 条件均不成立 → **GO**。

## 已落机制片

1. `lv_conf.h` 加 `#define LV_USE_SNAPSHOT 1`；vendored `lv_snapshot.c/.h` 本体未改，
   只在 `VENDOR.md` 登记改动一行、理由与账的引用。
2. `tests/lv_snapshot.c`：freestanding 编译真实 `lv_snapshot.c` + 20 个依赖桩，
   断言 480×480 RGB565 的 create / take / take_to_buf 尺寸与内容 round-trip、
   reshape 大小边界、零尺寸拒绝。原始输出：
   `artifacts/r251/lv_snapshot-{build,run}.log`，7 关 ALL PASS /
   `snapshot buffer = 480x480x2 = 460800 bytes`。
3. app 切换接线不做：`lume_engine.c:4742-4807` 的切换/teardown 顺序原样保留，
   登记为 r252 follow-up（拍点、释放链、与 r46 cover 过渡的关系）。

## 验证（原始输出均在 artifacts/r251/）

- `idf.py build` exit 0（profile 与默认镜像均绿）；`idf.py size` 默认镜像与 r249 基线
  逐字段 **零增量**：Flash Code 2,051,852 / Flash Data 853,492 / DIRAM 247,159 /
  Total 3,046,599；IRAM 16384 / 16384 **Remain 0** 硬线未破。零增量原因：`--gc-sections`
  在没有调用点时把 snapshot 函数从最终 ELF 移除；`nm-lv-snapshot-obj.log` 证明对象里
  `lv_snapshot_*` 六个符号均以开关=1 编译进来。
- 全量回归 `for t in tests/*.js; do node "$t" || echo "FAIL $t"; done`：121 份
  **0 FAIL**（`js-regression.log`）。
- `npm test --prefix tools/lume`：87 tests / 86 pass / 0 fail / 1 skipped（`npm-test.log`）。
- `python3 scripts/gen_api_docs.py --check`：绿（171 entries），`python3 scripts/check_website.py`：
  HTML 7 pages、API missing/invented/duplicates/signatures 全 none
  （`gen-api-docs-check.log` / `check-website.log`）。
- 新增手工代码行 `grep -Pn '[^\x00-\x7F]'`：命中 0（`nonascii-new-lines.log`）。
- esp32sim 三场景均完整跑满 13 s，无指令爆炸/不支持路径；快照 API 尚无 app 调用点，
  sim 仅提供分配基线，API 行为由 host harness 覆盖。

## 取舍与未验收

- 22.74% 余量偏薄：r252 必须遵守台账第 3 节的触发约束（引擎任务在 COVER 握手点触发，
  不得由 RX task 独立事件触发），并在新增任何常驻 PSRAM 消费者前重算台账。
- 所有数字是 esp32sim 模拟口径与 host 编译口径；真机 PSRAM 峰值、快照渲染观感、
  app 切换丝滑度、touch / radio / sleep current 全部 deferred to board bring-up，
  本刀不构成硬件验收。
- 未 push；commit 按 feat / test / docs 拆分。
