# Lume r348 Report — `lume.perf.jsStats()` Profile-Only JS-Side Perf Counters

## 0. Baseline and Working Tree Check

Raw pre-work check output:

```text
$ git fetch origin
$ git log -1 --oneline
1c6a0450 (HEAD -> main, origin/main) docs(r347): document contract gate and add r347 report and roadmap result
$ timeout 15 git status --short --untracked-files=no
(empty)
$ git rev-list --left-right --count HEAD...origin/main
0	0
$ df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.7G  93% /
```

Baseline HEAD is `1c6a0450`, synchronized with `origin/main`, with a clean working tree.

---

## 1. Empirical Source Audit

Every premise was checked directly against the repository sources before editing:

| Item | File & Lines | Empirical Finding |
|---|---|---|
| Timer table & registration | `firmware/components/lume-engine/prelude/prelude.js:559-584` | `var __timers = {}, __nextTimer = 1;` (:559); `__setTimer(cb, delay, repeat)` (:560-569) inserts `{cb, due: lume._nowMs() + ms, period: ms, repeat}`; `lume.system` (:570-584) wraps `setInterval`/`setTimeout`/`clearInterval`/`clearTimeout`. |
| Tick loop (`__lume_tick`) | `firmware/components/lume-engine/prelude/prelude.js:602-613` | Already snapshots `var now = lume._nowMs(), ids = Object.keys(__timers);` once (:604), flushes `__lists` (:605), and iterates `ids` (:606-612), skipping `!t || now < t.due`. Counting due timers inside this existing loop requires zero extra `Object.keys` walk and no second `_nowMs()` call. |
| Animation tables | `firmware/components/lume-engine/prelude/prelude.js:650-653, 693-703, 719-750, 816-998, 1144-1149` | Three animation paths share two tables: native `__animTo` (:831-847) writes `__animActive[key]`; JS-paced soft `anim.to` (:863-882) and `anim.keyframes` (:887-915) write BOTH `__animActive[key]` AND `__animSoft[key]` and start a shared 16 ms interval (`__animSoftStart` :748-750); theme crossfade `__animSoftTo` (:693-703) writes `__animSoft[key]` only. `sequence` (:925) and `stagger` (:962) delegate to `anim.to`. Completion (`__animSoftTick` :745, `__lume_dispatchAnimComplete` :1144-1149) and `cancel` (:916-920) all call `__animForget(key)` (:816-826) which deletes from both tables. Therefore distinct in-flight animations equals the union `|__animActive U __animSoft|` without double-counting. |
| Multi-app entries | `firmware/components/lume-engine/prelude/prelude.js:526-543` | `lume.apps.entries()` calls `lume.apps.list()` and returns an array of `{id, label, icon, color}` entries (`[]` when empty or when `list` is unavailable). |
| Prelude build pipeline | `firmware/components/lume-engine/gen_lume_scripts.py:8-60`; `firmware/components/lume-engine/CMakeLists.txt:15-28`; `firmware/components/lume-engine/lume_scripts.c:1-3` | `gen_lume_scripts.py` embeds `prelude.js` verbatim into `const char lume_prelude_js[]` unconditionally (no `#if CONFIG_LUME_PERF_PROFILE` stripping). Any byte added to `prelude.js` grows non-profile `.rodata` by that exact byte count (confirmed by `docs/r330-report.md:245`, where editing `prelude.js` added `+4,368` B to non-profile Flash Data). |
| Config-gated post-prelude shim precedent | `firmware/components/lume-engine/lume_engine.c:4829-4855` (now `:5019-5043` with r348) | Immediately after `eval_cached_script(ctx, lume_prelude_js, ...)`, `lume_engine.c` evaluates `#if CONFIG_LUME_RENDER_ENGINE` `k_static_layer_shim` via `eval_buf`. Using this same pattern under `#if CONFIG_LUME_PERF_PROFILE` keeps `prelude.js` untouched and guarantees 0-byte default build size delta. |
| r140 + r327 `lume.perf` C bindings | `firmware/components/lume-engine/lume_engine.c:3382-3583, 3604-3617` (now `:3382-3780`) | `lume.perf` is constructed with `JS_NewObjectProto(ctx, JS_NULL)` under `#if CONFIG_LUME_PERF_PROFILE`, exposing `oomState`, `allocStats`, and `onFrame`. `static uint32_t s_frame_tick;` (:3430) resets to `0` at inner-loop entry and pre-increments (`++s_frame_tick`) in `perf_frame_dispatch` (:3535) on every tick regardless of whether an `onFrame` callback is registered. |
| QuickJS-NG property enumeration | `firmware/components/quickjs-ng/quickjs.h:1018-1024`; `quickjs.c:9790-9855`; `lume_engine.c:2927` | `JS_GetOwnPropertyNames(..., JS_GPN_STRING_MASK \| JS_GPN_ENUM_ONLY)`, `JS_GetOwnProperty(ctx, NULL, obj, atom)` (NULL `desc` skips value dup), and `JS_FreePropertyEnum` are already used in `lume_engine.c`. |
| `.d.ts` & contract gate | `runtime/types/lume.d.ts:2375-2415`; `tools/lume/contract.js:56` | `declare namespace lume.perf` already exists (r140 + r327) and `lume.perf` is already listed in `KNOWN_C_BACKED_NAMESPACES` (`contract.js:56`). |
| Example syntax & console check | `examples/frame_budget/app.js:1-35, 153`; `examples/accordion_demo/app.js:1`; `examples/counter/app.js:1`; `lume_engine.c` | `accordion_demo/app.js:1` uses `import '../../runtime/shell.js';` (for `shell.Accordion`); `counter/app.js` and `frame_budget/app.js` are conservative plain global scripts (`var`/`function`, zero imports). `perf_jsstats` needs no `shell.js` and no Canvas, so it copies the r230 adaptive shim verbatim from `examples/frame_budget/app.js:1-35`. Firmware QuickJS-NG has no global `console`; `lume.log(...)` is the firmware JS logger (`I (ms) lume-engine: js: ...`). |
| Host runner | `tests/lib/prelude_runner.js:46-50, 400, 732-752`; `tests/r327_perf_onframe.js:35-126` | `runApp()` creates a non-profile `lume` (no `lume.perf`) and accepts `options.apps`. Leaving `prelude.js` and `prelude_runner.js` unchanged keeps `preludeChangesSince3514c76()` and all 171 existing host harnesses green. |

