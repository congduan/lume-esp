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

void lume_render_execute_clipped(lume_draw_list_t *list, uint16_t *pixels,
                                 int32_t width, int32_t height, uint32_t stride,
                                 const lume_render_dirty_t *clip)
{
    /* Header-only raster also defines these paths; keep strict host builds clean. */
    (void)lume_raster_line;
    (void)lume_raster_blit;
    list->dirty = (lume_render_dirty_t){0};
    if (!pixels || width <= 0 || height <= 0 || stride < (uint32_t)width) return;

    int32_t cx0 = 0, cy0 = 0, cx1 = width, cy1 = height;
    if (clip && clip->valid) {
        if (clip->x0 > cx0) cx0 = clip->x0;
        if (clip->y0 > cy0) cy0 = clip->y0;
        if (clip->x1 < cx1) cx1 = clip->x1;
        if (clip->y1 < cy1) cy1 = clip->y1;
        if (cx0 >= cx1 || cy0 >= cy1) return;
    }

    uint16_t *sub_px = pixels + (size_t)cy0 * stride + cx0;
    int32_t sub_w = cx1 - cx0;
    int32_t sub_h = cy1 - cy0;
    lume_raster_surf_t s = {.px = sub_px, .w = sub_w, .h = sub_h, .stride = stride};

    for (size_t i = 0; i < list->count; i++) {
        const lume_draw_cmd_t *c = &list->items[i];
        if (c->kind == LUME_DRAW_RECT && c->w > 0 && c->h > 0) {
            int64_t x1 = (int64_t)c->x + c->w, y1 = (int64_t)c->y + c->h;
            if (c->x >= cx1 || x1 <= cx0 || c->y >= cy1 || y1 <= cy0) continue;
            lume_raster_set_color(&s, c->color);
            lume_raster_fill_rect(&s, c->x - cx0, c->y - cy0, c->w, c->h);
            mark_dirty(&list->dirty, c->x > cx0 ? c->x : cx0, c->y > cy0 ? c->y : cy0,
                       x1 < cx1 ? x1 : cx1, y1 < cy1 ? y1 : cy1, width, height);
        } else if (c->kind == LUME_DRAW_ROUNDED_RECT && c->w > 0 && c->h > 0) {
            int64_t x1 = (int64_t)c->x + c->w, y1 = (int64_t)c->y + c->h;
            if (c->x >= cx1 || x1 <= cx0 || c->y >= cy1 || y1 <= cy0) continue;
            lume_raster_set_color(&s, c->color);
            lume_raster_fill_rounded_rect(&s, c->x - cx0, c->y - cy0, c->w, c->h, c->radius);
            mark_dirty(&list->dirty, c->x > cx0 ? c->x : cx0, c->y > cy0 ? c->y : cy0,
                       x1 < cx1 ? x1 : cx1, y1 < cy1 ? y1 : cy1, width, height);
        } else if (c->kind == LUME_DRAW_ARC && c->w > 0 && c->h > 0) {
            int64_t reach = (int64_t)c->w + c->h + 1;
            int64_t ax0 = (int64_t)c->x - reach, ay0 = (int64_t)c->y - reach;
            int64_t ax1 = (int64_t)c->x + reach + 1, ay1 = (int64_t)c->y + reach + 1;
            if (ax0 >= cx1 || ax1 <= cx0 || ay0 >= cy1 || ay1 <= cy0) continue;
            /* O(1) inner-hole cull: if every corner of the clip rect lies strictly
             * inside the arc's empty inner hole (r_in - 2), no body or round-cap
             * pixel can intersect the clip rect. */
            int32_t hw = (c->h - 1) >> 1;
            int32_t r_in = c->w - hw;
            if (r_in > 2) {
                int64_t dx0 = (int64_t)cx0 - c->x; if (dx0 < 0) dx0 = -dx0;
                int64_t dx1 = (int64_t)(cx1 - 1) - c->x; if (dx1 < 0) dx1 = -dx1;
                int64_t dy0 = (int64_t)cy0 - c->y; if (dy0 < 0) dy0 = -dy0;
                int64_t dy1 = (int64_t)(cy1 - 1) - c->y; if (dy1 < 0) dy1 = -dy1;
                int64_t mdx = dx0 > dx1 ? dx0 : dx1;
                int64_t mdy = dy0 > dy1 ? dy0 : dy1;
                int64_t hr = (int64_t)(r_in - 2);
                if (mdx * mdx + mdy * mdy < hr * hr) continue;
            }
            lume_raster_set_color(&s, c->color);
            lume_raster_arc(&s, c->x - cx0, c->y - cy0, c->w, c->from_deg, c->to_deg, c->h);
            mark_dirty(&list->dirty, ax0 > cx0 ? ax0 : cx0, ay0 > cy0 ? ay0 : cy0,
                       ax1 < cx1 ? ax1 : cx1, ay1 < cy1 ? ay1 : cy1, width, height);
        } else if (c->kind == LUME_DRAW_TEXT && c->utf8) {
            if (c->w > 0 && c->h > 0) {
                int64_t x1 = (int64_t)c->x + c->w, y1 = (int64_t)c->y + c->h;
                if (c->x >= cx1 || x1 <= cx0 || c->y >= cy1 || y1 <= cy0) continue;
            }
            lume_draw_cmd_t shifted = *c;
            shifted.x -= cx0;
            shifted.y -= cy0;
            lume_render_draw_text(sub_px, sub_w, sub_h, stride, &shifted);
            if (c->w > 0 && c->h > 0) {
                int64_t x1 = (int64_t)c->x + c->w, y1 = (int64_t)c->y + c->h;
                mark_dirty(&list->dirty, c->x > cx0 ? c->x : cx0, c->y > cy0 ? c->y : cy0,
                           x1 < cx1 ? x1 : cx1, y1 < cy1 ? y1 : cy1, width, height);
            }
        } else if (c->kind == LUME_DRAW_IMAGE && c->pixels) {
            int32_t iw = c->src_w > 0 ? c->src_w : c->w;
            int32_t ih = c->src_h > 0 ? c->src_h : c->h;
            if (iw <= 0 || ih <= 0) continue;
            int32_t rx = c->x - cx0;
            int32_t ry = c->y - cy0;
            int32_t sx0 = rx < 0 ? -rx : 0;
            int32_t sy0 = ry < 0 ? -ry : 0;
            int32_t dx0 = rx + sx0;
            int32_t dy0 = ry + sy0;
            int32_t cw = iw - sx0;
            int32_t ch = ih - sy0;
            if (dx0 + cw > sub_w) cw = sub_w - dx0;
            if (dy0 + ch > sub_h) ch = sub_h - dy0;
            if (cw > 0 && ch > 0) {
                for (int32_t row = 0; row < ch; row++) {
                    memcpy(sub_px + (size_t)(dy0 + row) * stride + dx0,
                           c->pixels + (size_t)(sy0 + row) * iw + sx0,
                           (size_t)cw * sizeof(uint16_t));
                }
                mark_dirty(&list->dirty, (int64_t)cx0 + dx0, (int64_t)cy0 + dy0,
                           (int64_t)cx0 + dx0 + cw, (int64_t)cy0 + dy0 + ch, width, height);
            }
        }
    }
}

void lume_render_execute(lume_draw_list_t *list, uint16_t *pixels,
                         int32_t width, int32_t height, uint32_t stride)
{
    lume_render_execute_clipped(list, pixels, width, height, stride, NULL);
}
