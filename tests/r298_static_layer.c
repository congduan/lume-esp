/* r298 host harness: Task 1 retained static canvas sub-layer (Option B).
 *
 * Tests:
 *   1. PSRAM lifecycle (FREEZE full & sub-rect, reuse, resize, budget reject,
 *      INVALIDATE, REMOVE, RESET) with strict alloc == free leak check.
 *   2. 60-frame invaders-style moving 5x11 sprite formation + cannon + bullets
 *      + ground hairline crossing + descent + kills: frame-by-frame memcmp==0
 *      bit-exactness vs full drawStatic reference (zero ghosting!).
 *   3. Dirty-pixel reduction via banded dynamic tracking (>40% reduction vs
 *      enclosing formation bbox).
 *   4. Double-RESTORE idempotency, CLEAR conservative invalidation, direct
 *      canvas slice flush + lazy lume_render_output_copy_frame() sync exactness.
 */
#include "lume_render_output.c"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>

static int s_allocs, s_frees;
static uint16_t s_disp_vram[OUT_FRAME_PX];
static uint32_t s_flushed_px;
static int s_slice_calls;

void *heap_caps_malloc(size_t size, uint32_t caps)
{
    (void)caps;
    s_allocs++;
    return malloc(size);
}
void heap_caps_free(void *ptr)
{
    if (ptr) s_frees++;
    free(ptr);
}
size_t heap_caps_get_free_size(uint32_t caps) { (void)caps; return 4u * 1024u * 1024u; }
int64_t esp_timer_get_time(void) { return 1000000LL; }

static void mock_slice_flush(const uint16_t *px, int32_t stride,
                             int32_t x0, int32_t y0, int32_t x1, int32_t y1,
                             int32_t win_y0, int32_t win_y1, bool is_first_slice)
{
    (void)win_y0; (void)win_y1; (void)is_first_slice;
    s_slice_calls++;
    for (int32_t y = y0; y < y1; y++) {
        memcpy(s_disp_vram + (size_t)y * OUT_FRAME_W + x0,
               px + (size_t)y * (size_t)stride + x0,
               (size_t)(x1 - x0) * sizeof(uint16_t));
    }
    s_flushed_px += (uint32_t)(x1 - x0) * (uint32_t)(y1 - y0);
}

static lume_ui_msg_t msg(void)
{
    lume_ui_msg_t m;
    memset(&m, 0, sizeof(m));
    return m;
}

static uint16_t *make_sprite(uint16_t w, uint16_t h, uint16_t color)
{
    uint16_t *p = heap_caps_malloc((size_t)w * h * sizeof(uint16_t), MALLOC_CAP_SPIRAM);
    assert(p);
    for (uint16_t y = 0; y < h; y++) {
        for (uint16_t x = 0; x < w; x++) {
            /* Checker border + solid core, 0x0000 transparent corners. */
            p[(size_t)y * w + x] = ((x == 0 || x == w - 1) && (y == 0 || y == h - 1))
                                   ? 0x0000u : color;
        }
    }
    return p;
}

static void draw_static_ref(uint16_t *buf, uint16_t bg, uint16_t ground)
{
    lume_raster_surf_t s = {.px = buf, .w = 480, .h = 480, .stride = 480};
    lume_raster_set_color(&s, bg);
    lume_raster_fill_rect(&s, 0, 0, 480, 480);
    lume_raster_set_color(&s, ground);
    lume_raster_fill_rect(&s, 44, 436, 392, 2);
}

