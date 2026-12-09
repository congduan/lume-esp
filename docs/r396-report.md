# r396 - Playground editor bundles apps that import the optional runtime modules

## 1. Background and baseline

The playground editor (`website/playground/page.js`) bundles the edited source with esbuild-wasm from a `stdin` record and no resolve directory. Apps that start with `import '../../runtime/wrist.js'` (7 apps) or `import '../../runtime/shell.js'` (50 apps) therefore failed in editor mode even though `lume check`, the CLI and the committed playground products bundled them fine. `docs/KNOWN-SIMPLIFICATIONS.md` carried this as inherited debt from r392/r393.

Baseline confirmed before editing:

```text
$ git fetch origin && git log -1 --format='%H %s' && git status -sb | head -1
bc62bc9b docs(r395): report, roadmap result and known simplifications
## main...origin/main
```

Baseline failure reproduced with the exact editor build options (no plugin):

```text
$ node -e "const {build}=require('./tools/lume/node_modules/esbuild'); const src=require('fs').readFileSync('examples/files/app.js','utf8'); build({stdin:{contents:src,sourcefile:'app.js',loader:'js'},bundle:true,write:false,format:'iife',platform:'neutral',target:'es2020',logLevel:'silent'}).then(()=>console.log('OK')).catch(e=>console.log('ERR',(e.errors||[]).map(x=>x.text).slice(0,2)));"
ERR [ 'Could not resolve "../../runtime/wrist.js"' ]
```

Disk ~90% used (4.9G free), so no `idf.py build`, no esp32sim, no screenshot generation. `runtime/` is untouched: both modules are pure side-effect IIFEs that attach to `lume.ui.wrist` / `lume.ui.shell`.

## 2. Implementation

- **`tools/playground/build.mjs`**: additionally emits `website/playground/modules.js` with `window.LUME_MODULES = { 'runtime/wrist.js': <source>, 'runtime/shell.js': <source> }`, read from the repo files and serialized with `JSON.stringify` (same pattern as `sources.js` / `prelude.js`, ASCII-safe). Emitted size 445,093 B (wrist 7,325 B, shell 427,353 B).
- **`website/playground/index.html`**: loads `modules.js` right after `sources.js` and before `page.js`.
- **`website/playground/page.js`**: `runtimeModulePlugin()` resolves `runtime/wrist.js` / `runtime/shell.js` (with `./` and `../` prefixes) to the `lume-module` namespace and loads the source from `window.LUME_MODULES`; an absent entry returns an esbuild error naming the path. The plugin is attached only to the editor `build()` call, so picker apps and `build.mjs` are unchanged. Anything else (unknown runtime module, missing local file) still fails with esbuild's normal "Could not resolve".

Two pre-existing browser bugs surfaced while verifying and are fixed in the same file:

- `list_swipe` and `inbox_swipe` were registered in the manifest but had **no `<script src="apps/<name>.js">` tag**, so the examples panel reported `Missing bundle: inbox_swipe` when the browser was driven (`tools/playground/verify.mjs`). Both tags were added in manifest order.
- `apps/svg_icon.js` was included twice. The duplicate tag was removed.

New guard: `tests/playground_editor_bundle.js` asserts `index.html` has exactly one bundle script tag per manifest app and no tags for unlisted apps.

## 3. Headless harness (`tests/playground_editor_bundle.js`)

The harness mirrors the browser protocol with the repo's own esbuild (same `stdin` options + the same plugin), discovers every example that imports a runtime module by reading the sources, and never writes to the repo.

```text
$ node tests/playground_editor_bundle.js
PASS website/playground/modules.js matches runtime/ sources
PASS playground index.html loads modules.js before page.js
PASS index.html loads exactly one bundle script per manifest app
PASS page.js installs the runtime-module plugin on the editor build
PASS at least the r392-r395 wrist apps import a runtime module
PASS editor bundle: 57 runtime-importing apps
PASS plain app (counter) editor output is deterministic and plugin-neutral
PASS plain app (counter) editor output matches the committed playground product
PASS negative: unknown runtime module still errors
PASS negative: missing LUME_MODULES reports the module path
PASS negative: unrelated missing local import still errors

11/11 passed
runtime-importing apps: 57 (wrist 7: app_manager, contacts_card, contacts_list, files, inbox_swipe, wordle, wordring; shell 50)
```

Coverage detail:

