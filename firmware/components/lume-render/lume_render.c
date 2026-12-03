#include "lume_render.h"
#include "lume_raster.h"
#include <string.h>

void lume_render_draw_text(uint16_t *pixels, int32_t width, int32_t height,
                           uint32_t stride, const lume_draw_cmd_t *cmd);

void lume_damage_reset(lume_damage_t *d)
{
    if (!d) return;
    d->count = 0;
}

void lume_damage_add(lume_damage_t *d, int32_t x0, int32_t y0,
                     int32_t x1, int32_t y1, int32_t max_w, int32_t max_h)
{
    if (!d) return;
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 > max_w) x1 = max_w;
    if (y1 > max_h) y1 = max_h;
    if (x0 >= x1 || y0 >= y1) return;

    int merged;
    do {
        merged = 0;
        for (int i = 0; i < d->count; i++) {
            lume_render_dirty_t *r = &d->rects[i];
            if (r->x0 <= x0 && r->y0 <= y0 && r->x1 >= x1 && r->y1 >= y1) {
                return; /* already contained */
            }
            if (x0 <= r->x0 && y0 <= r->y0 && x1 >= r->x1 && y1 >= r->y1) {
                d->rects[i] = d->rects[--d->count];
                i--;
                continue;
            }
            /* Merge touching/overlapping rects only when the bounding-box union
             * adds minimal empty corner waste (<= 256 px): coalesces moving
             * sprites (oldBall + ball) and collinear strips while keeping
             * L-shaped / diagonal needle-box overlaps separate so corners stay
             * inside the arc inner hole. */
            if (x0 <= r->x1 && x1 >= r->x0 && y0 <= r->y1 && y1 >= r->y0) {
                int32_t ux0 = x0 < r->x0 ? x0 : r->x0;
                int32_t uy0 = y0 < r->y0 ? y0 : r->y0;
                int32_t ux1 = x1 > r->x1 ? x1 : r->x1;
                int32_t uy1 = y1 > r->y1 ? y1 : r->y1;
                int32_t ix0 = x0 > r->x0 ? x0 : r->x0;
                int32_t iy0 = y0 > r->y0 ? y0 : r->y0;
                int32_t ix1 = x1 < r->x1 ? x1 : r->x1;
                int32_t iy1 = y1 < r->y1 ? y1 : r->y1;
                int64_t area_i = (ix1 > ix0 && iy1 > iy0)
                                 ? (int64_t)(ix1 - ix0) * (iy1 - iy0) : 0;
                int64_t area_a = (int64_t)(x1 - x0) * (y1 - y0);
                int64_t area_b = (int64_t)(r->x1 - r->x0) * (r->y1 - r->y0);
                int64_t area_u = (int64_t)(ux1 - ux0) * (uy1 - uy0);
                int64_t waste = area_u - (area_a + area_b - area_i);
                if (waste <= 256) {
                    x0 = ux0; y0 = uy0; x1 = ux1; y1 = uy1;
                    d->rects[i] = d->rects[--d->count];
                    merged = 1;
                    break;
                }
            }
        }
    } while (merged);

    if (d->count < LUME_DAMAGE_MAX_RECTS) {
        d->rects[d->count++] = (lume_render_dirty_t){x0, y0, x1, y1, 1};
    } else {
        /* Chromium-style overflow fallback: degrade to single bounding box. */
        int32_t bx0 = x0, by0 = y0, bx1 = x1, by1 = y1;
        for (int i = 0; i < d->count; i++) {
            const lume_render_dirty_t *r = &d->rects[i];
            if (r->x0 < bx0) bx0 = r->x0;
            if (r->y0 < by0) by0 = r->y0;
            if (r->x1 > bx1) bx1 = r->x1;
            if (r->y1 > by1) by1 = r->y1;
        }
        d->rects[0] = (lume_render_dirty_t){bx0, by0, bx1, by1, 1};
        d->count = 1;
    }
}

void lume_damage_union(lume_damage_t *dst, const lume_damage_t *src,
                       int32_t max_w, int32_t max_h)
{
    if (!dst || !src) return;
    for (int i = 0; i < src->count; i++) {
        const lume_render_dirty_t *r = &src->rects[i];
        if (r->valid) lume_damage_add(dst, r->x0, r->y0, r->x1, r->y1, max_w, max_h);
    }
}

