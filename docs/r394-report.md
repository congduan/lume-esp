# r394 - Migrate the three special wrist apps onto `runtime/wrist.js` where it maps exactly

## 1. Background and baseline evidence

r392 introduced the optional, ASCII-only, pure-IIFE component library `runtime/wrist.js` (`lume.ui.wrist`); r393 migrated the four plain wrist apps. `docs/r393-report.md` section 6 listed the remaining debt: `files`, `wordle`, `wordring`. These three carry special interactions (hold actions, a letter wheel, a ring tap zone), so this round migrates **only the layers that map exactly** and leaves domain logic in each app.

Before editing, `git fetch origin` confirmed a clean `main` with `HEAD == origin/main == fe786399` (no rebase needed). Disk is ~90% full (~4.8G free), so this round deliberately does **not** run `idf.py build`, esp32sim, or screenshot generation. Acceptance is host harnesses plus `lume check --no-emu`.

```text
$ git fetch origin && echo "--- HEAD ---" && git rev-parse HEAD && echo "--- origin/main ---" && git rev-parse origin/main && echo "--- status ---" && git status --short --untracked-files=no && echo "--- branch ---" && git branch --show-current
--- HEAD ---
fe78639970a063a56ede7ece62b6b9d5ea622536
--- origin/main ---
fe78639970a063a56ede7ece62b6b9d5ea622536
--- status ---
--- branch ---
main
```

The brief's "assumptions may be wrong" check was done with actual greps before editing. They also proved three important API facts:
- every wrist app repeated the same five-line `__lumeScreen` geometry formula;
- `files` rendered nine dots with its own `makeDot` and bound three swipe/longpress gestures directly;
- `wordle` / `wordring` have **four** buttons and a tap-zone ring respectively, so no component maps to those rows.

