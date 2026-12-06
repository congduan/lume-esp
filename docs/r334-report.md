# Lume r334 Report -- Streaming Digest `lume.crypto.digestInit` / `digestUpdate` / `digestFinal` (SHA-256 / MD5 / SHA-1)

## 0. Baseline and Working Tree Check

Raw pre-work check output:

```text
$ git fetch origin && git log -1 --oneline && timeout 20 git status --short --untracked-files=no && git status --short && git rev-list --left-right --count HEAD...origin/main && df -h /
6e901fd5 (HEAD -> main, origin/main) docs(r333): add host build cache and CI inventory report
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  4.0G  92% /
```

Baseline HEAD is `6e901fd5` (`docs(r333): add host build cache and CI inventory report`), synced 0/0 with `origin/main`, clean working tree.

---

## 1. Empirical Source Audit

Every design decision was verified directly against the repository sources and ESP-IDF headers before editing:

| Item | File & Lines | Empirical Finding |
|---|---|---|
| Existing `lume_crypto.c` helpers & registration | `firmware/components/lume-crypto/lume_crypto.c:22-30`, `:44-75`, `:85-171`, `:296-306` | `#include "mbedtls/md.h"` is already present (`:29`); `bytes_view_t` (`:44-48`), `bytes_view()` (`:52-68`), and `uint8_view()` (`:71-75`) borrow TypedArray backing stores zero-copy with `byteOffset` honoured. `crypto_sha256` (`:85-107`), `crypto_md5` (`:111-139`), and `crypto_sha1` (`:143-171`) use stack digest buffers and return `0` / negative codes (`-1..-4`). `lume_crypto_register()` (`:296-306`) registers methods via `JS_SetPropertyStr` + `JS_NewCFunction`. No `CMakeLists.txt` changes needed (`REQUIRES quickjs-ng mbedtls`). |
| Public TypeScript types | `runtime/types/lume.d.ts:1786-1828` | `declare namespace lume.crypto` documents zero-copy TypedArray inputs, caller-owned `Uint8Array` outputs, and negative error codes (`-1..-4`). |
| ESP-IDF mbedTLS streaming MD API | `/opt/esp/esp-idf/components/mbedtls/mbedtls/include/mbedtls/md.h:24-30`, `:70-81`, `:122-138`, `:149`, `:159`, `:174`, `:197`, `:235`, `:276`, `:295`, `:316`; `library/md.c:139-189`, `:255-332`, `:420-600` | Verified exact prototypes: `mbedtls_md_info_from_type` (`:149`), `mbedtls_md_init` (`:159`), `mbedtls_md_free` (`:174`), `mbedtls_md_setup` (`:197`), `mbedtls_md_get_size` (`:235`), `mbedtls_md_starts` (`:276`), `mbedtls_md_update` (`:295`), `mbedtls_md_finish` (`:316`). `MBEDTLS_MD_MAX_SIZE` (`:70-81`) resolves to `64` on firmware (`CONFIG_MBEDTLS_SHA512_C=y`) and `32` in the minimal host config (`r91_crypto_mbedtls_config.h`). `mbedtls_md_context_t` (`:122-138`) stores raw C pointers (`md_info`, `md_ctx`, `hmac_ctx`), and `mbedtls_md_setup` (`md.c:448-495`) heap-allocates `ctx->md_ctx` via `mbedtls_calloc`, freed by `mbedtls_md_free` (`md.c:321`). |
| `sdkconfig` algorithm availability | `firmware/sdkconfig:2290-2299`; `/opt/esp/esp-idf/components/mbedtls/port/include/mbedtls/esp_config.h:2238, 2253` | `CONFIG_MBEDTLS_HARDWARE_SHA=y` (`:2290`), `CONFIG_MBEDTLS_ROM_MD5=y` (`:2291`), `CONFIG_MBEDTLS_SHA1_C=y` (`:2298`), `CONFIG_MBEDTLS_SHA512_C=y` (`:2299`). `MBEDTLS_MD_C` and `MBEDTLS_MD5_C` are unconditionally defined in `esp_config.h:2238, 2253`. `mbedtls_md_starts` is already linked in `firmware/build/lume.map:94139, 156143`. No `sdkconfig` edits needed. |
| Typed-array handle precedent (`iirState`) | `firmware/components/lume-engine/lume_dsp.c:287-369` | `dsp_iir_state` allocates a JS-owned `Float64Array(8*sections)` via `JS_NewArrayBufferCopy` + `JS_NewTypedArray` with an embedded magic sentinel (`IIR_STATE_MAGIC`) and zero raw pointers. |
| Engine runtime teardown precedent | `firmware/components/lume-engine/lume_engine.c:54`, `:3590-3600`, `:4794-4795`, `:4901-4903`, `:5217-5220` | Runtime-scoped native caches are reset via `lume_svg_cache_reset()` at all three `JS_FreeRuntime(rt)` teardown sites (`:4794`, `:4902`, `:5219`). |
| Host build cache & r332 harness | `tests/r332_crypto_digest.js:363-449`, `tests/lib/qjs_host_build.js:1-250`, `tests/lib/r91_crypto_mbedtls_config.h:1-18` | `buildHostBinary()` + `createScratchDir()` + `resolveMbedtlsRoot()` compile `lume_crypto.c` with QuickJS-NG + ESP-IDF mbedTLS in both enabled and disabled macro configurations. |
| Existing consumer & harness | `examples/crypto_check/app.js:98-305`, `tests/crypto_check.js:98, 188-193, 226-230` | `crypto_check` uses `__A_*` adaptive wrappers, `diagCard(y, h, label, sig, colFn)`, and vertical-scroll `safeBox`; had 25 static nodes (`<= 26` check in `tests/crypto_check.js:226-230`). |
| Duplicate-implementation scan | `grep -rn "digestInit\|digestUpdate\|digestFinal\|md_starts\|mdSetupHandle\|cryptoStream" firmware/ runtime/ tests/ tools/ examples/` | Zero prior streaming digest JS bindings anywhere in the repository (only `mbedtls_md_starts` in `firmware/build/lume.map`). |
| Baseline API docs & gallery | `python3 scripts/gen_api_docs.py --check`, `python3 scripts/check_website.py` | Baseline: **193 entries** in `website/api.html`, **87 cards** in `website/examples.html`, 0 errors. |

