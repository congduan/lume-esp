# Lume r336 — `lume.ui.shell.ListView` Implementation & Verification Report

## 0. Pre-flight Baseline

```text
$ git fetch origin
$ git log -1 --oneline
6297dd42 (HEAD -> main, origin/main) chore(fw-sync): publish latest firmware trio for browser esp32sim
$ git status --short --untracked-files=no
(empty)
$ git rev-list --left-right --count HEAD...origin/main
0	0
```

- Baseline HEAD: `6297dd42`
- Disk usage: `/dev/vda2` 92% used (3.9G free); pure-JS round, no `idf.py build` invoked.

## 1. Empirical Codebase Inspection

| Topic | Source Location | Empirical Finding |
|---|---|---|
| Prelude `List(props)` windowing | `firmware/components/lume-engine/prelude/prelude.js:1554-1619` | `range()` computes `[max(0, floor(y/h)-overscan), min(len, ceil((y+vp)/h)+overscan)]` with `overscan` default `3`, max `20`; `waiting[]` defers row creation until LVGL acks removals; `__ownedEffects[id]` updates `spacer` height and resets `y = 0` + `ATTR_SCROLL_Y = 0` (`:1614`) when `countChanged`. |
| Prelude scroll dispatch | `prelude.js:648, 1180, 1452, 1569-1571, 1964-1966` | `List()` does not expose `props.onScroll`; it installs its scroll callback on global `__scrollHandlers[id]` via `View({ onScroll })`. `__lume_dispatchScroll(nodeId, y)` invokes `__scrollHandlers[nodeId]`; `__dispose(id)` cleans it up. |
| LVGL layout/scroll flags | `firmware/components/lume-ui-bridge/lume_ui_bridge.c:457, 627-641` | Containers default to non-scrollable (`scroll: 'none'`). `LUME_ATTR_IGNORE_LAYOUT` maps to `LV_OBJ_FLAG_IGNORE_LAYOUT` (not `LV_OBJ_FLAG_FLOATING`), so children of `List` scroll with content. |
| Existing shell conventions | `runtime/shell.js:34-60, 62, 137, 179, 182, 215, 1141, 1229, 1435-1460` | `View` wrapper injects theme `padding`/`gap` unless explicitly set to `0`. Validation uses `lume: ...` prefixed `TypeError`/`RangeError` and helpers (`positive`, `callback`). Components register cleanup on `cleanups[root]` and export onto `lume.ui.shell`. |
| TypeScript declarations | `runtime/types/lume.d.ts:207-558` | `declare namespace lume.ui.shell` declares `interface <Comp>Props` + `function <Comp>(...): lume.ui.Node;` with JSDoc; parsed by `scripts/gen_api_docs.py` and verified by `scripts/check_website.py`. |
| Host runner & harnesses | `tests/lib/prelude_runner.js:793-805`, `tests/list_virtualization.js`, `tests/list_reorder.js`, `tests/inbox_swipe.js:17-82` | `prelude_runner.js` runs only the prelude; harnesses prepend `runtime/shell.js` and drive `scroll(id, y)` / `removed(id)` / `__lume_tick()` to mirror LVGL removal acks. |
| Existing `ListView` check | `grep -rn "ListView\|listView" firmware/ runtime/ tests/ tools/ examples/ docs/` | Empty output; no prior partial implementation. |

**Conclusion**: `lume.ui.shell.ListView` must delegate all windowing, spacer sizing, overscan validation, and removal-ack queuing to `List()`, and live purely in `runtime/shell.js` with zero `firmware/` changes.

## 2. Contract & Design Trade-offs

### 2.1 Public Surface (`runtime/shell.js`, `runtime/types/lume.d.ts`)

- `ListViewSection<T>`: `{ key?: string; title?: string | (() => string); items: T[] | (() => T[]); }`
- `ListViewProps<T>`: `parent?`, `style: Style & { height: number }`, `itemHeight`, `overscan?`, `sections?` / `items?` (mutually exclusive), `renderItem(item, index)`, `renderHeader?(title, sectionIndex)`, `emptyText?` (default `'NO ITEMS'`), `onEndReached?`, `endReachedThresholdPx?` (default `itemHeight * 3`), and optional `onScroll?(offset: number): void`.
  - **Contract adjustment**: added optional `onScroll?: (offset: number) => void` to `ListViewProps<T>` because `List()` does not accept `onScroll` directly and consumers (such as `examples/contacts_list/app.js` displaying `CONTACTS <n>  SCROLL <y>`) need the clamped vertical scroll offset without reaching into `__scrollHandlers`.

