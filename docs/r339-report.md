# r339 - `lume.ui.shell.DatePicker` implementation report

Scope: pure JS shell component + app + harness + docs. Zero firmware changes. No
emulator run and no board acceptance. This is an implementation report, not a
milestone decision; `docs/roadmap.md` existing P1 text is untouched.

## 0. Baseline and on-site verification (raw)

```
$ git fetch origin
$ git log -1 --oneline
fb8436a8 docs(r338): add TextField implementation report and roadmap entry
$ git status --short --untracked-files=no
(empty)
$ git rev-list --left-right --count HEAD...origin/main
0	0
```

Baseline = `fb8436a8`, clean tree, local `main` in sync with `origin/main`.
No merge was needed. Work was done directly on `main`; commits were split by
task and pushed after a pre-push fetch.

## 1. Empirical findings (baseline file:line evidence)

| Subject | Evidence (baseline line numbers) | What was confirmed and reused |
|---|---|---|
| `TextField` | `runtime/shell.js:1008` (r338), helpers at `:1002`, overlay at `:1058-1082`, cleanup at `:1101-1106`, export at `:2041` | Controlled value may be a string or getter; modal mask + reused keyboard; PAUS clears via `activeTextField`; idempotent `close()`; `cleanups[root]` owns the tree. |
| `ActionSheet` | `runtime/shell.js:85`, `closeActionSheet` at `:77-84`, singleton close at `:128`, screen/safe geometry at `:130-155`, mask at `:198-206`, card at `:258-268`, export at `:2057` | Module-level singleton, first close on reopen, `onClose` once, mask press cancels, `lume.removeChild(mask/card)`, PAUS hook at `:329`. |
| `Dialog` | `runtime/shell.js:278`, `closeDialog` at `:270-277`, mask at `:283-285`, card at `:299-301`, PAUS at `:329` | Same mask+card overlay model; `lume.app.onPause` is a single shared callback that must be extended in place. |
| `Keyboard` | `runtime/shell.js:641`, `KEY_ROWS` at `:634`, row builder at `:686-693`, key buttons at `:699-705`, cleanup at `:734` | Multi-row grid is plain `View` + `Button`; every visible glyph is ASCII. Grep for `lume.gesture|hold|pan|swipe` found gesture users only at `:464`, `:604`, `:1223`, `:1281`, `:1436` - **Keyboard itself has no drag recognizer**. DatePicker therefore reuses the pan primitives, not Keyboard's layout. |
| Gesture primitives | `firmware/components/lume-engine/prelude/prelude.js:1978-1993` (`lume.gesture.on`, supported types), `:1850` and `:1906-1907` (`panstart`/`pan` carry `dx`/`dy` as displacement from DOWN), `:1923` (`panend`); shell examples at `:464-500` (`SwipeRow`) and `:1223-1237` (`Slider`) | `panstart`/`pan`/`panend` is the existing public contract. No new gesture recognizer was written. |
| Theme and helpers | `runtime/shell.js:61` (`color`), `:330-335` (`positive`), `:336-345` (`safeInsets`), `:372-374` (`callback`), `:375-378` (`dispose`); tokens at `:9-11` | Real token names: `bg`, `primary`, `surface`, `surfaceAlt`, `text`, `textDim`, `accent`, `danger`, `success`; plus `radius`, `fontScale`. `safeInsets('round', size)` returns `{top,right,bottom,left}`. |
| Types | `runtime/types/lume.d.ts:440` (`TextFieldProps`), `:479` (`TextField`), `:252` (`ActionSheetProps`), `:277` (`ActionSheet`) | JSDoc style: prose per prop, explicit defaults, explicit lifecycle/ordering. New declarations follow the same shape. |
| Harnesses | `tests/r338_textfield.js:16` (`runApp`), `:39-64` (`buildTree`), `:93-102` (`keyboardRoot`), `:122-130` (controlled fixture), `:255-276` (dispose); `tests/r337_actionsheet.js:85-120`, `:245-278`, `:305-318`; `tests/lib/prelude_runner.js:386` (`runApp`), `:658-662` (node stubs), `:788` (`__lumeScreen`), `:799-803` (`press`/`gesture`) | Harness reuses the same runner and node-tree reconstruction; no runner semantics were changed. Gestures are driven through `__lume_dispatchGesture`. |
| Duplicate implementation check | `grep -rniE "DatePicker|TimePicker|WheelPicker|wheel" runtime/ tests/ examples/ tools/ firmware/` | No date/wheel picker stub existed. Hits were `ClickWheel` (runtime/shell.js:2042, a separate annular gesture widget), the word "wheel" inside a wordle word list, and LVGL SDL mousewheel sources. |
| Date/time input gap in existing apps | `examples/settings/app.js:121-122` (no text-input widget; time row at `:214`, NTP status at `:682-708`); `examples/timer_kit/app.js:237-245` (minute entry via hand-written +/- steppers); `examples/aurora_clock/app.js:77-82` (date composed by hand for display only) | Three concrete consumers with a date/time *input* gap. The new demo is therefore not a speculative example. |

