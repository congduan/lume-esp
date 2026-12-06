# Lume r338 - `lume.ui.shell.TextField` Implementation & Verification Report

## 0. Pre-flight Baseline

```text
$ git fetch origin
$ git log -1 --oneline
f9abe863 docs(r337): add ActionSheet implementation report and roadmap entry
$ git status --short --untracked-files=no
(empty)
$ git rev-list --left-right --count HEAD...origin/main
0	0
```

Baseline HEAD: `f9abe863`; working tree clean and in sync with `origin/main`. No merge was needed.
Pure runtime/app/harness/docs round: no prelude, firmware, vendored source or sdkconfig change.

## 1. Empirical Code Inspection

| Topic | Source location | Empirical finding |
|---|---|---|
| Controlled form primitive family | `runtime/shell.js:748` (`Switch`), `:815` (`SegmentedControl`), `:875` (`Stepper`), `:948` (`Checkbox`) | All four declare `callback('X onChange', p.onChange)` first, read `value` with a plain-string/boolean/number-or-getter helper (`boolValue` at `:747`, `indexValue` at `:800`), and never copy state. Getter reads use `typeof v === 'function' ? v() : v` (`readBool`, `readIndex`, `Stepper.current`). Every press only calls `onChange(next)`; the app writes its own signal back. All nodes are registered into `cleanups[root]` and removed in one `dispose` pass. |
| Shared helpers and cleanup | `runtime/shell.js:61` (`color`), `:330` (`positive`), `:336` (`safeInsets`), `:372` (`callback`), `:375` (`dispose`) | `color(token, fallback)` returns a getter resolving `lume.theme.get().colors`; `positive` validates integer pixel ranges; `safeInsets('round'|'square', size)` returns logical-pixel insets; `callback(name, value)` rejects non-function callbacks with `TypeError`; `dispose(id)` deletes `cleanups[id]` then invokes it, which makes repeated disposal a no-op. |
| `shell.Keyboard` | `runtime/shell.js:641-738` | Validates callbacks via `callback()`. `KEY_ROWS = ['qwertyuiop','asdfghjkl','zxcvbnm']` (`:634`); each letter key calls `p.onKey(ch)` with a **lowercase** ASCII char (`:722-725`), SPACE calls `p.onKey(' ')`, BKSP calls `p.onBackspace()`, ENTER calls `p.onSubmit()` with **no argument** (`:729-734`). Returns `root` from `View({ parent: p.parent, style })`. `cleanups[root]` removes only the four row Views and 29 key Buttons (`:736`) - **the root itself is not in the cleanup list**, so a caller that mounts it top-level must remove the root explicitly. |
| Overlay singleton model | `runtime/shell.js:77-84` (`closeActionSheet`), `:85-268` (`ActionSheet`), `:270-277` (`closeDialog`), `:278-328` (`Dialog`) | A module-level singleton plus a top-level mask View and a top-level card View; re-opening closes the previous overlay first; `close` is idempotent via `entry.closed`; `onClose` fires once; mask tap closes unless `modal:false`. |
| PAUS lifecycle | `runtime/shell.js:329` | One existing hook closes all dialogs, the toast and the active ActionSheet. r338 folds active-TextField keyboard teardown into this same hook (no second listener). |
| Theme / safe insets | `runtime/shell.js:5-26` (`theme.set` spacing extension), `:61`, `:336`, `:143-157` (`ActionSheet` uses `safeInsets('round', min(sw,sh))` plus an 8 px bezel margin) | `surface`/`surfaceAlt`/`text`/`textDim` are theme tokens consumed through `color()`; TextField uses `surface` for the field, `surfaceAlt` for the clear button, `text` for entered text and `textDim` for the placeholder. |
| Type declarations | `runtime/types/lume.d.ts:207` (namespace), `:252-277` (`ActionSheetProps`/`ActionSheet`), `:300-334` (`KeyboardProps`/`Keyboard`), `:337-437` (r151 form primitive family), `:440-479` (new `TextFieldProps`/`TextField`) | New declarations mirror the existing JSDoc style: optional `parent`, getter-or-literal `value`, narrow callback types, explicit validation ranges and deferred hardware note. |
| Harness construction | `tests/r337_actionsheet.js:42-71` (`buildTree`), `:73` (`topLevelViews`), `:78` (`findRowByText`); `tests/SwipeRow.js:1-30`; `tests/lib/prelude_runner.js:386` (`runApp`), `:658` (`createNode`), `:726` (`storage.kv`), `:799` (`press`), `:801` (`gesture`) | Harnesses prepend `runtime/shell.js` to the real prelude, replay `create`/`attr`/`remove` messages into a node map, and drive `__lume_dispatchPress` through `app.press(id)`; press dispatch is per-node (`prelude.js:1967-1971`), so an `IconButton` clear press cannot also trigger the field root. `lume.system` timers come from the prelude (`prelude.js:570-571`), `lume.storage.kv` is stubbed by the runner; no runner stub was changed for r338. |
| Half-implementation check | `grep -rln "TextField\|textfield\|SearchField\|textInput" runtime/ firmware/ tests/ tools/ examples/ website/` | Empty output, exit 1. No partial implementation existed. |
| App scenarios that hand-roll text entry | `examples/keyboard_demo/app.js:17-18, 28-35, 44-49`; `examples/wordle/app.js:370-400` | Two real hits. `keyboard_demo` hand-writes `typed`/`submitted` signals, a display panel View plus a getter `Text` (`typed() || '_'`), and all three Keyboard callbacks (`typed.set(typed()+ch)`, `slice(0,-1)`, submit-and-reset). `wordle` wires the same Keyboard into a 5-letter state machine (`wdKey`, `wdBackspace`, `wdSubmit`) and re-renders a Canvas grid on every key. With `TextField`, both would drop the display panel/caret code and the append/backspace bookkeeping, keeping only their game-specific submit logic. `examples/wordring/app.js:82-86` is a third, tap-only letter-ring entry path but uses no `shell.Keyboard`. |

