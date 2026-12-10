# r400 — Browser verification for the round device profile and the thumbnails gallery

Baseline: `93d5044c` (`r399` docs commit, `origin/main`). Controller round: both
engines were exhausted at dispatch (CodeBuddy hy4free 429 until
`2026-12-10 22:05:06 UTC+8`, agy `RESOURCE_EXHAUSTED`, quota resets in ~72 h), so
the brief was implemented by the controller. No model switch, no paid engine.

## 1. Why this round

r398 added `LUME_SIM_DEVICE=square480|round466` to the host simulator
(`tools/simulator/devices.js`), r399 re-captured the nine wrist reference
thumbnails on `round466` and marked the gallery cards (`data-shot-device`,
`host sim 466 round` pill, circular clip CSS). Both reports list the same
deferred item:

- r398: "No browser round: `tools/simulator/verify.js` (Playwright) was not run"
- r399: "No real-browser simulator round ... covered by a served-HTML Playwright
  probe only"

So the circle clip, the 466 round layout and the gallery card props had no
repeatable gate — only one-off probes.

Baseline evidence before editing:

```
$ grep -n "LUME_SIM_DEVICE\|server(" tools/simulator/verify.js
15:    { cwd: root, env: { ...process.env, LUME_SIM_PORT: String(port) }, stdio: ['ignore', 'pipe', 'pipe'] });
$ grep -n "dataset.shape\|border-radius" tools/simulator/page.js
7:device.style.borderRadius = profile.shape === 'round' ? '50%' : '24px';
8:device.dataset.shape = profile.shape;
$ grep -n "data-shot-device\|border-radius: 50%" website/examples.html website/assets/style.css | head -3
website/examples.html:984:<div class="example-thumb" data-shot-device="round466"><img src="assets/shots/inbox_swipe.webp" ... alt="Inbox Swipe - rendered in the host simulator (466x466 round panel)"><span class="shot-tag">host sim 466 round</span></div>
website/assets/style.css:816:.example-thumb[data-shot-device="round466"] img,
website/assets/style.css:817:.example-thumb[data-shot-device="round466"]::after { border-radius: 50%; }
```

`verify.js` never set `LUME_SIM_DEVICE` itself — it relied on the ambient
environment, which a cron/dispatch shell does not have.

## 2. What changed

### A. `tools/simulator/verify.js` — device matrix

- `--device=<id>` (also `--device <id>`), ids from `tools/simulator/devices.js`;
  an unknown id exits **2** *before* Playwright is imported, so the argument gate
  works on a bare host.
- `--dry-run` prints the resolved device and the app/port/marker plan with no
  browser.
- `server()` now passes `LUME_SIM_DEVICE` explicitly to every `sim.js` child
  (ambient `LUME_SIM_DEVICE` is the fallback when the flag is absent).
- Group selection follows the profile shape. `square480` keeps the historical
  four-app group byte-for-byte (`counter`, `files`, `device_monitor`,
  `shell_demo`, ports 8766-8769). `round466` drives the nine wrist reference apps
  on ports 8780-8788 and asserts, per app: `/device` payload
  `{id, 466, 466, round}`, `#device[data-shape]`/`dataset.shape === 'round'`,
  `dataset.device === 'round466'`, a 466x466 layout box, a circular computed
  `border-radius` (Chromium reports `50%` verbatim, so both `%` and px forms are
  accepted), >= 4 `[data-node-id]` nodes, and a capture-table marker
  (`scripts/capture_shots.js` `CAPTURE`, copied verbatim). Each app is
  screenshotted to `artifacts/simulator/round/<app>.png`.
- `docs/build.md` (simulator section) documents the flag, the group split, the
  dry-run/exit-2 contract and the gallery gate.

### B. `tools/gallery/verify.js` — new browser gate for the gallery cards

Serves `website/` (`python3 -m http.server`, port 8791 / `LUME_GALLERY_PORT`) and
asserts against the rendered page:

1. exactly **9** `.example-thumb[data-shot-device="round466"]` cards;
2. every card image is `complete` and 460x460 natural pixels (lazy images are
   forced eager + scrolled into view first, so `complete` is meaningful);
3. every image is clipped to a circle by computed `border-radius` (50%);
4. every `.shot-tag` reads `host sim 466 round` and every `alt` contains
   `466x466 round panel`;
5. a proof screenshot at `artifacts/r400/gallery-round-card.png`.

Playwright is optional: the module is required lazily, and without it the script
prints `SKIP gallery round cards: ...` and exits **0** (same degradation as
`tests/round_corner_audit.js`). A real browser failure exits **1**.

### C. `tests/simulator_round_verify.js` + CI note

Seven browser-free cases lock the interface for CI (which does not install
Playwright): scripts exist; `--device=bogus` exits 2 without a `MODULE_NOT_FOUND`
leak; every device in `devices.js` has a plan with the right shape/group and
distinct ports; `--dry-run` honours `LUME_SIM_DEVICE`; the round markers still
match `capture_shots.js` `CAPTURE`; `website/examples.html` carries exactly the
nine reference cards with the pill/alt/device the browser gate asserts and no
stray `data-shot-device` values; the gallery gate SKIPs cleanly when Playwright
is absent. `.github/workflows/tests.yml` records why the two browser halves are
local-only (no Playwright dependency added).

