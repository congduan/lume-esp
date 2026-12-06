# Lume r332 Report -- `lume.crypto` Digest Family Extension (MD5 / SHA-1)

## 0. Baseline and Working Tree Check

Raw pre-work check output:

```text
$ git fetch origin && git log -1 --oneline && git status --short --untracked-files=no && git rev-list --left-right --count HEAD...origin/main && df -h /
0af8a891 (HEAD -> main, origin/main) chore(fw-sync): publish latest firmware trio for browser esp32sim
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   45G  2.8G  95% /
```

Baseline HEAD is `0af8a891` (`chore(fw-sync): publish latest firmware trio for browser esp32sim`), synced 0/0 with `origin/main`, with a clean working tree prior to edits.

---

## 1. Empirical Source Audit

Every assumption was verified directly against the repository and ESP-IDF headers before editing:

| Item | File & Lines | Empirical Finding |
|---|---|---|
| Existing `lume_crypto.c` primitives & helpers | `firmware/components/lume-crypto/lume_crypto.c:24-71`, `:74-134`, `:221-229`, `:231-495` | `bytes_view_t` (`:33-37`), `bytes_view()` (`:41-57`), and `uint8_view()` (`:60-64`) borrow TypedArray backing stores zero-copy with `byteOffset` honoured. `crypto_sha256` (`:74-96`) computes into a stack `digest[32]`, copies to `out.data`, frees both `ArrayBuffer` handles, and returns `0` / `-1` / `-2`. `lume_crypto_register` (`:221-229`) registers functions on a fresh `JS_NewObject(ctx)`. r331 `base64` (`:231-495`) follows the same contract-comment, error-macro, zero-malloc discipline. |
| Header exports | `firmware/components/lume-crypto/include/lume_crypto.h:1-9` | Exports only `lume_crypto_register` and `lume_base64_register`; error macros live privately in `lume_crypto.c`. |
| mbedTLS config availability | `firmware/sdkconfig:2298`; `firmware/sdkconfig.r309-off:2299`; `/opt/esp/esp-idf/components/mbedtls/port/include/mbedtls/esp_config.h:2253`, `:2542-2546` | `MBEDTLS_MD5_C` is unconditionally `#define`d in `esp_config.h:2253`. `MBEDTLS_SHA1_C` is guarded by `#if CONFIG_MBEDTLS_SHA1_C` (`esp_config.h:2542-2543`), and `CONFIG_MBEDTLS_SHA1_C=y` is enabled in both `firmware/sdkconfig:2298` and `firmware/sdkconfig.r309-off:2299`. No `sdkconfig` or Kconfig edits were needed. |
| mbedTLS headers & one-shot prototypes | `/opt/esp/esp-idf/components/mbedtls/mbedtls/include/mbedtls/md5.h:166-168`; `sha1.h:194-196`; `library/md5.c:317-342`; `library/sha1.c:354-378` | Both one-shot prototypes exist and return `int`: `int mbedtls_md5(const unsigned char *input, size_t ilen, unsigned char output[16]);` and `int mbedtls_sha1(const unsigned char *input, size_t ilen, unsigned char output[20]);`. Both allocate `mbedtls_md5_context` / `mbedtls_sha1_context` on the stack (`init` -> `starts` -> `update` -> `finish` -> `free`), with zero heap allocation (`malloc`). |
| Existing link closure | `firmware/build/lume.map:1384-1385`, `:1432-1433` | Both `libmbedcrypto.a(md5.c.obj)` (`mbedtls_md5`) and `libmbedcrypto.a(sha1.c.obj)` (`mbedtls_sha1`) were already linked into `lume.elf` via `md.c.obj`, so binding them adds only the QuickJS wrapper functions. |
| Public TypeScript types | `runtime/types/lume.d.ts:1786-1812` | `declare namespace lume.crypto` documented `sha256`, `hmacSha256`, `crc32`, `aesCtr` with zero-copy, `byteOffset`, minimum `out` length, and numeric return codes. |
| Host & playground stubs | `tests/lib/prelude_runner.js:6, 403-418`; `website/playground/runtime.js:566-581` | Both defined `cryptoStub()` returning `-3` for `sha256`/`hmacSha256`/`crc32`/`aesCtr` with `...(options.crypto || {})` override. `prelude_runner.js:6` already imported `{ createHash } = require('node:crypto')`. |
| Existing consumer & harness | `examples/crypto_check/app.js:98-278`; `tests/crypto_check.js:98, 188-193, 226-230` | `crypto_check` displays 4 diagnostic cards inside `[76, 404]` (`safeBox` 328x328) with 19 static nodes; `tests/crypto_check.js:188-193` verifies default prelude `-3` (`UNSUPPORTED`) for the original 4 rows (kept intact), `:98` counts 16-byte+`...` truncations, and `:226-230` checks static node budget. |
| Duplicate-implementation scan | `grep -rn "md5\|sha1\b" firmware/components/ runtime/ tests/ tools/ examples/ website/ \| grep -vi sha256` | No prior `lume.crypto.md5` or `lume.crypto.sha1` implementation anywhere in the repository (only WebSocket handshake SHA-1 in `tools/gateway/ws.js:13`). |

