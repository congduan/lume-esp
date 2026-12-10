# r401 — Gallery coverage wave 1: host thumbnails for 24 more apps (square480)

Baseline: `975cd1ed` (`r400` docs commit, `origin/main`). Controller round: both
engines were exhausted at dispatch (CodeBuddy hy4free 429 until
`2026-12-10 22:05:06 UTC+8`, agy `RESOURCE_EXHAUSTED`, quota resets in ~71 h), so
the brief was implemented by the controller. No model switch, no paid engine.

## 1. Why this round

r397 built the host thumbnail pipeline (`scripts/capture_shots.js`: marker
assertion, blank-frame guard, manifest hashes, `--check` staleness gate), r398
added the device profiles, r399 re-captured the nine wrist reference apps on
`round466` and r400 gated both browser paths. Every one of those reports defers
the same thing: the remaining gallery cards have no thumbnail.

Baseline evidence before editing:

```
$ node -e "...count data-app vs website/assets/shots/<id>.webp..."
cards 125 missing 79
$ PLAYWRIGHT_MODULE=/tmp/pw/node_modules/playwright-core node scripts/capture_shots.js --check
OK 9 thumbnails
$ grep -n "SHOT_DEVICE_LABEL" -A3 scripts/gen_examples_gallery.py
114:SHOT_DEVICE_LABEL = {
115:    'round466': ('466 round', '466x466 round panel'),
116:    'square480': ('480 square', '480x480 square panel'),
$ sed -n '41,52p' scripts/capture_shots.js      # CAPTURE = 9 rows, all round466 markers
```

So the gallery generator already understood `square480`; only the capture table
and the manifest were missing entries.

## 2. What changed

### A. `scripts/capture_shots.js` — 24 CAPTURE rows + a canvas-only marker path

New rows (all on the default `square480` profile):

| app | marker | seed |
|---|---|---|
| luna | *(canvas)* | - |
| minesweeper | `MINESWEEPER` | - |
| fishtank | *(canvas)* | - |
| particles | `FLUID PARTICLES` | - |
| spectrum | `LIVE SPECTRUM` | - |
| plasma | *(canvas)* | - |
| skyfire | `SKYFIRE` | - |
| aurora_clock | *(canvas)* | - |
| adc_meter | `ADC Voltmeter` | - |
| img_view | `Image Scale` | - |
| hr_monitor | `HR MONITOR` | - |
| keyboard_demo | `ASCII QWERTY` | - |
| timer_kit | *(canvas)* | - |
| control_center | `Control Center` | - |
| launcher_grid | `Clock` | - |
| minigolf | `MINI GOLF` | - |
| ipod_music | `LUME MUSIC` | - |
| color_demo | `COLOR STUDIO` | - |
| fitness | *(canvas)* | - |
| simon | `SIMON` | - |
| ai_chat | `Lume AI` | - |
| fluid_sph | `SPH FLUID` | - |
| sparkline_demo | `SPARKLINE DEMO` | - |
| storybook | `STORYBOOK` | - |

Markers are literals that exist on the first frame and never depend on a clock,
a sensor or a random seed. No app source was changed to suit a screenshot.

Six apps (luna, fishtank, plasma, timer_kit, fitness, aurora_clock) render only
into a Canvas and expose no DOM text, so the text marker could never match. They
use the new `canvas: true` row, which waits for a `#device canvas` node; the
existing colour-count floor (`>= 16` colours) and the 64 KiB budget still reject
blank or broken frames. `aurora_clock` first used `AURORA`, but that string only
appears when the wall clock is valid (it is `acSyncStatus()` on the host), so it
was moved to the canvas path after the marker timed out — recorded here so the
trap is not repeated.

### B. Manifest / gallery

24 new `website/assets/shots/<id>.webp` (460x460, quality 88, 3126-16758 B, all
inside the 64 KiB budget), each manifest entry records `device: "square480"`,
`captured_with: "tools/simulator"`, `captured_size: "960x960"`, the app source
hash and the webp digest. `python3 scripts/gen_examples_gallery.py` regenerated
`website/examples.html`: the new cards get the `host sim 480 square` pill, the
`480x480 square panel` alt fragment and `data-shot-device="square480"`.

### C. Gates widened (semantics upgraded, nothing dropped)

- `tests/gallery_shots.js`: the manifest assertion was "ids == the nine
  reference apps" — it now requires the reference set to be present and checks
  every entry (provenance, device id, webp size, digest, `--check` freshness)
  instead of only the nine. The device assertion became "reference apps are
  `round466`, every other manifest entry is `square480`", and the card check
  reads a round card and a square card separately.
- `tests/simulator_round_verify.js`: case 6 used to require exactly nine
  `data-shot-device` cards, all `round466`. It now accepts any registered device
  id, keeps "the nine round cards are exactly the reference set", and adds
  "square cards == square manifest entries" plus per-device pill/alt fragments.
  Every old assertion is still enforced for the round set.

### D. Docs

This report, the `docs/roadmap.md` result line and the
`docs/KNOWN-SIMPLIFICATIONS.md` r401 section. No milestone checkbox changed.

## 3. Verification (raw output)

Baseline/after counts:

```
$ node -e "...count data-app vs shots..."
cards 125 missing 55
```

Capture freshness gate (all 33):

