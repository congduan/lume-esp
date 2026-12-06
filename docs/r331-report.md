# Lume r331 Report -- Native `lume.base64` Primitive

## 0. Baseline and Working Tree Check

Raw pre-work check output:

```text
$ git fetch origin && git log -1 --oneline && git status --short --untracked-files=no && git rev-list --left-right --count HEAD...origin/main && df -h /
9e09089d (HEAD -> main) docs(r330): record verification report and esp32sim evidence
6	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   45G  2.9G  95% /
```

Baseline HEAD is `9e09089d` (`docs(r330): record verification report and esp32sim evidence`), 6 commits ahead of `origin/main` (`786a8b30`), with a clean working tree prior to edits.

---

## 1. Empirical Source Audit

Every assumption was verified directly against the repository before editing:

| Item | File & Lines | Empirical Finding |
|---|---|---|
| Existing `.d.ts` style (`crypto`, `compress`, `lume` exports) | `runtime/types/lume.d.ts:1786-1830`, `:1889-1895` | `lume.crypto` (:1792-1812) and `lume.compress` (:1822-1830) document zero-copy typed arrays (subarray `byteOffset` honoured, no JS callbacks while pointers live, caller-owned `Uint8Array` output, negative error codes). `declare namespace lume` exports `const crypto: typeof lume.crypto;` (:1893) and `const compress: typeof lume.compress;` (:1894); added `const base64: typeof lume.base64;` directly between them. |
| `lume-crypto` component & binding pattern | `firmware/components/lume-crypto/lume_crypto.c:33-71`, `:221-229`; `include/lume_crypto.h:1-6`; `firmware/components/lume-engine/lume_engine.c:3584-3600` | `lume_crypto.c` defines `bytes_view_t` (:33-37), `bytes_view()` (:41-57), `uint8_view()` (:60-64), and `ranges_overlap()` (:66-71). `lume_crypto_register()` (:221-229) builds the namespace with `JS_NewObject(ctx)` + `JS_SetPropertyStr(ctx, obj, name, JS_NewCFunction(...))` + `JS_SetPropertyStr(ctx, lume, "crypto", crypto)`. `lume_engine.c:3590-3600` declares `extern void lume_crypto_register(...)` and calls it inside `register_bindings()`. |
| Existing `examples/luna` consumer | `examples/luna/app.js:83, 104-106`; `examples/luna/moon_tex.js:2` | `luDecode` at `:104` was a hand-written JS base64 decoder allocating a fixed `Uint8Array(65536)` and returning the whole buffer without reporting decoded length. Single call site at `:105` (`luDecode(MOON_TEX.base64)`); `MOON_TEX.base64` is 87,384 ASCII chars ending in `==`, decoding to 65,536 bytes (`256 * 128 * 2` RGB565). Grep confirmed no second base64 or data URI usage in `examples/luna/`. |
| Existing `base64` references in repo | `grep -rn "base64" firmware/ runtime/ tools/ tests/ examples/ website/` | No existing `lume.base64` namespace or partial implementation. Only hits were `mbedtls_base64_encode` in `lume-hotreload` (REPL/screenshot wire framing), LVGL ThorVG SVG data-URI parser, vendored QuickJS-NG `Uint8Array` proposal helpers, and `examples/luna`. |
| Host runner & playground stubs | `tests/lib/prelude_runner.js:406-438`; `website/playground/runtime.js:569-593, 657-658` | Both `cryptoStub()` and `compressStub()` return `-3` (unsupported) because mbedTLS / native inflate are absent on host/browser. Because base64 is pure computation with no hardware dependency, both `tests/lib/prelude_runner.js` and `website/playground/runtime.js` now ship an identical pure-JS RFC 4648 `base64Stub()` matching the C contract (100% consistent across host and browser playground, overridable via `options.base64`). |
| IRAM 16384 hard line | `docs/roadmap.md:848-860` | New pure-compute primitives must stay in flash `.text`/`.rodata`; IRAM 16,384 B hard line (`Remain 0`) must not be exceeded. |

Copied namespace construction pattern (`firmware/components/lume-crypto/lume_crypto.c:221-229` -> `lume_base64_register`):

