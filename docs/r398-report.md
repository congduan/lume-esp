# r398 - Host simulator device profiles (480 square 2.16 vs 466 round 1.75c)

## 1. Background and baseline

The browser simulator always rendered a 480x480 square device. The wrist layouts that landed in
r377-r397 branch on `__lumeScreen` (`shape === 'round'`, `w === 466`), but the simulator never set
that global, so every preview and every host screenshot exercised only the square fallback. Measured
at dispatch:

```
$ git rev-parse HEAD
67bf0af2   # docs(r397): report, roadmap result and known simplifications
$ git status -sb | head -1
## main...origin/main

$ grep -n "#device {" tools/simulator/index.html
8:  #device { position: relative; width: 480px; height: 480px; overflow: hidden; background: #000; ... border-radius: 24px; }

$ grep -rn "__lumeScreen" tools/simulator/*.js
(no hits)

$ grep -n "LUME_LCD_H_RES" firmware/boards/*/lume_board_profile.h
firmware/boards/waveshare_esp32_s3_touch_amoled_2_16/lume_board_profile.h:57:  #define LUME_LCD_H_RES  480
firmware/boards/waveshare_esp32_s3_touch_amoled_1_75c/lume_board_profile.h:52:  #define LUME_LCD_H_RES  466
firmware/boards/waveshare_esp32_s3_touch_amoled_1_8/lume_board_profile.h:170:  #define LUME_LCD_H_RES  368

$ sed -n '786,790p' tests/lib/prelude_runner.js
  // Mirror the native global injected after bindings and before prelude eval.
  // The simulator uses this runner too; tests may supply another board size.
  const __lumeScreen = options.screen || { w: 480, h: 480 };
```

The plumbing existed in the runner (`options.screen`); the simulator just never passed it. The same
gap meant `runtime/wrist.js` `geometry()` was only ever exercised with `pad: 44 / contentW: 392`.

Dispatch note (honesty): r398 was dispatched at 06:09:51 and the hy4free pool answered
`429 ... resets 2026-12-10 22:05:06 UTC+8` on the first request; `engine_exit=0` with zero output.
Per the hard red line no other model was used. The controller implemented the round locally
(tools/simulator + one test + docs), ran every gate below and committed locally.

## 2. What changed

| file | change |
|---|---|
| `tools/simulator/devices.js` | **new**. `DEVICES = { square480, round466 }` (w/h/shape), `DEFAULT_DEVICE`, `deviceIds()`, `resolveDevice(id)`. One table shared by the simulator and the capture script. |
| `tools/simulator/sim.js` | reads `LUME_SIM_DEVICE` (default `square480`), exits 2 with the valid ids on an unknown value, passes `screen: {w,h,shape}` into `runApp` (-> `__lumeScreen`), serves `GET /device` JSON, injects `<script>window.__LUME_DEVICE = {...};</script>` before `<title>` in the served HTML, prints `host simulator device=<id> <w>x<h> <shape>`. |
| `tools/simulator/page.js` | reads `window.__LUME_DEVICE` (fallback 480 square), sets the device frame width/height, `border-radius: 50%` for round vs `24px` square, `dataset.shape` / `dataset.device`, and the header caption, before constructing the renderer. |
| `scripts/capture_shots.js` | `--device=<id>` flag (validated, exit 2 with valid ids), passes `LUME_SIM_DEVICE` to children, records `device` in each new manifest entry. Old entries without the field stay valid; nothing re-captured. |
| `tests/sim_device_profile.js` | **new**. Four browser-free cases: default profile, round profile, unknown id exit 2, page contract intact. |
| `tests/board_abi.js` | one-line allowance: `:!scripts/capture_shots.js`. The board-ABI zero-diff guard diffs `3514c76..HEAD`, and r397 added that host-only script without an allowance, so the guard was already red at `67bf0af2` (the r397 sweep ran before its own commit). Host tooling only, same class as `scripts/gen_examples_gallery.py`. |

Zero `firmware/`, `sdkconfig*` or `runtime/` change. App count stays 125; no playground, API-doc or
thumbnail regeneration was needed.

## 3. Design

- **Profile injected as a head script, not fetched.** The page must size the frame before the first
  renderer measurement, so `sim.js` string-replaces `<title>` in `index.html` when serving it. The
  file on disk is untouched, and its `width:480px; height:480px; border-radius:24px` CSS stays as the
  no-JS fallback (so a bare `file://` open still shows the 2.16 board). `page.js` overrides inline.
- **One table, two consumers.** `tools/simulator/devices.js` is required by both `sim.js` and
  `scripts/capture_shots.js`, so a future profile is one edit, and the capture CLI cannot accept an id
  the simulator does not know.
- **Unknown ids are fatal** (`exit 2`, message lists `square480, round466`). A silent fallback to 480
  square is exactly the failure this round removes: a wrist layout would look correct while never
  being exercised.
- **`/device` is the machine contract.** The page uses the injected global (synchronous), tests use
  `GET /device` (no browser), and both come from the same `deviceInfo` object.
- **Capture provenance is additive.** New shots record `device`; `--check` still only compares
  `source_sha256` / `runtime_sha256` / webp digest, so the existing nine 480-square thumbnails remain
  valid and were deliberately not re-captured (a round of its own).
