#pragma once
/* K5 option-on output layer. Compiled only when CONFIG_LUME_RENDER_ENGINE=y;
 * the default LVGL path never includes or links any of this. */
#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>
#include "lume_ui_bridge.h"

/* Neutral point record: lume-board adapts its lume_touch_raw_point_t to this so
 * lume-ui-bridge keeps a one-way dependency (no cycle with lume-board). */
typedef struct {
    int16_t x, y;
    uint8_t pressed;
} lume_render_point_t;

void lume_render_output_init(void);
/* Feed one wire record (same lume_ui_msg_t the LVGL drain consumes). */
void lume_render_output_apply(const lume_ui_msg_t *m);
/* End of drain: solve layout, expand draw list, rasterise, flush one frame. */
void lume_render_output_commit(void);
/* Mark the entire screen dirty for immediate repaint (e.g. panel wake). */
void lume_render_output_invalidate_all(void);
/* On-demand scheduler: UINT32_MAX when idle (no pending dirty), 0 when ready
 * to commit immediately, or remaining ms until the frame pacing deadline. */
uint32_t lume_render_output_next_wait_ms(void);
/* Touch tick: poll raw touch and drive the K4 hit pipeline. */
void lume_render_output_tick(void);
void lume_render_output_set_sinks(lume_press_sink_fn press,
                                  lume_gesture_sink_fn gesture,
                                  lume_scroll_sink_fn scroll);
/* Board supplies raw-point read and clipped QSPI band flush (function pointers
 * avoid a lume-ui-bridge -> lume-board CMake dependency cycle). */
void lume_render_output_set_io(int (*read_point)(lume_render_point_t *),
                               void (*flush)(const uint16_t *, int32_t,
                                             int32_t, int32_t, int32_t, int32_t));
typedef void (*lume_render_blend_flush_fn)(const uint16_t *base_px,
                                           const uint16_t *overlay_px,
                                           int32_t stride,
                                           int32_t x0, int32_t y0,
                                           int32_t x1, int32_t y1,
                                           int32_t alpha);
void lume_render_output_set_transition_sink(lume_transition_sink_fn fn);
void lume_render_output_set_blend_flush(lume_render_blend_flush_fn fn);
/* Forwarded to lume_render_blend_swap_rgb565 so lume-board needs no extra include. */
void lume_render_output_blend_swap(uint16_t *dst_swapped, const uint16_t *base,
                                   const uint16_t *overlay, size_t count,
                                   int32_t alpha);
/* Called on the render task for an RGB565 screenshot, including PAUS windows. */
bool lume_render_output_copy_frame(void *dst, size_t bytes);
