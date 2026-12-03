/* Host unit tests for r294 K6 knife-4:
 *   1. Vertical slice rasterisation bit-exactness (incl. glyph_blit O(1) clip
 *      straddling slice boundaries, rounded rects, arcs, images).
 *   2. Remainder-first DMA slice partitioning invariants (2px align, exact
 *      partition, remainder-first prologue / full-buffer epilogue).
 *   3. M3 CPU-vs-DMA overlap interval intersection math (serial, partial,
 *      back-to-back queued DMA clamping, inter-frame tail overlap).
 */
#include <stdio.h>
#include <stdlib.h>
#include <stdint.h>
#include <string.h>
#include "lume_render.h"
#include "lume_raster.h"

#define W 160
#define H 160

static int g_pass = 0;
static int g_fail = 0;

static void check(const char *name, int ok)
{
    if (ok) {
        printf("PASS %s\n", name);
        g_pass++;
    } else {
        fprintf(stderr, "FAIL %s\n", name);
        g_fail++;
    }
}

/* Mirrors lume_render_output.c:compute_dma_band_rows + remainder-first loop. */
typedef struct { int32_t y0, y1; int is_first; } slice_t;

static int plan_slices(int32_t rw, int32_t y0, int32_t y1, int32_t buf_px,
                       slice_t *out, int cap)
{
    int32_t rh = y1 - y0;
    if (rw <= 0 || rh <= 0) return 0;
    int32_t band_rows = buf_px / rw;
    if (band_rows > 480) band_rows = 480;
    band_rows &= ~1;
    if (band_rows < 2) band_rows = 2;
    if (rh <= band_rows) {
        if (cap > 0) out[0] = (slice_t){y0, y1, 1};
        return 1;
    }
    int n = 0;
    int32_t rem = rh % band_rows;
    int32_t y = y0;
    int first = 1;
    if (rem > 0) {
        if (n < cap) out[n] = (slice_t){y, y + rem, 1};
        n++;
        y += rem;
        first = 0;
    }
    for (; y < y1; y += band_rows) {
        int32_t sy1 = y + band_rows;
        if (sy1 > y1) sy1 = y1;
        if (n < cap) out[n] = (slice_t){y, sy1, first};
        n++;
        first = 0;
    }
    return n;
}

/* Mirrors lume_perf.c:m3_emit overlap interval intersection math. */
typedef struct { int64_t t0, t1; } span_t;

static void calc_overlap(const span_t *cpu, int ncpu,
                         const span_t *dma, int ndma,
                         const span_t *prev_tail, int64_t frame_start,
                         uint32_t *out_raster, uint32_t *out_dma, uint32_t *out_ov)
{
    uint32_t r = 0, d = 0, ov = 0;
    for (int i = 0; i < ncpu; i++) {
        if (cpu[i].t1 > cpu[i].t0) r += (uint32_t)(cpu[i].t1 - cpu[i].t0);
    }
    int64_t prev_e1 = 0;
    if (prev_tail && prev_tail->t1 > frame_start && prev_tail->t1 > prev_tail->t0) {
        int64_t pd0 = prev_tail->t0 > frame_start ? prev_tail->t0 : frame_start;
        int64_t pd1 = prev_tail->t1;
        for (int j = 0; j < ncpu; j++) {
            int64_t lo = cpu[j].t0 > pd0 ? cpu[j].t0 : pd0;
            int64_t hi = cpu[j].t1 < pd1 ? cpu[j].t1 : pd1;
            if (hi > lo) ov += (uint32_t)(hi - lo);
        }
        prev_e1 = pd1;
    }
    for (int i = 0; i < ndma; i++) {
        int64_t d0 = dma[i].t0;
        int64_t d1 = dma[i].t1;
        if (d1 < d0) d1 = d0;
        if (prev_e1 > d0) d0 = prev_e1;
        if (d1 > d0) {
            d += (uint32_t)(d1 - d0);
            for (int j = 0; j < ncpu; j++) {
                int64_t lo = cpu[j].t0 > d0 ? cpu[j].t0 : d0;
                int64_t hi = cpu[j].t1 < d1 ? cpu[j].t1 : d1;
                if (hi > lo) ov += (uint32_t)(hi - lo);
            }
            prev_e1 = d1;
        }
    }
    *out_raster = r;
    *out_dma = d;
    *out_ov = ov;
}

