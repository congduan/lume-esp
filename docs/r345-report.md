# r345 implementation report - `lume.ui.shell.Accordion`

Pure-runtime round: one new shell component (`lume.ui.shell.Accordion`), TypeScript
declarations and regenerated API docs, one new host harness (`tests/r345_accordion.js`),
one new consumer example (`examples/accordion_demo/app.js`) with playground/gallery
registrations and generated snapshots. Zero firmware, bridge, or prelude changes;
no emulator run and no on-device acceptance.

## Section 0 Baseline and pre-flight (raw output)

```
$ git fetch origin
$ git log -1 --oneline
d532fee9 (HEAD -> main, origin/main) docs(r344): document alloc-gate in build.md, roadmap.md, and r344-report.md
$ git status --short --untracked-files=no
(empty)
$ git rev-list --left-right --count HEAD...origin/main
0	0
$ df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.7G  93% /
```

Baseline = `d532fee9`, clean working tree, `HEAD` in sync with `origin/main` (`0 0`).
Work was carried out directly on `main`.

## Section 1 Empirical verification before coding

Every fact below was read directly from the checked-in source before editing:

| Item | Source location (pre-change) | What the code actually does |
|---|---|---|
| `shell.Tabs` | `runtime/shell.js:1785-1919` | Validates `p.tabs` array and `p.onChange`; computes round safe insets via `safeInsets('round', min(sw,sh)) + 8`; uses `View({onPress})` headers (`:1830-1834`); lazily constructs content once in `cache[index]` (`:1850-1854`); parks hidden pages instead of `removeChild`; animates indicator `x` with `lume.anim.to` (`:1876-1877`); `cleanups[root] = api.dispose` (`:1916`). |
| `shell.SegmentedControl` | `runtime/shell.js:816-859` | Validates `options`, `width`, `height`, `onChange`; uses theme-token getters (`color('accent', ...)`, `color('surfaceAlt', ...)`, `color('text', ...)`); `View({onPress})` rows (`:846-850`); `cleanups[root]` removes nodes (`:857`). |
| `shell.RangeSlider` | `runtime/shell.js:1582-1769` | Single shared 16ms `lume.system.setInterval(tickEase, 16)` driver (`:1641-1656`) using `lume.system.time()` and cubic ease-out `1 - Math.pow(1 - t, 3)`; `animateMs=0` creates zero timers; `stopEase()` on completion, `dispose`, and `onPause` (`:1761-1767`). |
| `shell.Card` | `runtime/shell.js:62-68` | Visual baseline: `background: 'surface'`, `borderRadius: 12`, `padding: 16`, `gap: 12`, `display: 'flex'`, `flexDirection: 'column'`, `scroll: 'none'`. Accordion section cards reuse `surface` fill, `12px` radius, `16px` horizontal header padding, and vertical flex layout. |
| Export block | `runtime/shell.js:2779-2808` | Exports follow definition order (`shell.Tabs = Tabs` at `:2788`, `shell.Toast = Toast` at `:2807`, `shell.dispose = dispose` at `:2808`). `shell.Accordion = Accordion` inserted immediately after `shell.Tabs` (post-change `:3052`). |
| `Dialog` / `ActionSheet` singleton | `runtime/shell.js:76,78-86,271-305,330` | Module-level `dialogs` stack and `actionSheet` singleton exist only because modal overlays share a full-screen backdrop and auto-close on `PAUS`. Accordion is an inline layout container (like `Card`, `Tabs`, `ListView`) and must allow multiple coexisting instances with isolated per-instance state. |
| `lume.d.ts` style & insertion | `runtime/types/lume.d.ts:207,221-223,361-381,527-577,862` | Compact JSDoc block on each interface and function, field-level doc comments. `AccordionItem`, `AccordionProps`, and `function Accordion(props?: AccordionProps): lume.ui.Node;` inserted right after `Tabs` (`:580-627` post-change) inside `declare namespace lume.ui.shell`. |
| `signal` equality | `firmware/components/lume-engine/prelude/prelude.js:337-355` | `read.set(v)` short-circuits on `v === value` (`:347`). Per-section boolean `openSig = signal(wantOpen)` drives the chevron text getter cleanly without unnecessary repaints. |
| `lume.anim.to` & `__animAttr` | `firmware/components/lume-engine/prelude/prelude.js:751-759,848-884` | `__animAttr` supports only `x`, `y`, `width`, `height`, `opacity`, `bg`, `translateX`, `translateY` -- **no rotation attribute exists**. Standard easing routes to `lume.nativeAnimate` (C LVGL anim) rather than JS `setInterval`. |
| Header press (`View` vs `Button` vs `gesture`) | `firmware/components/lume-engine/prelude/prelude.js:1447-1459,1526-1536,1841-1930` | `Button` (`:1526-1536`) binds only a single text `title` and cannot host a two-column flex row (title + chevron with distinct colors). `View({onPress})` (`:1447-1459`) registers `lume.setPressEvent(id)` (`LV_EVENT_CLICKED`), cooperates with vertical scroll containers, and needs no gesture unsubscription list. |
| Harness & adaptive shim precedents | `tests/r341_range_slider.js:23-60`; `tests/r340_tabs.js:39-90`; `examples/range_slider_demo/app.js:1-98` | CommonJS + `prelude_runner.runApp` + fake `_nowMs/_systemTime` + `clearInterval` spy + message-stream tree helpers. `examples/accordion_demo/app.js:1-98` copies the `__A_*` r230 adaptive shim verbatim from `examples/range_slider_demo/app.js:1-98`. |
| Duplicate check | `grep -rn "Accordion\|Collapsible\|ExpansionPanel" firmware/ runtime/ tests/ tools/ examples/ website/` | Empty output pre-change; no partial implementation existed. |
| Registration counts (empirical) | `examples/` (`ls -1 examples/ \| wc -l` = 101); `tools/playground/build.mjs:10-16`; `website/playground/page.js:3-100`; `website/examples.html:1117`; `tests/design_token_audit.js:146-150,449`; `tests/ws_echo.js:220,238` | Disk `examples/` had **101** directories (now **102**), while the registered playground catalog had **96** apps (39 round + 57 square), NOT 101. Adding `accordion_demo` (square) updates the playground catalog **96 -> 97** (39 round + 58 square). `tools/emu/layout_expectations.json` is a curated 10-app screenshot set and is intentionally untouched. |
| Real multi-section vertical app scenarios | `examples/settings/app.js:984-995,1340-1408`; `examples/device_monitor/app.js:327-337` | (1) `examples/settings/app.js`: menu groups (`CONNECTIONS`, `SOUND`, `DEVICE` at `:984-995`) and the general settings page stacking OTA, NTP sync, Reboot, and Power rows (`:1340-1408`). (2) `examples/device_monitor/app.js:327-337`: vertically stacked header, battery/temperature cards, power/accel cards, and WiFi/BLE/storage footer. (`examples/prefs_demo/app.js:142-168` is a single 3-line card rather than multiple collapsible groups.) |

