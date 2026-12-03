/* ON renderer opacity: default opaque, half coverage, transparent, occlusion. */
#include "lume_render.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

int main(void)
{
    lume_draw_cmd_t cmds[3] = {0};
    lume_draw_list_t list;
    uint16_t pixels[16];
    lume_render_init(&list, cmds, 3);
    lume_draw_cmd_t red = {.kind = LUME_DRAW_RECT, .x = 0, .y = 0,
                           .w = 4, .h = 4, .color = 0xf800};
    assert(lume_render_push(&list, red) == 0);
    memset(pixels, 0, sizeof pixels);
    lume_render_execute_clipped(&list, pixels, 4, 4, 4, NULL);
    for (int i = 0; i < 16; i++) assert(pixels[i] == 0xf800);
    red.opacity = 129; /* Q8 half alpha + 1 */
    list.count = 0;
    assert(lume_render_push(&list, red) == 0);
    memset(pixels, 0, sizeof pixels);
    lume_render_execute_clipped(&list, pixels, 4, 4, 4, NULL);
    for (int i = 0; i < 16; i++) assert(pixels[i] == 0x8000);
    assert(!lume_render_list_covers_opaque(&list,
           &(lume_render_dirty_t){.x0=0,.y0=0,.x1=4,.y1=4,.valid=1}));
    red.opacity = 1; /* fully transparent */
    list.count = 0;
    assert(lume_render_push(&list, red) == 0);
    memset(pixels, 0, sizeof pixels);
    lume_render_execute_clipped(&list, pixels, 4, 4, 4, NULL);
    for (int i = 0; i < 16; i++) assert(pixels[i] == 0);
    puts("PASS r300 opacity raster: opaque, half, zero, occlusion");
    return 0;
}
