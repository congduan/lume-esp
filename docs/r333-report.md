# Lume r333 Report — Shared Native Host-Harness Build Cache & CI Inventory Correction

- **Round**: r333
- **Baseline HEAD**: `4256f664` (`chore(fw-sync): publish latest firmware trio for browser esp32sim`)
- **Scope**: Test infrastructure (`tests/lib/qjs_host_build.js`, 9 native C host harnesses in `tests/`, `.gitignore`, `.github/workflows/tests.yml`). No firmware, prelude, `.d.ts`, playground, or example code changed.

---

## 0. Pre-Work Workspace Verification (Raw Output)

```text
$ git fetch origin && git log -1 --oneline && git status --short --untracked-files=no && git rev-list --left-right --count HEAD...origin/main && df -h /
4256f664 (HEAD -> main, origin/main) chore(fw-sync): publish latest firmware trio for browser esp32sim
0	0
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  4.0G  92% /
```

---

## 1. Baseline Problem Reproduction

Before r333, 9 standalone JS host harnesses each invoked `cc` from scratch to compile the same four vendored QuickJS-NG C files (`quickjs.c`, `dtoa.c`, `libregexp.c`, `libunicode.c`) — and `tests/r332_crypto_digest.js` compiled them twice (once with `MBEDTLS_MD5_C`/`MBEDTLS_SHA1_C` enabled and once disabled).

Baseline reproduction on `4256f664`:

```text
61120 ms rc=0 tests/r332_crypto_digest.js
33448 ms rc=0 tests/imgscale.js
32571 ms rc=0 tests/decode.js
32041 ms rc=0 tests/fft.js
31340 ms rc=0 tests/r331_base64.js
31288 ms rc=0 tests/crypto.js
31038 ms rc=0 tests/compress.js
29959 ms rc=0 tests/dsp.js
29017 ms rc=0 tests/alloc_inject.js
TOTAL 311844 ms
```

Observed side effects:
1. Total compile-plus-run time for just these 9 harnesses was **311.8 s (~5m 12s)** on every run.
2. `tests/r332_crypto_digest.js` took **61.1 s**, so any local sweep using `timeout 60 node "$f"` reproducibly aborted it with a false FAIL.
3. Temporary scratch directories were scattered across `artifacts/r82/`, `artifacts/r84/`, `artifacts/r85/`, `artifacts/r91/`, `artifacts/r92/`, `artifacts/r245/`, and `os.tmpdir()`.
4. `.github/workflows/tests.yml` had stale inventory metadata: JS host harnesses were labelled `(22)` when `tests/*.js` has grown to **160** files, and C host assertion harnesses mixed `[1/8]..[8/8]`, an unnumbered `ota_fw.c`, `[9/24]..[24/24]`, a `# 24 C host assertion harnesses` comment, and a `(25)` step title.

---

## 2. Empirical Inventory of the 9 Native Harnesses (Pre-Migration)

Each harness's exact compiler flags, includes, sources, and scratch locations were verified directly from source before migration:

