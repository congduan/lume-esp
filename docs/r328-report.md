# Lume r328 Report — Custom Cubic-Bezier Easing (`lume.anim.easingCubicBezier()`)

## 0. Baseline and Working Tree Check

Raw pre-work check output:

```text
$ git fetch origin && git log -1 --oneline && git status --short && git rev-list --left-right --count HEAD...origin/main
7747edc8 (HEAD -> main) docs(r327): record verification report and esp32sim evidence
0	1

$ git log --oneline HEAD..origin/main && git merge --ff-only origin/main && git log -2 --oneline && git status --short
b3e1e755 (origin/main) chore(fw-sync): publish latest firmware trio for browser esp32sim
Updating 7747edc8..b3e1e755
Fast-forward
 website/wasm/fw/bootloader.bin | Bin 22288 -> 22288 bytes
 website/wasm/fw/lume.bin       | Bin 3079616 -> 3079616 bytes
 website/wasm/fw/lume.json      |   2 +-
 3 files changed, 1 insertion(+), 1 deletion(-)
b3e1e755 (HEAD -> main, origin/main) chore(fw-sync): publish latest firmware trio for browser esp32sim
7747edc8 docs(r327): record verification report and esp32sim evidence
```

Remote `origin/main` was 1 direct-descendant commit ahead (`b3e1e755`, fw-sync), fast-forwarded cleanly onto `main`. Working tree was clean prior to edits.

Disk headroom at close:

```text
$ df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   45G  2.8G  95% /
```

---

## 1. Empirical Source Audit

Every assumption was verified directly against the repository before editing:

| Item | File & Lines | Empirical Finding |
|---|---|---|
| Built-in easing table | `firmware/components/lume-engine/prelude/prelude.js:654-681` | `__animEases` (:654-675) holds 20 pure `function (t) -> number` curves (`linear`, `ease-in`, `ease-out`, `ease-in-out`, `ease-in-out-cubic`, plus 3 each of `circ`, `back`, `expo`, `bounce`, `elastic`); `__animBounce(t)` is at :676-681. |
| Soft-path routing & `__animEasing` | `firmware/components/lume-engine/prelude/prelude.js:760-765, 853-882` | `__animEasing(name)` (:760-765) returns `names.indexOf(...)` (`0..3` for the 4 native LVGL easings, `-1` for other keys in `__animEases`, throws otherwise). `lume.anim.to()` (:862) takes the JS-paced soft path whenever `easeCode < 0 \|\| delay \|\| repeat \|\| direction === 'alternate'`. |
| Soft-path scheduler & clamping | `firmware/components/lume-engine/prelude/prelude.js:693-750` | `__animSoftTo()` (:693-703, theme crossfade) and `lume.anim.to()`/`keyframes()` share one `__animSoft` table and one 16 ms interval (`__animSoftStart` :748-750). `__animSoftTick()` (:719-747) invokes `a.ease(t)` (:729), rounds interpolated values (:736), clamps `ATTR_OPACITY` to `0..255` (:739) and `ATTR_WIDTH`/`ATTR_HEIGHT` to `>= 0` (:740), and clears the entry + timer on completion (:745, :815-825). |
| Soft-path `from` validation | `firmware/components/lume-engine/prelude/prelude.js:862-868` | Native 4-easing `to()` permits `from === null` (renderer samples current value); soft path enforces `if (from === null) throw new Error('lume: from is required for JS-paced animation')` (:863) and integer endpoints/duration (:866-868). |
| `transition` native-only guard | `firmware/components/lume-engine/prelude/prelude.js:1128-1132`; `runtime/types/lume.d.ts:34` | `if (__animEasing(tr.easing) < 0) throw new Error('lume: transition requires a native easing')` (:1132). Returning `-1` from `__animEasing` for functions preserves this guard with zero edits to transition code. |
| `sequence` & `stagger` delegation | `firmware/components/lume-engine/prelude/prelude.js:924-997` | Both copy each step's properties into `opts` and call `lume.anim.to(node, opts)` (:944, :984), so function easings work without modifying `sequence` or `stagger`. |
| Existing bezier grep | `grep -rnE "cubicBezier\|cubic-bezier\|bezier" firmware/components/lume-* runtime/ tools/ tests/ examples/` | Zero animation easing implementations. Only 3 comments in `examples/mochi/app.js:87,216,283` (Canvas 2D outline sampling). Vendored LVGL has internal C `lv_cubic_bezier`, not exposed to JS. |
| Renderer read-back grep | `grep -rnE "getAttr\|get_attr\|readAttr\|read_attr" firmware/components/lume-engine/ firmware/components/lume-ui-bridge/ runtime/` | 0 matches: Lume has no renderer-to-JS attribute read-back channel. |
| TypeScript declarations | `runtime/types/lume.d.ts:608-705` | `declare namespace lume.anim` defines `NativeEasing`, `Easing`, `Attr`, `to()`, `cancel()`, `Keyframe`, `keyframes()`, `Step`, `sequence()`, `stagger()`. |
| Host runner & test skeleton | `tests/lib/prelude_runner.js:44-48, 429-588`; `tests/r318_anim_keyframes.js:1-183` | `tests/r328_anim_easing_bezier.js` mirrors `tests/r318_anim_keyframes.js:9-29` (`run()` with fake `_nowMs`, `nativeAnimate`, `nativeAnimateCancel`, `setAttr`, `softTick`, `engineTick`). `tests/lib/prelude_runner.js:44-48` pins the sha256 of `prelude.js` for historical app guards (`preludeChangesSince3514c76`), updated per r314–r320 precedent. |
| Adaptive shim & catalog guards | `examples/frame_budget/app.js:1-35`; `tests/design_token_audit.js:138-142, 441`; `tests/ws_echo.js:220, 238` | Adaptive `__A_*` shim copied from `examples/frame_budget/app.js:1-35` (derived from r230 `examples/adc_meter/app.js`). Catalog count guards found via `grep -rn "85" tests/` at `design_token_audit.js` and `ws_echo.js` (updated 85 -> 86; 39 round + 47 square). |