```text
$ grep -n "__lumeScreen\|__SW\|PAD =\|CW =\|MAX_DOTS\|makeDot\|dotStart\|lume.gesture.on\|Button({\|BTN_W\|72" examples/files/app.js
16: *  466 round / 480 square via __lumeScreen.
18:var __SW = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.w > 0) ? __lumeScreen.w : 480;
19:var __SH = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.h > 0) ? __lumeScreen.h : 480;
20:var __ROUND = (typeof __lumeScreen === 'object' && __lumeScreen && __lumeScreen.shape === 'round') ||
21:  (__SW === 466 && __SH === 466);
22:var PAD = __ROUND ? Math.round((__SW - __SW / Math.SQRT2) / 2) : 44;
23:var CW = __SW - PAD * 2;
25:var MAX_DOTS = 9;                 /* sliding dot window like contacts_list */
29:var BTN_W = Math.floor((CW - 16) / 3);
322:function dotStart() {
323:  var maxStart = Math.max(0, pageCount() - MAX_DOTS);
327:function makeDot(i) {
331:      opacity: function () { return dotStart() + i < pageCount() ? 1 : 0; },
332:      background: function () { return dotStart() + i === page() ? 'accent' : 'surfaceAlt'; }
363:  /* graphical paging: sliding window of MAX_DOTS dots */
371:    for (var i = 0; i < MAX_DOTS; i++) dots.push(makeDot(i));
392:  /* thumb zone: three wide 72px actions; NEW = longpress OPEN */
395:      width: CW, height: 72, display: 'flex', flexDirection: 'row',
400:      var b = Button({
403:        style: { width: BTN_W, height: 72, borderRadius: 12, background: 'surfaceAlt', fontSize: 20 }
406:      lume.gesture.on(b, 'longpress', function () { gotoPage(-1); });
410:      var b = Button({
413:        style: { width: BTN_W, height: 72, borderRadius: 12, background: 'accent', fontSize: 20 }
416:      lume.gesture.on(b, 'longpress', function () { makeDir(); });
420:      var b = Button({
423:        style: { width: BTN_W, height: 72, borderRadius: 12, background: 'danger', fontSize: 20 }
426:      lume.gesture.on(b, 'longpress', function () { gotoPage(1); });
505:lume.gesture.on(root, 'swipe', function (e) {
531:  page: page, pageCount: pageCount, pageStart: pageStart, dotStart: dotStart,

$ grep -n "__lumeScreen\|__SW\|PAD =\|CW =\|GAME UI\|BTN_W\|Button({\|lume.gesture.on" examples/wordle/app.js
16: * is 0 or on the 8px grid; __lumeScreen adapts 466 round / 480 square.
20:var __SW = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.w > 0) ? __lumeScreen.w : 480;
21:var __SH = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.h > 0) ? __lumeScreen.h : 480;
22:var __ROUND = (typeof __lumeScreen === 'object' && __lumeScreen && __lumeScreen.shape === 'round') ||
23:  (__SW === 466 && __SH === 466);
24:var PAD = __ROUND ? Math.round((__SW - __SW / Math.SQRT2) / 2) : 44;
25:var CW = __SW - PAD * 2;
254:/* ------------------------------ GAME UI ------------------------------ */
272:var BTN_W = Math.floor((CW - 24) / 4);   /* four 72px thumbs, 8px gaps */
405:    Button({ title: 'PREV', onPress: function () { stepWheel(-1); },
408:      var b = Button({ title: 'ADD', onPress: addLetter,
410:      lume.gesture.on(b, 'longpress', backspace);
413:    Button({ title: 'BKSP', onPress: backspace,
416:      var b = Button({ title: 'ENTER', onPress: submit,
418:      lume.gesture.on(b, 'longpress', newRound);
426:lume.gesture.on(root, 'swipe', function (e) {
429:lume.gesture.on(card, 'tap', function (e) {

$ grep -n "__lumeScreen\|__SW\|PAD =\|CW =\|GAME UI\|BTN_W\|Button({\|lume.gesture.on" examples/wordring/app.js
5: * ASCII-only UI. Font tiers [20,28,44]; round and square use __lumeScreen.
7:var __SW = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.w > 0) ? __lumeScreen.w : 480;
8:var __SH = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.h > 0) ? __lumeScreen.h : 480;
9:var __ROUND = (typeof __lumeScreen === 'object' && __lumeScreen && __lumeScreen.shape === 'round') ||
10:  (__SW === 466 && __SH === 466);
11:var PAD = __ROUND ? Math.round((__SW - __SW / Math.SQRT2) / 2) : 44;
12:var CW = __SW - PAD * 2;
202:/* ------------------------------ GAME UI ------------------------------ */
208:var BTN_W = Math.floor((CW - 16) / 3);
284:  Button({ title:'<', onPress:function(){ rotate(-1); }, style:{ width:RING_W, height:72,
292:  Button({ title:'>', onPress:function(){ rotate(1); }, style:{ width:RING_W, height:72,
296:lume.gesture.on(ring, 'tap', function(e) {
312:    Button({ title:'DEL', onPress:backspace, style:{ width:BTN_W, height:72,
314:    Button({ title:'ENTER', onPress:submit, style:{ width:BTN_W, height:72,
316:    Button({ title:'NEW', onPress:newRound, style:{ width:BTN_W, height:72,

$ wc -l examples/files/app.js examples/wordle/app.js examples/wordring/app.js
  541 examples/files/app.js
  499 examples/wordle/app.js
  324 examples/wordring/app.js
 1364 total
```

API facts verified against `runtime/wrist.js` and the prelude before coding (no guessing):

- `wrist.geometry()` returns `{w,h,round,pad,contentW}` and reproduces the five-line adapter exactly.
- `wrist.dots({count,index,maxDots,activeColor,idleColor,size,gap,parent})` renders `min(maxDots,count)` non-clickable 8px dots with exactly one active. `count` is **snapshotted at construction**; it cannot follow a directory reload.
- `wrist.pager({onPrev,onNext}).attach(root)` maps `dir === 1 || 'right'` to `onPrev`; wrap and state stay in the app callbacks.
- `wrist.thumbBar({buttons,contentW,gap,parent})` accepts at most `buttons.slice(0,3)` and returns the **row View**, not the Buttons; each child is built with `Button({title,onPress,style:{width,height:72,...,background:b.bg ...}})` and exposes no handle. The prelude (`prelude.js:1526-1536`) requires a Button **id** for `lume.gesture.on`, and there is no query API for a View's children. Longpress can therefore not be bound to a thumbBar-created Button without changing `runtime/wrist.js`, which this round forbids.

## 2. Per-app before/after