| Harness (pre-r333 lines) | Driver C source | Firmware / Extra C sources | mbedTLS config & sources | Include dirs / extra headers | Flags / ldflags | Original scratch root |
|---|---|---|---|---|---|---|
| `tests/alloc_inject.js:21-30` | `tests/alloc_inject_host.c` | _(none)_ | _(none)_ | `-I quickjs-ng` | base5; `-lm -lpthread -ldl` | `os.tmpdir()/lume-alloc-inject-*` |
| `tests/fft.js:8-19` | `tests/fft_host.c` | `lume-engine/lume_fft.c` | _(none)_ | `-I quickjs-ng`, `sdkconfig.h` stub | base5; `-lm -lpthread -ldl` | `artifacts/r82/fft-host-*` |
| `tests/dsp.js:8-19` | `tests/dsp_host.c` | `lume-engine/lume_dsp.c` | _(none)_ | `-I quickjs-ng`, `sdkconfig.h` stub | base5; `-lm -lpthread -ldl` | `artifacts/r245/dsp-host-*` |
| `tests/imgscale.js:8-19` | `tests/imgscale_host.c` | `lume-engine/lume_imgscale.c` | _(none)_ | `-I quickjs-ng`, `-I lume-engine/include` | base5; `-lm -lpthread -ldl` | `artifacts/r84/imgscale-host-*` |
| `tests/decode.js:9-22` | `tests/decode_host.c` | `lume_image_decode.c`, `lume_imgscale.c`, `lume_image_pixels.c` | _(none)_ | `-I quickjs-ng`, `-I lume-engine/include` | base5; `-lm -lpthread -ldl -lz` | `artifacts/r85/decode-host-*` |
| `tests/compress.js:10-72` | `tests/compress_host.c` | `lume-compress/lume_compress.c` (includes `miniz_tinfl.c`) | _(none)_ | `-I tests/lib`, `-I quickjs-ng` | base5; `-lm -lpthread -ldl` | `artifacts/r92/compress-host-*` |
| `tests/crypto.js:14-27` | `tests/crypto_host.c` | `lume-crypto/lume_crypto.c` | `r91_crypto_mbedtls_config.h`; `sha256,md,aes,platform_util,constant_time` | `-I tests/lib`, `-I quickjs-ng`, `-I $mb/include` | base5; `-lm -lpthread -ldl` | `artifacts/r91/crypto-host-*` |
| `tests/r331_base64.js:335-418` | inline `b64_host.c` | `lume-crypto/lume_crypto.c` | `r91_crypto_mbedtls_config.h`; `sha256,md,aes,platform_util,constant_time` | `-I tests/lib`, `-I quickjs-ng`, `-I $mb/include` | base5; `-lm -lpthread -ldl` | `os.tmpdir()/lume-r331-b64-*` |
| `tests/r332_crypto_digest.js:366-448` | inline `digest_host.c` (x2) | `lume-crypto/lume_crypto.c` | Disabled: `r91_crypto_mbedtls_config.h` (5 files); Enabled: `r332_crypto_mbedtls_config.h` (+`md5.c`, `sha1.c`) | `-I tests/lib`, `-I quickjs-ng`, `-I $mb/include` | base5; `-lm -lpthread -ldl` | `os.tmpdir()/lume-r332-digest-*` |

Where `base5` = `['-O2', '-std=gnu11', '-D_GNU_SOURCE', '-DQUICKJS_NG_BUILD', '-funsigned-char']`. Note that `firmware/components/quickjs-ng/quickjs.c:1-3` guards `#include "lume_perf.h"` behind `#ifdef ESP_PLATFORM`, so all 9 host builds compile QuickJS-NG with identical effective flags and share a single QuickJS `.o` bucket.

---

## 3. Design & Key Trade-Offs (`tests/lib/qjs_host_build.js`)

Implemented a shared CommonJS build cache module `tests/lib/qjs_host_build.js` storing artifacts under `artifacts/host-build/` with three layered buckets:
- `qjs-<sha256_16>/`: shared QuickJS-NG object files (`quickjs.o`, `dtoa.o`, `libregexp.o`, `libunicode.o`) + `manifest.json`
- `mbedtls-<sha256_16>/`: shared mbedTLS object files per config bucket + `manifest.json`
- `<name>-<sha256_16>/`: linked harness binary + `manifest.json`
- `scratch/`: ephemeral per-run JS fixture directories created via `createScratchDir()` and removed in `finally`

### Trade-off 1: Pure Content SHA-256 + Include Closure vs. `mtime`
- Every cache key (`qjsKey`, `mbedtlsKey`, `binKey`) hashes **file byte contents** (via `node:crypto` SHA-256), normalized compiler flag arrays, linker flags, logical target `name`, and the first line of `cc --version`. File `mtime` is never read.
- Source files are scanned recursively for local `#include "..."` directives (plus explicit `MBEDTLS_CONFIG_FILE` and all `.h` files under `firmware/components/quickjs-ng/`), so edits to headers or included sources (e.g. `lume_image.h`, `miniz_tinfl.c`, `quickjs.h`, `r91_crypto_mbedtls_config.h`) deterministically invalidate affected keys while `git checkout` / `touch` timestamp shifts do not cause spurious rebuilds.

