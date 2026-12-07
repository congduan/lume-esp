# Lume r350 Report — `lume.ui.shell.Tooltip` Anchored Hint Bubble

## 0. Baseline and Pre-Flight Verification

Raw pre-work check output:

```text
$ cd /home/ubuntu/lume && git fetch origin && git log -1 --oneline && \
  git rev-list --left-right --count HEAD...origin/main && \
  timeout 20 git status --short --untracked-files=no | head && df -h /
d9445a02 (HEAD -> main, origin/main) docs(r349): add r349 report and roadmap result
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.7G  93% /
```

Baseline HEAD is `d9445a02`, synchronized with `origin/main` (`0/0`), clean working tree, 3.7G free on `/` (93% used, so no unnecessary firmware rebuild was run).

---

## 1. Empirical Source Audit

Every assumption in the brief was checked against the repository before editing:

| Item | File & Lines | Empirical Finding |
|---|---|---|
| Existing Tooltip / Popover / Callout | `grep -rn -iE "tooltip\|popover\|callout" runtime/ firmware/components/lume-engine/prelude/ examples/` | **Zero matches** (`NO_MATCH`); confirmed no existing component or duplicate implementation. |
| Singleton overlay precedent (`ActionSheet`, `clearToast`, `onPause`) | `runtime/shell.js:76, 78-270, 306-313, 330` | Module-level singleton (`actionSheet = null`, `toast = null`), idempotent close with `.closed` guard, `clearTimeout` + `lume.anim.cancel` cleanup, single shared `lume.app.onPause(...)` subscription at `:330`. |
| `safeInsets(shape, size)` signature & math | `runtime/shell.js:337-346` | Accepts `('square' \| 'round', size: 1..16384)`. `'square'` returns `{0,0,0,0}`; `'round'` computes `side = Math.floor(size / Math.SQRT2)`, `near = Math.floor((size - side) / 2)`, `far = size - side - near`. For `466`: `{top:68, right:69, bottom:69, left:68}` (`329x329` inscribed square `[68..397]`). Adding ActionSheet's `8px` round margin yields `[76..389]` (`313x313`); square `480` with `16px` margin yields `[16..464]` (`448x448`). |
| `lume.anim.to` / `lume.anim.cancel` | `firmware/components/lume-engine/prelude/prelude.js:831-884, 916-920` | `lume.anim.to(node, { attr: 'opacity', to: 0, durationMs: 180, easing: 'ease-out' })` requires integer `durationMs` (`1..60000`) and scales `opacity` `0..1` -> `0..255`. `lume.anim.cancel(node, 'opacity')` cancels active native/soft anims cleanly. |
| `lume.app.onPause` return value | `firmware/components/lume-engine/prelude/prelude.js:512-520` | Returns an unsubscribe function. Per brief, `if (tooltip) closeTooltip(tooltip);` is merged directly into `runtime/shell.js:330`'s existing `lume.app.onPause` callback (no new subscription added). |
| `View` / `Text` style fields & `View` spacing wrapper | `prelude.js:1319-1445`; `runtime/shell.js:34-60` | Confirmed `x` (`ATTR_X=18`), `y` (`ATTR_Y=19`), `width`/`height` (`ATTR_WIDTH=2`/`ATTR_HEIGHT=3`), `borderRadius` (`ATTR_RADIUS=12`), `opacity` (`ATTR_OPACITY=15`), `background` (`ATTR_BG_COLOR=1`), `color` (`ATTR_TEXT_COLOR=58`), `fontSize` (`ATTR_TEXT_FONT=55`), `longMode: 'wrap'`. Because `runtime/shell.js:34-60` injects theme `spacing` whenever `padding === undefined` or `gap === undefined`, mask, arrow blocks, and bubble all pass explicit `padding` and `gap`. |
| Design-token audit touch target rule | `tests/design_token_audit.js:322-343` | Clickable `View`s (`onPress`) require `width >= 48 && height >= 48`. Bubble enforces `Math.max(48, ...)` on both `W` and `H`; the two `8x8` arrow notch `View`s carry no `onPress` and `borderRadius: 2 <= 12`. |
| `tests/r166_guard.js` & `tests/lib/r166_guard.js` | `tests/r166_guard.js:32, 40-55`; `tests/lib/r166_guard.js:44-45` | `r166_guard` only checks diffs under `['firmware/', 'runtime/']` and `['firmware/', 'runtime/', 'tools/lume/']`. Both `runtime/shell.js` and `runtime/types/lume.d.ts` are **already** in `ALLOWED` (`:44-45`), and this round touches zero files under `firmware/` or `tools/lume/`. Therefore `ALLOWED` needs zero additions (`ALLOWED.length` stays `125` with 0 duplicates and `node tests/r166_guard.js` passes cleanly). |
| Registration count guards & gallery generator | `tests/design_token_audit.js:146,449`; `tests/ws_echo.js:220,238`; `website/playground/index.html:3`; `scripts/gen_examples_gallery.py` | Adding the 100th catalog app (`tooltip_demo`) updates `tools/playground/build.mjs`, `website/playground/page.js`, `website/playground/index.html`, `tests/design_token_audit.js` (`99 -> 100`, `39 round + 61 square`), and `tests/ws_echo.js` (`99 -> 100`), then regenerates `website/playground/*` (`build.mjs`) and `website/examples.html` (`gen_examples_gallery.py`). |

