# r325 — shell.SwipeRow: phone-style swipe-to-action row as a reusable shell component

Baseline: `origin/main = cf27f4e8` (merge of origin/main after r324). No firmware, prelude
or C source changed.

## Why this slice

r324 shipped `examples/list_swipe`, a hand-written swipe-to-action demo that proved the
existing primitives (`lume.gesture.on(panstart/pan/panend)`, `lume.anim.to({attr:'translateX'})`,
ATTR_OPACITY) are enough for a real touch pattern. r325 generalises that pattern into the
optional JS shell layer (`runtime/shell.js`) alongside `Switch`, `Stepper`, `ClickWheel`,
etc., so apps get it without copying code. No new API surface: the component consumes
primitives that already landed in r317/r317c/r324.

## Empirical findings (verified before writing)

| Claim | Evidence |
|---|---|
| `pan.dx/dy` is displacement from DOWN, not per-frame | `prelude.js:1719` (`dx = inp.x - s.sx`) |
| pan only starts once total displacement exceeds `panMinPx` (12) | `prelude.js:1720`, `1668-1672` |
| longpress wins the press and suppresses pan/swipe/tap | `prelude.js:1747-1764`, `1790-1810` |
| `translateX` is layout-independent (ATTR_TRANSLATE_X = 49) | `prelude.js:238`, `751-759` |
| ATTR_OPACITY is 0..255 in the bridge | `prelude.js` opacity writer; r314 clamp semantics |
| `anim.to` with `from` omitted samples the current value | `prelude.js:830-846`, `847-883` |
| a List forces vertical scrolling only | `prelude.js:1421`; bridge latches scroll per axis at `lume_ui_bridge.c:1360-1378`, `1442-1448` |
| no gesture state leaks across different nodes | `__gestureStates[id]` created per node at `prelude.js:1840-1844`; confirm by dispatching the same coordinates to two nodes |

**A harness case that failed was a real implementation defect, not a bad test.** The takeover
case (a press that starts vertical then turns horizontal) exposed that the component decided
"mine vs the list's" once at `panstart` from the DOWN-relative dx/dy, and never revisited it.
Because pan only begins on the 3rd frame with dy still dominating, a press could never turn
horizontal mid-stream. Fixed by arming on any pan and re-evaluating the horizontal claim per
frame with a ratio test (`|dx| * 2 >= |dy|`), so vertical-only presses still fall through to
the List.

## Design and three trade-offs

1. **Threshold = half the action width** (`-offset >= actionWidth * 0.5`). Matches iOS/Android
   swipe-dismiss convention; a shorter flick springs back rather than commit accidentally.
   Configurable only via `actionWidth`, deliberately no separate threshold knob.
2. **One open row at a time** through a module-level registry; opening a row closes the rest
   via `closeSwipeRows(api)`. `dispose()` unregisters so a long virtualised list cannot leak.
   `closeAll()` is exposed for scroll/page-change callers.
3. **Vertical arbitration is per-frame, not per-press.** A press is ours as soon as pan
   exists (the finger has moved past 12px), but translateX is only written once the
   horizontal claim holds; a purely vertical press writes nothing, so a scrollable ancestor
   keeps the scroll. Once a slide has started (`offset !== 0`) it is never handed back.

Plus: caller owns the data — `onAction` only reports the press, the component never mutates
a list; the action area is an always-present absolutely positioned View whose opacity tracks
`|translateX| / actionWidth` (no colour interpolation).

## Verification (raw output)

```
$ node tests/SwipeRow.js
PASS constructs with defaults and custom actionWidth
PASS content follows the finger and clamps at -actionWidth
PASS action opacity tracks travel 0 -> full
PASS release under the threshold springs back to 0
PASS release past the threshold stays open at -actionWidth
PASS only one row may be open: opening B closes A
PASS closeAll() closes every registered row
PASS dispose() stops pan and leaves the closeAll group
PASS tapping the action fires onAction once and closes the row
PASS vertical pan never writes translateX
PASS a press that starts vertical then turns horizontal is taken over
PASS stationary long-press does not slide and does not fire onAction
PASS empty options and missing onAction do not throw
PASS invalid actionWidth / actionLabel are rejected
PASS 14 SwipeRow cases

$ for f in tests/*.js; do node "$f" >/dev/null 2>&1 || echo "FAIL $f"; done
FAIL_COUNT=0

$ npm test --prefix tools/lume
# pass 90 / # fail 0

$ node tools/playground/build.mjs
PASS prelude 96612 bytes; 83 apps

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (183 entries)

$ python3 scripts/check_website.py
API invented: none / duplicates: none / signatures not found: none

$ git diff --stat -- firmware/        (empty)
$ git diff -U0 -- runtime/shell.js | grep '^+' | grep -P '[^\x00-\x7F]' | wc -l
0
```

## Not done

- **No on-device acceptance.** Swipe feel, threshold comfort, animation smoothness and
  CO5300 contrast need the physical board; the emulator does not model touch or SPI timing.
  This round proves logic only.
- No milestone checkboxes changed. No firmware / prelude / C source touched.
- `runtime/shell.js` is bundled by the CLI, not part of the prelude, so no prelude hash
  re-pin was needed (`preludeChangesSince3514c76()` unchanged).
