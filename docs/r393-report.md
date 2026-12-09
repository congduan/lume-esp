# r393 - Migrate `contacts_card` / `app_manager` / `inbox_swipe` to `runtime/wrist.js` (second M5 component-library slice)

## 1. Background and verified baseline

r392 introduced the optional, ASCII-only, pure-IIFE component library `runtime/wrist.js` (`lume.ui.wrist`) and migrated only `examples/contacts_list` as a pilot. This round migrates the three remaining *plain* wrist apps; the four apps with special interactions (`files`, `wordle`, `wordring`, and the already-migrated `contacts_list` is not special) stay as listed in §6.

Before editing, `git fetch origin` confirmed a clean `main` with `HEAD == origin/main == 345284ec0ee6da0852d6d9ec3459c5d935e5340e` (no rebase needed). Disk is ~90% full (~5.0G free), so this round deliberately does **not** run `idf.py build`, esp32sim, or screenshot generation.

The brief's "assumptions may be wrong" check was done with actual greps before editing:

```text
$ grep -nE '__lumeScreen|PAD|CW|dot|dir|swipe|72|gap|12|theme|COLOR|CALL|NEXT|hint' examples/contacts_card/app.js
5: *  time, readable at a glance, with large thumb-zone actions and swipe paging.
9: *   - "3 / 6" page dots below.
10: *   - Bottom thumb zone: two 72px-tall buttons CALL / NEXT.
14:var __SW = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.w > 0) ? __lumeScreen.w : 480;
15:var __SH = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.h > 0) ? __lumeScreen.h : 480;
16:var __ROUND = (typeof __lumeScreen === 'object' && __lumeScreen && __lumeScreen.shape === 'round') ||
19:var PAD = __ROUND ? Math.round((__SW - __SW / Math.SQRT2) / 2) : 44;
20:var CW = __SW - PAD * 2;   // content width
61:      width: CW, height: 20, display: 'flex', flexDirection: 'row',
64:  }, PEOPLE.map(function (p, i) {
68:        background: function () { return idx() === i ? '#40D8B0' : '#1C3449'; }
111:      width: CW, height: 72, display: 'flex', flexDirection: 'row',
112:      justifyContent: 'space-between', alignItems: 'center', gap: 12, padding: 0
118:      style: { width: (CW - 12) / 2, height: 72, borderRadius: 12, background: 'accent', fontSize: 20 }
123:      style: { width: (CW - 12) / 2, height: 72, borderRadius: 12, background: 'surfaceAlt', fontSize: 20 }
128:lume.gesture.on(root, 'swipe', function (e) {
129:  if (e.dir === 1 || e.dir === 'right') goto(-1);

$ grep -nE '__lumeScreen|PAD|CW|dot|dir|swipe|72|gap|12|HOME|UNINSTALL|NEXT|INSTALL|danger' examples/app_manager/app.js
16:var __SW = ... __lumeScreen ...
18:var __ROUND = ...
21:var PAD = __ROUND ? Math.round((__SW - __SW / Math.SQRT2) / 2) : 44;
22:var CW = __SW - PAD * 2;   // content width
24:var BTN_W = Math.floor((CW - 16) / 3);
29:    text: '#F2F7FB', textDim: '#9EB3C6', accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
70:    status.set('tap UNINSTALL again to remove ' + id);
83:      width: CW, height: 48, display: 'flex', flexDirection: 'row',
87:    var dots = [];
89:      dots.push(View({
92:          opacity: function () { return i < rows().length ? 1 : 0; },
93:          background: function () { return idx() === i ? 'accent' : 'surfaceAlt'; }
146:      width: CW, height: 72, display: 'flex', flexDirection: 'row',
147:      justifyContent: 'space-between', alignItems: 'center', gap: 8, padding: 0
153:      style: { width: BTN_W, height: 72, borderRadius: 12, background: 'surfaceAlt', fontSize: 20 }
157:        return pendingRemove() === cur().id ? 'SURE' : 'UNINSTALL';
162:        background: function () { return pendingRemove() === cur().id ? 'danger' : 'accent'; }
169:      style: { width: BTN_W, height: 72, borderRadius: 12, background: 'surfaceAlt', fontSize: 20 }
174:lume.gesture.on(root, 'swipe', function (e) {
175:  if (e.dir === 1 || e.dir === 'right') goto(-1);

$ grep -nE '__lumeScreen|PAD|CW|dot|dir|swipe|72|gap|12|ARCHIVE|empty|danger|wrap' examples/inbox_swipe/app.js
20:var __SW = ... __lumeScreen ...
24:var PAD = __ROUND ? Math.round((__SW - __SW / Math.SQRT2) / 2) : 44;
25:var CW = __SW - PAD * 2;
27:var BTN_W = Math.floor((CW - 16) / 3);
28:var MAX_DOTS = 9;
34:    text: '#E6EDF3', textDim: '#9EB3C6', accent: '#2F81F7', danger: '#B4232F'
77:function dotStart() {
84:  var pos = n ? (idx() + 1) + ' / ' + n + '  ARCHIVED=' + archivedCount()
110:  status.set('press ARCHIVE again to archive ' + msg.title);
118:      opacity: function () { return dotStart() + i < items().length ? 1 : 0; },
119:      background: function () { return dotStart() + i === idx() ? 'accent' : 'surfaceAlt'; }
126:  text: 'Inbox empty',
144:      width: CW, height: 24, display: 'flex', flexDirection: 'row',
190:      width: CW, height: 72, display: 'flex', flexDirection: 'row',
197:      style: { width: BTN_W, height: 72, borderRadius: 12, background: 'surfaceAlt', fontSize: 20 }
202:      style: { width: BTN_W, height: 72, borderRadius: 12, background: 'danger', fontSize: 20 }
208:      style: { width: BTN_W, height: 72, borderRadius: 12, background: 'surfaceAlt', fontSize: 20 }
216:lume.gesture.on(root, 'swipe', function (e) {
217:  if (e.dir === 1 || e.dir === 'right') goto(-1);
```

