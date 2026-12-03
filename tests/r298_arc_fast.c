/* r298 host harness: Task 2 bit-exact scanline span-skipping Arc rasteriser.
 *
 * Exhaustively verifies lume_render_arc_fast() (invoked via lume_render_execute
 * on LUME_DRAW_ARC) is 100.0000% bit-identical to the reference lume_raster_arc()
 * in lume_raster.h across full circles, partial arcs, reflex sweeps (>180 deg),
 * acute sweeps (<180 deg), dots, wide discs, negative coords, 20-row DMA slices,
 * and speedometer's exact 3x320px bands, then benchmarks speedup.
 */
#include "lume_render.h"
#include "lume_raster.h"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

static uint16_t s_ref[480 * 480];
static uint16_t s_got[480 * 480];

static void verify_one(int32_t w, int32_t h, int32_t cx, int32_t cy,
                       int32_t r, int32_t from_deg, int32_t to_deg,
                       int32_t width, uint16_t color, int sliced)
{
    for (int32_t i = 0; i < w * h; i++) {
        s_ref[i] = (uint16_t)(0x0841u ^ ((uint16_t)i * 17u));
    }
    memcpy(s_got, s_ref, (size_t)w * (size_t)h * sizeof(uint16_t));

    /* Reference: original lume_raster_arc() */
    lume_raster_surf_t rs = {.px = s_ref, .w = w, .h = h, .stride = (uint32_t)w};
    lume_raster_set_color(&rs, color);
    lume_raster_arc(&rs, cx, cy, r, from_deg, to_deg, width);

    /* Fast path: lume_render_execute / 20-row clipped slices */
    lume_draw_cmd_t cmd = {
        .kind = LUME_DRAW_ARC, .x = cx, .y = cy, .w = r, .h = width,
        .from_deg = from_deg, .to_deg = to_deg, .color = color
    };
    lume_draw_list_t list;
    lume_render_init(&list, &cmd, 1);
    list.count = 1;
    if (!sliced) {
        lume_render_execute(&list, s_got, w, h, (uint32_t)w);
    } else {
        for (int32_t y = 0; y < h; y += 20) {
            int32_t y1 = y + 20 < h ? y + 20 : h;
            lume_render_dirty_t clip = {0, y, w, y1, 1};
            lume_render_execute_clipped(&list, s_got, w, h, (uint32_t)w, &clip);
        }
    }

    if (memcmp(s_ref, s_got, (size_t)w * (size_t)h * sizeof(uint16_t)) != 0) {
        for (int32_t y = 0; y < h; y++) {
            for (int32_t x = 0; x < w; x++) {
                uint16_t a = s_ref[(size_t)y * w + x];
                uint16_t b = s_got[(size_t)y * w + x];
                if (a != b) {
                    fprintf(stderr,
                            "FAIL mismatch at (%d,%d) ref=0x%04x got=0x%04x "
                            "(cx=%d cy=%d r=%d %d..%d w=%d sliced=%d)\n",
                            (int)x, (int)y, a, b, (int)cx, (int)cy,
                            (int)r, (int)from_deg, (int)to_deg, (int)width, sliced);
                    exit(1);
                }
            }
        }
    }
}

