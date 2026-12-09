# r395 - `wrist.buttonRow` component and the special button rows

## 1. Background and baseline

r392 introduced the optional pure-IIFE component library `runtime/wrist.js` (`lume.ui.wrist`); r393/r394 migrated six wrist apps onto it and left three special rows inline because `wrist.thumbBar` capped at three buttons, returned only the row `View`, and had no longpress passthrough. `docs/r394-report.md` section 5 named that debt precisely. This round adds `wrist.buttonRow(props)` (additive), rebuilds `thumbBar` as a thin cap-3 wrapper over it, and migrates the three remaining rows: `files` (UP/OPEN/DEL with holds), `wordle` (four buttons, two holds) and `wordring` (DEL/ENTER/NEW; the ring tap row stays inline).

Baseline confirmed before editing:

```text
$ git fetch origin && git log -1 --format='%H %s' && git status -sb | head -1
--- HEAD ---
75aaed3120c3e499b1bded28951bd69075d49939 docs(r394): report, roadmap result and known simplifications
--- origin/main ---
75aaed3120c3e499b1bded28951bd69075d49939
## main...origin/main
```

Disk ~90% used, so no `idf.py build`, no esp32sim and no screenshot generation ran. Acceptance is host harnesses plus `lume check --no-emu` plus the repo audits.

Brief assumptions were checked against the real files before editing:

```text
$ git show 75aaed31:runtime/wrist.js | grep -n 'thumbBar\|slice(0, 3)\|longpress'
104:  wrist.thumbBar = function (props) {
111:    var list = Array.isArray(p.buttons) ? p.buttons.slice(0, 3) : [];

$ git show 75aaed31:examples/files/app.js | grep -c "lume.gesture.on(b, 'longpress'"
3

$ for f in examples/files/app.js examples/wordle/app.js examples/wordring/app.js; do printf '%s: ' $f; git show 75aaed31:$f | grep -c 'BTN_W'; done
examples/files/app.js: 4
examples/wordle/app.js: 5
examples/wordring/app.js: 4
```

The brief's claim held: no longpress in the component, three inline hold bindings in `files`, and `BTN_W` declared in all three apps.

## 2. Component (runtime/wrist.js, runtime/types/lume.d.ts)

`wrist.buttonRow(props)` - `props`: `parent`, `contentW` (default `geometry().contentW`), `gap` (default 8), `height` (72), `radius` (12), `fontSize` (20), `cap` (4), `buttons` (array). Per button: `title`, `bg`, `color`, `width`, `onPress`, `onLongPress`.

- Width per button is `Math.max(1, Math.floor((contentW - gap*(n-1))/n))` unless a finite positive per-button `width` is given. Empty list yields an empty 72px row at `contentW`, never throws.
- `onLongPress` is wired with `lume.gesture.on(node, 'longpress', fn)` only when it is a function; a plain row registers zero longpress listeners (harness-asserted).
- Returns `{ row, buttons }`, so apps and harnesses can hold child handles.
- Tail past `cap` is silently dropped; non-string/falsey `title` degrades to `''`, non-function `onPress` to a no-op.
- Row layout is byte-identical to the migrated inline rows: `width: contentW, height, display:'flex', flexDirection:'row', justifyContent:'space-between', alignItems:'center', gap, padding: 0`.

`wrist.thumbBar` is now a thin wrapper: `buttonRow({ cap: 3, gap: <12 default>, buttons }).row`. It still returns the row node, keeps default `gap: 12` and the `#1C3449` fallback, and now passes per-button `onLongPress` through if present. All pre-existing `tests/wrist.js` `thumbBar` cases pass unchanged.

`runtime/types/lume.d.ts` declares `buttonRow` with the `{ row, buttons }` return type and widens `thumbBar` buttons with optional `onLongPress`.

## 3. App migrations