```c
void lume_base64_register(JSContext *ctx, JSValue lume)
{
    JSValue b64 = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, b64, "encode", JS_NewCFunction(ctx, base64_encode, "encode", 2));
    JS_SetPropertyStr(ctx, b64, "decode", JS_NewCFunction(ctx, base64_decode, "decode", 3));
    JS_SetPropertyStr(ctx, b64, "encodedLength", JS_NewCFunction(ctx, base64_encoded_length, "encodedLength", 1));
    JS_SetPropertyStr(ctx, lume, "base64", b64);
}
```

---

## 2. API Contract, C Placement, and Design Trade-Offs

### 2.1 Public Contract (`runtime/types/lume.d.ts`)

```ts
declare namespace lume.base64 {
  function encode(src: ArrayBufferView, out: Uint8Array): number;
  function decode(src: ArrayBufferView | string, out: Uint8Array, opts?: { urlSafe?: boolean }): number;
  function encodedLength(n: number): number;
}
```

### 2.2 C Placement Decision

Implemented directly inside `firmware/components/lume-crypto/lume_crypto.c` (declared in `firmware/components/lume-crypto/include/lume_crypto.h`, invoked from `firmware/components/lume-engine/lume_engine.c:3600`):
- Zero new ESP-IDF components, zero Kconfig or `CMakeLists.txt` edits.
- Reuses `bytes_view_t`, `bytes_view()`, `uint8_view()`, and `ranges_overlap()` verbatim from `lume_crypto.c` with zero duplicated view-borrowing code.
- Pure stack + static 64-byte `const char s_b64_enc[64]` in `.rodata`; zero `malloc` calls.

### 2.3 Key Design Trade-Offs

1. **`encode()` returns bytes written (`>= 0`) instead of `0`:** Mirrors `lume.compress.inflate()` (`lume_compress.c:127`), which also produces a variable-length output and returns bytes written (`>= 0`) while keeping negative error codes (`-1`, `-2`, `-3`) unambiguous. Callers can immediately slice `out.subarray(0, n)` without a redundant `encodedLength()` call, while `encodedLength(n)` remains available for upfront buffer sizing.
2. **`urlSafe` on `decode()` only (not `encode()`):** `decode(src, out, { urlSafe: true })` accepts `-`/`_` in addition to standard `+`/`/` (default `urlSafe: false` strictly rejects `-`/`_` with `-1`). `encode()` emits standard RFC 4648 with `=` padding to keep scope tight and aligned with current app consumption (embedded textures, data URIs, token decoding).
3. **Output bounds, overlap, and input-size defense:**
   - `encode()` checks `out.length < 4 * ceil(src.length / 3)` before writing any byte and returns `-3` without modifying `out`; overlapping `src`/`out` views return `-2` to prevent corrupting unread source bytes; inputs exceeding `0x5FFFFFFD` bytes (where `4 * ceil(n/3)` would exceed `INT32_MAX`) return `-2`.
   - `decode()` caps input at `8 MiB` (`8 * 1024 * 1024` bytes, returning `-2` above that), skips ASCII whitespace (`' '`, `'\t'`, `'\r'`, `'\n'`), allows optional padding, rejects invalid/non-ASCII/embedded-NUL bytes with `-1`, rejects malformed streams (bad padding placement such as `"Zg="`, `"Zm9vYg="`, `"Zg=a"`, `"Zm9vYmE=="`, or `length % 4 == 1` such as `"Z"`, `"Zm9vY"`) with `-2`, and tracks buffer overflow without writing past `out.length` so `-1`/`-2` take precedence over `-3`. Exact in-place decode (`out.data == src.data`) is allowed since decoding shrinks 4:3; partial overlap returns `-2`.
   - `decode()` parses `opts` (`opts.urlSafe`) **before** borrowing any TypedArray backing store so no JS getter can run while a raw backing-store pointer is held.
4. **String input encoding in `decode()`:** JS strings are extracted via `JS_ToCStringLen` (UTF-8 bytes + exact byte length). Only ASCII base64 characters and ASCII whitespace are accepted; any non-ASCII byte (`>= 0x80`) or embedded NUL (`0x00`) returns `-1`.

---

## 3. Consumer Migration (`examples/luna/app.js`)

### Return-Value Semantics Difference

