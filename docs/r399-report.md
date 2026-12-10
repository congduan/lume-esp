# r399 — Round-panel gallery thumbnails and device provenance

## 1. Background and baseline

r398 added host simulator device profiles (`square480` default, `round466`) but left the
nine wrist-native reference thumbnails as the older 480-square captures: the public gallery
had never shown the round layout the r377-r397 wrist work was designed for, and the shot
manifest carried no device field at all.

Baseline evidence at the start of this round:

```
$ git log -1 --oneline
44125905 docs(r398): report, roadmap result and known simplifications

$ git status -sb | head -1
## main...origin/main

$ node scripts/capture_shots.js --check
OK 9 / 9 up to date (exit 0)
```

Engine availability at dispatch time:

```
$ codebuddy -p --dangerously-skip-permissions "Reply with exactly: CBC_PROBE_OK"
429 您的使用量已超出频率限制，将在 2026-12-10 22:05:06 UTC+8 重置
GUARD: settings.json model=hy4flash-free ✓

$ agy --dangerously-skip-permissions -p="Reply with exactly: AGY_PROBE_OK"
error: Individual quota reached. ... Resets in 72h59m3s.
AGY_ERROR: RESOURCE_EXHAUSTED (code 429)
```

Both engines were exhausted (CodeBuddy per-window 429 until 22:05 CST, agy subscription
quota ~3 days), so the controller implemented this round directly per the lume-cadence
degradation rule (no model switch, no paid fallback).

## 2. What changed

### 2.1 Thumbnails recaptured on the round profile

All nine reference apps were re-captured through the r398 profile switch:

```
$ PLAYWRIGHT_MODULE=/tmp/pw/node_modules/playwright-core \
    node scripts/capture_shots.js --device=round466
captured app_manager:   932x932 -> 460x460,  6220 B, colors=5955
captured contacts_list: 932x932 -> 460x460,  6572 B, colors=5780
captured contacts_card: 932x932 -> 460x460,  5478 B, colors=5914
captured files:         932x932 -> 460x460,  5992 B, colors=5762
captured inbox_swipe:   932x932 -> 460x460,  6708 B, colors=5404
captured wordle:        932x932 -> 460x460,  7166 B, colors=6751
captured wordring:      932x932 -> 460x460,  5960 B, colors=4838
captured crypto_check:  932x932 -> 460x460, 10424 B, colors=7661
captured settings:      932x932 -> 460x460,  7646 B, colors=5473
manifest 9 entries -> website/assets/shots/manifest.json
```

Before -> after (all nine now record `device: round466`):

```
app_manager    4426 ->  6220 B   colors 5213 -> 5955
contacts_card  3872 ->  5478 B   colors 4642 -> 5914
contacts_list  4978 ->  6572 B   colors 5492 -> 5780
crypto_check   8322 -> 10424 B   colors 7018 -> 7661
files          4308 ->  5992 B   colors 5165 -> 5762
inbox_swipe    4626 ->  6708 B   colors 4873 -> 5404
settings       5506 ->  7646 B   colors 4852 -> 5473
wordle         6158 ->  7166 B   colors 6237 -> 6751
wordring       4720 ->  5960 B   colors 5261 -> 4838
total         46916 -> 62166 B
```

Every image is still a square 460x460 webp under the 64 KiB budget, produced by the same
marker assertion + blank-frame guard as r397 (a blank or wrong-app frame cannot be
committed). The byte growth comes from the circular content being wider at the top and
bottom than the square-safe-area layout, not from a quality change (quality=88 unchanged).

### 2.2 Gallery declares the captured device

`scripts/gen_examples_gallery.py` now reads the manifest `device` field:

- alt text: `... - rendered in the host simulator (466x466 round panel)`
- thumbnail pill: `host sim 466 round`
- card markup: `<div class="example-thumb" data-shot-device="round466">`

`website/assets/style.css` clips round-panel captures to a circle so the card does not show
black square corners:

```css
.example-thumb[data-shot-device="round466"] img,
.example-thumb[data-shot-device="round466"]::after { border-radius: 50%; }
```

