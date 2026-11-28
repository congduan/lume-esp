# r240 - `device_monitor` round registration + unregistered-app ledger (host only, no board acceptance)

Baseline: `3fc4cce` (r239, `origin/main` tip), worktree `/tmp/lume-r240-wt`,
branch `r240-device-monitor-round`. No push. No firmware/runtime/prelude/`tools/lume/`
changes: `git diff HEAD -- firmware/ runtime/ tools/lume/` is empty.

## 1. Measure first: stub coverage was already complete

The brief asked to add missing browser stubs. Empirical probe of
`examples/device_monitor/app.js` against `website/playground/runtime.js` found
**no missing API**: every `lume.*` entry point the app calls already exists,
either as a native-host stub in `runtime.js` or as a JS wrapper in the firmware
prelude (which `runtime.js` evaluates in the same scope).

| API | Defined at | Result |
|---|---|---|
| `lume.pmic.battPercent / battVoltageMv / vbusVoltageMv / usbConnected / chargingStatus / dieTempRaw` | `runtime.js:294-298` | stub present, fixed values (80, 3980, 5020, 1, 2, 6900) |
| `lume.imu.read` | `runtime.js:293` | stub present, returns `null`; app degrades to "IMU unavailable" |
| `lume.net.status` | `runtime.js:303` | stub present, `{state:0, ip:null}` |
| `lume.ble.status` | `runtime.js:320` | stub present, `{state:1, mtu:23, ...}` |
| `lume.storage.Fs.mounted` | `runtime.js:191` | stub present, `true` |
| `lume.storage.kv.keys` | `runtime.js:326` | stub present, `[]` |
| `lume.theme.set`, `lume.app.onStart/onPause/onResume`, `lume.system.setInterval/clearInterval`, `lume.gesture.on`, `lume.setAttr` | `prelude.js:357/400/452/1318`, `runtime.js:255` | present |

`tests/device_monitor.js` probes all **19** paths through the real `runtime.js`
in a Node vm and asserts each resolves to a function; no stub file was touched.
Injected `net`/`ble`/`imu`/`kv` overrides prove the values reach the rendered
text signals through `refresh()`, not just the initial placeholders.

## 2. Round adaptation: r230 shim + a compact round layout

The app was authored as a fixed 480 square (`padding:24`, `204x127` cards,
`196x140` hidden gauge canvases). The r227 `__A_*` shim alone scales geometry
by `466/480`, which is **not enough** for a round screen: the first screenshot
(`artifacts/r240/first-round-attempt.txt` observations) showed the `Device`
title clipped by the bezel and the footer cut off, because 23px side padding
falls far outside the 466 visible circle (safe inset ~73px).

Decision: keep the round registration (the primary goal) and add a small,
`__A_ADAPT`-gated layout adjustment rather than fall back to `square`:

| Constant (authored px) | 480 | 466 (before `__A_*` scale) | effective at 466 |
|---|---|---|---|
| `PAD_X` / `PAD_Y` | 24 / 24 | 80 / 60 | 78 / 58 |
| `CARD_W` x `CARD_H` | 204 x 127 | 147 x 104 | 143 x 101 |
| `GAP_Y` / `HEAD_H` / `FOOT_H` | 24 / 40 / 56 | 18 / 32 / 46 | 17 / 31 / 45 |

At 480 every wrapper is a no-op and all constants take their original values,
so the square screen is unchanged (verified by screenshot and by the 480
harness assertions). At 466 the native `paddingLeft/Right/Top/Bottom` path is
used instead of a single `padding`, so horizontal and vertical insets can
differ — this is what keeps the four cards, header and footer inside the
circle. The two gauge canvases are intentionally invisible (`setAttr(...,5,0)`)
but remain in the tree; this exposed a robustness bug in
`tests/round_corner_audit.js`, which assumed the first `.lume-node` was visible.
Its two `waitFor()` calls now use `{state:'attached'}` (2-line harness fix,
no app-semantics change).

Honest degradation: in the narrower round cards, `IMU unavailable` is rendered
with `longMode:'dots'` as `IMU unavaila...`; on 480 it is fully visible. This is
text truncation inside the card, not bezel clipping. With the real IMU present
on hardware the line is much shorter (`0.00  0.00  9.80`).

## 3. Registration cascade: measured before, changed after

| File | Before (measured) | After |
|---|---|---|
| `tools/playground/build.mjs` `apps[]` | 75 | 76 (`device_monitor` appended) |
| `website/playground/page.js` `examples[]` | 75 (38 round + 37 square) | 76 (**39** round + 37 square) |
| `website/playground/index.html` | no `device_monitor.js` tag | `<script defer src="apps/device_monitor.js">` added (r238 failure mode) |
| `tests/design_token_audit.js` | 76-app check at 75, `audited===75` | 76 / 39+37, `audited===76` |
| `tests/round_corner_audit.js` | 38 round | **39** round (app joins the browser audit set) |
| `tools/playground/verify.mjs` | "all 75 examples load at native 466" | 76 |
| `website/examples.html` (generated) | 75 cards | 76 cards, `--check` PASS |