## 2. API Contract & Design Trade-offs

Public surface: `shell.TextField(props): lume.ui.Node` with `value`, `onChange`, `onSubmit`, `placeholder`, `maxLength`, `clearable`, `readOnly`, `autoFocus`, `x/y/width/height/style`. Validation matches the r151 helper style: bad `maxLength` -> `RangeError`; bad `placeholder`, `value`, booleans or callbacks -> `TypeError`.

1. **Modal overlay instead of an inline keyboard.** `shell.Keyboard` is reused verbatim, mounted top-level next to a full-screen mask (`opacity 0.65`, same as ActionSheet/Dialog), with a module-level `activeTextField` singleton so a second field closes the first keyboard. Rationale: (a) the field returns a one-line display node whose geometry must not grow when editing; (b) mask-tap-to-dismiss, PAUS cleanup and "no residual node" map directly onto the already-proven r337 overlay lifecycle; (c) the harness can identify the keyboard root as the top-level View containing BKSP/ENTER without exposing extra component APIs. Cost: the keyboard covers the lower screen while open; this is a deliberate modal editing mode, not a split view.
2. **Controlled semantics and the getter publish path.** `current()` reads `typeof value === 'function' ? value() : value` on every render and key press; input applies `+ch` or `slice(0,-1)` and calls `onChange(next)` only. The display `Text` receives a getter plus a theme-color getter, so a signal publish rewrites `ATTR_TEXT`/`ATTR_TEXT_COLOR` in place with no node rebuild. When `value` is omitted there is nothing to write back, so the field is a **non-controlled read-only display** of `''`: it shows the placeholder and never opens a keyboard or fires callbacks. Explicit `readOnly:true` behaves identically while still showing the supplied text. A plain-string `value` likewise stays static until the caller supplies a new string; this is the same contract as `Switch`/`Stepper`.
3. **Dispose chain and keyboard-leak protection.** The field registers `cleanups[root]`, which removes the display Text, the clear IconButton and the root itself, then calls `field.close()`. Because `shell.Keyboard`'s own cleanup does not include its root, `field.close()` explicitly emits `removeChild` for both the mask and the keyboard root before invoking `dispose(keyboardRoot)` for the rows/keys. The close guard (`activeTextField === field && !field.closed`) makes mask tap, PAUS, field disposal and repeated disposal idempotent.
4. **Truncation and cursor.** The cursor is the printable ASCII `|` appended to the single display `Text`; empty text uses the placeholder in `textDim`. When the string exceeds the fitted capacity (`floor((width-24)/10)-1`, floored at 8), the display keeps `...` plus the tail, because the tail is the part being edited. Cost: a leading prefix becomes invisible (not scrollable) and 3 of ~37 glyphs on a 392 px field are spent on the ellipsis marker.
5. **Clear control and focus.** An `IconButton` (rather than a raw `Button`) supplies a 48x48 touch target with an ASCII `X` label; `clearable:false` and read-only modes mount no clear button. Clearing emits `onChange('')` and deliberately leaves the keyboard's open/closed state unchanged, so the user can keep typing after clearing. The design-token audit records one documented `letter-icon` exception for the ASCII `X` glyph (touch target itself is 48x48 and passes).