int main(void)
{
    (void)lume_raster_line; (void)lume_raster_blit;
    (void)lume_raster_fill_rounded_rect;

    /* 1. Speedometer exact 3x320px bands (track + value) full and 20-row sliced */
    const int32_t sp_from[3] = {135, 260, 343};
    const int32_t sp_to[3]   = {260, 343, 45};
    const uint16_t sp_col[3] = {0x5718u, 0xFE2Cu, 0xFB2Fu};
    for (int i = 0; i < 3; i++) {
        verify_one(480, 480, 240, 242, 158, sp_from[i], sp_to[i], 5, sp_col[i], 0);
        verify_one(480, 480, 240, 242, 158, sp_from[i], sp_to[i], 5, sp_col[i], 1);
    }
    puts("PASS speedometer 3x320px arcs bit-exact (full + 20-row sliced)");

    /* 2. Full circles, dots, wide discs, negative centres, edge sweeps */
    const int32_t radii[] = {1, 2, 5, 16, 45, 100, 158};
    const int32_t widths[] = {1, 2, 3, 5, 8, 16};
    const int32_t angles[][2] = {
        {0, 360}, {270, 630}, {0, 0}, {135, 135},
        {0, 90}, {90, 180}, {180, 270}, {270, 360},
        {135, 45}, {350, 10}, {10, 350}, {-45, 225},
        {45, 46}, {180, 181}, {270, 450}, {30, 300}
    };
    int cases = 0;
    for (size_t ri = 0; ri < sizeof(radii) / sizeof(radii[0]); ri++) {
        for (size_t wi = 0; wi < sizeof(widths) / sizeof(widths[0]); wi++) {
            for (size_t ai = 0; ai < sizeof(angles) / sizeof(angles[0]); ai++) {
                int32_t w = 240, h = 240;
                int32_t cx = (cases % 3 == 0) ? 120 : ((cases % 3 == 1) ? 10 : 230);
                int32_t cy = (cases % 4 == 0) ? 120 : ((cases % 4 == 1) ? -5 : 235);
                verify_one(w, h, cx, cy, radii[ri], angles[ai][0], angles[ai][1],
                           widths[wi], 0x3693u, cases & 1);
                cases++;
            }
        }
    }
    printf("PASS %d exhaustive arc/ring/slice bit-exact cases (0 diffs)\n", cases);

    /* 3. Host microbenchmark: 6x 320px speedometer Arcs (reference vs fast) */
    lume_draw_cmd_t cmds[6];
    lume_draw_list_t list;
    lume_render_init(&list, cmds, 6);
    for (int i = 0; i < 3; i++) {
        lume_render_push(&list, (lume_draw_cmd_t){
            .kind = LUME_DRAW_ARC, .x = 240, .y = 242, .w = 158, .h = 5,
            .from_deg = sp_from[i], .to_deg = sp_to[i], .color = 0x0883u
        });
        lume_render_push(&list, (lume_draw_cmd_t){
            .kind = LUME_DRAW_ARC, .x = 240, .y = 242, .w = 158, .h = 5,
            .from_deg = sp_from[i], .to_deg = sp_to[i], .color = sp_col[i]
        });
    }
    memset(s_ref, 0x08, sizeof(s_ref));
    memset(s_got, 0x08, sizeof(s_got));
    lume_raster_surf_t rs = {.px = s_ref, .w = 480, .h = 480, .stride = 480};

    const int N = 50;
    clock_t t0 = clock();
    for (int n = 0; n < N; n++) {
        for (int i = 0; i < 6; i++) {
            lume_raster_set_color(&rs, cmds[i].color);
            lume_raster_arc(&rs, cmds[i].x, cmds[i].y, cmds[i].w,
                            cmds[i].from_deg, cmds[i].to_deg, cmds[i].h);
        }
    }
    double ref_ms = 1000.0 * (clock() - t0) / CLOCKS_PER_SEC / N;

    clock_t t1 = clock();
    for (int n = 0; n < N; n++) {
        lume_render_execute(&list, s_got, 480, 480, 480);
    }
    double fast_ms = 1000.0 * (clock() - t1) / CLOCKS_PER_SEC / N;

    assert(memcmp(s_ref, s_got, sizeof(s_ref)) == 0);
    printf("BENCH host 6x320px speedometer arcs: ref=%.3f ms -> fast=%.3f ms (%.2fx faster, %.1f%%, bit-exact)\n",
           ref_ms, fast_ms, fast_ms > 0 ? ref_ms / fast_ms : 0.0,
           ref_ms > 0 ? -100.0 * (ref_ms - fast_ms) / ref_ms : 0.0);
    puts("ALL R298 ARC FAST HOST TESTS PASSED");
    return 0;
}
