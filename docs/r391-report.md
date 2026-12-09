# r391 — `settings` NATIVE-FIX density pass (app layer only, zero firmware/runtime changes)

## §1 Background and verified baseline

`docs/r384-paradigm-disposition.md` lists `settings` as **NATIVE-FIX / P2** ("settings is native, just 2-3 grouped cards of 2-3 items per screen"). This round does **density + cardization only** — no paradigm change, no one-object-per-screen rule, no control deletion. The hard architectural constraint is that the device `Canvas.text` primitive accepts **14px only** (`firmware/components/lume-engine/prelude/prelude.js`, "canvas text supports 14px"), so raising 12/16px canvas copy to >=20px requires **native `Text`/`Button` nodes**, which competes with `LUME_MAX_NODES = 128`.

Before editing, `git fetch origin` showed `HEAD == origin/main == cb0cf15e56cd15b73c61a8dfb1319486ec5918df` on a clean `main`. Required probes (raw):

```text
$ wc -l examples/settings/app.js                          -> 1461
$ grep -n "import '../../runtime/shell.js'" examples/settings/app.js -> 149:import '../../runtime/shell.js';
$ grep -o "fontSize: [0-9]*" examples/settings/app.js | sort | uniq -c
     11 fontSize: 12
     10 fontSize: 16
      7 fontSize: 20
$ grep -n "pageNodes\." examples/settings/app.js
  996:pageNodes.menu   1113:pageNodes.wifi   1181:pageNodes.scan
  1271:pageNodes.bt    1409:pageNodes.general
$ grep -n "padding: 76" examples/settings/app.js -> 1419: padding: 76
$ node -e '...runApp(bundle)...create messages' -> bundle bytes: 481041
                                                   nodes: 116 {"Text":16,"Button":53,"View":28,"Canvas":19}
$ node tests/wearable-spec-audit.js --json (settings)
  {"typeLevels":3,"fontSizes":[12,16,20],"radii":[10,12,17,226],"minPad":0,"thinPads":[]}
$ node tests/wearable-spec-audit.js --check -> exit 0 (125 apps, 0 violations)
```

Note: the task brief's "28 View + 16 Text + 53 Canvas + 19 Button" had Canvas/Button swapped; the actual `create` kind tuple is `0=View, 1=Text, 2=Button, 3=Canvas`, so the baseline is **53 Button + 19 Canvas**.

### Node budget experiment (done before the full rewrite)

A one-page patch converted `menu` from 20 nodes (View+Image+Text rows plus 3 micro-label canvases and 4 trailing toggle canvases) to a 15-node 3-card tree, counted through `tests/lib/prelude_runner` with `pageNodes` exposed and each page rooted by `__r206Go()`. The remaining five pages were then migrated within the measured headroom. Final per-page `create` counts:

| Subtree | r390 before | r391 after | Delta | Structure after |
|---|---:|---:|---:|---|
| menu | 20 | 15 | -5 | 3 cards (WIRELESS / SYSTEM / ABOUT) x 2 rows |
| wifi | 10 | 12 | +2 | NETWORK card x 3 rows; SAVED card = List + hint |
| scan | 8 | 11 | +3 | ACTION card x 2 rows; NEARBY card = List + hint |
| bt | 9 | 11 | +2 | RADIO card x 2 rows; IDENTITY card x 2 items |
| general | 21 | 25 | +4 | SOUND / SERVICE / DEVICE cards (3 items each) |
| keyboard overlay | 42 | 42 | 0 | 4 rows x 36 keys, unchanged by contract |
| root / bezel / wrapper | 6 | 6 | 0 | `padding: 76` safe square unchanged |
| **static total** | **116** | **122** | **+6** | **<= 128 (6 slots headroom)** |

Each additional native `Text` replaced a 14px `c.text` line; the 15 obsolete top-level canvases (4 trailing toggles, battery complication, 3 wifi, 2 scan, 3 BT, 2 general) were deleted rather than left orphaned, which is why the total rose only +6 despite nine new card Views. Two virtualized `List`s still add <= ~20 visible rows worst case, as before.

## §2 Before / after