### 2.2 Key Trade-offs

1. **Reuse `List()` instead of re-implementing windowing**:
   `ListView` instantiates `List({ parent: root, style: listStyle, itemHeight, overscan, items: () => readFlat().rows, renderItem })`. All viewport range math, spacer extent, `overscan <= 20` enforcement, and LVGL removal-ack waiting stay in the single prelude implementation (`prelude.js:1554-1619`), keeping `firmware/` unmodified and preserving `tests/list_virtualization.js` semantics.
2. **Row encoding & uniform `itemHeight` assumption**:
   Sections are flattened into row records:
   - Header row: `{ kind: 'header', sectionIndex, title, key }`
   - Data row: `{ kind: 'item', sectionIndex, item, index }` where `index` is the 0-based global data index across sections (excluding header rows).
   Because `List()` positions every row at `ATTR_Y = i * itemHeight` with `ATTR_HEIGHT = itemHeight`, section headers share `itemHeight` with data rows. When total `itemCount === 0`, flattening yields `[]` so the centered `emptyText` displays cleanly without orphan headers. Because the LVGL bridge does not expose `LV_OBJ_FLAG_FLOATING`, the sticky header is a 3-node overlay (`View` + `Text` + 1px divider) parented to `ListView`'s non-scrolling `root`, hidden at `y === 0` and updated in place (`ATTR_VISIBLE`/`ATTR_TEXT`/`ATTR_Y`, including push-up offset as the next section approaches) without allocating rows or calling `renderHeader` extra times.
3. **`onEndReached` deduplication, scroll clamping, and length-change reset**:
   `ListView` wraps `__scrollHandlers[listId]` (same idiom as `examples/inbox_swipe/app.js:146-152`) and aliases `__scrollHandlers[root]` so scroll events targeting either node update `scrollY`, sticky headers, `onScroll`, and `onEndReached`. `onEndReached` fires once when `itemCount > 0` and `offset >= contentHeight - viewport - threshold`, latching `endFired = true` until `rowCount` or `itemCount` changes. A post-effect attached to `__ownedEffects[root]` runs immediately after `List`'s effect in FIFO signal drain order (`prelude.js:351-352`): on length change it resets `endFired`, clamps `scrollY` to `max(0, rowCount * itemHeight - viewport)`, restores `ATTR_SCROLL_Y` and `List`'s internal `y` when `nextY > 0` (preventing unwanted jump-to-top on append), and invokes `onScroll(nextY)` if clamping changed the offset.

## 3. Verification Results (Raw Output)

### 3.1 `tests/r336_listview.js` (11/11 PASS)

```text
$ node tests/r336_listview.js
PASS 1. lume.ui.shell.ListView exists and delegates to prelude List()
PASS 2. single section 30 items windowing renders ~ceil(400/40)+2*overscan rows, not all 31
PASS 3. two sections place headers accurately and pass continuous global index 0..19
PASS 4. empty sections renders emptyText and never calls onEndReached
PASS 5. onEndReached fires once at tail, deduplicates at same offset, resets after append
PASS 6. scrolling in middle below threshold keeps onEndReached at 0
PASS 7. data shrink clamps out-of-bounds offset to maxScroll and 0 cleanly
PASS 8. invalid overscan, itemHeight, style.height and data props throw
PASS 9. custom renderHeader is called N times and returned nodes are mounted
PASS 10. shell.dispose(lv) removes root and is idempotent
PASS 11. examples/contacts_list boots, scrolls, adds, filters to empty and toasts on tap
ALL R336_LISTVIEW CHECKS PASSED (11)
```

Note on test #7 observability: `prelude_runner.js` records every `lume.setAttr` message rather than exposing `lume.getAttr`. Test #7 asserts both the last `ATTR_SCROLL_Y` (attr id `22`) emitted on the inner `List` node (`200` after shrinking from 30 to 15 items at `y=700`, then `0` after shrinking to 4 items) and the clamped values delivered to `onScroll` (`200`, then `0`), plus `emptyText` visibility (`ATTR_VISIBLE = 1`) on shrink to 0 items.

