# r318 -- `lume.anim.keyframes()` (P1 feel knife, pure JS prelude/API layer)

## 0. Baseline and branch

- `git fetch origin` at start: local HEAD and `origin/main` were both `9a405ce63e5a93950294d07d412eac19ff6ab496`.
  `git merge-base --is-ancestor 4690b224 HEAD` returned 0 (YES), so the stated baseline `4690b224`
  (`docs(r317): report + roadmap entry for LVGL per-frame swipe gate...`) is an ancestor; HEAD was its
  direct successor. Worked directly on `main` as instructed, repo-level `congduan` identity used.
- Mid-round the controller advanced the remote with r317c follow-ups (`ba6eb4c0`, `ca2d04ad`) and
  a `chore(fw-sync)` commit (`cc7125ce`). Those touched only `examples/list_reorder`, docs and
  `website/wasm/fw/*` -- no overlap with r318. The three r318 commits were replayed with
  `git rebase origin/main` (clean, no conflicts).
- Final r318 commits (after rebase): `4a7961b5` (test), `21459157` (feat), `e518f47d` (docs/types/
  consumer/generated), plus this report commit.

## 1. Empirical verification before implementation

### 1.1 Soft animation entry structure (`prelude.js:534`, `prelude.js:663-669` before edit)

```js
var __animSoft = {}, __animTimer = 0, __animSoftToken = -1;
// to() soft path creates:
var a = {node: node, attr: attr, from: from, to: to, duration: options.durationMs,
  ease: __animEases[easing], direction: direction,
  repeat: repeat, callback: options.onComplete, start: lume._nowMs() + delay, delayTimer: 0};
__animActive[key] = token; __animKey[token] = key;
__animSoft[key] = a;
if (delay) a.delayTimer = lume.system.setTimeout(__animSoftStart, delay);
else __animSoftStart();
```

Key is `node + ':' + attr`; soft tokens are negative (`__animSoftToken--` from -1). `__animTimer` is
the single 16 ms interval id; `__animSoftStart()` only creates it when falsy (`prelude.js:594`).
`__lume_tick()` pumps `lume.system.setInterval` callbacks through `__timers`, which is why host
harnesses can drive the real scheduler with a fake clock.

### 1.2 `__animSoftTick()` formula (`prelude.js:563-586` before edit)

```js
var now = lume._nowMs();
for (var key in __animSoft) {
  var a = __animSoft[key];
  if (now < a.start) continue;
  var cycle = Math.floor((now - a.start) / a.duration);
  var done = cycle > a.repeat;
  if (done) cycle = a.repeat;
  var t = done ? 1 : (now - a.start - cycle * a.duration) / a.duration;
  if (a.direction === 'alternate' && cycle % 2) t = 1 - t;
  var eased = t <= 0 ? 0 : t >= 1 ? 1 : a.ease(t);
  var value = t === 0 ? a.from : t === 1 ? a.to : Math.round(a.from + (a.to - a.from) * eased);
  if (a.attr === ATTR_BG_COLOR && t !== 0 && t !== 1) { /* R/G/B lerp, each clamped 0..255 */ }
  if (a.attr === ATTR_OPACITY) value = Math.max(0, Math.min(255, value));
  if (a.attr === ATTR_WIDTH || a.attr === ATTR_HEIGHT) value = Math.max(0, value);
  lume.setAttr(a.node, a.attr, value);
  if (done) { var cb = a.callback; __animForget(key); if (typeof cb === 'function') cb(); }
}
```

So: `t` is raw play progress (inverted on odd alternate cycles), `eased` is only the single-span
easing, endpoints snap exactly to `from`/`to`, bg gets per-channel interpolation, opacity clamps
0..255 (JS-side scale of app-facing 0..1), width/height clamp >= 0, x/y may overshoot.

### 1.3 `to()` dispatch / forget semantics (`prelude.js:637-672`)

- Soft path iff `easeCode < 0 || delay || repeat || direction === 'alternate'`; it requires explicit
  `from`, validates integer endpoints and `durationMs` 1..60000, and cancels native first.
