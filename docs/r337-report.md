# Lume r337 — `lume.ui.shell.ActionSheet` Implementation & Verification Report

## 0. Pre-flight Baseline

```text
$ git fetch origin
$ git log -1 --oneline
f0cdff68 (HEAD -> main, origin/main) docs(r336): add ListView implementation and verification report
$ git status --short --untracked-files=no
(empty)
$ git rev-list --left-right --count HEAD...origin/main
0	0
$ df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.9G  92% /
```

- Baseline HEAD: `f0cdff68`
- Pure-JS / runtime round; `idf.py build` was not invoked and no >1 MB artifacts were added.

## 1. Empirical Codebase Inspection

| Topic | Source Location | Empirical Finding |
|---|---|---|
| Shell overlay family (`Dialog`, `Toast`, PAUS) | `runtime/shell.js:76-136` | `var dialogs = [], toast = null;` (`:76`). `Dialog` (`:85-111`) creates a top-level mask `View` (`x:0, y:0, width:screen.w, height:screen.h, background:'#000000', opacity:0.65, scroll:'none'`) and a top-level card `View` (no `parent` -> mounted on screen root immediately). `closeDialog` (`:77-84`) removes both via `lume.removeChild(entry.mask); lume.removeChild(entry.card);`. `Toast` (`:112-135`) is a module-level singleton cleared by `clearToast()`. A single `lume.app.onPause(...)` hook (`:136`) clears all active overlays on PAUS. Screen dimensions read `__lumeScreen` (`:89, :125`), and theme colors resolve through `color(token, fallback)` (`:61`). **Conclusion**: `ActionSheet` follows the exact same overlay model (module-level singleton `actionSheet`, top-level mask + card, `lume.removeChild` teardown, same `lume.app.onPause` hook) with no parallel overlay root mechanism. |
| `lume.gesture.on` coordinate contract | `firmware/components/lume-ui-bridge/lume_ui_bridge.c:1384-1386`, `firmware/components/lume-engine/include/lume_engine.h:60`, `firmware/components/lume-engine/prelude/prelude.js:1848, 1895, 1933, 1997-2001`, `runtime/types/lume.d.ts:1691-1700` | C bridge reads `lv_indev_get_point(indev, &p)` (absolute display coordinates), stores `g_x, g_y` as absolute points, and `__gestureStep` forwards `inp.x`/`inp.y` directly into `longpress` and `panstart` event objects (`{ type, x, y, dx, dy }`). Host probe on a child card at `(x:40, y:120)` dispatched at `(210, 155)` returned `{"type":"longpress","x":210,"y":155,"dx":0,"dy":0}`. **Conclusion**: `e.x`/`e.y` are **absolute screen coordinates**, not node-local; `ActionSheet({ anchor: { x: e.x, y: e.y } })` requires zero coordinate translation. |
| Existing `longpress` / `panstart` & `Dialog` / `Toast` examples | `examples/game_of_life/app.js:247`, `examples/gestures/app.js:67,83`, `examples/list_reorder/app.js:130,133`, `examples/mario/app.js:163,168`, `examples/minesweeper/app.js:401`, `examples/mobile_motion/app.js:968,1002`, `examples/pet/app.js:417`, `examples/raycast/app.js:174`, `examples/timer_kit/app.js:661`, `examples/voice_assistant/app.js:790-797`; `examples/files/app.js:126,281`, `examples/shell_demo/app.js:26-30`, `examples/settings/app.js:665,741,769`, `examples/hr_monitor/app.js:114`, `examples/contacts_list/app.js:267` | 10 examples use `longpress` and 15+ use `panstart`. `files/app.js:281-288` and `shell_demo/app.js:26-30` pair plain `Cancel` + `danger`/`primary` buttons in `shell.Dialog` and confirm actions via `shell.Toast.show(...)`. |
| Overlay & gesture host harnesses | `tests/files_dialog.js:1-40`, `tests/settings_dialog.js:1-120`, `tests/inbox_swipe.js:17-82`, `tests/lib/prelude_runner.js:788-805` | Harnesses prepend `runtime/shell.js` to the test script, run through `runApp(..., { screen })`, inspect `messages` (`create`/`attr`/`remove`), trigger presses via `app.press(id)`, drive gestures via `app.gesture(id, kind, x, y, t)`, and fire PAUS via `vm.runInContext('__lume_pause()', app.ctx)`. |
| Prior `ActionSheet` check | `grep -rn "ActionSheet\|actionSheet\|action_sheet" firmware/ runtime/ tests/ tools/ examples/ website/` | Empty output (`NO_MATCH`); no partial implementation existed. |
| Catalog count guards | `tests/design_token_audit.js:138, 441`, `tests/ws_echo.js:220, 238`, `tools/playground/build.mjs:16`, `website/playground/page.js:83`, `website/playground/index.html:3`, `website/examples.html:1040` | Baseline asserted 89 apps (`39 round + 50 square`). Note: `tests/design_token_audit.js` asserts the count at both `:138` and `:441`. |
| Round-screen convention | `firmware/components/lume-engine/lume_engine.c:867-875`, `runtime/shell.js:143-157, 345-355, 825-830, 1332-1366`, `website/playground/page.js:113-116`, `website/playground/runtime.js:1225`, `tests/design_token_audit.js:181` | Firmware injects `__lumeScreen = { w, h }` with no `.shape` property; `SafeArea`, `StatusBar`, and `Launcher` accept `shape: 'square' | 'round'` and use `safeInsets('round', screen.w)` with an 8 px bezel margin (`StatusBar:353`, `Launcher:1363`). Playground and `design_token_audit.js` represent round screens as `__lumeScreen = { w: 466, h: 466 }`. |
| Prelude `List` auto-height probe | `firmware/components/lume-engine/prelude/prelude.js:1562-1563` | Host probe `List({ items: [1,2,3], itemHeight: 48, style: { height: 'auto' }, renderItem })` threw `Error: lume: expected nonnegative integer pixels`. `List()` mandates a fixed positive integer pixel `style.height`. |

