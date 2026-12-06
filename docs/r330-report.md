# Lume r330 Report -- Spring Physics Easing (`lume.anim.easingSpring()`)

## 0. Baseline and Working Tree Check

Raw pre-work check output:

```text
$ git fetch origin && git log -1 --oneline && timeout 15 git status --short --untracked-files=no && git rev-list --left-right --count HEAD...origin/main && df -h /
786a8b30 (HEAD -> main, origin/main) merge: sync fw-sync auto publish (16fa7d3c)
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   45G  2.8G  95% /
```

Baseline is `786a8b30` (`merge: sync fw-sync auto publish (16fa7d3c)`), synced `0 0` with `origin/main`, working tree clean prior to edits.

---

## 1. Empirical Source Audit

Every premise was checked directly against the codebase before editing:

| Item | File & Lines | Empirical Finding |
|---|---|---|
| Existing `easingCubicBezier` factory | `firmware/components/lume-engine/prelude/prelude.js:1002-1036` | Validates finite numbers, throws `Error('lume: easingCubicBezier ...')`, returns pure `function(t)->number` with `typeof t !== 'number' \|\| !isFinite(t) \|\| t <= 0 -> 0` (:1015) and `t >= 1 -> 1` (:1016). `easingSpring` follows the identical boundary and error-prefix conventions. |
| Built-in easing table & bounce helper | `firmware/components/lume-engine/prelude/prelude.js:654-681` | `__animEases` (:654-675) holds 20 pure `function (t) -> number` entries; `__animBounce(t)` is at :676-681. |
| Function easing dispatch (`__animEasing`) | `firmware/components/lume-engine/prelude/prelude.js:760-766, 849-998, 1171` | `__animEasing(name)` (:761) returns `-1` when `typeof name === 'function'`, routing `to()` (:863, :875) to the shared 16 ms soft path (`__animSoft`) and rejecting function easings in `style.transition` (:1171). `keyframes()` (:890, :907), `sequence()` (:945), and `stagger()` (:985) already accept `EasingFn` unchanged -- zero modifications needed in dispatch or orchestration. |
| Overshoot & clamping in `__animSoftTick` | `firmware/components/lume-engine/prelude/prelude.js:719-747` | Line :729 computes `var eased = t <= 0 ? 0 : t >= 1 ? 1 : a.ease(t);` with **no** progress clamp. Line :736 interpolates `Math.round(a.from + (a.to - a.from) * eased)` directly. Clamping occurs only at the attribute layer: `ATTR_OPACITY` to `0..255` (:739) and `ATTR_WIDTH`/`ATTR_HEIGHT` to `>= 0` (:740). Completion triggers only when `cycle > a.repeat` (:725, :745), never prematurely on overshoot. |
| Existing spring grep | `git grep -niE 'spring\|stiffness\|damping\|\bmass\b' -- firmware/ runtime/ tools/ tests/` | 0 spring easing implementations. Hits are solely LVGL SVG color names (`springgreen`/`mediumspringgreen`), LVGL Chinese calendar comments (`Spring Festival`), and prose comments in `tests/{SwipeRow,list_swipe,mobile_motion,vec_demo}.js`. |
| TypeScript declarations | `runtime/types/lume.d.ts:608-721` | `declare namespace lume.anim` defines `NativeEasing`, `Easing`, `EasingFn`, `easingCubicBezier`, `to()`, `cancel()`, `Keyframe`, `keyframes()`, `Step`, `sequence()`, `stagger()`. |
| Host harness skeleton & runner | `tests/r328_anim_easing_bezier.js:8-31`; `tests/lib/prelude_runner.js:44-49, 430-589` | `r330_anim_easing_spring.js` copies the `run()` / `softTick()` / `engineTick()` / `sets()` / `animates()` / `lastSet()` harness skeleton from `tests/r328_anim_easing_bezier.js:8-31`. `lume.anim.easingSpring` is pure JS so `prelude_runner.js` needs no new native stubs; only `preludeChangesSince3514c76()` sha256 pin (:44-49) is updated per r314-r328 precedent. |
| Pre-existing r329 R166 allowlist drift | `tests/lib/r166_guard.js:151-155`; `tests/r166_guard.js:26, 48` | Commit `f9a5942b` (r329) added `tools/lume/fwimage.js` without listing it in `tests/lib/r166_guard.js`, causing historical guards (`archive_view`, `control_center`, `crypto_check`, `r166_guard`, etc.) to fail once `fwimage.js` became tracked. Added `'tools/lume/fwimage.js'` to `tests/lib/r166_guard.js` and updated `tests/r166_guard.js:26` (`114 -> 115`) following the r199/r206/r207/r264/r313 precedent. |
| Consumer app & Slider API | `examples/bezier_picker/app.js:1-35`; `runtime/shell.js:800-937` | Adaptive `__A_*` shim copied from `examples/bezier_picker/app.js:1-35` (exact no-op at 480x480; clamps button targets to `>= 48` at 466x466). `shell.Slider` (`runtime/shell.js:800-937`) accepts `width`, `height` (`40..128`), `min`, `max`, fractional `step` (quantized with `Math.round(q * 1e6) / 1e6` at :846), `value` signal, and `onChange`. |
| Device logging API | `firmware/components/lume-engine/lume_engine.c:667`; `prelude.js:583` | Firmware QuickJS-NG omits `quickjs-libc` `console`; serial logging uses `lume.log(...)` (mirrored on `lume.system.log`). |
| Catalog count guards | `tests/design_token_audit.js:138-143, 441`; `tests/ws_echo.js:220, 238` | Registered playground catalog was **86** apps (`39 round + 47 square`), distinct from total `examples/` subdirectories (91). Updated `86 -> 87` (`39 round + 48 square`). |

