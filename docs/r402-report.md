# r402 - Gallery coverage wave 2: host thumbnails for 24 more apps (square480)

Baseline: `dfab55ec` (r401 docs commit). This round works on `main`, commits
locally only, no push (controller round pushes). No firmware, runtime or app
source changed.

## 1. Background and baseline evidence

r397 built the host thumbnail pipeline (`scripts/capture_shots.js`), r399
re-captured the nine wrist reference apps on `round466`, and r401 added the
first 24 `square480` thumbnails (gallery with a shot 46 -> 70, missing 79 -> 55).
This round adds the next 24 on the same default `square480` profile.

Baseline was re-checked before editing. `git fetch origin` showed the remote
had advanced after r401:

```
$ git fetch origin && git log -1 --format='%H %s' HEAD && git log -1 --format='%H %s' origin/main
dfab55ec4e4d33a76630976c6d2864c8ad7ff4ed docs(r401): report, roadmap result and known simplifications
313724f8598dfd2bdff3f733dffdf86ce05df0c3 chore(fw-sync): publish latest firmware trio for browser esp32sim
$ git show --stat --format='%s' origin/main | head -5
chore(fw-sync): publish latest firmware trio for browser esp32sim
 website/wasm/fw/lume.json | 2 +-
 1 file changed, 1 insertion(+), 1 deletion(-)
$ git rebase origin/main    # fast-forward of the local branch; no force push
Successfully rebased and updated refs/heads/main.
313724f8598dfd2bdff3f733dffdf86ce05df0c3 chore(fw-sync): publish latest firmware trio for browser esp32sim
dfab55ec4e4d33a76630976c6d2864c8ad7ff4ed docs(r401): report, roadmap result and known simplifications
```

The remote commit only touched `website/wasm/fw/lume.json`, so there was no
conflict with the capture work.

Gallery coverage and capture table before editing:

```
$ node -e "const fs=require('fs');const c=[...fs.readFileSync('website/examples.html','utf8').matchAll(/data-app=\"([^\"]+)\"/g)].map(m=>m[1]);const miss=c.filter(a=>!fs.existsSync('website/assets/shots/'+a+'.webp'));console.log(c.length, miss.length, miss.slice(0,26).join(','))"
125 55 clock_round,dashboard_round,memory,golf,voice_assistant,spectrum_music,skycombat,flapdot,archive_view,vec_demo,controls_demo,device_monitor,web_config,ws_echo,list_reorder,list_swipe,frame_budget,bezier_picker,spring_tuner,compress_roundtrip,actionsheet_demo,text_field_demo,date_picker_demo,tabs_demo,range_slider_demo,spinner_demo
$ PLAYWRIGHT_MODULE=/tmp/pw/node_modules/playwright-core node scripts/capture_shots.js --check; echo "check_exit=$?"
app_manager: ok 460 x 460, 6220 B, colors=5955
... 31 more ok lines ...
storybook: ok 460 x 460, 5856 B, colors=6090
OK 33 thumbnails
check_exit=0
$ sed -n '41,100p' scripts/capture_shots.js
const CAPTURE = [
  { id: 'app_manager', marker: 'apps installed', seed: {...} },
  ...                                     // 9 round466 rows + 24 r401 square480 rows
  { id: 'sparkline_demo', marker: 'SPARKLINE DEMO' },
  { id: 'storybook', marker: 'STORYBOOK' },
];
```

The brief's `/tmp/pw` path no longer existed on this host. Fallback evidence:

```
$ find / -maxdepth 10 -type d -name playwright-core 2>/dev/null
/home/ubuntu/.npm-global/lib/node_modules/openfilm/node_modules/playwright-core
$ node -e "console.log(require('/home/ubuntu/.npm-global/lib/node_modules/openfilm/node_modules/playwright-core/package.json').version)"
1.61.1
$ ls ~/.cache/ms-playwright
chromium-1255 chromium_headless_shell-1255 ffmpeg-1013
$ ln -sfn .../chromium_headless_shell-1255 ~/.cache/ms-playwright/chromium_headless_shell-1228
$ ln -sfn .../chromium-1255 ~/.cache/ms-playwright/chromium-1228
```

Playwright 1.61.1 requests browser revision 1228 while the cache holds 1255;
the two cache symlinks let every browser gate run against the cached Chromium.
All commands below use `PLAYWRIGHT_MODULE=/home/ubuntu/.npm-global/lib/node_modules/openfilm/node_modules/playwright-core`.

