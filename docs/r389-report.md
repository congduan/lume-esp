# r389 — `wordring` wrist-native tap ring redesign

## §1 Background and verified baseline

`docs/r384-paradigm-disposition.md` marked wordring REDESIGN / P1. Before editing, `git fetch origin` returned `HEAD == origin/main == 26a04396aea74d5061a56e123d8e9854094e7328` on a clean `main` tree. The old app had a 480x430 canvas, r227 `__A_*` scaling wrappers, 13/14px UI labels, a 5x7 pixel alphabet ring, and three 48px actions. The full 743-word list, random picker, two-pass `wrJudge`, wrap/confirm/backspace/submit functions, six-attempt lock, and `wr.streak` / `wr.best` keys were read before editing and preserved verbatim. No RTC or guess dictionary was added.

Required sample probes (raw excerpts):

```text
$ grep -n "__lumeScreen\|fontSize\|height: 72\|height: 48" examples/wordle/app.js | head -20
20:var __SW = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.w > 0) ? __lumeScreen.w : 480;
21:var __SH = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.h > 0) ? __lumeScreen.h : 480;
22:var __ROUND = (typeof __lumeScreen === 'object' && __lumeScreen && __lumeScreen.shape === 'round') ||
360:    style: { width: CW - 16, height: 48, fontSize: 44, color: 'text',
401:      width: CW, height: 72, display: 'flex', flexDirection: 'row',
406:      style: { width: BTN_W, height: 72, borderRadius: 12, background: 'surfaceAlt', fontSize: 20 } }),
$ grep -n "lume.gesture.on\|lume.theme.set\|lume.apps.home\|__lumeScreen" examples/wordle/app.js examples/contacts_list/app.js
examples/wordle/app.js:267:lume.theme.set({ colors: { bg:'#0D1420', primary:'#0D1420', surface:'#16202E',
examples/wordle/app.js:429:lume.gesture.on(card, 'tap', function (e) {
examples/contacts_list/app.js:30:lume.theme.set({
examples/contacts_list/app.js:192:lume.gesture.on(root, 'swipe', function (e) {
$ grep -n "tap\|ring\|RING\|sel\|wrRotate\|wrConfirm\|wrSubmit\|WORDS" examples/wordring/app.js
176:var WORDS = [
301:function wrRotate(s, dir) {
308:function wrConfirm(s) {
327:function wrSubmit(s) {
390:function ringPos(i) {
395:function paintRing(ctx, a) {
465:function tap(e) {
476:lume.gesture.on(root, 'tap', tap);
```

`View`/`Text`/`Button`/`Canvas`/`signal`/`lume.gesture.on`/`lume.theme.set`/`__lumeScreen` usages were confirmed in wordle and contacts_list before editing. The prelude's `Button.title` reactive binding was checked. The canvas host run proved `ctx.text` supports only 14px; the final grid therefore overlays native 20px `Text` labels. No `effect` or `lume.apps.home` call is used.

## §2 Before and after

| Property | Old | r389 |
|---|---|---|
| Geometry | 480 logical canvas + r227 scaling shim | `__SW/__SH/__ROUND`, `PAD=68/CW=330` round or `PAD=44/CW=392` square; no shim |
| Grid | 480x430 canvas, 29px cells, 5x7 glyphs | compact 99x119 round / 138x166 square canvas for 5x6 color cells; native 20px letter labels |
| Input | 26 tiny ring glyphs, 48px tap band | 44px selected letter in central 72px tap zone, 72px left/right rotation zones, A/Z wrap; tap only |
| Current guess | small glyphs inside canvas | 44px `C A T _ _` native Text; 28px status when needed |
| Actions | 48px DEL/ENTER/NEW | three 72px buttons, 104px wide round / 125px square |
| Type and padding | 13/14px, scaling literals | `[20,28,44]`, literal padding 0 or PAD, `thinPads=[]`; ASCII-only app/test |
| Theme | old inline colors | wordle theme with preserved green/yellow/gray verdict colors |
| Bundle | old app source 25654 B | `lume check --no-emu` bundle **12333 B** |

Geometry choice: 466 round has a 330px safe square. 26 keys at 72px fit at most `floor(330/72)=4` columns, so seven rows need 504px. The three-zone ring fits: HUD 20 + grid 119 + input 44 + ring 72 + actions 72 = 327px; 3px remain for `space-between`. Square: 20+166+44+72+72=374 <=392. Ring and action widths are `floor((CW-16)/3)`: 104/125px, with two 8px gaps. The grid's native 20px labels replace the old 5x7 `GLYPHS`/`SPANS`; those tables served only pixel drawing and are no longer needed. The 19px round cells make the native glyph slightly taller than a color cell; real AMOLED legibility and overlap need a board image. The 743 words and all rule function bodies are byte-for-byte unchanged (`var WORDS` through `function wrEmit`: 6186/6186 bytes; `function wrEmit` through GAME UI: 3582/3582 bytes). No shell import. Playground metadata now describes the large tap ring; gallery and generated app/source bundles were rebuilt twice, both runs reported 125 apps and identical hashes. The cross-reference search found no other old-paradigm consumer harness or metadata.

## §3 Harness migration

