# r239 - Canvas AA quality gate + per-op AA ledger (host only, no board acceptance)

Baseline: `origin/main` `8f5808c` (2026-11-29).
Worktree: `/tmp/lume-r239-wt`, branch `r239-aa-quality-gate`.
Scope: `tests/canvas_aa_quality.c` (new), `docs/KNOWN-SIMPLIFICATIONS.md` (one new section),
`docs/r239-report.md`, `artifacts/r239/`. No raster code was changed: `lume_raster.h` is
untouched (`git diff origin/main -- firmware/ runtime/ examples/ tools/ | wc -c` = **0**).
No push.

## 1. Measure first: two brief assumptions did not survive contact with the raster

Thresholds were derived from the current header before any assertion was written
(raw probe output: `artifacts/r239/00-threshold-probes.log`).

| Scenario | Measured on current `lume_raster.h` | Gate |
|---|---|---|
| exact 45deg line, w=4 | one intermediate blue level per flank (18); max hard run 0 | interpolate + no hard-step run; band has bg/mid/fg |
| near-45 companion, w=4 | 27 distinct intermediate blue levels | >= 3 |
| ring R=100 w=6, 8 azimuths | ink boundaries inner 97..99, outer 102..103; 4-7 partial pixels in each 7x7 edge patch; 30 levels overall | radius error <= 1 px; 1..3 radial bins; >= 3 levels |
| arc caps, r=40 w=4 | 9 distinct levels in an 11x11 cap patch; ink ends at hw+1 | >= 3 levels; bounded ink |
| width=1 line | 0 broken centreline pixels | centreline continuous |
| width > 2R ring/arc | centre filled, hole closed, gap preserved | same |
| determinism | bit-identical on repeat | memcmp == 0 |

Two literal readings from the brief were therefore rejected as false assertions,
not treated as raster bugs:

1. "exact 45deg line has >= 3 intermediate levels" - an exact 45deg integer line
   keeps pixel centres at `|x-y|*sqrt(1/2)` from the centreline, so its 1 px
   feather contains exactly one intermediate level per flank. The r47 "8 colour"
   observation was on a curved r=158 arc where d varies. The >= 3-level gate is
   applied to a near-45 companion line instead; the exact-45 case gates
   interpolation and the absence of a hard-step run.
2. "every one of 8 azimuths has a partial pixel on the radial scan" - an integer
   radius centred on an integer pixel has hard cardinal edges (r47's accepted
   axis-aligned simplification). Transition checks use a 7x7 neighbourhood
   filtered by radial distance; all 8 azimuths then show 4-7 partial pixels.

Also: the brief says `tests/canvas_aa.c` has 11 cases; the file actually prints
**19** PASS lines. The regression run is reported as 19/19.

No raster bug was found; `lume_raster.h` was not modified.

## 2. Harness

`tests/canvas_aa_quality.c`: freestanding host C, includes `lume_raster.h`,
no LVGL, `-lm` for the azimuth trigonometry. 12 named gates, one PASS/FAIL line
each, `ALL CANVAS AA QUALITY GATES PASSED` trailer, exit 0/1. All thresholds are
named constants explained in the file header against the r47 8.8 fixed-point
feather model (`alpha` 0..256, 1 px feather, `hw = (width-1)/2`).

A negative control was run against a temporary broken copy of the header (line
feather alpha forced to 256): 2 gates FAILed and the harness exited 1, proving
the gate is not vacuous.

## 3. Per-op AA ledger

Audited all 9 `LUME_DRAW_*` values in `apply_canvas_draw` (`lume_ui_bridge.c`
~L976-1051); the switch has no omissions. CLEAR/RECT use `canvas_span` with no
AA by design (full reset / axis-aligned pixel-boundary edges). LINE/CIRCLE/ARC/
FILL_CIRCLE/FILL_ELLIPSE/ELLIPSE use the AA `lume_raster` path. TEXT uses an LVGL
draw layer with LVGL's own glyph AA. Retained paths and `CANVAS_BATCH` also go
through `lume_raster_line`, so there is no second non-AA stroke rasteriser.
Full table and reasons: `docs/KNOWN-SIMPLIFICATIONS.md`, section r239.

## 4. Verification evidence (raw output in artifacts/r239/)

| # | Check | Result | Artifact |
|---|---|---|---|
| 1 | new AA quality harness (gcc -std=c11 -Wall -Wextra -Werror, -lm) | 12/12 PASS, `QUALITY_EXIT=0` | `01-canvas-aa-quality.log` |
| 2 | existing `tests/canvas_aa.c` | 19 PASS lines, `CANVAS_AA_EXIT=0` | `02-canvas-aa-regression.log` |
| 3 | full `for t in tests/*.js` loop | 115 files, 0 hard FAIL, `TESTLOOP_DONE` | `03-all-tests.log` |
| 4 | `npm test --prefix tools/lume` | 87 tests / 86 pass / 0 fail / 1 skipped, `NPM_EXIT=0` | `04-npm-test.log` |
| 5 | 466/480 audits | round `ROUND_EXIT=0` (38 round apps, host geometry PASS, browser SKIP - Playwright unavailable); token `AUDIT apps=75 violations=0 accepted=163`, `TOKEN_EXIT=0` | `05-466-480-audits.log` |
| 6 | negative control (broken header) | 2 FAIL, `NEGATIVE_EXIT=1` | `06-negative-test.log` |
| 7 | firmware build | `BUILD_EXIT=0` | `07-firmware-build.log` |
| 8 | firmware size | `SIZE_EXIT=0`; IRAM 16384/16384 (100%, Remain 0), Flash Code 2,045,024 B, DIRAM 247,159 B, total image 3,039,627 B | `08-firmware-size.log` |
| 9 | threshold probes / dependency install | raw probes; `NPM_CI_EXIT=0` | `00-threshold-probes.log`, `00-npm-ci.log` |

The worktree firmware build ran from an empty `build/` directory: the first
invocation was cut off by the tool timeout at the link stage, the second
resumed from cache and completed green. IRAM is exactly at the 16384 hard line
(not over), unchanged by this test-only round. The 338 occurrences of the word
"FAIL" in the full test loop are inside PASS lines of negative/mutation
harnesses; zero `node` invocations exited non-zero.

## 5. Not claimed

Host pixel gates, a green build and `idf.py size` are not on-device acceptance.
AMOLED colour/greyscale perception, touch feel, board frame time, dirty-region
seams and all other board-level metrics stay deferred to board bring-up.
