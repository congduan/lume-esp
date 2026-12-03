#ifndef LUME_RENDER_H
#define LUME_RENDER_H
#include <stdint.h>
#include <stddef.h>
#include "lume_render_font.h"

typedef enum { LUME_DRAW_RECT, LUME_DRAW_ROUNDED_RECT, LUME_DRAW_ARC, LUME_DRAW_TEXT,
               LUME_DRAW_IMAGE } lume_draw_kind_t; /* K5: retained RGB565 blit */
typedef enum { LUME_TEXT_WRAP, LUME_TEXT_CLIP, LUME_TEXT_DOTS } lume_text_mode_t;
typedef enum { LUME_TEXT_LEFT, LUME_TEXT_CENTER, LUME_TEXT_RIGHT } lume_text_align_t;
typedef struct {
    lume_draw_kind_t kind;
    int32_t x, y, w, h; /* rect bounds; arc: x/y=center, w=radius, h=stroke width */
    int32_t radius, from_deg, to_deg;
    uint16_t color;
    const char *utf8; /* caller owns until execute */
    const lume_font_t *font;
    lume_text_mode_t text_mode;
    lume_text_align_t text_align;
    /* LUME_DRAW_IMAGE source (K5): caller-owned opaque RGB565 pixels (e.g.
     * Canvas surface), copied row-by-row with clipping. Appended at the tail
     * so K1-K4 designated initialisers keep their meaning. */
    const uint16_t *pixels;
    int32_t src_w, src_h;
} lume_draw_cmd_t;
typedef struct { int32_t x0, y0, x1, y1; int valid; } lume_render_dirty_t;
typedef struct {
    lume_draw_cmd_t *items;
    size_t count, capacity;
    lume_render_dirty_t dirty;
} lume_draw_list_t;

void lume_render_init(lume_draw_list_t *list, lume_draw_cmd_t *storage, size_t capacity);
int lume_render_push(lume_draw_list_t *list, lume_draw_cmd_t cmd);
void lume_render_execute(lume_draw_list_t *list, uint16_t *pixels,
                         int32_t width, int32_t height, uint32_t stride);
/* K6: execute only commands intersecting `clip` (NULL or !valid = full frame),
 * clipping all raster writes to [clip->x0, clip->x1) x [clip->y0, clip->y1). */
void lume_render_execute_clipped(lume_draw_list_t *list, uint16_t *pixels,
                                 int32_t width, int32_t height, uint32_t stride,
                                 const lume_render_dirty_t *clip);
/* K2 text blitter, used directly for canvas text (K5 option-on path). */
void lume_render_draw_text(uint16_t *pixels, int32_t width, int32_t height,
                           uint32_t stride, const lume_draw_cmd_t *cmd);
void lume_render_measure(const lume_font_t *font, const char *utf8,
                         int32_t max_width, lume_text_mode_t mode,
                         int32_t *width, int32_t *height);
#endif