---

## 2. API Contract and Design Trade-Offs

### 2.1 Public Contract (`runtime/types/lume.d.ts`)

```ts
declare namespace lume.crypto {
  function md5(data: ArrayBufferView, out: Uint8Array): number;
  function sha1(data: ArrayBufferView, out: Uint8Array): number;
}
```

Return codes (matching `lume_crypto.c`):
- `0`: success (`16` bytes written for `md5`, `20` bytes written for `sha1`).
- `-1`: bad argument type (`data` not a TypedArray or `out` not a `Uint8Array`).
- `-2`: `out.byteLength` shorter than minimum (`< 16` for MD5, `< 20` for SHA-1); `out` is not modified.
- `-3`: internal mbedTLS failure (mbedTLS one-shot returned non-zero).
- `-4`: algorithm disabled at compile time (`MBEDTLS_MD5_C` / `MBEDTLS_SHA1_C` undefined).

### 2.2 Key Design Trade-Offs

1. **mbedTLS one-shot APIs (`mbedtls_md5` / `mbedtls_sha1`) and availability proof:**
   Empirical inspection of `md5.h:166-168`, `sha1.h:194-196`, `md5.c:317-342`, and `sha1.c:354-378` confirmed that ESP-IDF v5.5.5's mbedTLS 3.6 provides non-deprecated one-shot `mbedtls_md5` and `mbedtls_sha1` using stack-allocated contexts (zero `malloc`). Both `MBEDTLS_MD5_C` (`esp_config.h:2253`) and `MBEDTLS_SHA1_C` (`firmware/sdkconfig:2298`, `firmware/sdkconfig.r309-off:2299`) are enabled by default and already linked via `md.c.obj`, adding only `+512 B` of Flash `.text` and `0 B` of IRAM/DIRAM/Flash Data.

2. **Compile-time disabled policy: register `-4` stub vs omit property (comparison with r140 `lume.perf`):**
   In r140 (`lume_engine.c:3603-3616`), the entire `lume.perf` namespace is omitted when `CONFIG_LUME_PERF_PROFILE` is off because it is a debug/profiling-only namespace that should not exist in production builds. By contrast, `lume.crypto` is an always-present standard library namespace whose contract is to return numeric negative codes without throwing JS exceptions. Under `#if defined(MBEDTLS_MD5_C)` / `#if defined(MBEDTLS_SHA1_C)` in `lume_crypto.c`, the `#else` branch registers a stub returning `LUME_CRYPTO_ERR_UNAVAILABLE` (`-4`). This ensures:
   - the `-4` return code documented in `lume.d.ts` is live and empirically verified in compiled C (`tests/r332_crypto_digest.js` compiles `lume_crypto.c` against `r91_crypto_mbedtls_config.h` where both macros are undefined and asserts `-4`);
   - apps calling `lume.crypto.md5` / `lume.crypto.sha1` on a stripped firmware build receive `-4` instead of an uncaught `TypeError`;
   - consumers such as `examples/crypto_check/app.js` still guard `if (typeof lume.crypto.md5 !== 'function')` so older pre-r332 firmware or partial host mocks render `md5 n/a` / `sha1 n/a` cleanly.