### Canvas Budget & Firmware Scope

- **Canvas usage: `0` px** (`0` `NODE_CANVAS` nodes created across bubble, directional notch, and modal mask).
- **Firmware / C / prelude changes: `0` lines** (`git diff --stat -- firmware/ sdkconfig*` is empty).

---

## 2. Geometry & Host Harness Cases (`tests/r350_tooltip.js`)

### 2.1 Measured Safe-Area Geometry (480x480 Square vs 466x466 Round)

- **Square 480x480** (`sMargin = 16` -> safe box `[16, 464] x [16, 464]`, `448 x 448`):
  - `anchor {240, 240}`, `'Saved item'`, `placement: 'auto'` (tie -> `'top'`): `x=188, y=182, w=104, h=48` (`[188..292] x [182..230]`)
  - `anchor {240, 60}`, `'Saved item'`, `'auto'` (`'bottom'`): `x=188, y=70, w=104, h=48` (`[188..292] x [70..118]`)
  - `anchor {50, 240}`, `'Saved item'`, `'auto'` (`'right'`): `x=60, y=216, w=104, h=48` (`[60..164] x [216..264]`)
  - `anchor {430, 240}`, `'Saved item'`, `'auto'` (`'left'`): `x=316, y=216, w=104, h=48` (`[316..420] x [216..264]`)
- **Round 466x466** (`safeInsets('round', 466) = {68, 69, 69, 68}` + `rMargin = 8` -> safe box `[76, 389] x [76, 389]`, `313 x 313`, strictly inside the `329 x 329` `[68, 397]` inscribed safe square):
  - `anchor {233, 233}`, `'Saved item'`, `'auto'` (`'top'`): `x=181, y=175, w=104, h=48` (`[181..285] x [175..223]`)
  - `anchor {233, 100}`, `'Longer round display hint text'`, `'auto'` (`'bottom'`): `x=103, y=110, w=260, h=60` (`[103..363] x [110..170]`)
  - `anchor {10, 10}`, `'Longer round display hint text'`, `'auto'` (clamped): `x=76, y=76, w=260, h=60` (`[76..336] x [76..136]`)
  - `anchor {460, 460}`, `'Longer round display hint text'`, `'auto'` (clamped): `x=129, y=329, w=260, h=60` (`[129..389] x [329..389]`)

### 2.2 Harness Case Summary (`tests/r350_tooltip.js`, 13/13 PASS)