```
$ PLAYWRIGHT_MODULE=/tmp/pw/node_modules/playwright-core node scripts/capture_shots.js --check
app_manager: ok 460 x 460, 6220 B, colors=5955
...
storybook: ok 460 x 460, 5856 B, colors=6090
OK 33 thumbnails
check_exit=0
```

Capture run (one line per app, sizes/colour counts are the blank-frame proof):

```
captured luna: 960x960 -> 460x460, 3734 B, colors=2848
captured minesweeper: 960x960 -> 460x460, 7618 B, colors=3195
captured fishtank: 960x960 -> 460x460, 3530 B, colors=7530
captured particles: 960x960 -> 460x460, 12022 B, colors=12949
captured spectrum: 960x960 -> 460x460, 4486 B, colors=3537
captured plasma: 960x960 -> 460x460, 6532 B, colors=18412
captured skyfire: 960x960 -> 460x460, 3126 B, colors=2617
captured aurora_clock: 960x960 -> 460x460, 5956 B, colors=7874
captured adc_meter: 960x960 -> 460x460, 7300 B, colors=6076
captured img_view: 960x960 -> 460x460, 5804 B, colors=5889
captured hr_monitor: 960x960 -> 460x460, 6588 B, colors=7290
captured keyboard_demo: 960x960 -> 460x460, 7968 B, colors=7397
captured timer_kit: 960x960 -> 460x460, 9546 B, colors=8741
captured control_center: 960x960 -> 460x460, 7020 B, colors=6753
captured launcher_grid: 960x960 -> 460x460, 10620 B, colors=14362
captured minigolf: 960x960 -> 460x460, 6540 B, colors=4940
captured ipod_music: 960x960 -> 460x460, 6798 B, colors=6895
captured color_demo: 960x960 -> 460x460, 6814 B, colors=14023
captured fitness: 960x960 -> 460x460, 16758 B, colors=20108
captured simon: 960x960 -> 460x460, 3782 B, colors=4876
captured ai_chat: 960x960 -> 460x460, 8546 B, colors=8083
captured fluid_sph: 960x960 -> 460x460, 6056 B, colors=5700
captured sparkline_demo: 960x960 -> 460x460, 13224 B, colors=13995
captured storybook: 960x960 -> 460x460, 5856 B, colors=6090
manifest 33 entries -> website/assets/shots/manifest.json
```

Visual QA: a 24-tile contact sheet of the new shots was rendered and inspected;
every tile shows the expected app UI (no blank/black/noise frames, no duplicates,
no mislabeled tiles).

Gates:

```
$ node tests/gallery_shots.js
PASS manifest lists 33 host-rendered reference shots with provenance
PASS 33 thumbnails are square webp, <= 65536 B, digest-locked
PASS capture_shots --check confirms every shot is newer than its sources
PASS gallery embeds 33 reference thumbnails
PASS 2 legacy esp32sim shots preserved
PASS 9 round + 24 square shots record their device and the gallery card declares it
ALL GALLERY_SHOTS TESTS PASSED

$ node tests/simulator_round_verify.js
PASS scripts exist
PASS unknown device exits 2
PASS device plans
PASS env fallback
PASS markers match capture_shots
PASS gallery HTML contract
PASS gallery gate skips cleanly
simulator round verify: all cases PASS

$ PLAYWRIGHT_MODULE=/tmp/pw/node_modules/playwright-core node tools/gallery/verify.js
PASS gallery round cards 9/9 device=round466 tag="host sim 466 round" alt~="466x466 round panel"
PASS gallery round card screenshot=artifacts/r400/gallery-round-card.png
exit=0

$ python3 scripts/gen_examples_gallery.py --check   # examples.html gallery up to date (125 cards), exit 0
$ python3 scripts/check_website.py                 # HTML pages: 8; API 251/251; exit 0
$ npm test --prefix tools/lume                     # # fail 0 (121 tests)
$ node tools/lume/lume.js contract                 # 0 problem(s) across 41 namespaces
$ node tests/design_token_audit.js --check         # 0 unaccepted violations across 125 apps
$ git diff --stat -- firmware/ sdkconfig* runtime/ examples/   # empty
```

`tests/*.js` sweep on the committed tree: 0 FAIL (on the pre-commit dirty tree
`tests/r383_design_guard.js` and `tests/r381_docs_freshness.js` are red by
design — the first only allows r383's own files to drift, the second regenerates
`examples.html` and compares it with the worktree; both were re-run green after
the split commits).

## 4. Deferred / not done

- No `idf.py build`, esp32sim or board acceptance (disk ~91%, 4.7 G free). All
  evidence here is DOM/CSS host rendering; it cannot prove LVGL metrics, colour
  or glyph fidelity on the AMOLED panel.
- 55 of 125 cards still have no thumbnail (was 79). The remaining apps are
  coverage wave 2+.
- `--check` hashes `app.js` and the imported runtime module only; a prelude or
  renderer change does not invalidate a shot.
- A capture run that aborts mid-batch loses the manifest writes of the entries
  that already succeeded in that run (the manifest is written once at the end);
  the webp files remain, and `--check` then reports the entry as missing. This
  happened once here (`skyfire`) and was fixed by re-running that single app.
- Six pure-canvas apps are gated by a canvas node + colour floor rather than
  visible text, so their marker is weaker than the text-marker apps.
- Milestone checkboxes untouched. Commits local only; the controller pushed them.