### Trade-off 2: mbedTLS Config Bucketing
- `crypto.js`, `r331_base64.js`, and the `disabled` build of `r332_crypto_digest.js` all use `tests/lib/r91_crypto_mbedtls_config.h` and the same 5 mbedTLS `.c` files -> they share one mbedTLS object bucket (`mbedtls-67f2bfe96718ab24`).
- The `enabled` build of `r332_crypto_digest.js` uses `r332_crypto_mbedtls_config.h` (which `#include "r91_crypto_mbedtls_config.h"` plus `MBEDTLS_MD5_C` and `MBEDTLS_SHA1_C`) and 7 mbedTLS `.c` files -> hashed into a separate bucket (`mbedtls-a4d1cfe08a4e054f`). Because `#include` closure is recursive, changes to `r91_crypto_mbedtls_config.h` invalidate both buckets.

### Trade-off 3: Concurrency Safety & Automatic Fallback on Corruption / Unwritable Cache
- **Lock-free atomic publication**: each cache miss compiles into a unique per-process staging directory inside `artifacts/host-build/.stage-<target>-<pid>-<rand>/`, writes `manifest.json` containing per-file SHA-256 digests, and atomically moves it into place with `fs.renameSync`. On POSIX same-filesystem rename, concurrent readers never observe partial `.o` or executable files, and if two processes race, the loser verifies the winner's manifest and discards its own staging directory. Unlike lockfiles, this cannot leave stale locks after `SIGKILL`.
- **Integrity check & fallback**: on cache hit, `verifyManifest()` verifies file presence, non-zero size, and SHA-256 digest against `manifest.json`. Corrupt buckets are renamed aside, purged, and rebuilt. If cache creation, rebuild, or cached-object linking fails for any reason (e.g., read-only filesystem or blocked cache path), `buildHostBinary()` catches the error and falls back automatically to direct full compilation in `os.tmpdir()`, returning a `cleanup()` callback executed in the harness's `finally` block.

---

## 4. Scratch Unification & `.gitignore`

- Harnesses that only compiled a C binary (`fft.js`, `dsp.js`, `imgscale.js`, `decode.js`, `crypto.js`, `alloc_inject.js`) no longer create per-run scratch directories under `artifacts/r82`/`r84`/`r85`/`r91`/`r245` or `os.tmpdir()`.
- Harnesses that still emit runtime JS test files (`compress.js`, `r331_base64.js`, `r332_crypto_digest.js`) now allocate ephemeral subdirectories under `artifacts/host-build/scratch/` via `createScratchDir(...)` and remove them in `finally`.
- Added `/artifacts/host-build/` to `.gitignore`.

---

## 5. CI Inventory Correction (`.github/workflows/tests.yml`)

| Item | Before r333 | After r333 |
|---|---|---|
| JS harness step comment & name | `# 22 standalone CommonJS harnesses...` / `name: JS host harnesses (22)` | Dynamic comment (no stale count) + cold-compile note (`~30-60s` expected on cold compile, shared cache under `artifacts/host-build/`) / `name: JS host harnesses` |
| JS harness progress banner | `echo "===== [$count] $f ====="` | Dynamic `files=(tests/*.js); total=${#files[@]}` -> `echo "===== [$count/$total] $f ====="` (currently `160`) |
| C harness comment | `# 24 C host assertion harnesses (8 original + 16 added in r191)` / `[9/24]..[24/24]` | `# 25 C host assertion harnesses (8 original + ota_fw.c added in r309 + 16 added in r191)` / `[10/25]..[25/25]` |
| C harness item labels | `[1/8]`, unnumbered `ota_fw.c`, `[2/8]..[8/8]`, `[9/24]..[24/24]` | Uniform `[1/25]` through `[25/25]` matching step name `C host assertion harnesses (25)` |
| Per-test timeout | None | Unchanged (no timeout added; CI serial execution remains untimed) |