---

## 2. API Contract, Physics Model, and Design Trade-Offs

### 2.1 API Contract

```js
var sp = lume.anim.easingSpring(opts); // -> { fn: function(t) -> number, durationMs: number }
```

| Option | Default | Constraint & Meaning |
|---|---|---|
| `stiffness` | `170` | Finite number `> 0` (spring constant `k`, units `1/s^2`, typical `1..1000`). |
| `damping` | `26` | Finite number `>= 0` (viscous damping `c`, units `1/s`). `0` = undamped harmonic oscillation (never decays; auto-duration hits the `10000` ms cap and `fn(1)` clamps cleanly to `1`). |
| `mass` | `1` | Finite number `> 0` (attached mass `m`). |
| `velocity` | `0` | Finite number, normalized initial velocity in **full-span per second** (`1.0` = covers the entire `0 -> 1` displacement in 1 s). |
| `precision` | `0.005` | Finite number strictly in `(0, 1)`. Settling threshold on displacement/energy and velocity. |
| `durationMs` | auto-derived | Optional integer `1..60000` overriding auto-derived settling time (`1..10000` ms). |

Invalid options throw `Error('lume: easingSpring ...')`.

### 2.2 Four Key Trade-Offs

1. **Returning `{ fn, durationMs }` vs a bare `EasingFn`:** Unlike `easingCubicBezier`, a physical spring's settling duration is determined by `(stiffness, damping, mass, velocity, precision)`. Returning `{ fn, durationMs }` lets callers write `lume.anim.to(node, { attr: 'x', from: 0, to: 200, durationMs: sp.durationMs, easing: sp.fn })` while still passing `sp.fn` freely to `keyframes()`/`sequence()`/`stagger()`. `__animEasing` is **not** modified to accept wrapper objects; passing `sp` directly throws `lume: unsupported easing` rather than silently blurring `EasingFn` semantics.
2. **Auto-derived duration with optional explicit override:** Auto-derivation computes settling time once at factory creation (1/240 s step, capped at `10000` ms for extreme or undamped `damping: 0` springs). Callers needing a fixed timeline duration can pass integer `durationMs` (`1..60000`) to skip the search loop.
3. **Endpoint clamping (`t <= 0 -> 0`, `t >= 1 -> 1`) only at boundaries:** Even when `velocity !== 0`, `fn(0)` returns exact `0` so the animation starts cleanly at `from`. At `t >= 1`, `fn(t)` returns exact `1` so completion callbacks observe the exact integer `to` with no residual sub-precision tail. For `0 < t < 1`, no progress clamping occurs so underdamped overshoot reaches `x`/`y`/`translate*` while opacity/width/height remain clamped by `__animSoftTick`.
4. **`velocity` normalization (full-span/second):** Normalizing `velocity` to the unit `[0, 1]` progress domain (`1.0` = full target distance per second) keeps the easing function independent of target pixel span (`from`/`to`) and reusable across different attributes or nodes.

### 2.3 Analytical 3-Branch Solution & RK4 Cross-Check

