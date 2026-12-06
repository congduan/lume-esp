# Lume r327 Report — `lume.perf.onFrame` Profile-Only Frame-Budget Profiler

## 0. Baseline and Working Tree Check

Raw pre-work check output:

```text
$ git fetch origin
$ git log -1 --oneline
86f459ab (HEAD -> main, origin/main) docs(r326): record inbox_swipe verification report
$ git status --short
(empty)
$ git rev-list --left-right --count HEAD...origin/main
0	0
$ df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   45G  2.9G  94% /
```

Baseline HEAD is `86f459ab`, synchronized with `origin/main`, with a clean working tree.

---

## 1. Empirical Source Audit

Every design decision was verified against the live repository sources before editing:

| Item | File & Lines | Empirical Finding |
|---|---|---|
| Allocator stats | `firmware/components/lume-engine/lume_engine.c:162-166, 257-266` | `s_alloc_net_bytes` (:165) and `s_alloc_live` (:166) are engine-task-owned statics gated by `#if CONFIG_LUME_PERF_PROFILE`; `lume_engine_alloc_stats()` (:257-266) reads them. |
| r36b 1 s profile point | `firmware/components/lume-engine/lume_engine.c:4814-4835` | Inside the inner event loop, `CONFIG_LUME_PERF_PROFILE` samples JS heap and emits `lume-perf: alloc.net=%u alloc.live=%u` (:4831-4832) every 1,000,000 us. |
| r140 `lume.perf` binding | `firmware/components/lume-engine/lume_engine.c:3381-3412, 3431-3441`; `firmware/components/lume-engine/include/lume_perf_binding.h:1-29` | `js_perf_oom_state` (:3387) and `js_perf_alloc_stats` (:3399) live directly in `lume_engine.c` under `#if CONFIG_LUME_PERF_PROFILE` and construct null-prototype objects via `JS_NewObjectProto(ctx, JS_NULL)`. `register_bindings` (:3433-3440) builds the null-prototype `lume.perf` object. `lume_perf_binding.h` defines r140 tokens with `LUME_PERF_METHOD_COUNT == 2` (asserted by `tests/apps_protocol.c:298`). |
| Inner event loop & tick boundary | `firmware/components/lume-engine/lume_engine.c:4839-4942` | `event_wait` is `pdMS_TO_TICKS(20)` (or `5` when `s_fast_js_tick` is active under `CONFIG_LUME_RENDER_ENGINE`). After `xQueueReceive(s_evt_queue, &evt, event_wait)` returns, the loop dispatches the dequeued event (if not `RELOAD`/`LAUNCH`/unhandled `BACK`), runs `drain_removals()` (:4921), `dispatch_audio_record()` (:4922), `call_app_hook("__lume_tick")` (:4923), and up to 64 `JS_ExecutePendingJob` microtasks (:4928-4941). No monotonic tick counter existed yet; added static `uint32_t s_frame_tick`. |
| Teardown paths | `firmware/components/lume-engine/lume_engine.c:4720-4725, 5011-5019` | Both failed-eval teardown (:4722) and normal app-recycle teardown (:5014) release context-owned `JSValue`s (`raycast_release(ctx)`) before `JS_FreeContext(ctx)`. `perf_frame_release(ctx)` is placed at both points. |
| Kconfig & sdkconfig | `firmware/components/lume-perf/Kconfig:2-4`; `firmware/sdkconfig:2694`; `firmware/sdkconfig.r309-off:2695` | `config LUME_PERF_PROFILE` defaults `n`. Tracked `firmware/sdkconfig:2694` has `CONFIG_LUME_PERF_PROFILE=y` (with `CONFIG_LUME_RENDER_ENGINE=y`); `firmware/build/CMakeCache.txt:366` uses `firmware/sdkconfig.r309-off` (`# CONFIG_LUME_PERF_PROFILE is not set`). |
| Console / JS logging | `firmware/components/lume-engine/lume_engine.c:667` | QuickJS-NG on firmware does not expose a global `console` object; `lume.log(...)` (mirrored as `lume.system.log`) is the firmware JS logger (`I (ms) lume-engine: js: ...`). |
| `.d.ts` style & prior state | `runtime/types/lume.d.ts:762-763, 1705-1718` | `lume.perf` had no declaration in `lume.d.ts` prior to r327. New `declare namespace lume.perf` follows `lume.imgscale` / `lume.system` JSDoc conventions and documents `oomState`, `allocStats`, `onFrame`, and `FrameSample`. |
| Prelude timer & soft anim | `firmware/components/lume-engine/prelude/prelude.js:560-574, 602-613, 748-750` | `__setTimer` (:560) registers timers; `__lume_tick()` (:602-613) flushes lists and fires due timers (`t.due = now + t.period`, skipping missed ticks without burst); `__animSoftStart()` (:748-750) creates the shared 16 ms interval `lume.system.setInterval(__animSoftTick, 16)`. |
| emu profile flow | `tools/emu/check_alloc_leak.py:17-57`; `tools/emu/README.md:18, 22-38` | `prepare.mjs` builds a `LUME` frame, `actions.txt` uses `2.5 serial-file <frame>`, and `esp32sim` runs with `--chip s3 --board lume-amoled216 --boot rom ... --console all --no-dump`. |
| Host runner stubbing | `tests/lib/prelude_runner.js:429-588` | `runApp()` creates the default non-profile `lume` object (no `lume.perf`). `tests/r327_perf_onframe.js` installs a per-run profile stub on `app.lume.perf` after `runApp('')`, leaving `prelude_runner.js` completely unchanged. |
| Existing `onFrame` grep | `grep -rn "onFrame\|frameCost\|lume.perf"` | Zero partial implementations in `firmware/`, `runtime/`, `examples/`, or `tools/`. Only unrelated test hook `onFrame` in `tests/gateway_upstream.js:143,159,884,1007,1492,1537` (audio wire-frame counter). |
| 16 ms resident interval apps | `examples/*/app.js`, `prelude.js:749`, `runtime/shell.js:870` | **Honest count:** only **1** example directly creates a 16 ms `setInterval`: `examples/mobile_motion/app.js:32,1041` (`var MM_TICK_MS = 16`). Additionally, the engine prelude's `__animSoftStart()` (`prelude.js:748-750`) runs a 16 ms interval whenever JS-paced animations are active (used by `examples/abc123/app.js:95,97`, `examples/games_2048/app.js:76`, `examples/list_swipe/app.js:89-90`, `examples/mobile_motion/app.js:872-927`), and `shell.Slider` (`runtime/shell.js:870`) uses a 16 ms easing interval when `animateMs > 0`. Other continuous-loop examples use slower periods: `examples/speedometer/app.js:155,157` (20 ms), `examples/music_player/app.js:689` (20 ms), `examples/fishtank/app.js:343` & `examples/flapdot/app.js:448` (33 ms), `examples/particles/app.js:373` (50 ms), and `examples/watchface/app.js:399` (100 ms + 1000 ms). |