3. **Zero-copy `byteOffset` and overlap safety:**
   Both `crypto_md5` and `crypto_sha1` reuse `bytes_view()` and `uint8_view()` verbatim from `lume_crypto.c:41-64`, holding both backing `ArrayBuffer` handles alive across the synchronous mbedTLS call with zero JS callbacks while pointers are live. The digest is written to a stack buffer (`uint8_t digest[16]` / `digest[20]`) and copied into `out.data` only when `mbedtls_*` returns `0`, which guarantees `subarray()` offsets are honoured, trailing bytes beyond 16/20 are untouched, and in-place overlapping `data`/`out` views work safely.

4. **Host & browser playground stubs and non-circular verification:**
   - `tests/lib/prelude_runner.js` keeps `sha256`/`hmacSha256`/`crc32`/`aesCtr` returning `-3` (preserving existing `tests/crypto_check.js` contract) and implements `md5`/`sha1` via `node:crypto`'s `createHash` with realm-safe TypedArray/`Uint8Array` validation and `byteOffset` handling.
   - `website/playground/runtime.js` implements pure-JS RFC 1321 MD5 and FIPS 180-4 SHA-1 with the identical contract (no Node dependency in browser).
   - `tests/r332_crypto_digest.js` includes its own independent naive pure-JS RFC 1321 / FIPS 180-4 reference (zero `node:crypto`) and cross-checks all four implementations (naive pure-JS reference, `prelude_runner.js` via `node:crypto`, `website/playground/runtime.js` pure-JS, and compiled C `lume_crypto.c` + QuickJS-NG + ESP-IDF mbedTLS) on standard RFC vectors and 200 deterministic random vectors (including 64-byte block boundaries 55/56/57/63/64/65/119/120/127/128/129).

---

## 3. Consumer Extension (`examples/crypto_check/app.js`)

- Added `MD5 DIGEST` and `SHA-1 DIGEST` diagnostic cards for the same switchable static `PAYLOADS[idx]` data.
- **Hex display choice:** follows existing `digestText()` 16-byte hex convention -- MD5 renders all 16 bytes (`32` hex chars, no `...` since 16 bytes is the complete digest), and SHA-1 renders the first 16 bytes (`32` hex chars) followed by `...`.
- **Missing-function guard:** `if (typeof lume.crypto.md5 !== 'function') return 'md5 n/a';` and `if (typeof lume.crypto.sha1 !== 'function') return 'sha1 n/a';` (pure ASCII, highlighted in amber `#FFD78E`, no throw).
- **Layout preservation:** all four existing cards (`SHA-256 DIGEST` y=90, `HMAC-SHA256 TOKEN` y=150, `CRC-32 (U32)` y=210, `AES-128-CTR LOOPBACK` y=270) keep their exact anchors and copy. Enabled `scroll: 'vertical', scrollbar: 'auto'` on the 328x328 `safeBox` (`[76, 404]`) and placed `MD5 DIGEST` at `y=330` and `SHA-1 DIGEST` at `y=390` (25 static nodes total, well under `LUME_MAX_NODES = 128`).
- Updated `tests/crypto_check.js` static predicates for the 3rd 16-byte+`...` truncation row (`SHA-1`) and 25-node static tree (`<= 26`), and regenerated `website/playground/apps/crypto_check.js`, `website/playground/sources/crypto_check.js`, and `website/playground/sources.js` via `node tools/playground/build.mjs` (confirmed idempotent across two runs).

---

## 4. Verification Outputs

### 4.1 New Harness: `node tests/r332_crypto_digest.js`

Oracle sources: RFC 1321 Appendix A.5 (7 MD5 vectors), FIPS 180-4 / RFC 3174 (6 SHA-1 vectors), independent naive pure-JS reference, and Node `crypto.createHash` across 200 deterministic random payloads.

```text
$ node tests/r332_crypto_digest.js
PASS naive pure-JS MD5 & SHA-1 reference matches RFC 1321 / FIPS 180-4 and node:crypto
PASS 200 deterministic random vectors: naive pure-JS reference agrees with node:crypto
PASS prelude_runner: md5 & sha1 RFC vectors + byteOffset + error codes + 200 random vectors
PASS website/playground/runtime.js: md5 & sha1 pure-JS stub matches full contract + 200 random vectors
PASS native C (MBEDTLS_MD5_C + MBEDTLS_SHA1_C enabled): full contract + 200 random vectors + existing crypto smoke
PASS native C (MBEDTLS_MD5_C & MBEDTLS_SHA1_C disabled): returns -4 without throwing
PASS regression: .d.ts, lume_crypto.c, prelude_runner, and playground runtime expose md5/sha1 and existing members
PASS examples/crypto_check: renders MD5/SHA-1 digests, handles -4, and guards missing functions with n/a
ALL R332 CRYPTO DIGEST HARNESS CASES PASSED
```