Equation of motion for displacement $y(s) = x(s) - 1$ (with $y(0) = -1$, $y'(0) = v_0$, physical time $s = t \cdot (\text{durationMs}/1000)$):

$$m y'' + c y' + k y = 0 \iff y'' + 2\zeta\omega_0 y' + \omega_0^2 y = 0$$

where $\omega_0 = \sqrt{k / m}$, $\zeta = \frac{c}{2\sqrt{km}}$, and $\alpha = \zeta \omega_0$:

- **Underdamped ($\zeta < 1 - 10^{-6}$):** $\omega_d = \omega_0 \sqrt{1 - \zeta^2}$, $b = \frac{\alpha - v_0}{\omega_d}$, $v_b = \frac{\omega_0^2 - \alpha v_0}{\omega_d}$
  $$x(s) = 1 - e^{-\alpha s}\left(\cos(\omega_d s) + b \sin(\omega_d s)\right), \qquad v(s) = e^{-\alpha s}\left(v_0 \cos(\omega_d s) + v_b \sin(\omega_d s)\right)$$
- **Critically damped ($|\zeta - 1| \le 10^{-6}$):** $b = \omega_0 - v_0$, $v_b = \omega_0(\omega_0 - v_0)$
  $$x(s) = 1 - e^{-\omega_0 s}\left(1 + b s\right), \qquad v(s) = e^{-\omega_0 s}\left(v_0 + v_b s\right)$$
- **Overdamped ($\zeta > 1 + 10^{-6}$):** $\gamma = \omega_0 \sqrt{\zeta^2 - 1}$, $r_1 = -\alpha + \gamma < 0$, $r_2 = -\alpha - \gamma < 0$, $c_1 = \frac{v_0 + r_2}{2\gamma}$, $c_2 = -1 - c_1$
  $$x(s) = 1 + c_1 e^{r_1 s} + c_2 e^{r_2 s}, \qquad v(s) = c_1 r_1 e^{r_1 s} + c_2 r_2 e^{r_2 s}$$

Settling criterion (factory-only, `dt = 1/240 s`, up to `2400` steps = `10000` ms):
`(x - 1)^2 + (v / w0)^2 < precision^2 && |v| < precision`. Because the normalized Lyapunov energy $E(s) = (x - 1)^2 + (v/\omega_0)^2$ satisfies $E'(s) = -\frac{4\zeta}{\omega_0} v^2 \le 0$, once satisfied at $s$, $|x(s') - 1| < \text{precision}$ holds for all $s' \ge s$.

Branch selection is frozen into one of three dedicated closures at factory time; `fn(t)` executes only scalar `Math.exp`/`Math.cos`/`Math.sin` arithmetic with zero heap allocations and no per-tick branch check on $\zeta$.

Cross-check against a 20,000-step 4th-order Runge-Kutta (RK4) numerical integrator (all errors `< 1e-13`, well below `< 1e-6`):

| Case `(k, c, m, v0)` | Branch | `t = 0.05 s` `\|errX\|` | `t = 0.20 s` `\|errX\|` | `t = 0.50 s` `\|errX\|` |
|---|---|---|---|---|
| `(170, 10, 1, 0)` | under | `5.00e-16` | `3.77e-15` | `2.00e-15` |
| `(170, 10, 1, 5)` | under | `3.89e-16` | `2.89e-15` | `2.55e-15` |
| `(170, 10, 1, -3)` | under | `5.55e-16` | `4.88e-15` | `3.33e-15` |
| `(170, 2*sqrt(170), 1, 0)` | crit | `2.78e-16` | `2.22e-16` | `5.55e-16` |
| `(170, 2*sqrt(170), 1, 4)` | crit | `5.55e-16` | `5.88e-15` | `1.22e-15` |
| `(170, 60, 1, 0)` | over | `1.25e-16` | `1.72e-15` | `3.22e-15` |
| `(170, 60, 1, 6)` | over | `8.60e-16` | `2.28e-15` | `1.11e-15` |
| `(170, 0, 1, 0)` | under (undamped) | `1.03e-15` | `2.44e-15` | `8.17e-15` |
| `(200, 18, 2.5, 2)` | under | `1.28e-15` | `8.88e-16` | `1.33e-15` |

---

## 3. Consumer App (`examples/spring_tuner/app.js`, 87th Registered App)

