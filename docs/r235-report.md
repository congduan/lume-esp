# r235 report: square app DESIGN-TOKENS violations cleared

Scope: clear the 116 `ACCEPTED [square]` entries registered-only in r234 and
close the dual-shape audit. Baseline `origin/main` `701565e`; branch
`r235-square-token-fix`. Implementation only; no push.

## 1. Audit result, before -> after

| Stage | `violations` | `accepted` (round / square) | square accepted detail | log |
|---|---|---|---|---|
| Before (baseline) | 0 | 185 (69 / 116) | 12 true findings + 104 structural QWERTY entries, all tagged "deferred to square token round" | `artifacts/r235/audit-before.log` |
| After | 0 | 173 (69 / 104) | 12 true findings removed from source; 104 QWERTY entries retained as evidenced exemptions | `artifacts/r235/audit-after.log` / `.json` |

`AUDIT apps=74 violations=0 (round=0 square=0) accepted=173 (round=69 square=104)`,
exit 0. The 4-rule synthetic bad/good self-check still passes:
`PASS self-check catches all 4 violation types and passes compliant fixture`.
The harness `ACCEPTED` table is deterministic (pure predicate on each finding;
no runtime state), and every remaining entry has an explicit reason comment.

## 2. Per-app fixes

All 12 removable findings were fixed in `examples/*/app.js`; no container had
to be widened and no copy shortened after screenshot review.

| App | Count | Source line | Finding -> fix | Why it is safe at 480x480 |
|---|---|---|---|---|
| `counter` | 1 | `app.js:39` | `TAP TO INCREMENT` `fontSize: 11 -> 12` | Text box is `width:'100%'` of a 392px content row; the 16-char ASCII label occupies roughly 115px at 12px. Screenshot: single line, clear of the `Add one` button. |
| `typewriter` | 1 | `app.js:78` | Card `borderRadius: 20 -> 12` | Geometry unchanged; only the corner clipping radius shrinks. Screenshot: card edges intact. |
| `minesweeper` | 1 | `app.js:351` | `BEST -` / `BEST <n>S` `fontSize: 11 -> 12` | `x:44, y:54, width:200`; longest string `BEST 999S` fits well inside 200px; the grid starts at `y=76`, so the 12px line still ends near `y=68`. |
| `voice_assistant` | 2 | `app.js:764`, `app.js:781` | TURN/PREV context line `10 -> 12`; bottom hint `11 -> 12` | Both are `x:44, width:392`. Worst case TURN/PREV text (`TURN 99  PREV: <16 chars>..`) is about 35 chars, far below the 392px box; the 14px/18px row heights were kept so the canvas and TALK button positions do not move. |
| `ble_uart` | 1 | `app.js:162` | `NUS BLE console: reply HELLO to pair` `fontSize: 11 -> 12` | `width:'100%'`, `height:16`; 36 chars fit in one line, with bottom margin to the screen edge. |
| `sparkline_demo` | 6 | `app.js:30,35,48,51,59,80` | Six caption labels `11 -> 12` | Widest label `shell.Sparkline / Canvas mini charts` is 37 chars in a 392px box; the narrowest relevant box is `N=8` at 100px (2 chars). The bottom caption sits in a 268px box next to `PAUSE`; both stay on one line. |
| `wordle` | 0 | n/a | No app change; structural QWERTY exceptions only (section 3) | Keyboard is `width:448, x:16..464`, all keys visible in screenshot. |
| `keyboard_demo` | 0 | n/a | No app change; structural QWERTY exceptions only (section 3) | Keyboard is `width:466, x:7..473`, all keys visible in screenshot. |

Generated playground bundles under `website/playground/` were rebuilt from the
edited sources with `node tools/playground/build.mjs`; round-app bundles are
byte-identical to baseline (see `git status --short` in the verification log).

## 3. Exemption decisions

| Category | App / rule | Count | Predicate in harness | Reason and precedent |
|---|---|---|---|---|
| Text input key | `wordle`, `keyboard_demo` / `letter-icon` | 52 | `/^[A-Z]$/.test(f.text)` | A single uppercase letter on a QWERTY key is an input character, not an icon placeholder. Same category as the r234 `settings` lowercase QWERTY exemption (`tests/design_token_audit.js`, r234 comment); labels were not replaced with icons or deleted. |
| Geometry-bound key width | `wordle`, `keyboard_demo` / `touch-target` | 52 | `f.h >= 48 && f.w === 44 && /^[A-Z]$/.test(f.text)` | Horizontal 48px is physically impossible in 10 columns on a 480px screen (section 4); row height stays at the required 48px. Same category as the r234 `settings` key-width exemption. |
| Round-app exceptions (unchanged) | `watchface` / `card-radius`, `settings` / `letter-icon` + `touch-target` | 69 | r234 predicates, untouched | Out of scope for r235; kept verbatim so the round side stays green. |

