# r283 K3 — flex layout solver + Task A SPH push verification

## Task A — SPH viscosity fix push check on main

Verified `/home/ubuntu/lume` (`main`) against `origin/main` before entering the worktree:

- `git fetch origin` showed zero remote-only commits ahead of local `HEAD`.
- `git log origin/main..HEAD` was empty because `4aeebe5..89f45fc` (the 5 SPH viscosity fix/test/playground/docs commits from r282) were already present at `origin/main`.
- `git ls-remote origin refs/heads/main` returned `89f45fc12770b5f18b2e14490ce157b1cb719dc6`.
- `git push origin main` returned `Everything up-to-date`.
- Worktree `/tmp/lume-r274-wt` (`r274-render-engine`, 21 commits ahead of `origin/main`) was already rebased onto `89f45fc` (`git merge-base --is-ancestor origin/main HEAD` exited `0`).

## Architecture and design tradeoffs

1. **Separate lightweight layout tree instead of expanding `lume_draw_cmd_t`**:
   - K3 adds `firmware/components/lume-render/include/lume_render_layout.h` and `firmware/components/lume-render/lume_render_layout.c` behind the existing `CONFIG_LUME_RENDER_ENGINE` CMake guard (`CMakeLists.txt`).
   - Reusing `lume_draw_cmd_t` for layout was rejected because a single UI node can produce 0, 1, or multiple draw primitives (background + border + text), and bloating every draw command with flex/padding/margin/min-max/anchor/tree-link fields would double per-frame draw-list storage.
   - Instead, `lume_layout_tree_t` mirrors K1's caller-owned storage pattern (`nodes`, `rects`, `work`, `capacity`). `lume_render_layout(&tree, &stats)` produces an absolute `lume_layout_rect_t { x, y, w, h }` per node that directly populates `lume_draw_cmd_t` (`tests/lume_render_layout.c` verifies end-to-end rect + CJK text handoff to `lume_render_execute()`).
2. **Zero recursion, zero heap, pure integer**:
   - All tree traversals (top-down pre-order sizing, top-down flex/non-flex placement, bottom-up post-order content sizing, anchor subtree shift) are flat iterative loops over `parent`/`first_child`/`next_sibling` indices with O(1) stack space and a `2 * count + 2` step guard. Verified on a 128-level nested chain (`deep_tree_128_iterative`).
   - Zero calls to `malloc`/`calloc`/`realloc`/`free` (`nm -u lume_render_layout.o` references only `lume_font_14`, `lume_render_measure`, `memset`, `__stack_chk_fail`; `artifacts/r283-wt/static-invariants.txt`). Grow-item clamping state lives inside caller-owned `lume_layout_work_t`, avoiding LVGL's per-track `lv_realloc` on `grow_dsc`.
   - Zero `float`/`double`. Percentages use `0.01%` fixed-point basis points (`LUME_LAYOUT_PCT_SCALE = 10000`, `int64_t` intermediate), so integer percents match LVGL's `(pct * parent) / 100` bit-for-bit while supporting finer fractions (e.g., `3333` = 33.33%).
3. **Explicit wrap + bounded iteration**:
   - `LUME_LAYOUT_FLOW_ROW_WRAP` and `LUME_LAYOUT_FLOW_COLUMN_WRAP` are implemented even though 0/83 examples currently set `flexWrap` (external API contract for K5). Wrap follows LVGL (`lv_flex.c:240-327`): disabled when the container's main axis is `CONTENT`/`auto`, wraps when `track_fix_main_size + grow_min_size_sum + req_size > max_main_size`, and guarantees at least one item per track even when an item overflows the container.
   - Bounded fixed-point iteration (`LUME_LAYOUT_MAX_ITERS = 6`) settles nested `grow -> percent/text -> content` chains and guarantees termination on percent/content cycles.

## Empirical LVGL 9.x semantic alignment table

All rules were verified directly against vendored LVGL 9.x (`firmware/components/lvgl/src/layouts/flex/lv_flex.c`, `src/core/lv_obj_pos.c`, `src/core/lv_obj_style.h`, `src/widgets/label/lv_label.c`) and `firmware/components/lume-ui-bridge/lume_ui_bridge.c`, then checked empirically by compiling the vendored LVGL library on host and running both engines side-by-side (`artifacts/r283-wt/lvgl-oracle-28fixtures.txt`, `artifacts/r283-wt/apps-eval-84.txt`).