- **Adaptive shim:** Copied from `examples/bezier_picker/app.js:1-35` (no-op at 480x480; maps cleanly to 466x466 round screens with `>= 48x48` button targets and `SLIDER_H = Math.max(40, ...)` honoring `shell.Slider`'s `height >= 40` contract at `runtime/shell.js:806`).
- **Layout inside `[76, 404]` round safe square:**
  - Header `Text`: `SPRING  K <stiffness>  D <damping>  M <mass>` (ASCII only).
  - Curve `Canvas` (`328x80`, `< 1/6` of `480x480`, redrawn only when `sigCurveVer` increments on parameter change).
  - Live dot track (`328x22`, `padding: 0`) with amber target tick at `x = 200` and circular `View` marker animated directly via `lume.anim.to(dotNode, { attr: 'x', from: 12, to: 200, durationMs: curSpring.durationMs, easing: curSpring.fn })` -- chosen over a 16 ms Canvas redraw loop to directly exercise the shared soft scheduler and avoid 60 fps raster overhead.
  - Three `shell.Slider` rows (`runtime/shell.js:800`): `STF` (`40..400`, step `10`), `DMP` (`2..60`, step `1`), `MAS` (`0.5..3`, step `0.5` -- native fractional step supported by `shell.Slider` at `runtime/shell.js:811-813, 843-848`).
  - Bottom `Text`: `DUR <ms>ms  RATIO <zeta>  <UNDER|CRIT|OVER>`.
  - Two `160x48` buttons: `REPLAY` and `NEXT PRESET` (cycles `SOFT` `(80, 6, 2.0)` / `MID` `(100, 20, 1.0)` / `SNAPPY` `(360, 22, 0.5)`).
- **Factory caching:** `rebuildSpring()` calls `lume.anim.easingSpring(...)` only when `stiffness`, `damping`, or `mass` changes; `replay()` reuses `curSpring` with zero factory rebuilds.
- **Registrations:** Added to `tools/playground/build.mjs`, `website/playground/page.js`, `website/playground/index.html`, generated `website/playground/{apps,sources}/spring_tuner.js`, `website/playground/{prelude,sources}.js`, and `website/examples.html` (card 87 via `gen_examples_gallery.py`).
- **`tools/emu/layout_expectations.json`:** Not added; its static ROI checks assume fixed settled geometry, whereas `spring_tuner` animates its marker on load (same precedent as r327 `frame_budget` and r328 `bezier_picker`).

---

## 4. Host Verification (Raw Output)

### 4.1 New Harness (`tests/r330_anim_easing_spring.js`) & r328 Regression

```text
$ node tests/r330_anim_easing_spring.js
PASS factory shape {fn, durationMs=780}, override=1200, undamped cap=10000
PASS endpoints (0/1/clamp/non-finite) exact with zero and non-zero initial velocity
PASS 3 branches (under max=1.2711 dur=1288ms, crit max=0.9996 dur=784ms, over max=0.9982 dur=2163ms); RK4 maxErr=7.73e-14
PASS convergence before t=1 across 5 samples: maxTailErr=1.43e-3 < 0.005
PASS precision monotonicity (0.05 -> 771ms, 0.005 -> 1288ms, 0.001 -> 1555ms)
PASS invalid arguments (18 cases) throw lume: easingSpring error
PASS anim.to() soft path (maxX=127 overshoot, opacity=255 clamp, end=100, onComplete=1) + keyframes/sequence/stagger/transition ok
PASS 10000 repeated fn(t) calls bit-identical (stateless closure; host cannot measure QuickJS heap)
PASS 1e5 evaluations completed cleanly in 110.49 ms (host Node.js reference only, sum=83965.96)
PASS non-regression: easingCubicBezier + Easing union + SpringOptions/SpringEasing/easingSpring intact
ALL r330 easingSpring checks passed

$ node tests/r328_anim_easing_bezier.js
PASS factory returns function; CSS ease t=0.5=0.802403 (ref=0.802403), exact endpoints, safe non-finite
PASS linear equivalence (1/3,1/3,2/3,2/3) maxErr=0.00e+0
PASS anim.to() soft path (nativeAnimate=0), samples=[0,30,68,89,98,100], overshoot+clamp ok
PASS invalid arguments (9 cases) throw lume: easingCubicBezier error
PASS Scheme A locked: omitted from throws, explicit from succeeds, transition rejects function easing
PASS keyframes() accepts function easing (mid-segment=80 vs 50 linear)
PASS repeat + alternate lands on exact endpoint 10 with single onComplete
PASS cancel / sequence / stagger work with function easing on single shared interval
PASS 1e5 evaluations completed cleanly in 29.79 ms (host Node.js reference only, sum=66750.69)
ALL r328 easingCubicBezier checks passed
```

*(Host limitation notes: `110.49 ms` for `1e5` evaluations is a host Node.js V8 reference only, not an ESP32-S3 QuickJS measurement. Host Node.js cannot directly measure QuickJS heap allocation; zero per-tick allocation is backed by code inspection of the scalar-only closure body plus 10,000-call determinism testing.)*

### 4.2 Full Host Harness Sweep, CLI Unit Tests, `lume check`, Website & Scope Checks

```text
$ TOTAL_HARNESSES_SWEEP
TOTAL=158 FAILS=0

$ npm test --prefix tools/lume
# tests 90
# suites 0
# pass 90
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 15214.345587

$ node tools/lume/lume.js check examples/spring_tuner --no-emu
lume check examples/spring_tuner

[PASS] bundle   44587 bytes (90 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (38 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/bezier_picker --no-emu
lume check examples/bezier_picker

[PASS] bundle   3970 bytes (37 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)

$ node tools/playground/build.mjs (twice)
PLAYGROUND IDEMPOTENT: OK (0 diff between run 1 and run 2)

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (188 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (87 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base d58e50dd, 4/4 files ok)
API: 188 catalog entries, 188 type declarations, 37 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ git diff --stat -- firmware/
 firmware/components/lume-engine/prelude/prelude.js | 106 +++++++++++++++++++++
 1 file changed, 106 insertions(+)

$ git diff -- firmware/ runtime/ tests/ examples/ tools/ | grep '^+' | grep -v '^+++' | grep -P '[^\x00-\x7F]' | wc -l
0

$ prelude byte-identical check
prelude byte-identical: true bytes: 102632

$ spring_tuner 480x480 + 466x466 + degraded guard
PASS spring_tuner 480x480 + 466x466 (buttons >=48x48) + degraded spring n/a guard
```

Zero C files were modified under `firmware/` (`firmware/components/lume-engine/prelude/prelude.js` only).

---

## 5. Firmware Build, Size Delta, and `esp32sim` Evidence

### 5.1 Incremental Build & `idf.py size` Comparison (Baseline `786a8b30` vs r330)

```text
[100%] Built target gen_project_binary
lume.bin binary size 0x2f1ce0 bytes. Smallest app partition is 0x300000 bytes. 0xe320 bytes (2%) free.
Warning: The smallest app partition is nearly full (2% free space left)!
[100%] Built target app_check_size
[100%] Built target app
```

| Section | Baseline (`786a8b30`) | r330 | Delta | Explanation |
|---|---:|---:|---:|---|
| Flash Code (`.text`) | `2,057,020` B | `2,057,020` B | `+0` B | Zero C code changes |
| Flash Data (`.rodata` + `.appdesc`) | `884,452` B (`884,196` `.rodata`) | `888,820` B (`888,564` `.rodata`) | `+4,368` B | Exact byte delta of embedded `prelude.js` (`102,632 - 98,264 = 4,368` B) |
| DIRAM (`.bss` + `.text` + `.data`) | `248,215` B (`72.63%`, Remain `93,545`) | `248,215` B (`72.63%`, Remain `93,545`) | `+0` B | Zero static RAM impact |
| IRAM (`.text` + `.vectors`) | `16,384 / 16,384` (Remain `0`) | `16,384 / 16,384` (Remain `0`) | `+0` B | IRAM unchanged |
| Total image size | `3,083,095` B | `3,087,463` B | `+4,368` B | Pure `.rodata` JS prelude growth |

### 5.2 `esp32sim` Execution & Serial Proof of Overshoot

Ran real rebuilt `firmware/build` image under `esp32sim --board lume-amoled216` (`--max-seconds 15`, `artifacts/r330/actions.txt`):
1. `2.000..2.100 s`: injected `examples/spring_tuner` (`44,587` B source in 4 KiB chunks per r181 pacing).
2. `6.000 / 6.150 s`: injected touch press/release `(156, 380)` on `REPLAY` button.
3. `8.500 / 8.650 s`: injected touch press/release `(324, 380)` on `NEXT PRESET` button (switching `SOFT` -> `MID` critical damping).
4. `11.000 s`: injected `examples/bezier_picker` (`3,970` B) to verify hot-reload switch and runtime teardown.

Raw serial lines (`artifacts/r330/serial.log`):

```text
I (1788) lume-engine: runtime up; eval app '<home>' (5127 bytes)
I (1976) lume-engine: app eval ok; entering event loop
I (2300) lume-engine: engine recv RELOAD -> recycle runtime
I (2538) lume-engine: runtime up; eval app '<embedded-demo>' (44587 bytes)
I (2772) lume-engine: js: SPRING DUR 3555 RATIO 0.24 KIND under X 12
I (2773) lume-engine: app eval ok; entering event loop
I (3254) lume-engine: js: SPRING DUR 3555 RATIO 0.24 KIND under X 286
I (3735) lume-engine: js: SPRING DUR 3555 RATIO 0.24 KIND under X 162
I (4216) lume-engine: js: SPRING DUR 3555 RATIO 0.24 KIND under X 216
I (4697) lume-engine: js: SPRING DUR 3555 RATIO 0.24 KIND under X 194
I (5178) lume-engine: js: SPRING DUR 3555 RATIO 0.24 KIND under X 202
I (5659) lume-engine: js: SPRING DUR 3555 RATIO 0.24 KIND under X 199
I (6140) lume-engine: js: SPRING DUR 3555 RATIO 0.24 KIND under X 200
I (6341) lume-engine: js: SPRING DUR 3555 RATIO 0.24 KIND under X 200
I (6346) lume-engine: js: SPRING DUR 3555 RATIO 0.24 KIND under X 12
I (6626) lume-engine: js: SPRING DUR 3555 RATIO 0.24 KIND under X 189
I (7107) lume-engine: js: SPRING DUR 3555 RATIO 0.24 KIND under X 217
I (7588) lume-engine: js: SPRING DUR 3555 RATIO 0.24 KIND under X 187
I (8069) lume-engine: js: SPRING DUR 3555 RATIO 0.24 KIND under X 209
I (8550) lume-engine: js: SPRING DUR 3555 RATIO 0.24 KIND under X 195
I (8867) lume-engine: js: SPRING DUR 992 RATIO 1.00 KIND crit X 12
I (9048) lume-engine: js: SPRING DUR 992 RATIO 1.00 KIND crit X 113
I (9529) lume-engine: js: SPRING DUR 992 RATIO 1.00 KIND crit X 198
I (9870) lume-engine: js: SPRING DUR 992 RATIO 1.00 KIND crit X 200
I (10491) lume-engine: js: SPRING DUR 992 RATIO 1.00 KIND crit X 200
I (11192) lume-engine: engine recv RELOAD -> recycle runtime
I (11446) lume-engine: runtime up; eval app '<embedded-demo>' (3970 bytes)
I (11496) lume-engine: app eval ok; entering event loop
```

Underdamped `SOFT` (`to = 200`) clearly overshoots to `X 286`, rebounds to `X 162`, rings (`216 -> 194 -> 202 -> 199`), and settles cleanly on `X 200`. Touch on `REPLAY` restarts the damped overshoot (`12 -> 189 -> 217 -> 187 -> 209 -> 195`); touch on `NEXT PRESET` switches to `CRIT` (`RATIO 1.00`, `DUR 992`) which approaches monotonically (`12 -> 113 -> 198 -> 200`) with zero overshoot.

Captured artifacts (both `<= 1.5 MB`):
- `artifacts/r330/spring_tuner.png` (676 KiB -- live `spring_tuner` curve, track dot, 3 sliders, readout, and buttons)
- `artifacts/r330/after_switch.png` (676 KiB -- `bezier_picker` after hot-reload switch)
- `artifacts/r330/serial.log`, `artifacts/r330/serial_tuner.log`, `artifacts/r330/actions.txt`, `artifacts/r330/actions_tuner.txt`

---

## 6. Deferred On-Device Acceptance & Scope Boundaries

- **No hardware verification claimed:** No physical ESP32-S3 AMOLED board was attached. `esp32sim` validates the real compiled firmware, QuickJS-NG prelude evaluation, LVGL rendering pipeline, and touch event routing, but it does **not** simulate physical AMOLED refresh cadence, real-time 16 ms tick feel, or capacitive touch feel. On-device motion feel and timing acceptance remain pending board bring-up.
- **Boundaries honored:** `style.transition` / `NativeEasing` untouched; `__animSoftTick` scheduling semantics untouched; zero C changes; `docs/roadmap.md` milestone checkboxes and P1 conclusions untouched; commits remain local on `main` (not pushed).