The two `fontSize:11` literals in the app were raised to `12` so the new app
introduces zero DESIGN-TOKENS findings. Accepted exceptions stayed at **163**
(round 59 / square 104), byte-for-byte the HEAD baseline, measured from a clean
`git archive HEAD` export — no exception was added to hide a regression.

## 4. Ledger: the remaining 8 unregistered items (registration deliberately NOT performed)

Method: read each `examples/<name>/app.js` (or directory contents) and check the
called APIs against `website/playground/runtime.js`. Categories:
**A = browser-degradable**, **B = needs real hardware / network service**,
**C = duplicate of a registered app / not a standalone app**.

| # | Item | Category | Evidence | Suggested follow-up |
|---|---|---|---|---|
| 1 | `ai_chat` | B | calls `lume.ai.chat`; requires NVS-provisioned WiFi + `ai_api_key`; `runtime.js` has no `lume.ai` | Needs a network/AAI mock stub before it can be a playground item |
| 2 | `games` | C | **no `app.js`** — directory contains only `README.md` + `shared.js` (helper module for the registered `games_*` family) | Not an app; never register as one |
| 3 | `launcher` | B+C | `lume.apps.setBoot/entries`, `lume.ui.shell.Launcher`; `runtime.js` has no `lume.ui` or `apps.entries`; overlaps registered `launcher_grid` | Needs shell/UI stub work; pick one launcher item only |
| 4 | `net_check` | B | headless acceptance app: `lume.storage.Sd` mount/write/read + `net.httpRequest` to `192.168.4.1:18765`, `__NETCHECK_CONFIG` injected by `run.sh` | Keep as emu acceptance harness, not a playground demo |
| 5 | `nettest_open` | B | ESP-EMU assoc test, fixed SSID `emu-test`, no credentials | Same as #4; needs emu/AP service |
| 6 | `typewriter_min` | A+C | 6-line pure UI: signal + `setInterval`, no missing stub; near-duplicate of registered `typewriter` | Browser-ready, but registration would be redundant — defer |
| 7 | `web_config` | B | local LAN web server (`lume.net.web.on/start/url`) + hardcoded WiFi/token; `runtime.js` has no `net.web` | Needs a browser HTTP-server stub |
| 8 | `ws_echo` | B | WiFi + `wss://echo.websocket.org`; `runtime.js` only has low-level `net.ws._connect/_send`; no public `ws.connect` | Needs a WebSocket echo stub/service |

Only `typewriter_min` is browser-ready, and it is redundant. No item was
force-registered to hit a count.

## 5. Verification (raw output in `artifacts/r240/`)

- `node tests/design_token_audit.js` → `AUDIT apps=76 violations=0 (round=0 square=0) accepted=163 (round=59 square=104)`; `PASS catalog has 76 apps (39 round + 37 square)`, `PASS audited all 76 apps via real prelude`.
- `node tests/round_corner_audit.js` → `PASS round catalog has 39 apps`, host watchface geometry PASS; with `PLAYWRIGHT_MODULE` → `PASS browser audit visited all 39 round apps`, `AUDIT round_apps=39 risks=0 watchface=0`.
- `NODE_PATH=... node tools/playground/verify.mjs` → all PASS, including `device_monitor: 27 nodes (466)` and `PASS all 76 examples load at native 466 without runtime errors`.
- `node tests/device_monitor.js` (new) → 5 PASS lines: 19/19 stub APIs, signal refresh path, 480 geometry, 466 geometry, ASCII-only source.
- Full `for t in tests/*.js; do node $t || echo "FAIL $t"; done` and `npm test` → see `artifacts/r240/regression.log` and `artifacts/r240/npm-test.log`.
- `python3 scripts/gen_examples_gallery.py --check` → `examples.html gallery up to date (76 cards)`.
- Screenshots: `artifacts/r240/shots/device_monitor-round-466.png` (native 466, no bezel clipping, no tofu) and `device_monitor-square-480.png` (480 identity).

## 6. Deferred / not claimed

No board was used. On-device CO5300 round visuals, touch feel, frame time,
PSRAM peak, real PMIC/IMU/net/BLE/storage readings, and hot-reload over USB are
all deferred to board bring-up. Browser stubs return fixed values; the
playground screenshot is host evidence, not hardware acceptance. No firmware
build was run (firmware is out of scope for this round).
