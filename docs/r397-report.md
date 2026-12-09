# r397 - Reference thumbnails re-rendered on the host, with provenance and a freshness gate

## 1. Background and baseline

`docs/KNOWN-SIMPLIFICATIONS.md` and the r392-r396 reports carried one debt for five rounds: the
example gallery (`website/examples.html`) still showed pre-redesign thumbnails for the wrist apps.
Measured at dispatch:

```
$ git rev-parse HEAD
7b90eb9a...   # docs(r396): report, roadmap result and known simplifications
$ git status -sb | head -1
## main...origin/main          # HEAD == origin/main, no ahead/behind

$ git cat-file -s HEAD:website/assets/shots/app_manager.webp     # committed 2026-11-27
990
$ git cat-file -s HEAD:website/assets/shots/files.webp
1898
$ git cat-file -s HEAD:website/assets/shots/settings.webp
3306
$ git ls-tree -r --name-only HEAD website/assets/shots | grep -c .
37            # contacts_list, contacts_card, inbox_swipe, wordle, wordring, crypto_check absent
```

So three of the nine redesigned apps showed a pre-r384 UI (the app_manager/files/settings shots were
tiny stubs, 990-3306 B), and six had no thumbnail at all. 125 cards, 37 images.

Dispatch note (honesty): the round started at 05:04 and the hy4free pool answered `429 ... resets
2026-12-10 22:05:06 UTC+8` on the first request. As already documented for r125/r395, the engine kept
working anyway and produced the pipeline, the nine captures, the harness and the regenerated gallery
between 05:06 and 05:11 before exiting 0 without commits or docs. The controller round finished the
provenance wording, wrote this report/roadmap/known-simplifications, ran every gate below, and
committed locally. The thumbnails in this commit are the engine's 05:07 host captures, and
`capture_shots.js --check` re-verifies their source hashes against the current `app.js` files.

## 2. Before / after per app

All nine are 460x460 webp, quality 88, budget 64 KB. `colors` is ImageMagick `%k` on the final webp.

| id | before | after | bytes | colors |
|---|---|---|---|---|
| app_manager | 990 B stub (pre-r384 UI) | host render | 4426 | 5213 |
| files | 1898 B stub (pre-r386 UI) | host render | 4308 | 5165 |
| settings | 3306 B stub (pre-r391 UI) | host render | 5506 | 4852 |
| contacts_list | absent | host render | 4978 | 5492 |
| contacts_card | absent | host render | 3872 | 4642 |
| inbox_swipe | absent | host render | 4626 | 4873 |
| wordle | absent | host render | 6158 | 6237 |
| wordring | absent | host render | 4720 | 5261 |
| crypto_check | absent | host render | 8322 | 7018 |

Gallery: 46 thumbnails over 125 cards (37 legacy esp32sim frames kept as-is + 9 host renders).
Visual sanity check (vision pass on the produced files) confirms real wrist layouts: `app_manager`
shows the 3-dot pager, a `Counter / id: counter / 3 apps installed` card and the 72px
`< HOME` / `UNINSTALL` / `NEXT` row; `settings` shows the r391 grouped-card layout
(`WIRELESS` -> Wi-Fi OFF / Bluetooth OFF, `SYSTEM` below).

## 3. Pipeline (`scripts/capture_shots.js`)

- **One app at a time**: `spawn(node, tools/simulator/sim.js examples/<id>/app.js)` with
  `LUME_SIM_PORT`, waits for `Host Simulator http://...`, then Playwright
  (`PLAYWRIGHT_MODULE` or `playwright`) opens the page at `deviceScaleFactor: 2`.
- **Marker assertion before capture**: every entry declares a literal that must be on screen
  (`app_manager` -> `apps installed`, `files` -> `demo.txt`, `inbox_swipe` -> `Build green`,
  `wordle` -> `DAY #`, `wordring` -> `STREAK`, `crypto_check` -> `Crypto Check`,
  `contacts_list`/`contacts_card` -> `Alice Chen`, `settings` -> `Settings`). A wrong-app or blank
  frame fails the marker wait instead of being written.
- **Blank-frame guard**: `identify -format '%w %h %k'` on the PNG; fewer than 16 quantized colors is
  a hard error. No silent placeholder shots (the brief forbids fake images).
- **Store seed for `app_manager`**: `tools/simulator/sim.js` gained an opt-in
  `LUME_SIM_APPS` JSON seed passed to `runApp`, used only by the capture script, so an app that reads
  `lume.apps.entries()` renders real rows. Unset in normal use, so every existing harness keeps the
  empty store (verified by the full `tests/*.js` sweep).
- **Normalisation**: `convert <png> -resize 460x460! -quality 88 <id>.webp`, then the byte budget
  (<= 64 KB) and color floor are re-checked on the webp itself. PNGs only live in `/tmp/lume-shots`.
- **Manifest** `website/assets/shots/manifest.json`: per id `w/h`, `bytes`, `webp_sha256`,
  `source_sha256` (`examples/<id>/app.js`), `runtime_sha256` when the app imports
  `runtime/wrist.js` or `runtime/shell.js`, `captured_with: "tools/simulator"`, `captured_size`,
  `colors`. The 37 legacy esp32sim frames are deliberately not described by it.
