# Lume r329 Report -- Firmware Image Freshness Guard (`lume check`)

## 0. Baseline and Working Tree Check

Raw pre-work check output:

```text
$ git fetch origin && git log -1 --oneline && timeout 60 git status --short --untracked-files=normal && git rev-list --left-right --count HEAD...origin/main
d58e50dd (HEAD -> main, origin/main) docs(r328): report
0	0
```

Baseline is `d58e50dd` (`docs(r328): report`), already synced with `origin/main` (`0 0`), working tree clean.

Disk headroom at close:

```text
$ df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   45G  2.8G  95% /
```

---

## 1. Empirical Source Audit

Every assumption was checked directly against the codebase before editing:

| Item | File & Lines | Empirical Finding |
|---|---|---|
| Browser/wasm firmware manifest | `website/wasm/fw/lume.json:1-13` | `files` has 4 keys (`rom`: `esp32s3_rev0_rom.elf`, `bootloader`: `bootloader.bin`, `ptable`: `partition-table.bin`, `app`: `lume.bin`). Line 12: `"_note": "Lume real firmware (Build firmware run 132, base commit 7747edc8). Launch: run.html?wasm&fw=lume"`. `git log -1 --oneline 7747edc8` -> `7747edc8 docs(r327): record verification report and esp32sim evidence`. Relative to `HEAD` (`d58e50dd`), `firmware/components/lume-engine/prelude/prelude.js` changed in r328 while `website/wasm/fw/lume.json` still points to `7747edc8`. |
| What `lume check` and `lume check --visual` actually execute | `tools/lume/check.js:49-87, 129-222, 240, 263, 304, 325-331`; `tools/emu/run.sh:9, 23-25, 53-56`; `website/emu.js:189`; `website/playground/page.js:429`; `website/workbench.js:128` | **Empirical correction vs hypothesis:** `lume check <app>` (default) runs `tools/emu/run.sh`, which boots local `EMU_BUILD_DIR` (default `firmware/build/{bootloader/bootloader.bin,partition_table/partition-table.bin,lume.bin}`) under native `esp32sim` and sets `EMU_SKIP_BUILD=1` when those files exist (`check.js:58`). `lume check <app> --visual` sets `skipEmu = noEmu \|\| visual`, skips `eval` and `layout`, and runs `tools/simulator/sim.js` (Node host simulator reading `prelude.js` from disk) under Playwright. `website/wasm/fw/lume.json` is consumed by the browser esp32sim / playground "Real firmware" mode (`website/emu.js:189`, `website/playground/page.js:429`, `website/workbench.js:128`). Zero freshness check existed anywhere in `tools/lume/` or `scripts/check_website.py`. |
| `lume check` 4-step contract & artifact layout | `docs/build.md:5-73` | Defines 4 steps in order (`bundle`, `eval`, `layout`, `perf`) plus `visual` under `--visual`; products go to `artifacts/check/<app>/`; `--json` emits `{ok, app, steps[], screenshot}`; exit `0` = all executed steps pass, `1` = any fail. |
| Site verification script | `scripts/check_website.py:1-151` | Checks HTML internal links/anchors, `api.html` vs `runtime/types/lume.d.ts`, SEO/sitemap/robots/og-cover, and `gen_examples_gallery.py --check`. Emits 4 `none` lines at lines 146-149. Previously performed no validation on `website/wasm/fw/lume.json` or its asset files. |
| Manifest generator format | `.github/workflows/fw-sync.yml:77-97` | Line 80 captures `SHA=$(git rev-parse --short HEAD)` and line 94 writes `"_note": "Lume real firmware (Build firmware run ${{ steps.fw.outputs.run_number }}, base commit $SHA). Launch: run.html?wasm&fw=lume"`. Reused the exact `base commit <hex>` token (`/\bbase commit\s+([0-9a-fA-F]{7,40})\b/`). |
| Runtime component layout | `firmware/components/` | `lume-engine/` contains `prelude/`, `*.c`, `*.h`, and `include/*.h`; `lume-render-ext/` lives under `firmware/components/lume-render/lume-render-ext/`. Both `firmware/components/lume-render/` and `firmware/components/lume-render-ext/` (plus `lume-engine/include/`) are included in the narrow runtime pathspec. |