## 2. API Contract & Design Trade-offs

### 2.1 Public Surface (`runtime/shell.js`, `runtime/types/lume.d.ts`)

- `ActionSheetItem`: `{ key: string; label: string; style?: 'plain' | 'danger'; disabled?: boolean }`
- `ActionSheetProps`: `{ title?: string; message?: string; items: ActionSheetItem[]; anchor?: 'auto' | 'bottom' | 'center' | { x: number; y: number }; shape?: 'auto' | 'square' | 'round'; cancelLabel?: string | null; modal?: boolean; onSelect?: (key: string) => void; onClose?: () => void }`
- `ActionSheet(props): () => void`: validates inputs before mutating state (`TypeError` for non-array items, empty/duplicate keys, invalid item shape/label/style/disabled, invalid `shape`/`anchor`/`modal`/`cancelLabel`/callbacks; `RangeError` for `items.length < 1 || items.length > 8`), closes any active sheet, mounts mask + card, and returns an idempotent `close()`.

### 2.2 Key Design Trade-offs

1. **Placement & safe-bounds clamping algorithm**:
   - Square safe box is `[16, sw - 16] x [16, sh - 16]` (16 px bottom/side safe margin). Round safe box reuses `safeInsets('round', Math.min(sw, sh))` plus the 8 px `StatusBar`/`Launcher` inset (`466x466 -> [76..389]` width `313`, `480x480 -> [78..401]` width `323`), keeping all corners inside the circular bezel.
   - `'bottom'` and `'center'` use full safe width (`sw - 48 = 432` on 480 square, matching `Dialog`; `safeW` on round) and center horizontally. Point anchor `{ x, y }` uses a compact width (`Math.min(safeW, 280)`) so horizontal anchoring tracks the touch point rather than collapsing to a single column, and clamps `(cardX, cardY)` strictly into `[safeLeft, safeRight - cardW] x [safeTop, safeBottom - cardH]`.
   - `cardH` is computed deterministically in integer pixels (`pad=12, gap=8, rowH=48, rowGap=6`) so `ATTR_X`/`ATTR_Y` placement and clamping are exact and verifiable without querying layout feedback from LVGL.