The greps also confirmed the non-generic logic that had to survive: app_manager's two-stage `UNINSTALL` / `SURE` with reactive `danger` background (lines 157/162) and inbox's `dotStart()` window, auto-advancing archive with wrap, and `Inbox empty` state (lines 77/110/126). Nothing was assumed away.

Pre-migration `lume check --no-emu` bundle bytes and audit metrics (captured before any edit):

```text
$ for app in contacts_card app_manager inbox_swipe; do node tools/lume/lume.js check examples/$app --no-emu ...; done
=== contacts_card ===
[PASS] bundle   2826 bytes (17 ms)
RESULT: PASS (7 steps, 0 failed; exit 0)
=== app_manager ===
[PASS] bundle   3464 bytes (18 ms)
RESULT: PASS (7 steps, 0 failed; exit 0)
=== inbox_swipe ===
[PASS] bundle   3987 bytes (14 ms)
RESULT: PASS (7 steps, 0 failed; exit 0)

$ node -e "... wearable-spec-audit --json ..."
contacts_card {"typeLevels":3,"thinPads":[],"fontSizes":[20,28,44]}
app_manager {"typeLevels":3,"thinPads":[],"fontSizes":[20,28,44]}
inbox_swipe {"typeLevels":2,"thinPads":[],"fontSizes":[20,28]}
```

## 2. API evidence: no `runtime/wrist.js` implementation change needed

Every needed capability was verified against the existing implementation and the prelude before editing:

- **Geometry**: `wrist.geometry()` reproduces `__SW/__SH/__ROUND/PAD/CW` exactly (`pad = round ? round((w - w/SQRT2)/2) : 44`, `round` includes bare 466x466).
- **Dots**: `wrist.dots({ count, index, maxDots: 9, activeColor, idleColor })` reproduces the <=9 window and `dotStart = clamp(index - floor(9/2), 0, max(0, count-9))`, which is identical to inbox's old `Math.min(idx() - 4, maxStart)`. Dots stay non-clickable; the active color is tokenized.
- **Pager**: `wrist.pager().attach(root)` maps `dir === 1 || 'right'` to `onPrev` and everything else to `onNext`; wrap/`lastCall` state stays in app callbacks.
- **Thumb bar widths**: `thumbBar` computes `floor((contentW - gap*(n-1))/n)`. For contacts_card `n=2, gap=12` this equals the old `(CW-12)/2` (392 -> 190, 330 -> 159); for app_manager/inbox `n=3, gap=8` it equals the old `BTN_W = floor((CW-16)/3)` (392 -> 125, 330 -> 104). No extension for unequal widths.
- **Reactive danger styling**: `thumbBar` passes `b.bg` straight into `style.background`, and the prelude (`prelude.js:1321-1328`) binds function backgrounds and function titles through owned effects. **Empirically proven**, not assumed: app_manager's `bg: function () { return pendingRemove() === cur().id ? 'danger' : 'accent'; }` still paints accent before arming and danger after (new assertion in `tests/app_manager.js`), and `tests/wrist.js` gained a dedicated 18th case covering function `title`/`bg`.