### 4.2 Updated Consumer Harness: `node tests/crypto_check.js`

```text
$ node tests/crypto_check.js
PASS CRC-32 table cross-checks against zlib.crc32 (independent reference)
PASS default payload Lume: SHA/HMAC hex matches node:crypto, AES loopback OK
PASS rendered text stream carries the computed digest, not just ctx state
PASS NEXT button cycles 3 payloads and wraps; empty payload does not crash
PASS negative codes render numerically: ERR -2 / ERR -1, never ERR 0
PASS -3 from any primitive renders UNSUPPORTED (host/playground stub reality)
PASS default no-crypto host stub shows UNSUPPORTED for all four rows
PASS CRC-32 u32: 4294967295 is VALID, not ERR -1; seed chaining used once
PASS all UI string literals ASCII-only (r64)
PASS numeric < 0 / !== 0 error discrimination, no truthy branch
PASS digest truncation to 16 bytes + "..." in both SHA and HMAC rows
PASS CRC unsigned String(c2 >>> 0) with negative-only guard
PASS header declares LUME_MAX_NODES budget and app is plain global script
PASS static tree <= 26 nodes
PASS playground manifest includes crypto_check
PASS generated playground source is byte-identical to the example
PASS firmware/ runtime/ tools/lume/ byte-identical to baseline 3514c76
PASS MUTATION delete -3/UNSUPPORTED branch -> error predicate FAILS
PASS MUTATION non-ASCII UI literal -> ASCII predicate FAILS
PASS MUTATION fake/full digest (drop truncation) -> predicate FAILS
PASS MUTATION signed CRC render -> unsigned predicate FAILS
PASS MUTATION touch firmware/ -> diff predicate FAILS (then restored)
PASS MUTATION touch runtime/ -> diff predicate FAILS (then restored)
PASS crypto_check harness: all live, static and mutation checks green
```

### 4.3 Full `tests/*.js` Regression Sweep

```text
$ total=0; fail=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fail=$((fail+1)); }; done; echo "TOTAL=$total PASS=$((total-fail)) FAIL=$fail"
TOTAL=160 PASS=160 FAIL=0
```

### 4.4 CLI Tests and `lume check`

```text
$ npm test --prefix tools/lume
...
ℹ tests 90
ℹ suites 0
ℹ pass 90
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 5985.894876

$ node tools/lume/lume.js check examples/crypto_check --no-emu
lume check examples/crypto_check

[PASS] bundle   5069 bytes (17 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (17 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)
```

### 4.5 API Docs, Website Check, Playground Idempotency, and ASCII Hygiene

```text
$ python3 scripts/gen_api_docs.py && python3 scripts/gen_api_docs.py --check
wrote website/api.html: 193 API rows, 9 global helpers
api.html is up to date with lume.d.ts (193 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (87 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base 9ebd67d4, 4/4 files ok)
API: 193 catalog entries, 193 type declarations, 38 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ sha256sum website/playground/apps/crypto_check.js website/playground/sources.js website/playground/sources/crypto_check.js > /tmp/r332_pg.sha && node tools/playground/build.mjs >/dev/null && sha256sum -c /tmp/r332_pg.sha && rm -f /tmp/r332_pg.sha
website/playground/apps/crypto_check.js: OK
website/playground/sources.js: OK
website/playground/sources/crypto_check.js: OK

$ git diff -- firmware/ runtime/ examples/ tests/ website/playground/runtime.js | grep '^+' | grep -P '[^\x00-\x7F]' | wc -l
0
```

---

## 5. Firmware Build and `idf.py size` Delta

Incremental build inside existing `firmware/build` (no `-B` directory):

