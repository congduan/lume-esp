# r305 战报：playground 手势时钟错位修复（长按误锁 / 吞 swipe）+ 三层防御

基线 `origin/main` `04a05144`（r303 + fw-sync 三件套）。与并行 r304 引擎零文件交集；原始验证证据全部落在 `artifacts/r305/`。

## 0. 结论摘要

| 项 | 结果 |
|---|---|
| 根因复现（改前） | Playwright 实证复现全部 3 类卡住：`mobile_motion` 460 ms 主线程卡顿后 pan 全吞（`controlY=90` → `midY=0, dragging=false`）；`pointercancel` 后 `listDrag=true` 永久卡在过冲 `settledY=-29`；`gestures` 3×250 ms 迟到 move 导致 swipe 失效（`page 1/4` 不动） |
| 层 1（治本：仿真时域） | `website/playground/runtime.js` 暴露 `simNowMs()` / `simTicks()`（20 ms 仿真节拍 + 钳制 tick 内插值，单调不减，兼容无 `performance` 的 Node VM 沙盒）；`website/playground/page.js` `dispatch()` 改传 `session.simNowMs()` |
| 层 2（防御：迟到 dt 钳制） | `firmware/components/lume-engine/prelude/prelude.js` 新增 `GESTURE.tickMs = 20` 与 `__gestureClampStepDt`（上限 `2 * tickMs = 40 ms`），`__gestureStep` 的 MOVE / UP 仅钳制速度累计时长 `s.vdt`；坐标跟手与长按墙钟语义（`inp.t - s.st >= longpressMs`）保持不变；同步重建 `website/playground/prelude.js`、重钉 `tests/lib/prelude_runner.js` sha256、补全 `runtime/types/lume.d.ts` |
| 层 3（防御：`pointercancel` 补发 UP） | `website/playground/page.js` 的 `pointercancel` 改为先 `dispatch(2, e, 1)`（`cancelled=1` 触发 `panend`、抑制 `tap`/`longpress`/`swipe`、复位 `s.down`）再清 `pointer = null` |
| 附带实证修复 | 跑全量 `tools/playground/verify.mjs` 实证暴露 r301-b 引入的 `mobile_motion` 隐藏 `nativeBtn` 覆盖层拦截 `stage` 兄弟节点手势（`verify.mjs:217` 超时）；`page.js` `gestureId()` 补齐非 `.pressable` 装饰层 `elementsFromPoint` 透传，与原生 LVGL / `lume_render_hit` 命中语义一致，`verify.mjs` 全量转绿 |
| 修复后复现消失 | `verify_gesture_clock.mjs` **5/5 PASS**（`midY=90`、`settledY=0`、迟到 swipe `page 1/4 -> 2/4`、快划 `<20ms` 正常、550 ms 真实长按正常） |
| 回归门禁 | `tests/gestures.js` **25/25**、JS 全量 **142/142**、CLI `npm test` **90/90**、C sweep **16/16**、`tools/simulator/verify.js` **10/10**、`tools/playground/verify.mjs` **全绿（81 app × 480/466）**、`check_website.py` + `gen_api_docs.py --check` **全绿** |
| 固件构建 & 四锚点 | `idf.py build` 绿（IRAM **16,384 / Remain 0**，Total image `2,570,923 B`）；四锚点 `counter` / `dashboard` / `watchface` / `launcher_grid` vs r303 与 r302 基线均 **0 / 230,400 bit-exact**（`MAE=0.0000`） |
| 5 手势 app emu 冒烟 | `mobile_motion` / `gestures` / `launcher_grid` / `keyboard_demo` 均 `eval_ok=2 errs=0`；`settings` 为既有 esp32sim 无线电桩阻塞（`eval_ok=1 errs=0`，与 r287/r304 一致，见 §4） |

## 1. 复现 → 修复 → 复现消失证据链

复现脚本：[tools/playground/verify_gesture_clock.mjs](../tools/playground/verify_gesture_clock.mjs)（真实 Playwright `page.mouse` 事件流 + 主线程忙等模拟浏览器负载/节流卡顿 + 真实 `pointerId` `pointercancel`）。

### 1.1 改前基线（`04a05144`，原始输出 `artifacts/r305/repro-before.txt`）

```text
FAIL mobile_motion delayed move does not false-lock longpress / swallow pan: pan swallowed after 460ms stall (controlY=90, beforeY=0, midY=0, dragging=false)
FAIL mobile_motion pointercancel dispatches cancelled UP and releases drag: listDrag stuck true after pointercancel (yBefore=-29, dragAfterCancel=true, settledY=-29)
FAIL gestures swipeCard delayed moves still trigger swipe: delayed swipe failed to advance page (text="Gesture lab r21 TAP count 0 SWIPE page 1/4 LONGPRESS hold me PAN dx 0 dy 0 last: ready")
PASS gestures swipeCard fast <20ms swipe still triggers swipe -- fast swipe fired
PASS gestures longCard genuine 500ms stationary hold still triggers longpress -- longpress fired after 550ms real hold
TOTAL FAILURES: 3
BEFORE_EXIT=1
```

