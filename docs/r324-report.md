# r324 report: swipe-to-action list sample

## 0. Baseline and working tree

```
$ git fetch origin
$ git log -1 --oneline
ad986ba7 Merge remote-tracking branch 'origin/main'
$ git status --short
(empty)
$ git branch --show-current
main
$ git rev-list --left-right --count HEAD...origin/main
0	0
```

Baseline is exactly `ad986ba7`; no modified files before the round. Work was done
directly on `main` as instructed. No 429 notice at round start.

## 1. Empirical findings (source before assumption)

### 1.1 `examples/list_reorder/app.js` (read in full)

| Lines | Finding |
|---|---|
| 130-135 | Per-row subscriptions: `lume.gesture.on(row, 'longpress'|'hold'|'holdend'|'panstart'|'pan'|'panend')`. |
| 57-65, 72-81 | `beginDrag()` / `updateDragFromLongpress()` use `e.dy` directly; the file comment at 71 states `dx/dy are measured from DOWN`. |
| 83-93 | `updateDrag()` subtracts the start offset then calls `lume.setAttr(dragNode, ATTR_TRANSLATE_Y, dy)`. |
| 95-103 | `endDrag()` writes `ATTR_TRANSLATE_Y = 0`, clears state, then commits `move()`. |
| 105-137 | `List` with 8 rows, `itemHeight: 56`, `overscan: 2`, `SAFE = 44`; drag uses `translateY` so List keeps ownership of `ATTR_Y`. |

### 1.2 `firmware/components/lume-engine/prelude/prelude.js`

| Lines | Finding |
|---|---|
| 1667-1680 | `GESTURE`: `panMinPx: 12` (1671), `swipeMinPx: 50` (1672), `swipeMinVelPx: 3` (1673, per-frame gate). |
| 1719 | `dx = inp.x - s.sx; dy = inp.y - s.sy;` -- pan/hold/longpress `dx/dy` are displacement **since DOWN**, not per-frame deltas. Per-frame vectors `vx/vy` (1731) feed only the swipe gate (1732-1737). The r317 wording is correct. |
| 1747-1750 | A longpress sets `s.consumed = true` and `s.held = true`. |
| 1756-1758 | While held, the prelude streams `hold`, not `pan`. |
| 1759-1764 | `panstart` and `pan` are inside `if (!s.consumed)` -- after a longpress wins the press they are **suppressed**. |
| 1778-1782 | `panend` only closes an already-started pan; `holdend` closes a hold stream. |
| 1790-1810 | `tap` and `swipe` are also inside `if (!s.consumed)` -- suppressed after longpress. |
| 238-239, 751-759 | `ATTR_TRANSLATE_X = 49`, `ATTR_TRANSLATE_Y = 51`; `lume.anim.to` accepts `attr:'translateX'` via `__animAttr`. |
| 847-883, 830-846 | `lume.anim.to` with `from` omitted passes `from = null` to `nativeAnimate`, so the bridge samples the current value in flight; `from` is required only for JS-paced animations (delay/repeat/alternate). |
| 1087-1089, 1283 | `opacity` in a style is clamped 0..1 then scaled to 0..255; `ATTR_OPACITY` is a 0..255 integer. |
| 1421 | `List` forces `ownStyle.scroll = 'vertical'`; row nodes are positioned by List at 1449-1452. |
| 1882-1889 | The global screen `swipe` handler filters `dir === 'up'`; a horizontal swipe cannot trigger home. |

Conclusion: the r317 statement "longpress winning the press stops tap/pan/swipe"
is confirmed by source. No `armed = false` guard is needed in `longpress`; the
harness asserts the absence of `translateX` after a long hold plus a horizontal
move.

### 1.3 Horizontal pan over a List row is not stolen

`firmware/components/lume-ui-bridge/lume_ui_bridge.c`:

- 1345 comment: "no scroll candidate still pans freely (e.g. horizontal pan over a vertical List)".
- 1360-1378 `gesture_scan_scroll_chain()` sets `GESTURE_VER_CAND` / `GESTURE_HOR_CAND` only for axes that have a scrollable ancestor with real scroll range.
- 1414-1418 flags are latched on DOWN; 1422-1425 scroll wins and stops MOVE delivery only after latching.
- 1442-1448 the latch is axis-specific: horizontal displacement cannot latch on a vertical-only List; 1450 forwards MOVE otherwise.

Because `List` forces vertical-only scrolling (prelude:1421), a horizontal pan on
a row reaches the JS state machine. **The Canvas fallback in section 4 of the
brief was not needed.**

### 1.4 `tests/list_reorder.js` and `tests/lib/prelude_runner.js`

- `tests/list_reorder.js:8` imports the shared `runApp`; 40 discovers row node ids via `__gestureHandlers`; 43-49 drive `app.gesture(id, kind, x, y, t)`.
- `prelude_runner.js:441-458` stubs `setAttr` / `nativeAnimate` as message emitters; 469 uses host wall clock; 584-585 exposes `gesture(id, kind, x, y, t, dir, cancelled)`.

The new harness reuses exactly this driver. Since the host `nativeAnimate` only
emits a message, the harness adds a fake clock and mirrors the bridge's final
attribute write at animation end.

## 2. Implementation

`examples/list_swipe/app.js` (new, 8 rows, `ROW_H = 56`, `SAFE = 44`,
`CONTENT_W = 392`, `ACTION_W = 96`):