Entries without a device field keep the old `host sim` tag, so the change is additive for
any future square capture.

## 3. Verification (raw output)

```
$ node tests/gallery_shots.js
PASS manifest lists 9 host-rendered reference shots with provenance
PASS 9 thumbnails are square webp, <= 65536 B, digest-locked
PASS capture_shots --check confirms every shot is newer than its sources
PASS gallery embeds 9 reference thumbnails
PASS 2 legacy esp32sim shots preserved
PASS 9 reference shots record device=round466 and the gallery card declares it
ALL GALLERY_SHOTS TESTS PASSED
exit=0
```

Browser probe of the generated gallery (localhost static serve + Playwright, `file://`
would not load the CSS):

```json
{
  "count": 9,
  "radius": "50%",
  "tag": "host sim 466 round",
  "alt": "Word Ring - rendered in the host simulator (466x466 round panel)",
  "loaded": 460
}
```

Screenshot evidence: `artifacts/r399/gallery-round-card.png` (round card with intact bezel,
no square corners, pill legible).

Other gates:

```
$ python3 scripts/gen_examples_gallery.py --check
examples.html gallery up to date (125 cards)          (exit 0)

$ python3 scripts/check_website.py
API missing: none / invented: none / duplicates: none / signatures not found: none

$ node tools/lume/lume.js check examples/app_manager --no-emu
RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tests/wearable-spec-audit.js --check
PASS wearable-spec-audit: 0 violations across 125 apps   (exit 0)

$ node tests/design_token_audit.js --check
PASS design-token-audit --check: 0 unaccepted violations across 125 apps
exemption baseline: matches committed baseline (7 rule(s))   (exit 0)

$ npm test --prefix tools/lume
# pass 121  # fail 0

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 41 namespaces (115 JS, 283 d.ts, 0 warning(s))

$ node tools/playground/build.mjs   (x2)
PASS runtime modules runtime/wrist.js, runtime/shell.js
PASS esbuild-wasm assets and 125 editable sources
PASS prelude 102632 bytes; 125 apps
(second run byte-identical; no git diff under website/playground)

$ git diff --stat 44125905 HEAD -- firmware/ sdkconfig* runtime/
(empty)
```

Full host-harness sweep on the committed tree (211 `tests/*.js` files):

```
$ fail=0; for f in tests/*.js; do node "$f" >/tmp/r399-$(basename $f).out 2>&1 || { echo "FAIL $f"; fail=$((fail+1)); }; done; echo "SWEEP_DONE fail=$fail"
SWEEP_DONE fail=0
```

(The pre-commit sweep reported `FAIL tests/r381_docs_freshness.js` and
`FAIL tests/r383_design_guard.js`; both are dirty-tree guards — the first compares a fresh
gallery generation against the working tree, the second allows only r383 files as tracked
drift — and are green once this round is committed.)

Commits and scope:

```
$ git log --oneline 44125905..HEAD
47224016 chore(r399): recapture wrist gallery thumbnails on the round 466 profile
d8ea9f64 feat(r399): gallery declares the captured device profile
aa098602 test(r399): lock the round-device provenance of the reference shots
b00dba90 docs(r399): report, roadmap result and known simplifications

$ git status --short --untracked-files=no
(empty)
```

## 4. Unverified / not done

- **Host render only**: the CSS `border-radius: 50%` clip is not the 1.75c panel bezel, and
  DOM/CSS metrics differ from LVGL/AMOLED. Real round-panel clipping, colour and glyph
  legibility remain unverified (no `idf.py build`, no esp32sim, no board).
- **Only the nine reference apps** were re-captured; the remaining 83 gallery apps still
  use whatever shot they had (square 480 or esp32sim legacy). A round pass over the whole
  gallery is a later round.
- **`capture_shots --check` remains hash-based**: it notices app/runtime source changes but
  will not re-flag a shot when the simulator device profile changes. The manifest `device`
  field is now locked by `tests/gallery_shots.js`, not by `--check`.
- **No Playwright simulator round**: `tools/simulator/verify.js` was not run this round; the
  page change is covered by the served-HTML probe above.
- Milestone checkboxes untouched.
