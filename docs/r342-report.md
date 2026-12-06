# r342 implementation report - `lume.ui.shell.Spinner`

Pure-runtime round: one new shell component, one new host harness, one new
example app plus registrations/generated artifacts and docs. No bridge IDs, no
prelude semantics, no C sources, no firmware changes; no emulator and no board
verification.

## Section 0 Baseline and pre-flight (raw output)

```
$ git fetch origin
$ git log -1 --oneline
41f93135 docs(r341): add implementation report
$ git status --short --untracked-files=no
(empty)
$ git rev-list --left-right --count HEAD...origin/main
0	0
```

Baseline = `41f93135`, clean tree, no divergence: no merge required. Work was
done directly on `main` as instructed.

## Section 1 Empirical findings (line numbers are from the actual tree)

The task brief carried approximate line numbers; the numbers below are the
re-grep results. Notable differences: `Slider` is at 1441 (not ~1650) and
`RangeSlider` at 1582 (not ~2400); the export block was 2708-2736 before this
round and is 2779-2808 after inserting `Spinner` (the component itself is
2173-2238, with the `r193` Sparkline comment resuming at 2239).

| Item | Brief reference | Actual / evidence |
|---|---|---|
| `var cleanups = {}` | :4 | `runtime/shell.js:4` - matches |
| `color()` helper | head | `runtime/shell.js:61` - token lookup getter with fallback |
| `positive()` helper | head | `runtime/shell.js:331-336` - enforces `1..max` only, so it cannot express 32..160 / 2..16 / 300..3000 with correct error text; `Spinner` uses a local `dim()` of the same shape with explicit `lo`/`hi` |
| `__lumeScreen` convention | - | `runtime/shell.js:131, 283, 542, 821, 1444, 1586, 2040`; fallback `{w:480,h:480}` |
| `shell.dispose` | :520 | generic implementation is `dispose()` at `runtime/shell.js:376-379` (`delete cleanups[id]` then `fn()`), exported at `runtime/shell.js:2808`. The `delete cleanups[root]` at `:522` belongs to `SwipeRow`'s own `api.dispose`, not the generic chain |
| `Progress` two-state pattern | :2123-2166 | `runtime/shell.js:2123-2167`; `cleanups[root]` at `:2165`, no Canvas, no timer |
| `Slider` | ~:1650 | `runtime/shell.js:1441-1578`; `raf` at `:1496`, `stopEase()` at `:1498-1500`, `setInterval(tickEase, 16)` at `:1511`, `cleanups[canvas]` at `:1572-1576`. No `onPause` registration in this component |
| `RangeSlider` | ~:2400 | `runtime/shell.js:1582-1769`; `stopEase()` at `:1642`, `setInterval(..., 16)` at `:1655`, `offPause` at `:1761`, `cleanups[canvas]` at `:1762-1767` (calls `offPause()`, `stopEase()`, gesture unsubscribes, `removeChild`) |
| `ColorPicker` / `scaledPickerContext` | :2035 / :2023 | `runtime/shell.js:2035-2122` and `:2022-2033`; `scaledPickerContext.arc` at `:2030`; Canvas creation + `onDraw` at `:2087-2109`; `lume.app.onPause` at `:2119` and `cleanups[canvas]` at `:2120` |
| Canvas `arc` API | `lume.d.ts:126` | `runtime/types/lume.d.ts:119-126`: degrees clockwise from +x, `from == to` is a dot, a full 360 sweep is a ring, fractional degrees rounded; implementation `firmware/components/lume-engine/prelude/prelude.js:1776-1783` (opcode 5) and angle guard `:1644-1649` (`-4096..4096`) |
| Canvas PSRAM budget | `prelude.js:1659` | `firmware/components/lume-engine/prelude/prelude.js:1658` `cost = w*h*2*(singleBuf ? 1 : 2)`, `:1659` guard against `SW*SH*4`, `:1663` accumulate; release at `:1182` inside `__dispose`, driven by `__lume_dispatchRemove` at `:2013` |
| `lume.d.ts` shell namespace | :207 | `runtime/types/lume.d.ts:207`; `SliderProps` `:615-640`, `ProgressProps` `:689-703`, `Progress` `:706`. New `SpinnerProps` `:707-741`, `Spinner` `:742` |
| `tests/lib/prelude_runner.js` | - | `runApp` at `:386`; `createNode`/`removeChild`/`canvasDraw` stubs at `:658-673`; `_nowMs`/`_systemTime` at `:676-686`; `__lumeScreen` at `:788`, VM context at `:793`. `r341` `instrument()` at `tests/r341_range_slider.js:23-29`, `tick()` at `:59` |
| Harness structure | - | `tests/r341_range_slider.js:15` (`check()` counter), `:30-39` (`launch`/`runApp`), `:62+` cases; `tests/r337_actionsheet.js:27-35` (`ok()`/`boot()`) |
| Registration chain | :16 / catalog / 94 | `tools/playground/build.mjs:16` now ends in `range_slider_demo, spinner_demo`; `website/playground/page.js:89` card; `website/playground/index.html:3` script tag; `tests/design_token_audit.js:149` and `:449`; `tests/ws_echo.js:220` and `:238` |
| Re-grepped counts | 94 | Before: manifest 94, catalog 94 (39 round + 55 square), both count guards 94. After: 95, catalog 95 (39 round + 56 square), both guards 95 |
| Pre-existing `Spinner` hits | expected zero | `Grep` over `runtime/ examples/ tests/ tools/ website/` returned "No matches found". The only related strings are hand-written `Loading...` placeholders in `examples/ai_chat/app.js:27` and `examples/music_player/app.js:130`, unrelated to this component |