2. **Singleton semantics & PAUS cleanup**:
   - Module-level `var actionSheet = null;` sits alongside `dialogs` and `toast` (`runtime/shell.js:76`). `closeActionSheet(entry)` sets `entry.closed = true` and clears `actionSheet` before calling `lume.removeChild(entry.mask)`, `lume.removeChild(entry.card)`, and `entry.onClose()`, making `close()` re-entrant and guaranteeing `onClose` fires at most once.
   - Item press calls `closeActionSheet(entry)` before `onSelect(key)` (matching `Dialog` press semantics at `runtime/shell.js:99`) so `onSelect` can safely open a follow-up `shell.Dialog` or another `ActionSheet`.
   - Folded directly into the existing `lume.app.onPause` hook (`runtime/shell.js:330`) alongside `dialogs` and `clearToast()` rather than registering a separate lifecycle listener.
3. **Round-screen `shape: 'auto'` resolution**:
   - Because firmware `__lumeScreen` carries `{ w, h }` without a mandatory `.shape` field, `shape: 'auto'` first honors an explicit `__lumeScreen.shape` (`'round'` or `'square'`) when provided (e.g., host harnesses or future board profiles), and otherwise treats `sw === 466 && sh === 466` as `'round'` (matching `website/playground/page.js:113-116` and `tests/design_token_audit.js:181`) and all other sizes as `'square'`. Under `'round'`, `anchor: 'auto'` resolves to `'center'`; under `'square'`, it resolves to `'bottom'`.
4. **Scrollable >4 items: fixed-height scrollable `View` instead of `List()`**:
   - Empirical probe proved `prelude.js` `List()` rejects `height: 'auto'` and requires a fixed pixel `style.height`, plus introduces async LVGL removal-ack windowing (`waiting[]`) designed for hundreds of rows. Because `ActionSheet` is strictly bounded to `1..8` items, wrapping the rows in a `View` with deterministic `height: listH` (`<= 4` rows visible and capped to `safeH - chromeH`) and `scroll: 'vertical', scrollbar: 'auto'` whenever `items.length > 4 || fullRowsH > maxListH` provides smooth vertical scrolling with zero async flush lag and zero firmware changes.
5. **Consumer app `examples/actionsheet_demo/app.js` & `layout_expectations.json`**:
   - Verbatim r230 adaptive shim copied from `examples/contacts_list/app.js` lines 1-98 (lines 1-96 plus closing `return List(o); }` on 97-98).
   - `tools/emu/layout_expectations.json` is an emu screenshot pixel-ROI spec that does not cover `inbox_swipe` or `contacts_list` and requires emu PNG renders to measure ROIs; since this round does not run emu, no speculative ROI entry was added.

## 3. Verification Results (Raw Output)

### 3.1 `tests/r337_actionsheet.js` (12/12 PASS)

```text
$ node tests/r337_actionsheet.js
PASS 1. lume.ui.shell.ActionSheet is a function and returns an idempotent close function
PASS 2. opening mounts mask + card top-level overlay nodes with expected attributes
PASS 3. items validation throws TypeError/RangeError on invalid inputs
PASS 4. anchor center vs bottom y differ and stay on-screen; out-of-bounds {x,y} clamps cleanly
PASS 5. round screen (__lumeScreen 466x466 and shape:round) resolves anchor:auto to center within safe square
PASS 6. item press closes sheet first then fires onSelect(key) once; disabled item is a no-op
PASS 7. singleton: opening a second ActionSheet closes the first once without stacking
PASS 8. returned close() is idempotent and invokes onClose only once
PASS 9. modal:false ignores mask tap; default modal closes on mask tap
PASS 10. PAUS lifecycle hook closes active ActionSheet and fires onClose once
PASS 11. >4 items enables vertical scrolling inside items container and cancelLabel:null omits cancel row
PASS 12. examples/actionsheet_demo boots, longpress anchors sheet, OPEN toasts, DELETE opens Dialog and confirms
ALL R337_ACTIONSHEET CHECKS PASSED (12)
```

### 3.2 Full JS Host Harness Sweep (`tests/*.js`) & Dialog/Design-Token Regressions

