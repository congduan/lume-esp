# r344 implementation report - `lume check` built-in allocator steady-state gate (`alloc-gate`)

Upgrades QuickJS PSRAM allocator leak/drift detection from the standalone r54 script
(`tools/emu/check_alloc_leak.py`) into the default `lume check` regression pipeline
(`tools/lume/check.js`, `tools/lume/lume.js`). Pure `tools/lume/` + `tests/` + docs
changes: zero firmware source edits, zero `sdkconfig` edits, zero changes to
`check_alloc_leak.py` or `tools/emu/run.sh`.

## Section 0 Baseline and pre-flight (raw output)

```
$ git fetch origin
$ git log -1 --oneline
15fe3375 (HEAD -> main, origin/main) docs(r343): add implementation report and roadmap result
$ git status --short --untracked-files=no
(empty)
$ git rev-list --left-right --count HEAD...origin/main
0	0
$ df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.7G  93% /
```

Baseline = `15fe3375`, clean tree, no divergence from `origin/main`. Work proceeded
directly on `main`.

## Section 1 Empirical findings (file paths and line numbers)

| Item | Evidence (actual tree) |
|---|---|
| `tools/lume/check.js` structure | `parsePerf()` at `:92-114`; pipeline `result.steps.push(...)` for `bundle`, optional `fwImage`, `eval`, `layout`, `perf`, optional `visual` at `:255-363`; `result.ok = result.steps.every(s => ('skipped' in s) || s.ok === true)` at `:365`; `stepSummary()` / `render()` at `:382-424` (note `:387` returns `''` when `!step.ok`, so `alloc` summary formatting runs before that guard). |
| `tools/emu/check_alloc_leak.py` contract | `THRESHOLD = 32768` (`:13`); `SECONDS = 13` (`:14`); isolates post-reload serial lines after the last `I \((\d+)\) lume-engine: app eval ok; entering event loop` match (`:46-52`); regex `I \((\d+)\) lume-perf: alloc\.net=(\d+) alloc\.live=(\d+)` (`:51`); growth formula `samples[-1][1] - samples[0][1]` (`:57`); strict less-than pass condition `stable = growth < THRESHOLD` (`:73`, matching `docs/roadmap.md:732`). |
| `tools/emu/run.sh` duration and serial capture | Outputs into `EMU_OUTPUT_DIR` (`:10`), skips `idf.py build` when `EMU_SKIP_BUILD=1` (`:12`), splits `app.frame` into 4 KiB chunks paced every 10 ms starting at `2.500s` (`:45-52`), runs `esp32sim --max-seconds "${EMU_SECONDS:-8}"` (`:57`) writing `$output/serial.log` (`:59`). Empirical runs confirm the default 8 s window yields 6 post-reload `alloc.net` samples (5 steady-state samples after dropping the 1st warmup sample) for both `examples/counter` and `examples/particles`, so `run.sh` needed no duration change. |
| `tools/lume/lume.js` CLI flags | `usage` text at `:18-25`; `parse()` at `:29-118` handles `--json`, `--no-emu`, `--visual`, `--require-fresh-image`, `--timeout` (`:48-55`); `command === 'check'` invokes `check(dir, { ... })` and sets `process.exitCode = result.ok ? 0 : 1` (`:446-450`). |
| Existing check test injection & step-count guards | `tools/lume/lume.test.js:563-759` injects `bundle`, `runEmu`, `hasLayoutSpec`, `runLayout`, `runVisual` via `check(dir, options, deps)`. Three assertions in `tools/lume/lume.test.js:639,716,744` and one in `tests/r329_fwimage_freshness.js:311` hardcoded 4 steps and were updated to 5 (`bundle`, `eval`, `layout`, `perf`, `alloc`). |
| Existing `alloc`/`leak`/`steady` grep | `grep -rn "alloc\|leak\|steady" tools/lume/ tests/` showed zero pre-existing alloc-gate logic in `tools/lume/` (only `Buffer.alloc*`). `tools/emu/check_oom_inject.py:151-156` computes `samples[-1][1] - samples[0][1]` across the entire run purely as diagnostic stdout without gating. |
| Pre-existing `firmware/build/` image mismatch | `firmware/sdkconfig:2694` already had `CONFIG_LUME_PERF_PROFILE=y`, but the cached `firmware/build/CMakeCache.txt:366` pointed at `SDKCONFIG=sdkconfig.r309-off` (`firmware/build/config/sdkconfig.cmake:1750` had `CONFIG_LUME_PERF_PROFILE ""`), so the initial `lume check examples/counter` probe saw zero `lume-perf:` lines. Rebuilding once in-place in `firmware/build` with `-D SDKCONFIG=/home/ubuntu/lume/firmware/sdkconfig` (using `-g0` on `quickjs.c` per the r54/r84/r85 host-swap workaround; restoring the 1 auto-added `CONFIG_LUME_OTA_FW=y` line via `git checkout -- firmware/sdkconfig`) produced the profile-enabled `firmware/build/lume.bin` (`0x288900` bytes) with zero diff under `firmware/`. |