- Otherwise `__animTo()` calls `lume.nativeAnimate()` (four native easings, `from` optional).
- `__animForget(key)` (`prelude.js:605-615`) clears a pending `delayTimer`, deletes the soft entry,
  clears `__animTimer` when the last entry goes away, and deletes `__animCallbacks[token]` /
  `__animKey[token]` / `__animActive[key]`. `to()` calls it BEFORE installing the new token, which
  gives the later-write-wins semantics; the deleted callback is why an overwritten or cancelled
  animation cannot fire `onComplete`.

### 1.4 `sequence()` / `stagger()` reuse (`prelude.js:770-841` after edit)

Both build option objects and call `lume.anim.to()` (or `lume.anim.cancel()`); neither creates an
interval. `sequence` chains on each step's `onComplete`; `stagger` offsets `delayMs` by `i*eachMs`
and counts completions. Keyframes was required to ride the same mechanism, which it does.

### 1.5 Absence of prior keyframes code

```
$ grep -n "keyframe\|keyframes\|offset" firmware/components/lume-engine/prelude/prelude.js
529:var __scrollHandlers = {}; /* node_id -> scroll offset callback */
716:  /* r315: launch one animation per node, each offset by i*eachMs. ... */
913:  /* Alignment offsets and margins are signed; the wire slot is int16. */
914:  function offset(v, attr) { ... }
...
$ grep -n "keyframe\|keyframes\|offset" runtime/types/lume.d.ts
92:    onScroll?: (offsetPx: number) => void;
137:  /** Replays a retained path, optionally offset by (dx, dy) pixels. */
651:  /** Launches one animation per node, each offset by `i * eachMs` ... */
```

No implementation existed; r316's dispatch produced nothing, as the brief said.

### 1.6 Empirical deviation from the brief: attr set

HEAD `9a405ce6` (r317c) expanded `__animAttr()` to include `translateX`/`translateY`
(`ATTR_TRANSLATE_X/Y = 49/51`) in addition to x/y/width/height/opacity/bg. The brief's six-name list
is therefore stale. Keyframes calls `__animAttr()` and inherits the real `to()` set (eight names).
`runtime/types/lume.d.ts:619` was missing the two r317c names; it was corrected in this round so the
declared `Attr` matches what both `to()` and `keyframes()` accept at runtime.

## 2. Implementation design

All changes are in the JS prelude (plus the `lume.d.ts` declaration) -- no C/ABI changes.

- `__animKeyframes(frames, attr, from)` (`prelude.js:615`) validates: array, >= 2 frames, finite
  `offset` in 0..1, finite `value`, strictly increasing offsets; bg values use `0xRRGGBB` validation
  like `to()`; opacity values are scaled by 255 at normalize time. It then applies **one** endpoint
  rule: prepend `{offset:0, value: from or frames[0].value}` when the first offset > 0, and append
  `{offset:1, value: last.value}` when the last offset < 1. Chosen interpretation of the brief's
  "pick one": a single normalized full-timeline frame list handles both ends (`from` fills the head,
  constant hold fills the tail), rather than special-casing the head/tail in the evaluator. `from`
  is only consulted when the first offset > 0; out-of-range opacity frames are accepted and clamped
  by the tick (the harness requires this), unlike `to()` which rejects them early.
- `__animEvalKeyframes(a, p)` (`prelude.js:649`): p <= 0 / >= 1 return the endpoint frames;
  otherwise find the segment `frames[i].offset <= p <= frames[i+1].offset`, local
  `t = (p - a) / (b - a)`, then `k = ease(t)` and `lerp(value_i, value_i+1, k)`. **Easing is
  per-segment** (CSS `animation-timing-function` semantics), not applied once to global p. Because
  `p` is the raw `t` from the tick, `repeat` and `direction:'alternate'` work unchanged.