---

## 6. Verification Results (Raw Output)

### 6.1 Cold Cache vs. Warm Cache vs. Baseline (9 Native Harnesses)

Unloaded sequential runs after `rm -rf artifacts/host-build` (cold) and immediately after (warm):

```text
=== §4.1 COLD CACHE RUN (unloaded, after rm -rf artifacts/host-build) ===
31361 ms rc=0 tests/r331_base64.js
4005 ms rc=0 tests/imgscale.js
2398 ms rc=0 tests/fft.js
1365 ms rc=0 tests/crypto.js
1534 ms rc=0 tests/compress.js
1071 ms rc=0 tests/dsp.js
525 ms rc=0 tests/decode.js
2081 ms rc=0 tests/r332_crypto_digest.js
264 ms rc=0 tests/alloc_inject.js
COLD_TOTAL_MS=44625

=== §4.2 WARM CACHE RUN (unloaded, immediate second pass) ===
769 ms rc=0 tests/r331_base64.js
3943 ms rc=0 tests/imgscale.js
2256 ms rc=0 tests/fft.js
986 ms rc=0 tests/crypto.js
1015 ms rc=0 tests/compress.js
646 ms rc=0 tests/dsp.js
102 ms rc=0 tests/decode.js
296 ms rc=0 tests/r332_crypto_digest.js
80 ms rc=0 tests/alloc_inject.js
WARM_TOTAL_MS=10115
```

Comparison summary (all 9/9 PASS in every mode):

| Harness | Baseline (`4256f664`) | Cold cache (r333) | Warm cache (r333) | Warm vs. Baseline |
|---|---:|---:|---:|---:|
| `tests/r331_base64.js` | 31,340 ms | 31,361 ms | 769 ms | -97.5% (40.8x) |
| `tests/imgscale.js` | 33,448 ms | 4,005 ms | 3,943 ms | -88.2% (8.5x) |
| `tests/fft.js` | 32,041 ms | 2,398 ms | 2,256 ms | -93.0% (14.2x) |
| `tests/crypto.js` | 31,288 ms | 1,365 ms | 986 ms | -96.8% (31.7x) |
| `tests/compress.js` | 31,038 ms | 1,534 ms | 1,015 ms | -96.7% (30.6x) |
| `tests/dsp.js` | 29,959 ms | 1,071 ms | 646 ms | -97.8% (46.4x) |
| `tests/decode.js` | 32,571 ms | 525 ms | 102 ms | -99.7% (319.3x) |
| `tests/r332_crypto_digest.js` | 61,120 ms | 2,081 ms | 296 ms | -99.5% (206.5x) |
| `tests/alloc_inject.js` | 29,017 ms | 264 ms | 80 ms | -99.7% (362.7x) |
| **Total (9 harnesses)** | **311,844 ms** | **44,625 ms** | **10,115 ms** | **-96.8% (30.8x)** |

- **Cold cache vs. Baseline**: `44,625 ms` vs `311,844 ms` (**-85.7%**, **7.0x** speedup) because QuickJS-NG is compiled once for the first harness and immediately reused by harnesses 2–9.
- **Warm cache vs. Cold cache**: `10,115 ms` vs `44,625 ms` (**-77.3%**, **4.4x** speedup).
- Cache disk footprint: `14M` (`artifacts/host-build`, 1 QuickJS bucket + 2 mbedTLS buckets + 10 harness binary buckets).

### 6.2 Cache Invalidation, Corruption Recovery & Fallback Experiments