void lume_damage_align2(lume_damage_t *d, int32_t max_w, int32_t max_h)
{
    if (!d || d->count <= 0) return;
    lume_damage_t out = {0};
    for (int i = 0; i < d->count; i++) {
        const lume_render_dirty_t *r = &d->rects[i];
        if (!r->valid) continue;
        int32_t x0 = r->x0 & ~1;
        int32_t y0 = r->y0 & ~1;
        int32_t x1 = (r->x1 + 1) & ~1;
        int32_t y1 = (r->y1 + 1) & ~1;
        if (x1 > max_w) x1 = max_w;
        if (y1 > max_h) y1 = max_h;
        lume_damage_add(&out, x0, y0, x1, y1, max_w, max_h);
    }
    *d = out;
}

int lume_damage_intersects(const lume_damage_t *d, int32_t x0, int32_t y0,
                           int32_t x1, int32_t y1)
{
    if (!d || d->count <= 0) return 0;
    for (int i = 0; i < d->count; i++) {
        const lume_render_dirty_t *r = &d->rects[i];
        if (r->valid && x0 < r->x1 && x1 > r->x0 && y0 < r->y1 && y1 > r->y0)
            return 1;
    }
    return 0;
}

lume_render_dirty_t lume_damage_bounds(const lume_damage_t *d)
{
    lume_render_dirty_t b = {0};
    if (!d) return b;
    for (int i = 0; i < d->count; i++) {
        const lume_render_dirty_t *r = &d->rects[i];
        if (!r->valid) continue;
        if (!b.valid) {
            b = *r;
        } else {
            if (r->x0 < b.x0) b.x0 = r->x0;
            if (r->y0 < b.y0) b.y0 = r->y0;
            if (r->x1 > b.x1) b.x1 = r->x1;
            if (r->y1 > b.y1) b.y1 = r->y1;
        }
    }
    return b;
}

void lume_render_init(lume_draw_list_t *list, lume_draw_cmd_t *storage, size_t capacity)
{
    list->items = storage; list->count = 0; list->capacity = capacity;
    list->dirty = (lume_render_dirty_t){0};
    list->damage.count = 0;
}

int lume_render_push(lume_draw_list_t *list, lume_draw_cmd_t cmd)
{
    if (list->count == list->capacity) return -1;
    list->items[list->count++] = cmd;
    return 0;
}

static void mark_dirty(lume_draw_list_t *list, int64_t x0, int64_t y0,
                       int64_t x1, int64_t y1, int32_t w, int32_t h)
{
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 > w) x1 = w;
    if (y1 > h) y1 = h;
    if (x0 >= x1 || y0 >= y1) return;
    lume_render_dirty_t *d = &list->dirty;
    if (!d->valid) {
        *d = (lume_render_dirty_t){(int32_t)x0, (int32_t)y0,
                                    (int32_t)x1, (int32_t)y1, 1};
    } else {
        if (x0 < d->x0) d->x0 = (int32_t)x0;
        if (y0 < d->y0) d->y0 = (int32_t)y0;
        if (x1 > d->x1) d->x1 = (int32_t)x1;
        if (y1 > d->y1) d->y1 = (int32_t)y1;
    }
    lume_damage_add(&list->damage, (int32_t)x0, (int32_t)y0,
                    (int32_t)x1, (int32_t)y1, w, h);
}

/* Exact tight bounding box of a LUME_DRAW_ARC command (half-open [ax0, ax1) x [ay0, ay1)),
 * matching lume_raster_arc()'s angular-extreme bounds pixel-for-pixel. */