| App | Row migrated | Result | Lines | `lume check` bundle bytes |
|---|---|---|---|---|
| `files` | three 72px UP/OPEN/DEL, each with a hold (previous page / NEW dir / next page) | `buttonRow({ contentW: CW, gap: 8 })`, holds moved into `onLongPress`; `BTN_W` deleted | 544 -> 517 | 10754 -> 10800 |
| `wordle` | four 72px PREV/ADD/BKSP/ENTER, ADD/ENTER with holds | `buttonRow({ cap: 4, gap: 8, contentW: CW })`, widths still `floor((CW-24)/4)` = 76 | 504 -> 490 | 14823 -> 14855 |
| `wordring` | three 72px DEL/ENTER/NEW | `buttonRow({ contentW: CW, gap: 8 })`; the `<` / `>` ring tap row stays inline (`RING_W` zones, one `lume.gesture.on(ring,'tap')` hit test); unused `BTN_W` deleted, `RING_W` kept | 332 -> 327 | 14475 -> 14668 |

Tap semantics are verbatim: `files` UP->`goUp` / hold->`gotoPage(-1)`, OPEN->`openSelected` / hold->`makeDir()`, DEL->`removeSelected` / hold->`gotoPage(1)`; `wordle` longpress ADD->`backspace`, ENTER->`newRound`; `wordring` DEL->`backspace`, ENTER->`submit`, NEW->`newRound`. Domain logic, copy, theme, KPIs and font tiers are untouched; all three apps stay ASCII-only with `typeLevels=3`, `fontSizes=[20,28,44]`, `minPad=0`, `thinPads=[]`.

Bundle cost: esbuild still inlines the whole side-effectful IIFE, and the IIFE grew by the `buttonRow` implementation, so bytes rise slightly (46 / 32 / 193 B) even as app source shrinks by 27 / 14 / 5 lines. Tree-shaking stays out of scope.

## 4. Harness migration (no assertion deleted or relaxed)

- `tests/wrist.js` 17 -> 22 cases: 1..4-button default-formula widths read from node attributes, per-button `width` override, `cap: 4` tail clamp, empty list, `buttons.length` matches rendered children, longpress registered exactly once when supplied and zero times when omitted, and non-function `onPress`/`title` degradation.
- `tests/files_dialog.js`: the old case asserted `BTN_W` in source and three inline `lume.gesture.on(b, 'longpress'` bindings; it now asserts `buttonRow` is used, three `onLongPress:` entries remain, and the three rendered thumbs are `floor((CW-16)/3)` wide by 72 high. Every other assertion is verbatim (14 cases).
- `tests/wordle.js`: `BTN_W` source assertion replaced by `cap: 4` + the four titles + widths/heights read back from the rendered nodes (76 x 72); the `GEOM` mutation now flips `cap: 4` to `cap: 3`. 60 PASS.
- `tests/wordring.js`: the boot case's `ui.ctx.BTN_W == 104` became a read-back of ids 40/41/42 (104 x 72) plus a `buttonRow` source check. Other cases unchanged.

```text
$ node tests/wrist.js | tail -3
PASS wrist buttonRow registers a longpress only when one is supplied
PASS wrist buttonRow degrades on empty input and non-function handlers
PASS wrist counter formats a number or signal reader and degrades safely
ALL WRIST CASES PASSED (22)

$ node tests/files_dialog.js | tail -2
PASS files BACK closes preview or goes up, and is swallowed at root
ALL FILES CASES PASSED (14)

$ node tests/wordle.js | tail -2
PASS wordle mutation: HUD drops the DAY #N label -> FAIL as expected
ALL WORDLE HARNESS CASES PASSED

$ node tests/wordring.js | tail -2
PASS wordring ~60 s smoke (taps=120, submits=39, restarts=14, paints=187)
ALL tests/wordring.js PASSED

$ node tests/sd_files.js | tail -2
PASS sd_files mutation: drop image_gallery from playground manifest -> FAIL as expected
ALL SD FILES HARNESS CASES PASSED
```

## 5. Raw verification output