```bash
cd /opt/esp/esp-idf && env -u VIRTUAL_ENV IDF_PYTHON_ENV_PATH=/home/ubuntu/.espressif/python_env/idf5.5_py3.12_env bash -c '. ./export.sh >/dev/null 2>&1; cd /home/ubuntu/lume/firmware && idf.py build && idf.py size'
```

### 5.1 Post-r332 Raw `idf.py size` Output

```text
[100%] Built target lume.elf
[100%] Built target gen_project_binary
lume.bin binary size 0x2f2570 bytes. Smallest app partition is 0x300000 bytes. 0xda90 bytes (2%) free.
                           Memory Type Usage Summary
┏━━━━━━━━━━━━━━━━━━━┳━━━━━━━━━━━━━━┳━━━━━━━━━━┳━━━━━━━━━━━━━━━━┳━━━━━━━━━━━━━━━┓
┃ Memory            ┃              ┃          ┃                ┃               ┃
┃ Type/Section      ┃ Used [bytes] ┃ Used [%] ┃ Remain [bytes] ┃ Total [bytes] ┃
┡━━━━━━━━━━━━━━━━━━━╇━━━━━━━━━━━━━━╇━━━━━━━━━━╇━━━━━━━━━━━━━━━━╇━━━━━━━━━━━━━━━┩
│ Flash Code        │      2059116 │          │                │               │
│    .text          │      2059116 │          │                │               │
│ Flash Data        │       888916 │          │                │               │
│    .rodata        │       888660 │          │                │               │
│    .appdesc       │          256 │          │                │               │
│ DIRAM             │       248215 │    72.63 │          93545 │        341760 │
│    .bss           │       123056 │    36.01 │                │               │
│    .text          │       101891 │    29.81 │                │               │
│    .data          │        23268 │     6.81 │                │               │
│ IRAM              │        16384 │    100.0 │              0 │         16384 │
│    .text          │        15356 │    93.73 │                │               │
│    .vectors       │         1028 │     6.27 │                │               │
│ RTC FAST          │           72 │     0.88 │           8120 │          8192 │
│ RTC SLOW          │           32 │     0.39 │           8160 │          8192 │
└───────────────────┴──────────────┴──────────┴────────────────┴───────────────┘
Total image size: 3089655 bytes (.bin may be padded larger)
```

### 5.2 Delta vs r331 Baseline

| Section | r331 Baseline | Post-r332 | Delta |
|---|---:|---:|---:|
| Flash Code (`.text`) | 2,058,604 B | 2,059,116 B | +512 B |
| Flash Data (`.rodata` + `.appdesc`) | 888,916 B | 888,916 B | 0 B |
| DIRAM (`.bss` + `.text` + `.data`) | 248,215 B | 248,215 B | 0 B |
| **IRAM (16,384 B hard line)** | **16,384 B (Remain 0)** | **16,384 B (Remain 0)** | **0 B (held)** |
| Total image size | 3,089,143 B | 3,089,655 B | +512 B |
| `lume.bin` | `0x2f2370` | `0x2f2570` | `+0x200` (+512 B) |

Link map verification (`firmware/build/lume.map:76284-76292`):
- `.text.crypto_sha1`: `0xd0` (208 B)
- `.text.crypto_md5`: `0xcd` (205 B)

Both symbols are linked with their full `mbedtls_md5` / `mbedtls_sha1` implementations in Flash `.text`, with `0 B` IRAM and `0 B` DIRAM impact.

---

## 6. Disk and Artifacts Hygiene

- Only `firmware/build` was updated incrementally; no secondary `-B` build directory was created.
- `tests/r332_crypto_digest.js` compiles its temporary QuickJS-NG host binaries under `os.tmpdir()` and deletes them in `finally` (0 bytes added under `artifacts/`).
- Closing disk check: `/dev/vda2  50G  45G  2.8G  95% /`.

---

## 7. On-Device Acceptance Statement

**No on-device hardware acceptance was performed in this round.** All verification above is host-side (Node `prelude_runner.js`, browser `website/playground/runtime.js`, host-compiled QuickJS-NG + mbedTLS against `lume_crypto.c`, CLI unit tests, and ESP-IDF cross-compilation/size accounting). Real-board runtime behavior and timing on the Waveshare ESP32-S3-Touch-AMOLED-2.16 remain deferred to hardware bring-up.