static void test_slice_raster_bit_exact(void)
{
    (void)lume_raster_line;
    (void)lume_raster_arc;
    (void)lume_raster_blit;
    static uint16_t fb_ref[W * H];
    static uint16_t fb_sliced[W * H];
    static uint16_t img[32 * 32];
    for (int i = 0; i < 32 * 32; i++) img[i] = (uint16_t)((i * 37) ^ 0x5A5A);

    uint16_t bg = 0x0841;
    lume_raster_fill_span(fb_ref, 0, W * H, bg);
    lume_raster_fill_span(fb_sliced, 0, W * H, bg);

    lume_draw_cmd_t cmds[12];
    lume_draw_list_t list;
    lume_render_init(&list, cmds, 12);

    /* Rounded cards, arcs, text straddling slice boundaries, and an image. */
    lume_render_push(&list, (lume_draw_cmd_t){
        .kind = LUME_DRAW_ROUNDED_RECT, .x = 8, .y = 8, .w = 144, .h = 64,
        .radius = 12, .color = 0x18E3
    });
    lume_render_push(&list, (lume_draw_cmd_t){
        .kind = LUME_DRAW_ROUNDED_RECT, .x = 12, .y = 80, .w = 136, .h = 68,
        .radius = 10, .color = 0x2104
    });
    lume_render_push(&list, (lume_draw_cmd_t){
        .kind = LUME_DRAW_ARC, .x = 80, .y = 80, .w = 56, .h = 10,
        .from_deg = 135, .to_deg = 45, .color = 0x07E0
    });
    lume_render_push(&list, (lume_draw_cmd_t){
        .kind = LUME_DRAW_TEXT, .x = 16, .y = 14, .w = 128, .h = 48,
        .utf8 = "128 km/h", .font = &lume_font_20, .color = 0xFFFF,
        .text_mode = LUME_TEXT_CLIP, .text_align = LUME_TEXT_CENTER
    });
    lume_render_push(&list, (lume_draw_cmd_t){
        .kind = LUME_DRAW_TEXT, .x = 14, .y = 72, .w = 132, .h = 32,
        .utf8 = "UPTIME 04:59", .font = &lume_font_14, .color = 0xFFE0,
        .text_mode = LUME_TEXT_WRAP, .text_align = LUME_TEXT_LEFT
    });
    lume_render_push(&list, (lume_draw_cmd_t){
        .kind = LUME_DRAW_TEXT, .x = 20, .y = 114, .w = 120, .h = 28,
        .utf8 = "GAUGE TRACE", .font = &lume_font_14, .color = 0x07FF,
        .text_mode = LUME_TEXT_DOTS, .text_align = LUME_TEXT_RIGHT
    });
    lume_render_push(&list, (lume_draw_cmd_t){
        .kind = LUME_DRAW_IMAGE, .x = 110, .y = 52, .w = 32, .h = 32,
        .pixels = img, .src_w = 32, .src_h = 32
    });

    lume_render_execute(&list, fb_ref, W, H, W);

    /* Slice across 20-row boundaries (straddling every glyph and arc). */
    for (int32_t y = 0; y < H; y += 20) {
        lume_render_dirty_t clip = {0, y, W, y + 20, 1};
        lume_render_execute_clipped(&list, fb_sliced, W, H, W, &clip);
    }
    check("slice_raster_20row_bit_exact",
          memcmp(fb_ref, fb_sliced, sizeof(fb_ref)) == 0);

    /* Remainder-first slicing with odd slice height 14 + 20*n + sub-rect X bounds. */
    lume_raster_fill_span(fb_sliced, 0, W * H, bg);
    const int32_t xs[3] = {0, 54, W};
    for (int xi = 0; xi < 2; xi++) {
        slice_t sl[32];
        int n = plan_slices(xs[xi + 1] - xs[xi], 0, H, 1200, sl, 32);
        for (int k = 0; k < n; k++) {
            lume_render_dirty_t clip = {xs[xi], sl[k].y0, xs[xi + 1], sl[k].y1, 1};
            lume_render_execute_clipped(&list, fb_sliced, W, H, W, &clip);
        }
    }
    check("slice_raster_remainder_first_subrect_bit_exact",
          memcmp(fb_ref, fb_sliced, sizeof(fb_ref)) == 0);
}