---

## 2. API Contract and Design Trade-Offs

### 2.1 Public Contract (`runtime/types/lume.d.ts`)

```ts
declare namespace lume.crypto {
  function digestInit(algorithm: 'sha256' | 'md5' | 'sha1'): Uint32Array | number;
  function digestUpdate(handle: Uint32Array, chunk: ArrayBufferView): number;
  function digestFinal(handle: Uint32Array, out: Uint8Array): number;
}
```

Return codes:
- `0`: success (`digestUpdate`, `digestFinal`).
- `Uint32Array(4)`: opaque JS-owned handle returned by `digestInit` on success.
- `-1`: bad argument type (non-string or unrecognized algorithm in `digestInit`; invalid handle shape/magic/slot; non-TypedArray `chunk`; non-`Uint8Array` `out`).
- `-2`: `out.byteLength` shorter than the algorithm digest size (`32` for SHA-256, `16` for MD5, `20` for SHA-1); `out` is untouched and the handle remains active.
- `-3`: internal failure (invalid digest metadata or unexpected non-negative non-zero error).
- `-4`: recognized algorithm (`'sha256'` / `'md5'` / `'sha1'`) disabled at compile time (`MBEDTLS_*_C` undefined or `mbedtls_md_info_from_type` returns `NULL`).
- `-5`: streaming digest pool full (all `16` static slots currently active).
- `-6`: handle already finalized, tampered, or invalidated by runtime reset (stale generation); `out` is untouched.
- `< -6`: verbatim negative mbedTLS error code (e.g., `MBEDTLS_ERR_MD_ALLOC_FAILED = -0x5180 = -20864`, `MBEDTLS_ERR_MD_BAD_INPUT_DATA = -0x5100 = -20736`).

### 2.2 Key Design Trade-Offs

1. **Handle storage (JS-owned `Uint32Array(4)` + fixed 16-slot static C pool vs raw `iirState` bytes):**
   Unlike `dsp_iir_state` (`firmware/components/lume-engine/lume_dsp.c:287-369`), whose state is 8 pure `double` coefficients/delays with no C pointers or destructor, `mbedtls_md_context_t` (`md.h:122-138`) embeds raw pointers (`const mbedtls_md_info_t *md_info`, `void *md_ctx`, `void *hmac_ctx`) and `mbedtls_md_setup()` allocates `md_ctx` on the heap (`md.c:448-495`) requiring `mbedtls_md_free()`. Storing `mbedtls_md_context_t` inside a JS TypedArray would expose raw pointers to JS mutation and leak heap memory when dropped. Instead, `digestInit()` mirrors `dsp_iir_state`'s JS-owned TypedArray idiom by returning a pointer-free `Uint32Array(4)` containing `[magic=0x4C554D44, slot_index, generation, active_flag]`, backed by a fixed static pool `s_digest_pool[16]` (320 B `.bss` + 4 B `s_digest_gen`). When all 16 slots are active, `digestInit()` returns `-5` (`LUME_CRYPTO_ERR_FULL`) rather than allocating unbounded contexts.