All three apps now carry `import '../../runtime/wrist.js';` and a `var G = lume.ui.wrist.geometry();` with same-named aliases (`__SW/__SH/__ROUND/PAD/CW`), so no downstream formula, copy, theme token, font tier or node changed. The GAME UI marker and the logic/UI split are byte-identical in both games. Files' FS layer, 2x2 grid, preview and host handles are byte-identical.

| App | Migrated to `lume.ui.wrist` | Kept inline (reason) | Lines before -> after | `lume check --no-emu` bytes before -> after |
| --- | --- | --- | --- | --- |
| `files` | `geometry()`; `dots()`; `pager()` | 2x2 grid, preview, every FS function, three 72px buttons with longpress | 541 -> 544 | 8859 -> 10754 |
| `wordle` | `geometry()` only | dots (none exist); pager (swipe drives the letter wheel, not pages); thumbBar (4 buttons PREV/ADD/BKSP/ENTER exceed the 3-button cap); wheel, 4-button row and long-press ADD/BKSP + ENTER/NEW | 499 -> 504 | 12680 -> 14823 |
| `wordring` | `geometry()` only | thumbBar (the ring's middle third is a 44px letter `Text` in a 72px tap zone, not a `Button`; hit zones come from `lume.gesture.on(ring,'tap')`); dots/pager (none); ring rotation and DEL/ENTER/NEW row | 324 -> 332 | 12333 -> 14475 |

Why the three inline exceptions are deliberate:

- **`files` thumb row - not migrated.** All three buttons own a longpress: UP -> previous grid page, DEL -> next grid page, OPEN -> `makeDir()`. `thumbBar` returns only the row View and builds its Buttons internally, so there is no handle to bind `lume.gesture.on(b,'longpress',...)`. The brief's suggested fallback (thumbBar for UP/DEL, separate Button for OPEN) would have silently dropped UP/DEL hold paging, which `tests/files_dialog.js` asserts explicitly (`hold(s, buttonId(s,'DEL'))` / `hold(s,buttonId(s,'UP'))`). Per the "migrate less rather than force an abstraction" rule, the whole row stays inline with its unchanged `BTN_W = floor((CW-16)/3)` formula, height 72 and three longpresses. This is recorded as a component gap in `KNOWN-SIMPLIFICATIONS.md`; no component was extended.
- **`wordle` - geometry only.** There is no dot row. Its swipe listener turns the letter wheel (`stepWheel`), not pages, so `wrist.pager` does not apply. Its four 72px buttons cannot fit `thumbBar`'s `slice(0,3)` cap; ADD and ENTER also need longpress (backspace / new round), which thumbBar cannot expose. The 4-button row, wheel logic, dictionary, verdict, daily pick, KV and canvas are untouched.
- **`wordring` - geometry only.** The ring is three visual thirds, but the middle third is a `View` containing a 44px `Text`, not a `Button`; the left/right buttons plus the center tap zone are driven by one `lume.gesture.on(ring,'tap')` that computes which third was touched. `thumbBar` would turn that into three real Buttons and drop the `e.x < PAD + RING_W + 8` / `e.x >= PAD + CW - RING_W - 8` hit logic. There are no dots or pages. Short/duplicate/success verdicts, rotation wrap and KV streak/best stay untouched.

`files` dots note: because `entries` changes after boot (`loadDir`, `onResume`, host seed), `wrist.dots()`'s snapshotted `count` would freeze the row at its boot value. The app keeps the always-nine row by passing `count: MAX_DOTS` and feeds the component `index: function () { return page() - dotStart(); }`, i.e. the cursor already offset by its own exported window math. `wrist.dots()` renders the nine 8px indicators and keeps exactly one active at the correct window slot; `dotStart()` remains the app-owned exported clamp. Off-window dots now use the idle color instead of the old `opacity: 0` fade (visual-only, same as r393's normalization).

`lume check --no-emu` raw output:

```text
$ node tools/lume/lume.js check examples/files --no-emu 2>&1 | tail -3
[PASS] bundle   10754 bytes (16 ms)

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/wordle --no-emu 2>&1 | tail -3
[PASS] bundle   14823 bytes (14 ms)

RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/wordring --no-emu 2>&1 | tail -3
[PASS] bundle   14475 bytes (16 ms)

RESULT: PASS (7 steps, 0 failed; exit 0)
```

The per-app byte growth is esbuild inlining the whole side-effectful `runtime/wrist.js` IIFE, the same cost recorded in r392/r393.

