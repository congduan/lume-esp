# r326 — inbox_swipe: a real List-driven inbox using shell.SwipeRow

Baseline: `7446caa5` (r325 + `SwipeRow` shell component). No firmware, prelude
or C source changed — this round is app + registration only.

## Why this slice

r325 shipped `shell.SwipeRow` as a reusable component and proved it with
`tests/SwipeRow.js` (14 PASS), but the only consumer was a standalone demo
(`list_swipe`). r326 wires `SwipeRow` into a scrollable `List` with real
messaging semantics: left-swipe archives a row (spring-back animation + removal
+ an undo snackbar), so the component is exercised in the context it was
designed for — a virtualised, scrollable ancestor that must keep vertical
scrolling while individual rows claim horizontal gestures. This is the 84th
example app.

## What is in the app

- `examples/inbox_swipe/app.js` — `List` of inbox rows; each row is a
  `shell.SwipeRow` whose trailing action is ARCHIVE. Archiving removes the row
  from the signal-backed model and shows an undo snackbar; undo restores the
  row at its original index.
- Registration: `tools/playground/build.mjs` manifest, generated
  `website/playground/sources/inbox_swipe.js` and
  `website/playground/apps/inbox_swipe.js`, a gallery card in
  `website/examples.html`, and `website/playground/page.js`.
- Count updates 83 → 84 in `tests/design_token_audit.js` and
  `tests/ws_echo.js` (the latter counts the manifest array).

## Verification (raw output)

```
$ node tools/lume/lume.js check examples/inbox_swipe
lume check examples/inbox_swipe

[PASS] bundle   42143 bytes (23 ms)
[PASS] eval     2x "app eval ok; entering event loop"
[SKIP] layout   no layout expectations for inbox_swipe
[SKIP] perf     profile disabled

screenshot: artifacts/check/inbox_swipe/tft.png
RESULT: PASS (4 steps, 0 failed; exit 0)
```

All host harnesses: `for t in tests/*.js; do node $t; done` → 0 FAIL.
CLI unit tests: `npm test --prefix tools/lume` → `# tests 90 / # pass 90 /
# fail 0`.

## On-device status

Deferred. SwipeRow's vertical/horizontal arbitration was reasoned about against
the gesture source in r325 and is exercised here in a scrollable List, but
touch feel on the real CST9220 panel is not acceptance-tested. No board claims.