Previously (`examples/luna/app.js:104-106`), `luDecode(b64)` allocated a fixed 65,536-byte `Uint8Array`, decoded into it with a hand-written JS loop, and returned the full 65,536-byte array without communicating the actual decoded byte count; the `luTex` loop always iterated over all `256 * 128` pixels.

With `lume.base64.decode(b64, out)` returning the exact decoded byte count `n` (or `< 0` on error), `luDecode` now returns `out.subarray(0, n)` and the `luTex` conversion loop uses the actual decoded length:

```js
function luDecodeJS(b64,out){var chars='ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/',lut={},n=0,v=0,bits=0;for(var i=0;i<chars.length;i++)lut[chars[i]]=i;for(i=0;i<b64.length;i++){var q=lut[b64[i]];if(q===undefined)break;v=(v<<6)|q;bits+=6;if(bits>=8){bits-=8;if(n<out.length)out[n++]=(v>>bits)&255;}}return n;}
function luDecode(b64){var out=new Uint8Array(65536),n=-1;if(typeof lume!=='undefined'&&lume.base64&&typeof lume.base64.decode==='function')n=lume.base64.decode(b64,out);if(n<0)n=luDecodeJS(b64,out);return out.subarray(0,n);}
var luTexBytes=luDecode(MOON_TEX.base64),luTexCount=Math.min(256*128,luTexBytes.length>>1),luTex=new Uint16Array(256*128);
for(var luI=0;luI<luTexCount;luI++)luTex[luI]=luTexBytes[luI*2]|luTexBytes[luI*2+1]<<8;
```

- When `lume.base64.decode` is present and returns `n >= 0`, `luDecode` uses the native path and slices `out.subarray(0, n)` (zero copy).
- When `lume.base64` is absent (e.g. minimal mock contexts like `tests/luna.js`) or returns `< 0`, it falls back cleanly to `luDecodeJS`, which also returns the exact byte count `n`.
- `luTexCount = Math.min(256 * 128, luTexBytes.length >> 1)` guarantees trailing uninitialized buffer bytes are never drawn if a shorter texture is supplied.
- No visual or interaction behavior in `examples/luna` was modified. No second base64 / data URI call site exists in `examples/luna/`.

Consistency evidence (`tests/r331_base64.js`):
- Decoded all 65,536 bytes of `MOON_TEX.base64` via both `prelude_runner.js` and the compiled C `lume_crypto.c` QuickJS-NG binary and verified byte-for-byte equality with `luDecodeJS`.
- Evaluated the bundled `examples/luna/app.js` with native `lume.base64.decode` enabled (`decodeCalls === 1`) vs disabled (`decodeCalls === 0`, fallback path) and verified `luSample(0, 0)`, `luSample(90, 0)`, and the entire 320x320 RGB565 `luPixels` framebuffer are pixel-for-pixel identical (`assert.deepEqual`).

---

## 4. Verification Outputs

### 4.1 New Harness: `node tests/r331_base64.js`

`tests/r331_base64.js` drives both `tests/lib/prelude_runner.js` (pure-JS host implementation) and the real firmware C source `firmware/components/lume-crypto/lume_crypto.c` compiled against vendored QuickJS-NG and minimal mbedTLS, using Node's `Buffer.from(...).toString('base64')` as an independent host oracle across 200 deterministic random payloads (Node `Buffer` is the test oracle only, not the implementation under test).

```text
$ node tests/r331_base64.js
PASS prelude_runner: lume.base64 full contract + 200 Buffer oracle cases + luna texture
PASS prelude_runner: decode > 8 MiB string returns -2
PASS native C (lume_crypto.c + QuickJS-NG): full contract + 200 Buffer oracle cases + luna texture
PASS examples/luna: native lume.base64.decode path matches fallback JS pixel-for-pixel
PASS regression: lume.crypto, lume.compress, and lume.base64 registered in .d.ts, C, and playground
ALL R331 BASE64 HARNESS CASES PASSED
```

### 4.2 Existing Luna Harness + Firmware-Diff Guard Sync

Adding `lume.base64` into `firmware/components/lume-crypto/lume_crypto.c` and `include/lume_crypto.h` required registering those two paths in `tests/lib/r331_allow.js` (following the `r290_allow.js` / `r309_allow.js` / `r313_allow.js` precedent) and wiring it into `tests/lib/r166_guard.js`, `tests/board_abi.js`, `tests/controls_demo.js`, `tests/sd_files.js`, `tests/sd_gallery.js`, and `tests/sntp_consumers.js` (updating `ALLOWED.length` in `tests/r166_guard.js` from 115 to 117).