- All 57 importing apps bundle with no remaining `import` statement and the expected `lume.ui.wrist` / `lume.ui.shell` marker in the output.
- `counter` (no runtime import) is byte-identical with and without the plugin, deterministic across two runs, and **byte-identical to the committed `website/playground/apps/counter.js`** product (`minify` + `charset: utf8`), so the editor and `build.mjs` agree.
- Negative cases: unknown `runtime/nope.js` fails with a resolve error; an empty `LUME_MODULES` fails with `runtime module unavailable in the editor: runtime/wrist.js`; an unrelated `./not-here.js` still fails normally.

## 4. Browser verification (Playwright, real esbuild-wasm)

`playwright-core` was installed under `/tmp/pw` (browser build 1255 was already cached); `PLAYWRIGHT_MODULE` pointed at it. No repo dependency changed.

```text
$ PLAYWRIGHT_MODULE=/tmp/pw/node_modules/playwright-core node tools/playground/verify.mjs
... 20 PASS ...
FAIL mobile_motion loads from picker and editor and runs all 4 motion scenes:
  locator.waitFor: Timeout 3000ms exceeded.
  - waiting for locator('#device').getByText('PAGE 2/2', { exact: true }) to be visible
PASS all examples load at native 466 without runtime errors
```

Baseline comparison at `bc62bc9b` (same browser, `git archive` of `website/` + `verify.mjs` into `/tmp/vbase`):

```text
$ node tools/playground/verify.mjs   (baseline tree)
18 PASS, 3 FAIL
FAIL mobile_motion ... PAGE 2/2 ... Timeout 3000ms exceeded
FAIL all examples load without runtime errors: inbox_swipe: Missing bundle: inbox_swipe
FAIL all examples load at native 466 without runtime errors: inbox_swipe: Missing bundle: inbox_swipe
```

So the `inbox_swipe` failures are fixed by this round, and the `mobile_motion` canvas-drag expectation fails identically before and after the change — it is pre-existing and unrelated to module resolution (it is the picker/canvas gesture path, not the editor build).

Editor-mode checks driven directly against the page (wrist import, shell import, plain app, unknown module):

```text
LUME_MODULES keys: ["runtime/wrist.js","runtime/shell.js"]
PASS editor: files (imports runtime/wrist.js): nodes=45
PASS editor: shell_demo (imports runtime/shell.js): nodes=35
PASS editor: counter (no runtime import): nodes=15
PASS negative case rejected with a clear resolve error
no page errors
```

## 5. Raw verification output

```text
$ node tools/playground/build.mjs && node tools/playground/build.mjs
PASS runtime modules runtime/wrist.js, runtime/shell.js
PASS esbuild-wasm assets and 125 editable sources
PASS prelude 102632 bytes; 125 apps
(second run: git status --short --untracked-files=no unchanged)

$ node tools/playground/stale-check.mjs
125 ok, 0 stale, 0 missing, 0 orphan

$ node tests/wearable-spec-audit.js --check
PASS wearable-spec-audit: 0 violations across 125 apps

$ node tests/design_token_audit.js --check
PASS design-token-audit --check: 0 unaccepted violations across 125 apps (accepted=129)

$ npm test --prefix tools/lume
# tests 121
# pass 121
# fail 0

$ node tools/lume/lume.js contract
contract: 0 problem(s) across 41 namespaces (115 JS, 283 d.ts, 0 warning(s))

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (251 entries)

$ python3 scripts/check_website.py
API duplicates: none
API signatures not found in lume.d.ts: none

$ for f in tests/*.js; do node "$f" >/tmp/r396-$$.out 2>&1 || echo "FAIL $f"; done; echo DONE
FAIL tests/r383_design_guard.js   (dirty-tree guard, expected before committing)
DONE
(after the commits: 209 files, 0 FAIL)

$ git diff --stat -- firmware/ sdkconfig* runtime/
(empty)
```

## 6. Unverified / deferred

- No `idf.py build`, esp32sim or board acceptance (disk ~90%, 4.9G free). This round touched only the browser playground and a host harness; on-device behaviour is unaffected.
- `website/playground/modules.js` adds 445,093 B to the playground page payload (next to the existing 1.60 MB `sources.js`). No lazy-loading was added; a future round could fetch it on first editor run if the weight matters.
- The editor bundles with no resolve directory, so relative imports other than the two runtime modules still fail. That is intentional: apps only ever import these two modules today (verified by scanning all 125 `examples/*/app.js`).
- `mobile_motion`'s `PAGE 2/2` canvas-drag expectation in `tools/playground/verify.mjs` fails in headless Chromium both before and after this round. Not investigated here; the app itself still renders and the other 20 browser checks pass.
- App thumbnails (`.webp`) still predate r392-r396; no screenshot regeneration this round.
