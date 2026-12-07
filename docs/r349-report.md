# Lume r349 Report — `shell.Badge` / `shell.Pill` Inline Status Indicators

## 0. Baseline and Pre-Flight Verification

Raw pre-work check output:

```text
$ git fetch origin
$ git log -1 --oneline
c613a15b (HEAD -> main, origin/main) chore(fw-sync): publish latest firmware trio for browser esp32sim
$ timeout 15 git status --short --untracked-files=no
(empty)
$ git rev-list --left-right --count HEAD...origin/main
0	0
```

Baseline HEAD is `c613a15b`, synchronized with `origin/main` (`0/0`), with a clean working tree.

---

## 1. Empirical Source Audit

Every assumption in the task brief was checked directly against the codebase before implementation:

| Item | File & Lines | Empirical Finding |
|---|---|---|
| Existing hand-rolled badges across examples | `grep -rln "badge\|BADGE" examples/*/app.js` | **11 apps** hand-roll badges/pills: `adc_meter` (:229), `aurora_clock` (:10,:367), `compass` (:8,:30,:64,:159), `dashboard_round` (:6,:315), `fitness` (:99), `golf` (:12), `launcher` (:14-37), `mobile_motion` (:518-523,:624), `settings` (:1222-1224), `timer_kit` (:87,:515), `voice_assistant` (:24,:88,:803). |
| Shell component helpers & precedents | `runtime/shell.js:61-75, 331-379, 409-420, 831-854, 1934-2150` | `color(name, fallback)` (:61), `Card` (:62-68), `IconButton` (:69-75, uses `borderRadius: 999`), `positive` (:331-336), `callback` (:373-375), `dispose` (:376-379), `SwipeRow` (:409-420), `SegmentedControl` inverse ink `color('bg', '#07111D')` (:831-832), `accColor` (:1934-1940), `Accordion` (:1941-2150). Note `View` wrapper (:34-60) injects theme `spacing` when `style.padding === undefined` or `style.gap === undefined`, so compact components must pass explicit `padding` and `gap`. |
| Bridge / prelude `ATTR_*` IDs | `firmware/components/lume-engine/prelude/prelude.js:223-243`; `firmware/components/lume-ui-bridge/include/lume_ui_bridge.h:44-96` | Confirmed exact IDs: `ATTR_TEXT=0`, `ATTR_BG_COLOR=1`, `ATTR_WIDTH=2`, `ATTR_HEIGHT=3`, `ATTR_VISIBLE=5`, `ATTR_PARENT=6`, `ATTR_PADDING=10`, `ATTR_GAP=11`, `ATTR_RADIUS=12`, `ATTR_OPACITY=15`, `ATTR_X=18`, `ATTR_Y=19`, `ATTR_IGNORE_LAYOUT=23`, `ATTR_PAD_TOP/RIGHT/BOTTOM/LEFT=30..33`, `ATTR_WIDTH_AUTO=43`, `ATTR_HEIGHT_AUTO=44`, `ATTR_TEXT_FONT=55`, `ATTR_TEXT_COLOR=58`. |
| Background alpha vs `ATTR_OPACITY` | `firmware/components/lume-ui-bridge/lume_ui_bridge.c:647-656, 781-783` | `LUME_ATTR_BG_COLOR` carries 24-bit `0xRRGGBB` and always sets `LV_OPA_COVER` (:654-655) — no per-bg alpha channel exists. `LUME_ATTR_OPACITY` calls `lv_obj_set_style_opa` (:782), which fades the entire subtree including child labels, so it must **not** be used for `fill: 'soft'`. |
| Reactive theme getters in prelude | `firmware/components/lume-engine/prelude/prelude.js:443-459, 1320-1342` | `lume.theme.get()` reads `__theme()` signal (:444). Passing a function for `style.background` (:1321-1323) or `style.color` (:1335-1337) registers an owned effect in `__ownedEffects[id]`, so `lume.theme.set(...)` automatically repaints live nodes and `removeChild` disposes the effects automatically. |
| Bundled font faces (`fontSize`) | `firmware/components/lume-engine/prelude/prelude.js:1359-1373`; `firmware/components/lume-ui-bridge/lume_ui_bridge.c:711-723` | Prelude forwards `Math.round(v * fontScale)` to `ATTR_TEXT_FONT=55`. C bridge snaps any px value to the nearest of **three bundled Montserrat faces: `{14, 20, 32}`** (:714; ties pick smaller face, so `12` silently snaps to `14`). `tests/design_token_audit.js:53,367` enforces `fontSize >= 12`. |
| Absolute positioning (`anchor`) | `firmware/components/lume-engine/prelude/prelude.js:1351-1354, 1381-1382`; `lume_ui_bridge.c:639-642` | `style.position: 'absolute'` IS supported natively (`ATTR_IGNORE_LAYOUT=1` -> `LV_OBJ_FLAG_IGNORE_LAYOUT`). Coordinates use `style.x` (`ATTR_X=18`) and `style.y` (`ATTR_Y=19`, nonnegative integer px via `__pixel`); `left`/`top` do **not** exist in prelude. |
| Design token audit rules | `tests/design_token_audit.js:52-54, 345-396` | `borderRadius: 999` (`>= 900`) is exempt from `card-radius <= 12px` (:385). `letter-icon` only flags single-letter labels inside pressable nodes or fixed `<=80x<=80` boxes (:347-354), so `Pill` with `width: 'auto'` cleanly renders `'S'`/`'M'`/`'L'` with 0 violations. |
| Consumer app syntax precedent | `examples/accordion_demo/app.js:1-98` vs `examples/counter/app.js:1-41` | `counter/app.js` uses only prelude globals (no `import`). `accordion_demo/app.js` consumes `lume.ui.shell.*`, so line 1 is `import '../../runtime/shell.js';` (bundled to IIFE by esbuild in `lume check` and `tools/playground/build.mjs`), followed by the r230 adaptive shim (:3-98). `examples/badge_pill_demo/app.js` copies `accordion_demo/app.js:1-98` verbatim. |

