# r392 - Wrist scaffolding extracted into `runtime/wrist.js` (first M5 component-library slice, one pilot app migrated)

## 1. Background and verified baseline

`runtime/shell.js` is the existing optional-component precedent: a pure IIFE that mounts `lume.ui.shell`, imported by apps with a bare relative import and bundled by esbuild. The r377-r389 wrist redesigns copied the same five scaffolding pieces into six apps: `__lumeScreen` geometry, a <=9-dot sliding window, swipe paging with wrap, a 72px three-button thumb zone, and an `N / M` count line. This round extracts those pieces into `runtime/wrist.js` (`lume.ui.wrist`) and migrates exactly one minimal pilot, `examples/contacts_list`. The other apps stay untouched.

Before editing, `git fetch origin` confirmed `HEAD == origin/main == 9f1c2f1a` on a clean `main` (0/0 ahead/behind). Disk was 90% full (~5.0G free), so no `idf.py build` and no esp32sim.

Raw baseline probes:

```text
$ git log -1 --oneline
9f1c2f1a docs(r391): report, roadmap result and known simplifications

$ grep -n "__lumeScreen" examples/contacts_list/app.js examples/inbox_swipe/app.js | head
examples/contacts_list/app.js:16: *  ASCII-only copy; adapts to 466 round / 480 square via __lumeScreen.
examples/contacts_list/app.js:18:var __SW = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.w > 0) ? __lumeScreen.w : 480;
examples/contacts_list/app.js:19:var __SH = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.h > 0) ? __lumeScreen.h : 480;
examples/contacts_list/app.js:20:var __ROUND = (typeof __lumeScreen === 'object' && __lumeScreen && __lumeScreen.shape === 'round') ||
examples/inbox_swipe/app.js:18: *  ASCII-only copy; adapts to 466 round / 480 square via __lumeScreen.
examples/inbox_swipe/app.js:20:var __SW = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.h > 0) ? __lumeScreen.w : 480;
examples/inbox_swipe/app.js:21:var __SH = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.h > 0) ? __lumeScreen.h : 480;
examples/inbox_swipe/app.js:22:var __ROUND = (typeof __lumeScreen === 'object' && __lumeScreen && __lumeScreen.shape === 'round') ||

$ grep -n "e.dir === 1" examples/contacts_list/app.js examples/inbox_swipe/app.js examples/app_manager/app.js
examples/contacts_list/app.js:193:  if (e.dir === 1 || e.dir === 'right') goto(-1);
examples/inbox_swipe/app.js:217:  if (e.dir === 1 || e.dir === 'right') goto(-1);
examples/app_manager/app.js:175:  if (e.dir === 1 || e.dir === 'right') goto(-1);

$ grep -n "height: 72" examples/contacts_list/app.js examples/inbox_swipe/app.js
examples/contacts_list/app.js:170:      width: CW, height: 72, display: 'flex', flexDirection: 'row',
examples/contacts_list/app.js:177:      style: { width: BTN_W, height: 72, borderRadius: 12, background: 'surfaceAlt', fontSize: 20 }
examples/contacts_list/app.js:182:      style: { width: BTN_W, height: 72, borderRadius: 12, background: 'accent', fontSize: 20 }
examples/contacts_list/app.js:187:      style: { width: BTN_W, height: 72, borderRadius: 12, background: 'surfaceAlt', fontSize: 20 }
examples/inbox_swipe/app.js:190:      width: CW, height: 72, display: 'flex', flexDirection: 'row',
examples/inbox_swipe/app.js:197:      style: { width: BTN_W, height: 72, borderRadius: 12, background: 'surfaceAlt', fontSize: 20 }
examples/inbox_swipe/app.js:202:      style: { width: BTN_W, height: 72, borderRadius: 12, background: 'danger', fontSize: 20 }
examples/inbox_swipe/app.js:207:      style: { width: BTN_W, height: 72, borderRadius: 12, background: 'surfaceAlt', fontSize: 20 }

$ wc -l examples/contacts_list/app.js runtime/shell.js
  201 examples/contacts_list/app.js
 10127 runtime/shell.js
 10328 total

$ head -5 runtime/shell.js
/* Optional shell components. Import this file into an app bundle after the embedded prelude. */
(function () {
  var shell = lume.ui && lume.ui.shell || {};
  var cleanups = {};
  /* Shell-owned spacing extension: the embedded prelude remains unchanged. */

$ node tools/lume/lume.js check examples/contacts_list --no-emu 2>&1 | tail -3
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
```