| # | Case | Contract Verified |
|---|---|---|
| 1 | Exports, idempotent `close()`, zero Canvas | `typeof lume.ui.shell.Tooltip === 'function'`, bubble `radius=12`, `padding=12`, `fontSize=14`, two `8x8` arrow `View`s, 0 `Canvas`, `close()` idempotent (`onClose` once) |
| 2 | Invalid props / missing & empty `text` | Throws `TypeError` on omitted/empty/whitespace/non-string `text`, bad `anchor`, `placement`, `showArrow`, `shape`, `modal`, `onClose` |
| 3 | `durationMs` range & defaults | Throws `RangeError` on `-1`, `10001`, `1.5`, `NaN`, `Infinity`, string; `<=16` chars -> `1800ms`, `>16` chars -> `2600ms`, `0` -> manual (no timer) |
| 4 | `'auto'` placement on 480x480 square | Picks side with most room (`top`/`bottom`/`right`/`left` + tie-break `top > bottom > right > left`), bubble & arrows inside `[16..464]` |
| 5 | `'auto'` placement on 466x466 round | All 4 sides + rim corners stay strictly inside `[76..389]` (within `[68..397]` inscribed safe square) |
| 6 | Out-of-bounds fallback | Preferred side flips to opposite (`top->bottom`, `bottom->top`, `left->right`, `right->left`); all 4 overflow -> centered with 0 arrows |
| 7 | `showArrow:false` & `modal` toggle | `showArrow:false` -> 0 arrow nodes; `modal:false` -> no backdrop mask; `modal:true` -> fullscreen `#000000` `0.35`-opacity mask appended before bubble, tap closes |
| 8 | Singleton replacement | Opening second `Tooltip` removes first bubble from live tree, fires first `onClose` once, keeps at most 1 live bubble |
| 9 | 180ms opacity fade-out & no-anim fallback | Triggers `lume.anim.to(bubble, { attr:'opacity', to:0, durationMs:180 })` 180ms before close; falls back to direct remove when `lume.anim` is absent |
| 10 | `PAUS` cleanup & bubble tap | `__lume_pause()` cancels timers and closes once (late `close()` / timer tick are no-ops); tapping bubble closes once |
| 11 | Reactive theme colors | Initial and live `lume.theme.set({ colors: { text, surface } })` repaint `ATTR_TEXT_COLOR` and `ATTR_BG_COLOR` |
| 12 | Rapid 5x open stress | No multi-instance coexistence; `onClose` counts `[1,1,1,1,0]`, 1 live bubble, 0 Canvas |
| 13 | Consumer app `examples/tooltip_demo/app.js` | Card tap, `SHOW ALL` singleton replacement, `CLOSE` idempotency, 0 Canvas, and `'tooltip n/a'` fallback when `shell.Tooltip` is deleted |

---

## 3. Raw Verification Outputs

### 3.1 `runtime/` Diff & Contract / API Docs

```text
$ git diff --stat -- runtime/shell.js runtime/types/lume.d.ts
 runtime/shell.js        | 272 +++++++++++++++++++++++++++++++++++++++++++++++-
 runtime/types/lume.d.ts |  36 +++++++
 2 files changed, 306 insertions(+), 2 deletions(-)

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (221 entries)

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (85 JS, 253 d.ts, 0 warning(s))
```

### 3.2 Host Harnesses & Full `tests/*.js` Sweep