- `__animColorLerp()` (`prelude.js:643`) reproduces the r314 bg logic: R, G, B are extracted,
  independently lerped with the same `k`, rounded and clamped to 0..255, then repacked.
- The tick (`prelude.js:563`) only adds `if (a.frames) value = Math.round(__animEvalKeyframes(a, t));
  else <old single-span logic>`; the existing opacity / width / height clamps and completion path
  stay shared. `__animSoftStart()` is the only interval creator; keyframes is always soft and calls
  it exactly as `to()` does. No second interval, no extra traversal.
- `lume.anim.keyframes()` (`prelude.js:732`) mirrors `to()` option validation (durationMs,
  delayMs, repeat, direction, easing), cancels native + forgets the key before installing its
  token, and returns `{cancel(), token}`. `cancel()` calls `lume.anim.cancel(node, attrName)` using
  the **string name** (a bug caught by the harness when the numeric ATTR id was passed first),
  which suppresses `onComplete` via `__animForget`. Token is a soft token tracked in
  `__animActive`/`__animKey`, same as `to()`.
- `sequence()`/`stagger()` Step shapes were deliberately NOT extended; keyframes accepts
  `onComplete` and can be chained by the caller, keeping this round's surface narrow.
- Consumer: `examples/heart_curve/app.js` pulses the BPM readout opacity through four offsets
  (`0.35 -> 1 -> 0.72 -> 1`) on each "Next sample" press. ASCII only; no Unicode icon glyphs.

## 3. Verification (raw output)

### 3.1 New harness `tests/r318_anim_keyframes.js`

Before implementation (reproduction commit `4a7961b5`):

```
evalmachine.<anonymous>:2
    lume.anim.keyframes(1, 'x', [
              ^
TypeError: lume.anim.keyframes is not a function
    ...
EXIT=1
```

After implementation:

```
$ node tests/r318_anim_keyframes.js
PASS keyframes 3-frame x evaluates p=0.25/0.6/1 and exposes to()-style token
PASS keyframes easing is per-segment: slow-fast inside segment, continuous boundary
PASS keyframes opacity clamps 0..1 with out-of-range frame values
PASS keyframes bg interpolates R/G/B channels independently
PASS keyframes cancel stops ticks and suppresses onComplete
PASS keyframes rejects non-array/<2 frames/non-monotonic/out-of-range offset/bad attr
PASS keyframes share the single __animTimer with to(); no second interval
ALL r318 keyframes checks passed
EXIT=0
```

Existing animation regressions:

```
$ node tests/r315_anim_orchestrate.js
... 7 PASS lines ...
ALL r315 orchestration checks passed
$ node tests/r314_anim_compat.js
GOLDEN old/new: 4 easings x 8 ticks = 32 exact native message traces
PASS delay, alternate repeat, exact final opacity, single completion
PASS cancel suppresses JS-paced completion
PASS all 15 new easing names accepted
PASS distinct symmetric cubic name accepted
PASS active JS-paced animations share one interval
PASS new curve lands on exact integer endpoint
PASS back overshoot clamps width at zero
```

### 3.2 Full host harness loop (147 `tests/*.js` files)

```
$ for f in tests/*.js; do node "$f" || echo "FAIL $f"; done
FULL_EXIT=0
=== FAIL lines ===
0 FAIL
=== log lines ===
2404 /tmp/r318-full-tests.log
...
ALL tests/wordring.js PASSED
PASS registration metadata (82 apps / square / ASCII icon / generated artifacts)
PASS ASCII-only UI literals
WebSocket host prelude: PASS
```

### 3.3 CLI unit tests

```
$ npm test --prefix tools/lume
ok 89 - scan() fails cleanly when a frame is missing
ok 90 - CLI: --scan with no spec fails with exit 1 and parseable JSON
1..90
# tests 90
# suites 0
# pass 90
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5383.709678
NPM_EXIT=0
```

### 3.4 Site scripts and generated snapshots