2. **Post-`digestFinal` invalidation, anti-aliasing, and runtime-reset leak protection:**
   On `digestFinal()`, `mbedtls_md_finish()` writes into a stack `uint8_t digest[MBEDTLS_MD_MAX_SIZE]` buffer, `mbedtls_md_free(&slot->md_ctx)` immediately releases the mbedTLS heap allocation, `slot->active` is cleared, and `handle[3]` is set to `0` before copying `digest` into `out.data` (zero `malloc` during both `digestUpdate` and `digestFinal`). Repeat `digestFinal` or `digestUpdate` returns `-6` without touching `out`. Because every `digestInit` assigns a monotonically increasing non-zero `uint32_t` generation (`s_digest_gen`), even hostile JS tampering (`h[3] = 1`) after a slot is freed or reused fails validation (`slot->gen != gen`) with `-6`. To guarantee zero leaks when an app exits or hot-reloads with open handles, `lume_crypto_digest_reset()` frees every active slot via `mbedtls_md_free()` and is wired into all three `JS_FreeRuntime(rt)` teardown sites in `firmware/components/lume-engine/lume_engine.c:4795, 4904, 5222` (alongside `lume_svg_cache_reset()`) as well as `lume_crypto_register()`.

3. **Verbatim mbedTLS error pass-through (never swallowed):**
   Empirical check of `md.h:24-30`, `sha256.h:23`, and `sha1.h:27` confirms all mbedTLS MD/SHA error codes are negative (`-0x0073` to `-0x5200`), completely disjoint from Lume's contract codes (`-1..-6`). Every `mbedtls_md_setup`, `mbedtls_md_starts`, `mbedtls_md_update`, and `mbedtls_md_finish` return value is checked; on non-zero return, `mbedtls_err_code(ret)` passes negative values through verbatim (and maps any unexpected positive non-zero return to `-3`), while still freeing `md_ctx` on `digestInit`/`digestFinal` failure so no slot or heap block is leaked.

4. **Host/browser parity without dual C implementations:**
   `firmware/components/lume-crypto/lume_crypto.c` contains no `#ifdef __HOST__` split: host verification compiles the exact firmware C file against QuickJS-NG and ESP-IDF mbedTLS. Matching JS stubs with the identical 16-slot pool and `Uint32Array(4)` handle contract were added to `tests/lib/prelude_runner.js` (`node:crypto`) and `website/playground/runtime.js` (pure-JS SHA-256/MD5/SHA-1) so `examples/crypto_check` runs cleanly in both host tests and the browser playground.

---

## 3. Consumer Extension (`examples/crypto_check/app.js`)

- Added a 64KB deterministic buffer (`STREAM_BUF[i] = i & 0xff`) and two diagnostic cards below `SHA-1 DIGEST` (`y=390`) using the existing `__A_*` shim and `diagCard()` helper:
  - `STREAM 64K SHA-256` (`y=450`): feeds 64 x 1KB `subarray()` chunks via `digestInit`/`digestUpdate`/`digestFinal`, compares all 32 bytes against one-shot `lume.crypto.sha256`, and displays the first 8 bytes (16 hex chars) + `STREAM MATCH` / `STREAM MISMATCH` (or `ERR <code>` / `UNSUPPORTED` / `stream n/a`).
  - `STREAM 64K MD5 / SHA-1` (`y=510`): runs 64 x 1KB streaming `md5` and `sha1` and displays `MD5 <8-hex>  SHA1 <8-hex>` (first 4 bytes each).
- Static tree grew from 25 to 31 nodes (under `LUME_MAX_NODES = 128`); updated node-budget assertion in `tests/crypto_check.js:226-230` (`<= 32`) and regenerated `website/playground` snapshots via `node tools/playground/build.mjs`.

---

## 4. Verification Outputs

### 4.1 New Harness: `node tests/r334_crypto_stream.js`

```text
$ node tests/r334_crypto_stream.js
PASS native C (SHA-256 + MD5 + SHA-1 enabled): streaming vectors, 64KB, zero-malloc update/final, error codes, pool recycling
PASS native C (MBEDTLS_MD5_C & MBEDTLS_SHA1_C disabled): digestInit returns -4 while sha256 still works
PASS prelude_runner.js: streaming digestInit/Update/Final matches full contract
PASS website/playground/runtime.js: pure-JS streaming digestInit/Update/Final matches full contract
PASS examples/crypto_check: 64KB streaming SHA-256 matches one-shot (STREAM MATCH) and shows MD5/SHA-1 prefixes
PASS static surface: .d.ts, lume_crypto.c, lume_crypto.h, lume_engine.c wire streaming digest and reset
ALL R334 CRYPTO STREAM HARNESS CASES PASSED
```