Final source locations after implementation: `runtime/shell.js:1147` (`DatePicker`),
`:2375` (export), `:330` (extended PAUS hook).

## 2. API contract and tradeoffs

Implemented contract:

```js
shell.DatePicker({
  value: '2026-12-06',        // or () => string, read at open()
  min: '2000-01-01', max: '2100-12-31',
  mode: 'date',               // or 'time' (value 'HH:MM')
  title: 'Pick a date',
  onChange: fn(next), onClose: fn(),
}) => { open(), close(), value(), dispose(), root }
```

`value: 'YYYY-MM-DD'` / `'HH:MM'`; three columns YEAR/MONTH/DAY or
HOUR/MIN/SEC; centre row accent-coloured, neighbours faded via bound Text
colour getters; `open()` is idempotent while open and reads a value getter at
that moment; `close()` is idempotent; `onChange` fires once on OK only; `onClose`
fires once by any closing path; confirm order is always `onChange` then
`onClose`.

Tradeoffs and adjustments (each with a reason):

1. **Wheel gesture primitive reuse.** Each column's outer `View` subscribes to
   `lume.gesture.on(outer, 'panstart'|'pan'|'panend')`. Because `pan.dy` is
   displacement from DOWN, a drag maps to `centerY - baseIndex*rowH + dy` and a
   single `ATTR_Y` write slides the whole option strip. No native scroll is used
   on the strip, so a vertical drag is not stolen by a scrollable ancestor (the
   arbitration described at `runtime/shell.js:390-391`). Option taps and the
   `+`/`-` buttons use the existing press pipeline. No new recognizer, no Canvas.
2. **Date convergence and min/max.** Leap rule is `(y%4===0 && y%100!==0) ||
   y%400===0`; month lengths are 31/28-29/30/31. Normalisation order is
   **clamp to [min,max] -> converge day to month length -> snap each index to
   the nearest visible row**. Clamping must happen *before* converting a value
   to column indices: an out-of-range initial value would otherwise index
   before the first option (this was caught by harness check 5 and fixed).
   Illegal rows are hidden with `ATTR_VISIBLE=0` and their press handler
   refuses them, so the wheel cannot step outside a bound.
3. **Overlay singleton and PAUS.** A module-level `activeDatePicker` mirrors
   `actionSheet`: opening another picker closes the old one, mask tap cancels,
   `close()` is idempotent through `entry.closed`, and `lume.app.onPause` at
   `runtime/shell.js:330` now clears an active picker. `root` is a stable hidden
   anchor registered in `cleanups[root]`; `dispose()` closes silently (no
   duplicate `onClose`), unbinds gestures and removes the whole tree.
4. **Time-mode bounds.** The contract's date-shaped defaults make no sense for
   a clock, so time mode defaults to `'00:00'`/`'23:59'`. Internally a
   minute-precision max is widened to `:59` seconds so the seconds wheel can
   reach 59; the serialized value remains `'HH:MM'` as specified. This is a
   deliberate contract-compatible adjustment.
5. **Geometry.** Safe bounds reuse `safeInsets('round', size)` with the same
   8 px inner margin as `StatusBar`/`ActionSheet`; square uses a 16 px margin.
   Panel width is `min(safeW, 420)` and row height is clamped to 16..40 px so
   the panel never exceeds `safeH`. Measured: 466-round panel 313x313 at
   `(76,76)`; 480-round 323x323 at `(78,78)`; 480-square 420x348 at `(30,66)`.

## 3. Harness raw output

```
$ node tests/r339_datepicker.js
PASS 1. shell.DatePicker exists, open() returns root, close() is idempotent, props validate
PASS 2. date mode mounts three wheels YEAR/MONTH/DAY with 101 years, 12 months and 31 day slots
PASS 3. time mode mounts HOUR/MIN/SEC wheels and HH:MM value format
PASS 4. leap years and month lengths converge the day column (2000/2024/1900/2100)
PASS 5. out-of-range values clamp on init and boundary stepping is blocked
PASS 6. onChange fires once on OK with a padded date; onClose follows it exactly once
PASS 7. onClose is single-shot across close(), cancel and reopen
PASS 8. signal getter value is read at open(), not snapshotted at construction
PASS 9. dispose removes root, mask, card and every wheel node; repeated dispose is safe
PASS 10. real pan gesture moves a wheel, PAUS closes the overlay once
PASS 11. existing shell exports and declarations remain intact
ALL R339_DATEPICKER CHECKS PASSED (11)
```