```
$ python3 scripts/gen_api_docs.py
wrote website/api.html: 180 API rows, 9 global helpers
$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (180 entries)
$ python3 scripts/check_website.py
examples.html gallery up to date (82 cards)
HTML pages: 8; internal href/src and anchors checked
API: 180 catalog entries, 180 type declarations, 36 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
SITE_OK
$ node tools/playground/build.mjs
...
PASS bundle heart_curve 37056 bytes
PASS esbuild-wasm assets and 82 editable sources
PASS prelude 88528 bytes; 82 apps
```

`website/playground/prelude.js`, `sources.js`, `apps/heart_curve.js` and
`sources/heart_curve.js` were regenerated by the script, never hand-edited.
`tests/lib/prelude_runner.js` sha256 re-pinned with `// r318: re-pinned after keyframes()`:
`5b703c78dfa152e71e6f882eb48d62fef400d02c00b5c6446064c259a754b796`.

### 3.5 `lume check`

```
$ node tools/lume/lume.js check examples/heart_curve --no-emu
lume check examples/heart_curve
[PASS] bundle   37056 bytes (23 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
RESULT: PASS (4 steps, 0 failed; exit 0)
CHECK_EXIT=0
```

The local esp32sim binary and firmware images were present. Since the images predated the prelude
edit, firmware was rebuilt incrementally with the mandated wrapper (BUILD_EXIT=0), then:

```
$ node tools/lume/lume.js check examples/heart_curve
lume check examples/heart_curve
[PASS] bundle   37056 bytes (26 ms)
[PASS] eval     2x "app eval ok; entering event loop"
[PASS] layout   R1 PASS  R2 PASS  R3 PASS  R4 PASS  R5 PASS  R6 PASS  R7 PASS
[SKIP] perf     profile disabled
screenshot: artifacts/check/heart_curve/tft.png
RESULT: PASS (4 steps, 0 failed; exit 0)
EMU_CHECK_EXIT=0
```

### 3.6 Firmware footprint and diff hygiene

Firmware source delta from the pre-r318 remote (`cc7125ce`) is prelude-only:

```
$ git diff --stat cc7125ce HEAD -- firmware/
 firmware/components/lume-engine/prelude/prelude.js | 99 ++++++++++-
 1 file changed, 93 insertions(+), 6 deletions(-)
```

`idf.py build` (exact `env -u VIRTUAL_ENV IDF_PYTHON_ENV_PATH=...` wrapper) succeeded:

```
Project build complete.
lume.bin binary size 0x2ee5d0 bytes. Smallest app partition is 0x300000 bytes.
0x11a30 bytes (2%) free.
```

`idf.py size`:

```
Flash Code 2057020 | Flash Data 874724 | DIRAM 248215 | IRAM 16384/16384
Total image size: 3073367 bytes
```

No non-ASCII line was added by hand:

```
$ git diff -- <hand-edited files> | grep '^+' | grep -P '[^\x00-\x7F]'
none
```

## 4. Firmware changes and hardware acceptance

- Firmware source changes: **only** `firmware/components/lume-engine/prelude/prelude.js`. No bridge
  ABI, ATTR ID, C struct, sdkconfig or vendored source was touched; no `idf.py size` regression
  claim is made (no ABI change, snapshot numbers above are informational).
- **No on-device acceptance was performed.** Keyframe smoothness on the physical panel, segment
  transitions/feel, gesture scrubbing and any board-level visual/timing metrics remain deferred to
  board bring-up. The emulator check proves the fresh firmware boots, the app evaluates and the
  layout gates pass -- it is not a hardware verification. Host harnesses prove the interpolation,
  clamping, cancellation and scheduler logic only.

## 5. War summary

```
pass: 147 host harness files (0 FAIL), 90 CLI unit tests, 7 keyframes cases,
      7 r315 + 7 r314 anim regressions, 4+4 lume check steps (no-emu + emu),
      3 site scripts, idf.py build + size
fail: 0
firmware: prelude.js only
commits: 4a7961b5 test(r318), 21459157 feat(r318), e518f47d docs(r318), <report commit>
engine_exit=0
```