## 2. What changed

### A. `scripts/capture_shots.js` - 24 CAPTURE rows and `captured_at`

Each marker was picked from `examples/<id>/app.js` and then confirmed as
startup-visible text by a temporary headless-Chromium DOM dump of `#device`
(no repo file changed for that probe). No app was skipped, so no app from the
backup pool was needed. No `seed` was needed for any app: all 24 mount with
static text/canvas on the host (no `lume.apps.entries()` dependency such as
`app_manager` has).

| app | marker | seed | skips / substitute reason |
|---|---|---|---|
| clock_round | `12` (static cardinal numeral; the digital time and the WiFi status are conditional) | - | - |
| dashboard_round | *(canvas)* | - | no DOM text; all content drawn on one Canvas |
| memory | `MEMORY` | - | - |
| golf | `GOLF` | - | - |
| voice_assistant | `LUME VOICE` | - | - |
| spectrum_music | `GAIN` | - | - |
| skycombat | *(canvas)* | - | no DOM text; entire scene drawn on one Canvas |
| flapdot | `FLAPDOT` | - | - |
| archive_view | `Archive Viewer` | - | - |
| vec_demo | `Vector Physics` | - | - |
| controls_demo | `CONTROLS DEMO` | - | - |
| device_monitor | `Device` | - | - |
| web_config | `Card settings` | - | - |
| ws_echo | `WebSocket echo` | - | - |
| list_reorder | `Grocery list` | - | - |
| list_swipe | `Grocery list` | - | - |
| frame_budget | `FRAME BUDGET` | - | - |
| bezier_picker | `CUBIC-BEZIER` | - | - |
| spring_tuner | `SPRING` | - | - |
| compress_roundtrip | `DEFLATE ROUNDTRIP` | - | - |
| actionsheet_demo | `ACTIONSHEET` | - | - |
| text_field_demo | `TEXT FIELD DEMO` | - | - |
| date_picker_demo | `DATE PICKER DEMO` | - | - |
| tabs_demo | `TABS DEMO` | - | - |

`dashboard_round` and `skycombat` had an empty `#device` `innerText` in the
startup probe; they use the r401 `canvas: true` path (wait for `#device canvas`)
and still pass the `>= 16` colour floor and 64 KiB budget. The other 22 use
text markers, which take priority whenever visible text exists.

The brief states that `captured_at` is written by the script, but r401's code
did not emit that field. One line was added to the shot record:
`captured_at: new Date().toISOString()`. All 24 new manifest entries were then
re-captured in four batches of six so the field is populated by the script, not
patched into JSON by hand. No gate assertion was loosened.

### B. Manifest and gallery

24 new `website/assets/shots/<id>.webp` (460x460, quality 88, 2454-12064 B in
the final capture, all inside the 64 KiB budget). Each new manifest entry has
`device: "square480"`, `source_sha256`, `captured_at`, `captured_with`,
`captured_size` and the webp digest. `python3 scripts/gen_examples_gallery.py`
regenerated `website/examples.html`: every new card has the
`host sim 480 square` pill, the `480x480 square panel` alt fragment and
`data-shot-device="square480"`. The generator was run twice; the second run
left `git diff` unchanged and `--check` reported the gallery up to date.
`website/assets/style.css` was not touched.

### C. Gates

No gate file needed a change: `tests/gallery_shots.js`,
`tests/simulator_round_verify.js` and `tests/gallery/verify.js` all stayed green
against the wider manifest/card set. Commit C was therefore not created.

### D. Docs

This report, the `docs/roadmap.md` result line and the
`docs/KNOWN-SIMPLIFICATIONS.md` r402 section. No milestone checkbox changed.

## 3. Verification (raw output)

After capturing all 24, the gallery count and manifest fields:

```
$ node -e "...count data-app vs shots..."
125 31 range_slider_demo,spinner_demo,prefs_demo,accordion_demo,perf_jsstats,badge_pill_demo,tooltip_demo,skeleton_demo,icon_button_demo,card_demo
$ node -e "...check new manifest entries..."
new entries 24 all square480 true all sha true all captured_at true
square480 total 48 round466 total 9
```

Single-app trial before the batches:

```
$ PLAYWRIGHT_MODULE=... node scripts/capture_shots.js clock_round; echo "exit=$?"
captured clock_round: 960x960 -> 460x460, 8440 B, colors=9362
manifest 34 entries -> website/assets/shots/manifest.json
exit=0
$ identify -format '%f %wx%h colors=%k bytes=%b\n' website/assets/shots/clock_round.webp
clock_round.webp 460x460 colors=9362 bytes=8440B
```

Batched capture runs (the final re-capture after adding `captured_at`; one line
per app, sizes and colour counts are the blank-frame proof):

```
captured clock_round: 960x960 -> 460x460, 8588 B, colors=9224
captured dashboard_round: 960x960 -> 460x460, 6624 B, colors=6013
captured memory: 960x960 -> 460x460, 10082 B, colors=8819
captured golf: 960x960 -> 460x460, 3588 B, colors=4095
captured voice_assistant: 960x960 -> 460x460, 4780 B, colors=5606
captured spectrum_music: 960x960 -> 460x460, 5010 B, colors=5764
captured skycombat: 960x960 -> 460x460, 12064 B, colors=9836
captured flapdot: 960x960 -> 460x460, 3072 B, colors=3110
captured archive_view: 960x960 -> 460x460, 6170 B, colors=5542
captured vec_demo: 960x960 -> 460x460, 3800 B, colors=3796
captured controls_demo: 960x960 -> 460x460, 6686 B, colors=6447
captured device_monitor: 960x960 -> 460x460, 9606 B, colors=8385
captured web_config: 960x960 -> 460x460, 2454 B, colors=2255
captured ws_echo: 960x960 -> 460x460, 3408 B, colors=3500
captured list_reorder: 960x960 -> 460x460, 5968 B, colors=5961
captured list_swipe: 960x960 -> 460x460, 3282 B, colors=3879
captured frame_budget: 960x960 -> 460x460, 7946 B, colors=8067
captured bezier_picker: 960x960 -> 460x460, 8462 B, colors=9274
captured spring_tuner: 960x960 -> 460x460, 6952 B, colors=8157
captured compress_roundtrip: 960x960 -> 460x460, 7154 B, colors=6301
captured actionsheet_demo: 960x960 -> 460x460, 10080 B, colors=8425
captured text_field_demo: 960x960 -> 460x460, 4636 B, colors=4425
captured date_picker_demo: 960x960 -> 460x460, 5942 B, colors=6506
captured tabs_demo: 960x960 -> 460x460, 4248 B, colors=4609
manifest 57 entries -> website/assets/shots/manifest.json
```

The known r401 quirk was handled by batching: `--check` returned exit 1 with
17, 11 then 5 `missing from manifest` lines for the not-yet-captured apps while
the table was only partly filled, and exit 0 with `OK 57 thumbnails` once the
last batch wrote the manifest. No marker timed out.

```
$ PLAYWRIGHT_MODULE=... node scripts/capture_shots.js --check; echo "exit=$?"
app_manager: ok 460 x 460, 6220 B, colors=5955
... 55 more ok lines ...
tabs_demo: ok 460 x 460, 4248 B, colors=4609
OK 57 thumbnails
exit=0
$ python3 scripts/gen_examples_gallery.py
wrote website/examples.html: 125 cards from build.mjs + page.js
thumbnails (94): counter, clock, clock_round, dashboard_round, games_snake, games_2048, games_breakout, games_tetris, mario, game_of_life ...
hardware-annotated cards (13): compass, golf, particles, voice_assistant, spectrum_music, plasma, skycombat, image_gallery, adc_meter, settings, minigolf, storybook, device_monitor
$ python3 scripts/gen_examples_gallery.py            # second run: same diff stat, no new changes
$ python3 scripts/gen_examples_gallery.py --check; echo "exit=$?"
examples.html gallery up to date (125 cards)
exit=0
```

Gates (raw output):

