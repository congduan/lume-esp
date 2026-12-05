/* r323 host harness: lock the C side of the Canvas.onDraw dirty-rect chain —
 * INVALIDATE rects -> lume_damage_t -> frame bands -> lume_render_execute_clipped*
 * — proving the returned rects clip raster writes, not just the flush window.
 *
 * Build & run (same source set / flags as tests/lume_damage_band.c):
 *   cc -std=c11 -O2 -Wall -Wextra -Werror \
 *     -I firmware/components/lume-render/lume-render-ext/include/lume \
 *     tests/r323_canvas_dirty_clip.c \
 *     firmware/components/lume-render/lume-render-ext/src/{lume_render,lume_render_text,lume_render_font,lume_render_fonts}.c \
 *     -lm -o /tmp/r323_canvas_dirty_clip && /tmp/r323_canvas_dirty_clip
 */
#include "lume_render.h"
#include <assert.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

#define W 480
#define H 480
#define PX (W * H)
static uint16_t fb[PX];
static lume_draw_cmd_t cmd[1];
static lume_draw_list_t list;
#define INK 0x1234u

static void reset(void)
{
    memset(fb, 0, sizeof(fb));
    lume_render_init(&list, cmd, 1);
    assert(lume_render_push(&list, (lume_draw_cmd_t){
        .kind = LUME_DRAW_RECT, .x = 0, .y = 0, .w = W, .h = H, .color = INK}) == 0);
}

/* Mirror lume_render_output.c: s_pool->canvas_dirty[id] is filled by
 * LUME_OP_CANVAS_INVALIDATE (lume_damage_add), then render_prepare_scene()
 * aligns + converts it to frame_bands, then commit() calls
 * lume_render_execute_clipped* once per band. */
static uint32_t render_invalidates(const lume_render_dirty_t *rects, int n)
{
    lume_damage_t d;
    lume_damage_bands_t bands;
    lume_damage_reset(&d);
    lume_damage_bands_reset(&bands);
    for (int i = 0; i < n; i++)
        lume_damage_add(&d, rects[i].x0, rects[i].y0, rects[i].x1, rects[i].y1, W, H);
    if (d.count > 0) {
        lume_damage_align2(&d, W, H);
        lume_damage_to_bands(&d, &bands, W, H);
        lume_damage_bands_compact(&bands);
    }
    for (int b = 0; b < bands.count; b++) {
        const lume_render_dirty_t *clip = &bands.rects[b];
        lume_render_execute_clipped(&list, fb, W, H, W, clip);
        /* execute_clipped must never report writes outside its band. */
        assert(!list.dirty.valid ||
               (list.dirty.x0 >= clip->x0 && list.dirty.y0 >= clip->y0 &&
                list.dirty.x1 <= clip->x1 && list.dirty.y1 <= clip->y1));
    }
    uint32_t changed = 0;
    for (int i = 0; i < PX; i++) if (fb[i] == INK) changed++;
    return changed;
}

int main(void)
{
    /* 1. One small local rect: only that rect is rasterised. */
    reset();
    const lume_render_dirty_t one[] = {{10, 20, 40, 60, 1}};
    assert(render_invalidates(one, 1) == 30u * 40u);
    puts("PASS 1 rect: 1200 px rasterised, rest of 230400 px untouched");

    /* 2. Two disjoint rects: both are processed, nothing outside them is. */
    reset();
    const lume_render_dirty_t two[] = {
        {10, 20, 40, 60, 1}, {200, 210, 226, 246, 1}
    };
    assert(render_invalidates(two, 2) == 30u * 40u + 26u * 36u);
    puts("PASS 2 disjoint rects: union rasterised, outside union untouched");

    /* 3. Empty array: zero damage -> zero clip calls -> zero raster write. */
    reset();
    assert(render_invalidates(NULL, 0) == 0u);
    puts("PASS empty rect array: zero raster writes, no full-canvas fallback");

    /* 4. undefined: full-canvas invalidate -> all 230400 px rasterised. */
    reset();
    const lume_render_dirty_t full[] = {{0, 0, W, H, 1}};
    assert(render_invalidates(full, 1) == (uint32_t)PX);
    puts("PASS undefined: full-canvas raster (existing behaviour preserved)");

    puts("ALL R323 C CLIP CASES PASSED");
    return 0;
}