## 3. Harness migration: old -> new assertion mapping

`grep -rn "examples/files"` / `grep -rn "examples/wordle"` / `grep -rn "examples/wordring"` over `tests/ tools/ website/` shows the only harness consumers are `tests/sd_files.js`, `tests/files_dialog.js`, `tests/list_virtualization.js`, `tests/wordle.js` and `tests/wordring.js`. `tests/sd_files.js` asserts only FS/SD source semantics and contained **no** `makeDot`/`MAX_DOTS`/`BTN_W`/`PAD` predicate, so it was left byte-identical (41/41 PASS). The other four were adapted; no case was deleted and no assertion was weakened.

| Harness | Old | New (why equivalent) |
| --- | --- | --- |
| `tests/files_dialog.js` | `!/^\s*import\b/m.test(source)` ("no module import") | import list must equal exactly `["'../../runtime/wrist.js'"]`, and `!/lume\.ui\.shell\./` is still asserted. The original intent (no shell dependency) is preserved and made stricter. |
| `tests/files_dialog.js` | live dot/button assertions only | added a case that asserts `import`, `geometry()`, `dots(`, `pager(`, the exact `BTN_W = floor((CW-16)/3)` formula and exactly three inline `longpress` bindings; the existing 9-dot, one-active, 72px and wrap assertions are untouched. |
| `tests/list_virtualization.js` | strip only a `runtime/shell.js` import | strip any static import and prepend `runtime/wrist.js` before the app (vm has no module resolution); the 1000-entry / `<60` new nodes budget is unchanged. |
| `tests/wordle.js` | `stripImport` stripped only `runtime/shell.js`; logic and live vm had no wrist source | generic import strip + prepend wrist to **both** halves. The logic half is split at `GAME UI` and geometry runs before that marker, so it needs `lume.ui.wrist` too; otherwise it throws `ReferenceError`. |
| `tests/wordle.js` | `typeof lume.ui === 'undefined'` ("zero shell import") | `typeof lume.ui.shell === 'undefined'` plus `typeof lume.ui.wrist === 'object'`: still proves no shell, and now proves the module loaded. |
| `tests/wordring.js` | logic vm fed raw pre-marker source; live vm fed raw source; `typeof lume.ui === 'undefined'` | same prepend/strip pattern; the no-shell assertion is split into "no shell / wrist present". Hard-coded node IDs and all gesture/press semantics are unchanged because prepending an IIFE creates no nodes. |

Raw output (all exit 0):

```text
$ for f in tests/sd_files.js tests/files_dialog.js tests/list_virtualization.js tests/wordle.js tests/wordring.js; do ...; done
tests/sd_files.js exit=0 PASS=41 tail=ALL SD FILES HARNESS CASES PASSED
tests/files_dialog.js exit=0 PASS=14 tail=ALL FILES CASES PASSED (14)
tests/list_virtualization.js exit=0 PASS=11 tail=PASS 10 list virtualization cases
tests/wordle.js exit=0 PASS=60 tail=ALL WORDLE HARNESS CASES PASSED
tests/wordring.js exit=0 PASS=19 tail=ALL tests/wordring.js PASSED
```

`tests/files_dialog.js` gained one case (13 -> 14); the other four case counts are unchanged. The load-bearing proof that the logic half needs the prepend is structural: removing it makes `lume.ui.wrist.geometry()` throw before the marker split, and the 60 wordle cases never boot.

## 4. Verification raw output

```text
$ node tests/wearable-spec-audit.js --check; echo "exit=$?"
Wearable-UI-SPEC audit: 125 apps
  primary CTA < 72px (G2 0.15D): 0 apps
  font-size levels > 3 (G1):      0 apps
  padding < 8px (G1/G2 grid):     0 apps
PASS wearable-spec-audit: 0 violations across 125 apps
exit=0

$ node tests/wearable-spec-audit.js --json | head -8
{
 "total": 125,
 "smallCta": 0,
 "manyType": 0,
 "thinPad": 0,
 "results": [
  {
   "name": "counter",

$ for f in tests/*.js; do node "$f" >/tmp/r394-$$.out 2>&1 || echo "FAIL $f"; done; echo DONE
DONE
```