Because apps now legitimately pass getter functions, `runtime/types/lume.d.ts` widened `thumbBar`'s `title`/`bg` to `string | (() => string)` (backward compatible; no namespace/member added). `website/api.html` was regenerated. `runtime/wrist.js` itself is byte-for-byte unchanged from r392.

## 3. Files and migration outcome

| App | Source lines before -> after | Bundle bytes before -> after | What changed |
|---|---:|---:|---|
| `examples/contacts_card/app.js` | 135 -> 122 | 2826 -> 4531 | geometry/dots/swipe/2-button bar replaced; `page(d)` helper keeps `goto(d); lastCall.set('')` for both NEXT and swipe |
| `examples/app_manager/app.js` | 183 -> 157 | 3464 -> 5001 | geometry/dots/swipe/3-button bar replaced; `rows`/`idx`/`pendingRemove`/`status`, `rebuild`/`cur`/`goto`/`askRemove`, HOME/UNINSTALL-SURE/NEXT and the two-stage caption/theme/44px disc/28+20px text kept |
| `examples/inbox_swipe/app.js` | 227 -> 199 | 3987 -> 5475 | geometry/dots/swipe/3-button bar replaced; `DEFAULT_MESSAGES`, `__INBOX_INITIAL` seed, signal array + `idx`, two-stage ARCHIVE with auto-advance/wrap, `Inbox empty`, one-line dots truncation and danger ARCHIVE kept |

All three apps are ASCII-only; hero layouts and font tiers (`[20,28,44]` for contacts_card/app_manager, `[20,28]` for inbox) and every other literal are unchanged. `wearable-spec-audit --json` after migration reports exactly the same `typeLevels` / `fontSizes` / `thinPads=[]` as the baseline (§4).

**Why bundles grow**: esbuild statically inlines the whole side-effectful `runtime/wrist.js` IIFE (~1.7 KB of minified output) into each app bundle instead of the previous per-app inline copies. App source shrinks by 13/26/28 lines and the shared code is now one maintainable module, but tree-shaking a top-level IIFE is out of scope; the byte cost is paid once per app, as in r392's pilot.

Harness changes are mechanical: `tests/app_manager.js` and `tests/inbox_swipe.js` now read `runtime/wrist.js`, prepend it in the vm, and strip the app's static import (same pattern as `tests/contacts_list.js`). **All pre-existing assertions and case names are retained unchanged**; the only assertion additions are (a) the accent/danger getter check in app_manager's existing "first tap only arms" case and (b) the new `tests/wrist.js` function-getter case. No assertion was deleted or weakened.

Generated artifacts (`website/api.html`, `website/playground/apps/<app>.js`, `website/playground/sources/<app>.js`, `website/playground/sources.js`) were rebuilt by `node tools/playground/build.mjs`; app count stays 125. `website/examples.html` / `page.js` needed no copy change because the migration does not change appearance or behaviour.

## 4. Verification (raw output)

