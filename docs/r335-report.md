# Lume r335 Report — Native DEFLATE Compression (`lume.compress.deflate`)

- **Round:** r335
- **Baseline HEAD:** `0a8ce91f` (`chore(fw-sync): publish latest firmware trio for browser esp32sim`)
- **Scope:** Add native `lume.compress.deflate(src, out, level?, format?)` backed by vendored miniz 3.1.0 `tdefl`, pair it with existing `lume.compress.inflate`, update TypeScript definitions / browser & host stubs / API docs, add host/native verification harness `tests/r335_compress_deflate.js`, add and register the 88th example `examples/compress_roundtrip/app.js`, and verify default ESP32-S3 firmware build, `idf.py size`, and `esp32sim` execution.
- **Hardware verification status:** **On-device acceptance has NOT been performed.** All runtime evidence below comes from host native QuickJS builds and `esp32sim` emulation. `esp32sim` does not model physical QSPI display timing, CST9220 touch interrupts, power/sleep current, or RF behaviour; physical board acceptance stays deferred to hardware bring-up.

---

## 0. Pre-work Environment Check

```text
0a8ce91f (HEAD -> main, origin/main) chore(fw-sync): publish latest firmware trio for browser esp32sim
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  4.0G  92% /
```

Working tree was clean (`git status --short --untracked-files=no` empty) and `HEAD` matched `origin/main` (`0 0`).

---

## 1. Empirical Baseline Audit

| # | Target | Observed Facts (File + Line Numbers) |
|---|---|---|
| 1 | `runtime/types/lume.d.ts:1884-1900` | `declare namespace lume.compress` declared only `inflate(src: ArrayBufferView, out: Uint8Array, format?: 'raw' \| 'zlib'): number`. Contract: `>= 0` bytes written (`0` valid for empty stream), `-1` bad argument type/format, `-2` malformed/truncated/checksum-mismatched stream, `-3` output buffer too small; browser playground / host prelude stubs return `-3` (unsupported). |
| 2 | `firmware/components/lume-compress/lume_compress.c:44-67, 72-134, 136-142` | `bytes_view()` (L44-60) borrows any TypedArray zero-copy via `JS_GetTypedArrayBuffer` and honours `byteOffset`/`byteLength`; `uint8_view()` (L63-67) restricts to `JS_TYPED_ARRAY_UINT8`; `compress_inflate()` (L72-134) validates args and maps errors via `LUME_COMPRESS_ERR_TYPE (-1)`, `LUME_COMPRESS_ERR_DATA (-2)`, `LUME_COMPRESS_ERR_LEN (-3)`; `lume_compress_register()` (L136-142) registers functions via `JS_SetPropertyStr` + `JS_NewCFunction`. |
| 3 | `firmware/components/lume-compress/miniz_tinfl.c:1-24` | Single-file vendored miniz 3.1.0 decompression-only subset (`tinfl_decompress`); `grep -n "tdefl" miniz_tinfl.c` returned 0 matches. |
| 4 | `firmware/components/lume-compress/VENDOR.md:1-29` | Documents miniz 3.1.0 `tinfl`, Unlicense/MIT license, and 4 Lume modifications (merged headers, dropped malloc helpers, `TINFL_USE_64BIT_BITBUF 0`, verbatim upstream slice). Updated in r335 to document `miniz_tdef.c` with matching discipline. |
| 5 | Repo-wide `deflate`/`tdefl`/`compress(` audit | No partial deflate implementation or second compression namespace exists in `firmware/components/lume-*`, `runtime/`, `tests/`, `tools/`, or `examples/`. Unrelated matches were vendored LVGL `lodepng.c`/`lz4.c`, QuickJS `cr_compress`, Node `zlib` in tests, and ESP32-S3 ROM linker symbols in `/opt/esp/esp-idf/components/esp_rom/esp32s3/ld/esp32s3.rom.ld:70-86` (critical finding detailed in §2.4). |
| 6 | `tools/emu/README.md:18` & `tools/emu/check_alloc_leak.py:21-45` | Uses `node tools/emu/prepare.mjs <app> <frame>`, `actions.txt` with `2.5 serial-file <frame>`, and `tools/emu/.cache/bin/esp32sim --chip s3 --board lume-amoled216 --boot rom --rom <rom> --bootloader ... --ptable ... --app ... --flash-mb 16 --psram-mb 8 --script <actions.txt> --max-seconds <N> --tft-png <png> --console all --no-dump`. |
| 7 | `tests/lib/prelude_runner.js:629-640` & `website/playground/runtime.js:963-974` | Both defined `compressStub()` with only `inflate` returning `-3` (unsupported) and calling `options.onWarn?.(...)`. Neither had `deflate`; r335 added matching `deflate` returning `-3` in both stubs (`prelude_runner.js` change explicitly reported here). |