---

## 2. API Contract, Placement, and Design Trade-Offs

### 2.1 C Placement and Lifecycle

- **Placement:** Implemented entirely inside `firmware/components/lume-engine/lume_engine.c` under `#if CONFIG_LUME_PERF_PROFILE`, right beside r140's `js_perf_oom_state` and `js_perf_alloc_stats`. No new component, no Kconfig changes, no `CMakeLists.txt` changes, and `lume_perf_binding.h` stays untouched so `tests/apps_protocol.c` (`LUME_PERF_METHOD_COUNT == 2`) and all R166 allowlist guards remain green.
- **Lifecycle:** Callback (`s_frame_cb`), reused sample object (`s_frame_sample`), and six cached `JSAtom` keys are stored as engine-task-owned statics (single thread, no locks). Replacing a callback `JS_DupValue`s the new function before `JS_FreeValue`ing the old one (safe for self-replacement and leak-free). Calling `onFrame(null)` frees the callback, sample object, and atoms (idempotent, returns `0`). Both failed-eval teardown (`lume_engine.c:4722`) and normal reload/launch teardown (`lume_engine.c:5014`) call `perf_frame_release(ctx)` before `JS_FreeContext(ctx)`.
- **Tick semantics:** `s_frame_tick` resets to `0` at inner-loop entry and pre-increments (`++s_frame_tick`) each tick, giving `1, 2, 3, ...` with unsigned 32-bit modulo-`2^32` wrap (`0xFFFFFFFF -> 0`). `costUs` is `esp_timer_get_time()` delta across event dispatch + `drain_removals` + `dispatch_audio_record` + `__lume_tick` + Promise jobs (clamped `>= 0`). `lateUs` is `max(0, frame_t0 - s_frame_due_us)` against the nominal next tick deadline (`prev_t0 + period_us`, where `period_us` is 20,000 us or 5,000 us in `s_fast_js_tick` mode).