- `renderItem` returns a `cell`; the red `action` View is absolutely positioned at `x = CONTENT_W - ACTION_W` (right edge, fixed), and the foreground `row` View is absolutely positioned at `x = 0`.
- `panstart` decides axis with `|dx| > |dy|`; only a horizontal press sets `armed` and captures the current offset as `base`.
- `pan` writes `translateX = clamp(base + e.dx, -ACTION_W, 0)` and `opacity = round(-offset / ACTION_W * 255)`. `base` makes a re-swipe of an already-open row progressive; for a closed row (`base = 0`) this is exactly `clamp(dx, -ACTION_W, 0)`.
- `panend` commits past `ACTION_W * 0.5`: open at `-ACTION_W` in 160 ms, close at `0` in 180 ms, both `ease-out`; both `translateX` and action `opacity` are animated.
- Opening a row calls the previous row's `closeOpen` so only one tray is open.
- Tapping the action of the open row removes the item from the `order` signal and sets `status = 'deleted <name>'`.
- No new API, no prelude change, no C change, no Unicode text in app or harness code.

## 3. Three design trade-offs

1. **Threshold.** Half the action width (48 px) mirrors iOS/Android swipe-dismiss and avoids accidental opens during a small corrective finger movement; 160 ms open / 180 ms close keeps the settle quick without a visible jump.
2. **Single open row.** `openIndex` plus a per-row `closeOpen` map closes the old row before the new one commits. This prevents two overlapping action trays and makes the tap target unambiguous. The map is reset when an item is deleted because `List` re-creates its window on every `items` set.
3. **Vertical arbitration.** Axis is decided only in `panstart`; a vertical press never writes `translateX` and never starts a settle animation, so List scrolling is untouched. No row-level `scroll: 'none'` override is used. Longpress needs no extra guard because the prelude suppresses pan after a longpress wins (1.2 above).

## 4. Verification (raw output)

`node tests/list_swipe.js`:

```
PASS starts with 8 rows and a hidden action
PASS pan -40 follows the finger 1:1 and action opacity tracks travel
PASS pan past ACTION_W is clamped to -96 and opacity saturates at 1
PASS release below half threshold springs back to 0
PASS release past half threshold settles open at -ACTION_W
PASS only one row is open: opening B closes A
PASS tapping the revealed action deletes only that item
PASS a tap on a closed action does not delete
PASS vertical pan leaves translateX alone and lets the List scroll
PASS longpress does not start a slide (prelude suppresses pan after hold)
PASS empty list and single row do not throw
ALL LIST_SWIPE CHECKS PASSED (11)
```

Full host harness sweep:

```
=== FULL HARNESS FINAL ===
FAIL_COUNT=0
```

`npm test --prefix tools/lume`:

```
1..90
# tests 90
# suites 0
# pass 90
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

`node tools/lume/lume.js check examples/list_swipe --no-emu`:

```
[PASS] bundle   2388 bytes (15 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
RESULT: PASS (4 steps, 0 failed; exit 0)
```

Playground and site scripts:

```
PASS bundle list_swipe 2388 bytes
PASS esbuild-wasm assets and 83 editable sources
PASS prelude 96612 bytes; 83 apps
wrote website/examples.html: 83 cards from build.mjs + page.js
examples.html gallery up to date (83 cards)
HTML pages: 8; internal href/src and anchors checked
API: 183 catalog entries, 183 type declarations, 36 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
api.html is up to date with lume.d.ts (183 entries)
AUDIT apps=83 violations=0 (round=0 square=0) accepted=163 (round=59 square=104)
PASS examples_gallery: gallery card count equals manifest app count
PASS examples_gallery: one card per app, in manifest order
PASS examples_gallery: every card title / description / link comes from page.js metadata
PASS examples_gallery: every card description keeps bilingual data-en / data-zh attributes
PASS registration metadata (83 apps / square / ASCII icon / generated artifacts)
PASS playground manifest 83 apps match generated sources and examples; removal/addition mutation caught
```

Catalog-count guards in `tests/design_token_audit.js` and `tests/ws_echo.js` were
propagated 82 -> 83 (39 round + 44 square), following the r317c precedent when
`list_reorder` was added. This is a bookkeeping update only.

`git diff --stat -- firmware/`: empty. No prelude or C source was changed.

ASCII discipline: `examples/list_swipe/app.js` and `tests/list_swipe.js` contain
zero non-ASCII bytes. The only added non-ASCII lines are the required bilingual
CN metadata fields in `website/playground/page.js` and the generated
`website/examples.html` / `sources.js` snapshots; all 82 pre-existing entries use
the same site convention, and `tests/examples_gallery.js` requires non-empty
`data-zh` on every card.

## 5. Scope boundary / not done

- No firmware source, no prelude, no C source, no milestone checkbox.
- No `runtime/types/lume.d.ts` signature change (a pure JSDoc addition was optional and skipped to avoid regenerating the API page).
- **No on-device acceptance.** Swipe feel, threshold comfort, animation appearance and touch/SPI timing still require a real board. The emulator does not simulate touch or SPI timing, and a green host harness is not hardware verification.
- No claim about sleep current, radio, audio or persistence.

## 6. Run log

See the final assistant message for `engine_exit`, pass/fail counts, commit list
and push status.