- **Freshness gate**: `node scripts/capture_shots.js --check` is pure Node (no browser): it recomputes
  the source/runtime digests, re-hashes the webp and prints `<id>: stale (app.js changed)` /
  `stale (thumbnail replaced)` with exit 1. Proven load-bearing this round by appending one byte to
  `examples/settings/app.js`: `settings: stale (app.js changed)` / `STALE 1`, exit 1; the file was
  restored byte-identically (`cmp` clean, `git status` clean).
- **Provenance wording**: `scripts/gen_examples_gallery.py` now reads the manifest and, for those
  nine ids only, emits `alt="... - rendered in the host simulator"` and a `host sim` tag; every other
  card keeps the true `real firmware rendered by esp32sim` wording. The gallery header badge became
  "Real firmware or host-simulator renders - not mockups" and the `shot` filter pill became
  "with screenshots". No structure, data-en/data-zh mechanics or generator drift checks were changed.

## 4. Verification (raw)

```
$ node scripts/capture_shots.js --check
app_manager: ok 460 x 460, 4426 B, colors=5213
contacts_list: ok 460 x 460, 4978 B, colors=5492
contacts_card: ok 460 x 460, 3872 B, colors=4642
files: ok 460 x 460, 4308 B, colors=5165
inbox_swipe: ok 460 x 460, 4626 B, colors=4873
wordle: ok 460 x 460, 6158 B, colors=6237
wordring: ok 460 x 460, 4720 B, colors=5261
crypto_check: ok 460 x 460, 8322 B, colors=7018
settings: ok 460 x 460, 5506 B, colors=4852
OK 9 thumbnails
exit=0

$ node scripts/capture_shots.js --check          # negative control, settings app.js +1 byte
settings: stale (app.js changed)
STALE 1
exit=1

$ node tests/gallery_shots.js
PASS manifest lists 9 host-rendered reference shots with provenance
PASS 9 thumbnails are square webp, <= 65536 B, digest-locked
PASS capture_shots --check confirms every shot is newer than its sources
PASS gallery embeds 9 reference thumbnails
PASS 2 legacy esp32sim shots preserved
ALL GALLERY_SHOTS TESTS PASSED
exit=0

$ python3 scripts/gen_examples_gallery.py --check
examples.html gallery up to date (125 cards)
exit=0                                     # generator run twice; second run byte-identical

$ python3 scripts/check_website.py
FW manifest: website/wasm/fw/lume.json (base b123ca54, 4/4 files ok)
API: 251 catalog entries, 251 type declarations, 41 function namespaces
API missing: none / invented: none / duplicates: none / signatures not found: none

$ node tests/wearable-spec-audit.js --check
PASS wearable-spec-audit: 0 violations across 125 apps
exit=0

$ node tools/lume/lume.js check examples/settings --no-emu
RESULT: PASS (7 steps, 0 failed; exit 0)

$ npm test --prefix tools/lume
# tests 121 / # pass 121 / # fail 0

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 41 namespaces (115 JS, 283 d.ts, 0 warning(s))
props-drift (r382): 51 shell component(s) checked ... 0 with declared-unread props

$ for f in tests/*.js; do node "$f" >/tmp/r397-sweep.out 2>&1 || echo "FAIL $f"; done; echo DONE
DONE                                       # 0 FAIL on the committed tree

$ git diff --stat -- firmware/ sdkconfig* runtime/
                                           # empty
$ git status --short --untracked-files=no
                                           # empty after the docs commit
```

The only failures seen before committing were the two cleanliness guards
(`tests/r381_docs_freshness.js`, `tests/r383_design_guard.js`), which by design require a clean
working tree; both pass after the commits above.

## 5. Unverified / deferred

- **Host renderer is not LVGL**: `tools/simulator` renders the same prelude through a DOM/CSS
  backend, not the CO5300 framebuffer. Layout, glyph metrics, anti-aliasing and AMOLED colour
  handling can differ from the device. These images are honest about being host renders (manifest +
  alt/tag + badge) but they are not board captures.
- **No firmware/board evidence**: no `idf.py build`, no esp32sim run, no panel in the loop this round
  (disk ~90%, 4.9 G free). Nothing on-device changed: `firmware/`, `sdkconfig*` and `runtime/` are
  untouched.
- **83 apps still have no thumbnail** (46 of 125 cards carry one). The pipeline is table-driven, so
  extending coverage is adding rows to `CAPTURE`, but each new row needs a stable on-screen marker and
  a real render check.
- **Staleness is source-based only**: `--check` compares hashes of `app.js` and the imported runtime
  module. A visual regression caused by a prelude/theme change inside `firmware/.../prelude` or by the
  host renderer itself will not be flagged until the shots are re-captured.
- **Capture requires ImageMagick `convert`/`identify`** (used for the webp encode and the colour
  count); on a host without them the script fails loudly rather than falling back to a different
  encoder.
- Thumbnails for the other wrist apps keep their legacy esp32sim provenance tag; the gallery now shows
  two provenance tags, which is intended.