```text
$ node tests/wrist.js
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
PASS wrist thumbBar binds function title/bg getters for reactive danger styling
PASS wrist counter formats a number or signal reader and degrades safely
ALL WRIST CASES PASSED (18)

$ node tests/app_manager.js
PASS app_manager rows mirror lume.apps.entries() with a live count
PASS app_manager swipe pages between installed apps and wraps
PASS app_manager NEXT button pages without a swipe
PASS app_manager first tap only arms the confirmation, nothing is removed
PASS app_manager second tap removes, clears the arm and rebuilds the list
PASS app_manager a failed remove is reported and the row stays
PASS app_manager HOME button and BACK both route to the shell
ALL APP_MANAGER CASES PASSED (7)

$ node tests/inbox_swipe.js
PASS initial render: 8 messages, idx=0, title/summary/position correct and data verbatim
PASS swipe left advances, swipe right goes back, and both ends wrap
PASS PREV / NEXT buttons page and wrap
PASS ARCHIVE is two-stage, removes current item, preserves order and auto-advances
PASS ARCHIVE on the last item wraps to first; archiving all shows Inbox empty
PASS dot window scrolls with idx (>9 messages), active dot stays unique
PASS __INBOX_INITIAL seed override replaces the 8 default messages
PASS 466 round geometry keeps the card, dots and 72px buttons in the safe square; BACK swallowed
PASS 8 inbox_swipe cases

$ node tests/contacts_list.js
PASS contacts_list source is ASCII-only and the original 22-contact sample is preserved
PASS contacts_list first screen shows the name, phone, group and initial disc
PASS contacts_list hero card and thumb buttons fit the square safe area
PASS contacts_list page dots are graphical and track the cursor
PASS contacts_list swipe left/right pages and wraps at both ends
PASS contacts_list PREV / NEXT buttons page and CALL is actionable
PASS contacts_list 466 round geometry stays inside the inscribed safe square
PASS contacts_list BACK is swallowed by the app
ALL CONTACTS_LIST CASES PASSED (8)

$ node tools/lume/lume.js check examples/contacts_card --no-emu
lume check examples/contacts_card

[PASS] bundle   4531 bytes (19 ms)
[PASS] composition 125 playground (39 round + 86 square), 0 problems
[PASS] contract 41 namespaces (114 JS, 282 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/app_manager --no-emu
lume check examples/app_manager

[PASS] bundle   5001 bytes (18 ms)
[PASS] composition 125 playground (39 round + 86 square), 0 problems
[PASS] contract 41 namespaces (114 JS, 282 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/inbox_swipe --no-emu
lume check examples/inbox_swipe

[PASS] bundle   5475 bytes (16 ms)
[PASS] composition 125 playground (39 round + 86 square), 0 problems
[PASS] contract 41 namespaces (114 JS, 282 d.ts), 0 problems
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tests/wearable-spec-audit.js --json | tail -20
  {
   "name": "mobile_motion",
   "shape": "square",
   "typeLevels": 3,
   "fontSizes": [
    13,
    14,
    16
   ],
   "radii": [
    0,
    10,
    12,
    999
   ],
   "minPad": null,
   "thinPads": []
  }
 ]
}

$ node -e "... focused fields from wearable-spec-audit --json ..."
contacts_card {"typeLevels":3,"thinPads":[],"fontSizes":[20,28,44]}
app_manager {"typeLevels":3,"thinPads":[],"fontSizes":[20,28,44]}
inbox_swipe {"typeLevels":2,"thinPads":[],"fontSizes":[20,28]}

$ node tests/wearable-spec-audit.js --check; echo "exit=$?"
Wearable-UI-SPEC audit: 125 apps
  primary CTA < 72px (G2 0.15D): 0 apps
  font-size levels > 3 (G1):      0 apps
  padding < 8px (G1/G2 grid):     0 apps

worst primary-CTA offenders (first 20):

font-level >3 (first 20):

padding <8px (0 < pad < 8, first 20):

PASS wearable-spec-audit: 0 violations across 125 apps
exit=0

$ for f in tests/*.js; do node "$f" >/tmp/r393-$$.out 2>&1 || echo "FAIL $f"; done; echo SWEEP_DONE
SWEEP_DONE

$ npm test --prefix tools/lume 2>&1 | tail -9
1..121
# tests 121
# suites 0
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 22073.122189

$ node tools/lume/lume.js contract 2>&1 | tail -3
contract: 0 problem(s) across 41 namespaces (114 JS, 282 d.ts, 0 warning(s))
props-drift (r382): 51 shell component(s) checked (27 forward whole props to helpers and are skipped), 0 with declared-unread props

$ node tools/playground/stale-check.mjs 2>&1 | tail -2
unlisted (info): launcher, net_check, nettest_open, typewriter_min
125 ok, 0 stale, 0 missing, 0 orphan

$ python3 scripts/gen_api_docs.py --check; python3 scripts/check_website.py 2>&1 | tail -3
api.html is up to date with lume.d.ts (250 entries)
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ python3 scripts/gen_examples_gallery.py --check
examples.html gallery up to date (125 cards)

$ node tools/playground/build.mjs (twice, then a third hash-checked run)
build1 exit=0
build2 exit=0
diff hash before=b72ba372d3d45515fcdcd5a19d6c8a7118ae14a9d5dde9aa7437ca4094c55126
diff hash after =b72ba372d3d45515fcdcd5a19d6c8a7118ae14a9d5dde9aa7437ca4094c55126
IDEMPOTENT_OK

$ git diff --stat -- firmware/ sdkconfig* runtime/shell.js
(empty)

$ git status --short --untracked-files=no
(empty)

$ git log --oneline origin/main..HEAD
8bf89609 test(r393): adapt wrist harnesses, widen thumbBar getter types, rebuild playground
467177d7 feat(r393): migrate inbox_swipe to runtime/wrist.js components
bbb1f2d6 feat(r393): migrate app_manager to runtime/wrist.js components
800e1a1d feat(r393): migrate contacts_card to runtime/wrist.js components
```