The full pre-migration check reported `[PASS] bundle 4275 bytes (14 ms)`. All API shapes were confirmed against `examples/contacts_list/app.js` and the prelude before writing the component: `View`, `Text`, `Button`, `signal`, `effect`, `lume.gesture.on`, `lume.theme.set`, `lume.setAttr`, `lume.app.onBack`. No prelude or firmware call was invented.

## 2. Component API final signatures and degradation

`runtime/wrist.js` is ASCII-only, pure IIFE, no ESM syntax, mounted with `lume.ui = lume.ui || {}; lume.ui.wrist = wrist;`. Final signatures (also declared in `runtime/types/lume.d.ts`):

```text
lume.ui.wrist.geometry() -> { w, h, round, pad, contentW }
lume.ui.wrist.dotStart(index, count, maxDots = 9) -> number
lume.ui.wrist.dots({ parent?, count, index, maxDots = 9, size = 8, gap = 8,
                     activeColor = '#40D8B0', idleColor = '#1C3449' }) -> Node
lume.ui.wrist.pager({ onPrev?, onNext? }) -> { attach(root) }
lume.ui.wrist.thumbBar({ parent?, contentW?, gap = 12, buttons = [],
                         each: { title?, bg?, onPress? } }) -> Node
lume.ui.wrist.counter(index, count) -> string
```

Wrist semantics: `geometry` mirrors the r377-r389 adapter exactly (`pad = round ? round((w - w/SQRT2)/2) : 44`, round includes `shape === 'round'` and bare `466x466`, fallback 480). `dotStart` is the shared window clamp `clamp(index - floor(maxDots/2), 0, max(0, count - maxDots))`. `dots` renders only `min(maxDots, count)` dots, exactly one active, **no `onPress`** (r386 lesson: 8px dots are not touch targets). `pager` only maps `dir === 1 || dir === 'right'` to `onPrev`, everything else to `onNext`; wrap and state stay in app callbacks, and the gesture is not consumed. `thumbBar` uses `width = floor((contentW - gap*(n-1))/n)` (n=1 gives `contentW`), height 72, fontSize 20, borderRadius 12, and passes theme color names straight to the Button style. `counter` formats `'3 / 6'`.

`index` accepts a number or a signal-reader function everywhere; a bad value degrades to 0 rather than throwing.

| Condition | Degradation |
|---|---|
| no `__lumeScreen` / non-positive dimension | `w = h = 480`, square (`pad = 44`, `contentW = 392`) |
| `count <= 0` in `dots` | returns an empty 24px dot row, no dots, no throw |
| `count <= 0` in `dotStart` / `counter` | `0` / `'0 / 0'`, no throw |
| `index` out of range | `dotStart` clamps the window; `counter` clamps the displayed page to `count-1`; no active dot if no page matches |
| `maxDots`, `size`, `gap` invalid | fall back to 9, 8, 8 (`thumbBar` gap falls back to 12) |
| `buttons` missing/empty/non-array | returns an empty 72px row with width `contentW`, no Buttons, no throw |
| more than 3 buttons | first 3 only |
| button without `title` / `bg` / `onPress` | `''` / neutral `#1C3449` / no-op handler |
| `pager` without callbacks or root | no-op callbacks; `attach(null)` returns `null` |
| theme-less host with default colors | neutral hex fallbacks (`#40D8B0` / `#1C3449`) instead of unresolved theme tokens |

The neutral hex defaults matter: the prelude's default theme has an empty color table, so `'accent'` would throw on a theme-less host. Pilot app passes its own theme tokens explicitly, so its rendering is unchanged.

## 3. `examples/contacts_list` migration before/after

