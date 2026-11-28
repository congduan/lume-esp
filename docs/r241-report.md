# r241 - `ai_chat` playground registration + `lume.ai` browser stub (host only, no board acceptance)

Baseline: `3089e1e` (`origin/main`, 2026-11-29), worktree `/tmp/lume-r241-wt`,
branch `r241-ai-chat-playground`. No push. No firmware / runtime (firmware `runtime/`) /
prelude / `tools/lume/` / other examples changes: `git diff --name-only -- firmware/ runtime/
tools/lume/` is empty; the only `examples/` diff is `examples/ai_chat/app.js`.

## 1. Measure first: what was actually missing

The r240 ledger (#1) said "`runtime.js` has no `lume.ai`". Empirical probe before editing
(`website/playground/runtime.js` loaded in a Node vm with the real prelude, then
`examples/ai_chat/app.js` evaluated) showed:

- `lume.ai` **is** present in the playground: `firmware/components/lume-engine/prelude/prelude.js:2-46`
  assigns `lume.ai` during prelude eval, and `createSession()` evaluates the same prelude.
  Probe result: `typeof lume.ai === 'object'`, `lume.ai.chat` is the prelude function.
- The real blockers were three host-stub gaps:
  1. `storage.kv` was all no-ops (`get: () => null`), so the app rendered
     `Provision AI key in NVS first` and `chat()` returned `-1`.
  2. `net.httpRequest` was `() => -3`, so even with a key `chat()` collapsed to `-2`.
  3. `net.status()` was `{state:0}` (DISCONNECTED), so `sendQuestion()` returned early with
     `WiFi is not ready`.
- A global fix for (1)+(3) is **not safe**: `examples/voice_assistant/app.js:93-97` selects its
  LIVE/GATEWAY mode from `kv.get('ai_api_key')` + `net.status().state === GOT_IP`, and
  `tools/playground/verify.mjs` pins its honest `MODE DEMO` badge. Seeding a key/IP globally
  would flip it to LIVE and break that guard.

Decision: keep browser defaults honest, add a scoped `LUME_DEMO_PRESETS.ai_chat` injected by
`page.js` only for this app, and add the `lume.ai` browser stub demanded by the brief as the
authoritative browser namespace (rebound immediately after prelude eval).

## 2. `lume.ai` browser stub vs `tests/ai.js` / firmware prelude

`website/playground/runtime.js` now carries `aiStub()` (mirrors `prelude.js:2-46`) plus a
`httpRequestStub()` that answers only `https://api.deepseek.com/chat/completions` locally; all
other URLs keep the old `-3`. Responses are labelled `demo answer: <echo last user message>`
(all-ASCII), so the app's answer line visibly says it is a demo.

| Contract | `tests/ai.js` (firmware path) | Browser stub (`tests/ai_chat.js`) | Match |
|---|---|---|---|
| `setKey(k)` stores `ai_api_key`, returns `0` | line 8-9 | probe with injected kv, key lands in store | yes |
| invalid key | prelude `typeof/length` guard | `setKey(42)` → `-1` | yes |
| no key → `-1` | line 7 | `chat()` with empty kv → `-1` | yes |
| request `url` / `Authorization` / `Content-Type` | lines 12-14 | same assertions | yes |
| body `{model, messages, stream, max_tokens, temperature}` | line 15 | deepEqual on the captured request | yes |
| success `{content, finishReason}` (+ `usage`) | lines 10-11 | `deepEqual` result incl. `usage` | yes |
| non-200 → `-3` | line 17 | 401 response → `-3` | yes |
| negative transport code passes through | `-5` → `-5` (line 18) | `-5` → `-5` | yes |
| bad JSON → `-4` | line 19 | `{bad` → `-4` | yes |
| `truncated` → `-4` | line 20 | `truncated:true` → `-4` | yes |
| empty/malformed `choices` → `-4` | prelude line 40-41 | `choices:[]` → `-4` | yes |

Known, documented divergence: the firmware prelude collapses a numeric transport response
other than `-5`/`-1` to `-2` (`prelude.js:35`); the browser stub passes the number through
verbatim, as the r241 brief requires. `tests/ai.js` only pins the `-5` case, so this does not
change the asserted contract.

## 3. `examples/ai_chat/app.js` changes

No NVS-provision branch adaptation was needed: the scoped preset supplies `ai_api_key`,
`wifi_ssid`/`wifi_pass` and `GOT_IP`, so the app runs unchanged in the browser while the
device path still requires real provisioning. The only source edits are two card radii
`20 -> 12` (lines 49/54) so the new app adds **zero** DESIGN-TOKENS findings. Firmware
semantics (questions, key/WiFi gates, error codes, paging) are byte-for-byte unchanged.

## 4. Registration cascade (measured before, changed after)

| File | Before | After |
|---|---|---|
| `tools/playground/build.mjs` `apps[]` | 76 | 77 (`ai_chat` appended) |
| `website/playground/page.js` `examples[]` | 76 (39 round + 37 square) | 77 (**39 round + 38 square**, `ai_chat` is 480-square) |
| `website/playground/index.html` | no `ai_chat.js` tag | `<script defer src="apps/ai_chat.js">` added |
| `tests/design_token_audit.js` | 76 / 39+37, `audited===76` | 77 / 39+38, `audited===77` |
| `tests/round_corner_audit.js` | 39 round | unchanged (app is square) |
| `tools/playground/verify.mjs` | "all 76 examples load at native 466" | 77 |
| `website/examples.html` (generated) | 76 cards | 77 cards, `--check` PASS |
| generated `apps/ai_chat.js`, `sources/ai_chat.js`, `sources.js` | absent | rebuilt by `build.mjs` |

Accepted exceptions stayed at **163** (round 59 / square 104) — no exception was added.
`grep -rn '=== 76\|76 apps\|76 examples' tests/ tools/playground/ website/ scripts/` is empty.

## 5. Ledger: 8 -> 7 remaining unregistered items

`ai_chat` is removed from the r240 ledger. The remaining seven are unchanged from
`docs/r240-report.md` §4 (historical report not edited):

| # | Item | Category | Why still unregistered |
|---|---|---|---|
| 2 | `games` | C | no `app.js`; helper module for the registered `games_*` family |
| 3 | `launcher` | B+C | needs `lume.ui`/`apps.entries` shell stubs; overlaps `launcher_grid` |
| 4 | `net_check` | B | emu acceptance harness with injected config and fixed gateway |
| 5 | `nettest_open` | B | ESP-EMU association test with fixed SSID |
| 6 | `typewriter_min` | A+C | browser-ready but redundant with registered `typewriter` |
| 7 | `web_config` | B | needs a browser HTTP-server stub (`lume.net.web`) |
| 8 | `ws_echo` | B | needs a public WebSocket echo stub/service |

## 6. Verification (raw output in `artifacts/r241/`)

- `NODE_PATH=/home/ubuntu/.npm/_npx/705bc6b22212b352/node_modules node tools/playground/verify.mjs`
  → exit 0, 18 PASS / 0 FAIL, including `ai_chat: 15 nodes` and `ai_chat: 15 nodes (466)`,
  `PASS all 77 examples load at native 466 without runtime errors`. `verify.log`.
- `node tests/ai_chat.js` → 7 PASS lines (stub API 8/8, no-key/invalid-key, success parse +
  request construction, -3/-5/-4 paths, app demo reply, honest defaults, ASCII). `ai_chat.log`.
- `node tests/ai.js` (firmware semantics, unchanged) → 3 PASS lines. `ai-firmware.log`.
- `node tests/design_token_audit.js` → `AUDIT apps=77 violations=0 (round=0 square=0)
  accepted=163 (round=59 square=104)`. `design_token_audit.log`.
- `PLAYWRIGHT_MODULE=... node tests/round_corner_audit.js` → `PASS browser audit visited all
  39 round apps`, `AUDIT round_apps=39 risks=0 watchface=0`. `round_corner_audit.log`.
- Full `for t in tests/*.js; do node $t || echo "FAIL $t"; done` → 0 FAIL. `regression.log`;
  no failure file was produced (zero `FAIL` lines).
- `python3 scripts/gen_examples_gallery.py --check` → `examples.html gallery up to date
  (77 cards)`. `gallery-check.log`.
- `node tools/playground/build.mjs` twice → byte-identical tree hash (idempotent).
  `build-2nd.log`.
- `npm test --prefix tools/lume` → `# pass 86 # fail 0 # skipped 1`. `npm-test.log`.

## 7. Deferred / not claimed

No board was used. `lume.ai.chat` in the browser is a local, labelled demo reply, not a real
DeepSeek call. On-device WiFi provisioning, NVS key storage, HTTP status codes, TLS, model
output, touch feel and frame time are deferred to board bring-up. No firmware build was run
(firmware is out of scope).