---

## 2. Design Decisions and Three Key Trade-Offs

### 2.1 Scheme A: Explicit `from` Required for Function Easings

- **Decision:** Keep the existing soft-path contract unchanged — `lume.anim.to()` with a function easing requires explicit `from` and integer endpoints (`lume: from is required for JS-paced animation` when omitted).
- **Rationale:** Empirical grep (`getAttr|get_attr|readAttr|read_attr`) confirmed zero matches across `lume-engine`, `lume-ui-bridge`, and `runtime/`. Because the JS runtime cannot query the renderer's current live attribute value, JS-paced interpolation must start from a known `from`. Splitting `from === null` into a hybrid native+JS path (Scheme B) was rejected as dual-implementation complexity.

### 2.2 Boundary with `style.transition`

- **Decision:** `style.transition.easing` remains `lume.anim.NativeEasing` (4 LVGL built-in curves only) and rejects function easings.
- **Rationale:** `transition` dispatches directly to `lume.nativeAnimate` (`prelude.js:1075`) with an integer easing code across the C bridge; arbitrary JS closures cannot cross the fixed C queue record. Because `__animEasing(fn)` returns `-1`, the existing guard at `prelude.js:1132` (`if (__animEasing(tr.easing) < 0) throw ...`) enforces this boundary automatically.

### 2.3 Solver Algorithm, Tolerance, and Zero-Allocation Discipline