Verified inside the compiled C harness (`MBEDTLS_PLATFORM_MEMORY` + `mbedtls_platform_set_calloc_free`):
- Exact match against NIST / RFC 1321 / FIPS 180-4 vectors (`""`, `"abc"` byte-by-byte, block boundaries `0/1/55/56/63/64/65/119/128/129`, 64KB in 1KB and 137B chunks, interleaved concurrent handles, `Uint16Array` chunks, `subarray` `byteOffset` views).
- Zero `calloc` calls during `digestUpdate` (64 x 1KB x 3 algorithms) and `digestFinal`.
- Injected `calloc` failure during `digestInit('sha256')` returned `-20864` (`-0x5180` = `MBEDTLS_ERR_MD_ALLOC_FAILED`) verbatim with zero leaked allocations.
- 16-slot saturation returns `-5`, `digestFinal` recycles the slot, tampered stale handles return `-6`, and `lume_crypto_digest_reset()` drops live mbedTLS allocations to `0` (`allocs == frees`).

### 4.2 Full Host Harness Regression (`tests/*.js`)

```text
$ total=0; fails=0; for f in tests/*.js; do total=$((total + 1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails + 1)); }; done; echo "ALL_TESTS_DONE total=$total fails=$fails"
ALL_TESTS_DONE total=161 fails=0
```

### 4.3 CLI Unit Tests (`npm test --prefix tools/lume`)

```text
# tests 90
# suites 0
# pass 90
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

### 4.4 `lume check --no-emu`

```text
lume check examples/crypto_check

[PASS] bundle   6185 bytes (19 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)
lume check examples/counter

[PASS] bundle   2249 bytes (16 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)
```

### 4.5 Playground Build Idempotency, API Docs, and Website Check

```text
$ node tools/playground/build.mjs | tail -n 5
PASS bundle frame_budget 4855 bytes
PASS bundle bezier_picker 3970 bytes
PASS bundle spring_tuner 44587 bytes
PASS esbuild-wasm assets and 87 editable sources
PASS prelude 102632 bytes; 87 apps
# Second run diff: identical (PLAYGROUND BUILD IDEMPOTENT)

$ python3 scripts/gen_api_docs.py --check && python3 scripts/check_website.py
api.html is up to date with lume.d.ts (196 entries)
examples.html gallery up to date (87 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base 009fa4d9, 4/4 files ok)
API: 196 catalog entries, 196 type declarations, 38 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
```

Entry delta vs baseline: `193 -> 196` (+3: `lume.crypto.digestInit`, `lume.crypto.digestUpdate`, `lume.crypto.digestFinal`); gallery unchanged at `87` cards.

### 4.6 Non-ASCII Check on Hand-Written Diffs

```text
$ git diff -- firmware/ runtime/ tests/ examples/ website/playground/runtime.js | grep '^+' | grep -P '[^\x00-\x7F]' | wc -l
0
$ grep -P '[^\x00-\x7F]' tests/r334_crypto_stream.js | wc -l
0
```

---

## 5. Firmware Build and `idf.py size` Analysis

Built cleanly in an isolated build directory (`-B build-r334`) without modifying `firmware/sdkconfig`:

```bash
cd /opt/esp/esp-idf && env -u VIRTUAL_ENV IDF_PYTHON_ENV_PATH=/home/ubuntu/.espressif/python_env/idf5.5_py3.12_env bash -c '. ./export.sh >/dev/null 2>&1; cd /home/ubuntu/lume/firmware && idf.py -B build-r334 build && idf.py -B build-r334 size'
```

### 5.1 Raw Build Tail and `idf.py -B build-r334 size` Output

```text
[100%] Built target lume.elf
[100%] Built target gen_project_binary
lume.bin binary size 0x2835b0 bytes. Smallest app partition is 0x300000 bytes. 0x7ca50 bytes (16%) free.
                           Memory Type Usage Summary