## Section 2 Contract, three-state semantics, and alignment with `check_alloc_leak.py`

1. **Exports in `tools/lume/check.js`**:
   - `export const ALLOC_THRESHOLD_BYTES = 32768;` (matches `tools/emu/check_alloc_leak.py:13`).
   - `export function parseAllocGrowth(serialLog, { threshold = ALLOC_THRESHOLD_BYTES } = {})`
     matches `/alloc\.net=(\d+)\s+alloc\.live=(\d+)/` line-by-line (tolerant of ESP-IDF
     `I (1234) lume-perf:` prefixes and `\r\n` endings), using appearance order without
     depending on timestamps.
2. **Post-reload isolation and steady-state window**:
   - When `serialLog` contains `lume-engine: app eval ok; entering event loop` markers
     (`EVAL_OK_RE`), `parseAllocGrowth` slices after the last marker (matching
     `check_alloc_leak.py:46-52`). Empirical logs prove why this is required: the
     embedded home screen logs `alloc.net=463296` at `t=1.97s`, while `examples/particles`
     runs at `alloc.net=486868` (+23,572 B) after reload. Without post-reload isolation,
     the cross-app delta would contaminate the steady window.
   - When no `EVAL_OK_RE` marker is present (e.g., unit-test log snippets), all lines are
     parsed in order.
   - The first post-reload sample is discarded as warmup (`raw.slice(1)`), and at least 2
     remaining steady-state samples are required (`steady.length >= 2`, i.e., `raw.length >= 3`).
   - Growth formula: `steady[steady.length - 1].net - steady[0].net`, matching
     `check_alloc_leak.py:57` (`samples[-1][1] - samples[0][1]`). This handles GC reclamation
     (negative growth) cleanly without false positives.
3. **Threshold comparison (`<`, not `<=`)**:
   - Empirical verification of `tools/emu/check_alloc_leak.py:73` confirms
     `stable = growth < THRESHOLD` (matching `docs/roadmap.md:732`, which specifies
     `alloc.net` growth strictly less than the threshold).
   - `parseAllocGrowth` uses strict `growth < limit` so `32767` passes and `32768` fails,
     keeping 100% parity with `check_alloc_leak.py`.
