# r282 K2 — render text pipeline

## Task A — SPH correction on main

The r273 viscosity impulse was overwritten by position-delta velocity
recovery. Main now accumulates pair impulses in a preallocated flat array and
adds them after recovery; it also corrects the approaching-pair sign. A new
deterministic host test asserts one-step velocity separation and relative
speed convergence under a constant external field. The first JS sweep exposed
stale playground generated sources; they were rebuilt, and the complete rerun
ended in `0 FAIL` (`artifacts/r282/task-a-tests-rerun.txt` on main). The push
advanced `origin/main` from `4fbebbc` to **`89f45fc`** with this fix,
test, generated-source refresh and docs sequence. The brief described three
r273 commits as unpushed, but the observed remote tip before this push was
already `4fbebbc`, which contained them; the push range was exactly
`4fbebbc..89f45fc`. No board
physics acceptance is claimed.

## Implementation plan and source audit

K1 branch was rebased onto `origin/main` at `89f45fc` before editing. The LVGL
bridge selects Montserrat 14/20/32 by nearest size, and each face falls back
to `lume_font_sc_16`. The three Latin sources are **4 bpp**, plain/uncompressed;
the CJK source is **2 bpp**, plain/uncompressed. The data is C arrays of packed
bitmap, glyph descriptors, Unicode cmaps and optional kerning, not a runtime
GB2312 file. The CJK source is 1,931,236 bytes, 4,071 glyph comments and
228,272 bitmap bytes; Latin sources have 157 glyph comments each, with 8,832,
16,986 and 41,096 bitmap bytes. `lv_font_fmt_txt.h` defines `adv_w` in 8.4
fixed point and box offsets; `lv_font_fmt_txt.c` decodes 2 bpp as 0/85/170/255
and 4 bpp through a 16-entry opacity table. Both paths are covered by the
generated glyph table and coverage blitter.

The existing label path is `lv_label.c:draw_main` → `lv_draw_label` →
the software letter renderer, which uses `lv_font_get_glyph_dsc` and
`lv_font_get_glyph_bitmap` → `lv_font_get_bitmap_fmt_txt` before blending. The plain-format
decoder expands packed coverage into an A8 draw buffer for each glyph request;
the inspected path does not use a persistent glyph cache. This identifies the
lookup and rasterization behavior being replaced, without changing LVGL.

The generator reads these existing C arrays directly, emits a compact
codepoint-sorted neutral glyph table and preserves packed 2/4 bpp bitmap bytes,
advance, box dimensions, offsets and LVGL kerning class data. This avoids
another font conversion toolchain. Runtime UTF-8 decoding rejects malformed sequences; missing
glyphs use `?`. A caller-owned draw command supplies width/height, long mode
and left/center/right alignment. Layout handles explicit newlines, word-boundary
wrap with character fallback, clip and single-line dots, with measured
width/height from glyph advances. Pixel blitting uses the K1 RGB565 blending
and clipping functions. Since the generated table is
sorted, binary search gives bounded lookup without an allocated glyph cache;
the whole table and bitmaps are immutable flash data. A later frame cache may
be useful only after a workload profile.

The 83 example scripts have 371 `fontSize` sites: 14 (106), 12 (73), 13
(59), 20/16 (32 each), 15 (15), 24 (13), 18 (11), 32 (8), 22 (7), 28/48
(4 each), 44 (2), and 17/19/21/72 plus one dynamic expression (one each).
There is no literal `fontWeight`. The bridge snaps all requested sizes to
the three font faces; no extra faces are needed for this app set. There are
21 literal `longMode` sites (15 dots, 6 wrap), and no literal
`ellipsis` or `textOverflow`. Their source has 458 distinct non-ASCII code
points; 446 occur in the CJK font and 12 do not. One of those 12 (`°`) is in
Montserrat, so 11 are absent from all four checked-in sources; `渲` appears
only in a code comment, while `♪` and `█` occur in UI strings. Source scanning
includes comments and therefore overestimates runtime use. ASCII U+0020–U+007E
is complete. The missing 11 characters and complete external-app Unicode
coverage need validation before K5. No board acceptance is claimed.

## Results