static void arc_tight_bbox(const lume_draw_cmd_t *c,
                           int64_t *ax0, int64_t *ay0, int64_t *ax1, int64_t *ay1)
{
    int32_t r = c->w, width = c->h;
    int32_t hw = (width - 1) >> 1;
    int32_t r_out = r + hw;
    int32_t raw = c->to_deg - c->from_deg;
    if (raw >= 360 || raw <= -360) {
        int64_t reach = (int64_t)r_out + 2;
        *ax0 = (int64_t)c->x - reach;
        *ay0 = (int64_t)c->y - reach;
        *ax1 = (int64_t)c->x + reach + 1;
        *ay1 = (int64_t)c->y + reach + 1;
        return;
    }
    int32_t dot = (raw == 0);
    int32_t sweep = raw; if (sweep < 0) sweep += 360;
    int32_t a = c->from_deg % 360; if (a < 0) a += 360;
    int32_t ca, sa, cb, sb;
    lume_arc_sincos(a, &ca, &sa);
    lume_arc_sincos(a + sweep, &cb, &sb);
    int32_t pad = hw + 2;
    if (dot) {
        int32_t r8 = r << 8;
        int32_t eax = (int32_t)(((int64_t)r8 * ca) >> LUME_ARC_TRIG_SHIFT);
        int32_t eay = (int32_t)(((int64_t)r8 * sa) >> LUME_ARC_TRIG_SHIFT);
        *ax0 = (int64_t)c->x + (eax >> 8) - pad;
        *ax1 = (int64_t)c->x + (eax >> 8) + pad + 1;
        *ay0 = (int64_t)c->y + (eay >> 8) - pad;
        *ay1 = (int64_t)c->y + (eay >> 8) + pad + 1;
        return;
    }
    int32_t r_in = r - hw;
    int32_t r_in_m1 = r_in > 1 ? r_in - 1 : 0;
    int32_t R_out = r_out + 1;
    int32_t cmax = ca > cb ? ca : cb, cmin = ca < cb ? ca : cb;
    int32_t smax = sa > sb ? sa : sb, smin = sa < sb ? sa : sb;
    if (lume_arc_has_angle(0,   a, sweep)) cmax = LUME_ARC_TRIG_ONE;
    if (lume_arc_has_angle(180, a, sweep)) cmin = -LUME_ARC_TRIG_ONE;
    if (lume_arc_has_angle(90,  a, sweep)) smax = LUME_ARC_TRIG_ONE;
    if (lume_arc_has_angle(270, a, sweep)) smin = -LUME_ARC_TRIG_ONE;
    *ax0 = (int64_t)c->x + (((int64_t)(cmin < 0 ? R_out : r_in_m1) * cmin) >> LUME_ARC_TRIG_SHIFT) - pad;
    *ax1 = (int64_t)c->x + (((int64_t)(cmax > 0 ? R_out : r_in_m1) * cmax) >> LUME_ARC_TRIG_SHIFT) + pad + 1;
    *ay0 = (int64_t)c->y + (((int64_t)(smin < 0 ? R_out : r_in_m1) * smin) >> LUME_ARC_TRIG_SHIFT) - pad;
    *ay1 = (int64_t)c->y + (((int64_t)(smax > 0 ? R_out : r_in_m1) * smax) >> LUME_ARC_TRIG_SHIFT) + pad + 1;
}

static void execute_one_clip(lume_draw_list_t *list, uint16_t *pixels,
                             int32_t width, int32_t height, uint32_t stride,
                             int32_t cx0, int32_t cy0, int32_t cx1, int32_t cy1)
{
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
            mark_dirty(list, c->x > cx0 ? c->x : cx0, c->y > cy0 ? c->y : cy0,
                       x1 < cx1 ? x1 : cx1, y1 < cy1 ? y1 : cy1, width, height);
        } else if (c->kind == LUME_DRAW_ROUNDED_RECT && c->w > 0 && c->h > 0) {
            int64_t x1 = (int64_t)c->x + c->w, y1 = (int64_t)c->y + c->h;
            if (c->x >= cx1 || x1 <= cx0 || c->y >= cy1 || y1 <= cy0) continue;
            lume_raster_set_color(&s, c->color);
            lume_raster_fill_rounded_rect(&s, c->x - cx0, c->y - cy0, c->w, c->h, c->radius);
            mark_dirty(list, c->x > cx0 ? c->x : cx0, c->y > cy0 ? c->y : cy0,
                       x1 < cx1 ? x1 : cx1, y1 < cy1 ? y1 : cy1, width, height);
        } else if (c->kind == LUME_DRAW_ARC && c->w > 0 && c->h > 0) {
            int64_t ax0, ay0, ax1, ay1;
            arc_tight_bbox(c, &ax0, &ay0, &ax1, &ay1);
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
            mark_dirty(list, ax0 > cx0 ? ax0 : cx0, ay0 > cy0 ? ay0 : cy0,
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
                mark_dirty(list, c->x > cx0 ? c->x : cx0, c->y > cy0 ? c->y : cy0,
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
                mark_dirty(list, (int64_t)cx0 + dx0, (int64_t)cy0 + dy0,
                           (int64_t)cx0 + dx0 + cw, (int64_t)cy0 + dy0 + ch, width, height);
            }
        }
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
    list->damage.count = 0;
    if (!pixels || width <= 0 || height <= 0 || stride < (uint32_t)width) return;

    int32_t cx0 = 0, cy0 = 0, cx1 = width, cy1 = height;
    if (clip && clip->valid) {
        if (clip->x0 > cx0) cx0 = clip->x0;
        if (clip->y0 > cy0) cy0 = clip->y0;
        if (clip->x1 < cx1) cx1 = clip->x1;
        if (clip->y1 < cy1) cy1 = clip->y1;
        if (cx0 >= cx1 || cy0 >= cy1) return;
    }
    execute_one_clip(list, pixels, width, height, stride, cx0, cy0, cx1, cy1);
}