---

## 2. Contract & Engineering Trade-offs

### 2.1 Signature, Format, and Level Semantics

```ts
lume.compress.deflate(
  src: ArrayBufferView,
  out: Uint8Array,
  level?: number,
  format?: 'raw' | 'zlib'
): number
```

- **Positional optional arguments (`level?`, `format?`) over an options object:** Chosen to mirror `lume.compress.inflate(src, out, format?)`, avoid JS property lookups/allocations on the native call path, and keep type checking strict (`level` must be a finite integer in `0..9`, default `6`; `format` must be `'raw'` or `'zlib'`, default `'raw'`; `undefined`/`null` select defaults; any out-of-range, non-integer, or wrong-typed argument returns `-1`).
- **Formats:** Default `'raw'` outputs RFC 1951 raw DEFLATE (symmetric with `inflate`'s default `'raw'`). `'zlib'` enables tdefl's built-in `TDEFL_WRITE_ZLIB_HEADER` + `mz_adler32` to emit RFC 1950 2-byte CMF/FLG header and 4-byte big-endian Adler-32 trailer. Both formats round-trip byte-for-byte with `lume.compress.inflate` and independent Node `zlib.inflateRawSync` / `zlib.inflateSync`.
- **Error codes (aligned with `inflate`):**
  - `>= 0`: exact compressed byte count written to `out` (empty input produces 2 bytes raw `[0x03, 0x00]` at level >= 1, 5 bytes raw stored block at level 0, or 8/11 bytes in zlib mode).
  - `-1` (`LUME_COMPRESS_ERR_TYPE`): missing args, non-TypedArray `src`, non-`Uint8Array` `out`, `level` outside integer `0..9` (e.g. `-1`, `10`, `2.5`, `NaN`, `Infinity`, string/object), or invalid `format`.
  - `-2` (`LUME_COMPRESS_ERR_DATA`): internal compressor error (OOM when allocating `tdefl_compressor`, or overlapping `src`/`out` byte ranges in the same `ArrayBuffer`; disjoint `subarray` slices of the same buffer are permitted).
  - `-3` (`LUME_COMPRESS_ERR_LEN`): `out` is too small to hold the compressed stream.

### 2.2 Output Buffer Strategy & Transient Compressor State

- **Zero heap output buffer allocation:** Unlike miniz's high-level `tdefl_compress_mem_to_heap`, r335 omits all malloc/realloc output wrappers and supplies a fixed-capacity `deflate_put_buf` callback (`lume_compress.c`) backed directly by the caller's `out` `Uint8Array` (`cap = out.length`). On overflow (`len > cap - written`), `deflate_put_buf` sets `sink.overflow = 1` and returns `MZ_FALSE` without writing past `out.length`, causing `tdefl_compress_buffer` to abort with `TDEFL_STATUS_PUT_BUF_FAILED`, mapped to `-3`.
  - **Truncated `out` semantics on `-3`:** Bytes outside `[out.byteOffset, out.byteOffset + out.byteLength)` are never written (verified via sentinel guards). For single-block inputs (`<= 24 KiB` with `TDEFL_LESS_MEMORY=1`), `deflate_put_buf` is called once at block flush and rejects before copying, leaving `out` untouched; for multi-block inputs, earlier complete blocks may be present in `out[0..written)` before the overflowing block aborts cleanly.
- **Transient `O(1)` compressor state (`tdefl_compressor`):**
  - `sizeof(tdefl_compressor)` is a fixed constant independent of input/output length (`~167 KiB` with `TDEFL_LESS_MEMORY=1`, retaining the full 32 KiB RFC 1951 sliding window; vs `~320 KiB` with `TDEFL_LESS_MEMORY=0`).
  - It cannot be placed on the stack because `ENGINE_TASK_STACK` (`firmware/components/lume-engine/lume_engine.c:71`) is `24576` bytes (24 KiB). It should not be a `static` global because static `.bss` consumes scarce internal ESP32-S3 DIRAM.
  - Therefore `compress_deflate` allocates `comp` via `js_malloc(ctx, sizeof(tdefl_compressor))` (which routes to 8 MiB PSRAM via `js_malloc_psram` on ESP32-S3 and standard `malloc` on host QuickJS, with zero `#ifdef` divergence) and frees it via `js_free(ctx, comp)` on every return path. `esp32sim` confirms `alloc.net=461984 alloc.live=167` remains completely flat across all 13 seconds (0 bytes leaked).

### 2.3 Level 0 / 1 / 6 / 9 Compression Ratio Comparison

Measured on the real firmware C source (`lume_compress.c` + vendored miniz 3.1.0 `miniz_tdef.c`, raw RFC 1951):

| Payload | Input Size | Level 0 (store) | Level 1 (fast) | Level 6 (default) | Level 9 (max) | Ratio (L6/L9) |
|---|---:|---:|---:|---:|---:|---:|
| `rep2k` (repetitive telemetry) | 2,048 B | 2,053 B | 96 B | 95 B | 95 B | 4.6% |
| `rich4k` (semi-repetitive tokens) | 4,096 B | 4,101 B | 1,132 B | 757 B | 757 B | 18.5% |
| `compress_roundtrip` app payload (`esp32sim`) | 2,048 B | — | 348 B | — | — | 17.0% (L1) |

Monotonicity holds across all tested inputs (`L9 <= L6 <= L1 < L0`), and `L0` emits RFC 1951 stored blocks (`+5 B` block header overhead).

### 2.4 Determinism Source & ESP32-S3 ROM Symbol Isolation Discovery

- **Determinism:** Output is pinned to vendored upstream `miniz` tag `3.1.0` (`miniz_tdef.c` verbatim lines 36-1384 and 1461-1480 + `miniz.c` `mz_adler32` lines 40-66) with `MINIZ_USE_UNALIGNED_LOADS_AND_STORES=0`, `MINIZ_HAS_64BIT_REGISTERS=0`, and `TDEFL_LESS_MEMORY=1`. This forces both x86_64 host and 32-bit Xtensa ESP32-S3 onto the exact same aligned `tdefl_compress_normal` + 32-bit bit-packing path, so identical `(input, level, format)` yields bit-identical output across runs and architectures.
- **Critical `esp32sim` discovery — ESP32-S3 ROM miniz symbol collision:**
  - `/opt/esp/esp-idf/components/esp_rom/esp32s3/ld/esp32s3.rom.ld:70-86` exports `mz_adler32`, `tdefl_*`, and `tinfl_decompress = 0x40000828` as absolute linker symbols **without `PROVIDE()`**.
  - On our first `esp32sim` run of `examples/compress_roundtrip`, `lume.compress.deflate` succeeded (because `miniz_tdef.c` already prefixed `lume_tdefl_*` / `lume_mz_adler32`), but `lume.compress.inflate` panicked Core 1 (`LoadProhibited`, `Backtrace ... 0x08050600 |<-CORRUPTED`).
  - Root cause verified via `nm` and `/opt/esp/esp-idf/components/esp_rom/include/miniz.h:600-623`: the un-prefixed `tinfl_decompress` call in `compress_inflate` had been silently hijacked by ROM `0x40000828`, whose miniz 1.x `tinfl_decompressor` struct is `10,988 B` versus vendored miniz 3.1.0's `8,384 B`, smashing `~2.6 KiB` past `compress_inflate`'s stack frame.
  - Adding `#define tinfl_decompress lume_tinfl_decompress` right before `#include "miniz_tinfl.c"` in `lume_compress.c` isolates inflate from ROM without modifying `miniz_tinfl.c` or inflate's JS contract; `nm` confirmed both `lume_tinfl_decompress` (`0x4207aa64`) and `lume_tdefl_*` (`0x4207c564..0x4207d43c`) now link cleanly from flash, and `esp32sim` ran cleanly with zero panics.

---

## 3. Consumer App (`examples/compress_roundtrip/app.js`)

- **Adaptive shim:** Copied verbatim from `examples/archive_view/app.js:1-96` (`__A_*` 480x480 logical-canvas scaling shim, no-op at 480x480).
- **UI & behaviour:** Single-screen dark-theme layout (all ASCII copy, zero Unicode icons, button `NEXT` 52 px tall, font sizes >= 12 px, card radii <= 12 px):
  - Top card: `SRC 2048 B  DEFL <m> B  RATIO <pct>%`.
  - Middle card: pure `View` track + reactive fill bar proportional to `deflLen / srcLen`.
  - Bottom controls: `Button` `NEXT` cycling levels `1 -> 6 -> 9 -> 1`, re-running `deflate` + `inflate` byte-by-byte verification, updating `LEVEL <l>  MATCH  OK/FAIL`.
  - Guard: `if (!comp || typeof comp.deflate !== 'function')` renders `deflate n/a` cleanly without throwing.
  - Heartbeat: 1 Hz `lume.system.setInterval` logging `DEFLATE level=... src=... defl=... ratio=...% MATCH ...` via `lume.log` (falling back to `console.log` on host/playground).
- **Registration:** Registered as the 88th example (39 round + 49 square) in `tools/playground/build.mjs`, `website/playground/page.js`, `website/playground/index.html`, regenerated `website/playground/{apps,sources}/compress_roundtrip.js`, `website/playground/sources.js`, `website/examples.html` (`88 / EXAMPLE`), and synced catalog count guards (`tests/design_token_audit.js`, `tests/ws_echo.js`).
- **`tools/emu/layout_expectations.json`:** Not modified. That spec holds calibrated pixel-ROI definitions for a curated subset of core apps (not all 88 examples); `compress_roundtrip` is covered by `design_token_audit.js` (0 violations), `lume check --no-emu`, and direct visual inspection of `artifacts/r335/tft.png`.

---

## 4. Firmware Build, `idf.py size`, and `firmware/` Diff Scope

Built in isolated `firmware/build-r335` against temporary `firmware/sdkconfig.r335` (copied from default `firmware/sdkconfig`, non-profile default build — `deflate` is enabled by default). `CMakeLists.txt` did not need modification because `lume_compress.c` includes `miniz_tdef.c` directly (identical to `miniz_tinfl.c`), preserving single-source compatibility with `tests/compress.js` and `.github/workflows/tests.yml:430`.

### `idf.py size` Output (`build-r335`, final with ROM symbol isolation)

```text
lume.bin binary size 0x2882d0 bytes. Smallest app partition is 0x300000 bytes. 0x77d30 bytes (16%) free.
                           Memory Type Usage Summary
┏━━━━━━━━━━━━━━━━━━━┳━━━━━━━━━━━━━━┳━━━━━━━━━━┳━━━━━━━━━━━━━━━━┳━━━━━━━━━━━━━━━┓
┃ Memory            ┃              ┃          ┃                ┃               ┃
┃ Type/Section      ┃ Used [bytes] ┃ Used [%] ┃ Remain [bytes] ┃ Total [bytes] ┃
┡━━━━━━━━━━━━━━━━━━━╇━━━━━━━━━━━━━━╇━━━━━━━━━━╇━━━━━━━━━━━━━━━━╇━━━━━━━━━━━━━━━┩
│ Flash Code        │      1856924 │          │                │               │
│    .text          │      1856924 │          │                │               │
│ Flash Data        │       656196 │          │                │               │
│    .rodata        │       655940 │          │                │               │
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
Total image size: 2654807 bytes (.bin may be padded larger)
```

### Size Comparison vs r334 Baseline (`docs/r334-report.md`)

| Metric | r334 Baseline | r335 (`tdefl` only, pre-ROM fix) | r335 Final (`tdefl` + `lume_tinfl_decompress`) | Delta (Final vs r334) |
|---|---:|---:|---:|---:|
| Flash Code (`.text`) | 1,840,304 B | 1,850,220 B | 1,856,924 B | **+16,620 B** (+9,916 B `tdefl` + 6,704 B `lume_tinfl_decompress` no longer discarded for ROM) |
| Flash Data (`.rodata`) | 653,076 B | 655,908 B | 656,196 B | **+3,120 B** (+2,832 B `tdefl` tables + 288 B `tinfl` tables) |
| DIRAM (`.text`/`.bss`/`.data`) | 182,119 B | 182,119 B | 182,119 B | **0 B** |
| **IRAM (hard line 16,384 B)** | **16,384 B (Remain 0)** | **16,384 B (Remain 0)** | **16,384 B (Remain 0)** | **0 B (held)** |
| `lume_compress.c.obj` (`size`) | 7,780 B | 21,110 B | 21,115 B | **+13,335 B** (`.data=0`, `.bss=0`) |
| `lume.bin` (partition 3 MiB) | `0x2835b0` | `0x286780` | `0x2882d0` | +19,744 B (`0x77d30` / 490,800 B / 16% free) |

The Flash delta is bounded and acceptable: ~12.7 KiB adds full native RFC 1951 + RFC 1950 compression (`lume_tdefl_compress` 2,592 B, `tdefl_start_dynamic_block` 1,603 B, `tdefl_optimize_huffman_table` 1,395 B, `tdefl_flush_block` 1,368 B, `tdefl_compress_block` 1,073 B, `compress_deflate` 734 B, `lume_mz_adler32` 274 B, `lume_tdefl_init` 232 B, plus lookup tables in `.rodata`), and the remaining ~6.9 KiB brings `lume_tinfl_decompress` (6,520 B) into flash so `inflate` no longer crashes in ROM. Internal DIRAM and IRAM deltas are strictly `0 B`.

### `firmware/` Diff Stat (`git diff --stat 0a8ce91f..HEAD -- firmware/`)

```text
 firmware/components/lume-compress/VENDOR.md       |   44 +
 firmware/components/lume-compress/lume_compress.c |  166 ++-
 firmware/components/lume-compress/miniz_tdef.c    | 1633 +++++++++++++++++++++
 3 files changed, 1833 insertions(+), 10 deletions(-)
```

No files outside `firmware/components/lume-compress/` were modified under `firmware/`. `firmware/build-r335` and `firmware/sdkconfig.r335` were removed after verification (`df -h /`: `/dev/vda2 50G 44G 3.9G 92% /`).

---

## 5. `esp32sim` Evidence (`artifacts/r335/`)

Command followed `tools/emu/README.md` + `tools/emu/check_alloc_leak.py` (`actions.txt`: `2.5 serial-file /home/ubuntu/lume/artifacts/r335/app.frame`, `--max-seconds 15`, real `build-r335` images).

- Artifacts: `artifacts/r335/tft.png` (676 KiB <= 1.5 MiB), `artifacts/r335/serial.log`, `artifacts/r335/actions.txt`, `artifacts/r335/app.frame`.
- Raw serial output excerpts:

```text
I (1704) lume-engine: engine task up (pinned core 1), PSRAM free=5155252 bytes
I (1777) lume-engine: runtime up; eval app '<home>' (5127 bytes)
I (1968) lume-engine: app eval ok; entering event loop
I (1970) lume-perf: alloc.net=463296 alloc.live=166
I (2672) lume-engine: engine recv RELOAD -> recycle runtime
I (2699) lume-engine: runtime up; eval app '<embedded-demo>' (4935 bytes)
I (2761) lume-engine: js: DEFLATE level=1 src=2048 defl=348 ratio=17% MATCH OK
RELOAD OK 4935
I (2763) lume-engine: app eval ok; entering event loop
I (2765) lume-perf: alloc.net=461984 alloc.live=167
I (3765) lume-engine: js: DEFLATE level=1 src=2048 defl=348 ratio=17% MATCH OK
I (3767) lume-perf: alloc.net=461984 alloc.live=167
I (4767) lume-engine: js: DEFLATE level=1 src=2048 defl=348 ratio=17% MATCH OK
I (4769) lume-perf: alloc.net=461984 alloc.live=167
...
I (14789) lume-engine: js: DEFLATE level=1 src=2048 defl=348 ratio=17% MATCH OK
I (14791) lume-perf: alloc.net=461984 alloc.live=167
```

**Emulator caveat:** `esp32sim` executes the real Xtensa firmware binary and rendering pipeline under a simulated clock; it does not validate real QSPI bus timing, physical touch interrupts, power draw, or radio coexistence. On-device acceptance remains pending.

---

## 6. Verification Output (Raw)

### 6.1 `node tests/r335_compress_deflate.js`

```text
PASS native round-trip: empty / 1B / rep2k / rle32k / rand4k / rand64k x L0,1,6,9 x raw+zlib
PASS native compressibility: rep2k L0=2053 L1=96 L6=95 L9=95; rich4k L0=4101 L1=1132 L6=757 L9=757
PASS native determinism: repeated calls byte-identical across L0,1,6,9 x raw+zlib
PASS native out-too-small: returns -3 with sentinels intact (0B / exact-1 / multi-block)
PASS native validation: level/format/src/out type checks (-1), overlap (-2), TypedArray src
PASS native subarray/byteOffset: src & out offsets honoured, sentinels untouched
PASS node:zlib independently decodes native raw/zlib/L0/empty streams byte-exact
PASS website/playground/runtime.js: lume.compress.deflate returns -3 and compress_roundtrip does not crash
PASS tests/lib/prelude_runner.js stub (-3) + examples/compress_roundtrip consumer (real zlib, stub, n/a guard)
ALL r335_compress_deflate CHECKS PASSED
```

### 6.2 Full Host Harness Sweep (`tests/*.js`) & CLI Unit Tests (`npm test --prefix tools/lume`)

```text
TESTS_SWEEP total=162 fail=0
```

```text
# tests 90
# suites 0
# pass 90
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

### 6.3 `lume check --no-emu`, Playground Idempotence, Docs & ASCII Checks

```text
lume check examples/compress_roundtrip
[PASS] bundle   4935 bytes (16 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
RESULT: PASS (4 steps, 0 failed; exit 0)

lume check examples/counter
[PASS] bundle   2249 bytes (13 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
RESULT: PASS (4 steps, 0 failed; exit 0)

playground_diff_lines=0
api.html is up to date with lume.d.ts (197 entries)
examples.html gallery up to date (88 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base 14080216, 4/4 files ok)
API: 197 catalog entries, 197 type declarations, 38 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

hand-written non-ASCII added lines: 0
```