```text
$ node tools/lume/lume.js check examples/files --no-emu | tail -3
[PASS] bundle   10800 bytes (20 ms)
[SKIP] alloc    --no-emu
RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/wordle --no-emu | tail -3
[PASS] bundle   14855 bytes (17 ms)
[SKIP] alloc    --no-emu
RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/wordring --no-emu | tail -3
[PASS] bundle   14668 bytes (16 ms)
[SKIP] alloc    --no-emu
RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tests/wearable-spec-audit.js --check | tail -2
PASS wearable-spec-audit: 0 violations across 125 apps
exit=0

$ node tests/wearable-spec-audit.js --json  (per-app rows)
files    shape=round  typeLevels=3 fontSizes=[20, 28, 44] minPad=0 thinPads=[]
wordle   shape=square typeLevels=3 fontSizes=[20, 28, 44] minPad=0 thinPads=[]
wordring shape=round  typeLevels=3 fontSizes=[20, 28, 44] minPad=0 thinPads=[]

$ node tests/design_token_audit.js --check | tail -2
PASS design-token-audit --check: 0 unaccepted violations across 125 apps (accepted=129)
     exemption baseline: matches committed baseline (7 rule(s))

$ npm test --prefix tools/lume | tail -6
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 20898.111135

$ node tools/lume/lume.js contract | tail -2
contract: 0 problem(s) across 41 namespaces (115 JS, 283 d.ts, 0 warning(s))
props-drift (r382): 51 shell component(s) checked (27 forward whole props to helpers and are skipped), 0 with declared-unread props

$ python3 scripts/gen_api_docs.py && python3 scripts/gen_api_docs.py --check
wrote website/api.html: 251 API rows, 9 global helpers
api.html is up to date with lume.d.ts (251 entries)

$ python3 scripts/check_website.py | tail -2
API duplicates: none
API signatures not found in lume.d.ts: none

$ node tools/playground/build.mjs (twice)
PASS bundle contacts_card 5043 bytes
PASS esbuild-wasm assets and 125 editable sources
PASS prelude 102632 bytes; 125 apps
(identical second run; composition 125 playground = 39 round + 86 square, 0 problems)

$ for f in tests/*.js; do node "$f" || echo FAIL $f; done   # post-commit clean tree
SWEEP files=208 fails=0

$ git diff --stat -- firmware/ sdkconfig* runtime/shell.js
(empty)
```

Contract note: the first `lume check` run failed the `contract` step with `MISSING_DECLARATION lume.ui.wrist.buttonRow` before `runtime/types/lume.d.ts` was updated; after the declaration landed all three apps pass.

## 6. Deviation from the brief and hand-off note

- The engine hit the hy4free 429 window at dispatch time (`429 ... reset 2026-12-10 22:05:06 +0800`, `engine_exit=0`) but still wrote the component, app migrations, harness updates and playground products between 02:03 and 02:08; it did **not** touch `runtime/types/lume.d.ts`, `docs/` or `tests/wordring.js`. The controller completed those three pieces, removed the now-unused `BTN_W` in `wordring`, ran every gate and committed.
- `tests/wordring.js` needed the boot-case read-back described above (the removed `BTN_W` constant was the only thing still asserting it); no case was dropped.
- `wordle`'s `BTN_W` was already gone from source before this round (r394 deleted it); only the source assertion in `tests/wordle.js` referenced it.
- Commits are local and split (feat / test / chore / docs); nothing is pushed by the working session.

## 7. Unverified / deferred

- No board acceptance: 20/28/44px legibility, 72px thumb touch feel, hold-vs-tap arbitration and the exact three-up fit on the 466-round panel remain unverified. No `idf.py build`, esp32sim or screenshot regeneration ran (disk ~90%).
- `wordle` 76px four-up buttons and `files`/`wordring` 104px three-up buttons keep their pre-r395 arithmetic, but real press targets on glass are deferred.
- Playground editor mode still cannot resolve `import '../../runtime/wrist.js'` (inherited from the `runtime/shell.js` restriction); CLI, `lume check` and committed products bundle it correctly.
- `files.webp` / `wordle.webp` / `wordring.webp` thumbnails are unchanged (they predate the r392-r395 component migration).