```text
$ node tests/luna.js
PASS luna: phase 2024-04-08; mutation proof
PASS luna: phase 2024-02-24; mutation proof
PASS luna: phase 2025-01-13; mutation proof
PASS luna: 2000 new-moon epoch; mutation proof
PASS luna: eight phase boundaries; mutation proof
PASS luna: distance April perigee window; mutation proof
PASS luna: terminator longitude wrap; mutation proof
PASS luna: texture wrap and nonflat albedo; mutation proof
PASS luna: latitude compression; mutation proof
PASS luna: inertia ends within 20 frames; mutation proof
PASS luna: frame call cap; mutation proof
PASS luna: idle tick causes zero draws; mutation proof
PASS luna: unset clock is labelled and uses example phase; mutation proof
PASS luna: pan and double tap reset; mutation proof

$ for f in tests/r166_guard.js tests/board_abi.js tests/controls_demo.js tests/sd_files.js tests/sd_gallery.js tests/sntp_consumers.js; do node "$f" >/dev/null && echo "PASS $f" || echo "FAIL $f"; done
PASS tests/r166_guard.js
PASS tests/board_abi.js
PASS tests/controls_demo.js
PASS tests/sd_files.js
PASS tests/sd_gallery.js
PASS tests/sntp_consumers.js
```

### 4.3 Full `tests/*.js` Regression Sweep

```text
$ total=0; fail=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fail=$((fail+1)); }; done; echo "TOTAL=$total PASS=$((total-fail)) FAIL=$fail"
TOTAL=159 PASS=159 FAIL=0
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
ℹ duration_ms 9934.723368

$ node tools/lume/lume.js check examples/luna --no-emu
[WARN] firmware image is stale (base d58e50dd): 1 runtime file(s) changed since; layout checks test the OLD runtime
lume check examples/luna

[PASS] bundle   95378 bytes (43 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
[WARN] firmware image is stale (base d58e50dd): 1 runtime file(s) changed since; layout checks test the OLD runtime
lume check examples/counter

[PASS] bundle   2249 bytes (31 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)
```

