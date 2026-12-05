# r321 report — shell.Slider animateMs + shell.Progress transitionMs

## 0. Baseline and preflight

```
$ git fetch origin
$ git rev-parse HEAD
9fd89e6131618d95fefa1c390bbb5aea7a5a2f31
$ git rev-parse origin/main
9fd89e6131618d95fefa1c390bbb5aea7a5a2f31
$ git log --oneline -3
9fd89e61 chore(fw-sync): publish latest firmware trio for browser esp32sim
a1942967 docs(r320): append run log summary
6328db4f docs(r320): implementation report with raw verification output
$ git status --short        # empty
```

Baseline HEAD = `9fd89e61` as briefed, parent `a1942967` (r320 close). Remote had
not advanced; no `git merge --ff-only` was needed. Work was done directly on
main in the primary repo.

## 1. Empirical findings (before writing code)

### 1.1 Slider parameter flow — `runtime/shell.js:648` (original 648-733)

Key signatures, read before editing:

- `function Slider(p) { p = p || {}; ... }`
- `var value = p.value === undefined ? min : p.value;`
  `typeof value !== 'function' && (typeof value !== 'number' || !isFinite(value))` → TypeError.
- `function current() { var v = typeof value === 'function' ? value() : value; ...
   return Math.max(min, Math.min(max, v)); }` — signal getter is read here.
- `function quantize(raw) { ... min + Math.round((raw-min)/step)*step ... }`
- `Canvas({ ..., onDraw: function (c) { c.clear(); var frac = (current() - min) / (max - min); ...
   c.fillCircle(tx + r, mid, r, knobColor()); ... } })`
- gesture handlers: `panstart` sets `active=true; startValue=current(); lastQ=quantize(startValue)`;
  `pan` computes `q = quantize(startValue + (e.dx||0)*(max-min)/width)` and only calls
  `p.onChange(q)` when q changes; `panend` sets `active=false`. No internal write to
  `value` — the component is controlled.
- `cleanups[canvas] = function () { offs.forEach(function(off){off();}); lume.removeChild(canvas); }`.

Confirmed pre-existing gap: no `animateMs` capture, and `onDraw` used `current()`
directly so the thumb hard-jumped each frame.

### 1.2 `grep -n "animateMs\|transitionMs" runtime/shell.js runtime/types/lume.d.ts`

Only theme-level hits existed (`lume.d.ts:713/719/733/735`: `theme.set(theme,{transitionMs})`
and `theme.transition()`). No half-implemented component props.

### 1.3 Canvas repaint path (the clean one)

`firmware/components/lume-engine/prelude/prelude.js:1645-1658`:

```
__ownedEffects[id].push(effect(function () {
  var dirty; try { dirty = props.onDraw(ctx); } finally { flushLines(); }
  if (dirty === undefined || dirty === null) { lume.canvasInvalidate(id); return; }
  ...
}));
```

`Canvas` draws are an **owned effect**: any signal read inside `onDraw` subscribes
to it and repaints on publish (`signal.set()` → `__drain()`, prelude.js:337-354).
Therefore the legitimate JS-side repaint trigger is a **signal read in `onDraw`**
plus `.set()` from the tick — no `setAttr(ATTR_OPACITY, ...)` touch hack needed.
Sparkline (`runtime/shell.js:1038` area) already uses this exact pattern.

There is no public Canvas `repaint()`; the effect above is the only path.

### 1.4 Why native animation cannot drive the thumb

- `lume.anim.to(node, options)` (prelude.js:848-883) resolves `attr` via
  `__animAttr` (prelude.js:751-759): `x`, `y`, `width`, `height`, `opacity`, `bg`,
  `translateX`, `translateY`. **No rotation ATTR** (AH only has TRANSLATE_X/Y) and
  **no canvas-content attribute** — a Canvas is a normal node for geometry, but
  its self-drawn pixels are outside the attr table.
- `__animTo` (prelude.js:830-846) → `lume.nativeAnimate(id, attr, from, to,
  duration, easeCode)`; `lume.anim.cancel(node, attrName)` (prelude.js:915-919)
  → `nativeAnimateCancel(node, attr)` + `__animForget(node+':'+attr)`:
  **granularity is node + attr**. Soft/non-native easings use `__animSoft` with
  the single shared 16ms `__animTimer` (prelude.js:719-750, 862-881).