---

## 2. Implementation and Design Decisions

### 2.1 Freshness Rules (`tools/lume/fwimage.js`)

`imageFreshness({ imageManifest, repoRoot, execGit })` evaluates in strict priority order:

| Priority | Condition | Returned `stale` | Returned `reason` |
|---|---|---|---|
| 1 | Manifest unreadable/invalid JSON, or `_note` does not match `/\bbase commit\s+([0-9a-fA-F]{7,40})\b/` | `true` | `image base commit unparseable` |
| 2 | `git rev-parse --short HEAD` fails (no git, non-git dir, timeout, injected throw) | `null` | `git unavailable` |
| 3 | `git cat-file -e <imageBase>^{commit}` fails (shallow clone, missing/force-pushed SHA) | `true` | `image base commit not in history` |
| 4 | `git diff --name-only <imageBase> HEAD -- <RUNTIME_PATHS>` is non-empty | `true` | `runtime sources changed since image: <files>` (and `preludeChangedSinceImage` lists changed paths) |
| 5 | `git diff` fails due to git error/timeout | `null` | `git unavailable` |
| 6 | Diff empty | `false` | `ok` |

Narrow runtime path whitelist (`RUNTIME_PATHS`):
- `firmware/components/lume-engine/prelude/`
- `firmware/components/lume-engine/*.c`
- `firmware/components/lume-engine/*.h`
- `firmware/components/lume-engine/include/`
- `firmware/components/lume-ui-bridge/`
- `firmware/components/lume-render/`
- `firmware/components/lume-render-ext/`

Non-runtime directories (`examples/`, `website/`, `tools/`, `tests/`, `docs/`) never mark the firmware image stale.

### 2.2 Wiring into `lume check` (`tools/lume/check.js`, `tools/lume/lume.js`)

- **Diagnostic by default (warn, not fail):** `check()` calls `imageFreshness()` before `eval`/`layout`/`visual`. When `stale === true`, it writes `[WARN] firmware image is stale (base <short>): <n> runtime file(s) changed since; layout checks test the OLD runtime` to `stderr` and does **not** alter the exit code. Rationale: making staleness a default hard failure would turn every prelude-only or low-disk round (such as r328, where firmware is intentionally not rebuilt locally) red.
- **Silent when fresh (`stale === false`):** No extra noise is printed when the image matches `HEAD`, keeping CLI and `--json` usage clean.
- **Machine-readable JSON (`--json`):** Always attaches top-level `fwImage: { stale, reason, imageBase, head, preludeChangedSinceImage }` to `result` without changing any existing `ok`, `app`, `steps`, or `screenshot` semantics.
- **Explicit hard gate (`--require-fresh-image`):** Works across all `lume check` modes, including `--no-emu` and `--visual`. When `stale === true`, appends a `[FAIL] fwImage` step so `lume check` exits `1`. When `stale === false`, appends `[PASS] fwImage`. When `stale === null` (git unavailable), warns to `stderr` and records `[SKIP] fwImage` so git-less CI environments are never hard-blocked.
- **Help text:** Updated `lume --help` and `lume check --help` to document `--require-fresh-image`.

### 2.3 Site Manifest Shape Check (`scripts/check_website.py`)

Added structural validation for `website/wasm/fw/lume.json`:
- Valid JSON object.
- `files` has all 4 keys (`rom`, `bootloader`, `ptable`, `app`) with non-empty string values.
- All 4 referenced files exist under `website/wasm/fw/` and have size `> 0`.
- `_note` parses a `base commit <hex>` token.

Intentionally does **not** check git freshness in `check_website.py` so low-disk rounds without a firmware rebuild do not fail website checks; freshness is reported per `lume check` invocation. All four `none` API summary lines remain unchanged.

---

## 3. CLI Verification (Raw Output)

### 3.1 Regression: `lume check examples/counter --no-emu` (Warn-only, Exit 0)

```text
$ node tools/lume/lume.js check examples/counter --no-emu
[WARN] firmware image is stale (base 7747edc8): 1 runtime file(s) changed since; layout checks test the OLD runtime
lume check examples/counter

[PASS] bundle   2249 bytes (16 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)
```

### 3.2 Explicit Gate: `lume check examples/counter --no-emu --require-fresh-image` (FAIL, Exit 1)