### 2.2 Three Key Design Trade-Offs

1. **Strict profile-only gating (0-byte default build delta):** Every static variable, helper, registration line, and loop instrumentation line is wrapped in `#if CONFIG_LUME_PERF_PROFILE`, and the `#else` branch of `xQueueReceive` preserves the exact baseline expression. Default firmware (`CONFIG_LUME_PERF_PROFILE` off) compiles to the exact same `lume.bin` size (`0x2f0560`, `3,081,447` B total, `0` bytes difference in every section; see §4.2).
2. **Reused null-prototype `sample` object vs per-tick allocation:** A single `JS_NewObjectProto(ctx, JS_NULL)` object and six `JSAtom` keys are created once on registration and overwritten in place with immediate integer values each tick. Trade-off: callbacks must copy fields they want to retain rather than storing the `sample` reference, in exchange for **zero per-tick JS object allocations** (verified in esp32sim: `heapFree` and `live` stay completely flat across hundreds of ticks on both `frame_budget` and `particles`).
3. **Exception isolation and >200 ms callback backpressure:** During `perf_frame_dispatch`, local `JS_DupValue` references hold the callback and sample across `JS_Call` so in-callback `onFrame(null)` or re-registration cannot UAF. If the callback throws, the pending QuickJS exception is cleared via `JS_GetException` + `JS_FreeValue` without emitting per-tick serial logs, and subsequent ticks proceed normally. If a single callback execution exceeds `LUME_PERF_FRAME_CB_BUDGET_US` (200,000 us), `s_frame_skip_next` skips the observer on the immediately following tick and re-anchors `s_frame_due_us`, ensuring no sample queue or backlog builds up and the engine keeps servicing input and timers.

### 2.3 Consumer App (`examples/frame_budget/app.js`, 85th Example)

- **Adaptive layout shim:** Copied the r230 `__A_*` shim (`SW`, `SH`, `__A_ADAPT`, `__A_KX`, `__A_KY`, `__A_SX`, `__A_SY`, `__A_style`, `__A_props`, `__A_View`, `__A_Text`, `__A_Button`) from `examples/adc_meter/app.js:4-22,77-89`, keeping all UI inside the `[76, 404]` round safe square so it adapts cleanly to `466x466` round and `480x480` square screens with `>= 48 px` touch targets.
- **View bars vs `shell.Progress`:** Chose pure `View` bar tracks + bound-width fill `View`s instead of `import '../../runtime/shell.js'` + `shell.Progress`. Rationale: keeps `examples/frame_budget/app.js` a conservative plain global script (4,855 B bundled vs ~42 KB with shell), allows distinct fill colors for `costUs` (`#40D8B0` vs 16,000 us) and `lateUs` (`#38BDF8` vs 2,000 us), and integrates directly with `__A_*` scaling.
- **Profile-only guard & summary logging:** Guards `lume.perf && typeof lume.perf.onFrame === 'function'`, rendering `perf n/a` cleanly when unavailable. Under profile builds, `onFrame` only writes scalars and a pre-allocated 64-entry ring buffer; UI signals refresh at 4 Hz (`250 ms`), and one `lume.log('FRAME avgCost=... p99=... maxLate=... tick=... heapFree=... live=... load=...')` summary is emitted once per second. Zero C-side logging.
- **Layout expectations:** Not added to `tools/emu/layout_expectations.json` because `frame_budget` shows dynamic live telemetry numbers and `perf n/a` on non-profile default emu images (same precedent as `inbox_swipe` in r326).

---

## 3. Host Verification (Raw Output)

### 3.1 New Harness: `node tests/r327_perf_onframe.js`