## 3. Verification Results (Raw Output)

```text
=== [1] r338 harness ===
PASS 1. shell.TextField exists, accepts all legal props, and validates bad ones
PASS 2. controlled display shows value + ASCII cursor, placeholder when empty, repaints on publish
PASS 3. tapping the field opens shell.Keyboard; real key presses emit onChange with the next text
PASS 4. maxLength silently ignores input at the limit
PASS 5. clearable emits onChange(""); clearable:false mounts no clear button
PASS 6. readOnly (and absent value) never opens a keyboard or fires onChange
PASS 7. dispose removes display, clear button and an open keyboard; repeated dispose is safe
PASS 8. PAUS closes an open keyboard; existing r151/shell exports and declarations remain
PASS 9. ENTER invokes onSubmit with the current controlled text
ALL R338_TEXTFIELD CHECKS PASSED (9)
=== [2] full host suite ===
TOTAL=165 FAILS=0
=== [3] npm test --prefix tools/lume ===
# tests 90
# suites 0
# pass 90
# fail 0
# cancelled 0
# skipped 0
# todo 0
# duration_ms 5758.236807
=== [4a] lume check demo ===
lume check examples/text_field_demo

[PASS] bundle   55425 bytes (33 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)
=== [4b] lume check counter ===
lume check examples/counter

[PASS] bundle   2249 bytes (25 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)
=== [5a] build twice idempotency ===
IDEMPOTENT: no file hash changed
=== [5b] docs checks ===
api.html is up to date with lume.d.ts (200 entries)
examples.html gallery up to date (91 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base 03eec045, 4/4 files ok)
API: 200 catalog entries, 200 type declarations, 38 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
=== [6] ASCII discipline ===
git diff added non-ASCII lines: 9
manual code non-ASCII lines: 45
=== [7] firmware diff ===
(empty above = zero firmware changes)
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.9G  92% /
```

Notes on item 6: the 9 non-ASCII lines in the raw `git diff` are all bilingual catalog/gallery metadata - `website/playground/page.js` (+1 catalog row), `website/examples.html` (+7 card lines) and `website/playground/sources.js` (+1 generated JSON catalog line). The `manual code non-ASCII lines: 45` figure in the raw log counts **pre-existing** Chinese JSDoc already present in `runtime/types/lume.d.ts`; a diff-scoped recount gives **0** new non-ASCII lines in manual code:

```text
$ git diff -- runtime/shell.js runtime/types/lume.d.ts tests/design_token_audit.js tests/ws_echo.js tools/playground/build.mjs | grep '^+' | grep -P '[^\x00-\x7F]' | wc -l
0
$ grep -hP '[^\x00-\x7F]' tests/r338_textfield.js examples/text_field_demo/app.js | wc -l
0
```

`tools/emu/layout_expectations.json` was not extended: it is an emu screenshot pixel-ROI spec with no entries for `actionsheet_demo`, `contacts_list` or other recent form-shell demos, and r338 runs no emulator, so adding speculative ROIs would be unverifiable.

## 4. On-Device Acceptance Statement

On-device hardware verification was **not** performed in this round: no emulator run, no board flashing, no touch/CO5300 contrast/sleep/radio measurement. The display geometry, keyboard placement, caret legibility and clear-button ergonomics remain deferred to physical ESP32-S3 board bring-up. A green host harness is not evidence of working hardware.

## 5. Firmware Zero-Change Proof

```text
$ git diff --stat -- firmware/
(empty)
```

No prelude, firmware C component, vendored QuickJS/LVGL or sdkconfig file was touched; no firmware build was run.
