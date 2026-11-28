# r236 - round DESIGN-TOKENS closure (watchface card radius)

Baseline: `origin/main` `6459be0` (2026-11-28, includes r232-r235).
Worktree: `/tmp/lume-r236-wt`, branch `r236-round-token-closure`.
Scope: app + test + generated playground artifacts + docs only. No firmware,
runtime, tools, or DESIGN-TOKENS.md changes. No push. Not on-device acceptance.

## 1. What was stale and why

Before this round `tests/design_token_audit.js` reported
`violations=0` but `accepted=173 (round=69 square=104)`. All 10 round-side
`watchface` `card-radius` entries carried the reason
`watchface off-limits in r234 (r232 dedicated knife in flight)`. That reason
expired: r232 (`d64e83c`) is merged into main and re-laid out the four 156x88
modular cards. The remaining 59 round entries are `settings` QWERTY geometry
exemptions (26 `letter-icon` + 33 `touch-target`), which are still valid.

## 2. Source location (measured, not inferred)

`examples/watchface/app.js:92` holds the single literal
`faceTheme.radius: 16`; `lume.theme.set(faceTheme)` propagates it to the five
face panels, and `examples/watchface/app.js:279` uses `faceTheme.radius` for
each modular card. The 10 audited findings were: root panel, digital, analog,
activity, goals, modular panels, and four 156x88 modular cards.

Change: `radius: 16` -> `radius: 12` (one line, value only). All copy, card
geometry, canvas budgets, and corner labels are untouched. The stale ACCEPTED
entry (comment + object) was deleted from `tests/design_token_audit.js`, so a
future regression to radius 16 can no longer be hidden by an exception.

## 3. Geometry safety evidence

- `node tests/design_token_audit.js`: all 10 watchface findings are gone at
  radius 12 (DESIGN-TOKENS.md sets `card-radius <= 12`). Round accepted drops
  69 -> 59; total accepted 173 -> 163.
- `PLAYWRIGHT_MODULE=... node tests/round_corner_audit.js`: browser layer
  visited all 37 round apps, `AUDIT round_apps=37 risks=0 watchface=0`.
  Increasing squareness moves the card corners away from the circle edge, so
  no new clipping is expected; the audit confirms it empirically.
- Native 466 round before/after screenshots of all five faces are in
  `artifacts/r236/shots/before/` and `artifacts/r236/shots/after/`. The script
  `artifacts/r236/screenshots.mjs` is the r232 workflow reused; each shot
  asserts `round=true wrap=466 device=466px transform=identity` and no page
  error. Visual check: no new clipping, no abnormal corner contrast on the
  156x88 cards, and all text rows remain fully visible. No exemption was kept.

## 4. Settings exemption re-check (no code change)

`examples/settings/app.js:421-430` defines the 10-column QWERTY rows;
`:465-483` locks row/button height at 48px; `:502-506` places the overlay in a
328px round safe width. With 8px padding and 4px gaps, 10 keys get
`(328 - 16 - 36)/10 = 27.6px` width each, below the 48px target, while height
stays 48px. All 59 reasons match this geometry; no reason text needed edits.

## 5. Verification raw output index

| # | Check | Result | Artifact |
|---|---|---|---|
| 1 | `node tests/design_token_audit.js` | `violations=0`, `accepted=163 (round=59 square=104)`, exit 0 | `artifacts/r236/design_token_audit.final.txt` |
| 2 | `node tests/round_corner_audit.js` (Playwright on) | `AUDIT round_apps=37 risks=0 watchface=0`, exit 0 | `artifacts/r236/round-corner-audit.log` |
| 3 | `NODE_PATH=... node tools/playground/verify.mjs` | `PASS all 74 examples load at native 466 without runtime errors`, 18 PASS / 0 FAIL | `artifacts/r236/verify.log` |
| 4 | Five-face native 466 screenshots | 5 before + 5 after shots, all geometry assertions PASS | `artifacts/r236/shots/`, `artifacts/r236/screenshots-{before,after}-console.log` |
| 5 | `for t in tests/*.js; do node $t ...` | 114 harnesses, 0 FAIL | `artifacts/r236/tests-loop-fails.log` (empty) |
| 6 | `npm test --prefix tools/lume` | 87 tests, 86 pass, 0 fail, 1 skipped | `artifacts/r236/npm-test.log` |
| 7 | `node tools/playground/build.mjs` | 74 bundles regenerated, exit 0 | `artifacts/r236/playground-build.log` |
| 8 | `python3 scripts/check_website.py` | 74 gallery cards; API missing / invented / duplicates / signatures not found: all `none` | `artifacts/r236/check-website.log` |
| 9 | `node tools/lume/lume.js check examples/watchface --no-emu` | `RESULT: PASS` | `artifacts/r236/lume-check-watchface.log` |

Red lines:

- `git diff --name-only origin/main -- firmware/ runtime/ tools/ DESIGN-TOKENS.md` is empty.
- Editable added non-ASCII lines: 0. The generated single-line blobs
  (`website/playground/apps/watchface.js`, `sources.js`) re-emit pre-existing
  Chinese strings from app sources, excluded per the r235 precedent; see
  `artifacts/r236/ascii-check.log`.
- App count stays 74; canvas budget assertions are unchanged; no push.

## 6. Deferred

On-device CO5300 466 look and feel, touch hit accuracy, frame time and PSRAM
peak are deferred to board bring-up. Host audits and browser screenshots are
not hardware verification.