Check 4 asserts all four leap boundaries explicitly: 2000=29, 2024=29,
1900=28, 2100=28. Check 10 drives the real `__lume_dispatchGesture` pipeline
(`dy=-40` advances one year) and asserts no `onChange` before OK.

## 4. Verification matrix (raw output)

```
$ for f in tests/*.js; do node "$f" >/dev/null 2>&1 || echo "FAIL $f"; done
(no FAIL lines)
TOTAL=166 FAILS=0

$ npm test --prefix tools/lume
1..90
# tests 90
# suites 0
# pass 90
# fail 0
# cancelled 0
# skipped 0
# todo 0

$ node tools/lume/lume.js check examples/date_picker_demo --no-emu
lume check examples/date_picker_demo

[PASS] bundle   63492 bytes (29 ms)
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

$ node tools/playground/build.mjs   # run twice, git diff compared
PASS esbuild-wasm assets and 92 editable sources
PASS prelude 102632 bytes; 92 apps
build idempotent diff lines: 0

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (201 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (92 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base 03eec045, 4/4 files ok)
API: 201 catalog entries, 201 type declarations, 38 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ git diff --stat -- firmware/
(no output - zero firmware changes)

$ git diff | grep '^+' | grep -P '[^\x00-\x7F]' | wc -l
9
$ git diff -- runtime/ tests/ examples/ tools/ firmware/ docs/ | grep '^+' | grep -P '[^\x00-\x7F]' | wc -l
0
```

The 9 raw non-ASCII additions are exactly 7 in `website/examples.html`
(bilingual `data-zh`/label metadata for the new gallery card), 1 in
`website/playground/page.js` (bilingual catalog label) and 1 in the generated
`website/playground/sources.js` snapshot. All new source files
(`examples/date_picker_demo/app.js`, `tests/r339_datepicker.js`, and both
generated demo snapshots) contain zero non-ASCII bytes. No Unicode glyph was
introduced into any UI string.

`tools/emu/layout_expectations.json` was **not** extended: it covers only 10
emulator screenshot fixtures and contains no entry for the two preceding shell
demos (`actionsheet_demo`, `text_field_demo`). Adding an expectation would
require a real emulator screenshot, which this round explicitly does not run.

## 5. Registration and counting guards

- `tools/playground/build.mjs`: `date_picker_demo` appended to the 92-app
  manifest; `node tools/playground/build.mjs` regenerated
  `website/playground/sources.js`, `website/playground/index.html`, and the
  `sources/date_picker_demo.js` + `apps/date_picker_demo.js` snapshots.
- `website/playground/page.js`: new square catalog entry with ASCII/ bilingual
  metadata; `website/examples.html`: gallery card `92 / EXAMPLE`.
- `tests/design_token_audit.js`: `catalog has 91 apps (39 round + 52 square)`
  -> `92 apps (39 round + 53 square)`; `audited every catalog app` 91 -> 92.
  Round count is unchanged; square goes 52 -> 53.
- `tests/ws_echo.js`: manifest assertion 91 -> 92 (two places).
- `examples/date_picker_demo/app.js`: r230 adaptive shim copied verbatim from
  `examples/text_field_demo/app.js:1-98` (which itself notes it was copied from
  `examples/actionsheet_demo/app.js:1-98`). The demo uses
  `shell.SegmentedControl` to switch modes, a value Text, an `OPEN` Button and
  a `shell.Toast` receipt.

## 6. Scope boundary

- No C source, prelude, vendored component, bridge ATTR/OP or firmware file was
  edited. `git diff --stat -- firmware/` is empty.
- No emulator run, no `idf.py build`, no new build directory.
- Visual result, touch feel, CO5300 contrast, battery/radio behaviour and all
  other board-level metrics remain **unverified**. Host-harness green and a
  green `--no-emu` bundle check are not hardware acceptance.

## 7. Commits and war log

```
cfedf510 feat(shell): add lume.ui.shell.DatePicker wheel date/time picker
de6517d4 docs(types): declare DatePicker API and regenerate website/api.html
5676885c test(r339): add host harness for lume.ui.shell.DatePicker
73eec6e6 feat(examples): add date_picker_demo and register 92nd example
3b3a0ef4 chore(playground): regenerate snapshots for DatePicker and date_picker_demo
<this commit> docs(r339): add DatePicker implementation report
```

```
engine_exit=0
pass/fail: r339 harness 11/11, host harnesses 166/166, CLI tests 90/0,
           lume check 2/2 PASS, website checks 0 failures
firmware diff: empty
emu: not run; idf.py build: not run; board acceptance: not claimed
pushed: yes (origin/main)
```