void lume_render_execute_damage(lume_draw_list_t *list, uint16_t *pixels,
                                int32_t width, int32_t height, uint32_t stride,
                                const lume_damage_t *damage)
{
    (void)lume_raster_line;
    (void)lume_raster_blit;
    list->dirty = (lume_render_dirty_t){0};
    list->damage.count = 0;
    if (!pixels || width <= 0 || height <= 0 || stride < (uint32_t)width) return;
    if (!damage) {
        execute_one_clip(list, pixels, width, height, stride, 0, 0, width, height);
        return;
    }
    for (int i = 0; i < damage->count; i++) {
        const lume_render_dirty_t *r = &damage->rects[i];
        if (!r->valid) continue;
        int32_t cx0 = r->x0 < 0 ? 0 : r->x0;
        int32_t cy0 = r->y0 < 0 ? 0 : r->y0;
        int32_t cx1 = r->x1 > width ? width : r->x1;
        int32_t cy1 = r->y1 > height ? height : r->y1;
        if (cx0 >= cx1 || cy0 >= cy1) continue;
        execute_one_clip(list, pixels, width, height, stride, cx0, cy0, cx1, cy1);
    }
}

void lume_render_execute(lume_draw_list_t *list, uint16_t *pixels,
                         int32_t width, int32_t height, uint32_t stride)
{
    lume_render_execute_clipped(list, pixels, width, height, stride, NULL);
}

/* ---------------- r291: RGB565 alpha/256 blend + crossfade FSM ---------------- */

static inline uint16_t blend_bswap16(uint16_t v)
{
    return (uint16_t)((v << 8) | (v >> 8));
}

static inline void copy_swap_words(uint16_t *dst, const uint16_t *src, size_t count)
{
    size_t i = 0;
    if ((((uintptr_t)dst | (uintptr_t)src) & 3u) == 0) {
        uint32_t *d32 = (uint32_t *)dst;
        const uint32_t *s32 = (const uint32_t *)src;
        size_t pairs = count >> 1;
        for (size_t p = 0; p < pairs; p++) {
            uint32_t v = s32[p];
            d32[p] = ((v & 0x00FF00FFu) << 8) | ((v >> 8) & 0x00FF00FFu);
        }
        i = pairs << 1;
    }
    for (; i < count; i++) dst[i] = blend_bswap16(src[i]);
}

/* Bit-exact match to lume_raster_blend():
 *   out_c = (src_c * a + dst_c * (256 - a) + 128) >> 8
 * R (5-bit) and B (5-bit) are packed at bits [20:16] and [4:0] (11-bit gap)
 * so both channels multiply and round without carry interference in 32 bits. */