- **Algorithm:** Precomputes the six cubic Bezier polynomial coefficients (`ax, bx, cx, ay, by, cy`) once in `easingCubicBezier(x1, y1, x2, y2)` using WebKit `UnitBezier` form:
  - $c_x = 3 x_1,\; b_x = 3(x_2 - x_1) - c_x,\; a_x = 1 - c_x - b_x$ (and identically for $y$).
  - Validates finite numbers with $x_1, x_2 \in [0, 1]$ and finite $y_1, y_2$ (overshoot allowed); invalid arguments throw `Error('lume: easingCubicBezier ...')`.
  - Evaluation solves $B_x(u) = t$ via up to **8 Newton-Raphson iterations** (`|err| < 1e-6`, aborting to fallback if $|B_x'(u)| < 10^{-6}$ or $u \notin [0, 1]$), falling back to **20 bisection iterations** on $[0, 1]$ ($2^{-20} < 10^{-6}$), then evaluates $B_y(u)$.
- **Boundary safety:** `typeof t !== 'number' || !isFinite(t) || t <= 0` returns exact `0` (never throws in the 16 ms tick path); `t >= 1` returns exact `1`.
- **Allocation & caching:** Evaluation uses only local scalar arithmetic — zero objects or arrays allocated per call. No memoization table was added to `easingCubicBezier(...)` so repeated calls return lightweight closures without retaining unbounded references in QuickJS heap.
- **Scheduler impact:** Zero edits to `__animSoftTick`, `__animSoftStart`, or `__timers`; no additional interval created.

### 2.4 Consumer App (`examples/bezier_picker/app.js`, 86th Example)

- Built inside the `[76, 404]` round safe square using the r230 `__A_*` adaptive shim copied from `examples/frame_budget/app.js:1-35`.
- Races four circular `View` markers (`EASE`, `IN-OUT`, `BACK`, `SNAP`) simultaneously across parallel rails using `lume.anim.to(..., { attr: 'x', from, to, durationMs: 900, easing: fn })` — zero Canvas pixel allocation, pure ASCII copy, `>= 48x48` touch targets (`DESIGN-TOKENS` violations = 0).
- Displays current curve parameters (`CUBIC-BEZIER P1 ... P2 ...`) and sampled outputs (`f(0.25)=.. f(0.5)=.. f(0.75)=..`), updated on preset switch or `REPLAY`.
- Guards `!lume.anim || typeof lume.anim.easingCubicBezier !== 'function'` to display `bezier n/a` cleanly without throwing.
- **`tools/emu/layout_expectations.json`:** Not added; its ROI block/ink rules verify static settled esp32sim framebuffer captures, whereas `bezier_picker` animates markers on load and r328 performs no emulator build/capture (same precedent as `frame_budget` in r327).

---

## 3. Host Verification (Raw Output)

### 3.1 New Harness: `node tests/r328_anim_easing_bezier.js`

```text
$ node tests/r328_anim_easing_bezier.js
PASS factory returns function; CSS ease t=0.5=0.802403 (ref=0.802403), exact endpoints, safe non-finite
PASS linear equivalence (1/3,1/3,2/3,2/3) maxErr=0.00e+0
PASS anim.to() soft path (nativeAnimate=0), samples=[0,30,68,89,98,100], overshoot+clamp ok
PASS invalid arguments (9 cases) throw lume: easingCubicBezier error
PASS Scheme A locked: omitted from throws, explicit from succeeds, transition rejects function easing
PASS keyframes() accepts function easing (mid-segment=80 vs 50 linear)
PASS repeat + alternate lands on exact endpoint 10 with single onComplete
PASS cancel / sequence / stagger work with function easing on single shared interval
PASS 1e5 evaluations completed cleanly in 30.17 ms (host Node.js reference only, sum=66750.69)
ALL r328 easingCubicBezier checks passed
```

*(Note: `30.17 ms` for `1e5` evaluations is a host Node.js V8 reference only, not an ESP32-S3 QuickJS measurement.)*

### 3.2 Full Host Harness Sweep & CLI Unit Tests

```text
$ total=0; fails=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "TOTAL=$total FAILS=$fails"
TOTAL=156 FAILS=0

$ npm test --prefix tools/lume
ℹ tests 90
ℹ suites 0
ℹ pass 90
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 6366.368858
```

### 3.3 `lume check --no-emu` (New App + Regression)

```text
$ node tools/lume/lume.js check examples/bezier_picker --no-emu
lume check examples/bezier_picker

[PASS] bundle   3970 bytes (15 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/frame_budget --no-emu
lume check examples/frame_budget

[PASS] bundle   4855 bytes (19 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)
```

### 3.4 Consumer App Normal, Round (466x466), and Degraded Guard Check

```text
PASS bezier_picker 480x480 + 466x466 + degraded bezier n/a guard
```

### 3.5 Playground Idempotency, Prelude Identity, Firmware Diff Scope, Website & Non-ASCII Checks

```text
$ node tools/playground/build.mjs | tail -n 5
PASS bundle frame_budget 4855 bytes
PASS bundle bezier_picker 3970 bytes
PASS esbuild-wasm assets and 86 editable sources
PASS prelude 98264 bytes; 86 apps

$ node tools/playground/build.mjs >/dev/null && git diff --stat && git status --short
(empty — idempotent)

$ git diff --stat b3e1e755..HEAD -- firmware/
 firmware/components/lume-engine/prelude/prelude.js | 43 +++++++++++++++++++++-
 1 file changed, 41 insertions(+), 2 deletions(-)

$ node -e '... prelude byte-identical check ...'
prelude byte-identical: true bytes: 98264

$ git diff b3e1e755..HEAD -- firmware/ runtime/ tests/ examples/ tools/ | grep '^+' | grep -v '^+++' | grep -P '[^\x00-\x7F]' | wc -l
0

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (187 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (86 cards)
HTML pages: 8; internal href/src and anchors checked
API: 187 catalog entries, 187 type declarations, 37 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
```

---

## 4. Rationale for Skipping Firmware Build (`idf.py build`)

- `git diff --stat b3e1e755..HEAD -- firmware/` confirms **zero C, header, CMake, Kconfig, or vendored changes**; only the pure JavaScript prelude `firmware/components/lume-engine/prelude/prelude.js` changed (+41/-2 lines, pure ES5 ASCII arithmetic embedded verbatim by `gen_lume_scripts.py`).
- Root filesystem free space is ~2.8 GiB (`df -h /`).
- Host consistency is verified by `prelude_runner.js` running the exact firmware `prelude.js` across all 156 host harnesses (`0 FAIL`) and `website/playground/prelude.js` matching `firmware/components/lume-engine/prelude/prelude.js` byte-for-byte (`98264` bytes).

---

## 5. Deferred On-Device Acceptance and Follow-Up

- **No hardware verification claimed:** No physical ESP32-S3 AMOLED board was connected and no emulator (`esp32sim`) run was performed in r328. Visual motion smoothness, 16 ms tick pacing under QuickJS-NG on ESP32-S3, overshoot rendering feel, and touch responsiveness of `bezier_picker` remain deferred to on-device acceptance.
- **Follow-up:** Spring physics curves (`docs/KNOWN-SIMPLIFICATIONS.md`, r15 section) remain an open roadmap gap outside r328 scope.
- **Scope discipline:** No milestone checkboxes or existing conclusions in `docs/roadmap.md` were altered. Commits remain local on `main` (`pushed: no`).