- **Only two of the three board profiles exist.** The 368x368 1.8" profile was left out: no wrist app
  targets it and adding an untested profile would imply support that does not exist.

## 4. Raw verification

Harness (new):

```
$ node tests/sim_device_profile.js; echo "exit=$?"
PASS default device is square480 480x480 in /device, page payload and startup line
PASS LUME_SIM_DEVICE=round466 yields 466x466 round in /device and page payload
PASS unknown LUME_SIM_DEVICE exits 2 and names both valid ids
PASS served page keeps #device and both scripts around the injected profile
ALL SIM_DEVICE_PROFILE TESTS PASSED
exit=0
```

What the app actually sees (one-off probe: `runApp(bundle, {screen})` for `examples/contacts_list`,
then read `__lumeScreen` and `lume.ui.wrist.geometry()` back out of the VM):

```
square480: __lumeScreen={"w":480,"h":480,"shape":"square"} geometry={"w":480,"h":480,"round":false,"pad":44,"contentW":392} messages=200
round466: __lumeScreen={"w":466,"h":466,"shape":"round"} geometry={"w":466,"h":466,"round":true,"pad":68,"contentW":330} messages=200
```

Served endpoints and startup line (`LUME_SIM_PORT=8899 LUME_SIM_DEVICE=round466 node tools/simulator/sim.js examples/contacts_list/app.js`):

```
sim loaded /home/ubuntu/lume/examples/contacts_list/app.js: 200 messages
host simulator device=round466 466x466 round
Lume Host Simulator http://localhost:8899 (/home/ubuntu/lume/examples/contacts_list/app.js)

$ curl -s http://127.0.0.1:8899/device
{"id":"round466","w":466,"h":466,"shape":"round"}
$ curl -s http://127.0.0.1:8899/ | grep -o 'window.__LUME_DEVICE = [^;]*;'
window.__LUME_DEVICE = {"id":"round466","w":466,"h":466,"shape":"round"};
```

Capture pipeline unchanged (no thumbnails touched):

```
$ node scripts/capture_shots.js --check; echo "exit=$?"
...
settings: ok 460 x 460, 5506 B, colors=4852
OK 9 thumbnails
exit=0
$ node scripts/capture_shots.js --device=bogus app_manager; echo "exit=$?"
unknown device 'bogus'; valid: square480, round466
exit=2
```

Bundle + gates:

```
$ node tools/lume/lume.js check examples/app_manager --no-emu 2>&1 | tail -4
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (7 steps, 0 failed; exit 0)

$ npm test --prefix tools/lume 2>&1 | tail -6
# tests 121
# pass 121
# fail 0

$ node tools/lume/lume.js contract 2>&1 | tail -2
contract: 0 problem(s) across 41 namespaces (115 JS, 283 d.ts, 0 warning(s))
props-drift (r382): 51 shell component(s) checked (27 forward whole props to helpers and are skipped), 0 with declared-unread props

$ node tests/wearable-spec-audit.js --check; echo "exit=$?"
PASS wearable-spec-audit: 0 violations across 125 apps
exit=0

$ python3 scripts/gen_examples_gallery.py --check; echo "exit=$?"
examples.html gallery up to date (125 cards)
exit=0

$ python3 scripts/check_website.py 2>&1 | tail -3
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
```

Full host-harness sweep on the committed tree (211 `tests/*.js` files):

```
$ fail=0; for f in tests/*.js; do node "$f" >/tmp/r398-sweep.out 2>&1 || { echo "FAIL $f"; fail=$((fail+1)); }; done; echo "SWEEP_DONE fail=$fail"
SWEEP_DONE fail=0
```

(The first run before this round's commit reported `FAIL tests/board_abi.js` - the stale r397
zero-diff guard - and `FAIL tests/r383_design_guard.js`, which fails on any tracked drift. The guard
allowance above fixes the first; the second is green again on a clean tree.)

Commits and scope (local only, not pushed):

```
$ git log --oneline 67bf0af2..HEAD
5dd44f78 feat(r398): host simulator device profiles (480 square / 466 round)
7b181f1d test(r398): cover the simulator device profile contract
         docs(r398): report, roadmap result and known simplifications

$ git diff --stat 67bf0af2 HEAD -- firmware/ sdkconfig* runtime/
(empty)

$ git status --short --untracked-files=no
(empty)
```

## 5. Unverified / not done

- **Host render only**: no `idf.py build`, esp32sim or board acceptance ran (disk ~91%, ~4.7 G free).
  CSS `border-radius: 50%` is not the 1.75c panel bezel, and DOM/CSS metrics differ from LVGL, so real
  round-panel clipping, glyph legibility and 72px touch feel stay unverified.
- **`__lumeScreen` in the host still comes from `tests/lib/prelude_runner.js`** — the simulator now
  passes it, but the firmware path (board profile header -> native global) was not exercised.
- **The 368x368 1.8" profile is not added**, and there is no rotation / DPI / touch-region modelling.
- **Gallery thumbnails are still the 480-square captures**; re-capturing them with `round466` is a
  later round (the `device` field is already recorded for new entries).
- **No browser round**: `tools/simulator/verify.js` (Playwright) was not run; the page change is
  covered by the served-HTML assertions only. The round CSS was not eyeballed in a real browser.
- Milestone checkboxes untouched; M5 "board abstraction" is **not** started by this. This is a host
  preview profile, not a board-independent runtime.