- 正对照组（无卡顿同轨迹拖动）`controlY=90` 正常滚动；仅在 `pointerdown` 后插入 460 ms 主线程卡顿，`performance.now()` 墙钟跨过 400 ms 而仿真 tick 未推进，首帧 4 px 位移（`< panMinPx=12`）误锁 `longpress` → `s.consumed=true` → 后续拖动全被吞（`midY=0, dragging=false`）。
- 下拉至过冲 `yBefore=-29` 后触发 `pointercancel`，仅清 `pointer=null` 不发 UP → `panend` 未触发 → `listDrag` 卡在 `true`，过冲永久定格在 `settledY=-29` 无法回弹。
- `gestures` `swipeCard` 60 px 滑动被 3 次 250 ms 卡顿拉长到 750 ms 墙钟（`vel = 0.08 < 0.1`），swipe 丢弃。

### 1.2 仅层 1 + 层 3 生效后（`artifacts/r305/repro-after-task1-3.txt`）与三层全部生效后（`artifacts/r305/repro-after.txt`）

```text
PASS mobile_motion delayed move does not false-lock longpress / swallow pan -- controlY=90 beforeY=0 midY=90 dragging=true afterDrag=false
PASS mobile_motion pointercancel dispatches cancelled UP and releases drag -- yBeforeCancel=-29 dragAfterCancel=false settledY=0
PASS gestures swipeCard delayed moves still trigger swipe -- page 1/4 -> page 2/4
PASS gestures swipeCard fast <20ms swipe still triggers swipe -- fast swipe fired
PASS gestures longCard genuine 500ms stationary hold still triggers longpress -- longpress fired after 550ms real hold
ALL 5 PLAYGROUND GESTURE CLOCK CHECKS PASSED
REPRO_AFTER_EXIT=0
```

## 2. 三层修法与设计细节

1. **层 1（治本：`website/playground/runtime.js` + `website/playground/page.js`）**
   - `runtime.js` 记录 20 ms `setInterval` 仿真节拍计数 `simTicks` 与最近一拍时间 `lastTickWall`，对外暴露 `session.simNowMs()` 与 `session.simTicks()`：
     `now = simTicks * 20 + min(20, max(0, wallNow() - lastTickWall))`，并取 `max(lastSimMs, now)` 保证单调不减。
   - **为何保留钳制 tick 内插值**：若直接返回 `simTicks * 20`，单 tick（`<20 ms`）内完成的快速划动（含 Playwright `mouse.down/move/up`）会出现 `dt === 0 -> vel = 0` 导致 swipe 误判失败；加上 `<=20 ms` 钳制插值后，既保留轻负载下亚 20 ms 快划的真实 `dt > 0`，又确保任意长的主线程卡顿/后台节流期间单拍时间推进不超过 20 ms。
   - `wallNow()` 对无 `performance` 的 Node VM 沙盒（如 `tests/ai_chat.js`）自动回退 `Date.now()`。
   - `page.js` `dispatch(kind, e, cancelled = 0)` 改传 `session.simNowMs()`。
2. **层 2（防御：`firmware/components/lume-engine/prelude/prelude.js`）**
   - `GESTURE` 新增 `tickMs: 20`（不改变 `tapMovePx/tapMaxMs/longpressMs/panMinPx/swipeMinPx/swipeMinVel` 六项既有阈值，`tests/lume_k4_touch.js` 保持全绿）。
   - `__gestureNewState()` 增加 `vdt: 0`（速度累计时长）；`__gestureClampStepDt(stepDt)` 将每步相对 `s.lt` 的增量钳制在 `[0, 2 * GESTURE.tickMs]`（默认 `40 ms`）。
   - `MOVE` 与 `UP` 均累加 `s.vdt += __gestureClampStepDt(inp.t - s.lt)`，并在 `UP` 使用 `vel = s.vdt > 0 ? dist / s.vdt : 0` 判定 swipe；**长按（`MOVE`/`UP`）与短按时长上限（`tapMaxMs`）均保留原始 `inp.t - s.st` 墙钟语义，坐标仍用真实值**。
   - `tests/gestures.js` 扩展 5 条 r305 用例（`stepDt=200 ms` 连续迟到 move 触发 swipe、UP 前 800 ms 卡顿触发 swipe、迟到 stepDt 下长按墙钟语义回归、`pointercancel -> UP(cancelled=1)` 结束 pan 并复位、`GESTURE.tickMs` 可调性），同时将原 3 条 r21 慢拖单测从 1–2 个稀疏事件改为符合真实 30–40 ms 采样节拍的连续慢拖序列（保持同速同语义）。
3. **层 3（防御：`website/playground/page.js` `pointercancel`）**
   - `pointercancel` 处理改为 `dispatch(2, e, 1); pointer = null;`：进入 `__gestureStep` 的 `kind=2, cancelled=1` 路径，无条件发送 `panend` 关闭活跃拖动流，同时因 `if (!inp.cancelled)` 抑制 `tap` / `longpress` / `swipe`，并清零 `s.down / s.panning / s.dir / s.consumed / s.vdt`。