The sweep was run on a clean committed snapshot. `tests/r383_design_guard.js` deliberately fails on a dirty tracked tree, so an earlier run before the playground-products commit printed `FAIL tests/r383_design_guard.js`; on the clean snapshot it passes and the sweep prints only `DONE` (0 FAIL). No `speedometer` / `music_player` flake appeared in the recorded run.

```text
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

$ node tools/playground/build.mjs >/dev/null && node tools/playground/build.mjs >/dev/null
$ git status --short --untracked-files=no
(empty)

$ git diff --stat -- firmware/ sdkconfig* runtime/wrist.js runtime/shell.js
(empty)

$ grep -rn "examples/files\|examples/wordle\|examples/wordring" tests/ tools/ website/ --include=*.js --include=*.mjs --include=*.json | head -30
tests/wordle.js:2: * r388 host harness for examples/wordle (wrist-native letter wheel).
tests/wordle.js:28:const source = read('examples/wordle/app.js');
tests/wordle.js:373:    filename: 'examples/wordle/app.js',
tests/wordring.js:2: * r389 host harness for examples/wordring (tap-only letter-ring word game).
tests/wordring.js:18:const source = fs.readFileSync('examples/wordring/app.js', 'utf8');
tests/wordring.js:262:  filename: 'examples/wordring/app.js', screen: { w: 466, h: 466 },
tests/list_virtualization.js:114:  const app = fs.readFileSync('examples/files/app.js', 'utf8')
tests/files_dialog.js:2: * r386 host harness for examples/files (wrist-native icon-grid redesign).
tests/files_dialog.js:26:const source = fs.readFileSync('examples/files/app.js', 'utf8');
tests/sd_files.js:1:// Host harness for the r127 examples/files SD-card slice. Standalone CommonJS:
tests/sd_files.js:23:const app = read('examples/files/app.js');
website/playground/sources/settings.js:119: *  examples/dashboard/app.js and examples/files/app.js. The on-screen
```

Playground descriptions in `website/playground/page.js` were checked and left unchanged: "Wrist icon-grid browser with swipe paging", "Five letters, six tries, wrist letter wheel" and "Wrist letter ring with large tap zones" describe the surviving UI, not removed implementation details. Two identical builds produced no diff; the app count stayed at 125.

## 5. Unverified items and deferred work

**Not run**: `idf.py build`, esp32sim, and any on-device acceptance (disk ~90%, ~4.8G free). 20/28/44px legibility, 72px thumb-button and ring tap feel, dot visibility on the 466-round panel, real swipe direction, SD/existence fallbacks and KV persistence stay deferred to board bring-up. No screenshots were regenerated; existing `.webp` thumbnails still show pre-migration visuals.

- `wrist.thumbBar` remains a three-button row with no longpress passthrough and no child-Button handles. `files` keeps its inline row for that reason; a future round may extend the component (with a new host assertion) if hold actions should be componentized. No component or type change was made here.
- `wrist.dots()` snapshots `count`; `files` compensates with a fixed nine-dot row plus an app-supplied offset index. The old off-window `opacity: 0` fade is gone; dots are now idle-colored. This is visual-only and matches r393's normalization.
- `wordle`'s four-button row and `wordring`'s tap-zone ring are intentionally not componentized; both are documented in `docs/KNOWN-SIMPLIFICATIONS.md`.
- Playground editor mode still cannot resolve the relative `import '../../runtime/wrist.js'` (inherited from the existing `shell.js` restriction); CLI create/dev/deploy, `lume check` and the committed playground products bundle it correctly.
- No firmware, `runtime/wrist.js`, `runtime/shell.js` or vendored source changed; zero-diff guard is empty.

## 6. Commit sequence and push state

Local commits, **nothing pushed**:

```text
$ git log --oneline origin/main..HEAD
9630c615 chore(r394): regenerate playground products for migrated apps
2653a474 test(r394): migrate files/wordle/wordring harnesses
f9d1dbe8 feat(r394): migrate wordle and wordring geometry onto runtime/wrist
58712ab7 feat(r394): migrate files onto runtime/wrist helpers
```

A separate playground-products commit was made before the docs commit so `tests/*.js` could be run on a fully clean tracked tree (`tests/r383_design_guard.js` and `tests/r381_docs_freshness.js` require that); the docs commit follows with the report, roadmap result and known-simplifications entry.