## 3. Verification (raw output)

Square baseline is unchanged (5 renderer assertions + 4 apps + the extra
EdgeNavigation line = 10 PASS):

```
PASS renderer create
PASS renderer attr
PASS renderer remove
PASS renderer animate
PASS renderer canvas
PASS counter DOM nodes=15 expected="TOTAL TAPS" screenshot=artifacts/simulator/counter.png
PASS files DOM nodes=45 expected="demo.txt" screenshot=artifacts/simulator/files.png
PASS device_monitor DOM nodes=27 expected="LIVE / 2 Hz" screenshot=artifacts/simulator/device_monitor.png
PASS shell_demo injected edge swipe advances page screenshot=artifacts/simulator/EdgeNavigation.png
PASS shell_demo DOM nodes=35 expected="Shell demo" screenshot=artifacts/simulator/shell_demo.png
exit=0
```

Round group (14 PASS, exit 0):

```
PASS renderer create
PASS renderer attr
PASS renderer remove
PASS renderer animate
PASS renderer canvas
PASS app_manager device=round466 box=466x466 radius=50% nodes=13 marker="apps installed" screenshot=artifacts/simulator/round/app_manager.png
PASS contacts_card device=round466 box=466x466 radius=50% nodes=17 marker="Alice Chen" screenshot=artifacts/simulator/round/contacts_card.png
PASS contacts_list device=round466 box=466x466 radius=50% nodes=22 marker="Alice Chen" screenshot=artifacts/simulator/round/contacts_list.png
PASS crypto_check device=round466 box=466x466 radius=50% nodes=31 marker="Crypto Check" screenshot=artifacts/simulator/round/crypto_check.png
PASS files device=round466 box=466x466 radius=50% nodes=45 marker="demo.txt" screenshot=artifacts/simulator/round/files.png
PASS inbox_swipe device=round466 box=466x466 radius=50% nodes=19 marker="Build green" screenshot=artifacts/simulator/round/inbox_swipe.png
PASS settings device=round466 box=466x466 radius=50% nodes=122 marker="Settings" screenshot=artifacts/simulator/round/settings.png
PASS wordle device=round466 box=466x466 radius=50% nodes=14 marker="DAY #" screenshot=artifacts/simulator/round/wordle.png
PASS wordring device=round466 box=466x466 radius=50% nodes=44 marker="STREAK" screenshot=artifacts/simulator/round/wordring.png
exit=0
```

(First run failed on `app_manager round clip 50%` because the assertion assumed
pixels; Chromium returns the specified percentage. The assertion now accepts both
forms — recorded here so the trap is not repeated.)

Gallery gate (exit 0):

```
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
```

Argument and degradation contracts:

```
$ node tools/simulator/verify.js --device=bogus
unknown device 'bogus'; valid: square480, round466
exit=2
$ PLAYWRIGHT_MODULE=/nonexistent/pw node tools/gallery/verify.js
SKIP gallery round cards: Playwright unavailable (set PLAYWRIGHT_MODULE): MODULE_NOT_FOUND
exit=0
$ node tools/simulator/verify.js --device=round466 --dry-run
device=round466 466x466 round
group=round
app=app_manager port=8780 marker="apps installed"
... (9 apps, ports 8780-8788)
```

Host harness:

```
$ node tests/simulator_round_verify.js
PASS scripts exist
PASS unknown device exits 2
PASS device plans
PASS env fallback
PASS markers match capture_shots
PASS gallery HTML contract
PASS gallery gate skips cleanly
simulator round verify: all cases PASS
exit=0
```

Full sweep on the committed tree: `tests/*.js` 0 FAIL; `npm test --prefix
tools/lume` `# fail 0` (121 tests); `lume contract` 0 problems / 0 warnings;
`wearable-spec-audit --check` 0 violations across 125 apps; `design_token_audit
--check` 0 unaccepted (baseline matches); `tests/gallery_shots.js` all passed;
`gen_api_docs.py --check` up to date; `check_website.py` clean; `lume check
examples/counter --no-emu` PASS (7 steps); `git diff --stat 93d5044c HEAD --
firmware/ sdkconfig* runtime/` empty.

## 4. Deferred / not done

- No `idf.py build`, esp32sim or board acceptance (disk ~91%, 4.7 G free). All
  evidence here is DOM/CSS host rendering: it cannot prove LVGL clipping, glyph
  metrics, colour or touch feel on the AMOLED panel.
- The CSS circle is not the 1.75" bezel; `border-radius: 50%` on a 466 box is a
  preview approximation.
- Only the nine reference apps run in the round group. The other 116 apps have no
  round-plan entry (and many would need their own layout work before one makes
  sense).
- Playwright remains a local, opt-in dependency; CI gates only the host-safe
  interface. `PLAYWRIGHT_MODULE=/tmp/pw/node_modules/playwright-core` is the path
  used by r397-r400 on this host.
- Milestone checkboxes untouched. Commits local only; the controller pushed them.