static inline uint16_t blend_rgb565_px(uint16_t src, uint16_t dst, uint32_t a)
{
    if (src == dst) return dst;
    uint32_t ia = 256u - a;
    uint32_t s_rb = ((uint32_t)(src & 0xF800u) << 5) | (src & 0x001Fu);
    uint32_t d_rb = ((uint32_t)(dst & 0xF800u) << 5) | (dst & 0x001Fu);
    uint32_t rb = s_rb * a + d_rb * ia + 0x00800080u;
    uint32_t g = ((uint32_t)(src & 0x07E0u) * a +
                  (uint32_t)(dst & 0x07E0u) * ia + (128u << 5)) >> 8;
    return (uint16_t)(((rb >> 13) & 0xF800u) | (g & 0x07E0u) | ((rb >> 8) & 0x001Fu));
}

/* Specialised black overlay (src == 0x0000): out_c = (dst_c * ia + 128) >> 8. */
static inline uint16_t blend_rgb565_black_px(uint16_t dst, uint32_t ia)
{
    if (dst == 0u) return 0u;
    uint32_t d_rb = ((uint32_t)(dst & 0xF800u) << 5) | (dst & 0x001Fu);
    uint32_t rb = d_rb * ia + 0x00800080u;
    uint32_t g = ((uint32_t)(dst & 0x07E0u) * ia + (128u << 5)) >> 8;
    return (uint16_t)(((rb >> 13) & 0xF800u) | (g & 0x07E0u) | ((rb >> 8) & 0x001Fu));
}

static __attribute__((noinline)) uint32_t blend_pair_slow(
    uint32_t bv, uint32_t sv, uint32_t a)
{
    if (bv == sv) return bv;
    uint16_t p0 = blend_rgb565_px((uint16_t)sv, (uint16_t)bv, a);
    uint16_t p1 = blend_rgb565_px((uint16_t)(sv >> 16), (uint16_t)(bv >> 16), a);
    return ((uint32_t)p1 << 16) | p0;
}

static __attribute__((noinline)) uint32_t blend_black_pair_slow(
    uint32_t bv, uint32_t ia)
{
    uint16_t p0 = blend_rgb565_black_px((uint16_t)bv, ia);
    uint16_t p1 = blend_rgb565_black_px((uint16_t)(bv >> 16), ia);
    return ((uint32_t)p1 << 16) | p0;
}

static __attribute__((noinline)) uint32_t blend_swap_pair_slow(
    uint32_t bv, uint32_t sv, uint32_t a)
{
    if (bv == sv) {
        return ((bv & 0x00FF00FFu) << 8) | ((bv >> 8) & 0x00FF00FFu);
    }
    uint16_t p0 = blend_rgb565_px((uint16_t)sv, (uint16_t)bv, a);
    uint16_t p1 = blend_rgb565_px((uint16_t)(sv >> 16), (uint16_t)(bv >> 16), a);
    return ((uint32_t)blend_bswap16(p1) << 16) | blend_bswap16(p0);
}

static __attribute__((noinline)) uint32_t blend_swap_black_pair_slow(
    uint32_t bv, uint32_t ia)
{
    uint16_t p0 = blend_rgb565_black_px((uint16_t)bv, ia);
    uint16_t p1 = blend_rgb565_black_px((uint16_t)(bv >> 16), ia);
    return ((uint32_t)blend_bswap16(p1) << 16) | blend_bswap16(p0);
}