| Dimension | r390 baseline | r391 |
|---|---|---|
| fontSizes (source audit) | `[12, 16, 20]` (typeLevels 3) | `[20, 28]` (typeLevels 2) |
| fontSize literals | 12 x11, 16 x10, 20 x7 | 20 x17, 28 x7 |
| canvas `c.text` lines | 15 (title/status/SSID/RSSI/name/VOLUME/telemetry) | 1 decorative `drawCapsule` bar only |
| main copy | 12-16px canvas text or small native Text | native Button/Text at 20/28px |
| clickable row height | 48px (menu/actions) / 52px (list rows) | 72px everywhere except keyboard keys |
| cards per page | 1 hero + loose rows (0 real card Views) | 2-3 View cards per page, 2-3 items each |
| page scroll | `scroll: 'none'` | `scroll: 'vertical', scrollbar: 'auto'` per page |
| static nodes | 116 | 122 (<=128) |
| source lines | 1461 | 1083 |
| bundle (`lume check`) | 239420 B | 226834 B |
| bundle (raw esbuild, node -e) | 481041 B | 462221 B |
| ASCII | yes | yes |

Geometry: the existing `__lumeScreen` r230 shim (`__A_*` wrappers) is retained — on a 466 round panel it maps the 480-logical canvas by `466/480`, on a 480 square panel it is a no-op. `root` keeps `padding: 76` (with the shim, ~74 physical px on round), placing the 328-logical content box inside the `[76, 404]` safe square; card width is 320 logical inside that box. Page index mapping is unchanged: menu=0, wifi=1, bt=2, general=3, scan=4.

Nothing was removed from the five-page business surface: WiFi add/scan/connect/forget/disconnect, BLE advertise/stop/rename, volume +/- with persisted value, OTA status + token rotation, NTP sync, battery/storage/telemetry, sleep, and power-off. The `import '../../runtime/shell.js'` line (now line 148) and all three `typeof shell.Dialog !== 'function'` guards with ASCII fallbacks are intact, as are the verbatim OTA row (`title: 'New token', onPress: rotateOtaToken`), reboot row (`rebootNote() === '' ? 'Restart the device' : rebootNote()`) and power button (`return powerNote() === '' ? 'Power off' : powerNote();`) strings.

## §3 Harness changes (old -> new)

- **New `tests/settings_layout.js`** (18 PASS cases + final banner): source font scale/padding/ASCII/import/Dialog guards/verbatim row contracts; live `ATTR_TEXT_FONT` >=20 on all 52 font-bearing nodes; 25 clickable Buttons >=72px with the 36 keyboard keys kept at 48px as the sole documented exception; per-page 2-3 cards and 2-3 items (menu 3/6, wifi 2/5, scan 2/4, bt 2/4, general 3/9); menu WIRELESS/SYSTEM/ABOUT copy; 12 capability Buttons still pressable. Three mutation proofs (12px font, 120px card, 48px row) all FAIL the respective assertion as expected.
- **`tests/settings_dialog.js`** and **`tests/confirm_sweep.js`**: no assertion changed, no case removed — all 32 PASS lines each still pass, including the `staticNodes <= 128` guard and the five-page navigation to indices 0..4.
- **`tests/fixtures/design_token_accepted_baseline.json`**: regenerated with `--update-baseline`. The rule **counts are unchanged** (settings letter-icon 26, touch-target 33); only the node-ID/line fingerprint changed because the card tree shifted ids. `--check` now reports "matches committed baseline (7 rule(s))". No exemption rule was widened.
- **`website/playground/page.js`**: settings EN description "WiFi, BLE, volume and power settings" -> "Grouped cards for WiFi, BLE and device settings"; ZH "WiFi、蓝牙、音量与电源设置" -> "WiFi、蓝牙与设备设置的分组卡片"; `website/examples.html` regenerated. App count stays 125; no page index changed, so no harness page list needed migration.

## §4 Verification (raw output)