Emulator note: `examples/luna` has no entry in `tools/emu/layout_expectations.json` or `tools/lume/scan_specs.json`, and the prebuilt emu image is pinned at `d58e50dd` (predating r331's native `lume.base64` C binding), so emu was skipped for this pure-compute primitive.

### 4.5 Playground Snapshots, API Docs, Website Check, and ASCII Hygiene

```text
$ python3 scripts/gen_api_docs.py && python3 scripts/gen_api_docs.py --check
wrote website/api.html: 191 API rows, 9 global helpers
api.html is up to date with lume.d.ts (191 entries)

$ node tools/playground/build.mjs
...
PASS bundle luna 95378 bytes
...
PASS esbuild-wasm assets and 87 editable sources
PASS prelude 102632 bytes; 87 apps

$ sha256sum website/playground/apps/luna.js website/playground/sources.js website/playground/sources/luna.js > /tmp/r331_pg1.sha && node tools/playground/build.mjs >/dev/null && sha256sum -c /tmp/r331_pg1.sha && rm -f /tmp/r331_pg1.sha
website/playground/apps/luna.js: OK
website/playground/sources.js: OK
website/playground/sources/luna.js: OK

$ python3 scripts/check_website.py
examples.html gallery up to date (87 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base d58e50dd, 4/4 files ok)
API: 191 catalog entries, 191 type declarations, 38 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ git diff 9e09089d..HEAD -- firmware/ runtime/ examples/ tests/ website/playground/runtime.js | grep '^+' | grep -P '[^\x00-\x7F]' | wc -l
0
```

---

## 5. Firmware Build and `idf.py size` Delta

Build command (incremental inside existing `firmware/build`, no extra `-B` directory):

```bash
cd /opt/esp/esp-idf && env -u VIRTUAL_ENV IDF_PYTHON_ENV_PATH=/home/ubuntu/.espressif/python_env/idf5.5_py3.12_env bash -c '. ./export.sh >/dev/null 2>&1; cd /home/ubuntu/lume/firmware && idf.py build && idf.py size'
```

### 5.1 Baseline (`9e09089d`, pre-r331)

```text
lume.bin binary size 0x2f1ce0 bytes. Smallest app partition is 0x300000 bytes. 0xe320 bytes (2%) free.
                           Memory Type Usage Summary
┏━━━━━━━━━━━━━━━━━━━┳━━━━━━━━━━━━━━┳━━━━━━━━━━┳━━━━━━━━━━━━━━━━┳━━━━━━━━━━━━━━━┓
┃ Memory            ┃              ┃          ┃                ┃               ┃
┃ Type/Section      ┃ Used [bytes] ┃ Used [%] ┃ Remain [bytes] ┃ Total [bytes] ┃
┡━━━━━━━━━━━━━━━━━━━╇━━━━━━━━━━━━━━╇━━━━━━━━━━╇━━━━━━━━━━━━━━━━╇━━━━━━━━━━━━━━━┩
│ Flash Code        │      2057020 │          │                │               │
│    .text          │      2057020 │          │                │               │
│ Flash Data        │       888820 │          │                │               │
│    .rodata        │       888564 │          │                │               │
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
Total image size: 3087463 bytes (.bin may be padded larger)
```

### 5.2 Post-r331 (`lume.base64` added)

```text
[100%] Built target lume.elf
[100%] Built target gen_project_binary
lume.bin binary size 0x2f2370 bytes. Smallest app partition is 0x300000 bytes. 0xdc90 bytes (2%) free.
                           Memory Type Usage Summary
┏━━━━━━━━━━━━━━━━━━━┳━━━━━━━━━━━━━━┳━━━━━━━━━━┳━━━━━━━━━━━━━━━━┳━━━━━━━━━━━━━━━┓
┃ Memory            ┃              ┃          ┃                ┃               ┃
┃ Type/Section      ┃ Used [bytes] ┃ Used [%] ┃ Remain [bytes] ┃ Total [bytes] ┃
┡━━━━━━━━━━━━━━━━━━━╇━━━━━━━━━━━━━━╇━━━━━━━━━━╇━━━━━━━━━━━━━━━━╇━━━━━━━━━━━━━━━┩
│ Flash Code        │      2058604 │          │                │               │
│    .text          │      2058604 │          │                │               │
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
Total image size: 3089143 bytes (.bin may be padded larger)
```

### 5.3 Delta Summary

| Section | Baseline (`9e09089d`) | Post-r331 | Delta |
|---|---:|---:|---:|
| Flash Code (`.text`) | 2,057,020 B | 2,058,604 B | +1,584 B |
| Flash Data (`.rodata` + `.appdesc`) | 888,820 B | 888,916 B | +96 B |
| DIRAM (`.bss` + `.text` + `.data`) | 248,215 B | 248,215 B | 0 B |
| **IRAM (16,384 B hard line)** | **16,384 B (Remain 0)** | **16,384 B (Remain 0)** | **0 B (held)** |
| Total image size | 3,087,463 B | 3,089,143 B | +1,680 B |
| `lume.bin` | `0x2f1ce0` | `0x2f2370` | `+0x690` (+1,680 B) |

All new code and constant data (the 64-byte encoding alphabet table and property name strings) landed in Flash `.text`/`.rodata`; IRAM and DIRAM deltas are both `0 B`.

---

## 6. Disk and Artifacts Hygiene

- No secondary build directory (`-B`) was created; only `firmware/build` was updated incrementally.
- `tests/r331_base64.js` compiles its temporary QuickJS-NG host binary in `os.tmpdir()` and deletes it in a `finally` block (0 bytes added under `artifacts/`).
- Closing disk check: `/dev/vda2  50G  45G  2.8G  95% /`.

---

## 7. On-Device Acceptance Statement

**No on-device hardware acceptance was performed in this round.** All verification above is host-side (Node `prelude_runner.js`, host-compiled QuickJS-NG against `lume_crypto.c`, CLI unit tests, and ESP-IDF cross-compilation/size accounting). Real-board runtime behavior and timing on the Waveshare ESP32-S3-Touch-AMOLED-2.16 remain deferred to hardware bring-up.
