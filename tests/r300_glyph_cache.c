#include "lume_render.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>
#include <time.h>

#define W 240
#define H 40
static uint16_t direct[W * H], cached[W * H];

static double bench(int enabled)
{
    lume_glyph_cache_enable(enabled);
    lume_draw_cmd_t cmd = {.kind=LUME_DRAW_TEXT,.x=0,.y=0,.w=W,.h=H,
        .color=0xffff,.font=&lume_font_14,
        .utf8="Lume 123 ABC 中 文 XYZ 9876",
        .text_mode=LUME_TEXT_CLIP,.text_align=LUME_TEXT_LEFT};
    clock_t start = clock();
    for (int i = 0; i < 2000; i++) {
        uint16_t *px = enabled ? cached : direct;
        memset(px, 0, sizeof direct);
        lume_render_draw_text(px, W, H, W, &cmd);
    }
    return (double)(clock() - start) * 1000.0 / CLOCKS_PER_SEC;
}

int main(void)
{
    double direct_ms = bench(0);
    double cached_ms = bench(1);
    assert(memcmp(direct, cached, sizeof direct) == 0);
    uint32_t hits = 0, misses = 0;
    lume_glyph_cache_stats(&hits, &misses);
    assert(hits > misses && misses > 0);
    printf("PASS glyph cache bit-exact; hits=%u misses=%u; direct=%.1f glyphs/ms cached=%.1f glyphs/ms\n",
           hits, misses, 2000.0 * 25.0 / direct_ms,
           2000.0 * 25.0 / cached_ms);
    return 0;
}