```text
PASS lume.perf exists with onFrame; valid cb returns 0, bad args return -1
PASS fake tick dispatch delivers monotonic tick +1 and null-prototype reused sample
PASS onFrame(null) unregisters and repeated null is idempotent
PASS re-registration replaces A with B cleanly without firing A again
PASS throwing callback does not crash engine and ticks keep advancing
PASS sample fields are non-negative integers, negative deltas clamp to 0, uint32 wraps, cooldown skips 1 tick
PASS r140 lume.perf members and CONFIG_LUME_PERF_PROFILE gating intact across .d.ts, header, and engine C
PASS examples/frame_budget/app.js renders perf n/a without lume.perf and reports FRAME summary with lume.perf
ALL r327_perf_onframe CHECKS PASSED (8)
```

### 3.2 Full Host Sweep, CLI Unit Tests, `lume check`, and Docs Checks

```text
$ count=0; fail=0; for f in tests/*.js; do count=$((count+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fail=$((fail+1)); }; done; echo "TOTAL=$count FAIL=$fail"
TOTAL=155 FAIL=0

$ npm test --prefix tools/lume | tail -n 10
1..90
# tests 90
# suites 0
# pass 90
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5788.78434

$ node tools/lume/lume.js check examples/frame_budget --no-emu
lume check examples/frame_budget

[PASS] bundle   4855 bytes (88 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (18 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)

$ node tools/playground/build.mjs (2x idempotency check)
PASS playground build idempotent

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (186 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (85 cards)
HTML pages: 8; internal href/src and anchors checked
API: 186 catalog entries, 186 type declarations, 37 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ git diff -- firmware/ runtime/ tests/ examples/ | grep '^+' | grep -v '^+++' | grep -P '[^\x00-\x7F]' | wc -l
0
$ grep -P '[^\x00-\x7F]' examples/frame_budget/app.js tests/r327_perf_onframe.js | wc -l
0
```

---

## 4. Firmware Builds & esp32sim Evidence

### 4.1 Profile Build (`build-r327-profile`, `CONFIG_LUME_PERF_PROFILE=y`)

```text
[100%] Built target gen_project_binary
lume.bin binary size 0x280ff0 bytes. Smallest app partition is 0x300000 bytes. 0x7f010 bytes (17%) free.
[100%] Built target app_check_size
[100%] Built target app
                           Memory Type Usage Summary
Flash Code (.text) : 1,836,788 bytes
Flash Data         :   646,916 bytes (.rodata 646,660 + .appdesc 256)
DIRAM              :   181,799 bytes (53.19% of 341,760; .text 102,019 / .bss 56,576 / .data 23,204)
IRAM               :    16,384 bytes (100.0%)
Total image size   : 2,625,391 bytes
```

### 4.2 Default Non-Profile Size Comparison (`sdkconfig.r309-off`, `CONFIG_LUME_PERF_PROFILE` off)

| Metric | Baseline `86f459ab` (`firmware/build`) | r327 (`build-r327-default`) | Delta |
|---|---:|---:|---:|
| `lume.bin` size | `0x2f0560` | `0x2f0560` | **0** |
| Flash Code `.text` | `2,057,020` B | `2,057,020` B | **0** |
| Flash Data (`.rodata` + `.appdesc`) | `882,804` B (`882,548` + `256`) | `882,804` B (`882,548` + `256`) | **0** |
| DIRAM (`.bss` / `.text` / `.data`) | `248,215` B (`123,056` / `101,891` / `23,268`) | `248,215` B (`123,056` / `101,891` / `23,268`) | **0** |
| IRAM | `16,384` B | `16,384` B | **0** |
| Total image size | `3,081,447` B | `3,081,447` B | **0** |

This confirms the `#if CONFIG_LUME_PERF_PROFILE` gate strips all r327 code and data completely from non-profile builds.

### 4.3 esp32sim Run 1: `examples/frame_budget` (Profile Image, 19 s)

Raw serial lines from `artifacts/r327/frame_budget-serial.log`:

