# r341 implementation report - `lume.ui.shell.RangeSlider`

Pure-runtime round: one new shell component, one new host harness, one new
example app plus its registration/generated artifacts and docs. No bridge, no
prelude, no firmware changes; no emulator and no board verification.

## Section 0 Baseline and pre-flight (raw output)

```
$ git fetch origin
$ git log -1 --oneline
bf18f5d4 docs(r340): add implementation report
$ git status --short --untracked-files=no
(empty)
$ git rev-list --left-right --count HEAD...origin/main
0	0
```

Baseline = `bf18f5d4`, clean tree, no divergence: no merge required. Work was
done directly on `main` as instructed. Disk at start/finish:

```
$ df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.8G  93% /
```

## Section 1 Empirical verification before coding

Every claim below was read from the checked-in source; assumptions were not
taken from the brief or older docs.

| Item | Source location (pre-change) | What the code actually does |
|---|---|---|
| Slider skeleton | `runtime/shell.js:1441-1578` | One Canvas node; validation `1442-1478`; `current()` `1479-1483`; `quantize()` (round + `1e6` drift kill) `1484-1489`; signals/ease `1495-1512`; Canvas draw `1517-1548`; gestures `1555-1571`; `cleanups[canvas]` `1572-1576`. |
| Slider round thumb | `runtime/shell.js:1536-1542` | `r=floor(knobDiameter/2)`, `tx=round(frac*(width-2r))`, centre `tx+r`, `c.fillCircle(tx+r, mid, r, color)`; diameter 36 default, 32..min(height,64). RangeSlider reuses this exact diameter/centre formula. |
| Single timer | `runtime/shell.js:1511` | Only `lume.system.setInterval(tickEase,16)`; `stopEase()` at `1498-1500` is the only clear path. RangeSlider mirrors this with one shared `raf` for both arms. |
| Pan gesture | `runtime/shell.js:1560-1564` | `q = quantize(startValue + (e.dx||0)*(max-min)/width)`; `onChange` only when `q !== lastQ`. RangeSlider keeps the same debounce and mapping. |
| Panend | `runtime/shell.js:1565-1571` | Re-syncs display/ease baseline, emits no event. RangeSlider adds only opt-in `onCommit`. |
| Gesture event fields | `firmware/components/lume-engine/prelude/prelude.js:1848-1850,1864,1906,1923` | `x` is the current absolute finger position; `dx = inp.x - s.sx` is total displacement since DOWN; `panstart` fires on the first MOVE past `panMinPx=12`. Therefore the true press point is `e.x - e.dx`, not `e.x`. |
| Signal equality | `firmware/components/lume-engine/prelude/prelude.js:337-351` | `set()` returns early when `v === value`. An array-valued display signal would repaint on every write even when neither arm moved; two numeric signals avoid that. |
| Timer host stub | `firmware/components/lume-engine/prelude/prelude.js:559-574,602-613` | `setInterval` creates a 16ms repeat timer in `__timers`; harnesses spy on `clearInterval` and drive `__lume_tick()`. |
| D.ts style | `runtime/types/lume.d.ts:615-640`, `:641-646` | `SliderProps` fields + one compact JSDoc paragraph on `Slider`. RangeSlider declarations follow the same density at `:647-688` (post-change). |
| Export area | `runtime/shell.js:2517-2547` (pre-change) | Exports are grouped in definition order; `shell.Slider = Slider` at `:2531`. New export inserted immediately after it (`:2723` post-change). |
| Harness style | `tests/shell_slider.js:11-16,18-22`; `tests/r321_slider_animate.js:12-19,20-32` | CommonJS + `prelude_runner.runApp`, fake `_nowMs/_systemTime`, `clearInterval` spy, draw-stream assertions. `tests/r341_range_slider.js` follows the same shape. |
| Registration points | `tools/playground/build.mjs:10-16`; `website/playground/page.js:3-88`; `website/playground/index.html:3`; `website/examples.html:1071-1093`; `tests/design_token_audit.js:146-150,449`; `tests/ws_echo.js:220,238` | Manifest/manual script tag/7-tuple metadata/card/count guards. Counts were re-grepped as **93**, not copied from the brief; new app is square, so 93->94 = 39 round + 55 square. |
| Layout expectations | `tools/emu/layout_expectations.json` | Only 10 curated apps (`counter`, `power_demo`, `imu_poll`, `heart_curve`, `dashboard`, `device_monitor`, `files`, `ai_chat`, `music_player`, `scroller`); recent demos such as `date_picker_demo`/`tabs_demo` are absent. Not extended - this provider is a curated screenshot set, not a per-example catalog. |
| Duplicate implementation | `grep -rn "RangeSlider\|rangeSlider\|dualSlider" firmware/ runtime/ tests/ tools/ examples/ website/` | Empty output before implementation. No half-implementation existed. |
| Adaptive template | `examples/date_picker_demo/app.js:1-98` | Full `__A_*` r230 round/square shim; its own header says it was copied verbatim from `examples/text_field_demo/app.js:1-98`. The new app copies lines 1-98 verbatim from `date_picker_demo`. |