## Section 2 API contract and design trade-offs

Implemented at `runtime/shell.js:1932-2181` (exported as `shell.Accordion = Accordion` at
`:3052`); declared in `runtime/types/lume.d.ts:580-627`:

```
shell.Accordion({
  parent?,
  items: [{ title: string, content: () => Node, open?: boolean, disabled?: boolean }],
  allowMultiple?: boolean,
  onChange?: (openIndices: number[]) => void,
  width?, height?, x?, y?,
  titleColor?, bodyColor?, chevronColor?,
  animateMs?: number,
  style?,
}) -> Node
```

Validation and defaults:
- `items` must be an array (`TypeError` otherwise); `items: []` renders an empty `View`
  container with zero timers and no error.
- Each item validates `title` (string), `content` (function or finite node id), optional
  boolean `open` (default `false`), optional boolean `disabled` (default `false`).
- `allowMultiple` defaults to `false` (when `false` and multiple items pass `open: true`,
  only the first starts open so the exclusivity invariant holds from frame 0).
- `animateMs` defaults to `180` (integer `0..2000`; `0` = instant, zero timers).
- `titleColor`, `bodyColor`, `chevronColor` accept either a named theme token or `#RRGGBB`
  hex string, defaulting to `'text'`, `'surfaceAlt'`, and `'accent'`.
- `onChange` receives a fresh ascending array of currently open indices on every real
  user toggle (never fired during initial construction).

**Trade-off 1 - Multi-instance coexistence (not a singleton).** Unlike `Dialog` and
`ActionSheet` (`runtime/shell.js:76`), which own full-screen modal backdrops and must
enforce single-active-overlay semantics, `Accordion` is an inline container. Each call
allocates isolated closure state (`sections`, `raf`, `disposed`, `cleanups[root]`) with
zero module-level mutable state, so multiple Accordions coexist on the same screen or
across tab pages without interfering with each other (verified by harness case 10).