---

## 2. Contract & Design Decisions

### 2.1 Public Contract (`lume.perf.jsStats()`)

- **Availability:** Profile-only (`CONFIG_LUME_PERF_PROFILE=y`). Absent on default firmware builds and in the browser playground (`lume.perf === undefined`).
- **Return value:** A fresh **null-prototype** plain object (`Object.getPrototypeOf(s) === null`) with five non-negative integer fields:
  - `tick`: `uint32` monotonic tick counter from the exact same `s_frame_tick` as `onFrame`'s `sample.tick` (wraps modulo `2^32`).
  - `timers`: due timers dispatched in the most recent `__lume_tick()` pass (not table size).
  - `timersLive`: live entries currently in `__timers`.
  - `anims`: distinct in-flight animations in `__animActive U __animSoft` (covers native `anim.to`, soft `anim.to`/`keyframes`/`sequence`/`stagger`, and theme crossfades without double-counting).
  - `apps`: registered app count from `lume.apps.entries().length`, or `0` when unavailable (never throws).
- **Invariants:** Strictly read-only, zero side effects on `__timers` / `__animActive` / `__animSoft`, zero serial logging in C, and zero changes to r327 `onFrame` or r140 `oomState`/`allocStats`.

### 2.2 Three Key Design Trade-Offs (Empirical Conclusions)