## Section 2 API contract and design choices

Contract implemented as specified: `Spinner({parent, x, y, size, thickness,
color, track, speed, label, visible})` returns a single Canvas node id for
`shell.dispose(node)`. Defaults: centred on screen, size 48, thickness 4,
`accent` / `surfaceAlt` tokens, speed 900 ms, no label, always visible.

1. **Track: one 0..360 arc, not 24 sampled segments.** `lume.d.ts:119-126` and
   `prelude.js:1776-1783` both document that a full 360 sweep draws a ring, so
   the low-contrast track is a single `arc(cx, cy, r, 0, 360, thickness,
   track())` call. The harness asserts one track arc per frame (>= 101 over 101
   frames) and exactly one 270-degree spin arc per frame. A 24-segment loop was
   rejected as unnecessary draw traffic on a 16 ms cadence.
2. **`visible` frame stop is idempotent.** The Canvas owned effect already
   re-runs on signal publishes (the Slider repaint pattern at
   `runtime/shell.js:1520-1524`). `Spinner` reads `visible()` inside `onDraw`,
   compares it to `lastShown`, and only then writes `ATTR_VISIBLE` (numeric 5,
   `prelude.js:224`) and starts/stops the interval. No new subscription
   mechanism is introduced, and no tick performs a repeated `clearInterval` or
   `setInterval`. The harness asserts exact start/clear counts across hidden,
   shown and steady-spinning frames.
3. **Canvas budget.** `cost = size*size*4` for the default double buffer
   (`prelude.js:1658`). Default spinner = 48*48*4 = **9216 B**; four default
   spinners = **36864 B = 4.0%** of `SW*SH*4 = 921600 B` at 480x480. The demo's
   size-96 spinner costs 36864 B. `shell.dispose` calls `lume.removeChild`, and
   the native removal callback (`s.removed(id)` in the host runner) runs
   `__dispose` to credit `__canvasBytes` back to zero; the harness asserts both
   the four-spinner total and the post-dispose zero.
4. **Validator and export placement.** `positive()` only encodes `1..max`, so a
   local `dim()` provides the three distinct ranges with `RangeError`. The
   export sits immediately after `shell.Progress` (`runtime/shell.js:2796`),
   alongside the Canvas + interval control family (`ClickWheel`, `ColorPicker`,
   `Slider`, `RangeSlider`, `Progress`, `Sparkline`) and next to the semantically
   closest loading/progress component.
5. **Clock instrumentation.** `r341`'s `instrument()` injects the fake clock
   *after* `runApp`, which works there because its ease interval starts later.
   `Spinner` starts its interval during construction, so the same primitives
   (`__now`, `lume._nowMs`, `lume._systemTime`, interval wrappers) are prepended
   to the app source. This is the same clock mechanism, with no new runner
   semantics.

