# r314 animation easing and scheduler

## 1. Baseline evidence

At `e31c3e14`, `lume.anim.to` in `prelude.js` validates the attr and maps four
easing names to IDs 0..3. `lume_engine.c:js_animate` posts `LUME_OP_ANIMATE`
(operation 4) to the UI bridge; `LUME_OP_ANIMATE_CANCEL` is operation 5.
`lume_ui_bridge.h` has six animatable attributes: X (18), Y (19), WIDTH (2),
HEIGHT (3), OPACITY (15), and BG_COLOR (1). The prelude tracks completion
tokens and replacement by node/attr, but never interpolates the old paths.

With the OFF renderer, `lume_ui_bridge.c:apply_animate` registers one LVGL
animation per property, and LVGL advances values in its render tick. The OFF
ease-in/out curves are LVGL cubic Beziers. With the ON renderer,
`lume_render_anim.h:lume_render_anim_step` advances a 64-slot C table in one
render tick. Its ease-in/out use Q16 cubic and its ease-in-out uses smoothstep.
Therefore the old `ease-in-out` cannot be an alias of symmetric cubic in-out;
the two renderer implementations also already differ in intermediate values.
No hidden JS easing alias or per-animation JS interval existed.

`tests/r314_anim_baseline.c` times the existing ON table update without
LVGL painting, message dispatch, or display I/O, using 200,000 iterations per
case and a monotonic host clock. Raw output:

```text
ON table 1 attrs: 0.046 us/tick (200000 samples)
ON table 60 attrs: 0.895 us/tick (200000 samples)
```

The second case contains 20 nodes with X, Y, and WIDTH active. Host CPU time
is not ESP32 CPU time; the measurement is a baseline for the update loop only.

## 2. Implementation

The original four easings still call `nativeAnimate` with the same IDs and
values. New curves follow the standard [Easings.net](https://easings.net/en)
families, with a single module-level function table. Explicit `from` is
required for JS-paced animations because the current rendered value is owned
by the UI task and has no JS getter. The new path handles new curves, delay,
repeat, and alternate direction with one 16 ms `lume.system` interval while
active; a delayed animation starts the interval only when due. A final tick
sets the exact endpoint, and cancel or replacement removes the old completion.
The `bg` path interpolates RGB channels separately. Opacity, dimensions, and
RGB channels clamp to their valid ranges; X and Y preserve overshoot.

The typed API and generated site API document these semantics. One press
animation in `mobile_motion` uses `ease-out-back`. The Playground prelude and
app snapshot were regenerated. No C or bridge ABI source changed.

## 3. Compatibility golden A/B

`tests/r314_anim_compat.js` loads both `e31c3e14` prelude bytes and current
prelude bytes, drives four old easings for eight ticks each, and compares the
native message trace exactly. The C interpolation source is unchanged, so
the renderer receives the same messages and continues to use its original
rounding. Raw output:

```text
GOLDEN old/new: 4 easings x 8 ticks = 32 exact native message traces
GOLDEN tick 0: [["animate",7,18,0,100,100,0]]
GOLDEN tick 112: [["animate",7,18,0,100,100,0],["animate",7,18,0,100,100,1],["animate",7,18,0,100,100,2],["animate",7,18,0,100,100,3]]
PASS delay, alternate repeat, exact final opacity, single completion
PASS cancel suppresses JS-paced completion
PASS all 15 new easing names accepted
PASS distinct symmetric cubic name accepted
PASS active JS-paced animations share one interval
PASS new curve lands on exact integer endpoint
PASS back overshoot clamps width at zero
```

## 4. Verification evidence

The full host, CLI, docs, website, app, and firmware build outputs are recorded
in the final r314 run log. Selected raw output:

```text
# pass 90
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 11506.142512
api.html is up to date with lume.d.ts (177 entries)
examples.html gallery up to date (81 cards)
HTML pages: 8; internal href/src and anchors checked
API: 177 catalog entries, 177 type declarations, 36 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
NON_ASCII_ADDED_LINES=0
```

After rebuilding the firmware image from the modified prelude, the app checks
reported:

```text
lume check examples/counter
[PASS] bundle   2249 bytes (20 ms)
[PASS] eval     2x "app eval ok; entering event loop"
[PASS] layout   R1 PASS  R2 PASS  R3 PASS  R4 PASS  R5 PASS  R6 PASS  R7 PASS
[SKIP] perf     profile disabled
RESULT: PASS (4 steps, 0 failed; exit 0)
lume check examples/mobile_motion
[PASS] bundle   17031 bytes (24 ms)
[PASS] eval     2x "app eval ok; entering event loop"
[SKIP] layout   no layout expectations for mobile_motion
[SKIP] perf     profile disabled
RESULT: PASS (4 steps, 0 failed; exit 0)
IRAM              │        16384 │    100.0 │              0 │         16384
Total image size: 3061063 bytes (.bin may be padded larger)
```

The esp32sim screenshot is `artifacts/r314/mobile_motion.png`. It shows the app
at startup; the eased press occurs after tapping its TAP scene.

## 5. Boundaries and deferred acceptance

The shared JS timer is for new curves/options. Old native animation work was
already driven by one C/LVGL render tick, so there is no claim of a 20-to-1
speedup for old calls. Legacy curves retain each renderer's distinct formula.
New JS-paced curves use the same JS values in ON and OFF when ON render
interpolation is disabled. If an app opts into `lume.render.interpolation`, ON
may interpolate the intermediate `SET_ATTR` writes again; this combination
remains a documented limitation. Keyframe DSL, gesture scrubbing, and string
colour interpolation are outside this round. Physical easing feel, frame rate,
power, touch response, and display behavior await board bring-up.