1. **Single implementation path in C (`lume_engine.c`) + profile-only `__lume_tick` shim (no `prelude.js` edits, 0-byte non-profile size delta):**
   - *Why not put `if (lume.perf) { lume.perf.jsStats = ... }` in `prelude.js`?* Empirical inspection of `gen_lume_scripts.py` proved `prelude.js` is embedded unconditionally into `lume_scripts.inc` `.rodata`. Adding JS code to `prelude.js` would increase non-profile `lume.bin` size by several hundred bytes, failing the 0-byte default-build gate.
   - *Chosen single path:* All r348 runtime code lives strictly inside `#if CONFIG_LUME_PERF_PROFILE` in `firmware/components/lume-engine/lume_engine.c`: `js_perf_js_stats` (`:3689-3742`) registered on `lume.perf` (`:3776-3778`), plus a 10-line post-prelude shim `k_perf_js_tick_shim` (`:5019-5043`, mirroring `k_static_layer_shim` directly above it). Non-profile builds compile out 100% of r348 (`0` B delta in every memory section; see §4.2). No `#ifdef __HOST__` dual path exists; `tests/r348_perf_jsstats.js` extracts and executes the exact `k_perf_js_tick_shim` string directly from `lume_engine.c`.
2. **Zero hot-path overhead proof:**
   - Inside `__lume_tick()`, `k_perf_js_tick_shim` reuses the single `Object.keys(__timers)` snapshot and `now = lume._nowMs()` already present in `prelude.js:604`. It only sets `__perf_last_timers = 0` on tick entry and increments `__perf_last_timers++` right before each due `t.cb()` call (so even a timer callback calling `jsStats()` sees the live tick's fired count).
   - `timersLive`, `anims`, and `apps` are computed **lazily inside `js_perf_js_stats()`** only when a caller invokes `lume.perf.jsStats()`, using QuickJS-NG's `JS_GetOwnPropertyNames` / `JS_GetOwnProperty(ctx, NULL, ...)` with zero per-tick work and zero C-side logging.
3. **Same-source `tick` with r327 `onFrame`:**
   - `js_perf_js_stats()` reads `static uint32_t s_frame_tick` directly (`JS_NewUint32(ctx, s_frame_tick)` at `lume_engine.c:3736`), the exact same C variable incremented in `perf_frame_dispatch()` (`lume_engine.c:3535`) and copied into `sample.tick` (`:3555`). Because `++s_frame_tick` runs before the `JS_IsUndefined(s_frame_cb)` early return, `jsStats().tick` advances monotonically on every tick even without an active `onFrame` listener, and equals `sample.tick` identically when sampled inside `onFrame`.

### 2.3 Profile-Only Gate Proof (`git diff` excerpt)

All three hunks in `firmware/components/lume-engine/lume_engine.c` are strictly enclosed by `#if CONFIG_LUME_PERF_PROFILE`:

```c
// Hunk 1 (lume_engine.c:3585-3743): inside existing #if CONFIG_LUME_PERF_PROFILE block
static uint32_t perf_count_own_keys(JSContext *ctx, JSValueConst val) { ... }
static uint32_t perf_count_anims(JSContext *ctx, JSValueConst active, JSValueConst soft) { ... }
static uint32_t perf_count_apps(JSContext *ctx, JSValueConst global) { ... }
static JSValue js_perf_js_stats(JSContext *ctx, ...) {
    ...
    JS_SetPropertyStr(ctx, obj, "tick", JS_NewUint32(ctx, s_frame_tick));
    ...
}
#endif /* CONFIG_LUME_PERF_PROFILE */

// Hunk 2 (lume_engine.c:3764-3780): inside register_bindings #if CONFIG_LUME_PERF_PROFILE
    /* r348: profile-only JS-side counters snapshot. */
    JS_SetPropertyStr(ctx, perf, "jsStats",
                      JS_NewCFunction(ctx, js_perf_js_stats, "jsStats", 0));

// Hunk 3 (lume_engine.c:5019-5043): immediately after lume_prelude_js eval
#if CONFIG_LUME_PERF_PROFILE
        if (ok) {
            static const char k_perf_js_tick_shim[] =
                "var __perf_last_timers=0;"
                "function __lume_tick(){...__perf_last_timers++;t.cb();}}";
            ok = eval_buf(ctx, k_perf_js_tick_shim, sizeof(k_perf_js_tick_shim) - 1,
                          "<lume-perf-tick>");
        }
#endif
```

---

## 3. Host Verification (Raw Output)

### 3.1 New Harness: `node tests/r348_perf_jsstats.js`

```text
PASS lume.perf.jsStats exists and returns null-prototype snapshot with exact fields
PASS timersLive increases on setInterval (+2) and drops on clearInterval (-1)
PASS timers counts due timers dispatched per tick (0ms due -> 1, idle -> 0, 500ms due -> 1)
PASS anims observes soft JS-paced anim.to (0 -> 1 -> 0) and native anim without double count
PASS apps returns lume.apps.entries().length when present and 0 without throwing when absent
PASS tick matches onFrame sample.tick within the same tick and wraps modulo 2^32
PASS jsStats() is read-only and has zero side effects across 3 consecutive calls
PASS C profile-only gating, zero ESP_LOG, and lume.d.ts JsStats declaration intact
PASS examples/perf_jsstats/app.js handles profile-off (perf n/a) and profile-on soft anim + timers
ALL r348_perf_jsstats CHECKS PASSED (9)
```

### 3.2 r327 Regression, Full Host Sweep, CLI Unit Tests, `lume check`, `lume contract`, and Docs Checks

```text
$ node tests/r327_perf_onframe.js
PASS lume.perf exists with onFrame; valid cb returns 0, bad args return -1
PASS fake tick dispatch delivers monotonic tick +1 and null-prototype reused sample
PASS onFrame(null) unregisters and repeated null is idempotent
PASS re-registration replaces A with B cleanly without firing A again
PASS throwing callback does not crash engine and ticks keep advancing
PASS sample fields are non-negative integers, negative deltas clamp to 0, uint32 wraps, cooldown skips 1 tick
PASS r140 lume.perf members and CONFIG_LUME_PERF_PROFILE gating intact across .d.ts, header, and engine C
PASS examples/frame_budget/app.js renders perf n/a without lume.perf and reports FRAME summary with lume.perf
ALL r327_perf_onframe CHECKS PASSED (8)

$ count=0; fail=0; for f in tests/*.js; do count=$((count+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fail=$((fail+1)); }; done; echo "SWEEP TOTAL=$count FAIL=$fail"
SWEEP TOTAL=172 FAIL=0

$ npm test --prefix tools/lume | tail -n 10
1..121
# tests 121
# suites 0
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 10636.778258

$ node tools/lume/lume.js check examples/perf_jsstats --no-emu
lume check examples/perf_jsstats

[PASS] bundle   5161 bytes (32 ms)
[PASS] composition 98 playground (39 round + 59 square), 0 problems
[PASS] contract 40 namespaces (82 JS, 250 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (82 JS, 250 d.ts, 0 warning(s))

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (53 ms)
[PASS] composition 98 playground (39 round + 59 square), 0 problems
[PASS] contract 40 namespaces (82 JS, 250 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/playground/build.mjs (2x idempotency check)
PASS playground build idempotent

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (218 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (98 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base 03eec045, 4/4 files ok)
API: 218 catalog entries, 218 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ git diff -- firmware/ runtime/ tests/ examples/ tools/ | grep '^+' | grep -v '^+++' | grep -P '[^\x00-\x7F]' | wc -l
0
$ grep -P '[^\x00-\x7F]' examples/perf_jsstats/app.js tests/r348_perf_jsstats.js | wc -l
0
```

---

## 4. Firmware Builds & esp32sim Evidence

### 4.1 Profile Build (`build-r348-profile`, `CONFIG_LUME_PERF_PROFILE=y`)

```text
2694:CONFIG_LUME_PERF_PROFILE=y
lume.bin binary size 0x288b30 bytes. Smallest app partition is 0x300000 bytes. 0x774d0 bytes (16%) free.
                           Memory Type Usage Summary
Flash Code (.text) : 1,858,584 bytes
Flash Data         :   656,676 bytes (.rodata 656,420 + .appdesc 256)
DIRAM              :   182,119 bytes (53.29% of 341,760; .text 102,019 / .bss 56,896 / .data 23,204)
IRAM               :    16,384 bytes (100.0%)
Total image size   : 2,656,947 bytes
```

### 4.2 Non-Profile Default Size Comparison (`sdkconfig.r309-off`, `# CONFIG_LUME_PERF_PROFILE is not set`)

Both builds compiled with the identical `sdkconfig.r309-off` copy (`build-r348-default`, baseline `1c6a0450` vs r348):

| Metric | Baseline `1c6a0450` (non-profile) | r348 (non-profile) | Delta |
|---|---:|---:|---:|
| `lume.bin` size | `0x2f77b0` (`3,110,832` B) | `0x2f77b0` (`3,110,832` B) | **0** |
| Flash Code `.text` | `2,076,996` B | `2,076,996` B | **0** |
| Flash Data (`.rodata` + `.appdesc`) | `892,084` B (`891,828` + `256`) | `892,084` B (`891,828` + `256`) | **0** |
| DIRAM (`.bss` / `.text` / `.data`) | `248,543` B (`123,384` / `101,891` / `23,268`) | `248,543` B (`123,384` / `101,891` / `23,268`) | **0** |
| IRAM | `16,384` B (`100.0%`) | `16,384` B (`100.0%`) | **0** |
| Total image size | `3,110,703` B | `3,110,703` B | **0** |

This confirms the `#if CONFIG_LUME_PERF_PROFILE` gate strips 100% of r348 code and strings from non-profile firmware builds.

### 4.3 esp32sim Run 1: `examples/perf_jsstats` (Profile Image, 11 s)

**Soft animation trigger choice:** During initial action-script touch testing on the `CONFIG_LUME_RENDER_ENGINE=y` profile image, `lume-touch` logged `touch p=(160,368)` on the `START SOFT ANIM` button (`bbox [76..243, 344..391]`), but `lume_hit_pointer_down` (`lume_render_hit.c:171`) resolves `LUME_HIT_F_GESTURE` to root node 0 rather than a press-only `Button`, so `PRESS` was not dispatched (pre-existing `lume-render-ext` behavior, out of scope for r348). Therefore `examples/perf_jsstats/app.js` schedules one automatic 1200 ms JS-paced soft animation (`easing: 'ease-in-out-cubic'`) after a 1500 ms idle baseline (cancelled if the user presses `START SOFT ANIM` earlier), while keeping `START SOFT ANIM`, `+TIMER`, and `-TIMER` interactive.

Raw serial lines from `artifacts/r348/perf_jsstats-serial.log`:

```text
I (1969) lume-engine: app eval ok; entering event loop
I (2672) lume-engine: engine recv RELOAD -> recycle runtime
RELOAD OK 5161
I (2754) lume-engine: app eval ok; entering event loop
I (3761) lume-engine: js: JSSTATS tick=49 timers=1/3 anims=0 apps=0
I (4770) lume-engine: js: JSSTATS tick=99 timers=1/3 anims=1 apps=0
I (5779) lume-engine: js: JSSTATS tick=149 timers=1/2 anims=0 apps=0
I (6786) lume-engine: js: JSSTATS tick=199 timers=1/2 anims=0 apps=0
I (7793) lume-engine: js: JSSTATS tick=249 timers=1/2 anims=0 apps=0
I (8800) lume-engine: js: JSSTATS tick=299 timers=1/2 anims=0 apps=0
I (9806) lume-engine: js: JSSTATS tick=349 timers=1/2 anims=0 apps=0
I (10813) lume-engine: js: JSSTATS tick=399 timers=1/2 anims=0 apps=0
```

Observation:
- `3761 ms` (`tick=49`): `timers=1/3` (250 ms UI poll + 1000 ms logger + pending 1500 ms startup `setTimeout`), `anims=0`.
- `4770 ms` (`tick=99`): startup one-shot fired (-1 timer) and launched the 1200 ms soft animation (+1 16 ms `__animSoftTick` interval -> `timersLive=3`), reporting **`anims=1`**.
- `5779 ms` (`tick=149`): soft animation completed and cleaned up both the animation entry (**`anims=0`**) and the 16 ms interval (`timersLive` dropped `3 -> 2`, `timers=1/2`).
- Screenshot saved at `artifacts/r348/perf_jsstats.png` (676 KB, 480x480, `<= 1.5 MB`).

### 4.4 esp32sim Run 2: Unmodified `examples/particles` (Profile Image, 10 s)

`examples/particles/app.js` was NOT modified (`git diff -- examples/particles` is empty). An ephemeral scratch bundle concatenated unmodified `examples/particles/app.js` with a 1-second `lume.perf.jsStats()` logger epilogue. Raw serial lines from `artifacts/r348/particles-serial.log`:

```text
I (2674) lume-engine: engine recv RELOAD -> recycle runtime
RELOAD OK 8538
I (2784) lume-engine: app eval ok; entering event loop
I (3890) lume-engine: js: JSSTATS tick=16 timers=2/2 anims=0 apps=0
I (4597) lume-engine: js: PARTICLES PERF js_avg_ms=50.40 js_max_ms=51
I (4954) lume-engine: js: JSSTATS tick=31 timers=2/2 anims=0 apps=0
I (5961) lume-engine: js: JSSTATS tick=45 timers=2/2 anims=0 apps=0
I (6433) lume-engine: js: PARTICLES PERF js_avg_ms=52.96 js_max_ms=61
I (7047) lume-engine: js: JSSTATS tick=58 timers=2/2 anims=0 apps=0
I (8077) lume-engine: js: JSSTATS tick=68 timers=2/2 anims=0 apps=0
I (9047) lume-engine: js: PARTICLES PERF js_avg_ms=84.08 js_max_ms=108
I (9182) lume-engine: js: JSSTATS tick=77 timers=2/2 anims=0 apps=0
```

Observation: `particles` schedules a 50 ms step interval whose execution exceeds 50 ms under emulation, so on each 1 s log tick both the 50 ms step timer and the 1000 ms logger timer are due in the same `__lume_tick` (`timers=2/2`), with zero animations (`anims=0`) and tick cadence (`16, 31, 45, 58, 68, 77`) matching r327's `onFrame` observations.

---

## 5. Scope, Disk Cleanup, and Acceptance Boundary

- **`git diff --stat -- firmware/`:**
  ```text
   firmware/components/lume-engine/lume_engine.c | 188 ++++++++++++++++++++++++++
   1 file changed, 188 insertions(+)
  ```
  Only `firmware/components/lume-engine/lume_engine.c` changed (100% `#if CONFIG_LUME_PERF_PROFILE` gated). `prelude.js`, vendored QuickJS/LVGL, Kconfig, `sdkconfig*`, `lume_perf_binding.h`, and `tools/emu/layout_expectations.json` (not added because `perf_jsstats` renders dynamic live telemetry and `perf n/a` on non-profile images, matching r327 `frame_budget`) are untouched.
- **Disk cleanup:** Removed temporary `firmware/build-r348-profile`, `firmware/build-r348-default`, `firmware/sdkconfig.r348-profile`, and `firmware/sdkconfig.r348-default`. Post-cleanup disk status:
  ```text
  Filesystem      Size  Used Avail Use% Mounted on
  /dev/vda2        50G   44G  3.6G  93% /
  ```
- **No on-device hardware acceptance claimed:** All `JSSTATS` counters, ticks, and screenshots were captured on host Node.js and **esp32sim** (emulated clock; does not simulate physical CO5300 QSPI refresh timing, TE phase, or CST9220 touch interrupts). On-device visuals, touch behavior, and real-time performance remain deferred to physical board bring-up.