static void test_remainder_first_partition(void)
{
    slice_t sl[32];
    /* speedometer steady 128x96 with 9600 px DMA buffer -> band_rows = 74, rem = 22 */
    int n = plan_slices(128, 176, 272, 9600, sl, 32);
    check("speedometer_12288_two_slices",
          n == 2 && sl[0].is_first == 1 && sl[1].is_first == 0 &&
          sl[0].y0 == 176 && sl[0].y1 == 198 &&
          sl[1].y0 == 198 && sl[1].y1 == 272 &&
          (sl[0].y1 - sl[0].y0) < (sl[1].y1 - sl[1].y0));

    /* invaders steady 480x96 -> 16 + 20 + 20 + 20 + 20 = 5 slices, rem first */
    n = plan_slices(480, 100, 196, 9600, sl, 32);
    int ok = (n == 5 && sl[0].y0 == 100 && sl[0].y1 == 116 && sl[0].is_first == 1 &&
              sl[4].y0 == 176 && sl[4].y1 == 196 && sl[4].is_first == 0);
    for (int i = 1; i < n; i++) {
        if (sl[i].y0 != sl[i - 1].y1 || sl[i].is_first != 0 ||
            ((sl[i].y1 - sl[i].y0) & 1) != 0) ok = 0;
    }
    check("invaders_46200_remainder_first_contiguous", ok);

    /* full screen 480x480 -> 24 exact 20-row slices */
    n = plan_slices(480, 0, 480, 9600, sl, 32);
    check("fullscreen_480_24_equal_slices",
          n == 24 && sl[0].y0 == 0 && sl[0].y1 == 20 && sl[0].is_first == 1 &&
          sl[23].y0 == 460 && sl[23].y1 == 480 && sl[23].is_first == 0);

    /* small band fits in single slice */
    n = plan_slices(400, 350, 374, 9600, sl, 32);
    check("small_band_single_slice",
          n == 1 && sl[0].y0 == 350 && sl[0].y1 == 374 && sl[0].is_first == 1);
}

static void test_overlap_math(void)
{
    uint32_t r, d, ov;
    /* Serial: CPU [0, 1000], DMA [1000, 2000] -> overlap = 0 */
    span_t c1[] = {{0, 1000}};
    span_t d1[] = {{1000, 2000}};
    calc_overlap(c1, 1, d1, 1, NULL, 0, &r, &d, &ov);
    check("overlap_serial_zero", r == 1000 && d == 1000 && ov == 0);

    /* Interleaved 3-slice ring queue: back-to-back queued DMAs clamp start to prev_e1 */
    span_t c2[] = {{0, 300}, {310, 610}, {620, 920}};
    span_t d2[] = {{300, 1200}, {610, 2100}, {920, 3000}};
    calc_overlap(c2, 3, d2, 3, NULL, 0, &r, &d, &ov);
    /* CPU = 900; DMA active = [300,1200]+[1200,2100]+[2100,3000] = 2700;
     * overlap = [310,610] (300) + [620,920] (300) = 600. */
    check("overlap_queued_ring_no_double_count",
          r == 900 && d == 2700 && ov == 600);

    /* Inter-frame overlap with previous frame's async tail DMA */
    span_t prev = {800, 1500};
    span_t c3[] = {{1000, 1600}};
    span_t d3[] = {{1600, 2200}};
    calc_overlap(c3, 1, d3, 1, &prev, 1000, &r, &d, &ov);
    /* Prev tail overlaps [1000, 1500] = 500 us; current frame DMA = 600 us */
    check("overlap_interframe_tail_dma",
          r == 600 && d == 600 && ov == 500);
}

int main(void)
{
    test_slice_raster_bit_exact();
    test_remainder_first_partition();
    test_overlap_math();
    printf("PIPELINE_SLICE_TESTS pass=%d fail=%d\n", g_pass, g_fail);
    return g_fail == 0 ? 0 : 1;
}