### Key Judgement: Pure JS vs C Changes

**Conclusion: Pure JS (`runtime/shell.js` only), zero firmware/C/prelude changes.** Every required rendering primitive (`View`, `Text`, `borderRadius: 999`, `width: 'auto'`, per-side padding, `ATTR_VISIBLE=5`, `position: 'absolute'` with `x`/`y`, `ATTR_TEXT_FONT=55`, `ATTR_TEXT_COLOR=58`, and owned-effect reactive color getters) already exists in the firmware prelude and bridge. `git diff --stat -- firmware/ sdkconfig*` is empty.

---

## 2. Contract & Design Trade-Offs

Implemented in `runtime/shell.js:3043-3190` and exported as `lume.ui.shell.Badge` (`:3189`) and `lume.ui.shell.Pill` (`:3190`). Zero existing shell components were modified.

### 2.1 Public Surface

- `shell.Badge(props?) -> node id`:
  - `value`: `number | string | null | undefined | (() => ...)` — `undefined`/`null` renders a dot with no `Text` child; `0` renders `'0'` (not hidden); numbers `> max` render `${max}+`.
  - `max`: nonnegative integer cap (default `99`).
  - `tone`: `'accent' | 'danger' | 'success' | 'neutral' | 'info'` or reactive getter (default `'accent'`).
  - `size`: diameter/height in px (default `20` for value badges, `8` for dot).
  - `dot`: boolean; `true` ignores `value`/`max` and renders a circular dot with no `Text` child.
  - `visible`: boolean (default `true`); `false` still creates and returns the node with `ATTR_VISIBLE=0`.
  - `anchor`: optional `{x, y}`; sets `position: 'absolute'`, `x`, `y` directly on the badge node (no extra wrapper node).
  - Never throws on omitted or mistyped props (falls back to safe defaults).
- `shell.Pill(props) -> node id`:
  - `text`: required non-empty ASCII string (or reactive getter); missing, non-string, or `''` throws `TypeError('lume: Pill text must be a non-empty string')`.
  - `tone`: same 5 tones or reactive getter (default `'neutral'`).
  - `icon`: `'dot'` prepends a tone-colored circular dot `View` left of the label; `undefined` renders text only.
  - `fill`: `'soft'` (default) or `'solid'`.
  - `size`: `'sm' | 'md' | 'lg'` (default `'md'`).
  - `maxChars`: ASCII character cap (default `16`); strings with `length > maxChars` slice to `maxChars` + ASCII `'..'`.

### 2.2 Key Design Trade-Offs