- `__animEases['ease-out'] = 1 - Math.pow(1-t,3)` (prelude.js:657) — exactly
  ease-out cubic, reused conceptually for the component driver.
- Conclusion: thumb easing must be a JS closure value advanced by a timer;
  `lume.anim` internals stay untouched.

### 1.5 Pan callback frequency

`__gestureStep` (prelude.js:1705, 1719, 1759-1763): `dx = inp.x - s.sx` where
`s.sx` is the press-start position; a `panstart` plus one `pan` are pushed per
qualifying MOVE frame, `panend` on UP (prelude.js:1778). So pan is per-frame and
`e.dx` is press-start-relative — matching the `startValue + dx*range/width`
mapping. **Decision: do NOT ease during pan.** A pan already emits a value per
frame; interpolation would add latency and feel sticky. This is the standard
Flutter `Slider` / `ImplicitlyAnimatedWidget` behaviour (thumb is finger-tight
while dragged, tween only on non-interactive value changes).

## 2. Implementation

### 2.1 `shell.Slider` `animateMs` (`runtime/shell.js:668-671, 697-755, 763-780`)

- `animateMs?: number`, integer `0..2000`, default `0`. Out of range → RangeError.
  Default 0 preserves every existing app's feel and creates zero intervals.
- Closure state: `display` = a **signal** holding the shown value; `easeTo` =
  last observed target; `easeFrom`/`easeStart` = tween endpoints; `raf` = the
  single `lume.system.setInterval` handle; `panning` = drag-phase flag.
