# r317 gesture fixes: LVGL-exact per-frame swipe gate + landing the r316 playground clock fix

## 1. Baseline evidence

Baseline `origin/main = cfe084f6` (r315 report + roadmap entry). Two defects were
in flight when this round started:

1. **Browser gesture stickiness (playground).** `website/playground/runtime.js`
   anchored its simulated clock to a tick counter (`simTicks*20 + sub`), so a
   main-thread stall produced `dt=0` frames: swipe velocity was diluted and
   presses looked instantaneous. Fixed in `97edca04` (wall-anchored clock,
   drift-free tick pump, coalesced pointer moves).

2. **Swipe velocity model (framework).** `firmware/components/lume-engine/prelude/prelude.js`
   `__gestureStep` computed release-time **average** velocity (`dist / s.vdt`)
   and required `vel >= GESTURE.swipeMinVel` (0.1 px/ms). A hold before a flick
   dilutes that average below the threshold, so the swipe was silently dropped.
   LVGL does not do this.

### LVGL source of truth

`firmware/components/lvgl/src/indev/lv_indev.c` `indev_gesture` (1712-1725):

```c
if((LV_ABS(vect.x) < gesture_min_velocity) && (LV_ABS(vect.y) < gesture_min_velocity)) {
    gesture_sum.x = 0; gesture_sum.y = 0;   /* a slow frame wipes the accumulation */
}
gesture_sum.x += vect.x; gesture_sum.y += vect.y;
if((LV_ABS(gesture_sum.x) > gesture_limit) || (LV_ABS(gesture_sum.y) > gesture_limit)) -> gesture
```

Constants: `LV_INDEV_DEF_GESTURE_LIMIT` = 50 (lv_indev.h), `LV_INDEV_DEF_GESTURE_MIN_VELOCITY`
= 3 (lv_indev.c:49). The gate is a **per-frame displacement minimum**, not a speed:
a frame slow on *both* axes resets `gesture_sum`, so a swipe can only build out
of consecutive fast frames.

## 2. Implementation (`83b3467d`)

`GESTURE` gains `swipeMinVelPx: 3` (LVGL-exact). `swipeMinVel` is retained but
**deprecated** — it no longer participates in detection; `lume.gesture.tuning`
readers still see it, and `runtime/types/lume.d.ts` documents both fields
(`@deprecated` on `swipeMinVel`).

State: `__gestureNewState()` adds `gsx/gsy` (LVGL `gesture_sum`) and `moved`
(latched real displacement, which disarms a late longpress).

MOVE frame: `vx = x - lx, vy = y - ly`; if `|vx| < swipeMinVelPx && |vy| < swipeMinVelPx`
then `gsx = gsy = 0`, else `moved = true`; then `gsx += vx, gsy += vy`.
DOWN clears `gsx/gsy/moved`; UP clears them again after the decision.

UP frame: the same per-frame gate applies to the release vector (a release that
jumps several px is still a fast frame). Decision:

```js
if (|gsx| >= swipeMinPx || |gsy| >= swipeMinPx) -> swipe(dir = s.dir || axis(gsx,gsy))
```

We use `>=` while LVGL uses `>` (`gesture_limit`); the two differ only at exactly
50 px, where the round keeps the pre-existing `>=` so prior r21 cases stay
bit-identical. Direction uses the major axis of `gesture_sum`, with the LVGL
`SWIPEDIR` hint (`s.dir`) taking priority when present.

**UP-frame trade-off:** if the release vector is under the gate it is not
accumulated (LVGL only accumulates pointer movement), so the distance accrued by
the preceding fast MOVE frames is what gets judged. This is the simple,
testable path: the harness asserts emitted events, not internal fields.

`GESTURE.tickMs` / `__gestureClampStepDt` (r305) are untouched — they still
govern tap/longpress timing and `s.vdt` accounting; `s.vdt` is still computed but
no longer feeds the swipe decision.

### Phone arbitration (r317b, same commit)

LVGL sends LONG_PRESSED and GESTURE independently, but phone platforms let the
longpress recogniser own the press (`cancelsTouchesInView` / `onTouchEvent` ->
true). `s.consumed` therefore still suppresses tap/pan after a longpress, and a
later flick no longer double-fires swipe. This is documented in the code comment
block above the swipe decision.

## 3. r316 landing

r316 (keyframes) never produced a commit — its engine hit 429 at 16:02 and its
resume dispatcher fired at 19:00 into `codebuddy: command not found` (exit 127).
Its topic is still open (see the roadmap). The r316 playground clock fix in the
same window is the real `97edca04`, which is not keyframes.

## 4. Verification (raw output)

`node tests/gestures.js` — 33 PASS, 0 FAIL, including:

```text
PASS r317: a hold SHORTER than longpressMs does not steal the flick
PASS swipe suppresses when every frame is slow (LVGL per-frame gate wipes sum)
PASS r21-fix: slow long drag (frames under the per-frame gate) never swipes
PASS r317: swipeMinVelPx is a real, tunable per-frame gate (raise it -> slow drag stops swiping)
PASS r317b phone arbitration: longpress wins the press, a later flick does NOT swipe
PASS 25 r21+r305 gesture cases
```

`node tools/playground/build.mjs` — `PASS prelude 82515 bytes; 81 apps`, i.e.
`website/playground/prelude.js` is in sync with the firmware prelude (no diff).

`node tests/r315_anim_orchestrate.js` — 7 PASS (anim layer untouched).

The change is prelude-only; no `firmware/components/*.c` or `firmware/main`
edits, so no `idf.py build` / `idf.py size` was required. The prelude is baked
into the C string arrays at build time.

## 5. Not done — on-device acceptance

Swipe feel, longpress arbitration and the hold-then-flick case are touch
behaviours that require the real AMOLED panel and CST9220 input. This round
proves logic (host harness green), LVGL source correspondence, and that the
playground snapshot is in sync. It does **not** claim on-device verification.

## 6. Context for this report

The framework fix landed as `83b3467d`; the playground clock fix as `97edca04`.
Both are on `origin/main`. This report was written by the control round from the
verified commits and harness output, not from engine self-report.