┏━━━━━━━━━━━━━━━━━━━┳━━━━━━━━━━━━━━┳━━━━━━━━━━┳━━━━━━━━━━━━━━━━┳━━━━━━━━━━━━━━━┓
┃ Memory            ┃              ┃          ┃                ┃               ┃
┃ Type/Section      ┃ Used [bytes] ┃ Used [%] ┃ Remain [bytes] ┃ Total [bytes] ┃
┡━━━━━━━━━━━━━━━━━━━╇━━━━━━━━━━━━━━╇━━━━━━━━━━╇━━━━━━━━━━━━━━━━╇━━━━━━━━━━━━━━━┩
│ Flash Code        │      1840304 │          │                │               │
│    .text          │      1840304 │          │                │               │
│ Flash Data        │       653076 │          │                │               │
│    .rodata        │       652820 │          │                │               │
│    .appdesc       │          256 │          │                │               │
│ DIRAM             │       182119 │    53.29 │         159641 │        341760 │
│    .text          │       102019 │    29.85 │                │               │
│    .bss           │        56896 │    16.65 │                │               │
│    .data          │        23204 │     6.79 │                │               │
│ IRAM              │        16384 │    100.0 │              0 │         16384 │
│    .text          │        15356 │    93.73 │                │               │
│    .vectors       │         1028 │     6.27 │                │               │
│ RTC FAST          │           72 │     0.88 │           8120 │          8192 │
│ RTC SLOW          │           32 │     0.39 │           8160 │          8192 │
└───────────────────┴──────────────┴──────────┴────────────────┴───────────────┘
Total image size: 2635067 bytes (.bin may be padded larger)
```

### 5.2 Per-Object Delta and Attribution

Note on full-image totals: `firmware/build` (r332 baseline, `lume.bin = 0x2f2570`) was built under an older cached config without `CONFIG_LUME_RENDER_ENGINE=y` / `CONFIG_LUME_PERF_PROFILE=y` / `CONFIG_LUME_OTA_FW=y`, whereas a clean `-B build-r334` resolves those `sdkconfig` defaults (`lume.bin = 0x2835b0`). For exact apples-to-apples attribution of the r334 C change, `xtensa-esp32s3-elf-size` on `lume_crypto.c.obj` and link-map symbol sizes in `build-r334/lume.map` show:

| Object / Section | Pre-r334 (`firmware/build`) | Post-r334 (`build-r334`) | Delta | Attribution |
|---|---:|---:|---:|---|
| `lume_crypto.c.obj` `.text`+`.rodata` | 4,826 B | 6,537 B | **+1,711 B** | `crypto_digest_init` (`0x1ac` = 428 B), `crypto_digest_update` (`0xb6` = 182 B), `crypto_digest_final` (`0x138` = 312 B), `lume_crypto_digest_reset` (`0x29` = 41 B), handle helpers, literals/strings, and 3 new registrations in `lume_crypto_register`. |
| `lume_crypto.c.obj` `.bss` (DIRAM) | 0 B | 324 B | **+324 B** | `s_digest_pool[16]` (`0x140` = 320 B) + `s_digest_gen` (`0x4` = 4 B). |
| `lume_crypto.c.obj` `.data` | 0 B | 0 B | **0 B** | No initialized static globals. |
| **IRAM (16,384 B hard line)** | **16,384 B (Remain 0)** | **16,384 B (Remain 0)** | **0 B (held)** | No IRAM-placed code or data added. |
| mbedTLS link closure | `md.c.obj` already linked | unchanged | **0 new objs** | `mbedtls_md_setup/starts/update/finish/free` already linked in `libmbedcrypto.a(md.c.obj)`. |

---

## 6. Firmware Changes and Disk Hygiene

- **`firmware/` changes:** Modified `firmware/components/lume-crypto/lume_crypto.c`, `firmware/components/lume-crypto/include/lume_crypto.h`, and `firmware/components/lume-engine/lume_engine.c` (teardown `lume_crypto_digest_reset()` calls). No vendored sources, `CMakeLists.txt`, or `sdkconfig` files were modified (`firmware/sdkconfig` restored cleanly after `-B build-r334`).
- **Disk cleanup:** Removed `firmware/build-r334` via `rm -rf firmware/build-r334`. Closing `df -h /`:

```text
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  4.0G  92% /
```

---

## 7. On-Device Acceptance Statement

**No on-device hardware acceptance was performed in this round.** All verification above is host-side (compiled QuickJS-NG + ESP-IDF mbedTLS against `lume_crypto.c`, Node `prelude_runner.js`, browser `website/playground/runtime.js`, CLI unit tests, `lume check --no-emu`, and ESP-IDF Xtensa cross-compilation/size accounting). Real-board runtime behavior, hardware SHA peripheral throughput, and visual/touch acceptance on the Waveshare ESP32-S3-Touch-AMOLED-2.16 remain deferred to hardware bring-up.