| Dimension | Before | After |
|---|---:|---:|
| source lines | 201 | 171 (-30) |
| bundle bytes (`lume check --no-emu`) | 4275 | 5769 |
| inline geometry block (`__SW/__SH/__ROUND/PAD/CW`) | present | removed; `lume.ui.wrist.geometry()` |
| dot window + `makeDot` factory | present | `lume.ui.wrist.dots()` |
| swipe listener | inline `lume.gesture.on` | `lume.ui.wrist.pager().attach(root)` |
| thumb zone row + 3 Buttons | present | `lume.ui.wrist.thumbBar()` |
| font tiers | `[20, 28, 44]` | `[20, 28, 44]` |
| literal padding | `0` / `PAD` | `0` / `PAD` |
| ASCII-only | yes | yes |
| `wearable-spec-audit` | `typeLevels=3`, `thinPads=[]` | `typeLevels=3`, `thinPads=[]` |

The bundle grows because esbuild inlines the whole IIFE module into the app (`wrist.js` is 148 lines) instead of the previous inline copies; the app source shrinks and the shared code becomes reusable. `PEOPLE`, `idx`, `lastCall`, `goto()` wrap, `call()`, the `globalThis.contactsList` export (including `dotStart`, now a thin wrapper over `wrist.dotStart`) and `lume.app.onBack` are preserved verbatim. The `lume.theme.set({...})` call stays in the app; the component never sets a theme. The app's `GROUP A-F  1/22` line intentionally stays hand-formatted (no spaces around `/`) because the existing harness asserts that string; `wrist.counter` is provided for future apps.

`tests/contacts_list.js` got only the mechanical adaptation used by `tests/apps.js`: prepend `runtime/wrist.js` to the vm source and strip the static import line. All 8 case names, assertion texts and the case count are unchanged; they all still pass.

## 4. Verification (raw output)

```text
$ node tests/wrist.js; echo "exit=$?"
PASS wrist geometry adapts to a 466 round panel with the inscribed safe square
PASS wrist geometry treats bare 466x466 as round for legacy compatibility
PASS wrist geometry uses a 44px square margin on a 480 panel
PASS wrist geometry falls back to 480x480 without __lumeScreen
PASS wrist dots renders one per page when count fits the window
PASS wrist dots at index 0 of 20 starts the window at 0 with nine dots
PASS wrist dots at index 19 of 20 clamps the window start to 11
PASS wrist dots accept a signal reader and the active dot follows it
PASS wrist dots are graphical only: no onPress, pressing one changes nothing
PASS wrist pager maps dir 1 and "right" to onPrev
PASS wrist pager maps -1, "left" and missing dir to onNext
PASS wrist pager degrades safely without callbacks or a root
PASS wrist thumbBar sizes three 72px buttons with default 12px gap
PASS wrist thumbBar with one button gives it the whole content width
PASS wrist thumbBar with no buttons returns an empty 72px row
PASS wrist thumbBar caps at three buttons and each onPress fires
PASS wrist counter formats a number or signal reader and degrades safely
ALL WRIST CASES PASSED (17)
exit=0

$ node tests/contacts_list.js; echo "exit=$?"
PASS contacts_list source is ASCII-only and the original 22-contact sample is preserved
PASS contacts_list first screen shows the name, phone, group and initial disc
PASS contacts_list hero card and thumb buttons fit the square safe area
PASS contacts_list page dots are graphical and track the cursor
PASS contacts_list swipe left/right pages and wraps at both ends
PASS contacts_list PREV / NEXT buttons page and CALL is actionable
PASS contacts_list 466 round geometry stays inside the inscribed safe square
PASS contacts_list BACK is swallowed by the app
ALL CONTACTS_LIST CASES PASSED (8)
exit=0

$ node tools/lume/lume.js check examples/contacts_list --no-emu
lume check examples/contacts_list

[PASS] bundle   5769 bytes (16 ms)
[PASS] composition 125 playground (39 round + 86 square), 0 problems
[PASS] contract 41 namespaces (114 JS, 282 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tests/wearable-spec-audit.js --check; echo "exit=$?"
Wearable-UI-SPEC audit: 125 apps
  primary CTA < 72px (G2 0.15D): 0 apps
  font-size levels > 3 (G1):      0 apps
  padding < 8px (G1/G2 grid):     0 apps
PASS wearable-spec-audit: 0 violations across 125 apps
exit=0

$ node tests/wearable-spec-audit.js --json 2>/dev/null | grep -A4 '"contacts_list"'
   "name": "contacts_list",
   "shape": "square",
   "typeLevels": 3,
   "fontSizes": [
    20,

$ npm test --prefix tools/lume 2>&1 | tail -6
# tests 121
# suites 0
# pass 121
# fail 0
# cancelled 0
# skipped 0

$ node tools/lume/lume.js contract 2>&1 | tail -2
contract: 0 problem(s) across 41 namespaces (114 JS, 282 d.ts, 0 warning(s))
props-drift (r382): 51 shell component(s) checked (27 forward whole props to helpers and are skipped), 0 with declared-unread props

$ python3 scripts/gen_api_docs.py --check; echo "exit=$?"
api.html is up to date with lume.d.ts (250 entries)
exit=0

$ python3 scripts/check_website.py 2>&1 | tail -5
API: 250 catalog entries, 250 type declarations, 41 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ python3 scripts/gen_examples_gallery.py --check
examples.html gallery up to date (125 cards)

$ node tools/playground/build.mjs >/dev/null && node tools/playground/build.mjs >/dev/null
$ git status --short --untracked-files=no
 M examples/contacts_list/app.js
 M runtime/types/lume.d.ts
 M tests/contacts_list.js
 M tools/lume/contract.js
 M tools/lume/contract.test.js
 M website/api.html
 M website/playground/apps/contacts_list.js
 M website/playground/sources.js
 M website/playground/sources/contacts_list.js

$ git diff --stat -- firmware/ sdkconfig* runtime/shell.js
(empty)

$ wc -l examples/contacts_list/app.js runtime/wrist.js
  171 examples/contacts_list/app.js
  148 runtime/wrist.js
  319 total

$ for f in tests/*.js; do node "$f" >/tmp/r392-$$.out 2>&1 || echo "FAIL $f"; done; echo DONE
DONE
```