| Former assertion | r389 assertion and reason |
|---|---|
| Part 1 dictionary, verdict, duplicate letters, new game, rotation, confirm, submit guards, win/lose, best and KV | Preserved with unchanged semantics and unchanged rule bodies. |
| 28 micro glyph spans | 26 alphabet positions, native selected-letter and slot text; old pixel glyphs are removed. |
| 480x430 canvas and r210 band offsets | Round and square safe-square geometry, 99x119/138x166 grid, 72px zones. |
| Full canvas first paint and span stream | Compact 5x6 color grid first paint plus native Text letter attrs. |
| Root tap at hard-coded 480 band coordinates | Ring tap at 466-safe left/center/right coordinates; wrap and full-slot guard. |
| Old button IDs and one win | DEL, ENTER short/duplicate/success, NEW, win KV, six-row loss and lock. |
| ~60s smoke | 1800 deterministic host ticks, bounded state and invalidates within compact canvas. |

Raw harness output:

```text
$ node tests/wordring.js; echo "exit=$?"
PASS wordring UI strings ASCII-only (r64 font rule)
PASS wordring dictionary: 743 unique five-letter ASCII words, all self-green
PASS wordring alphabet: 26 ring positions; native Text replaces micro glyphs
PASS wordring verdict: green/yellow/grey + input immutability
PASS wordring duplicate letters: two-pass count, no over-awarding
PASS wordring new game + rotation: wrap 0..25 both directions
PASS wordring confirm/backspace: lowercase slots, full guard
PASS wordring submit guards: short + duplicate rejected, no attempt spent
PASS wordring win: verdict all green, streak + best persisted
PASS wordring loss: 6 tries, streak reset, board fully locked
PASS wordring best: fewer overwrites / worse and equal keep
PASS wordring KV: keys <= 15 chars, storage failures non-fatal
PASS wordring square geometry: 138x166 grid and thumb zones in 392px safe square
PASS wordring round boot: HUD, empty 5x6 grid, 44px input and 6x72px tap targets
PASS wordring ring tap: bidirectional wrap, center confirm, full guard and DEL
PASS wordring ENTER guards, verdict row and NEW reset
PASS wordring win: five green, streak and best in KV, board locked
PASS wordring lose: six guesses, streak reset and board locked
PASS wordring ~60 s smoke (taps=120, submits=39, restarts=14, paints=187)
ALL tests/wordring.js PASSED
exit=0
```

## §4 Verification (raw output)

```text
$ node tests/wearable-spec-audit.js --json | head -8
{
 "total": 125,
 "smallCta": 0,
 "manyType": 0,
 "thinPad": 0,
 "results": [
  {
   "name": "counter",
$ node tests/wearable-spec-audit.js --check; echo "exit=$?"
PASS wearable-spec-audit: 0 violations across 125 apps
exit=0
$ node tools/lume/lume.js check examples/wordring --no-emu 2>&1 | tail -3
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)
$ npm test --prefix tools/lume 2>&1 | tail -6
# pass 121
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 28113.330824
$ node tools/lume/lume.js contract 2>&1 | tail -2
contract: 0 problem(s) across 40 namespaces (108 JS, 276 d.ts, 0 warning(s))
props-drift (r382): 51 shell component(s) checked (27 forward whole props to helpers and are skipped), 0 with declared-unread props
$ node tests/design_token_audit.js 2>&1 | tail -3
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=125 violations=0 (round=0 square=0) accepted=129 (round=59 square=70)
$ node tools/playground/build.mjs (twice)
PASS bundle wordring 12333 bytes
PASS esbuild-wasm assets and 125 editable sources
PASS prelude 102632 bytes; 125 apps
$ git diff 26a04396 --stat -- firmware/ sdkconfig* runtime/
<empty>
```

The first `tests/*.js` sweep ran while generated assets and the report were uncommitted. It flagged the design-token audit against the stale playground bundle and two clean-tree guards (`r381_docs_freshness`, `r383_design_guard`). After rebuilding and committing assets and docs, the next sweep hit the documented intermittent `music_player` timing flake. Its standalone rerun passed (`exit=0`); the final clean-tree sweep below had zero FAIL.

```text
$ node tests/music_player.js 2>&1 | tail -8; echo exit=${PIPESTATUS[0]}
Scheduler: stop and negative-index wrap PASS
Lyrics: five-line window and missing LRC PASS
Library: recursive scan, ID3 title order, last track and offset KV PASS
Restart: last track and LRC offset restored, playback starts at zero PASS
APIC cover: Image src, node swap, fallback PASS
Resume: seekMs saved position, first decode 12002ms PASS
Scrub: pan preview + panend seekMs 9375ms PASS
Seek failure: silent fallback for resume and drag PASS
exit=0
$ for f in tests/*.js; do node "$f" >/tmp/r389-$$.out 2>&1 || echo "FAIL $f"; done; echo DONE
DONE
```

## §5 Deferred

No `idf.py build`, esp32sim, or on-device acceptance was run (disk ~94%). The CO5300 rendering of 20px labels over 19px round cells, center tap feel, 72px action hit accuracy, and NVS persistence on a real board remain unverified. No `wordring.webp` thumbnail exists in `website/assets/shots/`; no new screenshot was generated. The app retains its existing random pick and accepts any five letters as a guess. No firmware, runtime, vendored source, or milestone checkbox was changed. Local commits only; no push.
