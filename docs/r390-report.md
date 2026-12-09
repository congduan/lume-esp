# r390 — `crypto_check` density fix (NATIVE-FIX, app layer only)

## §1 Background and verified baseline

`docs/r384-paradigm-disposition.md` lists `crypto_check` as **NATIVE-FIX / P2** ("self-check task is native, just compress the multi-line small text into sectioned large-value cards"). Before editing, `git fetch origin` returned `HEAD == origin/main == 859428f8b0bfc4bef281f32fd12db88b0e6670fe` on a clean `main` tree (r389 already pushed).

The old app was a 31-node static tree inside the `[76, 404]` round safe square: a vertical-scroll safe box with a `Crypto Check` title, a `NEXT` button (48px, `fontSize: 13`), a payload pill, and eight `diagCard`s. Each card was 54px tall holding a 12px label row and a 13px value row. So the audit saw `fontSizes: [12, 13, 20]` — the 12/13px micro-text the disposition flags.

Required probes (raw excerpts):

```text
$ node tests/wearable-spec-audit.js --json | (extract crypto_check)
{"typeLevels":3,"fontSizes":[12,13,20],"thinPads":[]}

$ grep -o "fontSize: [0-9]*" examples/crypto_check/app.js | sort | uniq -c
      1 fontSize: 12
      ... (13 on values + NEXT, 20 on title)

$ node -e 'node count via runApp' -> nodes: 31
```

## §2 Before / after

| Dimension | r389 baseline | r390 |
|---|---|---|
| fontSizes (audit) | `[12, 13, 20]` | `[20]` |
| typeLevels | 3 | 1 |
| diagCard label / value | 12px / 13px | 20px / 20px |
| diagCard height / pitch | 54 / 60 | 72 / 78 |
| NEXT button | 100x48, 13px | 114x72, 20px |
| payload pill | 30px tall, 13px text | 48px tall, 20px text |
| header title | 204x28 @ y=10 | 200x40 @ y=16 |
| static nodes | 31 | 31 (<= 128, unchanged) |
| bundle | ~6.1 KB | 6186 B |
| ASCII | yes | yes (all `fontSize` literals 20) |

Eight 72px cards do not fit a single 328px viewport, but the safe box already scrolls (`scroll: 'vertical'`, `scrollbar: 'auto'`); last card spans y=678..750 and stays reachable by scroll. No page or diagnostic was removed: SHA-256, HMAC-SHA256, CRC-32, AES-CTR loopback, MD5, SHA-1, and both 64K stream rows are all present.

## §3 Verification (raw output)

```text
$ node tests/wearable-spec-audit.js --check ; echo exit
PASS wearable-spec-audit: 0 violations across 125 apps
audit_exit=0

$ node tests/wearable-spec-audit.js --json (crypto_check)
{"typeLevels":1,"fontSizes":[20],"thinPads":[],"minPad":null}

$ node tools/lume/lume.js check examples/crypto_check --no-emu
[PASS] bundle   6186 bytes (20 ms)
[PASS] composition 125 playground (39 round + 86 square), 0 problems
[PASS] contract 40 namespaces (108 JS, 276 d.ts), 0 problems
RESULT: PASS (7 steps, 0 failed; exit 0)

$ node tests/crypto_check.js
PASS crypto_check harness: all live, static and mutation checks green

$ node tests/r332_crypto_digest.js -> ALL R332 CRYPTO DIGEST HARNESS CASES PASSED
$ node tests/r334_crypto_stream.js -> ALL R334 CRYPTO STREAM HARNESS CASES PASSED
```

Full regression (post-commit, clean tree so `r383_design_guard` / `r381_docs_freshness` pass):

```text
$ for f in tests/*.js; do node "$f" >/tmp/x 2>&1 || echo "FAIL $f"; done
DONE. FAILS:[]           # 0 FAIL across tests/*.js

$ npm test --prefix tools/lume
# pass 121  # fail 0

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 40 namespaces (108 JS, 276 d.ts, 0 warning(s))

$ node tests/design_token_audit.js
PASS zero unaccepted DESIGN-TOKENS violations (apps=125 violations=0)

$ LC_ALL=C grep -nP '[^\x00-\x7F]' examples/crypto_check/app.js -> ASCII OK
$ git diff --stat -- firmware/ sdkconfig* runtime/  -> (empty)

$ node tools/playground/build.mjs (2x) ; diff -q website/playground/sources/crypto_check.js examples/crypto_check/app.js
IDENTICAL   # second build leaves tree clean
```

## §4 Files changed

- `examples/crypto_check/app.js` — fonts 12/13 -> 20, card height 54->72 (pitch 78), NEXT 48->72, payload pill 30->48, header title height 40.
- `website/playground/{apps/crypto_check.js, sources.js, sources/crypto_check.js}` — regenerated products (sources byte-identical to example); `tools/playground/build.mjs` 2x idempotent; app count stays 125.

## §5 Deferred / not done

- **No `idf.py build`, no esp32sim, no board acceptance** — disk is ~94% (~3.1G free). Host-only verification. The 20px label/value inside 72px cards, the vertical-scroll feel to reach the last two stream cards, and the enlarged NEXT button are not visually confirmed on the 466-round panel.
- The crypto primitive logic, payload cycling, hex truncation, and return-code discipline are byte-for-byte unchanged (only style literals and card geometry moved); `crypto_check.js` / `r332` / `r334` confirm this.
- `website/assets/shots/crypto_check.webp` (if present) still shows the pre-fix micro-text layout; no screenshot regenerated this round.
- Milestone checkboxes untouched.

## §6 Note on round numbering

This round implements the **P2 NATIVE-FIX density fix for `crypto_check`**. The P2 `settings` density pass (grouped cards, 1461-line rewrite that needs native `Text` rows against the 128-node budget) was left to a dedicated engine round (`r391`) — it is a genuine architecture change (canvas `c.text` is locked to 14px on device, so >=20px text requires native Text nodes, which fights the 128-node cap) rather than a style bump, and was not attempted as an improvised controller takeover.