```text
$ node tests/r350_tooltip.js
PASS r350_tooltip 1 exports shell.Tooltip returning idempotent close() with 0 Canvas nodes
PASS r350_tooltip 2 missing/empty text and invalid props throw TypeError
PASS r350_tooltip 3 durationMs throws RangeError on non-integer/out-of-range; auto 1800/2600 and 0 manual
PASS r350_tooltip 4 auto placement picks side with most room (top/bottom/right/left + tie) on 480x480 square
PASS r350_tooltip 5 auto placement stays strictly inside 466x466 round inscribed safe square [76..389]
PASS r350_tooltip 6 preferred placement flips to opposite side on overflow and centers if all 4 overflow
PASS r350_tooltip 7 showArrow:false omits arrows; modal:false has no mask and modal:true adds 0.35 mask
PASS r350_tooltip 8 singleton replacement closes prior tooltip cleanly and prevents coexistence
PASS r350_tooltip 9 auto-dismiss runs 180ms opacity fade-out and handles missing lume.anim gracefully
PASS r350_tooltip 10 PAUS clears active tooltip and bubble tap closes once without double onClose
PASS r350_tooltip 11 theme color updates repaint Tooltip text and surface reactively
PASS r350_tooltip 12 rapid 5x Tooltip opens keep exactly 1 live bubble and 0 Canvas nodes
PASS r350_tooltip 13 tooltip_demo card tap, SHOW ALL singleton replace, CLOSE idempotency, and n/a fallback
ALL r350_tooltip CHECKS PASSED (13 cases)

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

$ node tests/r345_accordion.js
PASS r345_accordion 1. normal render with 3 items; empty items renders empty container; non-array throws
PASS r345_accordion 2. allowMultiple=false enforces exclusive open (0 -> 1 auto-collapses 0)
PASS r345_accordion 3. allowMultiple=true keeps multiple sections open in ascending index order
PASS r345_accordion 4. open:true starts expanded without initial onChange and collapses on tap
PASS r345_accordion 5. lazy content factory runs once on first expand and is cached across toggles
PASS r345_accordion 6. disabled section ignores presses with no onChange and no content build
PASS r345_accordion 7. dispose stops active animation timer (clearInterval spy), cleans child shell nodes and is idempotent
PASS r345_accordion 8. animateMs=0 switches instantaneously with zero timers and zero clearInterval calls
PASS r345_accordion 9. animateMs=180 eases monotonically and rapid clicks never stack timers
PASS r345_accordion 10. multiple Accordion instances coexist independently (no global singleton)
PASS 10 r345 Accordion cases

$ fails=0; total=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/tmp/r350-$(basename "$f").log 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "HOST_TESTS total=$total fails=$fails"
HOST_TESTS total=174 fails=0
```

`tests/design_token_audit.js` summary (included in the 174-test sweep):

```text
PASS catalog has 100 apps (39 round + 61 square)
PASS self-check catches all 4 violation types and passes compliant fixture
PASS audited every catalog app via real prelude
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=100 violations=0 (round=0 square=0) accepted=164 (round=59 square=105)
```

### 3.3 CLI Unit Tests, `lume check --no-emu`, `lume composition`, Website & Playground Idempotency

```text
$ npm test --prefix tools/lume
ℹ tests 121
ℹ suites 0
ℹ pass 121
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0

$ node tools/lume/lume.js check examples/tooltip_demo --no-emu
lume check examples/tooltip_demo

[PASS] bundle   92153 bytes (36 ms)
[PASS] composition 100 playground (39 round + 61 square), 0 problems
[PASS] contract 40 namespaces (85 JS, 253 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (14 ms)
[PASS] composition 100 playground (39 round + 61 square), 0 problems
[PASS] contract 40 namespaces (85 JS, 253 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js composition
composition: 0 problem(s) across 100 apps

$ python3 scripts/check_website.py
examples.html gallery up to date (100 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base e960e097, 4/4 files ok)
API: 221 catalog entries, 221 type declarations, 40 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ # 2-round playground build idempotency
=== PLAYGROUND HASH ROUND 1 ===
f7826f018945adf22c1ba1ac0f94c228cb5d8a5e00acee5b1822e7345ecccbc5  website/playground/lessons.js
4dde4987f69a6e15b84478d679b643903ccaa9f2017c59a7b2daa9b41574d8ce  website/playground/page.js
878196df06e6ee65b6c69f0e70186e3cf5e1543f1332fb9cae7aecc89c9af0c3  website/playground/prelude.js
c2a888199f12e4c833ad278c7dfad136ce43011cd8e3dfa47e81648ef2dfc34c  website/playground/renderer.js
fdd899bf385068143e0dc949216e166969d588280640ec951f1e21ebd3a93221  website/playground/runtime.js
58f5360f3a323036f45e0b4ae3b0e3d0e8ed15f8829e64b8822f9c86f135805a  website/playground/sources.js
6f7a5178ec61d061533b710b66ed8a5eaa409ee72ddc498f031c58ad57677131  website/playground/apps/tooltip_demo.js
=== PLAYGROUND HASH ROUND 2 ===
f7826f018945adf22c1ba1ac0f94c228cb5d8a5e00acee5b1822e7345ecccbc5  website/playground/lessons.js
4dde4987f69a6e15b84478d679b643903ccaa9f2017c59a7b2daa9b41574d8ce  website/playground/page.js
878196df06e6ee65b6c69f0e70186e3cf5e1543f1332fb9cae7aecc89c9af0c3  website/playground/prelude.js
c2a888199f12e4c833ad278c7dfad136ce43011cd8e3dfa47e81648ef2dfc34c  website/playground/renderer.js
fdd899bf385068143e0dc949216e166969d588280640ec951f1e21ebd3a93221  website/playground/runtime.js
58f5360f3a323036f45e0b4ae3b0e3d0e8ed15f8829e64b8822f9c86f135805a  website/playground/sources.js
6f7a5178ec61d061533b710b66ed8a5eaa409ee72ddc498f031c58ad57677131  website/playground/apps/tooltip_demo.js
PLAYGROUND_IDEMPOTENT=OK

$ git diff --stat -- firmware/ sdkconfig* | wc -l
0

$ git diff -U0 -- runtime/shell.js runtime/types/lume.d.ts tests/ tools/playground/build.mjs | grep '^+' | grep -P '[^\x00-\x7F]' | wc -l
0
$ grep -P '[^\x00-\x7F]' examples/tooltip_demo/app.js tests/r350_tooltip.js | wc -l
0
```