```text
$ count=0; fails=0; for f in tests/*.js; do count=$((count+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "TOTAL=$count FAILS=$fails"
TOTAL=164 FAILS=0

$ node tests/design_token_audit.js | grep -E "^(PASS|FAIL|AUDIT)"
PASS catalog has 90 apps (39 round + 51 square)
PASS self-check catches all 4 violation types and passes compliant fixture
PASS audited every catalog app via real prelude
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=90 violations=0 (round=0 square=0) accepted=163 (round=59 square=104)

$ node tests/files_dialog.js
PASS files before: DEL -> status confirmation -> DEL -> remove
PASS files after: DEL -> Dialog -> Delete -> remove -> Toast
PASS files r206 frame budget: 1000-entry list draw calls=0 (budget <=240)

$ node tests/settings_dialog.js | tail -n 3
PASS settings_dialog live mutation: Cancel with onPress -> FAIL as expected
PASS settings_dialog r206: 5-page navigation + static nodes=114 (<=128)
ALL SETTINGS DIALOG HARNESS CASES PASSED
```

### 3.3 CLI Unit Tests (`npm test --prefix tools/lume`)

```text
tests 90
suites 0
pass 90
fail 0
```

### 3.4 `lume check --no-emu`

```text
$ node tools/lume/lume.js check examples/actionsheet_demo --no-emu
lume check examples/actionsheet_demo

[PASS] bundle   53324 bytes (24 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (14 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)
```

### 3.5 Playground Idempotency, API/Website Checks & Catalog Count Updates

Catalog count updated from **89 -> 90** (`39 round + 51 square`) across every site:
- `tools/playground/build.mjs:16` (added `'actionsheet_demo'`)
- `website/playground/page.js:84` (added 7-tuple catalog entry with `'square'`)
- `website/playground/index.html:3` (added `<script defer src="apps/actionsheet_demo.js"></script>`)
- `website/examples.html` (regenerated 90 cards via `scripts/gen_examples_gallery.py`)
- `tests/design_token_audit.js:138-142` and `:441` (`89` -> `90`, `50` -> `51` square)
- `tests/ws_echo.js:220` and `:238` (`89` -> `90`)

```text
$ sha256sum website/playground/sources.js website/playground/apps/actionsheet_demo.js website/playground/sources/actionsheet_demo.js > /tmp/r337_pg.sha && node tools/playground/build.mjs >/dev/null && sha256sum -c /tmp/r337_pg.sha
website/playground/sources.js: OK
website/playground/apps/actionsheet_demo.js: OK
website/playground/sources/actionsheet_demo.js: OK

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (199 entries)

$ python3 scripts/check_website.py
api.html is up to date with lume.d.ts (199 entries)
examples.html gallery up to date (90 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base 03eec045, 4/4 files ok)
API: 199 catalog entries, 199 type declarations, 38 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
```

### 3.6 Zero Firmware Changes & ASCII Discipline

```text
$ git diff -- firmware/
(empty)

$ git diff -- runtime/ examples/ tests/ tools/ | grep '^+' | grep -P '[^\x00-\x7F]' | wc -l
0

$ grep -Pn '[^\x00-\x7F]' examples/actionsheet_demo/app.js tests/r337_actionsheet.js runtime/shell.js || echo "ZERO_NON_ASCII"
ZERO_NON_ASCII
```

Exempted non-ASCII lines in tracked diff (outside manual code):
1. `website/playground/page.js` (+1 line): bilingual catalog entry (`'动作面板'`, `'长按卡片唤起锚定放置的 shell.ActionSheet，支持 Toast 回执与 Dialog 删除确认'`), required by `tests/ws_echo.js`.
2. `website/examples.html`: generated from `page.js` by `scripts/gen_examples_gallery.py`.
3. `website/playground/sources.js`: generated JSON catalog of all 90 app sources.

## 4. On-Device Acceptance Statement

On-device hardware verification was **not** performed in this round (nor was the esp32sim emulator run). Long-press ergonomics, anchored placement comfort on the CO5300 AMOLED panel, touch target feel, and real-board memory/FPS remain deferred to physical ESP32-S3 board bring-up.