The 6 placeholder square entries for `counter`, `typewriter`, `minesweeper`,
`voice_assistant`, `ble_uart` and `sparkline_demo` were **deleted**, not
reworded: if any of those values regresses, the audit now reports a real
violation and exits 1.

## 4. Layout arithmetic for the key-width exemption

Source: `runtime/shell.js` `Keyboard()` (read-only this round), especially
`KEY_ROWS` (10 letters in the top row), `pad = 4` at line 332, and the r217
comment at lines 320-324 documenting the 48px row-height floor.

* `keyboard_demo` (`examples/keyboard_demo/app.js:44-49`):
  `width=466, keySize=44, gap=2, x=7, controlKeyRatio=1.5`.
  `10*44 + 9*2 = 458` inner keys, `458 + 2*4 = 466` frame, spanning `x=7..473`
  with 7px margins on each side of the 480px screen.
* `wordle` (`examples/wordle/app.js:370-373`):
  `width=448, keySize=44, gap=0, x=16, controlKeyRatio=1.5`.
  `10*44 + 0 = 440` inner keys, `440 + 2*4 = 448` frame, spanning `x=16..464`.
* Required 48px keys: `10*48 = 480` **before** gap, padding or margin. With the
  shell's fixed `pad=4`, even `gap=0` needs `480 + 8 = 488 > 480`. Reaching 48px
  would require a negative gap, zero side margins and a change to the shell's
  padding constant, i.e. a layout/API change in `runtime/` (red line) plus
  edge-to-edge keys. Under the 480px screen constraint there is no valid
  layout that satisfies a 48px horizontal target, so route (a) from the brief
  was taken: keep `keySize=44`, keep `keyHeight=48`, exempt width only.

## 5. Evidence index (`artifacts/r235/`)

| Item | Result | File |
|---|---|---|
| Audit before | `violations=0 accepted=185 (round=69 square=116)`, exit 0 | `audit-before.log` |
| Audit after | `violations=0 accepted=173 (round=69 square=104)`, exit 0 | `audit-after.log`, `audit-after.json` |
| Full test loop | `TESTS_DONE count=114 fails=0` | `tests-loop-summary.log`, `tests-loop.log` |
| Playground verification | 18 PASS / 0 FAIL, all 74 apps load at native 466 | `verify.log` |
| CLI unit tests | `# tests 87 / # pass 87 / # fail 0` | `npm-test.log` |
| Playground rebuild | `PASS esbuild-wasm assets and 74 editable sources`; `PASS prelude 68299 bytes; 74 apps` | `playground-build.log` |
| Docs / gallery freshness | four `none`; `examples.html gallery up to date (74 cards)` | `check-website.log`, `gen-gallery.log` |
| Forbidden diff | `git diff origin/main -- firmware/ runtime/ tools/ docs/DESIGN-TOKENS.md DESIGN-TOKENS.md` empty | `forbidden-diff.log` |
| ASCII discipline | `EDITABLE_ADDED_LINES: 49 EDITABLE_NON_ASCII_ADDED_LINES: 0`; the one non-ASCII line in the raw count is the generated single-line `sources.js` blob re-emitting pre-existing non-ASCII doc comments from unrelated apps, not new UI text | `ascii-check.log` |
| Screenshots | 8 apps x before/after, `#device` element at 480x480; all inspected: no overlap, clipping or wrapping | `shots/<app>-{before,after}.png`, `shots-before.log`, `shots-after.log` |

Screenshot reading: the 12 lifted labels stay on one line in
`counter`, `ble_uart`, `minesweeper`, `voice_assistant` and `sparkline_demo`;
`typewriter` corners are within the 12px limit; the `wordle` and
`keyboard_demo` QWERTY rows show all keys inside the screen after the exemption.

## 6. Not on-device acceptance

All evidence above is host/VM/browser based (real prelude message stream and
Playwright at native 480x480). CO5300 visual rendering, CST9220 touch feel for
the 44px keys, frame time and PSRAM peak remain deferred to board bring-up.
No firmware build was run because no firmware source changed.