```text
$ node tools/lume/lume.js check examples/counter --no-emu --require-fresh-image; echo "EXIT=$?"
[WARN] firmware image is stale (base 7747edc8): 1 runtime file(s) changed since; layout checks test the OLD runtime
lume check examples/counter

[PASS] bundle   2249 bytes (16 ms)
[FAIL] fwImage
       error: runtime sources changed since image: firmware/components/lume-engine/prelude/prelude.js
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: FAIL (5 steps, 1 failed; exit 1)
EXIT=1
```

### 3.3 Machine-readable JSON: `lume check examples/counter --no-emu --json`

```text
$ node tools/lume/lume.js check examples/counter --no-emu --json
[WARN] firmware image is stale (base 7747edc8): 1 runtime file(s) changed since; layout checks test the OLD runtime
{
  "ok": true,
  "app": "examples/counter",
  "steps": [
    {
      "step": "bundle",
      "ok": true,
      "bytes": 2249,
      "ms": 15
    },
    {
      "step": "eval",
      "skipped": "--no-emu"
    },
    {
      "step": "layout",
      "skipped": "requires emulator screenshot (--no-emu)"
    },
    {
      "step": "perf",
      "skipped": "profile disabled"
    }
  ],
  "screenshot": null,
  "fwImage": {
    "stale": true,
    "reason": "runtime sources changed since image: firmware/components/lume-engine/prelude/prelude.js",
    "imageBase": "7747edc8",
    "head": "d58e50dd",
    "preludeChangedSinceImage": [
      "firmware/components/lume-engine/prelude/prelude.js"
    ]
  }
}
```

---

## 4. Host Harnesses, CLI Tests, and Site Checks (Raw Output)

### 4.1 New Harness: `node tests/r329_fwimage_freshness.js`

```text
$ node tests/r329_fwimage_freshness.js
PASS 1: same base (691dc90), no runtime change -> stale:false
PASS 2: prelude/prelude.js changed -> stale:true (firmware/components/lume-engine/prelude/prelude.js)
PASS 3: non-runtime edits (examples/docs/tests/website/tools) -> stale:false
PASS 4: ui-bridge header + lume-render-ext changes -> stale:true
PASS 5: unparseable _note and missing manifest -> stale:true (image base commit unparseable)
PASS 6: unknown base commit deadbeef1234 -> stale:true (image base commit not in history)
PASS 7: execGit throw -> stale:null (git unavailable), warn-only even under --require-fresh-image
PASS 8: CLI --no-emu exit=0; --require-fresh-image exit=1 (realRepo stale=true); temp stale/fresh gates + --help ok
PASS 9: CLI --json includes fwImage (base=7747edc8, stale=true, files=1)
ALL r329 fwimage freshness checks passed
```

### 4.2 Full Host Harness Sweep & CLI Unit Tests

```text
$ total=0; fails=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "TOTAL=$total FAILS=$fails"
TOTAL=157 FAILS=0

$ npm test --prefix tools/lume
i tests 90
i suites 0
i pass 90
i fail 0
i cancelled 0
i skipped 0
i todo 0
```

### 4.3 Site Checks & Non-ASCII Verification

```text
$ python3 scripts/check_website.py
examples.html gallery up to date (86 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base 7747edc8, 4/4 files ok)
API: 187 catalog entries, 187 type declarations, 37 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (187 entries)

$ git diff | grep '^+' | grep -P '[^\x00-\x7F]' | wc -l
0
$ grep -P '[^\x00-\x7F]' tools/lume/fwimage.js tests/r329_fwimage_freshness.js | wc -l
0
```

---

## 5. Firmware Build & Hardware Acceptance Boundary

- **Firmware build not run:** This round modifies only host-side CLI tooling (`tools/lume/`), site verification (`scripts/check_website.py`), and host tests (`tests/r329_fwimage_freshness.js`). Free disk space is `2.8G`. Zero files under `firmware/` were modified (`git diff --stat d58e50dd..HEAD -- firmware/` is empty).
- **CI workflows untouched:** `.github/workflows/*` was not modified.
- **No on-device hardware acceptance:** All checks above are host-side verification only; no board flashing or on-device acceptance was performed.