| Dimension | LVGL / Bridge Source Rule | K3 Implementation | Oracle Result |
|---|---|---|---|
| Content box | `lv_obj_style.h:256-286`: `space_* = pad_* + border_width` | `space_left/right/top/bottom()` | EXACT (28/28) |
| Percent sizing | `lv_obj_pos.c:120-122, 152-154`: `(pct * parent_content)/100 - margin_start - margin_end` | `((int64_t)w_val * parent_cw) / 10000 - ml - mr` | EXACT |
| Percent/content cycle | `lv_obj_pos.c:116-118, 148-150`: `%` inside `CONTENT` parent resolves to `space_start + space_end` | Same rule + `LUME_LAYOUT_MAX_ITERS` cap | EXACT |
| Cross-axis `stretch` | `lume_ui_bridge.c:271-293`: unset cross axis -> `100%` (explicit px/pct/auto preserved); LVGL `cross_place = track_place = START` | `effective_size_spec()` + `cross_place = START` | EXACT |
| Track cross alignment | `lume_ui_bridge.c:288-290`, `lv_flex.c:158-161`: `track_place = cross` (forced `START` if cross axis is `CONTENT`) | Two-pass track cross total + `place_content()` | EXACT |
| Odd cross centering | `lv_flex.c:446-447`: `(((track_cross + 1) & ~1) - item_cross) / 2 + (m_start - m_end) / 2` | Identical integer formula | EXACT |
| Main-axis grow | `lv_flex.c:351-381`: iterative min/max clamp, `grow_unit = grow_max / grow_sum`, live subtraction assigns remainder to last item | Identical loop in `work[i]`, zero malloc, `grow_sum <= 0` guard | EXACT |
| Main-axis justify | `lv_flex.c:495-532`: `start`, `end`, `center`, `space-between`, `space-around`, `space-evenly` (1-item around/evenly -> center) | Identical `place_content()` | EXACT |
| Flex wrap | `lv_flex.c:240-327`: wrap suppressed on `CONTENT` main axis; >=1 item per track on overflow | `find_track_end()` | EXACT |
| Intrinsic text / image | `lv_label.c:785-795`: `CONTENT` width unconstrained (clamped by `max_w`), fixed width wraps height; K2 `lume_render_measure()` | `measure_self()` + `lume_render_measure()` | EXACT |
| Absolute & anchor | `lv_obj_pos.c:328-476, 613-694`, `lume_ui_bridge.c:222-245`: `IGNORE_LAYOUT`, 9 inside + 12 `OUT_*` anchors, `align_ofs`, `translate` px/% | `position_non_flex_child()` + `position_anchor()` + `shift_subtree()` | EXACT |

## Verification results

Raw logs are archived in `artifacts/r283-wt/`.

1. **LVGL oracle + freestanding fixture harness (`tests/lume_render_layout.c`)**:
   - Real vendored LVGL 9.x host oracle across 28 fixtures: **`TOTAL_DIFFS=0`** (`artifacts/r283-wt/lvgl-oracle-28fixtures.txt`).
   - Freestanding C harness (no LVGL dependency, `cc -std=c11 -O2 -Wall -Wextra -Werror`): **`ALL PASS: 33 checks, 0 FAIL`** (`artifacts/r283-wt/fixture-harness.txt`), covering the 28 LVGL-pinned fixtures plus 0.01% fixed-point percents, image intrinsic + K1/K2 draw-list handoff, 128-level iterative tree, and NULL/empty/capacity/parent-cycle API guards.
2. **10 representative apps + full 84-app geometry check vs real LVGL 9.x** (`artifacts/r283-wt/apps-eval-84.txt`):
   - All 84 apps in `examples/` (83 prior + r273 `fluid_sph`) were bundled with `tools/lume/bundle.js` and evaluated through `tests/lib/prelude_runner.js` (with a 1-line `lume.raycast` no-op stub for `raycast`) to extract their exact runtime bridge node trees (`1,405` total nodes, `1,170` visible nodes).
   - **10 representative apps** (covering all literal `justifyContent` values `start`/`center`/`space-between`, all literal `alignItems` values `start`/`center`/`end`, all `flexGrow` patterns, `position: absolute`, `Row`/`Column`, and `runtime/shell.js`): **`10/10` exact, `278/278` visible nodes exact, `diffs=0`**:
     `archive_view` (18/18), `ble_uart` (29/29), `calculator` (29/29), `counter` (16/16), `device_monitor` (26/26), `files` (16/16), `gestures` (23/23), `launcher_grid` (50/50), `settings` (23/23 visible / 115 total), `weather` (48/48).
   - **All 84 apps combined**: **`84/84` converged, `1,170/1,170` visible nodes exact vs vendored LVGL 9.x (`diffs=0`)**.
   - Note: this is a host geometry comparison against LVGL's layout engine (`lv_obj_update_layout`); full pixelwise screenshot comparison and on-device acceptance remain deferred to K5 / board bring-up.