```
$ python3 scripts/check_website.py
examples.html gallery up to date (125 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base dfab55ec, 4/4 files ok)
API: 251 catalog entries, 251 type declarations, 41 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
$ node tests/gallery_shots.js
PASS manifest lists 57 host-rendered reference shots with provenance
PASS 57 thumbnails are square webp, <= 65536 B, digest-locked
PASS capture_shots --check confirms every shot is newer than its sources
PASS gallery embeds 57 reference thumbnails
PASS 2 legacy esp32sim shots preserved
PASS 9 round + 48 square shots record their device and the gallery card declares it
ALL GALLERY_SHOTS TESTS PASSED
exit=0
$ node tests/simulator_round_verify.js; echo "exit=$?"
PASS scripts exist
PASS unknown device exits 2
PASS device plans
PASS env fallback
PASS markers match capture_shots
PASS gallery HTML contract
PASS gallery gate skips cleanly
simulator round verify: all cases PASS
exit=0
$ PLAYWRIGHT_MODULE=... node tools/gallery/verify.js
PASS gallery round cards 9/9 device=round466 tag="host sim 466 round" alt~="466x466 round panel"
PASS gallery round card screenshot=artifacts/r400/gallery-round-card.png
  card assets/shots/wordring.webp 460x460 radius=50% pill="host sim 466 round"
  card assets/shots/files.webp 460x460 radius=50% pill="host sim 466 round"
  card assets/shots/crypto_check.webp 460x460 radius=50% pill="host sim 466 round"
  card assets/shots/settings.webp 460x460 radius=50% pill="host sim 466 round"
  card assets/shots/wordle.webp 460x460 radius=50% pill="host sim 466 round"
  card assets/shots/app_manager.webp 460x460 radius=50% pill="host sim 466 round"
  card assets/shots/inbox_swipe.webp 460x460 radius=50% pill="host sim 466 round"
  card assets/shots/contacts_list.webp 460x460 radius=50% pill="host sim 466 round"
  card assets/shots/contacts_card.webp 460x460 radius=50% pill="host sim 466 round"
exit=0
$ for f in tests/*.js; do node "$f" >/tmp/r402-$$.out 2>&1 || echo "FAIL $f"; done; echo DONE
DONE
$ npm test --prefix tools/lume 2>&1 | tail -4
# pass 121
# fail 0
# cancelled 0
# skipped 0
$ node tools/lume/lume.js contract 2>&1 | tail -2
contract: 0 problem(s) across 41 namespaces (115 JS, 283 d.ts, 0 warning(s))
props-drift (r382): 51 shell component(s) checked (27 forward whole props to helpers and are skipped), 0 with declared-unread props
$ node tests/design_token_audit.js --check 2>&1 | tail -2
PASS design-token-audit --check: 0 unaccepted violations across 125 apps (accepted=129)
     exemption baseline: matches committed baseline (7 rule(s))
$ node tests/wearable-spec-audit.js --check 2>&1 | tail -4
padding <8px (0 < pad < 8, first 20):
PASS wearable-spec-audit: 0 violations across 125 apps
$ git diff --stat -- firmware/ sdkconfig* runtime/ examples/
$ git status --short --untracked-files=no
```

Both final commands produced no output: the zero-diff scope is clean and the
worktree is clean after the split commits.

Commits (local only, nothing pushed):

```
6994583d feat(r402): capture host thumbnails for the second coverage wave
b0f4ab13 chore(r402): regenerate the gallery
```

## 4. Deferred / not done

- No `idf.py build`, esp32sim or board acceptance; the disk is ~94% full
  (3.1 G free on `/`), so all evidence is DOM/CSS host rendering in headless
  Chromium. It cannot prove LVGL metrics, colour or touch feel on the AMOLED
  panel.
- 31 of 125 cards still lack a thumbnail (was 55). The next wave starts at
  `range_slider_demo`; apps needing network/TF/hardware may have to be skipped
  in favour of the backup pool.
- `dashboard_round` and `skycombat` are gated by a canvas node plus the colour
  floor rather than by visible text, so their marker proves "a canvas painted"
  rather than "this specific label is on screen". `clock_round` uses the static
  `12` numeral because its time and WiFi strings change at runtime.
- A capture run that aborts mid-batch still loses the manifest rows of the
  entries that succeeded earlier in that run (the manifest is written once at
  the end); the webp files remain and `--check` reports the entry as missing.
  Batches of six were used here and no marker timed out.
- `--check` hashes `app.js` and the imported runtime module only; a prelude or
  renderer change does not invalidate a shot. It also does not hash the
  device profile or `captured_at`.
- The Playwright/browser-version mismatch was resolved with cache symlinks
  outside the repo; on a fresh host the browser revision must match the
  installed `playwright-core`, or the browser gates cannot run.
- Milestone checkboxes untouched.