- `onDraw` reads `current()` (keeps subscription to the caller's value signal)
  and `display()` (keeps subscription to the tick):
  - `animateMs <= 0` → `shown = target`, byte-identical draw stream.
  - `panning` → `stopEase(); easeTo = target; shown = target` — render the
    controlled value with no interpolation; the display signal is synced once
    on `panend`.
  - otherwise, if `target !== easeTo` → `startEase(target)` from the current
    shown value with ease-out cubic; re-targeting mid-ease restarts smoothly.
- `tickEase()` uses `lume.system.time()` for elapsed ms, clamps `t` to `[0,1]`,
  writes `display.set(easeFrom + (easeTo-easeFrom)*(1-(1-t)^3))`, and calls
  `stopEase()` at `t>=1`. The owned effect repaints on each `.set()`.
- Lifecycle: the interval is created only on a non-drag target change, and
  cleared on completion, `panstart`, and `shell.dispose()`. No resident timer
  when idle; `animateMs<=0` never creates one.

### 2.2 `shell.Progress` `transitionMs` (`runtime/shell.js:989+`)

- `transitionMs?: number`, integer `0..2000`, default `0`; RangeError otherwise.
- The fill View already has a **pixel** width (`width: function(){ return
  Math.round(fraction()*width); }`, ATTR_WIDTH = 2, not `width_pct`), owned by
  the prelude's `__bindNumeric` effect.
- Empirical deviation from the brief's suggested manual `lume.anim.to`:
  `lume_ui_bridge.c:349-388` shows LVGL native ANIMATE **does** honour ease
  curves on WIDTH (`lv_anim_path_ease_out`), and the prelude already has a
  declarative `style.transition` that routes the same `node:ATTR_WIDTH` through
  `__animTo`. Calling `lume.anim.to` from the component as well would
  double-drive the same `node:attr` against that owned effect. We therefore add
  `transition: {property:'width', durationMs: transitionMs, easing:'ease-out'}`
  to the existing fill style — single-owner, no new driver.

## 3. Verification — raw output

### 3.1 New host harness

```
$ node tests/r321_slider_animate.js
PASS r321_slider_animate animateMs:0 (and default) follow immediately with zero intervals
PASS r321_slider_animate animateMs>0 eases monotonically to the target and stops its interval
PASS r321_slider_animate pan phase ignores animateMs: thumb follows the finger immediately
PASS r321_slider_animate panstart and dispose clear an in-flight easing interval
PASS r321_slider_animate animateMs rejects out-of-range and fractional values
PASS r321_slider_animate Progress transitionMs:0 writes ATTR_WIDTH immediately
PASS r321_slider_animate Progress transitionMs animates the existing ATTR_WIDTH owner
PASS 7 r321 Slider animate cases
```

Covered: default/0 immediate with no interval; N-frame monotonic approach to
target and timer teardown; pan-active immediate follow; `clearInterval` on
`panstart`/`dispose` with `__timers` table check; `2001`/`-1`/`1.5`/string
rejections; both Progress branches. Fake clock overrides `lume._nowMs` and
`lume._systemTime`; observation is via the Canvas `fillCircle` (opcode 6) draw
stream and ANIMATE messages. Note: the host runner's `lume.removeChild` only
emits a message, so prelude effect teardown is a firmware path (covered by the
existing `controls_demo` gesture-teardown cases); the harness asserts the
shell-owned unsubscribers and interval clearing instead.

### 3.2 Full host suite and CLI unit tests

```
$ fail=0; for f in tests/*.js; do out=$(node "$f" 2>&1) || { echo "FAIL $f"; fail=$((fail+1)); }; done; echo "TOTAL_FAIL=$fail"
TOTAL_FAIL=0

$ npm test --prefix tools/lume
1..90
# tests 90
# suites 0
# pass 90
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5647.781711
```

### 3.3 CLI check

```
$ node tools/lume/lume.js check examples/controls_demo --no-emu
lume check examples/controls_demo

[PASS] bundle   38025 bytes (24 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)
```

Emu step skipped: no `/tmp/esp32sim` binary and no `esp32sim` on PATH in this
session. `--no-emu` host check is PASS.

### 3.4 Site scripts and generated snapshots

```
$ python3 scripts/gen_api_docs.py
wrote website/api.html: 183 API rows, 9 global helpers
$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (183 entries)
$ node tools/playground/build.mjs | tail -3
PASS esbuild-wasm assets and 82 editable sources
PASS prelude 96612 bytes; 82 apps
$ python3 scripts/check_website.py
examples.html gallery up to date (82 cards)
HTML pages: 8; internal href/src and anchors checked
API: 183 catalog entries, 183 type declarations, 36 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
```

`website/api.html` has no diff: the generator emits signatures/catalog only,
so the new JSDoc lives in `runtime/types/lume.d.ts` (`452`, `473`).
Playground snapshots were regenerated by `tools/playground/build.mjs`; generated
files were not hand-edited. Bundles for other shell-importing apps changed only
because the minifier re-assigned identifiers after `shell.js` grew.

### 3.5 Discipline checks

```
$ for f in runtime/shell.js runtime/types/lume.d.ts examples/controls_demo/app.js \
           tests/r321_slider_animate.js docs/KNOWN-SIMPLIFICATIONS.md; do
    git diff -U0 -- "$f" | grep '^+' | grep -v '^+++' | LC_ALL=C grep -c '[^ -~]'
  done
runtime/shell.js: 0
runtime/types/lume.d.ts: 0
examples/controls_demo/app.js: 0
tests/r321_slider_animate.js: 0
docs/KNOWN-SIMPLIFICATIONS.md: 0

$ git diff --stat -- firmware/
(no output)
```

Non-ASCII added lines in hand-written files = 0. No firmware or prelude source
changed, so no `idf.py build`/`idf.py size` was required or run. The only
non-ASCII in the diff is pre-existing Chinese inside the single-line generated
`website/playground/sources.js`; generated files were not hand-edited.

## 4. Scope and acceptance status

- Changed: `runtime/shell.js`, `runtime/types/lume.d.ts`,
  `examples/controls_demo/app.js`, `tests/r321_slider_animate.js`,
  `docs/KNOWN-SIMPLIFICATIONS.md`, this report, and regenerated playground
  snapshots. No `lume.anim` internals, no firmware, no vendored sources.
- Consumer: `examples/controls_demo` Slider uses `animateMs: 90` with a comment
  that real-board feel is deferred to roadmap.
- **Not verified on hardware**: drag feel, perceived easing smoothness, mid-drag
  interruption behaviour, Progress bar curve, on-board frame pacing. The
  `onDraw` repaint cadence and 20 ms engine drain bound the observable quality;
  the 16 ms tick is a target, not a measured board frame rate. This round proves
  only JS logic, host harnesses, CLI check and site scripts — no hardware
  verification is claimed. On-device acceptance is left to the owner/user round.