4. **Pipeline placement and three-state CLI semantics** (`step: 'alloc'` after `perf`, before `visual` and `result.ok`):
   - **Default (`allocGate: 'auto'`)**: evaluates when emu ran and `>= 2` steady-state
     samples exist (`ok: true` if `growth < threshold`, else `ok: false` with `error` and
     `result.ok = false` / exit 1). If `< 2` steady-state samples exist, records
     `{ step: 'alloc', skipped: 'profile disabled or insufficient samples' }` and does not
     fail the run.
   - **`--alloc-gate` (`allocGate: 'strict'`)**: fails when emu ran with insufficient
     samples (`{ step: 'alloc', ok: false, error: 'insufficient alloc samples (profile disabled?)', threshold, samples }`), preventing silent skips when profiling is explicitly required.
   - **`--no-alloc-gate` (`allocGate: 'off'`)**: skips with `{ step: 'alloc', skipped: 'disabled' }`
     even if the serial log contains a leak. Passing both `--alloc-gate` and
     `--no-alloc-gate` is rejected as mutually exclusive.
   - **`--no-emu` / `--visual`**: unchanged emulator-skip semantics; `alloc` records
     `skipped: '--no-emu'` or `skipped: '--visual uses browser simulator'`.
5. **Text & JSON rendering**:
   - `--json` includes the `alloc` step object in `steps[]`.
   - Text `render()` prints `[PASS]` / `[FAIL]` `alloc    growth <n> B / threshold 32768 B (<k> samples)`
     (plus the `error:` line on failure) or `[SKIP] alloc    <reason>`.

## Section 3 Verification (raw output)

### 3.1 Unit tests (`node --test tools/lume/check.test.js` and `npm test --prefix tools/lume`)

```
$ node --test --test-reporter=tap tools/lume/check.test.js
ok 1 - alloc: constant steady-state samples -> growth 0 and PASS
ok 2 - alloc: linear leak (+50000/sample) fails alloc step and overall check
ok 3 - alloc: 0, 1, or 2 samples are insufficient and skipped in default auto mode
ok 4 - alloc: parses real ESP-IDF CRLF serial lines and isolates post-reload window
ok 5 - alloc: strict --alloc-gate fails when samples are insufficient
ok 6 - alloc: --no-alloc-gate skips the step even when serial log leaks
ok 7 - alloc: threshold boundary uses strict < (aligned with check_alloc_leak.py:73)
ok 8 - alloc: --no-emu and --visual skip alloc without running emu
ok 9 - alloc CLI: --help documents flags, mutually exclusive flags rejected, --json emits alloc step
1..9
# tests 9
# suites 0
# pass 9
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

```
$ npm test --prefix tools/lume -- --test-reporter=tap
1..99
# tests 99
# suites 0
# pass 99
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

### 3.2 Real esp32sim integration (`examples/counter` and `examples/particles`)

`examples/particles` was chosen as the heavy interval app because it drives a continuous
50 ms (`20 Hz`) physics + 220-particle canvas draw loop using preallocated typed arrays,
exercising active per-tick JS execution and rendering under `CONFIG_LUME_PERF_PROFILE=y`.

```
$ node tools/lume/lume.js check examples/counter
lume check examples/counter

[PASS] bundle   2249 bytes (75 ms)
[PASS] eval     2x "app eval ok; entering event loop"
[PASS] layout   R1 PASS  R2 PASS  R3 PASS  R4 PASS  R5 PASS  R6 PASS  R7 PASS
[PASS] perf     fps 12, render avg 11.7 ms, max 41.4 ms, eval avg 16.3 ms
[PASS] alloc    growth 0 B / threshold 32768 B (5 samples)

screenshot: artifacts/check/counter/tft.png
RESULT: PASS (5 steps, 0 failed; exit 0)

$ grep -E "lume-engine: app eval ok|lume-perf: alloc\." artifacts/check/counter/serial.log
I (1967) lume-engine: app eval ok; entering event loop
I (1969) lume-perf: alloc.net=463296 alloc.live=166
I (2736) lume-engine: app eval ok; entering event loop
I (2738) lume-perf: alloc.net=440880 alloc.live=159
I (3739) lume-perf: alloc.net=440880 alloc.live=159
I (4740) lume-perf: alloc.net=440880 alloc.live=159
I (5741) lume-perf: alloc.net=440880 alloc.live=159
I (6742) lume-perf: alloc.net=440880 alloc.live=159
I (7743) lume-perf: alloc.net=440880 alloc.live=159
```