void lume_render_blend_rgb565(uint16_t *dst, const uint16_t *base,
                              const uint16_t *overlay, size_t count,
                              int32_t alpha)
{
    if (!dst || !base || count == 0) return;
    if (alpha <= 0) {
        if (dst != base) memcpy(dst, base, count * sizeof(uint16_t));
        return;
    }
    if (alpha >= 256) {
        if (overlay) {
            if (dst != overlay) memcpy(dst, overlay, count * sizeof(uint16_t));
        } else {
            memset(dst, 0, count * sizeof(uint16_t));
        }
        return;
    }
    uint32_t a = (uint32_t)alpha;
    size_t i = 0;
    if (!overlay) {
        uint32_t ia = 256u - a;
        if ((((uintptr_t)dst | (uintptr_t)base) & 3u) == 0 && count >= 2) {
            uint32_t *d32 = (uint32_t *)dst;
            const uint32_t *b32 = (const uint32_t *)base;
            size_t pairs = count >> 1;
            uint32_t prev_bv = 0u, prev_out = 0u;
            for (size_t p = 0; p < pairs; p++) {
                uint32_t bv = b32[p];
                if (bv != prev_bv) {
                    prev_bv = bv;
                    prev_out = blend_black_pair_slow(bv, ia);
                }
                d32[p] = prev_out;
            }
            i = pairs << 1;
        }
        for (; i < count; i++) dst[i] = blend_rgb565_black_px(base[i], ia);
        return;
    }
    if ((((uintptr_t)dst | (uintptr_t)base | (uintptr_t)overlay) & 3u) == 0 && count >= 2) {
        uint32_t *d32 = (uint32_t *)dst;
        const uint32_t *b32 = (const uint32_t *)base;
        const uint32_t *s32 = (const uint32_t *)overlay;
        size_t pairs = count >> 1;
        uint32_t prev_bv = ~b32[0], prev_sv = s32[0], prev_out = 0u;
        for (size_t p = 0; p < pairs; p++) {
            uint32_t bv = b32[p];
            uint32_t sv = s32[p];
            if (bv != prev_bv || sv != prev_sv) {
                prev_bv = bv;
                prev_sv = sv;
                prev_out = blend_pair_slow(bv, sv, a);
            }
            d32[p] = prev_out;
        }
        i = pairs << 1;
    }
    for (; i < count; i++) dst[i] = blend_rgb565_px(overlay[i], base[i], a);
}

void lume_render_blend_swap_rgb565(uint16_t *dst_swapped, const uint16_t *base,
                                   const uint16_t *overlay, size_t count,
                                   int32_t alpha)
{
    if (!dst_swapped || !base || count == 0) return;
    if (alpha <= 0) {
        copy_swap_words(dst_swapped, base, count);
        return;
    }
    if (alpha >= 256) {
        if (overlay) copy_swap_words(dst_swapped, overlay, count);
        else memset(dst_swapped, 0, count * sizeof(uint16_t));
        return;
    }
    uint32_t a = (uint32_t)alpha;
    size_t i = 0;
    if (!overlay) {
        uint32_t ia = 256u - a;
        if ((((uintptr_t)dst_swapped | (uintptr_t)base) & 3u) == 0 && count >= 2) {
            uint32_t *o32 = (uint32_t *)dst_swapped;
            const uint32_t *b32 = (const uint32_t *)base;
            size_t pairs = count >> 1;
            uint32_t prev_bv = 0u, prev_out = 0u;
            for (size_t p = 0; p < pairs; p++) {
                uint32_t bv = b32[p];
                if (bv != prev_bv) {
                    prev_bv = bv;
                    prev_out = blend_swap_black_pair_slow(bv, ia);
                }
                o32[p] = prev_out;
            }
            i = pairs << 1;
        }
        for (; i < count; i++) {
            dst_swapped[i] = blend_bswap16(blend_rgb565_black_px(base[i], ia));
        }
        return;
    }
    if ((((uintptr_t)dst_swapped | (uintptr_t)base | (uintptr_t)overlay) & 3u) == 0 && count >= 2) {
        uint32_t *o32 = (uint32_t *)dst_swapped;
        const uint32_t *b32 = (const uint32_t *)base;
        const uint32_t *s32 = (const uint32_t *)overlay;
        size_t pairs = count >> 1;
        uint32_t prev_bv = ~b32[0], prev_sv = s32[0], prev_out = 0u;
        for (size_t p = 0; p < pairs; p++) {
            uint32_t bv = b32[p];
            uint32_t sv = s32[p];
            if (bv != prev_bv || sv != prev_sv) {
                prev_bv = bv;
                prev_sv = sv;
                prev_out = blend_swap_pair_slow(bv, sv, a);
            }
            o32[p] = prev_out;
        }
        i = pairs << 1;
    }
    for (; i < count; i++) {
        dst_swapped[i] = blend_bswap16(blend_rgb565_px(overlay[i], base[i], a));
    }
}

void lume_trans_init(lume_transition_t *t, int32_t duration_ms, int32_t fallback_ms)
{
    if (!t) return;
    memset(t, 0, sizeof(*t));
    t->duration_us = duration_ms > 0 ? (int64_t)duration_ms * 1000LL : 0;
    t->fallback_dur_us = fallback_ms > 0 ? (int64_t)fallback_ms * 1000LL : 500000LL;
}

