# r297 — Campaign K5 cut 1: wire IMAGE_SOURCE + CANVAS_SPRITE_* into the option-on render path

Baseline: `origin/main` = `d29e6f2` (2026-12-03, r296 lume-render submodularisation).
Implementation in `/home/ubuntu/lume` main, split commits, **no push**.
Raw evidence: `artifacts/r297/`. Scope: `lume-ui-bridge`, `lume-render`
(assembly +, if necessary, `lume-render-ext` in its own commit), `tests/`,
this report, `artifacts/r297/`, optionally `KNOWN-SIMPLIFICATIONS.md`.

## 1. Empirical verification BEFORE coding (assumptions checked against source)

The brief's claims were checked line-by-line; two of them needed correction.

### 1.1 Where the records are accepted and dropped today

| Record | OFF (LVGL, `lume_ui_bridge.c`) | ON (`lume_render_output.c` / `lume_ui_bridge_render.c`) |
|---|---|---|
| `LUME_OP_IMAGE_SOURCE` | `apply_image_source()` at `lume_ui_bridge.c:911-935` builds an `lv_image_dsc_t` (`RGB565` or `RGB565A8` from `m.image_alpha`, `data_size = w*h*(alpha?3:2)`), `lv_image_set_src()` on a `LUME_NODE_IMAGE`, sets intrinsic w/h only when not explicit, frees the previous payload at line 934. | `lume_render_output_apply()` switch `lume_render_output.c:918-1048` has no `IMAGE_SOURCE` case; falls into `default: break` (line 1046). `expand()` line 1154 explicitly comments `default: break; /* IMAGE_SOURCE / raycast: deferred in r286 */` — `LUME_LAYOUT_NODE_IMAGE` has no draw-list case either, so the pixels never reach the frame. |
| `LUME_OP_CANVAS_SPRITE_DEFINE` | `apply_canvas_sprite_define()` at `lume_ui_bridge.c:1120-1150` takes ownership of the PSRAM RGB565 payload into `s_sprite_px[id][slot]`, 8 slots (`LUME_CANVAS_SPRITES`), global `s_sprite_bytes` cap `LUME_CANVAS_SPRITE_BUDGET = 480*480*2 = 460800`, rejects with `ESP_LOGE(TAG, "sprite define id=... rejected")` / `"sprite budget exceeded (...), sprite dropped"`, replacing a slot frees the old bitmap. | No case in `lume_render_output_apply()`; `default: break`. |
| `LUME_OP_CANVAS_SPRITE_DRAW` | `apply_canvas_sprite_draw()` at `lume_ui_bridge.c:1155-1169` calls `lume_raster_blit()` against `s_canvas_work[id]` with `from/to = dx/dy`, `token = flip`; 0x0000 is a colour key. | No case in `lume_render_output_apply()`; `default: break`. |

Payload release today (ON path): `lume_ui_bridge_render.c:81-85` (and the dead
`#if CONFIG_LUME_RENDER_ENGINE` branch at `lume_ui_bridge.c:1777-1783`) frees
`image_pixels` after every `apply()` for `CANVAS_BATCH`, `IMAGE_SOURCE`,
`CANVAS_PATH_DEFINE`, `CANVAS_SPRITE_DEFINE`; `RAYCAST_RENDER` uses `free()`.
This is correct *only while the output layer drops everything*: once a record
is consumed, the same unconditional free becomes a double-free / use-after-free.

### 1.2 Corrections to the brief's attributions

- `luna` has **no** `Image()` call at all (`examples/luna/app.js:155` uses
  `ctx.retainImage()` + `ctx.drawImage()` on a 480x480 canvas). Its 66.63%
  deficit is a **sprite** deficit, not `IMAGE_SOURCE`. The `docs/KNOWN-SIMPLIFICATIONS.md`
  `luna` attribution is imprecise; wiring sprites still targets it.
- `abc123` is the only `IMAGE_SOURCE` target among the five
  (`examples/abc123/app.js:114`); it decodes mini-SVG glyphs, which
  `firmware/components/lume-engine/lume_image.c:48-58` emits as **RGB565A8**
  (RGB565 colour plane then A8 plane) whenever any pixel has alpha < 255.
  A colour-key-only blit cannot reproduce it: the A8 plane must be blended.
  `watchface`/`launcher_grid` contain only the generic `__A_*` wrappers and
  never call `retainImage`/`drawImage`, so the 4 anchors cannot be perturbed by
  this work.

