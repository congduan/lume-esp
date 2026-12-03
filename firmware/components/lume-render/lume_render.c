#include "lume_render.h"
#include "lume_raster.h"
#include <string.h>

void lume_render_draw_text(uint16_t *pixels, int32_t width, int32_t height,
                           uint32_t stride, const lume_draw_cmd_t *cmd);

void lume_render_init(lume_draw_list_t *list, lume_draw_cmd_t *storage, size_t capacity)
{
    list->items = storage; list->count = 0; list->capacity = capacity;
    list->dirty = (lume_render_dirty_t){0};
}

int lume_render_push(lume_draw_list_t *list, lume_draw_cmd_t cmd)
{
    if (list->count == list->capacity) return -1;
    list->items[list->count++] = cmd;
    return 0;
}

static void mark_dirty(lume_render_dirty_t *d, int64_t x0, int64_t y0,
                       int64_t x1, int64_t y1, int32_t w, int32_t h)
{
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 > w) x1 = w;
    if (y1 > h) y1 = h;
    if (x0 >= x1 || y0 >= y1) return;
    if (!d->valid) {
        *d = (lume_render_dirty_t){(int32_t)x0, (int32_t)y0,
                                    (int32_t)x1, (int32_t)y1, 1};
    } else {
        if (x0 < d->x0) d->x0 = (int32_t)x0;
        if (y0 < d->y0) d->y0 = (int32_t)y0;
        if (x1 > d->x1) d->x1 = (int32_t)x1;
        if (y1 > d->y1) d->y1 = (int32_t)y1;
    }
}

void lume_render_execute(lume_draw_list_t *list, uint16_t *pixels,
                         int32_t width, int32_t height, uint32_t stride)
{
    /* Header-only raster also defines these paths; keep strict host builds clean. */
    (void)lume_raster_line;
    (void)lume_raster_blit;
    list->dirty = (lume_render_dirty_t){0};
    if (!pixels || width <= 0 || height <= 0 || stride < (uint32_t)width) return;
    lume_raster_surf_t s = {.px = pixels, .w = width, .h = height, .stride = stride};
    for (size_t i = 0; i < list->count; i++) {
        const lume_draw_cmd_t *c = &list->items[i];
        lume_raster_set_color(&s, c->color);
        if (c->kind == LUME_DRAW_RECT && c->w > 0 && c->h > 0) {
            lume_raster_fill_rect(&s, c->x, c->y, c->w, c->h);
            mark_dirty(&list->dirty, c->x, c->y, (int64_t)c->x+c->w,
                       (int64_t)c->y+c->h, width, height);
        } else if (c->kind == LUME_DRAW_ROUNDED_RECT && c->w > 0 && c->h > 0) {
            lume_raster_fill_rounded_rect(&s, c->x, c->y, c->w, c->h, c->radius);
            mark_dirty(&list->dirty, c->x, c->y, (int64_t)c->x+c->w,
                       (int64_t)c->y+c->h, width, height);
        } else if (c->kind == LUME_DRAW_ARC && c->w > 0 && c->h > 0) {
            lume_raster_arc(&s, c->x, c->y, c->w, c->from_deg, c->to_deg, c->h);
            int64_t reach = (int64_t)c->w + c->h + 1;
            mark_dirty(&list->dirty, (int64_t)c->x-reach, (int64_t)c->y-reach,
                       (int64_t)c->x+reach+1, (int64_t)c->y+reach+1, width, height);
        } else if (c->kind == LUME_DRAW_TEXT && c->utf8) {
            lume_render_draw_text(pixels, width, height, stride, c);
            if (c->w > 0 && c->h > 0)
                mark_dirty(&list->dirty, c->x, c->y, (int64_t)c->x+c->w,
                           (int64_t)c->y+c->h, width, height);
        } else if (c->kind == LUME_DRAW_IMAGE && c->pixels) {
            int32_t iw = c->src_w > 0 ? c->src_w : c->w;
            int32_t ih = c->src_h > 0 ? c->src_h : c->h;
            int32_t sx0 = c->x < 0 ? -c->x : 0;
            int32_t sy0 = c->y < 0 ? -c->y : 0;
            int32_t dx0 = c->x + sx0;
            int32_t dy0 = c->y + sy0;
            int32_t cw = iw - sx0;
            int32_t ch = ih - sy0;
            if (dx0 + cw > width) cw = width - dx0;
            if (dy0 + ch > height) ch = height - dy0;
            if (cw > 0 && ch > 0) {
                for (int32_t row = 0; row < ch; row++) {
                    memcpy(pixels + (size_t)(dy0 + row) * stride + dx0,
                           c->pixels + (size_t)(sy0 + row) * iw + sx0,
                           (size_t)cw * sizeof(uint16_t));
                }
                mark_dirty(&list->dirty, dx0, dy0, (int64_t)dx0 + cw,
                           (int64_t)dy0 + ch, width, height);
            }
        }
    }
}
