# r343 implementation report - `lume.storage.prefs`

Pure-JS runtime round: a typed preference wrapper (`lume.storage.prefs`) layered over
`lume.storage.kv`, TypeScript declarations and generated API reference, a CommonJS host
harness, and the 96th example app (`examples/prefs_demo/app.js`) with playground/gallery
registrations. Zero C changes, zero bridge ID changes, zero `firmware/` diff; no emulator
and no board verification.

## Section 0 Baseline and pre-flight (raw output)

```
$ git fetch origin
$ git log -1 --oneline
baa01c59 (HEAD -> main, origin/main) docs(r342): add implementation report
$ git status --short --untracked-files=no
(empty)
$ git rev-list --left-right --count HEAD...origin/main
0	0
$ df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.8G  93% /
```

Baseline = `baa01c59`, clean tree, no divergence from `origin/main`. Work proceeded
directly on `main`.

## Section 1 Empirical findings (file paths and line numbers)

| Item | Evidence (actual tree) |
|---|---|
| `firmware/components/lume-storage/` layout | `CMakeLists.txt:1-16`, `lume_kv.c:1-388`, `lume_fs.c`, `lume_sd.c`, `include/lume_kv.h:1-150`, `include/lume_fs.h:1-29`, `include/lume_sd.h:1-35`, `LITTLEFS-VENDOR.md`, `idf_component.yml`. |
| NVS KV status & limits | `include/lume_kv.h:67-70` (`0` OK, `-1` ERR_ARG, `-2` ERR_DRIVER, `-3` ERR_STATE); fixed namespace `"lume"` (`:76`); `LUME_KV_KEY_MAX = 15` (`:79`, `lume_kv.c:45-56`); `LUME_KV_VALUE_MAX = 4000` (`:87`, `lume_kv.c:127-137` rejects `len >= 4000` and embedded NUL). |
| NVS KV type mapping & float/bool/blob support | `include/lume_kv.h:30-33` and `firmware/components/lume-engine/lume_engine.c:2007-2033`: `string -> NVS_TYPE_STR`, `boolean -> NVS_TYPE_U8 (0/1)`, `number -> JS_ToInt32 -> NVS_TYPE_I32` (no native float or >32-bit int support), `ArrayBuffer -> NVS_TYPE_BLOB` (1..3999 B, blob already supported). |
| NVS KV sync commit, `remove`, `keys`, `get` | Every setter/remove/clear calls `nvs_commit(s_handle)` synchronously (`lume_kv.c:142, 159, 178, 204, 336, 349`). `lume_kv_remove` maps `ESP_ERR_NVS_NOT_FOUND` to `0` (idempotent, `lume_kv.c:330-331`). `lume_kv_keys` iterates `nvs_entry_find_in_handle`/`nvs_entry_next` in NVS flash order (unsorted, `lume_kv.c:352-388`). `js_kv_get` (`lume_engine.c:2038-2075`) returns stored value, `null` when absent, or negative error number; arity errors throw `TypeError` (`lume_engine.c:1993, 2042, 2081`). |
| `lume.storage` JS registration | `firmware/components/lume-engine/lume_engine.c:3762-3806` registers `lume.storage.kv` (`set/get/remove/keys/clear`), `lume.storage.Fs`, and `lume.storage.Sd`. |
| `runtime/types/lume.d.ts` style | Top-level `declare namespace lume.storage.kv { ... }` (`:1396-1456`), `declare namespace lume.storage.Fs { ... }` (`:1512-1535` after insertion), `declare namespace lume.storage.Sd { ... }` (`:1554+`). Both `scripts/gen_api_docs.py:84` and `scripts/check_website.py:65` support generic `function getJSON<T>(...)`. |
| Pure JS runtime module convention & placement | `runtime/` contains `runtime/shell.js` (the sole pure-JS runtime bundle, already extending `lume.theme.*`, `View`, and `lume.ui.shell` at `runtime/shell.js:6-60, 2809-2810`) and `runtime/types/`. Both `tools/lume/bundle.js:16-20` and `tools/playground/build.mjs:49-51` bundle `import '../../runtime/shell.js'` via esbuild IIFE. Historical file guards (`tests/lib/r166_guard.js:44-45`, `tests/sd_gallery.js:115-116`) allowlist `runtime/shell.js` and `runtime/types/lume.d.ts`, while `tests/lib/prelude_runner.js:46-49` pins `prelude.js` SHA-256. Landing `lume.storage.prefs` at `runtime/shell.js:2812-2941` (131 lines) keeps `firmware/` diff empty, preserves all historical guards, and auto-bundles into CLI and playground apps. |
| Pre-existing `prefs`/`setJSON`/`getJSON`/`setObject` hits | `grep -rn "prefs\|setJSON\|getJSON\|setObject" runtime/ firmware/components/lume-engine/prelude/ tests/ examples/ tools/` returned zero matches. |
| Host runner KV stub | `tests/lib/prelude_runner.js:724-728` exposes a stateless no-op `kv` stub (`set: () => 0`, `get: () => null`, `keys: () => []`) with `...(options.kv || {})` override support. `tests/r343_storage_prefs.js` injects an NVS-limit-matching in-memory KV stub via `options.kv` without touching `prelude_runner.js`. |
| Playground KV stub | `website/playground/runtime.js:1119-1129` already provides a `Map`-backed `lume.storage.kv`, so `examples/prefs_demo` runs live in the browser playground as well as honoring its `!lume.storage.prefs` fallback guard. |
| Adaptive shim source | `examples/prefs_demo/app.js:3-35` copies the r230 View/Text/Button adaptive shim verbatim from `examples/frame_budget/app.js:1-35`. |
| `tools/emu/layout_expectations.json` | Grep for recent demos (`frame_budget`, `actionsheet_demo`, `tabs_demo`, `range_slider_demo`, `spinner_demo`) returned zero matches; entries are not required for new apps without emu runs, so no synthetic expectation was fabricated. |
| Catalog & count guards | Before: 95 apps (39 round + 56 square) in `tools/playground/build.mjs:16`, `website/playground/page.js`, `tests/design_token_audit.js:149, 449`, `tests/ws_echo.js:220, 238`. After: 96 apps (39 round + 57 square). |