```text
=== §4.3 CACHE INVALIDATION & FALLBACK EXPERIMENTS ===
EXP_A warm_hit: cached=true qjsCached=true binKey=cde56704811442a4 qjsKey=4075b11ac3e0b1e3
EXP_B touch_mtime_noop: cached=true qjsCached=true binKey=cde56704811442a4 qjsKey=4075b11ac3e0b1e3
EXP_C driver_change_rebuilds: cached=false qjsCached=true binKey=2c2429da5543456d (was cde56704811442a4)
EXP_D flag_change_rebuilds: cached=false qjsCached=true binKey=ffa45142370a0427 (was cde56704811442a4)
EXP_E corrupt_bin_recovered: cached=false fallback=false run_rc=0
EXP_F unwritable_fallback: fallback=true run_rc=0
ALL_CACHE_EXPERIMENTS_PASSED
```

### 6.3 Full JS Host Harness Sweep (`tests/*.js`)

```text
=== §4.4 FULL JS HOST HARNESS SWEEP (all tests/*.js) ===
JS_SWEEP total=160 pass=160 fail=0 elapsed_ms=48191
```

Note on timeout scans: prior to r333, `tests/r332_crypto_digest.js` ran 61.1 s (compiling QuickJS-NG twice), causing `timeout 60` sweeps to falsely report FAIL. Even on a cold cache, a single-harness cold compile of QuickJS-NG takes ~30 s; if an external runner applies a per-harness timeout, use `>= 120 s` to leave headroom under load.

### 6.4 CLI Unit Tests (`npm test --prefix tools/lume`)

```text
ℹ tests 90
ℹ suites 0
ℹ pass 90
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 9895.689574
```

### 6.5 API Docs & Website Freshness

```text
$ python3 scripts/gen_api_docs.py --check && python3 scripts/check_website.py
api.html is up to date with lume.d.ts (193 entries)
examples.html gallery up to date (87 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base 009fa4d9, 4/4 files ok)
API: 193 catalog entries, 193 type declarations, 38 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
```

### 6.6 `scripts/r290_c_sweep.sh`

```text
ALL CANVAS AA HOST TESTS PASSED
EXIT canvas_aa rc=0
...
ALL CANVAS AA QUALITY GATES PASSED
EXIT canvas_aa_quality rc=0
...
canvas_blit: all cases PASS
EXIT canvas_blit rc=0
...
canvas_prims: all cases PASS
EXIT canvas_prims rc=0
(exit code 0; all 18 C sweep targets exited rc=0)
```

### 6.7 CLI Bundle Check Regression (`lume check examples/counter --no-emu`)

```text
lume check examples/counter

[PASS] bundle   2249 bytes (45 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)
```

### 6.8 Git Status, Diff Stat, & Disk Space

```text
$ git status --short
(empty)

$ git diff --stat 4256f664..HEAD
 .github/workflows/tests.yml |  77 +++--
 .gitignore                  |   1 +
 tests/alloc_inject.js       |  34 +-
 tests/compress.js           |  31 +-
 tests/crypto.js             |  37 +--
 tests/decode.js             |  30 +-
 tests/dsp.js                |  28 +-
 tests/fft.js                |  28 +-
 tests/imgscale.js           |  28 +-
 tests/lib/qjs_host_build.js | 780 ++++++++++++++++++++++++++++++++++++++++++++
 tests/r331_base64.js        |  43 ++-
 tests/r332_crypto_digest.js |  55 ++--
 12 files changed, 958 insertions(+), 214 deletions(-)

$ git diff 4256f664..HEAD -- firmware/ website/
(empty; DIFF_FW_WEB_BYTES=0)

$ df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  4.0G  92% /
```

---

## 7. Non-Goals & Verification Boundaries

- **Firmware build not run**: No firmware, prelude, or runtime C sources were modified (`git diff 4256f664..HEAD -- firmware/ website/` is empty), so `idf.py build` / `idf.py size` were intentionally skipped.
- **No on-device acceptance**: All checks above are host-only; no ESP32-S3 hardware or on-device acceptance was performed in this round.