```text
$ node tests/wearable-spec-audit.js --check; echo exit=$?
PASS wearable-spec-audit: 0 violations across 125 apps
exit=0

$ node tests/wearable-spec-audit.js --json (settings)
{"name":"settings","shape":"round","typeLevels":2,"fontSizes":[20,28],"radii":[12,226],"minPad":0,"thinPads":[]}

$ node tools/lume/lume.js check examples/settings --no-emu
[PASS] bundle   226834 bytes (65 ms)
[PASS] composition 125 playground (39 round + 86 square), 0 problems
[PASS] contract 40 namespaces (108 JS, 276 d.ts), 0 problems
[SKIP] eval / layout / perf / alloc (--no-emu)
RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tests/settings_dialog.js | grep -c '^PASS'  -> 32 ; ALL SETTINGS DIALOG HARNESS CASES PASSED
$ node tests/confirm_sweep.js  | grep -c '^PASS'  -> 32 ; ALL CONFIRM SWEEP HARNESS CASES PASSED
$ node tests/settings_layout.js
PASS settings_layout: font-size literals are exactly the 20/28 scale
PASS settings_layout: literal padding values are 0 or >=8
PASS settings_layout: source is ASCII-only
PASS settings_layout: shell.js import and all three Dialog guards survive
PASS settings_layout: OTA / reboot row contracts stay literal
PASS settings_layout: static nodes=122 (<=128)
PASS settings_layout: 52 native Text/Button fonts all >=20px
PASS settings_layout: 25 clickable Buttons >=72px, 36 keyboard keys >=48px (exempt)
PASS settings_layout: menu 3 cards / 6 items
PASS settings_layout: wifi 2 cards / 5 items
PASS settings_layout: scan 2 cards / 4 items
PASS settings_layout: bt 2 cards / 4 items
PASS settings_layout: general 3 cards / 9 items
PASS settings_layout: menu WIRELESS / SYSTEM / ABOUT navigation copy present
PASS settings_layout: 12 business-capability Buttons remain pressable
PASS settings_layout mutation: shrink a native font below 20 -> FAIL as expected
PASS settings_layout mutation: shrink a card below the 200px item group -> FAIL as expected
PASS settings_layout mutation: drop a clickable row below 72px -> FAIL as expected
ALL SETTINGS LAYOUT HARNESS CASES PASSED

$ npm test --prefix tools/lume
# tests 121
# pass 121
# fail 0

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (108 JS, 276 d.ts, 0 warning(s))
props-drift (r382): 51 shell component(s) checked (...), 0 with declared-unread props

$ node tests/design_token_audit.js --check | tail -3
AUDIT apps=125 violations=0 (round=0 square=0) accepted=129 (round=59 square=70)
PASS design-token-audit --check: 0 unaccepted violations across 125 apps (accepted=129)
     exemption baseline: matches committed baseline (7 rule(s))

$ for f in tests/*.js; do node "$f" >/tmp/r391-$$.out 2>&1 || echo "FAIL $f"; done; echo DONE
DONE. ran=207 FAILS:[]      (final post-commit run; no speedometer/music_player flake observed)

$ node tools/playground/build.mjs >/dev/null && node tools/playground/build.mjs >/dev/null
$ git status --short --untracked-files=no   -> (empty after docs commit)
$ git diff --stat -- firmware/ sdkconfig* runtime/   -> (empty)

$ LC_ALL=C grep -nP '[^\x00-\x7F]' examples/settings/app.js && echo NON-ASCII || echo "ASCII OK"
ASCII OK
```

The pre-commit sweep hit the two known clean-tree guards (`r381_docs_freshness`, `r383_design_guard`) because the uncommitted page.js/baseline edits were present; a probe row left by an early `r381` abort in `website/api.html` was regenerated with `python3 scripts/gen_api_docs.py`. The final post-commit sweep is 0 FAIL.

## §5 Deferred / not done

- **No `idf.py build`, no esp32sim, no board acceptance** — disk ~90% (~4.9G free); host-only verification. 20/28px glyph legibility inside 72px rows, vertical scroll feel through three cards, the 72px Back button and the unchanged 48px keyboard keys are not visually or tactically confirmed on the 466-round CO5300 panel.
- **Canvas residuals**: the only remaining canvas draw on a settings page is the decorative volume progress bar (`volSliderCanvas`, 120x24, `drawCapsule`); it contains no `c.text` call and carries no `fontSize` literal. There is no micro-label left: the old 10px stroke-glyph `drawMicroLabel`/`MICRO_GLYPHS` and all inline SVG icon buffers were deleted. Card headers are native 20px `Text` nodes.
- **Lists remain virtualized**: saved-network and scan rows are 72px native Buttons inside `List`s; on-device with many saved APs they still add up to ~20 visible rows on top of the 122-node static tree (same accepted tradeoff as r390, under the 128 static cap only).
- **Screenshots not refreshed**: `website/assets/shots/settings.webp` still shows the r206 hero/toggle layout; no simulator or board capture was available, so gallery image and r391 description are temporarily inconsistent.
- **Milestone checkboxes untouched**; classification cell in `docs/r384-paradigm-disposition.md` stays NATIVE-FIX/P2 with a completion note only.

## §6 Commits

Local only, not pushed (controller pushes):

1. `5e6131ca feat(r391): grouped card density for settings`
2. `ab8fcd39 test(r391): cover settings card density and touch targets`
3. `38ec4935 test(r391): migrate settings playground references`
4. docs commit (this round's report/roadmap/known-simplifications/disposition note)