`gen_fonts.py` emits 157 Latin glyphs per face and 447 CJK-fallback glyphs
(446 non-ASCII plus space), with 91,275 bitmap bytes total. The four generated
font descriptors use 14,688 bytes, and Latin kerning class arrays use 9,915
bytes. `artifacts/r282-wt/font-generation.txt`, `font-table-sha256.txt` and
`font-check.txt` record deterministic regeneration and source freshness. The host C harness checks every ASCII
codepoint, all 60 packed bytes of Montserrat 14 `A` and all 49 packed bytes of
CJK `中` plus their descriptors against the exact LVGL source, an `AV` kerning
width, UTF-8 error handling,
line breaks, wrap, dots, alignment, draw-list pixels and dirty bounds. K1
raster/AA and bridge ABI host checks also pass (`c-sweep.txt`).
The C sweep compiled the K1 draw-list harness, new K2 text harness and AA
harness with `cc -std=c11 -O2 -Wall -Wextra -Werror`, then compiled the bridge
ABI static assertions with `-fsyntax-only`; it ended in `C sweep 0 FAIL`.

| Host benchmark | Result | Meaning |
|---|---:|---|
| K1 rect/arc draw ops | 261.7 ops/ms | Archived K1 run, `artifacts/r274/lume-render-host.log` |
| K2 text glyph blit | 1,206.0 glyphs/ms | This host run, `artifacts/r282-wt/c-sweep.txt`; different work unit, not an equal-work speedup |

The option-on build used `firmware/sdkconfig.lume-render`, byte-identical to
the archived `artifacts/r274/sdkconfig.lume-render.txt` with board partition
table and 16 MB flash pinned. It compiled all four render objects. Flash Code is **2,061,624 B**, DIRAM
**237,479 B**, IRAM **16,384/16,384 B**. The default-off build completed with
Flash Code **2,055,728 B**, DIRAM **247,191 B**, IRAM **16,384/16,384 B**;
these exactly match the K1 off/on baselines. Option-on versus off is +5,896 B
Flash Code, the same K1 configuration overhead. The 8,530 B code and 116,189 B
read-only data sections in
`liblume-render.a` are absent from the final image because no firmware caller
references the experimental component, and section GC drops them. A trial
`WHOLE_ARCHIVE` still allowed section GC, so it was removed. Thus K2's measured
*linked* image increment is **0 B**; this is not a prediction of K3/K5 size.
Raw builds are `artifacts/r282-wt/build-on-k2-final.txt` and `build-off.txt`; the
archive section inventory is `render-archive-size.txt`.

The full sweep of 138 JS harnesses ended in **0 FAIL**
(`artifacts/r282-wt/js-final-state.txt`). Its
earlier diagnostic runs exposed three historical firmware-guard lists that
omitted K1/K2 paths and a `clock.js` timing assertion that passed on standalone
rerun after the concurrent build load stopped. Those guard lists now include
only the closed `tests/lib/r274_allowed.js` file set.

Selected raw output (complete logs are in `artifacts/r282-wt/`):

```text
PASS ASCII and A packed pixels/metrics/kerning match LVGL source
PASS UTF-8 Chinese/fallback and CJK 2bpp bytes match LVGL source
PASS CJK 2bpp coverage blits to expected RGB565 pixels
BENCH text: 10000 glyphs / 8.292 ms = 1206.0 glyphs/ms (host CPU)
C sweep 0 FAIL
│ Flash Code        │      2055728 │
│ Flash Code        │      2061624 │
│ IRAM              │        16384 │    100.0 │              0 │         16384 │
0 FAIL
```

Before K5, check all Unicode glyphs and external app strings, full LVGL line
breaking and multi-line dots, scroll modes, one explicit `letterSpacing: 1`
site, opacity and screenshot parity. Board visuals and touch remain deferred.
The K2 acceptance line in `docs/r274-report.md` also calls for Latin/CJK
pixelwise LVGL screenshot fixtures and a same-app dirty-redraw p50/p95 probe.
Those are **not closed** by the packed-byte and host pixel assertions here:
the alternate renderer is not connected to the bridge, and no comparable
LVGL frame workload is captured yet. They remain explicit follow-up work.