1. **Tone resolution strictly from `lume.theme.get().colors` (zero new theme tokens, zero hardcoded hex):**
   - Existing 9 theme tokens are untouched (`bg`, `primary`, `surface`, `surfaceAlt`, `text`, `textDim`, `accent`, `danger`, `success`).
   - Five tones map as: `accent -> colors.accent`, `danger -> colors.danger`, `success -> colors.success`, `neutral -> colors.textDim`, `info -> colors.text` (mapping `info` to `text` keeps `CONNECTED` (`success`) and `ADVERTISING` (`info`) visually distinct on the default theme where `accent === success === '#40D8B0'`, whereas `surfaceAlt` would be invisible on a soft fill).
   - Inverse ink for `Badge` labels and `Pill({ fill: 'solid' })` uses `colors.bg` (matching `SegmentedControl` at `runtime/shell.js:832`), which maintains high contrast on both dark and light themes.
   - Because colors are passed as getter functions calling `lume.theme.get().colors`, overriding `lume.theme.set({ colors: { success: '#112233' } })` immediately updates both newly created and already-mounted nodes (verified in `tests/r349_badge_pill.js` Case 6).
2. **`fill: 'soft'` uses live 22% RGB blending in JS (not `ATTR_OPACITY`, not static hardcoded hex):**
   - `LUME_ATTR_BG_COLOR` has no alpha channel and `LUME_ATTR_OPACITY` would dim the label text.
   - Instead of freezing static dark hex approximations (which break under light or custom themes), `badgeSoftBgHex()` computes `badgeMixHex(toneHex, colors.surfaceAlt || colors.surface, 0.22)` inside the reactive `background` getter (`runtime/shell.js:3075-3086`).
   - On the default dark theme, `accent` (`#40D8B0`) over `surfaceAlt` (`#1C3449`) blends to `#245860` (`ATTR_BG_COLOR = 0x245860`, `ATTR_OPACITY = undefined`), keeping label text 100% opaque while dynamically tracking every `lume.theme.set(...)` call.
3. **`Pill` `size` tiers aligned to the bridge's `{14, 20, 32}` Montserrat faces:**
   - Because `lume_ui_bridge.c:714` bundles only `14 / 20 / 32` px faces (`12` silently snaps to `14`, and `32` overflows a `32px`-tall pill), `PILL_SIZES` maps directly to exact bundled faces:
     - `'sm'`: height `20` px, `fontSize: 14`, `padX: 8`, dot `6` px
     - `'md'`: height `24` px, `fontSize: 14`, `padX: 10`, dot `6` px
     - `'lg'`: height `32` px, `fontSize: 20`, `padX: 12`, dot `8` px
4. **No `safeInsets`, no module singleton, no `cleanups[]` dispose chain needed:**
   - `Badge` and `Pill` are inline nodes positioned inside caller containers (or parent-relative `anchor: {x, y}` directly on the root `View`), so full-screen `safeInsets` would be counterproductive.
   - They allocate zero timers, zero gesture listeners, zero Canvas buffers, and zero module-level state. Prelude's `__ownedEffects[id]` automatically cleans up reactive color/text bindings when `lume.removeChild` removes the node or its ancestor.

---

## 3. `.d.ts` Diff Summary & Contract Gate

Added `BadgeProps`, `function Badge`, `PillProps`, and `function Pill` inside `declare namespace lume.ui.shell` in `runtime/types/lume.d.ts:676-736` (`+61` lines) and regenerated `website/api.html` (`220` entries, up from `218`).

```text
$ git diff --stat -- runtime/types/lume.d.ts runtime/shell.js
 runtime/shell.js        | 138 ++++++++++++++++++++++++++++++++++++++++++++++++
 runtime/types/lume.d.ts |  61 +++++++++++++++++++++
 2 files changed, 199 insertions(+)

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (220 entries)

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (84 JS, 252 d.ts, 0 warning(s))
```

---

## 4. Verification Outputs (Raw)

### 4.1 New Host Harness (`tests/r349_badge_pill.js`)