The full `tests/*.js` sweep was run on a clean committed snapshot (after the harness/artifacts commit), because `r381_docs_freshness` / `r383_design_guard` deliberately fail on a dirty tracked tree. All harnesses passed with no `FAIL` lines. A later bonus re-run after the docs commit printed one transient `FAIL tests/music_player.js`; that harness passes standalone (14/14 PASS lines, exit 0), passes 20/20 consecutive standalone reruns, and the immediately following full sweep printed `SWEEP_DONE` with no failures. `tests/music_player.js` and its dependencies are untouched by r393, so this is recorded as a host flake rather than a regression.

## 5. Commit split

The brief suggested four commits; the actual split is five (plus one small docs addendum recorded after the `git log` snapshot above) because the report itself must contain the post-commit sweep and `git log` output: A `800e1a1d` contacts_card, B `bbb1f2d6` app_manager, C `467177d7` inbox_swipe, D `8bf89609` harness/type/artifact adaptations, E `docs(r393)` report + roadmap + known-simplifications. All commits are local; **nothing was pushed**. No firmware, vendored source, or `runtime/shell.js` was touched.

## 6. Unverified items and deferred migration list

**Not run**: `idf.py build`, esp32sim, and any on-device acceptance (disk ~90%, ~5.0G free). 20/28/44px legibility, 72px thumb-button feel, dot visibility on the 466-round panel, real swipe direction, app switching/uninstall on LittleFS, and actual ARCHIVE feedback stay deferred to board bring-up. No screenshots were regenerated; existing `.webp` thumbnails still show the pre-redesign UIs.

Component-normalization notes (behavioural assertions still pass, but worth recording):
- `wrist.dots()` normalizes the dot row to 24px: contacts_card's old 20px and app_manager's old 48px rows are now 24px. The dots remain non-clickable indicators; vertical centering inside `justifyContent: 'space-between'` shifts only the reserved indicator space.
- `wrist.dots()` renders `min(maxDots, count)` dots with idle coloring for off-window slots; inbox's old off-window `opacity: 0` fade is gone, and app_manager's old `opacity: 0` for dots beyond the current row count is gone (its boot-time `Math.max(1, rows().length)` dot count is unchanged). Neither is asserted by the host harnesses; both are visual-only differences on the indicator row.
- contacts_card's swipe handler previously cleared `lastCall` unconditionally; the `page(d)` helper preserves that for both swipe directions and the NEXT button.

Still carrying inline wrist scaffolding (migration debt for r394; do **not** force their special interactions into the component):
- `examples/files` - 2x2 icon grid, hold UP/DEL paging, hold-OPEN mkdir, two-stage DEL confirmation.
- `examples/wordle` - 44px letter wheel, long-press ADD/BKSP and ENTER/NEW, 5x6 verdict grid.
- `examples/wordring` - 72px ring tap zones, short/duplicate/success verdicts, KV streak/best.
Every one must keep hold actions, wheels, tap rings and other domain logic in the app while replacing only geometry/dots/thumbBar/swipe with `lume.ui.wrist.*`.

r394 note (added later; the historical r393 conclusion above is unchanged): r394 migrated geometry in all three apps, plus `files`' dots and swipe pager. The `files` thumb row, `wordle`'s four buttons and `wordring`'s tap ring stayed inline with written reasons (longpress passthrough gap, 3-button cap, and a non-Button center tap zone). See `docs/r394-report.md` and `docs/KNOWN-SIMPLIFICATIONS.md`.

Playground editor limitation (carried from r392): editor mode builds from esbuild stdin and cannot resolve relative imports, so wrist-importing apps inherit the existing `shell.js` editor restriction. CLI create/dev/deploy, `lume check` and prebuilt playground artifacts bundle the module correctly.

Milestone checkboxes in `docs/roadmap.md` were not changed; M5 component-library work is still unverified on hardware.