The sweep was executed against a clean committed snapshot containing all r392 changes (the `r381_docs_freshness` / `r383_design_guard` harnesses deliberately fail on a dirty tracked tree, so a pre-commit run is not representative). Mechanical guard adaptations were required and are included: `tests/lib/r166_guard.js` allowlists `runtime/wrist.js` (count 125 -> 126), the independent allowlists in `tests/sd_files.js` / `tests/sd_gallery.js` / `tests/sntp_consumers.js` do the same, and `tests/r336_listview.js` prepends `wrist.js` for its end-to-end contacts_list boot check. No assertion about app behaviour was changed.

`tools/lume/contract.js` and `contract.test.js` were extended minimally so the optional module participates in the bidirectional JS/d.ts gate: `extractJsMembers` now optionally evaluates `runtime/wrist.js` in the same vm as `shell.js`, and synthetic unit fixtures pass `wristSrc: ''` so they stay hermetic. The real repository self-check still reports 0 problems/0 warnings.

## 5. Unverified items and follow-up migration list

Not run: `idf.py build`, esp32sim, and any on-device acceptance (disk 90%, ~5.0G free). 20/28/44px legibility, 72px thumb-button feel, dot visibility on the 466-round panel, and real swipe direction remain deferred to board bring-up. No screenshots were regenerated.

Known simplifications registered in `docs/KNOWN-SIMPLIFICATIONS.md`: the playground editor builds from esbuild stdin and cannot resolve relative imports, so `wrist.js` inherits the existing `shell.js` editor limitation (the bundled/CLI/deploy paths work); only one app migrated this round, the other wrist apps still carry inline copies.

Follow-up migration list (unchanged this round): `examples/contacts_card`, `examples/app_manager`, `examples/files`, `examples/inbox_swipe`, `examples/wordle`, `examples/wordring`. Each should replace its own geometry/dots/thumbBar/swipe block with `lume.ui.wrist.*` and keep its domain state, theme and special interactions (e.g. files' hold actions, inbox's two-stage ARCHIVE, wordle/wordring wheels) in the app.

Milestone checkboxes in `docs/roadmap.md` were not changed; M5 component library stays unchecked. Commits are local only (no push).