```text
I (1952) lume-engine: app eval ok; entering event loop
I (2671) lume-engine: engine recv RELOAD -> recycle runtime
RELOAD OK 4855
I (2744) lume-engine: app eval ok; entering event loop
I (3748) lume-engine: js: FRAME avgCost=85 p99=305 maxLate=1000 tick=49 heapFree=4533732 live=158 load=0
I (4753) lume-engine: js: FRAME avgCost=108 p99=788 maxLate=3000 tick=99 heapFree=4533732 live=158 load=0
I (5756) lume-engine: js: FRAME avgCost=91 p99=308 maxLate=3000 tick=149 heapFree=4533732 live=158 load=0
I (6759) lume-engine: js: FRAME avgCost=90 p99=308 maxLate=3000 tick=199 heapFree=4533732 live=158 load=0
I (7762) lume-engine: js: FRAME avgCost=90 p99=308 maxLate=3000 tick=249 heapFree=4533732 live=158 load=0
I (12780) lume-engine: js: FRAME avgCost=91 p99=308 maxLate=3000 tick=499 heapFree=4533732 live=158 load=0
I (15789) lume-engine: js: FRAME avgCost=90 p99=308 maxLate=3001 tick=649 heapFree=4533732 live=158 load=0
I (18802) lume-engine: js: FRAME avgCost=129 p99=1257 maxLate=3000 tick=799 heapFree=4533732 live=158 load=0
```

Observation: `heapFree=4533732` and `live=158` remained byte-for-byte constant across 799 ticks (zero per-tick heap drift from the reused sample object). Screenshot saved at `artifacts/r327/frame_budget.png` (676 KB, 480x480).

### 4.4 esp32sim Run 2: Unmodified `examples/particles` (Profile Image, 18 s)

`examples/particles/app.js` was NOT modified (`git diff -- examples/particles` is empty). For this capture, an ephemeral scratch bundle concatenated unmodified `examples/particles/app.js` with a 1-second `lume.perf.onFrame` observer epilogue. Raw serial lines from `artifacts/r327/particles-serial.log`:

```text
I (2673) lume-engine: engine recv RELOAD -> recycle runtime
RELOAD OK 8966
I (2780) lume-engine: app eval ok; entering event loop
I (3887) lume-engine: js: FRAME avgCost=44329 p99=50911 maxLate=51000 tick=16 heapFree=4036472 live=171
I (4596) lume-engine: js: PARTICLES PERF js_avg_ms=50.44 js_max_ms=51
I (4953) lume-engine: js: FRAME avgCost=50771 p99=51203 maxLate=53000 tick=31 heapFree=4036472 live=171
I (5961) lume-engine: js: FRAME avgCost=51569 p99=53719 maxLate=54000 tick=45 heapFree=4036472 live=171
I (6432) lume-engine: js: PARTICLES PERF js_avg_ms=53.04 js_max_ms=61
I (7046) lume-engine: js: FRAME avgCost=62019 p99=68071 maxLate=68000 tick=58 heapFree=4036472 live=171
I (9048) lume-engine: js: PARTICLES PERF js_avg_ms=84.16 js_max_ms=108
I (9182) lume-engine: js: FRAME avgCost=100114 p99=106313 maxLate=106000 tick=77 heapFree=4036472 live=171
I (13028) lume-engine: js: PARTICLES PERF js_avg_ms=138.52 js_max_ms=183
I (13664) lume-engine: js: FRAME avgCost=179339 p99=187157 maxLate=187000 tick=104 heapFree=4036472 live=171
```

Observation: `lume.perf.onFrame` tracks the rising JS tick duration (`44.3 ms -> 50.8 ms -> 100.1 ms -> 179.3 ms`) in lockstep with `particles`'s own `PARTICLES PERF` timer, while `heapFree=4036472` and `live=171` remain completely steady.

---

## 5. Scope, Cleanup, and Honesty Boundary

- **`firmware/` diff:** Only `firmware/components/lume-engine/lume_engine.c` changed (+201 / -1 lines, all `#if CONFIG_LUME_PERF_PROFILE` gated). No changes to prelude, vendored QuickJS/LVGL, Kconfig, default `sdkconfig`, or `lume_perf_binding.h`.
- **Disk cleanup:** Temporary directories `firmware/build-r327-profile`, `firmware/build-r327-default`, and both temporary `sdkconfig.r327-*` files were removed. Post-cleanup disk status: `/dev/vda2 50G 45G 2.8G 95% /`.
- **No on-device hardware acceptance claimed:** All timing numbers (`costUs`, `lateUs`, `avgCost`, `p99`, `maxLate`) and screenshots come from **esp32sim** (emulated clock; does not model physical QSPI panel timing, TE phase, or CST9220 touch interrupts). Real-board frame budget and touch behavior remain deferred to hardware bring-up.