```text
$ node tests/r349_badge_pill.js
PASS r349_badge_pill 1 exports Badge and Pill returning numeric node ids without Canvas
PASS r349_badge_pill 2 Badge value formatting (3, 0, undefined/null dot, 150->99+, 99->99, safe fallbacks)
PASS r349_badge_pill 3 Badge dot:true ignores value/max and renders 8x8 circle with no Text child
PASS r349_badge_pill 4 Badge visible:false sets ATTR_VISIBLE=0 and anchor sets absolute x/y
PASS r349_badge_pill 5 Pill renders text and throws TypeError on missing/non-string/empty text
PASS r349_badge_pill 6 Pill tone resolves from lume.theme.get().colors and repaints on theme.set
PASS r349_badge_pill 7 Pill fill solid vs soft uses ATTR_BG_COLOR without ATTR_OPACITY
PASS r349_badge_pill 8 Pill size tiers map height, bundled font face (14/14/20) and horizontal padding
PASS r349_badge_pill 9 Pill maxChars truncates ASCII length > maxChars with ".." and leaves exact limit intact
PASS r349_badge_pill 10 Pill icon:"dot" prepends dot View child; icon:undefined has Text only
PASS r349_badge_pill 11 multiple Badges and Pills coexist with distinct ids and reactive getters
PASS r349_badge_pill 12 repeated Badge calls leave lume.theme.get() unchanged and leak no top-level symbols
PASS r349_badge_pill 13 badge_pill_demo interactive buttons and shell n/a fallback guard
ALL r349_badge_pill CHECKS PASSED (13 cases)
```

### 4.2 Regression Harness (`tests/r345_accordion.js`) and Full `tests/*.js` Sweep

```text
$ node tests/r345_accordion.js | tail -n 5
PASS r345_accordion 7. dispose stops active animation timer (clearInterval spy), cleans child shell nodes and is idempotent
PASS r345_accordion 8. animateMs=0 switches instantaneously with zero timers and zero clearInterval calls
PASS r345_accordion 9. animateMs=180 eases monotonically and rapid clicks never stack timers
PASS r345_accordion 10. multiple Accordion instances coexist independently (no global singleton)
PASS 10 r345 Accordion cases

$ fails=0; total=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "HOST_TESTS total=$total fails=$fails"
HOST_TESTS total=173 fails=0
```

`tests/design_token_audit.js` summary (included in the 173-test sweep):

```text
PASS catalog has 99 apps (39 round + 60 square)
PASS self-check catches all 4 violation types and passes compliant fixture
PASS audited every catalog app via real prelude
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=99 violations=0 (round=0 square=0) accepted=164 (round=59 square=105)
```

### 4.3 CLI Unit Tests & `lume check --no-emu`

```text
$ npm test --prefix tools/lume
ℹ tests 121
ℹ suites 0
ℹ pass 121
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0

$ node tools/lume/lume.js check examples/badge_pill_demo --no-emu
lume check examples/badge_pill_demo

[PASS] bundle   88384 bytes (75 ms)
[PASS] composition 99 playground (39 round + 60 square), 0 problems
[PASS] contract 40 namespaces (84 JS, 252 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (42 ms)
[PASS] composition 99 playground (39 round + 60 square), 0 problems
[PASS] contract 40 namespaces (84 JS, 252 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
```

---

## 5. Playground Idempotency, Website Checks, ASCII & Zero-Firmware Proof

```text
$ git diff website/playground > /tmp/r349_pg_before.diff && node tools/playground/build.mjs >/dev/null && git diff website/playground > /tmp/r349_pg_after.diff && diff -u /tmp/r349_pg_before.diff /tmp/r349_pg_after.diff && echo "PLAYGROUND_IDEMPOTENT=OK"
PLAYGROUND_IDEMPOTENT=OK

$ python3 scripts/check_website.py
api.html is up to date with lume.d.ts (220 entries)
examples.html gallery up to date (99 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e960e097, 4/4 files ok)
API: 220 catalog entries, 220 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ git diff --stat -- firmware/ sdkconfig* | wc -l
0

$ git diff -- runtime/shell.js runtime/types/lume.d.ts tests/ tools/playground/build.mjs | grep '^+' | grep -P '[^\x00-\x7F]' | wc -l
0
$ grep -P '[^\x00-\x7F]' examples/badge_pill_demo/app.js tests/r349_badge_pill.js | wc -l
0
```

Note on `tools/emu/layout_expectations.json`: `badge_pill_demo` is a pure-JS host/playground showcase and is not added to `layout_expectations.json` (same precedent as `accordion_demo`, `spinner_demo`, and `prefs_demo`).

---

## 6. Scope Boundary (No Emulator / No On-Device Acceptance)

This round is a pure JS runtime + `.d.ts` + host harness + playground snapshot change with **zero firmware edits** (`git diff --stat -- firmware/ sdkconfig*` is empty). Verification was performed exclusively via host Node.js harnesses, `lume contract`, `lume check --no-emu`, and playground/website generators. **No esp32sim run and no physical on-device acceptance were performed**; CO5300 panel contrast, glyph legibility on 20/24/32 px pills, and live board layout remain deferred to board bring-up.