```
$ node tools/lume/lume.js check examples/counter --json
{
  "ok": true,
  "app": "examples/counter",
  "steps": [
    { "step": "bundle", "ok": true, "bytes": 2249, "ms": 17 },
    { "step": "eval", "ok": true, "marker": "app eval ok", "evalOkCount": 2 },
    { "step": "layout", "ok": true, "rules": { "R1": "PASS", "R2": "PASS", "R3": "PASS", "R4": "PASS", "R5": "PASS", "R6": "PASS", "R7": "PASS" } },
    { "step": "perf", "ok": true, "fps": 12, "renderAvgUs": 11688, "renderMaxUs": 41360, "evalAvgUs": 16287 },
    { "step": "alloc", "ok": true, "growth": 0, "threshold": 32768, "samples": 5 }
  ],
  "screenshot": "artifacts/check/counter/tft.png",
  "fwImage": { "stale": false, "reason": "ok", "imageBase": "03eec045", "head": "15fe3375", "preludeChangedSinceImage": [] }
}
```

```
$ node tools/lume/lume.js check examples/particles
lume check examples/particles

[PASS] bundle   8318 bytes (26 ms)
[PASS] eval     2x "app eval ok; entering event loop"
[SKIP] layout   no layout expectations for particles
[PASS] perf     fps 22, render avg 8.3 ms, max 18.1 ms, eval avg 29.2 ms
[PASS] alloc    growth 0 B / threshold 32768 B (5 samples)

screenshot: artifacts/check/particles/tft.png
RESULT: PASS (5 steps, 0 failed; exit 0)

$ grep -E "lume-engine: app eval ok|lume-perf: alloc\." artifacts/check/particles/serial.log
I (1967) lume-engine: app eval ok; entering event loop
I (1969) lume-perf: alloc.net=463296 alloc.live=166
I (2798) lume-engine: app eval ok; entering event loop
I (2800) lume-perf: alloc.net=486868 alloc.live=176
I (3835) lume-perf: alloc.net=486868 alloc.live=176
I (4900) lume-perf: alloc.net=486868 alloc.live=176
I (5903) lume-perf: alloc.net=486868 alloc.live=176
I (6971) lume-perf: alloc.net=486868 alloc.live=176
I (7981) lume-perf: alloc.net=486868 alloc.live=176
```

### 3.3 `--no-emu`, full JS harness regression, and website check

```
$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (64 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (5 steps, 0 failed; exit 0)
```

```
$ total=0; fails=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "total=$total fails=$fails"
total=170 fails=0
```

```
$ python3 scripts/check_website.py
examples.html gallery up to date (96 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base 03eec045, 4/4 files ok)
API: 214 catalog entries, 214 type declarations, 39 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
```

## Section 4 Firmware diff, disk usage, and scope boundaries

- **Firmware changes**: none (`git diff --stat -- firmware/ sdkconfig*` is empty). The
  in-place `firmware/build` rebuild only compiled the already-committed `firmware/sdkconfig`
  (`CONFIG_LUME_PERF_PROFILE=y`) into the existing `firmware/build/` directory without
  creating any `build-*` directory or modifying any tracked firmware file.
- **Disk usage**:
  ```
  $ df -h /
  Filesystem      Size  Used Avail Use% Mounted on
  /dev/vda2        50G   44G  3.7G  93% /
  ```
  `artifacts/check/` is 6.7 MB total (each file <= 676 KB).
- **Honest scope / not on-device acceptance**:
  - All evidence in this round is host unit test + esp32sim emulator verification; no
    physical ESP32-S3 board acceptance was performed.
  - `alloc.net` reflects only the QuickJS PSRAM allocator hooks (`s_psram_mf`); direct
    C/canvas PSRAM allocations, LVGL buffers, and FreeRTOS task stacks are outside this
    counter's scope.