3. **Host solve latency profile across all 84 apps** (2,000 iterations/app, `CLOCK_MONOTONIC`, `artifacts/r283-wt/apps-eval-84.txt`):
   - `min = 0.053 µs`, **`p50 = 4.756 µs`**, **`p95 = 40.616 µs`**, `max = 62.928 µs` (`device_monitor`, 26 visible text nodes re-measured across 2 passes), `mean = 10.671 µs`, `total (84 apps) = 896.331 µs`.
   - Note for K5: apps with many visible text nodes dominate solve time because `lume_render_measure()` runs per pass; caching text measure results per `(node, wrap_width)` is an easy K5 optimization if ESP32-S3 profiling shows layout pressure.
4. **C sweep + JS full regression + CLI unit tests**:
   - C sweep (`lume_render.c`, `lume_render_text.c`, `lume_render_layout.c`, `canvas_aa.c`, `bridge_protocol.c` ABI `_Static_assert`s): **`C sweep 0 FAIL`** (`artifacts/r283-wt/c-sweep.txt`).
   - Full JS host harness sweep (`tests/*.js`): **`JS_SWEEP total=138 pass=138 fail=0`** (`artifacts/r283-wt/js-sweep.txt`).
   - CLI unit tests (`npm test --prefix tools/lume`): **`90/90 pass, 0 fail`** (`artifacts/r283-wt/npm-test-lume.txt`).
5. **Dual ESP-IDF firmware builds** (`artifacts/r283-wt/build-off-k3.txt`, `build-on-k3.txt`, `render-archive-size.txt`):

| Build Config | Flash Code (B) | Flash Data (B) | DIRAM (B) | IRAM (B) | `liblume-render.a` text / data / bss | Notes |
|---|---:|---:|---:|---:|---|---|
| Default OFF (`sdkconfig`) | **2,055,728** | 855,204 | **247,191** | 16,384 / 16,384 | not built (`OFF_RENDER_SYMBOLS=0`) | **0 B delta** vs K1/K2 baseline (`2,055,728 / 247,191`) |
| Option ON (`sdkconfig.lume-render`, identical to `artifacts/r274/sdkconfig.lume-render.txt`) | **2,061,624** | 855,100 | **237,479** | 16,384 / 16,384 | `132,727 / 0 / 0` (`lume_render_layout.c.obj`: **7,752 / 0 / 0**) | **0 B linked delta** vs K1/K2 ON (no firmware caller yet; `--gc-sections` drops unused archive objects); **+7,752 B unlinked code / 0 B RAM** in archive |

Selected raw output excerpts:

```text
PASS zero malloc/calloc/realloc/free and zero float/double
ALL PASS: 33 checks, 0 FAIL
Converged: 84/84 | Visible nodes exact vs LVGL: 1170/1170 (diffs=0)
Spot-10 exact: 10/10
SUMMARY_US min=0.053 p50=4.756 p95=40.616 max=62.928 mean=10.671 total=896.331
C sweep 0 FAIL
JS_SWEEP total=138 pass=138 fail=0
   7752       0       0    7752    1e48 lume_render_layout.c.obj (ex build/esp-idf/lume-render/liblume-render.a)
OFF_RENDER_SYMBOLS=0
│ Flash Code        │      2055728 │
│ Flash Code        │      2061624 │
```

## Remaining / deferred items

- **Not connected to `lume-ui-bridge` or default backend**: LVGL remains the active firmware backend; bridge integration and linked binary size measurement belong to K5.
- **Touch / hit-testing / scroll physics**: deferred to K4 (`docs/lume-render-design.md`).
- **LVGL screenshot pixel diff & on-device acceptance**: K3 verifies layout geometry parity on host against vendored LVGL 9.x (`1,170/1,170` visible nodes across 84 apps) and freestanding fixtures (`33/33`), not rendered screenshots or ESP32-S3 hardware timing/visuals (deferred to K5 and board bring-up).
- **Text measure caching & non-default LVGL widget chrome**: `letterSpacing`/`lineHeight` passthrough into `lume_render_measure()` and button default theme padding (when apps omit explicit button padding) should be audited when K5 wires `lume-ui-bridge` to `lume-render`.