---

## 4. Design Trade-Offs and Deferred Items

1. **Estimated text dimensions (`text.length * 8 + 24`, min `48x48`, max width `min(safeW, 260)`)**:
   - No live LVGL text-measurement round-trip exists in Lume's bridge; proportional Montserrat glyphs may be slightly narrower or wider than 8px/char. `longMode: 'wrap'` prevents clipping inside the clamped box, and enforcing `>= 48x48` ensures the press-to-close bubble complies with the `design_token_audit` touch target floor.
2. **Directional notch via two `8x8` `View` blocks (zero Canvas)**:
   - Because LVGL bridge exposes no polygon/rotation ATTR for `View` and Canvas is explicitly forbidden for Tooltip, `showArrow: true` renders two stepped `8x8` surface-colored `View` blocks clamped inside the safe rect (omitted when `showArrow: false` or when all 4 sides overflow and the bubble falls back to centered).
3. **Module-level singleton & deadline-tracked fade timer**:
   - At most one Tooltip exists at a time; opening a second immediately closes the first (clearing timers, cancelling opacity animations, removing nodes, and firing `onClose` once before the new Tooltip mounts).
   - Auto-dismiss tracks `deadline = lume._nowMs() + durationMs` so even a delayed 20ms engine tick starts the 180ms opacity fade and removes the bubble on schedule without drifting past `durationMs`.
4. **Not in scope**:
   - No firmware / prelude / CLI / `sdkconfig` changes, no `idf.py build`, no `tools/emu/layout_expectations.json` entry (consistent with `badge_pill_demo`, `accordion_demo`, and `spinner_demo`), no multi-tooltip stacking, and no dynamic anchor tracking if the underlying node scrolls.

---

## 5. Scope Boundary (No Emulator / No On-Device Acceptance)

This round is a pure JS runtime + `.d.ts` + host harness + consumer app + playground snapshot change with **zero firmware edits** (`git diff --stat -- firmware/ sdkconfig*` is empty). Verification was performed exclusively via host Node.js harnesses (`174/174`), `npm test --prefix tools/lume` (`121/121`), `lume contract`, `lume composition`, `lume check --no-emu`, and playground/website generators. **No esp32sim run and no physical on-device acceptance were performed**; touch feel, CO5300 panel contrast, directional notch visual polish, and CST9220 event timing remain deferred to board bring-up.