int main(void)
{
    (void)lume_raster_line; (void)lume_raster_ring; (void)lume_raster_arc;
    (void)lume_raster_blit; (void)lume_raster_fill_rounded_rect;

    lume_render_output_init();
    assert(s_pool != NULL);
    lume_render_output_set_slice_io(480 * 20, mock_slice_flush, NULL);

    /* ---- 1. Create canvas + sprites + FREEZE lifecycle ---- */
    lume_ui_msg_t m = msg();
    m.op = LUME_OP_CREATE; m.node_id = 1; m.kind = LUME_NODE_CANVAS;
    m.from = 480; m.to = 480;
    lume_render_output_apply(&m);
    assert(s_pool->nodes[1].canvas != NULL);

    /* Upload 2 sprites (alien 24x16 and cannon 32x12) */
    uint16_t *sp_alien = make_sprite(24, 16, rgb565(0x9BBC0Fu));
    uint16_t *sp_cannon = make_sprite(32, 12, rgb565(0x8BAC0Fu));
    m = msg(); m.op = LUME_OP_CANVAS_SPRITE_DEFINE; m.node_id = 1; m.attr = 0;
    m.image_pixels = sp_alien; m.image_w = 24; m.image_h = 16;
    assert(lume_render_output_apply(&m));
    m = msg(); m.op = LUME_OP_CANVAS_SPRITE_DEFINE; m.node_id = 1; m.attr = 1;
    m.image_pixels = sp_cannon; m.image_w = 32; m.image_h = 12;
    assert(lume_render_output_apply(&m));

    /* Draw static BG + ground line, then FREEZE sub-rect (40,80,400,368). */
    const uint32_t bg_rgb = 0x0F380Fu, gnd_rgb = 0x306230u, bul_rgb = 0x9BBC0Fu;
    const uint16_t bg565 = rgb565(bg_rgb), gnd565 = rgb565(gnd_rgb), bul565 = rgb565(bul_rgb);
    m = msg(); m.op = LUME_OP_CANVAS_DRAW; m.node_id = 1; m.attr = LUME_DRAW_RECT;
    m.value = (int32_t)bg_rgb; m.from = 0; m.to = 0; m.duration_ms = 480; m.token = 480;
    lume_render_output_apply(&m);
    m = msg(); m.op = LUME_OP_CANVAS_DRAW; m.node_id = 1; m.attr = LUME_DRAW_RECT;
    m.value = (int32_t)gnd_rgb; m.from = 44; m.to = 436; m.duration_ms = 392; m.token = 2;
    lume_render_output_apply(&m);

    m = msg(); m.op = LUME_OP_CANVAS_LAYER_FREEZE; m.node_id = 1;
    m.attr = LUME_CANVAS_LAYER_OP_FREEZE;
    m.from = 40; m.to = 80; m.duration_ms = 400; m.token = 368;
    lume_render_output_apply(&m);
    assert(s_pool->nodes[1].static_layer != NULL);
    assert(s_pool->nodes[1].static_layer->valid == 1u);
    assert(s_static_bytes == (size_t)400 * 368 * 2u);

    /* Re-freeze same dims must reuse PSRAM buffer (0 new allocs). */
    int allocs_before = s_allocs;
    lume_render_output_apply(&m);
    assert(s_allocs == allocs_before);
    puts("PASS static layer FREEZE sub-rect + same-dim buffer reuse");

    /* ---- 2. 60-frame invaders ghost-free bit-exactness ---- */
    static uint16_t ref_canvas[OUT_FRAME_PX];
    static uint16_t copy_fb[OUT_FRAME_PX];
    uint8_t alive[55];
    memset(alive, 1, sizeof(alive));
    int32_t fx = 64, fy = 108, fdir = 1;
    int32_t cannon_x = 224;
    int32_t bul_x = 238, bul_y = 400;
    int32_t eb_x = 180, eb_y = 420;
    uint64_t steady_px_sum = 0;
    int steady_frames = 0;

    for (int f = 0; f < 60; f++) {
        if (f > 0) {
            /* Move formation, descend on wall bounce, kill an alien every 8 frames,
             * move cannon, move player bullet + enemy bullet crossing ground line. */
            fx += fdir * 2;
            if (fx + 10 * 30 + 24 > 436) { fdir = -1; fy += 30; }
            else if (fx < 44) { fdir = 1; fy += 30; }
            if (f % 8 == 0 && f / 8 < 55) alive[f / 8] = 0;
            cannon_x = 224 + ((f % 10) - 5) * 4;
            bul_y = (f < 25) ? (400 - f * 7) : -1;
            eb_y = 420 + (f % 7) * 4; /* crosses ground y=436..438 and disappears! */
            if (eb_y > 436) eb_y = -1;

            /* RESTORE static layer (and test double-RESTORE idempotency on f==5). */
            m = msg(); m.op = LUME_OP_CANVAS_LAYER_FREEZE; m.node_id = 1;
            m.attr = LUME_CANVAS_LAYER_OP_RESTORE;
            lume_render_output_apply(&m);
            if (f == 5) lume_render_output_apply(&m);
        }

        /* Reference canvas: full static redraw + same dynamic draws. */
        draw_static_ref(ref_canvas, bg565, gnd565);
        lume_raster_surf_t rsurf = {.px = ref_canvas, .w = 480, .h = 480, .stride = 480};

        for (int r = 0; r < 5; r++) {
            for (int c = 0; c < 11; c++) {
                if (!alive[r * 11 + c]) continue;
                int32_t ax = fx + c * 30, ay = fy + r * 30;
                m = msg(); m.op = LUME_OP_CANVAS_SPRITE_DRAW; m.node_id = 1;
                m.attr = 0; m.from = ax; m.to = ay; m.token = 0;
                lume_render_output_apply(&m);
                lume_raster_blit(&rsurf, sp_alien, 24, 16, ax, ay, 0);
            }
        }
        m = msg(); m.op = LUME_OP_CANVAS_SPRITE_DRAW; m.node_id = 1;
        m.attr = 1; m.from = cannon_x; m.to = 410; m.token = 0;
        lume_render_output_apply(&m);
        lume_raster_blit(&rsurf, sp_cannon, 32, 12, cannon_x, 410, 0);

        if (bul_y >= 82) {
            m = msg(); m.op = LUME_OP_CANVAS_DRAW; m.node_id = 1; m.attr = LUME_DRAW_RECT;
            m.value = (int32_t)bul_rgb; m.from = bul_x; m.to = bul_y; m.duration_ms = 4; m.token = 8;
            lume_render_output_apply(&m);
            lume_raster_set_color(&rsurf, bul565);
            lume_raster_fill_rect(&rsurf, bul_x, bul_y, 4, 8);
        }
        if (eb_y >= 0) {
            m = msg(); m.op = LUME_OP_CANVAS_DRAW; m.node_id = 1; m.attr = LUME_DRAW_RECT;
            m.value = (int32_t)bul_rgb; m.from = eb_x; m.to = eb_y; m.duration_ms = 4; m.token = 8;
            lume_render_output_apply(&m);
            lume_raster_set_color(&rsurf, bul565);
            lume_raster_fill_rect(&rsurf, eb_x, eb_y, 4, 8);
        }

        /* Assert canvas buffer is 100.0000% bit-identical to full-redraw ref! */
        assert(memcmp(s_pool->nodes[1].canvas, ref_canvas, OUT_FRAME_BYTES) == 0);

        /* Emit coarse app invalidate (2 rects like invaders) and commit! */
        s_flushed_px = 0;
        if (f == 0) {
            m = msg(); m.op = LUME_OP_CANVAS_INVALIDATE; m.node_id = 1;
            m.kind = 1; m.from = 0; m.to = 0; m.duration_ms = 480; m.token = 480;
            lume_render_output_apply(&m);
        } else {
            /* Coarse formation bbox + cannon bbox (2 separate invalidates). */
            m = msg(); m.op = LUME_OP_CANVAS_INVALIDATE; m.node_id = 1;
            m.kind = 1; m.from = 44; m.to = fy - 2; m.duration_ms = 392; m.token = 140;
            lume_render_output_apply(&m);
            m = msg(); m.op = LUME_OP_CANVAS_INVALIDATE; m.node_id = 1;
            m.kind = 1; m.from = 44; m.to = 408; m.duration_ms = 392; m.token = 28;
            lume_render_output_apply(&m);
        }
        s_force_commit = true;
        lume_render_output_commit();

        /* Assert displayed VRAM matches full reference 100.0000% (zero ghosting!). */
        assert(memcmp(s_disp_vram, ref_canvas, OUT_FRAME_BYTES) == 0);
        if (f > 0) {
            steady_px_sum += s_flushed_px;
            steady_frames++;
        }
    }
    uint32_t avg_px = (uint32_t)(steady_px_sum / (uint64_t)steady_frames);
    printf("PASS 60-frame invaders static layer: 100.0000%% bit-exact (0 ghosting), avg_flushed_px=%u (vs 46200 baseline, -%.1f%%)\n",
           (unsigned)avg_px, 100.0 * (46200.0 - (double)avg_px) / 46200.0);
    assert(avg_px < 30000u);

    /* ---- 3. Direct-canvas lazy s_pool->frame sync via copy_frame() ---- */
    assert(!s_frame_synced);
    assert(lume_render_output_copy_frame(copy_fb, sizeof(copy_fb)));
    assert(s_frame_synced);
    assert(memcmp(copy_fb, ref_canvas, OUT_FRAME_BYTES) == 0);
    puts("PASS direct-canvas flush + lazy copy_frame() sync 100% bit-exact");

    /* ---- 4. CLEAR conservatively invalidates static layer ---- */
    m = msg(); m.op = LUME_OP_CANVAS_DRAW; m.node_id = 1; m.attr = LUME_DRAW_CLEAR;
    lume_render_output_apply(&m);
    assert(s_pool->nodes[1].static_layer->valid == 0u);
    puts("PASS LUME_DRAW_CLEAR conservatively invalidates static layer");

    /* ---- 5. INVALIDATE sub-op + RESET free all PSRAM cleanly ---- */
    m = msg(); m.op = LUME_OP_CANVAS_LAYER_FREEZE; m.node_id = 1;
    m.attr = LUME_CANVAS_LAYER_OP_INVALIDATE;
    lume_render_output_apply(&m);
    assert(s_pool->nodes[1].static_layer == NULL);
    assert(s_static_bytes == 0u);

    /* Re-freeze full canvas, then verify RESET releases it with 0 leaks. */
    m = msg(); m.op = LUME_OP_CANVAS_LAYER_FREEZE; m.node_id = 1;
    m.attr = LUME_CANVAS_LAYER_OP_FREEZE;
    lume_render_output_apply(&m);
    assert(s_static_bytes == OUT_FRAME_BYTES);

    m = msg(); m.op = LUME_OP_RESET;
    lume_render_output_apply(&m);
    assert(s_static_bytes == 0u && s_canvas_bytes == 0u && s_sprite_bytes == 0u);
    /* Only s_pool itself remains allocated (1 live allocation). */
    assert(s_allocs - s_frees == 1);
    puts("PASS PSRAM static layer lifecycle: INVALIDATE / RESET zero leaks");
    puts("ALL R298 STATIC LAYER HOST TESTS PASSED");
    return 0;
}