### 3.2 Full JS Host Harness Sweep (`tests/*.js`)

```text
$ count=0; fails=0; for f in tests/*.js; do count=$((count+1)); node "$f" >/dev/null 2>&1 || { echo "FAIL $f"; fails=$((fails+1)); }; done; echo "TOTAL=$count FAILS=$fails"
TOTAL=163 FAILS=0
```

### 3.3 List Regression Harnesses

```text
$ node tests/list_virtualization.js
PASS 10 list virtualization cases
$ node tests/list_reorder.js
ALL LIST_REORDER CHECKS PASSED (5)
$ node tests/list_swipe.js
ALL LIST_SWIPE CHECKS PASSED (11)
$ node tests/inbox_swipe.js
PASS 8 inbox_swipe cases
```

### 3.4 CLI Unit Tests (`npm test --prefix tools/lume`)

```text
tests 90
suites 0
pass 90
fail 0
```

### 3.5 `lume check --no-emu`

```text
$ node tools/lume/lume.js check examples/contacts_list --no-emu
lume check examples/contacts_list

[PASS] bundle   49911 bytes (28 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)

$ node tools/lume/lume.js check examples/counter --no-emu
lume check examples/counter

[PASS] bundle   2249 bytes (13 ms)
[SKIP] eval     --no-emu
[SKIP] layout   requires emulator screenshot (--no-emu)
[SKIP] perf     profile disabled

RESULT: PASS (4 steps, 0 failed; exit 0)
```

### 3.6 Generated Docs, Playground Idempotency, Catalog Registration

- Catalog count updated: **88 -> 89** (`39 round + 50 square`) in `tools/playground/build.mjs`, `website/playground/page.js`, `website/playground/index.html`, `website/examples.html`, `tests/design_token_audit.js`, and `tests/ws_echo.js`.
- `tests/design_token_audit.js`: `AUDIT apps=89 violations=0 (round=0 square=0) accepted=163 (round=59 square=104)`.
- `node tools/playground/build.mjs` repeated-run SHA-256 check:
  ```text
  website/playground/sources.js: OK
  website/playground/apps/contacts_list.js: OK
  website/playground/sources/contacts_list.js: OK
  ```
- API & website checks:
  ```text
  api.html is up to date with lume.d.ts (198 entries)
  examples.html gallery up to date (89 cards)
  HTML pages: 8; internal href/src and anchors checked
  FW manifest: website/wasm/fw/lume.json (base 03eec045, 4/4 files ok)
  API: 198 catalog entries, 198 type declarations, 38 function namespaces
  API missing: none
  API invented: none
  API duplicates: none
  API signatures not found in lume.d.ts: none
  ```

### 3.7 Zero Firmware Changes & ASCII Discipline

```text
$ git diff --stat -- firmware/
(empty)

$ grep -Pn '[^\x00-\x7F]' examples/contacts_list/app.js tests/r336_listview.js runtime/shell.js || echo "ZERO_NON_ASCII"
ZERO_NON_ASCII

$ git diff -- runtime/ examples/ tests/ tools/ | grep '^+' | grep -P '[^\x00-\x7F]' | wc -l
0
```

Exempted non-ASCII lines in tracked diff (all outside manual code):
1. `website/playground/page.js` (+1 line): bilingual catalog entry (`'通讯录分组'`, `'基于 shell.ListView 的分组通讯录：吸顶段头、动态追加与空态过滤'`), matching the 7-tuple catalog contract verified by `tests/ws_echo.js`.
2. `website/examples.html` (+7 lines): generated by `scripts/gen_examples_gallery.py` from `page.js` bilingual metadata.
3. `website/playground/sources.js` (+1 line): generated single-line JSON bundle containing all 89 example sources (including pre-existing comments in earlier apps).

## 4. On-Device Acceptance Statement

On-device hardware verification was **not** performed in this round. Touch scrolling ergonomics, sticky header push feel, CO5300 panel contrast, and real-board memory/FPS remain deferred to physical ESP32-S3 board bring-up.