4. **附带命中透传修复（`website/playground/page.js` `gestureId`）**
   - `tools/playground/verify.mjs` 实跑暴露 `mobile_motion` Scene 3（PAGE）拖动起点 `(338, 238)` 落在 r301-b 新增的 `nativeBtn`（`opacity: 0` 兄弟节点）上，导致 `gestureId(e.target)` 沿父链找不到兄弟 `stage`。
   - `gestureId(target, e)` 先沿祖先链查找，未命中时再遍历 `document.elementsFromPoint(e.clientX, e.clientY)`，遇 `.pressable` 立即返回 `null`（不抢 `Button` 点击），跳过非交互装饰层命中其下的兄弟手势目标。

## 3. 验证矩阵（原始输出见 `artifacts/r305/`）

| 门禁 | 命令 | 结果 | 证据文件 |
|---|---|---|---|
| 改前复现 | `PLAYWRIGHT_MODULE=... node tools/playground/verify_gesture_clock.mjs` | 3 FAIL / 2 PASS（实证 3 类卡住） | `artifacts/r305/repro-before.txt` |
| 改后复现消失 | `PLAYWRIGHT_MODULE=... node tools/playground/verify_gesture_clock.mjs` | **5/5 PASS**（`EXIT=0`） | `artifacts/r305/repro-after.txt` |
| 手势纯函数单测 | `node tests/gestures.js` | **25/25 PASS** | `artifacts/r305/gestures-host.txt` |
| JS 全量回归 | `for t in tests/*.js; do node "$t"; done` | **142/142 PASS，0 FAIL** | `artifacts/r305/js-sweep.txt` |
| CLI 单测 | `npm test --prefix tools/lume` | **90/90 PASS，0 FAIL** | `artifacts/r305/npm-test.txt` |
| C 层 sweep + ABI | `bash scripts/r290_c_sweep.sh` | **16/16 rc=0**（含 `bridge_protocol`） | `artifacts/r305/c-sweep.txt` |
| 模拟器 Playwright | `PLAYWRIGHT_MODULE=... node tools/simulator/verify.js` | **10/10 PASS**（`EXIT=0`） | `artifacts/r305/sim-verify.txt` |
| Playground 全量 | `PLAYWRIGHT_MODULE=... node tools/playground/verify.mjs` | **全绿**（81 apps @ 480 & 466 + `mobile_motion` 4 场景，`EXIT=0`） | `artifacts/r305/playground-verify.txt` |
| 网站与 API 文档 | `python3 scripts/check_website.py` & `scripts/gen_api_docs.py --check` | **全绿**（81 cards / 177 APIs） | `artifacts/r305/website-check.txt` |
| ON 固件构建 + size | `idf.py build && idf.py size` | **EXIT=0**；Flash Code `1,813,004 B`、Flash Data `616,788 B`、DIRAM `180,675 B`、IRAM **`16,384 / Remain 0`**、Total `2,570,923 B` | `artifacts/r305/build-on.txt` |
| 四锚点 bit-exact | `counter` / `dashboard` / `watchface` / `launcher_grid` vs r303 & r302 | **4/4 均为 `0/230400`（`MAE=0.0000`）** | `artifacts/r305/anchors-bit-exact.txt` |
| 5 手势 app emu 冒烟 | `mobile_motion` / `gestures` / `launcher_grid` / `keyboard_demo` / `settings` | 4/5 `eval_ok=2 errs=0`；`settings` 为既有 esp32sim 无线电桩阻塞 `eval_ok=1 errs=0` | `artifacts/r305/emu-smoke.txt` |
| ASCII 纪律 | 全部新增/修改代码行扫描 | `non_ascii=0`（150 新增 diff 行 + 新脚本均为纯 ASCII） | 本报告复核 |

## 4. 诚实登记 / 未达成边界

1. **`settings` 在 esp32sim 中的 `eval_ok=1`**：`settings` 顶层同步调用 WiFi/扫描接口，在无无线电硬件的 esp32sim 下 8 s 与 12 s 均未进入二次 `app eval ok`（零 JS 异常、零 `RELOAD ERR`）；r287 与 r304 审计均已登记为 `known_non_renderer_8s_eval_timeout_both_ge90`，非 r305 回归。`settings` 在宿主单测 `tests/settings_dialog.js` 与 `tools/playground/verify.mjs`（480/466）均通过。
2. **OFF/LVGL C 路径零改动**：本次未触碰任何 `firmware/components/lume-ui-bridge/` 或 `lvgl/` C 代码；仅改动 firmware 与 host 共享的 `firmware/components/lume-engine/prelude/prelude.js`（及 playground 镜像），因此 `prelude.js` 的 `.rodata` 会随固件构建同步更新（已在 ON 下完成 `idf.py build` 与四锚点 bit-exact 核验）。
3. **真机验收仍未进行**：所有浏览器与仿真验证均在 headless Chromium / host harness / esp32sim 上完成；真机触摸采样抖动、滑屏手感与长按反馈留待硬件上板验收。