## Section 2 Contract and design trade-offs

Implemented in `runtime/shell.js:2812-2941` (131 lines of pure ES5-compatible JS, zero
timers, zero memory cache, zero `onPause` registration) and declared in
`runtime/types/lume.d.ts:1458-1497`. Note: the brief's §2.1 specifies 10 methods
(`getString`, `getNumber`, `getBool`, `setString`, `setNumber`, `setBool`, `getJSON`,
`setJSON`, `remove`, `keys`), while §3 item 1 informally said "nine"; all 10 contracted
methods are implemented and asserted.

1. **Non-throwing error degradation strategy.** Raw `lume.storage.kv.get()` returns a
   negative number on error (ambiguous with stored negative int32) and throws `TypeError`
   on missing arguments or invalid key coercions (`lume_engine.c:1976-2059`). Because
   `prefs` stores every entry as a string (`NVS_TYPE_STR`), `prefsGetRaw()` checks
   `typeof v === 'string'` inside `try/catch`: missing keys (`null`), driver/state errors
   (`-1`/`-2`/`-3`), foreign NVS types, or throwing stubs all collapse cleanly to `null`
   and return `fallback`. Write/remove paths validate key type/NUL/UTF-8 byte length,
   value type/finiteness/serialization, and `< 4000` byte payload cap before calling `kv`,
   returning `-1` on invalid input (leaving existing stored entries intact), `-3` if `kv`
   is missing, or the negative status passed through from `kv.set`/`kv.remove`.
2. **Key namespace prefix (`p:`) and lexicographical `keys()` sort.** Every user key `k`
   is persisted as `'p:' + k`, isolating prefs entries from raw `lume.storage.kv` keys such
   as `'ai_api_key'` (`prelude.js:5`) or app-level raw keys. Because NVS enforces
   `LUME_KV_KEY_MAX = 15` bytes (`lume_kv.h:79`), user keys are capped at 13 UTF-8 bytes.
   `keys(prefix?)` filters for `'p:'`, strips the prefix, applies optional JS-side prefix
   matching, and sorts lexicographically (`Array.prototype.sort()`). Sorting is necessary
   because ESP-IDF's `nvs_entry_find_in_handle` iterator returns entries in NVS flash page
   order, which varies across writes and compaction; sorting guarantees deterministic
   ordering across host, browser playground, and device NVS.
3. **Same-tick read-after-write consistency and idempotent `remove()`.** On firmware,
   `lume_kv_set_str()` and `lume_kv_remove()` execute synchronously on the QuickJS engine
   task and call `nvs_commit(s_handle)` before returning (`lume_kv.c:142, 336`).
   `lume_kv_remove()` returns `0` (`LUME_KV_OK`) for absent keys (`lume_kv.c:330-331`).
   `prefs` mirrors both semantics directly: `setString(k, v)` followed immediately by
   `getString(k, '')` in the same tick observes `v` (verified in both
   `tests/r343_storage_prefs.js` unit cases and `examples/prefs_demo` `CYCLE` press), and
   repeated `remove(k)` returns `0`.