## Section 2 API contract and design trade-offs

Implemented contract (`runtime/shell.js:1582-1768`, exported at `:2723`;
declarations at `runtime/types/lume.d.ts:647-688`):

```
RangeSlider({ parent?, min?, max?, step?, value?: [lo,hi]|()=>[lo,hi],
  onChange?, onCommit?, width?, height?, x?, y?,
  trackColor?, fillColor?, thumbColor?, knobDiameter?, minSpan?, animateMs? }) -> Node
```

Defaults: `min=0`, `max=100`, `step=1`, `value=[min,max]`, `height=40`,
`width=screen.w-48` (min 40), `knobDiameter=36`, `minSpan=step`,
`animateMs=0`, color tokens `surfaceAlt` / `accent` / `text`. Validation mirrors
Slider (finite `min<max`, positive step with <=4096 steps, integer height
40..128, integer `animateMs` 0..2000). `current()` clamps each arm to
`[min,max]` and swaps when `lo>hi`.

**Trade-off 1 - one Canvas, two thumbs, and how an arm is grabbed.** Both
thumbs, the track and the lo..hi fill are drawn by one `Canvas.onDraw`
(`runtime/shell.js:1671-1697`), reusing Slider's `frac*(width-2r)+r` geometry.
At `panstart`, the pressed point is reconstructed as `e.x - e.dx` because the
prelude emits `panstart` on the first MOVE past `panMinPx=12`, so the raw
`e.x` is already up to a frame away from the press (`prelude.js:1906`). The
nearer thumb centre in pixel space wins (ties go to `lo`). When both thumbs
overlap, the pair starts as `lo`; the first rightward `pan` latches onto `hi`
and the latch holds for the rest of the drag. Rationale: `minSpan` forbids a
single arm from crossing the other, so splitting is the only way to move the
overlapped pair rightwards; latching avoids re-grabbing back and forth if the
finger wiggles around the original point. Leftward motion keeps `lo`.

**Trade-off 2 - `onChange` vs `onCommit` split.** `onChange(lo,hi)` fires
during a drag only when either step-quantised arm differs from the last
emitted pair (`:1746-1750`), identical to Slider's `q !== lastQ` debounce, so
live UI updates never see per-frame jitter. `onCommit` is a separate opt-in
event fired once on `panend`, and only when the final pair differs from the
**panstart snapshot** (`:1752-1761`), not merely from the last `onChange`.
Slider deliberately emits nothing on `panend`; adding an always-on event would
change existing app behaviour, so RangeSlider makes it opt-in.

**Trade-off 3 - one interval with zero cost at `animateMs=0`.** Both arms ease
from one `raf` timer and one `tickEase` callback (`:1628-1657`); `startEase`
reuses the live timer when the target changes, and `stopEase` runs at the
target, on `panstart`, on `dispose` and on app pause. At `animateMs=0` the
branch never calls `setInterval` at all - harness case 7 asserts the timer
count stays `0` before and after an external value change. Two numeric display
signals are used rather than one `[lo,hi]` array because `signal.set()` uses
`===` (`prelude.js:345`); an array would force a repaint on every set even
when both arms were idle.

**Controlled / non-controlled semantics.** `current()` is read on every
repaint, so an external value signal stays subscribed exactly as in Slider.
A drag records an internal pair and keeps drawing it even without `onChange`;
the next external value update realigns the pair. This deliberately goes one
step beyond Slider (where `animateMs=0` shows only the controlled value) so a
consumer can use the component read-only. `shell.dispose(node)` unsubscribes
all three gesture listeners, stops the interval and calls `lume.removeChild`;
an app-pause hook uses the same cleanup (`runtime/shell.js:1762-1768`, pattern
from `ClickWheel` at `:1928-1929`).

No Unicode glyphs are introduced (the demo uses `RS` as an ASCII badge), no
`requestAnimationFrame`, and `Slider` itself was not edited.

## Section 3 Host harness raw output

`node tests/r341_range_slider.js` (10 cases):

```
PASS r341_range_slider component is exported, creates one node, shell.dispose is idempotent
PASS r341_range_slider initial [20,70] draws one track, a lo..hi fill and two round thumbs
PASS r341_range_slider press near lo moves only lo and clamps at hi-minSpan
PASS r341_range_slider press near hi moves only hi and clamps at lo+minSpan
PASS r341_range_slider overlapping thumbs start as lo; right drag latches hi, left drag keeps lo
PASS r341_range_slider onChange fires only on quantised change; onCommit once on changed panend
PASS r341_range_slider animateMs:80 eases both arms monotonically; animateMs:0 creates no interval
PASS r341_range_slider step 0.1 quantises without float drift and still de-bounces
PASS r341_range_slider dispose and app pause stop the interval and unsubscribe gestures
PASS r341_range_slider controlled pair is clamped and ordered; value without onChange still drags
PASS 10 r341 RangeSlider cases
```

