#pragma once
/* K5 option-on output layer. Compiled only when CONFIG_LUME_RENDER_ENGINE=y;
 * the default LVGL path never includes or links any of this. */
#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>
#include "sdkconfig.h"
#include "lume_ui_bridge.h"

/* Neutral point record: lume-board adapts its lume_touch_raw_point_t to this so
 * lume-ui-bridge keeps a one-way dependency (no cycle with lume-board). */
typedef struct {
    int16_t x, y;
    uint8_t pressed;
} lume_render_point_t;

void lume_render_output_init(void);
/* Feed one wire record; true = image_pixels ownership was taken by this layer. */
bool lume_render_output_apply(const lume_ui_msg_t *m);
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
void lume_render_output_set_anim_sink(lume_anim_sink_fn fn);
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
/* r294: slice-level streaming flush for interleaved raster || GDMA pipeline.
 * win_y0..win_y1 is the full contiguous band window; is_first_slice emits
 * CASET+RASET+RAMWR (0x2C), subsequent slices emit RAMWRC (0x3C) only. */
typedef void (*lume_render_slice_flush_fn)(const uint16_t *px,
                                           int32_t stride,
                                           int32_t x0, int32_t y0,
                                           int32_t x1, int32_t y1,
                                           int32_t win_y0, int32_t win_y1,
                                           bool is_first_slice);
typedef void (*lume_render_blend_slice_fn)(const uint16_t *base_px,
                                           const uint16_t *overlay_px,
                                           int32_t stride,
                                           int32_t x0, int32_t y0,
                                           int32_t x1, int32_t y1,
                                           int32_t win_y0, int32_t win_y1,
                                           int32_t alpha,
                                           bool is_first_slice);
void lume_render_output_set_slice_io(int32_t dma_buf_px,
                                     lume_render_slice_flush_fn slice_flush,
                                     lume_render_blend_slice_fn blend_slice);
/* r299: packed SRAM-stripe flush (zero PSRAM readback during byte-swap) and
 * opt-in TE V-blank wait hook invoked before submitting a frame's first band. */
typedef void (*lume_render_packed_flush_fn)(const uint16_t *packed_px,
                                            int32_t x0, int32_t y0,
                                            int32_t x1, int32_t y1,
                                            int32_t win_y0, int32_t win_y1,
                                            bool is_first_slice);
typedef bool (*lume_render_te_wait_fn)(void);
void lume_render_output_set_packed_flush(lume_render_packed_flush_fn fn);
void lume_render_output_set_te_wait(lume_render_te_wait_fn fn);
/* Forwarded to lume_render_blend_swap_rgb565 so lume-board needs no extra include. */
void lume_render_output_blend_swap(uint16_t *dst_swapped, const uint16_t *base,
                                   const uint16_t *overlay, size_t count,
                                   int32_t alpha);
/* Called on the render task for an RGB565 screenshot, including PAUS windows. */
bool lume_render_output_copy_frame(void *dst, size_t bytes);

/* r294: per-frame CPU raster/copy vs GDMA transfer overlap probe
 * (option-on + CONFIG_LUME_PERF_PROFILE only; no-op otherwise). */
#if CONFIG_LUME_PERF_PROFILE
void lume_render_m3_cpu_span(int64_t t0_us, int64_t t1_us);
void lume_render_m3_dma_submit(int64_t t0_us);
void lume_render_m3_dma_done_isr(int64_t t1_us);
void lume_render_m3_poll(void);
#else
static inline void lume_render_m3_cpu_span(int64_t t0, int64_t t1) { (void)t0; (void)t1; }
static inline void lume_render_m3_dma_submit(int64_t t0) { (void)t0; }
static inline void lume_render_m3_dma_done_isr(int64_t t1) { (void)t1; }
static inline void lume_render_m3_poll(void) {}
#endif