**Trade-off 2 - Single shared 16ms `setInterval` height easing + two-state ASCII chevron.**
`prelude.js:751-759` (`__animAttr`) has no rotation attribute and routes standard `anim.to`
calls to native LVGL animations rather than JS timers. Following `RangeSlider`
(`runtime/shell.js:1641-1656`), `Accordion` drives all animating section bodies from one
per-instance 16ms `lume.system.setInterval` using `lume.system.time()` and cubic ease-out
`1 - Math.pow(1 - t, 3)`.
- **Rapid-click protection**: tapping mid-flight updates the section's `fromH = curH`,
  `toH`, and `startMs = now` in place while `startAnim()` guards `if (!raf)` -- so rapid
  toggles or concurrent close+open transitions smoothly re-target without ever stacking a
  second timer (verified by harness case 9).
- **`animateMs = 0`**: bypasses `setInterval` completely (0 timers created, 0 cleared;
  verified by harness case 8).
- **Chevron**: rendered as a bound `Text` getter (`'>'` collapsed / `'\\/'` expanded)
  using zero Canvas PSRAM budget, avoiding Unicode tofu glyphs (r64) and avoiding single
  ASCII letters like `'v'` that violate `tests/design_token_audit.js:346-364` (`letter-icon`).

**Trade-off 3 - Lazy construction, hide-without-remove, and `dispose` cleanup chain.**
`content()` is invoked at most once when a section first opens (`ensureBuilt`); collapsing
sets `ATTR_HEIGHT = 0` and `ATTR_VISIBLE = 0` without calling `lume.removeChild`, keeping
the cached node and its signal bindings intact across collapse/re-expand cycles (verified
by harness case 5). If the content node declares a numeric `style.height` (tracked in
`declared[id]` at `runtime/shell.js:39,50`), body height animates to `height + 24` (12px
top+bottom padding); otherwise it eases to `ACC_DEFAULT_BODY_H = 96` and switches to
`ATTR_HEIGHT_AUTO = 1` on open settle so LVGL fits dynamic content naturally.
`shell.dispose(root)` is idempotent and runs: (1) `offPause()` unsubscription, (2)
`stopAnim()` (`clearInterval(raf)`), (3) `dispose(sec.node)` for every built content node
(cleaning nested shell controls such as `Switch`/`Stepper`/`RangeSlider`), and (4)
`lume.removeChild(root)` to tear down the whole subtree (verified by harness case 7).
On `lume.app.onPause`, any in-flight animation timer is stopped and snapped to its target
height so no interval leaks across suspend while preserving the mounted widget.

**Consumer app (`examples/accordion_demo/app.js`).** Copies the r230 `__A_*` adaptive shim
verbatim from `examples/range_slider_demo/app.js:1-98`. Displays a 4-section Settings
accordion (`NETWORK` with `shell.Switch`, `DISPLAY` with `shell.Stepper`, `ABOUT`, and a
disabled `DIAGNOSTICS` row), a live `OPEN <indices>` status line, a `MULTI: ON/OFF` button
that disposes and rebuilds the accordion while preserving current open indices (clamping to
the first open index when switching from multi to single), and a runtime guard rendering
`accordion n/a` if `lume.ui.shell.Accordion` is absent.

## Section 3 Host harness raw output

`node tests/r345_accordion.js` (10 cases):

```
PASS r345_accordion 1. normal render with 3 items; empty items renders empty container; non-array throws
PASS r345_accordion 2. allowMultiple=false enforces exclusive open (0 -> 1 auto-collapses 0)
PASS r345_accordion 3. allowMultiple=true keeps multiple sections open in ascending index order
PASS r345_accordion 4. open:true starts expanded without initial onChange and collapses on tap
PASS r345_accordion 5. lazy content factory runs once on first expand and is cached across toggles
PASS r345_accordion 6. disabled section ignores presses with no onChange and no content build
PASS r345_accordion 7. dispose stops active animation timer (clearInterval spy), cleans child shell nodes and is idempotent
PASS r345_accordion 8. animateMs=0 switches instantaneously with zero timers and zero clearInterval calls
PASS r345_accordion 9. animateMs=180 eases monotonically and rapid clicks never stack timers
PASS r345_accordion 10. multiple Accordion instances coexist independently (no global singleton)
PASS 10 r345 Accordion cases
```

## Section 4 Verification checklist (raw output)

### 4.1 Full `tests/*.js` host harness sweep