`node tests/shell_slider.js` (regression):

```
PASS shell_slider default draw stream draws round thumb (r=18) matching ROUND_GOLDEN
PASS shell_slider explicit roundThumb:false preserves pre-r203 square draw stream byte-for-byte
PASS shell_slider mutation proof: golden streams reject default and legacy path changes
PASS shell_slider default round thumb fits inside minimum 40px height track
PASS shell_slider knobDiameter tunes the radius within the track height on default path
PASS shell_slider params validate without corrupting the default path
PASS shell_slider roundThumb keeps the canvas gesture target and step quantisation
PASS 7 shell Slider cases
```

`node tests/r321_slider_animate.js` (regression):

```
PASS r321_slider_animate animateMs:0 (and default) follow immediately with zero intervals
PASS r321_slider_animate animateMs>0 eases monotonically to the target and stops its interval
PASS r321_slider_animate pan phase ignores animateMs: thumb follows the finger immediately
PASS r321_slider_animate panstart and dispose clear an in-flight easing interval
PASS r321_slider_animate animateMs rejects out-of-range and fractional values
PASS r321_slider_animate Progress transitionMs:0 writes ATTR_WIDTH immediately
PASS r321_slider_animate Progress transitionMs animates the existing ATTR_WIDTH owner
PASS 7 r321 Slider animate cases
```

## Section 4 Verification checklist (raw output)

```
$ for f in tests/*.js; do node "$f" >/dev/null 2>&1 || echo "FAIL $f"; done
0 FAIL (empty output); 168 harness files
$ npm test --prefix tools/lume
1..90
# tests 90
# suites 0
# pass 90
# fail 0
# cancelled 0
# skipped 0
# todo 0
$ node tools/lume/lume.js check examples/range_slider_demo --no-emu
[PASS] bundle   71677 bytes (32 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
RESULT: PASS (4 steps, 0 failed; exit 0)
$ node tools/lume/lume.js check examples/counter --no-emu
[PASS] bundle   2249 bytes (14 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
RESULT: PASS (4 steps, 0 failed; exit 0)
$ node tools/playground/build.mjs   # twice; second run produced no diff
PASS esbuild-wasm assets and 94 editable sources
PASS prelude 102632 bytes; 94 apps
wrote website/examples.html: 94 cards from build.mjs + page.js
$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (203 entries)
$ python3 scripts/check_website.py
examples.html gallery up to date (94 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base 03eec045, 4/4 files ok)
API: 203 catalog entries, 203 type declarations, 38 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
$ python3 scripts/gen_examples_gallery.py --check
examples.html gallery up to date (94 cards)
$ git diff --stat -- firmware/
(empty)
$ git diff origin/main..HEAD | grep '^+' | grep -P '[^\x00-\x7F]' | wc -l
0
$ grep -nP '[^\x00-\x7F]' examples/range_slider_demo/app.js tests/r341_range_slider.js | wc -l
0
```

API entries: 202 -> 203. Playground catalog: 93 -> 94 (39 round + 55 square).
All generated playground bundles that import `shell.js` were refreshed because
the shell source changed; regenerating twice is byte-identical.

## Section 5 Scope limits and acceptance statement

- `firmware/`, prelude, bridge ABI, vendored sources and `lume.perf` are
  untouched; `git diff --stat -- firmware/` is empty. No `idf.py` build,
  `idf.py size`, or emu run was performed this round.
- No milestone checkbox in `docs/roadmap.md` was changed and no existing P1
  roadmap conclusion was edited.
- **No on-device acceptance is claimed.** Visuals, touch feel/arm-pick ergonomics
  on the real CST9220 panel, sleep current, radio and persistence remain
  deferred to board bring-up. A green host harness is not hardware verification.
- The demo is registered in all four places plus the two count guards;
  `layout_expectations.json` was intentionally not extended (curated 10-app
  provider, see S1).

## Section 6 Run log / battle stats

```
engine_exit=0
harness_pass=10 harness_fail=0
slider_regression_pass=14 slider_regression_fail=0
all_host_harnesses=168 fail=0
cli_tests=90 pass=90 fail=0
lume_check_new_app=PASS lume_check_counter=PASS
firmware_diff=0 non_ascii_manual_lines=0
push=yes (git push origin main)
commits:
  feat(r341): add lume.ui.shell.RangeSlider two-arm range slider
  docs(r341): declare RangeSlider in lume.d.ts and regenerate API docs
  test(r341): add host harness for RangeSlider
  feat(r341): add range_slider_demo example and registrations
  chore(r341): refresh generated playground bundles and gallery
  docs(r341): add implementation report
```