4. **Type encoding and corrupt-payload validation.** Numbers are encoded with `String(n)`
   (supporting floats and full JS safe integers beyond `kv`'s `int32` limit), rejecting
   `NaN`/`+/-Infinity` with `-1` and treating empty/whitespace-only/non-finite readbacks as
   corrupt (`fallback`). Booleans are written as `"1"`/`"0"` and read accepting only
   `"1"`/`"0"`/`"true"`/`"false"`. JSON uses `JSON.stringify` / `JSON.parse` with shape
   validation matching `fallback` (non-null non-Array object for object fallbacks;
   `Array.isArray` for array fallbacks).
5. **Standalone fallback in `examples/prefs_demo/app.js`.** When `runtime/shell.js` is not
   loaded (missing `lume.storage.prefs` and uninitialized default theme), the demo installs
   the standard dark theme tokens if empty, renders a `prefs n/a` notice alongside the
   remaining UI, and handles button presses with `rc -3` without throwing.

## Section 3 Verification (raw output)

```
$ node tests/r343_storage_prefs.js
PASS r343_storage_prefs lume.storage.prefs exists and exposes all 10 functions
PASS r343_storage_prefs round-trip for string, number (0/neg/float/large), bool, and JSON (obj/arr/nested)
PASS r343_storage_prefs missing keys return fallback; written values override fallback
PASS r343_storage_prefs corrupt data and KV failure degrade to fallback without throwing
PASS r343_storage_prefs invalid values and keys return negative error, never throw, and preserve original data
PASS r343_storage_prefs prefix isolation from raw kv and sorted keys() with prefix filter
PASS r343_storage_prefs remove() restores fallback and repeated remove() is idempotent (returns 0)
PASS r343_storage_prefs registry non-regression: lume.storage.kv and lume.storage.Fs remain in .d.ts, prelude, and runtime
PASS r343_storage_prefs consumer app examples/prefs_demo: cycle, same-tick readback, reset, and missing-prefs guard
PASS 9 r343 storage.prefs cases
```

```
$ total=0; fails=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "total=$total fails=$fails"
total=170 fails=0
```

`node tests/design_token_audit.js`:
`AUDIT apps=96 violations=0 (round=0 square=0) accepted=164 (round=59 square=105)`

`node tests/ws_echo.js`:
`PASS registration metadata (96 apps / square / ASCII icon / generated artifacts)`

```
$ npm test --prefix tools/lume
# tests 90
# suites 0
# pass 90
# fail 0
# cancelled 0
# skipped 0
# todo 0
```

```
$ node tools/lume/lume.js check examples/prefs_demo --no-emu
lume check examples/prefs_demo

[PASS] bundle   77374 bytes (34 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (15 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)
```

Generator idempotency (second run of `tools/playground/build.mjs`,
`scripts/gen_examples_gallery.py`, and `scripts/gen_api_docs.py` verified via `sha256sum -c`):

```
website/playground/sources.js: OK
website/playground/prelude.js: OK
website/playground/apps/prefs_demo.js: OK
website/playground/sources/prefs_demo.js: OK
website/examples.html: OK
website/api.html: OK
```

```
$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (214 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (96 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base 03eec045, 4/4 files ok)
API: 214 catalog entries, 214 type declarations, 39 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
```

Non-ASCII discipline (hand-written code):

```
$ git diff -- runtime/shell.js runtime/types/lume.d.ts tests/ tools/playground/build.mjs website/playground/index.html | grep '^+' | grep -P '[^\x00-\x7F]' | wc -l
0
$ grep -nP '[^\x00-\x7F]' examples/prefs_demo/app.js tests/r343_storage_prefs.js | wc -l
0
```

(Only the bilingual Chinese metadata fields in `website/playground/page.js` and generated
`website/examples.html` carry non-ASCII text, matching repository convention.)

## Section 4 Zero firmware changes and why no build / emu

```
$ git diff --stat -- firmware/
(empty)
```

- Root filesystem `/` is at 93% capacity (3.7-3.8 GiB available); a firmware build plus
  esp32sim artifacts requires ~1.5-2 GiB.
- Because `lume.storage.prefs` is implemented in pure JS inside `runtime/shell.js`,
  `firmware/` has zero changes (no C files, no bridge ATTR/OP IDs, no prelude JS changes).
- Therefore no `idf.py build` and no esp32sim run were executed in this round.

## Section 5 Deferred / uncovered items (not verified on host)

Host harnesses cover the JS API contract, type encoding, corruption/error fallbacks,
prefix isolation, key sorting, and `prefs_demo` UI logic against an in-memory KV stub.
The following remain **not verified** and deferred to emulator / physical board bring-up:

- Real ESP-IDF NVS flash backend (`nvs_flash_init`, `nvs_open`, `nvs_set_str`,
  `nvs_get_str`, `nvs_commit`, `nvs_entry_find_in_handle`).
- Power-cycle / reboot persistence of committed preferences on ESP32-S3 flash.
- NVS 24 KiB partition wear, page compaction, and `ESP_ERR_NVS_NOT_ENOUGH_SPACE` behavior.
- QuickJS-NG C-to-JS marshalling in `lume_engine.c:1989-2153` and PSRAM/heap behavior
  under `examples/prefs_demo`.
- On-device / emulator visual layout, round/square cropping, and touch feel of
  `examples/prefs_demo`.

## Section 6 Commits

1. `f0e0c77c` `feat(r343): add lume.storage.prefs typed preference wrapper`
2. `86d51540` `docs(r343): declare lume.storage.prefs in lume.d.ts and regenerate api.html`
3. `9f5799f6` `test(r343): add host harness for lume.storage.prefs`
4. `7723a230` `feat(r343): add prefs_demo example and catalog registrations`
5. `9f78af63` `chore(r343): refresh generated playground bundles and gallery`
6. `docs(r343): add implementation report and roadmap result` (this file + `docs/roadmap.md`)

## Section 7 Disk

```
$ df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.7G  93% /
```

No firmware build directory created; `artifacts/check/` is 6.0 MB (< 200 MB threshold) and
no large temporary directories were left behind.