During the initial full sweep, 17 legacy `r166_guard` harnesses reported the pre-existing
baseline omission of `tools/lume/check.test.js` (added in r344 commit `591d8b6c` without
updating `tests/lib/r166_guard.js`). Following the exact r329/r331/r335 precedent,
`'tools/lume/check.test.js'` was registered in `tests/lib/r166_guard.js` (and `ALLOWED.length`
120 -> 121 in `tests/r166_guard.js`), after which the full sweep passed with zero failures:

```
$ total=0; fails=0; for f in tests/*.js; do total=$((total+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "TOTAL=$total FAILS=$fails"
TOTAL=171 FAILS=0
```

Selected catalog guard outputs (`design_token_audit` and `ws_echo`):

```
PASS catalog has 97 apps (39 round + 58 square)
PASS self-check catches all 4 violation types and passes compliant fixture
PASS audited every catalog app via real prelude
PASS zero unaccepted DESIGN-TOKENS violations
AUDIT apps=97 violations=0 (round=0 square=0) accepted=164 (round=59 square=105)
...
PASS registration metadata (97 apps / square / ASCII icon / generated artifacts)
PASS ASCII-only UI literals
```

### 4.2 CLI unit tests (`npm test --prefix tools/lume`)

```
i tests 99
i suites 0
i pass 99
i fail 0
i cancelled 0
i skipped 0
i todo 0
```

### 4.3 `lume check --no-emu` (new example + `counter` regression)

```
$ node tools/lume/lume.js check examples/accordion_demo --no-emu
lume check examples/accordion_demo

[PASS] bundle   83440 bytes (42 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (5 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (13 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled
[SKIP] alloc    --no-emu

RESULT: PASS (5 steps, 0 failed; exit 0)
```

### 4.4 Playground build idempotency, API docs, and website check

```
$ sha256sum website/playground/sources.js website/playground/prelude.js website/playground/apps/accordion_demo.js website/playground/sources/accordion_demo.js website/examples.html website/api.html > /tmp/r345_sha.txt && node tools/playground/build.mjs >/dev/null && python3 scripts/gen_examples_gallery.py >/dev/null && python3 scripts/gen_api_docs.py >/dev/null && sha256sum -c /tmp/r345_sha.txt
website/playground/sources.js: OK
website/playground/prelude.js: OK
website/playground/apps/accordion_demo.js: OK
website/playground/sources/accordion_demo.js: OK
website/examples.html: OK
website/api.html: OK

$ python3 scripts/gen_api_docs.py --check
api.html is up to date with lume.d.ts (215 entries)

$ python3 scripts/check_website.py
examples.html gallery up to date (97 cards)
HTML pages: 8; internal href/src and anchors checked
FW manifest: website/wasm/fw/lume.json (base 03eec045, 4/4 files ok)
API: 215 catalog entries, 215 type declarations, 39 function namespaces
API missing: none
API invented: none
API duplicates: none
API signatures not found in lume.d.ts: none
```

### 4.5 Zero firmware diff and ASCII-only handcrafted code

```
$ git diff --stat -- firmware/ sdkconfig*
(empty)

$ git diff -- runtime/shell.js runtime/types/lume.d.ts tools/playground/build.mjs tests/design_token_audit.js tests/ws_echo.js tests/lib/r166_guard.js tests/r166_guard.js | grep '^+' | grep -P '[^\x00-\x7F]' | wc -l
0
$ grep -P '[^\x00-\x7F]' tests/r345_accordion.js examples/accordion_demo/app.js | wc -l
0
```

(Only the bilingual Chinese metadata fields in `website/playground/page.js` and the
generated `website/examples.html` card carry non-ASCII text, matching repository convention.)

## Section 5 Firmware scope and deferred on-device acceptance

- **Firmware changes**: none (`git diff --stat -- firmware/ sdkconfig*` is empty). No C
  file, bridge ATTR/OP, prelude script, or `sdkconfig` was touched, and no `idf.py build`
  was run.
- **No on-device or emulator acceptance**: this round ran host harnesses and bundle checks
  only (`--no-emu`); neither esp32sim nor a physical ESP32-S3-Touch-AMOLED-2.16 board was
  exercised. Visual layout, LVGL `ATTR_HEIGHT` + `ATTR_HEIGHT_AUTO` reflow during 16ms
  easing, vertical scroll smoothness, touch feel on 48px headers, CO5300 contrast, and
  PSRAM/heap behavior remain deferred to emulator / physical board bring-up.

## Section 6 Disk usage at completion

```
$ df -h /
Filesystem      Size  Used Avail Use% Mounted on
/dev/vda2        50G   44G  3.7G  93% /
```