int lume_trans_on_cover(lume_transition_t *t, int64_t now_us, int has_snapshot)
{
    if (!t) return 1;
    if (has_snapshot) {
        t->state = LUME_TRANS_HOLD_SNAP;
        t->has_snapshot = 1;
        t->alpha = 256;
        t->from_alpha = 256;
        t->start_us = now_us;
        t->fallback_us = now_us + t->fallback_dur_us;
        t->frames = 0;
        return 1;
    }
    if (t->state == LUME_TRANS_HOLD_SNAP || t->state == LUME_TRANS_HOLD_BLACK) {
        t->state = LUME_TRANS_HOLD_BLACK;
        t->has_snapshot = 0;
        t->alpha = 256;
        t->fallback_us = now_us + t->fallback_dur_us;
        return 1;
    }
    int32_t cur = (t->state == LUME_TRANS_IDLE) ? 0 : t->alpha;
    if (cur < 0) cur = 0;
    if (cur > 256) cur = 256;
    t->has_snapshot = 0;
    if (cur >= 256 || t->duration_us <= 0) {
        t->state = LUME_TRANS_HOLD_BLACK;
        t->alpha = 256;
        t->fallback_us = now_us + t->fallback_dur_us;
        return 1;
    }
    t->state = LUME_TRANS_COVER_BLACK;
    t->from_alpha = cur;
    t->alpha = cur;
    t->start_us = now_us;
    t->frames = 0;
    return 0;
}

int lume_trans_on_firstframe(lume_transition_t *t, int64_t now_us)
{
    if (!t || t->state == LUME_TRANS_IDLE) return 0;
    t->from_alpha = t->alpha > 0 ? t->alpha : 256;
    t->state = LUME_TRANS_REVEAL;
    t->start_us = now_us;
    t->frames = 0;
    return 1;
}

lume_trans_step_t lume_trans_step(lume_transition_t *t, int64_t now_us,
                                  int *out_fallback_fired)
{
    if (out_fallback_fired) *out_fallback_fired = 0;
    if (!t || t->state == LUME_TRANS_IDLE) return LUME_TRANS_STEP_NONE;
    if (t->state == LUME_TRANS_HOLD_SNAP || t->state == LUME_TRANS_HOLD_BLACK) {
        if (now_us < t->fallback_us) return LUME_TRANS_STEP_HOLD_WAIT;
        if (out_fallback_fired) *out_fallback_fired = 1;
        lume_trans_on_firstframe(t, now_us);
    }
    if (t->state == LUME_TRANS_COVER_BLACK) {
        int64_t elapsed = now_us - t->start_us;
        if (elapsed < 0) elapsed = 0;
        if (t->duration_us <= 0 || elapsed >= t->duration_us) {
            t->alpha = 256;
            t->state = LUME_TRANS_HOLD_BLACK;
            t->fallback_us = now_us + t->fallback_dur_us;
            return LUME_TRANS_STEP_COVER_DONE;
        }
        int32_t a = t->from_alpha +
                    (int32_t)(((int64_t)(256 - t->from_alpha) * elapsed) / t->duration_us);
        if (a < 0) a = 0;
        if (a > 255) a = 255;
        t->alpha = a;
        t->frames++;
        return LUME_TRANS_STEP_BLEND_FRAME;
    }
    if (t->state == LUME_TRANS_REVEAL) {
        int64_t elapsed = now_us - t->start_us;
        if (elapsed < 0) elapsed = 0;
        if (t->duration_us <= 0 || elapsed >= t->duration_us) {
            t->alpha = 0;
            t->state = LUME_TRANS_IDLE;
            return LUME_TRANS_STEP_REVEAL_DONE;
        }
        int32_t a = t->from_alpha -
                    (int32_t)(((int64_t)t->from_alpha * elapsed) / t->duration_us);
        if (a <= 0) {
            t->alpha = 0;
            t->state = LUME_TRANS_IDLE;
            return LUME_TRANS_STEP_REVEAL_DONE;
        }
        if (a > 255) a = 255;
        t->alpha = a;
        t->frames++;
        return LUME_TRANS_STEP_BLEND_FRAME;
    }
    return LUME_TRANS_STEP_NONE;
}