### 1.3 Contracts that constrain the implementation (read, not invented)

- `runtime/types/lume.d.ts:139-153`: `retainImage(slot, w, h, pixels)` requires
  exactly `w*h` Uint16 entries, slot 1..8, 0x0000 = transparent colour key,
  `flip` mirrors horizontally; the runtime keeps a PSRAM copy capped at 460800 B.
- `runtime/types/lume.d.ts:577-583` / `lume_image.h:8-16`: decode output is
  PSRAM-owned RGB565 or RGB565A8 (colour plane then alpha plane), freed with
  `heap_caps_free()`.
- `firmware/components/lume-render/lume-render-ext/include/lume/lume_render.h:11-25`:
  `lume_draw_cmd_t` carries `pixels/src_w/src_h` for `LUME_DRAW_IMAGE`; appended
  fields keep designated initialisers valid.
- `lume_render.c:614-624, 709-731`: `LUME_DRAW_IMAGE` is currently an opaque
  `memcpy`, and `cmd_covers_opaque()` treats **every** image as opaque. Alpha
  images need an appended `alpha_pixels` field, a non-opaque occlusion answer,
  and a per-pixel A8 blend.
- `layout.h:22-27` has `LUME_LAYOUT_NODE_IMAGE`; `expand()` simply lacks the case.

### 1.4 Plan derived from the evidence

1. Retain owned payloads in `out_node_t` (`image`, `image_w/h`, `image_alpha`)
   and in a per-canvas 8-slot sprite pool inside the PSRAM `out_pool_t`.
2. Make `lume_render_output_apply()` return `bool` = "payload ownership taken";
   both ON drain paths free only when it returns false (a consumption-aware
   version of the existing leak guard).
3. Append `alpha_pixels` to `lume_draw_cmd_t` in `lume-render-ext` (separate
   commit) and blend RGB565A8 at execute time.
4. Reuse `lume_raster_blit()` unchanged for sprite DRAW; keep the existing
   budget/replacement log wording and rejection/free discipline.

## 2. Firmware builds and size ledger

### 2.1 Builds

| Config | Result | Raw log |
|---|---|---|
| `sdkconfig.lume-render-psram` (ON, copied from `artifacts/r286/`) | green — `lume.bin` 0x26ade0 | `artifacts/r297/build-on.txt` |
| default OFF `sdkconfig` (restored snapshot, `touch`ed before rebuild) | green | `artifacts/r297/build-off.txt` |

No new compiler errors/warnings were introduced by the r297 files (only the
pre-existing QuickJS-NG format warnings and the LV_COLOR_DEPTH_16 kconfig note).

### 2.2 `idf.py size` five-dimension ledger (ON)

Raw output: `artifacts/r297/size-on.txt`.

| Dimension (B) | r296 ON | r297 ON | Delta |
|---|---:|---:|---:|
| Flash Code | 1,781,096 | 1,782,608 | +1,512 |
| Flash Data | 611,012 | 611,124 | +112 |
| DIRAM | 146,023 | 146,023 | 0 |
| IRAM | 16,384 | 16,384 | 0 |
| Total image | 2,533,139 | 2,534,763 | +1,624 |

The increment comes from the IMAGE_SOURCE / sprite retain logic, the A8 blend
path in `lume-render-ext`, and the 8-slot sprite table (PSRAM, not DIRAM).

## 3. Host / CLI verification

| Check | Result | Raw output |
|---|---|---|
| `scripts/r290_c_sweep.sh` | 13/13 `EXIT ... rc=0` | `artifacts/r297/c-sweep.txt` |
| `tests/r297_payload.c` (ownership, RGB565A8 plane, budget, replace/REMOVE/RESET) | all PASS | `artifacts/r297/r297-payload-host.txt` |
| JS host harnesses (`for f in tests/*.js`) | 141 tests, 0 FAIL | `artifacts/r297/js-sweep.txt` |
| `npm test --prefix tools/lume` | 90 pass / 0 fail | `artifacts/r297/npm-test.txt` |

`tests/bridge_protocol.c` was not changed: no wire ID, struct layout or queue
record changed (`lume_ui_msg_t` still carries the same `image_pixels` field),
so all `_Static_assert`s remain valid and unrelaxed.

ASCII discipline: 0 non-ASCII characters in every added C/H/JS line (main repo
and submodule; checked with a per-added-line scan).