## Section 3 Verification (raw output)

```
$ node tests/r342_spinner.js
PASS r342_spinner exported; default props create one canvas node; shell.dispose is idempotent
PASS r342_spinner frame advance: arc angle increases, wraps at 360, one interval reused
PASS r342_spinner parameter validation: RangeError for size/thickness/speed, TypeError for colour
PASS r342_spinner visible signal 0 stops the interval; back to 1 restarts it without per-tick churn
PASS r342_spinner label signal getter updates the text node on the next frame
PASS r342_spinner dispose releases canvas budget; four default spinners stay under the PSRAM budget
PASS r342_spinner app pause disposes the spinner and stops the interval
PASS r342_spinner all pre-existing shell exports remain and Progress still behaves
PASS 8 r342 Spinner cases
```

```
$ for f in tests/*.js; do node "$f" >/dev/null 2>&1 || echo "FAIL $f"; done
total=169
FAILS: none
```

`node tests/r341_range_slider.js` regression: `PASS 10 r341 RangeSlider cases`.
`node tests/design_token_audit.js`: `AUDIT apps=95 violations=0 (round=0 square=0)
accepted=164 (round=59 square=105)`.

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

```
$ node tools/lume/lume.js check examples/spinner_demo --no-emu
[PASS] bundle   73618 bytes (35 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
RESULT: PASS (4 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
[PASS] bundle   2249 bytes (16 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
RESULT: PASS (4 steps, 0 failed; exit 0)
```

Generator idempotency (second run of `build.mjs`, `gen_examples_gallery.py`,
`gen_api_docs.py`; identical digests before and after):

```
5c52eb2dbbd939c5781610410dc1d778ecf137468950c9741946b416eb255829  -
0405460d46b7ddb340cbf6858c7917ebe4e2b4bf9e58eac8c9eb6087aa0f2688  website/playground/sources.js
878196df06e6ee65b6c69f0e70186e3cf5e1543f1332fb9cae7aecc89c9af0c3  website/playground/prelude.js
0bf59c8c12f1434f26fbb7e07a7d7cdcbe63356f3797e0a2ab91d0f272637a56  website/examples.html
47df9e6171fd9a820e9ed1975d833eef0242c819068657a9bb04806f84012cad  website/api.html
IDEMPOTENT: yes
```

```
$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (204 entries)
$ python3 scripts/check_website.py
examples.html gallery up to date (95 cards)
HTML pages: 8; internal href/src and anchors checked
API: 204 catalog entries, 204 type declarations, 38 function namespaces
API missing: none
API invented: none
API duplicates: none
```

Non-ASCII discipline (hand-written code):

```
runtime/shell.js staged additions ............ 0 non-ASCII lines
runtime/types/lume.d.ts staged additions ..... 0
tests/r342_spinner.js staged additions ....... 0
examples/spinner_demo/app.js additions ....... 0
commit 4 total ............................... 1 (page.js bilingual metadata only,
                                                  repo convention; generated snapshots excluded)
```

## Section 4 Zero firmware changes

```
$ git diff --stat -- firmware/
(empty)
```

No C source, bridge ATTR/OP, Kconfig or prelude change. Answer to "did we change
`firmware/`?": **no**.

## Section 5 Deferred acceptance

No real-hardware verification was performed. Rotation smoothness, round-screen
centering, PAUS frame stopping and its power impact, touch behaviour and CO5300
contrast remain deferred to board bring-up. A green host harness or `lume check
--no-emu` is not hardware verification.

## Section 6 Commits

1. `c3c5f419 feat(r342): add shell.Spinner`
2. `262f2149 docs(r342): declare Spinner in lume.d.ts + regenerate API docs`
3. `0fa57788 test(r342): add host harness for Spinner`
4. `d437767e feat(r342): add spinner_demo example and registrations`
5. `33296174 chore(r342): refresh generated playground bundles and gallery`
6. `docs(r342): add implementation report` (this file)

## Section 7 Disk

```
$ df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.8G  93% /
```

No `idf.py build`, no large artifacts, no temporary files left in `/tmp`.
