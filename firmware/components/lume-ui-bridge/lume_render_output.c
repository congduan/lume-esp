/* K5 first cut: option-on output layer for lume-render.
 *
 * The LVGL task drains the very same wire records (lume_ui_msg_t) into this
 * module instead of applying them to lv_obj trees. It retains a compact node
 * model keyed by the app's node id, solves it with the K3 integer layout
 * solver, expands visible nodes into the K1 draw list, rasterises one full
 * RGB565 frame (K1 rect/arc, K2 text blitter, K1 image blit), and hands the
 * frame to the board's existing CO5300 QSPI flush path. Touch is driven from
 * the same drain tick through the K4 reverse-paint-order hit pipeline.
 *
 * All large buffers live in one PSRAM allocation. The default OFF build does
 * not compile this file at all. Simplifications are listed in
 * docs/KNOWN-SIMPLIFICATIONS.md (r286).
 */
#include "lume_render_output.h"  /* includes lume_ui_bridge.h first */
#include "lume_render_compat.h"  /* renamed render-side enum shim */
#include "lume_render_layout.h"
#include "lume_render_hit.h"
#include "lume_raster.h"
#include "lume_perf.h"
#include "lume_pins.h"
#include "lume_render_suppress.h"
#include "lume_render_anim.h"
#include "lume_raycast.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_timer.h"
#include <stdatomic.h>
#include <string.h>

#define OUT_CMDS        384
#define OUT_FRAME_W     LUME_LCD_H_RES
#define OUT_FRAME_H     LUME_LCD_V_RES
#define OUT_FRAME_PX    (OUT_FRAME_W * OUT_FRAME_H)
#define OUT_FRAME_BYTES ((size_t)OUT_FRAME_PX * sizeof(uint16_t))
#define OUT_BG_COLOR    0x0B1E3Fu   /* same screen background as the LVGL path */
#define OUT_WHITE       0xFFFFu
#define OUT_CANVAS_CAP  ((size_t)OUT_FRAME_W * OUT_FRAME_H * 2u)
#ifndef CONFIG_LUME_RENDER_TRANSITION_PERIOD_MS
#define CONFIG_LUME_RENDER_TRANSITION_PERIOD_MS 16
#endif
#ifndef LUME_SNAPSHOT_FORCE_FAIL
#define LUME_SNAPSHOT_FORCE_FAIL 0
#endif
#ifndef CONFIG_LUME_RENDER_SRAM_STRIPE_LINES
#define CONFIG_LUME_RENDER_SRAM_STRIPE_LINES 20
#endif
#define OUT_FLUSH_MERGE_MAX_WASTE_PX 256

/* r297: retained sprite (ctx.retainImage). One slot per canvas, owned PSRAM
 * RGB565 bitmap; 0x0000 stays a colour key via lume_raster_blit(). */
typedef struct {
    uint16_t *px;
    uint16_t w, h;
} out_sprite_t;

/* r303: retained canvas path segments (ON mirror of the LVGL bridge). DEFINE
 * takes ownership of the bounded PSRAM segment array; DRAW replays it into the
 * canvas surface as dynamic drawing (r298 static-layer dirty bands follow). */
typedef struct {
    lume_canvas_line_t *lines;
    uint16_t count;
} out_path_t;

/* r303 explicit caps for the two newly wired wire-op families. PATH reuses
 * the shared LUME_CANVAS_PATH_BUDGET; raycast has no wire-level cap, so bound
 * the destination frame here. Kconfig may override both without touching OFF. */
#ifndef CONFIG_LUME_RAYCAST_FRAME_MAX_PX
#define CONFIG_LUME_RAYCAST_FRAME_MAX_PX (480u * 480u)
#endif
#ifndef CONFIG_LUME_RAYCAST_QUALITY
#define CONFIG_LUME_RAYCAST_QUALITY 4
#endif

/* r298: opt-in retained static canvas sub-layer (LUME_OP_CANVAS_LAYER_FREEZE).
 * Allocated in PSRAM only when an app explicitly freezes a canvas region; apps
 * that do not call the API pay 0 B PSRAM and 0 CPU overhead. */
#define OUT_STATIC_ROW_MERGE_GAP 16
typedef struct {
    uint16_t *px;                           /* PSRAM snapshot of [x..x+w, y..y+h) */
    int32_t x, y, w, h;                     /* frozen region in canvas coordinates */
    lume_damage_bands_t live_dyn;           /* superset of dynamic pixels on canvas now */
    lume_damage_bands_t dirty_since_commit; /* superset of changed pixels since commit */
    lume_damage_bands_t commit_bands;       /* staged bands for render_prepare_scene() */
    uint8_t valid;
    uint8_t restored;
    uint8_t has_commit_bands;
} out_static_layer_t;

typedef struct {
    lume_layout_node_t node;
    uint16_t bg, fg, radius;
    uint16_t border_color; /* r307: app borderColor, default LVGL LIGHT_COLOR_GREY */
    uint32_t bg_hex; /* r302: last exact 0xRRGGBB, used as bg anim from-value */
    uint8_t has_bg, present, parent;
    uint8_t arc_value, arc_width;
    int16_t arc_start, arc_end;
    uint16_t arc_track, arc_color;
    int32_t align_target_wire; /* wire id until the solver tree is rebuilt */
    int32_t text_font_px;
    uint8_t text_mode, text_align;
    char text[LUME_TEXT_LIMIT + 1];
    uint16_t *canvas;
    int32_t canvas_w, canvas_h;
    /* r298: opt-in retained static sub-layer (NULL when unused). */
    out_static_layer_t *static_layer;
    /* r297: owned IMAGE_SOURCE payload. For RGB565A8 the A8 plane follows the
     * w*h colour words. Freed on replace / remove / reset. */
    uint16_t *image;
    int32_t image_w, image_h;
    uint8_t image_alpha;
    uint8_t opacity;
    uint8_t opacity_render; /* opt-in: enabled by explicit opacity animation */
} out_node_t;

typedef struct {
    int16_t x0, y0, x1, y1;
    int16_t z, prev_z;
    uint8_t prev_vis;
} out_occluder_t;

typedef struct {
    out_node_t nodes[LUME_MAX_NODES];
    lume_layout_rect_t rects[LUME_MAX_NODES];
    lume_layout_work_t work[LUME_MAX_NODES];
    lume_hit_node_t hits[LUME_MAX_NODES];
    lume_draw_cmd_t cmds[OUT_CMDS];
    lume_layout_node_t tree_nodes[LUME_MAX_NODES]; /* solver-owned contiguous copy */
    lume_layout_rect_t prev_rect[LUME_MAX_NODES];
    lume_render_dirty_t prev_bbox[LUME_MAX_NODES];
    lume_render_dirty_t node_clip[LUME_MAX_NODES];
    lume_damage_t canvas_dirty[LUME_MAX_NODES];
    out_sprite_t sprites[LUME_MAX_NODES][LUME_CANVAS_SPRITES];
    out_path_t paths[LUME_MAX_NODES][LUME_CANVAS_PATHS];
    out_occluder_t occs[LUME_MAX_NODES];
    lume_damage_bands_t frame_bands;
    lume_damage_bands_t tmp_bands;
    lume_damage_bands_t flush_windows;
    uint16_t frame[OUT_FRAME_PX];
    int16_t prev_z[LUME_MAX_NODES];
    uint8_t prev_visible[LUME_MAX_NODES];
    uint8_t node_dirty[LUME_MAX_NODES];
    uint8_t cmd_direct_canvas[OUT_CMDS];
    uint8_t order[LUME_MAX_NODES];
    int32_t index[LUME_MAX_NODES];
    uint8_t order_count;
} out_pool_t;

static const char *TAG = "lume-render-out";
static out_pool_t *s_pool;
static lume_layout_tree_t s_tree;
static lume_layout_stats_t s_stats;
static lume_hit_index_t s_hit;
static lume_draw_list_t s_list;
static lume_hit_pointer_t s_ptr;
static lume_press_sink_fn s_press;
static lume_gesture_sink_fn s_gesture;
static lume_scroll_sink_fn s_scroll;
static lume_anim_sink_fn s_anim_sink;
static lume_render_anim_table_t s_anims;
static bool s_anim_applying;
static uint16_t s_interp_ms; /* app opt-in; RESET restores zero */
static int (*s_read_point)(lume_render_point_t *);
static void (*s_flush)(const uint16_t *, int32_t, int32_t, int32_t, int32_t, int32_t);
static lume_render_blend_flush_fn s_blend_flush;
static int32_t s_dma_buf_px;
static lume_render_slice_flush_fn s_slice_flush;
static lume_render_blend_slice_fn s_blend_slice_flush;
static lume_render_packed_flush_fn s_packed_flush;
static lume_render_te_wait_fn s_te_wait;
static uint16_t *s_sram_buf;
static int32_t s_sram_cap_px;
static int32_t s_sram_cursor;
#if !CONFIG_LUME_APP_TRANSITION_DISABLE
static lume_transition_sink_fn s_transition_sink;
static lume_transition_t s_trans;
static uint16_t *s_snap_buf;
#endif
static bool s_dirty, s_hit_dirty, s_force_commit;
static lume_render_suppress_t s_commit_suppress;
static bool s_frame_valid, s_frame_synced, s_frame_has_static, s_full_dirty, s_layout_dirty;
static lume_damage_t s_pending_damage;
static int64_t s_last_commit_us;
static size_t s_canvas_bytes, s_sprite_bytes, s_static_bytes, s_path_bytes;
static size_t s_heap_before, s_heap_after;
static void render_sync_frame_if_needed(void);

#if CONFIG_LUME_PERF_PROFILE
/* r294: per-frame CPU raster/copy vs GDMA overlap telemetry.
 * Producer (render task) records CPU active spans and DMA submit timestamps;
 * SPI DMA ISR records exact hardware completion timestamps into an SPSC ring.
 * A frame whose final async DMA is still in flight at commit() return is held
 * in s_m3_pending and emitted without blocking once the ISR completes it. */
#define M3_DMA_RING_CAP   128u
#define M3_DMA_RING_MASK  (M3_DMA_RING_CAP - 1u)
#define M3_MAX_CPU_SPANS  128u

typedef struct {
    int64_t t0;
    int64_t t1;
} m3_span_t;

typedef struct {
    bool valid;
    bool is_trans;
    bool has_prev_dma;
    int32_t trans_alpha;
    uint32_t px;
    int64_t t_start;
    int64_t t_end;
    unsigned dma_start;
    unsigned dma_end;
    unsigned prev_dma_seq;
    unsigned cpu_count;
    uint32_t cpu_extra_us;
    m3_span_t cpu_spans[M3_MAX_CPU_SPANS];
} m3_frame_rec_t;

static m3_span_t s_m3_dma_ring[M3_DMA_RING_CAP];
static atomic_uint s_m3_dma_tail;
static atomic_uint s_m3_dma_head;
static m3_frame_rec_t s_m3_curr;
static m3_frame_rec_t s_m3_pending;
static int64_t s_m3_last_end_us;
static uint64_t s_m3_frame_sum_us, s_m3_dma_sum_us, s_m3_overlap_sum_us;
static uint32_t s_m3_window_frames;
/* Commit-side diagnostic window. Times are esp_timer microseconds; the
 * execute counter excludes scene preparation, canvas JS and SPI DMA. */
static uint64_t s_diag_dirty_px, s_diag_raster_us, s_diag_execute_us, s_diag_submit_us, s_diag_tick_us;
static uint32_t s_diag_frames, s_diag_bands, s_diag_band_max, s_diag_bbox_frames;
static uint32_t s_diag_raster_frame_us, s_diag_execute_frame_us, s_diag_submit_frame_us;
static int64_t s_diag_prev_tick_us, s_diag_window_start_us;

static void diag_frame(int64_t tick_us, int bands, uint32_t dirty_px)
{
    if (s_diag_frames == 0) s_diag_window_start_us = tick_us;
    if (s_diag_prev_tick_us && tick_us > s_diag_prev_tick_us)
        s_diag_tick_us += (uint64_t)(tick_us - s_diag_prev_tick_us);
    s_diag_prev_tick_us = tick_us;
    s_diag_dirty_px += dirty_px;
    s_diag_raster_us += s_diag_raster_frame_us;
    s_diag_execute_us += s_diag_execute_frame_us;
    s_diag_submit_us += s_diag_submit_frame_us;
    s_diag_bands += (uint32_t)bands;
    if ((uint32_t)bands > s_diag_band_max) s_diag_band_max = (uint32_t)bands;
    /* A single rectangular result alone cannot prove an overflow fallback.
     * This counts full-screen bounding boxes; report it separately. */
    if (bands == 1 && dirty_px == OUT_FRAME_PX) s_diag_bbox_frames++;
    if (++s_diag_frames == 100) {
        uint64_t elapsed = tick_us > s_diag_window_start_us
                           ? (uint64_t)(tick_us - s_diag_window_start_us) : 0;
        ESP_LOGI("lume-perf",
                 "R322 frames=100 dirty_px=%llu dirty_avg=%llu bands_avg_x100=%u bands_max=%u full_bbox_frames=%u execute_avg_us=%llu raster_avg_us=%llu raster_flush_avg_us=%llu tick_avg_us=%llu fps_x100=%llu",
                 (unsigned long long)s_diag_dirty_px,
                 (unsigned long long)(s_diag_dirty_px / 100),
                 (unsigned)s_diag_bands, (unsigned)s_diag_band_max,
                 (unsigned)s_diag_bbox_frames,
                 (unsigned long long)(s_diag_execute_us / 100),
                 (unsigned long long)(s_diag_raster_us / 100),
                 (unsigned long long)(s_diag_submit_us / 100),
                 (unsigned long long)(s_diag_tick_us / 99),
                 (unsigned long long)(elapsed ? 9900000000ULL / elapsed : 0));
        s_diag_dirty_px = s_diag_raster_us = s_diag_execute_us = s_diag_submit_us = s_diag_tick_us = 0;
        s_diag_frames = s_diag_bands = s_diag_band_max = s_diag_bbox_frames = 0;
        s_diag_prev_tick_us = 0;
    }
}

static uint32_t m3_intersect_span(const m3_frame_rec_t *rec, int64_t d0, int64_t d1)
{
    if (d1 <= d0) return 0;
    uint32_t ov = 0;
    for (unsigned i = 0; i < rec->cpu_count; i++) {
        int64_t c0 = rec->cpu_spans[i].t0;
        int64_t c1 = rec->cpu_spans[i].t1;
        int64_t lo = c0 > d0 ? c0 : d0;
        int64_t hi = c1 < d1 ? c1 : d1;
        if (hi > lo) ov += (uint32_t)(hi - lo);
    }
    return ov;
}

static void m3_emit(m3_frame_rec_t *rec, int64_t fallback_done_us)
{
    if (!rec->valid) return;
    unsigned head = atomic_load_explicit(&s_m3_dma_head, memory_order_acquire);
    uint32_t raster_us = rec->cpu_extra_us;
    for (unsigned i = 0; i < rec->cpu_count; i++) {
        int64_t dt = rec->cpu_spans[i].t1 - rec->cpu_spans[i].t0;
        if (dt > 0) raster_us += (uint32_t)dt;
    }

    uint32_t dma_us = 0;
    uint32_t overlap_us = 0;
    unsigned dma_n = rec->dma_end - rec->dma_start;
    if (dma_n > M3_DMA_RING_CAP) dma_n = M3_DMA_RING_CAP;
    int64_t prev_e1 = 0;

    if (rec->has_prev_dma && (rec->dma_end - rec->prev_dma_seq) <= M3_DMA_RING_CAP) {
        m3_span_t ps = s_m3_dma_ring[rec->prev_dma_seq & M3_DMA_RING_MASK];
        int64_t pd1 = ((int)(head - rec->prev_dma_seq) > 0) ? ps.t1 : fallback_done_us;
        if (pd1 > rec->t_start && pd1 > ps.t0) {
            int64_t pd0 = ps.t0 > rec->t_start ? ps.t0 : rec->t_start;
            overlap_us += m3_intersect_span(rec, pd0, pd1);
            prev_e1 = pd1;
        }
    }

    for (unsigned i = 0; i < dma_n; i++) {
        unsigned seq = rec->dma_start + i;
        m3_span_t ds = s_m3_dma_ring[seq & M3_DMA_RING_MASK];
        int64_t d0 = ds.t0;
        int64_t d1 = ((int)(head - seq) > 0) ? ds.t1 : fallback_done_us;
        if (d1 < d0) d1 = d0;
        if (prev_e1 > d0) d0 = prev_e1;
        if (d1 > d0) {
            dma_us += (uint32_t)(d1 - d0);
            overlap_us += m3_intersect_span(rec, d0, d1);
            prev_e1 = d1;
        }
    }

    uint32_t frame_us = rec->t_end > rec->t_start ? (uint32_t)(rec->t_end - rec->t_start) : 0;
    uint32_t dt_us = s_m3_last_end_us && rec->t_end > s_m3_last_end_us
                     ? (uint32_t)(rec->t_end - s_m3_last_end_us) : 0;
    s_m3_last_end_us = rec->t_end;

    lume_perf_add(LUME_PERF_RENDER, raster_us);
    lume_perf_add(LUME_PERF_FLUSH, dma_us);
    lume_perf_frame();

    s_m3_frame_sum_us += frame_us;
    s_m3_dma_sum_us += dma_us;
    s_m3_overlap_sum_us += overlap_us;
    if (++s_m3_window_frames == 100) {
        ESP_LOGI("lume-perf", "R322_M3 frames=100 frame_avg_us=%llu dma_avg_us=%llu overlap_avg_us=%llu last_dt_us=%u",
                 (unsigned long long)(s_m3_frame_sum_us / 100),
                 (unsigned long long)(s_m3_dma_sum_us / 100),
                 (unsigned long long)(s_m3_overlap_sum_us / 100),
                 (unsigned)dt_us);
        s_m3_frame_sum_us = s_m3_dma_sum_us = s_m3_overlap_sum_us = 0;
        s_m3_window_frames = 0;
    }
    rec->valid = false;
}

void lume_render_m3_poll(void)
{
    if (!s_m3_pending.valid) return;
    unsigned head = atomic_load_explicit(&s_m3_dma_head, memory_order_acquire);
    if ((int)(head - s_m3_pending.dma_end) >= 0) {
        m3_emit(&s_m3_pending, s_m3_pending.t_end);
    }
}

static void m3_begin(int64_t t_start_us)
{
    lume_render_m3_poll();
    unsigned tail = atomic_load_explicit(&s_m3_dma_tail, memory_order_relaxed);
    unsigned head = atomic_load_explicit(&s_m3_dma_head, memory_order_acquire);
    s_m3_curr.valid = true;
    s_m3_curr.is_trans = false;
    s_m3_curr.trans_alpha = 0;
    s_m3_curr.px = 0;
    s_m3_curr.t_start = t_start_us;
    s_m3_curr.t_end = t_start_us;
    s_m3_curr.dma_start = tail;
    s_m3_curr.dma_end = tail;
    s_m3_curr.has_prev_dma = (tail != 0u && (int)(tail - head) > 0);
    s_m3_curr.prev_dma_seq = tail - 1u;
    s_m3_curr.cpu_count = 0;
    s_m3_curr.cpu_extra_us = 0;
}

static void m3_cancel(void)
{
    s_m3_curr.valid = false;
}

void lume_render_m3_cpu_span(int64_t t0_us, int64_t t1_us)
{
    if (!s_m3_curr.valid || t1_us <= t0_us) return;
    if (s_m3_curr.cpu_count < M3_MAX_CPU_SPANS) {
        s_m3_curr.cpu_spans[s_m3_curr.cpu_count].t0 = t0_us;
        s_m3_curr.cpu_spans[s_m3_curr.cpu_count].t1 = t1_us;
        s_m3_curr.cpu_count++;
    } else {
        s_m3_curr.cpu_extra_us += (uint32_t)(t1_us - t0_us);
    }
}

void lume_render_m3_dma_submit(int64_t t0_us)
{
    lume_render_m3_poll();
    unsigned seq = atomic_load_explicit(&s_m3_dma_tail, memory_order_relaxed);
    s_m3_dma_ring[seq & M3_DMA_RING_MASK].t0 = t0_us;
    s_m3_dma_ring[seq & M3_DMA_RING_MASK].t1 = 0;
    atomic_store_explicit(&s_m3_dma_tail, seq + 1u, memory_order_release);
}

void lume_render_m3_dma_done_isr(int64_t t1_us)
{
    unsigned h = atomic_load_explicit(&s_m3_dma_head, memory_order_relaxed);
    unsigned t = atomic_load_explicit(&s_m3_dma_tail, memory_order_acquire);
    if (h != t) {
        s_m3_dma_ring[h & M3_DMA_RING_MASK].t1 = t1_us;
        atomic_store_explicit(&s_m3_dma_head, h + 1u, memory_order_release);
    }
}

static void m3_end(int64_t t_end_us, uint32_t px, int32_t trans_alpha, bool is_trans)
{
    if (!s_m3_curr.valid) return;
    lume_render_m3_poll();
    if (s_m3_pending.valid) {
        m3_emit(&s_m3_pending, t_end_us);
    }
    s_m3_curr.t_end = t_end_us;
    s_m3_curr.px = px;
    s_m3_curr.trans_alpha = trans_alpha;
    s_m3_curr.is_trans = is_trans;
    s_m3_curr.dma_end = atomic_load_explicit(&s_m3_dma_tail, memory_order_relaxed);

    unsigned head = atomic_load_explicit(&s_m3_dma_head, memory_order_acquire);
    if ((int)(head - s_m3_curr.dma_end) >= 0) {
        m3_emit(&s_m3_curr, t_end_us);
    } else {
        s_m3_pending = s_m3_curr;
        s_m3_curr.valid = false;
    }
}
#endif /* CONFIG_LUME_PERF_PROFILE */

void lume_render_output_blend_swap(uint16_t *dst_swapped, const uint16_t *base,
                                   const uint16_t *overlay, size_t count,
                                   int32_t alpha)
{
    lume_render_blend_swap_rgb565(dst_swapped, base, overlay, count, alpha);
}

bool lume_render_output_copy_frame(void *dst, size_t bytes)
{
    if (!dst || !s_pool || bytes < sizeof(s_pool->frame)) return false;
    render_sync_frame_if_needed();
#if !CONFIG_LUME_APP_TRANSITION_DISABLE
    if (s_trans.state == LUME_TRANS_HOLD_SNAP && s_snap_buf != NULL) {
        memcpy(dst, s_snap_buf, sizeof(s_pool->frame));
        return true;
    }
    if (s_trans.state == LUME_TRANS_HOLD_BLACK) {
        memset(dst, 0, sizeof(s_pool->frame));
        return true;
    }
    if ((s_trans.state == LUME_TRANS_REVEAL || s_trans.state == LUME_TRANS_COVER_BLACK) &&
        s_frame_valid) {
        lume_render_blend_rgb565((uint16_t *)dst, s_pool->frame,
                                 s_trans.has_snapshot ? s_snap_buf : NULL,
                                 OUT_FRAME_PX, s_trans.alpha);
        return true;
    }
#endif
    if (!s_frame_valid) return false;
    memcpy(dst, s_pool->frame, sizeof(s_pool->frame));
    return true;
}

static void dirty_add(lume_render_dirty_t *d, int32_t x0, int32_t y0,
                      int32_t x1, int32_t y1, int32_t max_w, int32_t max_h)
{
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 > max_w) x1 = max_w;
    if (y1 > max_h) y1 = max_h;
    if (x0 >= x1 || y0 >= y1) return;
    if (!d->valid) {
        *d = (lume_render_dirty_t){x0, y0, x1, y1, 1};
    } else {
        if (x0 < d->x0) d->x0 = x0;
        if (y0 < d->y0) d->y0 = y0;
        if (x1 > d->x1) d->x1 = x1;
        if (y1 > d->y1) d->y1 = y1;
    }
}

static void damage_add_dirty(lume_damage_t *dst, const lume_render_dirty_t *src)
{
    if (!src || !src->valid) return;
    lume_damage_add(dst, src->x0, src->y0, src->x1, src->y1, OUT_FRAME_W, OUT_FRAME_H);
}

static void rect_intersect(lume_render_dirty_t *out,
                           const lume_render_dirty_t *a,
                           int32_t bx0, int32_t by0, int32_t bx1, int32_t by1)
{
    if (!a || !a->valid || bx0 >= bx1 || by0 >= by1) {
        *out = (lume_render_dirty_t){0};
        return;
    }
    int32_t x0 = a->x0 > bx0 ? a->x0 : bx0;
    int32_t y0 = a->y0 > by0 ? a->y0 : by0;
    int32_t x1 = a->x1 < bx1 ? a->x1 : bx1;
    int32_t y1 = a->y1 < by1 ? a->y1 : by1;
    if (x0 >= x1 || y0 >= y1) {
        *out = (lume_render_dirty_t){0};
    } else {
        *out = (lume_render_dirty_t){x0, y0, x1, y1, 1};
    }
}

/* r306: compute cumulative ancestor clip rects matching LVGL lv_refr.c
 * (LV_OBJ_FLAG_OVERFLOW_VISIBLE off, clip_corner off): every parent clips its
 * descendants to the intersection of ancestor outer boxes in preorder. */
static void compute_node_clips(const lume_layout_tree_t *t)
{
    lume_render_dirty_t child_clip[LUME_MAX_NODES];
    lume_render_dirty_t full = {0, 0, OUT_FRAME_W, OUT_FRAME_H, 1};
    if (!t || t->count == 0) return;
    s_pool->node_clip[0] = full;
    child_clip[0] = full;
    for (size_t i = 1; i < t->count && i < LUME_MAX_NODES; i++) {
        int32_t p = t->nodes[i].parent;
        lume_render_dirty_t nc = (p >= 0 && (size_t)p < i) ? child_clip[p] : full;
        s_pool->node_clip[i] = nc;
        const lume_layout_rect_t *r = &s_pool->rects[i];
        if ((t->nodes[i].flags & LUME_LAYOUT_F_HIDDEN) || r->w <= 0 || r->h <= 0) {
            child_clip[i] = (lume_render_dirty_t){0};
        } else {
            rect_intersect(&child_clip[i], &nc,
                           r->x, r->y, r->x + r->w, r->y + r->h);
        }
    }
}

static lume_render_dirty_t node_paint_bbox(const out_node_t *o, const lume_layout_rect_t *r)
{
    lume_render_dirty_t d = {0};
    if (!o || !r || r->w <= 0 || r->h <= 0) return d;
    int32_t x0 = r->x, y0 = r->y;
    int32_t x1 = r->x + r->w, y1 = r->y + r->h;
    if (o->node.kind == LUME_LAYOUT_NODE_ARC) {
        x0 -= 2; y0 -= 2; x1 += 2; y1 += 2;
    } else if (o->node.kind == LUME_LAYOUT_NODE_BUTTON) {
        /* r307: LVGL default button drop shadow extends 2 px below the box. */
        y1 += 2;
    } else if (o->node.kind == LUME_LAYOUT_NODE_CANVAS && o->canvas) {
        if (o->canvas_w > r->w) x1 = r->x + o->canvas_w;
        if (o->canvas_h > r->h) y1 = r->y + o->canvas_h;
    }
    dirty_add(&d, x0, y0, x1, y1, OUT_FRAME_W, OUT_FRAME_H);
    return d;
}

static lume_render_dirty_t node_paint_bbox_clipped(const out_node_t *o,
                                                   const lume_layout_rect_t *r,
                                                   const lume_render_dirty_t *clip)
{
    lume_render_dirty_t bb = node_paint_bbox(o, r);
    if (!bb.valid || !clip) return bb;
    lume_render_dirty_t out;
    rect_intersect(&out, clip, bb.x0, bb.y0, bb.x1, bb.y1);
    return out;
}

static lume_render_dirty_t align2_rect(const lume_render_dirty_t *src)
{
    lume_render_dirty_t d = {0};
    if (!src || !src->valid) return d;
    int32_t x0 = src->x0 & ~1;
    int32_t y0 = src->y0 & ~1;
    int32_t x1 = (src->x1 + 1) & ~1;
    int32_t y1 = (src->y1 + 1) & ~1;
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 > OUT_FRAME_W) x1 = OUT_FRAME_W;
    if (y1 > OUT_FRAME_H) y1 = OUT_FRAME_H;
    if (x0 >= x1 || y0 >= y1) return d;
    d = (lume_render_dirty_t){x0, y0, x1, y1, 1};
    return d;
}

/* Largest axis-aligned guaranteed-opaque interior rect of a visible node,
 * shrunk inward to CO5300 2-pixel boundaries so subtracting it from even-aligned
 * damage bands preserves both bit-exactness and 2-pixel alignment. */
#define OUT_OCCLUDE_MIN_AREA 1024
static lume_render_dirty_t node_opaque_rect(const out_node_t *o,
                                            const lume_layout_rect_t *r,
                                            const lume_render_dirty_t *clip)
{
    lume_render_dirty_t d = {0};
    if (!o || !r || r->w <= 0 || r->h <= 0) return d;
    if (clip && !clip->valid) return d;
    int32_t ox0 = r->x, oy0 = r->y, ox1 = r->x + r->w, oy1 = r->y + r->h;
    int32_t rad = 0;
    switch (o->node.kind) {
        case LUME_LAYOUT_NODE_VIEW:
        case LUME_LAYOUT_NODE_TEXT:
            if (!o->has_bg) return d;
            rad = o->radius;
            break;
        case LUME_LAYOUT_NODE_BUTTON:
            rad = o->radius;
            break;
        case LUME_LAYOUT_NODE_CANVAS:
            if (!o->canvas || o->canvas_w <= 0 || o->canvas_h <= 0) return d;
            ox1 = r->x + o->canvas_w;
            oy1 = r->y + o->canvas_h;
            break;
        default:
            return d;
    }
    if (rad > 0) {
        int32_t rw = ox1 - ox0, rh = oy1 - oy0;
        if (rad > rw / 2) rad = rw / 2;
        if (rad > rh / 2) rad = rh / 2;
        int64_t v_area = (int64_t)(rw - 2 * rad) * rh;
        int64_t h_area = (int64_t)rw * (rh - 2 * rad);
        if (v_area <= 0 && h_area <= 0) return d;
        if (v_area >= h_area) {
            ox0 += rad;
            ox1 -= rad;
        } else {
            oy0 += rad;
            oy1 -= rad;
        }
    }
    if (clip) {
        if (clip->x0 > ox0) ox0 = clip->x0;
        if (clip->y0 > oy0) oy0 = clip->y0;
        if (clip->x1 < ox1) ox1 = clip->x1;
        if (clip->y1 < oy1) oy1 = clip->y1;
    }
    if (ox0 < 0) ox0 = 0;
    if (oy0 < 0) oy0 = 0;
    if (ox1 > OUT_FRAME_W) ox1 = OUT_FRAME_W;
    if (oy1 > OUT_FRAME_H) oy1 = OUT_FRAME_H;
    /* Shrink inward to even coordinates: strictly inside the opaque core. */
    ox0 = (ox0 + 1) & ~1;
    oy0 = (oy0 + 1) & ~1;
    ox1 = ox1 & ~1;
    oy1 = oy1 & ~1;
    if (ox0 >= ox1 || oy0 >= oy1) return d;
    if ((int64_t)(ox1 - ox0) * (oy1 - oy0) < OUT_OCCLUDE_MIN_AREA) return d;
    d = (lume_render_dirty_t){ox0, oy0, ox1, oy1, 1};
    return d;
}

static uint16_t rgb565(uint32_t rgb)
{
    return (uint16_t)((((rgb >> 16) & 0xFFu) >> 3) << 11 |
                      (((rgb >> 8) & 0xFFu) >> 2) << 5 |
                      ((rgb & 0xFFu) >> 3));
}

static void static_layer_release(uint16_t id)
{
    if (id == 0 || id >= LUME_MAX_NODES) return;
    out_node_t *o = &s_pool->nodes[id];
    out_static_layer_t *sl = o->static_layer;
    if (!sl) return;
    if (sl->px) {
        size_t bytes = (size_t)sl->w * (size_t)sl->h * sizeof(uint16_t);
        s_static_bytes = (s_static_bytes >= bytes) ? (s_static_bytes - bytes) : 0u;
        heap_caps_free(sl->px);
    }
    heap_caps_free(sl);
    o->static_layer = NULL;
}

/* Merge adjacent same-Y dynamic sprite spans separated by <= OUT_STATIC_ROW_MERGE_GAP
 * so multi-sprite rows (e.g. 5x11 invader formation) stay well under
 * LUME_DAMAGE_MAX_BANDS (32) instead of degrading to a full bounding box.
 * Merging only widens the tracked set (strict superset -> zero ghosting). */
static void static_bands_add_coalesced(lume_damage_bands_t *b,
                                       int32_t x0, int32_t y0,
                                       int32_t x1, int32_t y1,
                                       int32_t max_w, int32_t max_h)
{
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 > max_w) x1 = max_w;
    if (y1 > max_h) y1 = max_h;
    if (x0 >= x1 || y0 >= y1) return;
    for (int i = 0; i < b->count; i++) {
        const lume_render_dirty_t *r = &b->rects[i];
        if (!r->valid) continue;
        if (r->y0 == y0 && r->y1 == y1 &&
            x0 <= r->x1 + OUT_STATIC_ROW_MERGE_GAP &&
            x1 >= r->x0 - OUT_STATIC_ROW_MERGE_GAP) {
            if (r->x0 < x0) x0 = r->x0;
            if (r->x1 > x1) x1 = r->x1;
        }
    }
    lume_damage_bands_add(b, x0, y0, x1, y1, max_w, max_h);
}

static void static_layer_record_dyn(out_node_t *o,
                                    int32_t x0, int32_t y0,
                                    int32_t x1, int32_t y1)
{
    if (!o || !o->static_layer || !o->static_layer->valid) return;
    out_static_layer_t *sl = o->static_layer;
    static_bands_add_coalesced(&sl->live_dyn, x0, y0, x1, y1,
                               o->canvas_w, o->canvas_h);
    static_bands_add_coalesced(&sl->dirty_since_commit, x0, y0, x1, y1,
                               o->canvas_w, o->canvas_h);
}

static void static_layer_restore(out_node_t *o)
{
    if (!o || !o->canvas || !o->static_layer || !o->static_layer->valid) return;
    out_static_layer_t *sl = o->static_layer;
    const int32_t sx1 = sl->x + sl->w;
    const int32_t sy1 = sl->y + sl->h;
    for (int i = 0; i < sl->live_dyn.count; i++) {
        const lume_render_dirty_t *r = &sl->live_dyn.rects[i];
        if (!r->valid) continue;
        int32_t ix0 = r->x0 > sl->x ? r->x0 : sl->x;
        int32_t iy0 = r->y0 > sl->y ? r->y0 : sl->y;
        int32_t ix1 = r->x1 < sx1 ? r->x1 : sx1;
        int32_t iy1 = r->y1 < sy1 ? r->y1 : sy1;
        if (ix0 >= ix1 || iy0 >= iy1) continue;
        size_t row_bytes = (size_t)(ix1 - ix0) * sizeof(uint16_t);
        for (int32_t yy = iy0; yy < iy1; yy++) {
            memcpy(o->canvas + (size_t)yy * (size_t)o->canvas_w + ix0,
                   sl->px + (size_t)(yy - sl->y) * (size_t)sl->w + (ix0 - sl->x),
                   row_bytes);
        }
    }
    if (sl->live_dyn.count > 0) {
        lume_damage_bands_union(&sl->dirty_since_commit, &sl->live_dyn,
                                o->canvas_w, o->canvas_h);
        lume_damage_bands_reset(&sl->live_dyn);
    }
    sl->restored = 1u;
}

static void canvas_release(uint16_t id)
{
    if (id == 0 || id >= LUME_MAX_NODES) return;
    static_layer_release(id);
    if (s_pool->nodes[id].canvas) {
        heap_caps_free(s_pool->nodes[id].canvas);
        s_pool->nodes[id].canvas = NULL;
        s_canvas_bytes = 0; /* recomputed below from live canvases */
        for (int i = 1; i < LUME_MAX_NODES; i++)
            if (s_pool->nodes[i].canvas)
                s_canvas_bytes += (size_t)s_pool->nodes[i].canvas_w *
                                  s_pool->nodes[i].canvas_h * 2u;
    }
    /* r297: retained sprites belong to the canvas; release them on the same
     * teardown paths (REMOVE / RESET / CREATE reuse) as the LVGL bridge does. */
    for (uint8_t slot = 0; slot < LUME_CANVAS_SPRITES; slot++) {
        out_sprite_t *sp = &s_pool->sprites[id][slot];
        if (sp->px) {
            s_sprite_bytes -= (size_t)sp->w * sp->h * 2u;
            heap_caps_free(sp->px);
            sp->px = NULL;
            sp->w = sp->h = 0;
        }
    }
    /* r303: retained paths follow the same canvas-owned lifetime. */
    for (uint8_t slot = 0; slot < LUME_CANVAS_PATHS; slot++) {
        out_path_t *p = &s_pool->paths[id][slot];
        if (p->lines) {
            s_path_bytes -= (size_t)p->count * sizeof(lume_canvas_line_t);
            heap_caps_free(p->lines);
            p->lines = NULL;
            p->count = 0;
        }
    }
}

/* r297: IMAGE_SOURCE owns its PSRAM payload until replaced / removed / reset. */
static void image_release(uint16_t id)
{
    if (id == 0 || id >= LUME_MAX_NODES) return;
    out_node_t *o = &s_pool->nodes[id];
    if (o->image) {
        heap_caps_free(o->image);
        o->image = NULL;
        o->image_w = o->image_h = 0;
        o->image_alpha = 0;
    }
}

void lume_render_output_init(void)
{
    lume_render_suppress_init(&s_commit_suppress);
    lume_render_anim_init(&s_anims);
    if (s_pool != NULL) return;
    (void)lume_raster_blit;  /* header-only helper used by lume_render.c */
    s_heap_before = heap_caps_get_free_size(MALLOC_CAP_SPIRAM);
    s_pool = (out_pool_t *)heap_caps_malloc(sizeof(*s_pool), MALLOC_CAP_SPIRAM);
    if (s_pool == NULL) {
        ESP_LOGE(TAG, "PSRAM pool alloc failed (%u bytes)", (unsigned)sizeof(*s_pool));
        return;
    }
    memset(s_pool, 0, sizeof(*s_pool));
    for (int i = 0; i < LUME_MAX_NODES; i++) s_pool->prev_z[i] = -1;
    /* The solver owns its own node array; nodes[].node is the retained model. */
    lume_layout_tree_init(&s_tree, s_pool->tree_nodes,
                          s_pool->rects, s_pool->work, LUME_MAX_NODES);
    lume_hit_index_init(&s_hit, s_pool->hits, LUME_MAX_NODES);
    lume_render_init(&s_list, s_pool->cmds, OUT_CMDS);
    memset(&s_ptr, 0, sizeof(s_ptr));
    s_heap_after = heap_caps_get_free_size(MALLOC_CAP_SPIRAM);
#if CONFIG_LUME_RENDER_SRAM_STRIPE_LINES > 0
    {
        unsigned lines = (unsigned)CONFIG_LUME_RENDER_SRAM_STRIPE_LINES;
        const uint32_t icaps = MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT;
        const size_t min_headroom = 49152u; /* leave >=48 KiB internal SRAM */
        static const unsigned fallbacks[] = { 8u, 4u };
        size_t sbytes = (size_t)OUT_FRAME_W * lines * sizeof(uint16_t);
        if (heap_caps_get_free_size(icaps) >= sbytes + min_headroom) {
            s_sram_buf = (uint16_t *)heap_caps_malloc(sbytes, icaps);
        }
        for (size_t fi = 0; s_sram_buf == NULL && fi < sizeof(fallbacks) / sizeof(fallbacks[0]); fi++) {
            if (lines <= fallbacks[fi]) continue;
            lines = fallbacks[fi];
            sbytes = (size_t)OUT_FRAME_W * lines * sizeof(uint16_t);
            if (heap_caps_get_free_size(icaps) >= sbytes + min_headroom || lines == 4u) {
                s_sram_buf = (uint16_t *)heap_caps_malloc(sbytes, icaps);
            }
        }
        if (s_sram_buf != NULL) {
            s_sram_cap_px = OUT_FRAME_W * (int32_t)lines;
            s_sram_cursor = 0;
            ESP_LOGI(TAG, "SRAM raster stripe ring=%u lines (%u B internal)",
                     lines, (unsigned)sbytes);
        } else {
            s_sram_cap_px = 0;
            ESP_LOGW(TAG, "SRAM raster stripe alloc failed; falling back to direct PSRAM");
        }
    }
#endif
    ESP_LOGI(TAG, "PSRAM pool=%u B (heap %u -> %u), frame=%ux%u RGB565",
             (unsigned)sizeof(*s_pool), (unsigned)s_heap_before,
             (unsigned)s_heap_after, OUT_FRAME_W, OUT_FRAME_H);
    s_dirty = true;
    s_frame_valid = false;
    s_frame_synced = false;
    s_full_dirty = true;
    s_layout_dirty = true;
    lume_damage_reset(&s_pending_damage);
#if !CONFIG_LUME_APP_TRANSITION_DISABLE
    lume_trans_init(&s_trans, CONFIG_LUME_APP_TRANSITION_MS, 500);
#endif
}

#if !CONFIG_LUME_APP_TRANSITION_DISABLE
/* r291: native snapshot crossfade. Captures the currently visible front buffer
 * into a single per-switch PSRAM buffer (480x480x2 = 460,800 B) and immediately
 * signals COVERED so the engine can tear down and boot the new app with zero
 * black flash. On allocation failure or invalid frame, degrades automatically
 * to the r46 black fade-in/fade-out path. */
static void transition_start_cover(void)
{
    int has_snap = 0;
    if (!s_frame_valid && s_trans.state != LUME_TRANS_HOLD_SNAP) {
        ESP_LOGW(TAG, "transition: snapshot failed (no rendered frame) -> black fallback");
    } else if (LUME_SNAPSHOT_FORCE_FAIL) {
        ESP_LOGW(TAG, "transition: snapshot failed (forced test hook) -> black fallback");
    } else {
        if (s_snap_buf == NULL) {
            s_snap_buf = (uint16_t *)heap_caps_malloc(OUT_FRAME_BYTES, MALLOC_CAP_SPIRAM);
        }
        if (s_snap_buf == NULL) {
            ESP_LOGW(TAG, "transition: snapshot failed (PSRAM alloc %u) -> black fallback",
                     (unsigned)OUT_FRAME_BYTES);
        } else {
            render_sync_frame_if_needed();
            if (s_trans.state == LUME_TRANS_REVEAL) {
                /* Interrupted mid-crossfade: capture the blended pixels on screen. */
                lume_render_blend_rgb565(s_snap_buf, s_pool->frame,
                                         s_trans.has_snapshot ? s_snap_buf : NULL,
                                         OUT_FRAME_PX, s_trans.alpha);
            } else if (s_trans.state == LUME_TRANS_COVER_BLACK) {
                lume_render_blend_rgb565(s_snap_buf, s_pool->frame, NULL,
                                         OUT_FRAME_PX, s_trans.alpha);
            } else if (s_trans.state == LUME_TRANS_HOLD_BLACK) {
                memset(s_snap_buf, 0, OUT_FRAME_BYTES);
            } else if (s_trans.state != LUME_TRANS_HOLD_SNAP) {
                memcpy(s_snap_buf, s_pool->frame, OUT_FRAME_BYTES);
            }
            has_snap = 1;
            ESP_LOGI(TAG, "transition: snapshot taken %ux%u (%u bytes)",
                     (unsigned)OUT_FRAME_W, (unsigned)OUT_FRAME_H,
                     (unsigned)OUT_FRAME_BYTES);
        }
    }
    if (!has_snap && s_snap_buf != NULL) {
        heap_caps_free(s_snap_buf);
        s_snap_buf = NULL;
    }
    int covered_now = lume_trans_on_cover(&s_trans, esp_timer_get_time(), has_snap);
    ESP_LOGI(TAG, "transition: overlay created (%dx%d) %s",
             OUT_FRAME_W, OUT_FRAME_H, has_snap ? "snapshot" : "black");
    if (covered_now) {
        if (s_transition_sink) s_transition_sink();
        ESP_LOGI(TAG, "transition: covered (%s)",
                 has_snap ? "snapshot ready" : "fade-in done");
    } else {
        s_force_commit = true;
    }
}
#endif

/* ---------------- wire record -> retained node model ---------------- */

static void set_text(uint16_t id, const char *src, uint16_t len)
{
    out_node_t *o = &s_pool->nodes[id];
    char *dst = o->text;
    uint16_t n = len < LUME_TEXT_LIMIT ? len : LUME_TEXT_LIMIT;
    if (o->node.utf8 == dst && strlen(dst) == n &&
        (n == 0 || (src && memcmp(dst, src, n) == 0))) {
        return;
    }
    if (src) memcpy(dst, src, n);
    dst[n] = '\0';
    if (o->node.utf8 == NULL ||
        o->node.w_mode != LUME_SIZE_PX || o->node.h_mode != LUME_SIZE_PX) {
        s_layout_dirty = true;
    }
    o->node.utf8 = dst;
    s_pool->node_dirty[id] = 1;
    s_dirty = true;
}

static void order_move_tail(uint16_t id)
{
    for (int i = 0; i < s_pool->order_count; i++) {
        if (s_pool->order[i] == id) {
            memmove(&s_pool->order[i], &s_pool->order[i + 1],
                    (size_t)(s_pool->order_count - i - 1));
            s_pool->order[s_pool->order_count - 1] = (uint8_t)id;
            return;
        }
    }
    if (s_pool->order_count < LUME_MAX_NODES)
        s_pool->order[s_pool->order_count++] = (uint8_t)id;
}

static int32_t anim_current_value(uint16_t id, uint8_t attr);

static void apply_attr(const lume_ui_msg_t *m)
{
    uint16_t id = m->node_id;
    if (id == 0 || id >= LUME_MAX_NODES || !s_pool->nodes[id].present) return;
    out_node_t *o = &s_pool->nodes[id];
    lume_layout_node_t *n = &o->node;
    int32_t v = m->value;
    bool continuous = m->attr == LUME_ATTR_X || m->attr == LUME_ATTR_Y ||
                      m->attr == LUME_ATTR_WIDTH || m->attr == LUME_ATTR_HEIGHT ||
                      m->attr == LUME_ATTR_OPACITY;
    if (!s_anim_applying && continuous && s_interp_ms > 0 &&
        !s_commit_suppress.active && s_frame_valid) {
        int64_t now_us = esp_timer_get_time();
        int32_t from = anim_current_value(id, m->attr);
        (void)lume_render_anim_sample(&s_anims, id, m->attr, now_us, &from);
        if (from != v && lume_render_anim_start(&s_anims, id, m->attr,
                from, v, s_interp_ms, LUME_EASE_LINEAR, 0u, now_us, 1u)) {
            if (m->attr == LUME_ATTR_OPACITY) o->opacity_render = 1u;
            return;
        }
    }
    if (!s_anim_applying && continuous)
        lume_render_anim_cancel(&s_anims, id, m->attr);
    switch (m->attr) {
        case LUME_ATTR_TEXT:
            set_text(id, m->text_heap ? m->text_heap : m->text, m->text_len);
            break;
        case LUME_ATTR_TEXT_COLOR: {
            uint16_t c = rgb565((uint32_t)v);
            if (o->fg == c) break;
            o->fg = c;
            s_pool->node_dirty[id] = 1; s_dirty = true;
            break;
        }
        case LUME_ATTR_TEXT_FONT:
            if (o->text_font_px == v && n->font != NULL) break;
            o->text_font_px = v;
            n->font = lume_font_for_size(v);
            n->intrinsic_w = n->intrinsic_h = 0;
            s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true;
            break;
        case LUME_ATTR_TEXT_ALIGN:
            if (o->text_align == (uint8_t)v) break;
            o->text_align = (uint8_t)v;
            s_pool->node_dirty[id] = 1; s_dirty = true;
            break;
        case LUME_ATTR_TEXT_LONG_MODE: {
            uint8_t tm = (uint8_t)(v == LUME_TEXT_LONG_DOTS ? LUME_TEXT_DOTS :
                                   v == LUME_TEXT_LONG_CLIP ? LUME_TEXT_CLIP :
                                   LUME_TEXT_WRAP);
            if (o->text_mode == tm && n->text_mode == (lume_text_mode_t)tm) break;
            o->text_mode = tm;
            n->text_mode = (lume_text_mode_t)tm;
            s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true;
            break;
        }
        case LUME_ATTR_BG_COLOR: {
            o->bg_hex = (uint32_t)v & 0xFFFFFFu;
            uint16_t c = rgb565(o->bg_hex);
            if (n->kind == LUME_LAYOUT_NODE_ARC) {
                if (o->arc_color == c) break;
                o->arc_color = c;
            } else {
                if (o->has_bg && o->bg == c) break;
                o->bg = c;
                o->has_bg = 1;
            }
            s_pool->node_dirty[id] = 1; s_dirty = true;
            break;
        }
        case LUME_ATTR_RADIUS: {
            uint16_t rad = (uint16_t)(v < 0 ? 0 : (v > 0xFFFF ? 0xFFFF : v));
            if (o->radius == rad) break;
            o->radius = rad;
            s_pool->node_dirty[id] = 1; s_dirty = true;
            break;
        }
        case LUME_ATTR_ARC_COLOR: {
            uint16_t c = rgb565((uint32_t)v);
            if (o->arc_color == c) break;
            o->arc_color = c;
            s_pool->node_dirty[id] = 1; s_dirty = true;
            break;
        }
        case LUME_ATTR_ARC_TRACK: {
            uint16_t c = rgb565((uint32_t)v);
            if (o->arc_track == c) break;
            o->arc_track = c;
            s_pool->node_dirty[id] = 1; s_dirty = true;
            break;
        }
        case LUME_ATTR_ARC_VALUE: {
            uint8_t av = (uint8_t)(v < 0 ? 0 : v > 100 ? 100 : v);
            if (o->arc_value == av) break;
            o->arc_value = av;
            s_pool->node_dirty[id] = 1; s_dirty = true;
            break;
        }
        case LUME_ATTR_ARC_START:
            if (o->arc_start == (int16_t)v) break;
            o->arc_start = (int16_t)v;
            s_pool->node_dirty[id] = 1; s_dirty = true;
            break;
        case LUME_ATTR_ARC_END:
            if (o->arc_end == (int16_t)v) break;
            o->arc_end = (int16_t)v;
            s_pool->node_dirty[id] = 1; s_dirty = true;
            break;
        case LUME_ATTR_ARC_THICKNESS: {
            uint8_t aw = (uint8_t)(v > 0 && v < 256 ? v : 8);
            if (o->arc_width == aw) break;
            o->arc_width = aw;
            s_pool->node_dirty[id] = 1; s_dirty = true;
            break;
        }
        case LUME_ATTR_WIDTH:
            if (n->w_mode == LUME_SIZE_PX && n->w_val == v) break;
            n->w_mode = LUME_SIZE_PX; n->w_val = v;
            s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true;
            break;
        case LUME_ATTR_HEIGHT:
            if (n->h_mode == LUME_SIZE_PX && n->h_val == v) break;
            n->h_mode = LUME_SIZE_PX; n->h_val = v;
            s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true;
            break;
        case LUME_ATTR_WIDTH_PCT: n->w_mode = LUME_SIZE_PCT; n->w_val = LUME_LAYOUT_PCT(v); s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true; break;
        case LUME_ATTR_HEIGHT_PCT: n->h_mode = LUME_SIZE_PCT; n->h_val = LUME_LAYOUT_PCT(v); s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true; break;
        case LUME_ATTR_WIDTH_AUTO: n->w_mode = LUME_SIZE_CONTENT; s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true; break;
        case LUME_ATTR_HEIGHT_AUTO: n->h_mode = LUME_SIZE_CONTENT; s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true; break;
        case LUME_ATTR_MIN_WIDTH: n->min_w = v; s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true; break;
        case LUME_ATTR_MAX_WIDTH: n->max_w = v; n->flags |= LUME_LAYOUT_F_HAS_MAX_W; s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true; break;
        case LUME_ATTR_MIN_HEIGHT: n->min_h = v; s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true; break;
        case LUME_ATTR_MAX_HEIGHT: n->max_h = v; n->flags |= LUME_LAYOUT_F_HAS_MAX_H; s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true; break;
        case LUME_ATTR_X:
            if (n->x == v) break;
            n->x = v;
            s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true;
            break;
        case LUME_ATTR_Y:
            if (n->y == v) break;
            n->y = v;
            s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true;
            break;
        case LUME_ATTR_TRANSLATE_X:
            n->translate_x = v;
            n->flags &= ~LUME_LAYOUT_F_TR_X_PCT;
            s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true;
            break;
        case LUME_ATTR_TRANSLATE_Y:
            n->translate_y = v;
            n->flags &= ~LUME_LAYOUT_F_TR_Y_PCT;
            s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true;
            break;
        case LUME_ATTR_TRANSLATE_X_PCT:
            n->translate_x = LUME_LAYOUT_PCT(v);
            n->flags |= LUME_LAYOUT_F_TR_X_PCT;
            s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true;
            break;
        case LUME_ATTR_TRANSLATE_Y_PCT:
            n->translate_y = LUME_LAYOUT_PCT(v);
            n->flags |= LUME_LAYOUT_F_TR_Y_PCT;
            s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true;
            break;
        case LUME_ATTR_VISIBLE: {
            uint8_t was_vis = (n->flags & LUME_LAYOUT_F_HIDDEN) ? 0u : 1u;
            uint8_t want_vis = v ? 1u : 0u;
            if (was_vis == want_vis) break;
            if (v) n->flags &= ~LUME_LAYOUT_F_HIDDEN;
            else n->flags |= LUME_LAYOUT_F_HIDDEN;
            if (v) n->hit_flags |= LUME_HIT_F_VISIBLE;
            else n->hit_flags &= ~LUME_HIT_F_VISIBLE;
            s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = s_hit_dirty = true;
            break;
        }
        case LUME_ATTR_IGNORE_LAYOUT:
            if (v) n->flags |= LUME_LAYOUT_F_IGNORE_LAYOUT;
            else n->flags &= ~LUME_LAYOUT_F_IGNORE_LAYOUT;
            s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true;
            break;
        case LUME_ATTR_PARENT:
            o->parent = (uint8_t)v;
            order_move_tail(id);
            s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = s_hit_dirty = true;
            break;
        case LUME_ATTR_FLEX_FLOW:
            n->display = LUME_DISPLAY_FLEX;
            n->flex_flow = (lume_layout_flow_t)v;
            s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true;
            break;
        case LUME_ATTR_FLEX_MAIN_ALIGN:
            n->justify_content = (lume_layout_main_align_t)v;
            s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true;
            break;
        case LUME_ATTR_FLEX_CROSS_ALIGN:
            n->align_items = v == LUME_FLEX_CROSS_STRETCH ? LUME_LAYOUT_CROSS_STRETCH :
                             (lume_layout_cross_align_t)v;
            s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true;
            break;
        case LUME_ATTR_FLEX_GROW: n->flex_grow = (uint8_t)(v > 0 ? v : 0); s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true; break;
        case LUME_ATTR_GAP: n->row_gap = n->col_gap = v; s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true; break;
        case LUME_ATTR_PADDING:
            n->pad_top = n->pad_right = n->pad_bottom = n->pad_left = v;
            s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true;
            break;
        case LUME_ATTR_PAD_TOP: n->pad_top = v; s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true; break;
        case LUME_ATTR_PAD_RIGHT: n->pad_right = v; s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true; break;
        case LUME_ATTR_PAD_BOTTOM: n->pad_bottom = v; s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true; break;
        case LUME_ATTR_PAD_LEFT: n->pad_left = v; s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true; break;
        case LUME_ATTR_MARGIN:
            n->margin_top = n->margin_right = n->margin_bottom = n->margin_left = v;
            s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true;
            break;
        case LUME_ATTR_MARGIN_TOP: n->margin_top = v; s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true; break;
        case LUME_ATTR_MARGIN_RIGHT: n->margin_right = v; s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true; break;
        case LUME_ATTR_MARGIN_BOTTOM: n->margin_bottom = v; s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true; break;
        case LUME_ATTR_MARGIN_LEFT: n->margin_left = v; s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true; break;
        case LUME_ATTR_BORDER_WIDTH: n->border_width = v; s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true; break;
        case LUME_ATTR_BORDER_COLOR:
            o->border_color = rgb565((uint32_t)v);
            s_pool->node_dirty[id] = 1; s_dirty = true;
            break;
        case LUME_ATTR_ALIGN:
            if (v >= 0 && v <= LUME_ALIGN_OUT_RIGHT_BOTTOM) {
                n->align = (lume_layout_anchor_t)v;
                n->flags |= LUME_LAYOUT_F_HAS_ALIGN;
                s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true;
            }
            break;
        case LUME_ATTR_ALIGN_TARGET:
            o->align_target_wire = v > 0 && v < LUME_MAX_NODES ? v : 0;
            n->align_target = LUME_LAYOUT_NONE;
            s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true;
            break;
        case LUME_ATTR_ALIGN_OFS_X: n->align_ofs_x = v; s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true; break;
        case LUME_ATTR_ALIGN_OFS_Y: n->align_ofs_y = v; s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = true; break;
        case LUME_ATTR_SCROLL_DIR:
            n->scroll_dir = (uint8_t)(v == 1 ? LUME_HIT_DIR_VERT :
                                      v == 2 ? LUME_HIT_DIR_HOR : 0);
            if (v) n->hit_flags |= LUME_HIT_F_SCROLLABLE;
            else n->hit_flags &= ~LUME_HIT_F_SCROLLABLE;
            s_hit_dirty = true;
            s_layout_dirty = true;
            break;
        case LUME_ATTR_SCROLL_Y: n->scroll_y = v; s_pool->node_dirty[id] = 1; s_layout_dirty = true; s_dirty = s_hit_dirty = true; break;
        case LUME_ATTR_OPACITY: {
            uint8_t opa = (uint8_t)(v < 0 ? 0 : v > 255 ? 255 : v);
            if (o->opacity == opa) break;
            o->opacity = opa;
            s_pool->node_dirty[id] = 1; s_dirty = true;
            break;
        }
        default:
            /* Border colour, opacity and animation-related attrs are accepted
             * but do not affect the current raster; see KNOWN-SIMPLIFICATIONS. */
            break;
    }
}

static int32_t anim_current_value(uint16_t id, uint8_t attr)
{
    const out_node_t *o = &s_pool->nodes[id];
    const lume_layout_node_t *n = &o->node;
    switch (attr) {
        case LUME_ATTR_X: return n->x;
        case LUME_ATTR_Y: return n->y;
        case LUME_ATTR_WIDTH:
            return n->w_mode == LUME_SIZE_PX ? n->w_val :
                   s_pool->prev_rect[id].w;
        case LUME_ATTR_HEIGHT:
            return n->h_mode == LUME_SIZE_PX ? n->h_val :
                   s_pool->prev_rect[id].h;
        case LUME_ATTR_OPACITY: return o->opacity;
        case LUME_ATTR_BG_COLOR: return (int32_t)o->bg_hex;
        default: return 0;
    }
}

static void apply_animate(const lume_ui_msg_t *m)
{
    uint16_t id = m->node_id;
    if (id == 0 || id >= LUME_MAX_NODES || !s_pool->nodes[id].present ||
        m->duration_ms == 0 || m->easing > LUME_EASE_IN_OUT ||
        (m->attr != LUME_ATTR_X && m->attr != LUME_ATTR_Y &&
         m->attr != LUME_ATTR_WIDTH && m->attr != LUME_ATTR_HEIGHT &&
         m->attr != LUME_ATTR_OPACITY && m->attr != LUME_ATTR_BG_COLOR)) return;
    int64_t now_us = esp_timer_get_time();
    int32_t from = m->from;
    if (!m->has_from && !lume_render_anim_sample(&s_anims, id, m->attr,
                                                   now_us, &from))
        from = anim_current_value(id, m->attr);
    if (!lume_render_anim_start(&s_anims, id, m->attr, from, m->to,
                                m->duration_ms, m->easing, m->token,
                                now_us, 0u)) {
        ESP_LOGW(TAG, "animation table full; node=%u attr=%u", id, m->attr);
        return;
    }
    if (m->attr == LUME_ATTR_OPACITY) s_pool->nodes[id].opacity_render = 1u;
    lume_ui_msg_t set = {0};
    set.node_id = id;
    set.attr = m->attr;
    set.value = from;
    s_anim_applying = true;
    apply_attr(&set);
    s_anim_applying = false;
}

static void anim_step(int64_t now_us)
{
    if (!lume_render_anim_has_active(&s_anims)) return;
    lume_render_anim_update_t updates[LUME_RENDER_ANIM_MAX];
    uint32_t tokens[LUME_RENDER_ANIM_MAX];
    size_t token_count = 0;
    size_t count = lume_render_anim_step(&s_anims, now_us, updates,
                                         LUME_RENDER_ANIM_MAX, tokens,
                                         LUME_RENDER_ANIM_MAX, &token_count);
    s_anim_applying = true;
    for (size_t i = 0; i < count; i++) {
        lume_ui_msg_t set = {0};
        set.node_id = updates[i].node_id;
        set.attr = updates[i].attr;
        set.value = updates[i].value;
        apply_attr(&set);
    }
    s_anim_applying = false;
    for (size_t i = 0; i < token_count; i++)
        if (s_anim_sink) s_anim_sink(tokens[i]);
}

static void apply_create(const lume_ui_msg_t *m)
{
    uint16_t id = m->node_id;
    if (id == 0 || id >= LUME_MAX_NODES) return;
    out_node_t *o = &s_pool->nodes[id];
    lume_render_anim_cancel_node(&s_anims, id);
    if (s_pool->prev_visible[id]) {
        damage_add_dirty(&s_pending_damage, &s_pool->prev_bbox[id]);
        s_pool->prev_visible[id] = 0;
        s_pool->prev_z[id] = -1;
    }
    canvas_release(id);   /* also frees retained sprites of this canvas */
    image_release(id);
    memset(o, 0, sizeof(*o));
    lume_damage_reset(&s_pool->canvas_dirty[id]);
    s_pool->node_dirty[id] = 1;
    lume_layout_node_init(&o->node);
    o->present = 1;
    o->parent = (uint8_t)m->parent_id;
    o->fg = OUT_WHITE;
    o->border_color = rgb565(0xEEEEEEu); /* lv_palette_lighten(GREY,2) */
    o->opacity = 255;
    o->arc_start = 135;
    o->arc_end = 45;
    o->arc_width = 8;
    o->arc_track = rgb565(0x1B3145u);
    o->arc_color = rgb565(0x34D399u);
    o->text_font_px = 14;
    o->node.node_id = id;
    o->node.kind = (lume_layout_kind_t)m->kind;
    o->node.font = lume_font_for_size(14);
    o->node.text_mode = LUME_TEXT_WRAP;
    o->node.hit_flags = LUME_HIT_F_VISIBLE | LUME_HIT_F_BUBBLE;
    order_move_tail(id);
    if (m->kind == LUME_NODE_CANVAS) {
        int32_t w = m->from, h = m->to;
        if (w > 0 && h > 0 && w <= OUT_FRAME_W && h <= OUT_FRAME_H &&
            s_canvas_bytes + (size_t)w * h * 2u <= OUT_CANVAS_CAP) {
            o->canvas = (uint16_t *)heap_caps_malloc((size_t)w * h * 2u, MALLOC_CAP_SPIRAM);
            if (o->canvas) {
                memset(o->canvas, 0, (size_t)w * h * 2u);
                o->canvas_w = w; o->canvas_h = h;
                s_canvas_bytes += (size_t)w * h * 2u;
                o->node.w_mode = LUME_SIZE_PX; o->node.w_val = w;
                o->node.h_mode = LUME_SIZE_PX; o->node.h_val = h;
            }
        }
        if (!o->canvas) ESP_LOGW(TAG, "canvas id=%u alloc failed/deferred", (unsigned)id);
    }
    s_layout_dirty = true;
    s_dirty = s_hit_dirty = true;
}

static void apply_remove(uint16_t id)
{
    if (id == 0 || id >= LUME_MAX_NODES || !s_pool->nodes[id].present) return;
    lume_render_anim_cancel_node(&s_anims, id);
    if (s_pool->prev_visible[id]) {
        damage_add_dirty(&s_pending_damage, &s_pool->prev_bbox[id]);
        s_pool->prev_visible[id] = 0;
        s_pool->prev_z[id] = -1;
    }
    s_pool->node_dirty[id] = 0;
    lume_damage_reset(&s_pool->canvas_dirty[id]);
    image_release(id);
    s_pool->nodes[id].present = 0;
    for (uint16_t child = 1; child < LUME_MAX_NODES; child++) {
        if (s_pool->nodes[child].present && s_pool->nodes[child].parent == id)
            apply_remove(child);
    }
    canvas_release(id);
    memset(&s_pool->nodes[id], 0, sizeof(s_pool->nodes[id]));
    for (int i = 0; i < s_pool->order_count; i++) {
        if (s_pool->order[i] == id) {
            memmove(&s_pool->order[i], &s_pool->order[i + 1],
                    (size_t)(s_pool->order_count - i - 1));
            s_pool->order_count--;
            break;
        }
    }
    s_layout_dirty = true;
    s_dirty = s_hit_dirty = true;
}

/* Returns true when m->image_pixels was consumed: ownership moved into the
 * output layer (which frees it on replace/remove/reset). False means the drain
 * still owns the payload and must free it exactly as the pre-r297 leak guard
 * did. Only the consuming cases below return true. */
bool lume_render_output_apply(const lume_ui_msg_t *m)
{
    if (s_pool == NULL || m == NULL) return false;
    switch (m->op) {
        case LUME_OP_RESET:
            lume_render_anim_reset(&s_anims);
            s_interp_ms = 0;
            lume_render_suppress_begin(&s_commit_suppress, esp_timer_get_time());
            for (int i = 1; i < LUME_MAX_NODES; i++) {
                canvas_release((uint16_t)i);  /* canvas + retained sprites */
                image_release((uint16_t)i);
            }
            memset(&s_pool->nodes[1], 0, sizeof(out_node_t) * (LUME_MAX_NODES - 1));
            memset(s_pool->prev_visible, 0, sizeof(s_pool->prev_visible));
            memset(s_pool->node_dirty, 0, sizeof(s_pool->node_dirty));
            memset(s_pool->canvas_dirty, 0, sizeof(s_pool->canvas_dirty));
            for (int i = 0; i < LUME_MAX_NODES; i++) s_pool->prev_z[i] = -1;
            s_pool->order_count = 0;
            memset(&s_ptr, 0, sizeof(s_ptr));
            lume_damage_reset(&s_pending_damage);
            s_frame_valid = false;
            s_frame_synced = false;
            s_full_dirty = true;
            s_layout_dirty = true;
            s_dirty = s_hit_dirty = true;
            break;
        case LUME_OP_CREATE: apply_create(m); break;
        case LUME_OP_SET_ATTR: apply_attr(m); break;
        case LUME_OP_ANIMATE: apply_animate(m); break;
        case LUME_OP_ANIMATE_CANCEL:
            (void)lume_render_anim_cancel(&s_anims, m->node_id, m->attr);
            break;
        case LUME_OP_INTERP_CONFIG:
            if (m->value >= 0 && m->value <= 1000) {
                s_interp_ms = (uint16_t)m->value;
                if (s_interp_ms == 0) {
                    for (int i = 0; i < LUME_RENDER_ANIM_MAX; i++) {
                        lume_render_anim_slot_t *slot = &s_anims.slots[i];
                        if (slot->active && slot->is_interp)
                            (void)lume_render_anim_cancel(&s_anims,
                                slot->node_id, slot->attr);
                    }
                }
            }
            break;
        case LUME_OP_REMOVE: apply_remove(m->node_id); break;
        case LUME_OP_SET_PRESS:
            if (m->node_id > 0 && m->node_id < LUME_MAX_NODES) {
                s_pool->nodes[m->node_id].node.hit_flags |= LUME_HIT_F_CLICKABLE | LUME_HIT_F_PRESS;
                s_hit_dirty = true;
                s_layout_dirty = true;
            }
            break;
        case LUME_OP_SET_GESTURE:
            if (m->node_id < LUME_MAX_NODES) {
                s_pool->nodes[m->node_id].node.hit_flags |= LUME_HIT_F_CLICKABLE | LUME_HIT_F_GESTURE;
                s_hit_dirty = true;
                s_layout_dirty = true;
            }
            break;
        case LUME_OP_CANVAS_DRAW: {
            uint16_t id = m->node_id;
            out_node_t *o = id < LUME_MAX_NODES ? &s_pool->nodes[id] : NULL;
            if (!o || !o->canvas) break;
            uint16_t c = rgb565((uint32_t)m->value);
            int32_t x = m->from, y = m->to, a = (int32_t)m->duration_ms, b = (int32_t)m->token;
            lume_raster_surf_t surf = {.px = o->canvas, .w = o->canvas_w,
                                       .h = o->canvas_h, .stride = (uint32_t)o->canvas_w};
            lume_raster_set_color(&surf, c);
            switch (m->attr) {
                case LUME_DRAW_CLEAR:
                    lume_raster_fill_rect(&surf, 0, 0, o->canvas_w, o->canvas_h);
                    if (o->static_layer) {
                        o->static_layer->valid = 0u;
                        o->static_layer->restored = 0u;
                        o->static_layer->has_commit_bands = 0u;
                    }
                    break;
                case LUME_DRAW_RECT:
                    lume_raster_fill_rect(&surf, x, y, a, b);
                    if (a > 0 && b > 0) static_layer_record_dyn(o, x, y, x + a, y + b);
                    break;
                case LUME_DRAW_LINE: {
                    lume_raster_line(&surf, x, y, a, b, m->draw_width);
                    int32_t ext = ((m->draw_width > 0 ? m->draw_width - 1 : 0) >> 1) + 2;
                    int32_t lx0 = (x < a ? x : a) - ext, ly0 = (y < b ? y : b) - ext;
                    int32_t lx1 = (x > a ? x : a) + ext + 1, ly1 = (y > b ? y : b) + ext + 1;
                    static_layer_record_dyn(o, lx0, ly0, lx1, ly1);
                    break;
                }
                case LUME_DRAW_CIRCLE: {
                    lume_raster_ring(&surf, x, y, a, m->draw_width);
                    int32_t ext = a + ((m->draw_width > 0 ? m->draw_width - 1 : 0) >> 1) + 2;
                    static_layer_record_dyn(o, x - ext, y - ext, x + ext + 1, y + ext + 1);
                    break;
                }
                case LUME_DRAW_ARC: {
                    lume_raster_arc(&surf, x, y, (int32_t)m->image_w, a, b, m->draw_width);
                    int32_t ext = (int32_t)m->image_w + ((m->draw_width > 0 ? m->draw_width - 1 : 0) >> 1) + 2;
                    static_layer_record_dyn(o, x - ext, y - ext, x + ext + 1, y + ext + 1);
                    break;
                }
                case LUME_DRAW_FILL_CIRCLE:
                    lume_raster_fill_circle(&surf, x, y, a);
                    static_layer_record_dyn(o, x - a - 2, y - a - 2, x + a + 3, y + a + 3);
                    break;
                case LUME_DRAW_FILL_ELLIPSE:
                    lume_raster_fill_ellipse(&surf, x, y, a, b);
                    static_layer_record_dyn(o, x - a - 2, y - b - 2, x + a + 3, y + b + 3);
                    break;
                case LUME_DRAW_ELLIPSE: {
                    lume_raster_ellipse_ring(&surf, x, y, a, b, m->draw_width);
                    int32_t hw = ((m->draw_width > 0 ? m->draw_width - 1 : 0) >> 1) + 2;
                    static_layer_record_dyn(o, x - a - hw, y - b - hw, x + a + hw + 1, y + b + hw + 1);
                    break;
                }
                case LUME_DRAW_TEXT: {
                    lume_draw_cmd_t cmd = {0};
                    cmd.kind = LUME_RKIND_TEXT;
                    cmd.x = x; cmd.y = y; cmd.w = o->canvas_w; cmd.h = o->canvas_h;
                    cmd.font = lume_font_for_size((int)o->text_font_px);
                    cmd.utf8 = m->text_heap ? m->text_heap : m->text;
                    cmd.color = c;
                    lume_render_draw_text(o->canvas, o->canvas_w, o->canvas_h,
                                          (uint32_t)o->canvas_w, &cmd);
                    static_layer_record_dyn(o, x, y, o->canvas_w, y + 32);
                    break;
                }
                default: break;
            }
            break;
        }
        case LUME_OP_CANVAS_BATCH: {
            uint16_t id = m->node_id;
            out_node_t *o = id < LUME_MAX_NODES ? &s_pool->nodes[id] : NULL;
            if (!o || !o->canvas || !m->image_pixels || m->image_w > LUME_CANVAS_BATCH_MAX) break;
            lume_raster_surf_t surf = {.px = o->canvas, .w = o->canvas_w,
                                       .h = o->canvas_h, .stride = (uint32_t)o->canvas_w};
            const lume_canvas_line_t *line = (const lume_canvas_line_t *)m->image_pixels;
            for (uint16_t i = 0; i < m->image_w; i++, line++) {
                lume_raster_set_color(&surf, rgb565(line->color));
                lume_raster_line(&surf, line->x1, line->y1, line->x2, line->y2, line->width);
                if (o->static_layer && o->static_layer->valid) {
                    int32_t ext = ((line->width > 0 ? line->width - 1 : 0) >> 1) + 2;
                    int32_t lx0 = (line->x1 < line->x2 ? line->x1 : line->x2) - ext;
                    int32_t ly0 = (line->y1 < line->y2 ? line->y1 : line->y2) - ext;
                    int32_t lx1 = (line->x1 > line->x2 ? line->x1 : line->x2) + ext + 1;
                    int32_t ly1 = (line->y1 > line->y2 ? line->y1 : line->y2) + ext + 1;
                    static_layer_record_dyn(o, lx0, ly0, lx1, ly1);
                }
            }
            break;
        }
        case LUME_OP_CANVAS_INVALIDATE: {
            uint16_t id = m->node_id;
            if (id == 0 || id >= LUME_MAX_NODES || !s_pool->nodes[id].present) break;
            out_node_t *o = &s_pool->nodes[id];
            out_static_layer_t *sl = o->static_layer;
            if (!m->kind) {
                if (sl) {
                    lume_damage_bands_reset(&sl->dirty_since_commit);
                    lume_damage_bands_reset(&sl->commit_bands);
                    sl->has_commit_bands = 0u;
                    sl->restored = 0u;
                }
                s_pool->node_dirty[id] = 1;
                s_dirty = true;
            } else if (o->canvas) {
                if (sl && sl->valid && sl->restored) {
                    /* r298: stage exact tracked dynamic dirty bands once per
                     * frame; subsequent partial invalidates from the same
                     * onDraw see empty dirty_since_commit and avoid split commits. */
                    if (sl->dirty_since_commit.count > 0) {
                        lume_damage_bands_union(&sl->commit_bands,
                                                &sl->dirty_since_commit,
                                                o->canvas_w, o->canvas_h);
                        lume_damage_bands_reset(&sl->dirty_since_commit);
                        sl->has_commit_bands = 1u;
                        s_dirty = true;
                    }
                } else {
                    int32_t x = m->from, y = m->to;
                    int32_t rw = (int32_t)m->duration_ms, rh = (int32_t)m->token;
                    lume_damage_add(&s_pool->canvas_dirty[id], x, y, x + rw, y + rh,
                                    o->canvas_w, o->canvas_h);
                    s_dirty = true;
                }
            } else {
                s_dirty = true;
            }
            break;
        }
        /* r297: owned RGB565 / RGB565A8 image payload. The prelude always
         * supplies explicit style width/height for Image(), so the layout rect
         * is the destination; the intrinsic w/h are kept for the blit source. */
        case LUME_OP_IMAGE_SOURCE: {
            uint16_t id = m->node_id;
            if (id == 0 || id >= LUME_MAX_NODES || !m->image_pixels ||
                !s_pool->nodes[id].present || m->image_w == 0 || m->image_h == 0) break;
            if ((size_t)m->image_w * m->image_h > OUT_FRAME_PX) break;
            out_node_t *o = &s_pool->nodes[id];
            image_release(id);
            o->image = (uint16_t *)m->image_pixels;
            o->image_w = m->image_w;
            o->image_h = m->image_h;
            o->image_alpha = m->image_alpha ? 1u : 0u;
            s_pool->node_dirty[id] = 1;
            s_dirty = s_hit_dirty = true;
            return true;   /* ownership transferred to the output layer */
        }
        case LUME_OP_CANVAS_SPRITE_DEFINE: {
            uint16_t id = m->node_id;
            uint16_t *px = (uint16_t *)m->image_pixels;
            uint16_t w = m->image_w, h = m->image_h;
            uint8_t slot = m->attr;
            if (id == 0 || id >= LUME_MAX_NODES || !s_pool->nodes[id].present ||
                !s_pool->nodes[id].canvas || !px || w == 0 || h == 0 ||
                slot >= LUME_CANVAS_SPRITES) {
                ESP_LOGE(TAG, "sprite define id=%u slot=%u %ux%u rejected",
                         (unsigned)id, (unsigned)slot, (unsigned)w, (unsigned)h);
                break;   /* drain frees the rejected payload */
            }
            out_sprite_t *sp = &s_pool->sprites[id][slot];
            if (sp->px) {   /* re-defining a slot replaces (and frees) the old one */
                s_sprite_bytes -= (size_t)sp->w * sp->h * 2u;
                heap_caps_free(sp->px);
                sp->px = NULL;
            }
            size_t bytes = (size_t)w * h * 2u;
            if (bytes > LUME_CANVAS_SPRITE_BUDGET - s_sprite_bytes) {
                ESP_LOGE(TAG, "sprite budget exceeded (%u + %u > %u), sprite dropped",
                         (unsigned)s_sprite_bytes, (unsigned)bytes,
                         (unsigned)LUME_CANVAS_SPRITE_BUDGET);
                break;   /* drain frees the over-budget payload */
            }
            sp->px = px;
            sp->w = w;
            sp->h = h;
            s_sprite_bytes += bytes;
            return true;   /* ownership transferred to the sprite pool */
        }
        case LUME_OP_CANVAS_SPRITE_DRAW: {
            uint16_t id = m->node_id;
            out_node_t *o = id < LUME_MAX_NODES ? &s_pool->nodes[id] : NULL;
            if (!o || !o->canvas) break;
            uint8_t slot = m->attr;
            if (slot >= LUME_CANVAS_SPRITES) break;
            out_sprite_t *sp = &s_pool->sprites[id][slot];
            if (!sp->px) break;
            lume_raster_surf_t surf = {.px = o->canvas, .w = o->canvas_w,
                                       .h = o->canvas_h, .stride = (uint32_t)o->canvas_w};
            lume_raster_blit(&surf, sp->px, sp->w, sp->h,
                             m->from, m->to, (int32_t)m->token);
            static_layer_record_dyn(o, m->from, m->to,
                                    m->from + (int32_t)sp->w,
                                    m->to + (int32_t)sp->h);
            /* Like CANVAS_DRAW, publication comes from the app's INVALIDATE. */
            break;
        }
        /* r303: retained paths. DEFINE takes ownership under the shared
         * LUME_CANVAS_PATH_BUDGET; DRAW replays from C into the canvas as a
         * dynamic draw (never frozen into the static-layer snapshot). */
        case LUME_OP_CANVAS_PATH_DEFINE: {
            uint16_t id = m->node_id;
            lume_canvas_line_t *lines = (lume_canvas_line_t *)m->image_pixels;
            uint16_t count = m->image_w;
            uint8_t slot = m->attr;
            if (id == 0 || id >= LUME_MAX_NODES || !s_pool->nodes[id].present ||
                !s_pool->nodes[id].canvas || !lines || count == 0 ||
                count > LUME_CANVAS_PATH_SEG_MAX || slot >= LUME_CANVAS_PATHS) {
                ESP_LOGE(TAG, "path define id=%u slot=%u count=%u rejected",
                         (unsigned)id, (unsigned)slot, (unsigned)count);
                break;   /* drain frees the rejected payload */
            }
            out_path_t *p = &s_pool->paths[id][slot];
            if (p->lines) {
                s_path_bytes -= (size_t)p->count * sizeof(lume_canvas_line_t);
                heap_caps_free(p->lines);
                p->lines = NULL;
                p->count = 0;
            }
            size_t bytes = (size_t)count * sizeof(lume_canvas_line_t);
            if (bytes > LUME_CANVAS_PATH_BUDGET - s_path_bytes) {
                ESP_LOGE(TAG, "path budget exceeded (%u + %u > %u), path dropped",
                         (unsigned)s_path_bytes, (unsigned)bytes,
                         (unsigned)LUME_CANVAS_PATH_BUDGET);
                break;   /* drain frees the over-budget payload */
            }
            p->lines = lines;
            p->count = count;
            s_path_bytes += bytes;
            return true;   /* ownership transferred to the path pool */
        }
        case LUME_OP_CANVAS_PATH_DRAW: {
            uint16_t id = m->node_id;
            out_node_t *o = id < LUME_MAX_NODES ? &s_pool->nodes[id] : NULL;
            if (!o || !o->canvas) break;
            uint8_t slot = m->attr;
            if (slot >= LUME_CANVAS_PATHS) break;
            out_path_t *p = &s_pool->paths[id][slot];
            if (!p->lines || p->count == 0) break;
            int32_t dx = m->from, dy = m->to;
            lume_raster_surf_t surf = {.px = o->canvas, .w = o->canvas_w,
                                       .h = o->canvas_h, .stride = (uint32_t)o->canvas_w};
            for (uint16_t i = 0; i < p->count; i++) {
                const lume_canvas_line_t *line = &p->lines[i];
                int32_t x1 = line->x1 + dx, y1 = line->y1 + dy;
                int32_t x2 = line->x2 + dx, y2 = line->y2 + dy;
                lume_raster_set_color(&surf, rgb565(line->color));
                lume_raster_line(&surf, x1, y1, x2, y2, line->width);
                int32_t ext = ((line->width > 0 ? line->width - 1 : 0) >> 1) + 2;
                static_layer_record_dyn(o,
                    (x1 < x2 ? x1 : x2) - ext, (y1 < y2 ? y1 : y2) - ext,
                    (x1 > x2 ? x1 : x2) + ext + 1, (y1 > y2 ? y1 : y2) + ext + 1);
            }
            break;   /* publication still comes from the app's INVALIDATE */
        }
        /* r303: raycast frame descriptor is engine-owned; the drain frees it
         * after apply. BARRIER is signaled by the drain before that free, so
         * the engine never deadlocks (r286 semantics, unchanged). */
        case LUME_OP_RAYCAST_RENDER: {
            uint16_t id = m->node_id;
            out_node_t *o = (id > 0 && id < LUME_MAX_NODES && s_pool->nodes[id].present)
                            ? &s_pool->nodes[id] : NULL;
            lume_raycast_frame_t *frame = (lume_raycast_frame_t *)m->image_pixels;
            if (!o || !o->canvas || !frame || !frame->map) break;
            if ((size_t)o->canvas_w * (size_t)o->canvas_h >
                CONFIG_LUME_RAYCAST_FRAME_MAX_PX) {
                ESP_LOGE(TAG, "raycast frame %dx%d over %u px cap, dropped",
                         (int)o->canvas_w, (int)o->canvas_h,
                         (unsigned)CONFIG_LUME_RAYCAST_FRAME_MAX_PX);
                break;
            }
            /* Same output contract as the LVGL path: the pure-C core writes
             * straight into the canvas surface, map/textures stay borrowed. */
            frame->pixels = o->canvas;
            frame->width = o->canvas_w;
            frame->height = o->canvas_h;
            frame->stride = o->canvas_w;
            frame->quality = CONFIG_LUME_RAYCAST_QUALITY;
            lume_raycast_render(frame);
            /* Full-surface redraw: keep the r298 zero-ghost invariant even if
             * an app later freezes a static sub-layer on this canvas. */
            static_layer_record_dyn(o, 0, 0, o->canvas_w, o->canvas_h);
            break;
        }
        case LUME_OP_CANVAS_LAYER_FREEZE: {
            uint16_t id = m->node_id;
            out_node_t *o = (id > 0 && id < LUME_MAX_NODES && s_pool->nodes[id].present)
                            ? &s_pool->nodes[id] : NULL;
            if (!o || !o->canvas) break;
            if (m->attr == LUME_CANVAS_LAYER_OP_FREEZE) {
                int32_t rx = 0, ry = 0, rw = o->canvas_w, rh = o->canvas_h;
                if (m->duration_ms > 0u && m->token > 0u) {
                    rx = m->from < 0 ? 0 : m->from;
                    ry = m->to < 0 ? 0 : m->to;
                    int32_t rx1 = m->from + (int32_t)m->duration_ms;
                    int32_t ry1 = m->to + (int32_t)m->token;
                    if (rx1 > o->canvas_w) rx1 = o->canvas_w;
                    if (ry1 > o->canvas_h) ry1 = o->canvas_h;
                    rw = rx1 - rx;
                    rh = ry1 - ry;
                }
                if (rw <= 0 || rh <= 0) break;
                size_t bytes = (size_t)rw * (size_t)rh * sizeof(uint16_t);
                out_static_layer_t *sl = o->static_layer;
                if (!sl || !sl->px || sl->w != rw || sl->h != rh) {
                    static_layer_release(id);
                    if (bytes > LUME_CANVAS_STATIC_BUDGET - s_static_bytes) {
                        ESP_LOGW(TAG, "static layer id=%u %dx%d (%u B) over budget (%u/%u)",
                                 (unsigned)id, (int)rw, (int)rh, (unsigned)bytes,
                                 (unsigned)s_static_bytes, (unsigned)LUME_CANVAS_STATIC_BUDGET);
                        break;
                    }
                    sl = (out_static_layer_t *)heap_caps_malloc(sizeof(*sl), MALLOC_CAP_SPIRAM);
                    if (!sl) break;
                    memset(sl, 0, sizeof(*sl));
                    sl->px = (uint16_t *)heap_caps_malloc(bytes, MALLOC_CAP_SPIRAM);
                    if (!sl->px) {
                        heap_caps_free(sl);
                        ESP_LOGW(TAG, "static layer id=%u PSRAM alloc failed (%u B)",
                                 (unsigned)id, (unsigned)bytes);
                        break;
                    }
                    sl->w = rw;
                    sl->h = rh;
                    s_static_bytes += bytes;
                    o->static_layer = sl;
                }
                sl->x = rx;
                sl->y = ry;
                if (rx == 0 && rw == o->canvas_w) {
                    memcpy(sl->px, o->canvas + (size_t)ry * (size_t)o->canvas_w, bytes);
                } else {
                    size_t row_bytes = (size_t)rw * sizeof(uint16_t);
                    for (int32_t yy = 0; yy < rh; yy++) {
                        memcpy(sl->px + (size_t)yy * (size_t)rw,
                               o->canvas + (size_t)(ry + yy) * (size_t)o->canvas_w + rx,
                               row_bytes);
                    }
                }
                lume_damage_bands_reset(&sl->live_dyn);
                lume_damage_bands_reset(&sl->dirty_since_commit);
                lume_damage_bands_reset(&sl->commit_bands);
                sl->valid = 1u;
                sl->restored = 0u;
                sl->has_commit_bands = 0u;
                ESP_LOGI(TAG, "static layer id=%u frozen (%d,%d %dx%d, %u B PSRAM)",
                         (unsigned)id, (int)rx, (int)ry, (int)rw, (int)rh, (unsigned)bytes);
            } else if (m->attr == LUME_CANVAS_LAYER_OP_RESTORE) {
                static_layer_restore(o);
            } else if (m->attr == LUME_CANVAS_LAYER_OP_INVALIDATE) {
                static_layer_release(id);
                s_pool->node_dirty[id] = 1;
                s_dirty = true;
            }
            break;
        }
        case LUME_OP_FIRSTFRAME:
            if (lume_render_suppress_end(&s_commit_suppress))
                ESP_LOGI(TAG, "eval commit suppression: skipped=%u",
                         (unsigned)s_commit_suppress.suppressed_commits);
            lume_perf_switch_firstframe((int64_t)m->token);
            s_dirty = true;
            s_force_commit = true;
#if !CONFIG_LUME_APP_TRANSITION_DISABLE
            if (lume_trans_on_firstframe(&s_trans, esp_timer_get_time())) {
                s_full_dirty = true;
            }
#endif
            break;
#if !CONFIG_LUME_APP_TRANSITION_DISABLE
        case LUME_OP_TRANSITION_COVER:
            transition_start_cover();
            break;
#endif
        default: break;
    }
    return false;   /* payload not consumed: drain keeps the existing free path */
}

/* ---------------- draw-list expansion ---------------- */

static void apply_cmd_clip(lume_draw_cmd_t *c,
                           int32_t rx0, int32_t ry0, int32_t rx1, int32_t ry1,
                           const lume_render_dirty_t *nc)
{
    if (!nc || !nc->valid) return;
    if (nc->x0 <= 0 && nc->y0 <= 0 &&
        nc->x1 >= OUT_FRAME_W && nc->y1 >= OUT_FRAME_H) {
        return;
    }
    if (nc->x0 > rx0 || nc->y0 > ry0 || nc->x1 < rx1 || nc->y1 < ry1) {
        c->clip_x0 = nc->x0;
        c->clip_y0 = nc->y0;
        c->clip_x1 = nc->x1;
        c->clip_y1 = nc->y1;
        c->has_clip = 1u;
    }
}

static void push_rect(const lume_layout_rect_t *r, uint16_t color, int32_t radius,
                      uint8_t opacity, const lume_render_dirty_t *nc)
{
    lume_draw_cmd_t c = {0};
    c.kind = radius > 0 ? LUME_DRAW_ROUNDED_RECT : LUME_RKIND_RECT;
    c.x = r->x; c.y = r->y; c.w = r->w; c.h = r->h;
    c.radius = radius; c.color = color;
    c.opacity = opacity == 255 ? 0u : (uint16_t)(opacity * 256u / 255u + 1u);
    apply_cmd_clip(&c, r->x, r->y, r->x + r->w, r->y + r->h, nc);
    if (lume_render_push(&s_list, c) != 0)
        ESP_LOGW(TAG, "draw list full (%u cmds)", OUT_CMDS);
}

/* r307: border stroke and LVGL-default button drop shadow. Both reuse the
 * r306 per-command scissor, so they are clipped by the parent node chain and
 * the current dirty band exactly like every other primitive. */
static void push_border(const lume_layout_rect_t *r, uint16_t color, int32_t radius,
                        int32_t bw, uint8_t opacity, const lume_render_dirty_t *nc)
{
    if (bw <= 0) return;
    lume_draw_cmd_t c = {0};
    c.kind = LUME_DRAW_BORDER;
    c.x = r->x; c.y = r->y; c.w = r->w; c.h = r->h;
    c.radius = radius; c.color = color; c.border_width = bw;
    c.opacity = opacity == 255 ? 0u : (uint16_t)(opacity * 256u / 255u + 1u);
    apply_cmd_clip(&c, r->x, r->y, r->x + r->w, r->y + r->h, nc);
    if (lume_render_push(&s_list, c) != 0)
        ESP_LOGW(TAG, "draw list full (border)");
}

static void push_shadow(const lume_layout_rect_t *r, int32_t radius,
                        uint8_t opacity, const lume_render_dirty_t *nc)
{
    uint8_t opa = (uint8_t)((128u * (uint32_t)opacity) / 255u);
    if (!opa) return;
    lume_draw_cmd_t c = {0};
    c.kind = LUME_DRAW_SHADOW;
    c.x = r->x; c.y = r->y; c.w = r->w; c.h = r->h;
    c.radius = radius;
    c.color = rgb565(0x9E9E9Eu); /* lv_palette_main(LV_PALETTE_GREY) */
    c.opacity = opa == 255 ? 0u : (uint16_t)(opa * 256u / 255u + 1u);
    apply_cmd_clip(&c, r->x, r->y, r->x + r->w, r->y + r->h + 2, nc);
    if (lume_render_push(&s_list, c) != 0)
        ESP_LOGW(TAG, "draw list full (shadow)");
}

static void expand(const lume_damage_bands_t *bands)
{
    const lume_layout_rect_t *rects = s_pool->rects;
    for (size_t i = 0; i < s_tree.count; i++) {
        const lume_layout_node_t *n = &s_tree.nodes[i];
        const lume_layout_rect_t *r = &rects[i];
        const lume_render_dirty_t *nc = &s_pool->node_clip[i];
        if (n->flags & LUME_LAYOUT_F_HIDDEN) continue;
        if (r->w <= 0 || r->h <= 0 || !nc->valid) continue;
        uint16_t id = (uint16_t)(n->node_id > 0 ? n->node_id : 0);
        if (id == 0) continue; /* synthetic root: frame was cleared already */
        out_node_t *o = &s_pool->nodes[id];
        if (!o->present) continue;
        lume_render_dirty_t bb = node_paint_bbox_clipped(o, r, nc);
        if (!bb.valid) continue;
        if (bands && bands->count > 0) {
            if (!lume_damage_bands_intersects(bands, bb.x0, bb.y0, bb.x1, bb.y1)) {
                continue;
            }
        }
        const char *utf8 = o->node.utf8;
        uint8_t node_opacity = o->opacity; /* r307: honor static opacity like LVGL lv_obj_set_style_opa */
        uint16_t opacity = node_opacity == 255 ? 0u :
                           (uint16_t)(node_opacity * 256u / 255u + 1u);
        switch (n->kind) {
            case LUME_LAYOUT_NODE_VIEW:
                if (o->has_bg) push_rect(r, o->bg, o->radius, node_opacity, nc);
                push_border(r, o->border_color, o->radius, n->border_width, node_opacity, nc);
                break;
            case LUME_LAYOUT_NODE_TEXT: {
                if (o->has_bg) push_rect(r, o->bg, o->radius, node_opacity, nc);
                push_border(r, o->border_color, o->radius, n->border_width, node_opacity, nc);
                int32_t il = n->pad_left + n->border_width;
                int32_t ir = n->pad_right + n->border_width;
                int32_t it = n->pad_top + n->border_width;
                int32_t ib = n->pad_bottom + n->border_width;
                int32_t tw = r->w - il - ir;
                int32_t th = r->h - it - ib;
                if (tw > 0 && th > 0) {
                    lume_draw_cmd_t c = {0};
                    c.kind = LUME_RKIND_TEXT;
                    c.x = r->x + il; c.y = r->y + it; c.w = tw; c.h = th;
                    c.color = o->fg; c.font = n->font ? n->font : lume_font_for_size(14);
                    c.utf8 = utf8; c.text_mode = n->text_mode;
                    c.text_align = (lume_render_text_align_t)o->text_align;
                    c.opacity = opacity;
                    apply_cmd_clip(&c, c.x, c.y, c.x + c.w, c.y + c.h, nc);
                    lume_render_push(&s_list, c);
                }
                break;
            }
            case LUME_LAYOUT_NODE_BUTTON:
                push_shadow(r, o->radius, node_opacity, nc);
                push_rect(r, o->has_bg ? o->bg : rgb565(0x2196F3u), o->radius,
                          node_opacity, nc);
                push_border(r, o->border_color, o->radius, n->border_width, node_opacity, nc);
                if (utf8) {
                    const lume_font_t *f = n->font ? n->font : lume_font_for_size(14);
                    int32_t lh = f->line_height;
                    int32_t ty = r->y + (r->h > lh ? (r->h - lh) / 2 : 0);
                    lume_draw_cmd_t c = {0};
                    c.kind = LUME_RKIND_TEXT;
                    c.x = r->x; c.y = ty;
                    c.w = r->w; c.h = r->y + r->h - ty;
                    c.color = o->fg; c.font = f;
                    c.utf8 = utf8; c.text_align = LUME_TEXT_CENTER;
                    c.text_mode = LUME_TEXT_CLIP;
                    c.opacity = opacity;
                    apply_cmd_clip(&c, c.x, c.y, c.x + c.w, c.y + c.h, nc);
                    lume_render_push(&s_list, c);
                }
                break;
            case LUME_LAYOUT_NODE_ARC: {
                int32_t half = (r->w < r->h ? r->w : r->h) / 2;
                int32_t rad = half - o->arc_width / 2;
                if (rad < 1) rad = 1;
                lume_draw_cmd_t track = {0};
                track.kind = LUME_RKIND_ARC;
                track.x = r->x + r->w / 2; track.y = r->y + r->h / 2;
                track.w = rad;
                track.h = o->arc_width;
                track.from_deg = o->arc_start; track.to_deg = o->arc_end;
                track.color = o->arc_track;
                track.opacity = opacity;
                apply_cmd_clip(&track, r->x - 2, r->y - 2,
                               r->x + r->w + 2, r->y + r->h + 2, nc);
                lume_render_push(&s_list, track);
                if (o->arc_value > 0) {
                    lume_draw_cmd_t value = track;
                    int32_t span = ((int32_t)o->arc_end - o->arc_start) % 360;
                    if (span < 0) span += 360;
                    if (span == 0) span = 360;
                    int32_t sweep = span * o->arc_value / 100;
                    value.to_deg = (sweep >= 360) ? (o->arc_start + 360)
                                                  : ((o->arc_start + sweep) % 360);
                    value.color = o->arc_color;
                    lume_render_push(&s_list, value);
                }
                break;
            }
            case LUME_LAYOUT_NODE_CANVAS:
                if (o->canvas) {
                    lume_draw_cmd_t c = {0};
                    c.kind = LUME_DRAW_IMAGE;
                    c.x = r->x; c.y = r->y; c.w = r->w; c.h = r->h;
                    c.pixels = o->canvas; c.src_w = o->canvas_w; c.src_h = o->canvas_h;
                    c.opacity = opacity;
                    apply_cmd_clip(&c, r->x, r->y,
                                   r->x + o->canvas_w, r->y + o->canvas_h, nc);
                    size_t idx = s_list.count;
                    if (lume_render_push(&s_list, c) == 0 && idx < OUT_CMDS) {
                        /* r298: direct-canvas slice flush is opt-in for canvases
                         * that froze a static sub-layer (zero change for other apps). */
                        s_pool->cmd_direct_canvas[idx] =
                            (opacity == 0u && !c.has_clip && o->static_layer && o->static_layer->valid &&
                             r->x == 0 && r->y == 0 &&
                             o->canvas_w == OUT_FRAME_W && o->canvas_h == OUT_FRAME_H)
                            ? 1u : 0u;
                    }
                }
                break;
            case LUME_LAYOUT_NODE_IMAGE:
                if (o->image) {
                    lume_draw_cmd_t c = {0};
                    c.kind = LUME_DRAW_IMAGE;
                    c.x = r->x; c.y = r->y; c.w = r->w; c.h = r->h;
                    c.pixels = o->image; c.src_w = o->image_w; c.src_h = o->image_h;
                    c.opacity = opacity;
                    /* RGB565A8: colour plane then w*h byte A8 plane. */
                    c.alpha_pixels = o->image_alpha
                        ? (const uint8_t *)(o->image + (size_t)o->image_w * o->image_h)
                        : NULL;
                    int32_t iw = o->image_w > 0 ? o->image_w : r->w;
                    int32_t ih = o->image_h > 0 ? o->image_h : r->h;
                    apply_cmd_clip(&c, r->x, r->y, r->x + iw, r->y + ih, nc);
                    lume_render_push(&s_list, c);
                }
                break;
            default: break; /* r303: raycast renders into a CANVAS node */
        }
    }
}

/* The engine allocates node ids in post-order (children before their parent),
 * so CREATE order is NOT paint order. Insert the tree depth-first, siblings in
 * CREATE order, so solver index order == z order for both raster and hit test. */
static void add_subtree(int32_t parent_idx, uint16_t parent_id)
{
    lume_layout_tree_t *t = &s_tree;
    for (int i = 0; i < s_pool->order_count && t->count < t->capacity; i++) {
        uint16_t id = s_pool->order[i];
        out_node_t *o = &s_pool->nodes[id];
        if (!o->present) continue;
        uint16_t p = (o->parent > 0 && o->parent < LUME_MAX_NODES &&
                      s_pool->nodes[o->parent].present) ? o->parent : 0;
        if (p != parent_id || s_pool->index[id] != 0) continue;
        int32_t idx = lume_layout_tree_add(t, parent_idx, &o->node);
        if (idx < 0) break;
        s_pool->index[id] = idx;
        add_subtree(idx, id);
    }
}

/* Solve layout if needed, collect Y-X banded non-overlapping damage with
 * higher-z opaque occlusion culling into s_pool->frame_bands, and expand the
 * draw list. Returns band count (0 when nothing needs raster/flush). */
static int render_prepare_scene(void)
{
    lume_layout_tree_t *t = &s_tree;
    if (!s_frame_valid || s_layout_dirty || s_hit_dirty) {
        lume_layout_node_t root;
        lume_layout_node_init(&root);
        root.node_id = 0;
        root.kind = LUME_LAYOUT_NODE_VIEW;
        root.w_mode = LUME_SIZE_PX; root.w_val = OUT_FRAME_W;
        root.h_mode = LUME_SIZE_PX; root.h_val = OUT_FRAME_H;
        root.hit_flags = LUME_HIT_F_VISIBLE;
        root.paint_order = 0;

        /* Rebuild the compact tree from retained nodes in CREATE order. */
        t->count = 0; t->root = LUME_LAYOUT_NONE;
        for (int i = 0; i < LUME_MAX_NODES; i++) s_pool->index[i] = 0;
        lume_layout_tree_add(t, LUME_LAYOUT_NONE, &root);
        add_subtree(0, 0);
        /* Second pass: wire -> tree index translation needs every node added. */
        for (int id = 1; id < LUME_MAX_NODES; id++) {
            int32_t ti = s_pool->index[id];
            if (ti <= 0) continue;
            out_node_t *o = &s_pool->nodes[id];
            t->nodes[ti].node_id = id;
            int32_t aw = o->align_target_wire;
            t->nodes[ti].align_target = (aw > 0 && s_pool->index[aw] > 0)
                                        ? s_pool->index[aw] : LUME_LAYOUT_NONE;
        }
        lume_layout_tree_link(t);
        memset(&s_stats, 0, sizeof(s_stats));
        lume_render_layout(t, &s_stats);
        if (!s_stats.converged)
            ESP_LOGW(TAG, "layout did not converge in %d iters", s_stats.iterations);
        compute_node_clips(t);

        lume_hit_index_build(&s_hit, t, s_pool->rects, t->count);
        s_layout_dirty = false;
        s_hit_dirty = false;
    }

    bool full_frame = (!s_frame_valid || s_full_dirty);
    s_full_dirty = false;
    s_frame_has_static = false;

    lume_damage_bands_t *frame_bands = &s_pool->frame_bands;
    lume_damage_bands_t *tmp_bands = &s_pool->tmp_bands;
    lume_damage_bands_reset(frame_bands);
    if (full_frame) {
        lume_damage_reset(&s_pending_damage);
        lume_damage_bands_add(frame_bands, 0, 0, OUT_FRAME_W, OUT_FRAME_H,
                              OUT_FRAME_W, OUT_FRAME_H);
    } else if (s_pending_damage.count > 0) {
        lume_damage_align2(&s_pending_damage, OUT_FRAME_W, OUT_FRAME_H);
        lume_damage_to_bands(&s_pending_damage, frame_bands,
                             OUT_FRAME_W, OUT_FRAME_H);
        lume_damage_reset(&s_pending_damage);
    }

    /* Snapshot visible opaque occluders lazily only when a lower-z node has
     * damage (skips scanning the tree on single-canvas games like mario/breakout). */
    out_occluder_t *occs = s_pool->occs;
    int occ_count = 0;
    bool occs_built = false;

    uint8_t seen[LUME_MAX_NODES];
    memset(seen, 0, sizeof(seen));
    for (size_t i = 1; i < t->count; i++) {
        const lume_layout_node_t *n = &t->nodes[i];
        const lume_layout_rect_t *r = &s_pool->rects[i];
        uint16_t id = (uint16_t)(n->node_id > 0 ? n->node_id : 0);
        if (id == 0 || id >= LUME_MAX_NODES) continue;
        out_node_t *o = &s_pool->nodes[id];
        const lume_render_dirty_t *nc = &s_pool->node_clip[i];
        uint8_t vis = (o->present && !(n->flags & LUME_LAYOUT_F_HIDDEN) &&
                       r->w > 0 && r->h > 0 && nc->valid) ? 1u : 0u;
        seen[id] = 1u;
        lume_render_dirty_t curr_bb = vis ? node_paint_bbox_clipped(o, r, nc) : (lume_render_dirty_t){0};
        if (!curr_bb.valid) vis = 0u;
        if (!full_frame) {
            bool changed = (vis != s_pool->prev_visible[id]) ||
                           (vis && ((int16_t)i != s_pool->prev_z[id] ||
                                    memcmp(&s_pool->prev_rect[id], r, sizeof(*r)) != 0 ||
                                    memcmp(&s_pool->prev_bbox[id], &curr_bb, sizeof(curr_bb)) != 0 ||
                                    s_pool->node_dirty[id] != 0));
            bool has_static_commit = (!changed && vis && o->static_layer &&
                                      o->static_layer->valid &&
                                      o->static_layer->has_commit_bands &&
                                      o->static_layer->commit_bands.count > 0);
            bool has_canvas_dirty = (!changed && vis &&
                                     (s_pool->canvas_dirty[id].count > 0 || has_static_commit));
            if ((changed || has_canvas_dirty) && !occs_built && i + 1 < t->count) {
                occs_built = true;
                for (size_t j = 1; j < t->count; j++) {
                    const lume_layout_node_t *nj = &t->nodes[j];
                    const lume_layout_rect_t *rj = &s_pool->rects[j];
                    uint16_t idj = (uint16_t)(nj->node_id > 0 ? nj->node_id : 0);
                    if (idj == 0 || idj >= LUME_MAX_NODES) continue;
                    const out_node_t *oj = &s_pool->nodes[idj];
                    if (!oj->present || (oj->opacity_render && oj->opacity != 255) ||
                        (nj->flags & LUME_LAYOUT_F_HIDDEN) ||
                        rj->w <= 0 || rj->h <= 0 || !s_pool->node_clip[j].valid) {
                        continue;
                    }
                    lume_render_dirty_t orect = node_opaque_rect(oj, rj, &s_pool->node_clip[j]);
                    if (orect.valid) {
                        occs[occ_count++] = (out_occluder_t){
                            .x0 = (int16_t)orect.x0, .y0 = (int16_t)orect.y0,
                            .x1 = (int16_t)orect.x1, .y1 = (int16_t)orect.y1,
                            .z = (int16_t)j,
                            .prev_z = s_pool->prev_z[idj],
                            .prev_vis = s_pool->prev_visible[idj],
                        };
                    }
                }
            }
            if (changed) {
                if (s_pool->prev_visible[id]) {
                    lume_render_dirty_t pr = align2_rect(&s_pool->prev_bbox[id]);
                    if (pr.valid) {
                        lume_damage_bands_reset(tmp_bands);
                        lume_damage_bands_add(tmp_bands, pr.x0, pr.y0, pr.x1, pr.y1,
                                              OUT_FRAME_W, OUT_FRAME_H);
                        for (int k = 0; k < occ_count && tmp_bands->count > 0; k++) {
                            if (occs[k].prev_vis && occs[k].prev_z > s_pool->prev_z[id]) {
                                lume_damage_bands_subtract(tmp_bands,
                                                           occs[k].x0, occs[k].y0,
                                                           occs[k].x1, occs[k].y1);
                            }
                        }
                        if (tmp_bands->count > 0)
                            lume_damage_bands_union(frame_bands, tmp_bands, OUT_FRAME_W, OUT_FRAME_H);
                    }
                }
                if (vis) {
                    lume_render_dirty_t cr = align2_rect(&curr_bb);
                    if (cr.valid) {
                        lume_damage_bands_reset(tmp_bands);
                        lume_damage_bands_add(tmp_bands, cr.x0, cr.y0, cr.x1, cr.y1,
                                              OUT_FRAME_W, OUT_FRAME_H);
                        for (int k = 0; k < occ_count && tmp_bands->count > 0; k++) {
                            if (occs[k].z > (int16_t)i) {
                                lume_damage_bands_subtract(tmp_bands,
                                                           occs[k].x0, occs[k].y0,
                                                           occs[k].x1, occs[k].y1);
                            }
                        }
                        if (tmp_bands->count > 0)
                            lume_damage_bands_union(frame_bands, tmp_bands, OUT_FRAME_W, OUT_FRAME_H);
                    }
                }
            } else if (has_canvas_dirty) {
                lume_damage_bands_reset(tmp_bands);
                if (s_pool->canvas_dirty[id].count > 0) {
                    lume_damage_t cd_screen;
                    lume_damage_reset(&cd_screen);
                    const lume_damage_t *cd = &s_pool->canvas_dirty[id];
                    for (int c = 0; c < cd->count; c++) {
                        const lume_render_dirty_t *cr = &cd->rects[c];
                        if (cr->valid) {
                            lume_render_dirty_t sr;
                            rect_intersect(&sr, nc, r->x + cr->x0, r->y + cr->y0,
                                           r->x + cr->x1, r->y + cr->y1);
                            if (sr.valid) {
                                lume_damage_add(&cd_screen, sr.x0, sr.y0, sr.x1, sr.y1,
                                                OUT_FRAME_W, OUT_FRAME_H);
                            }
                        }
                    }
                    lume_damage_align2(&cd_screen, OUT_FRAME_W, OUT_FRAME_H);
                    lume_damage_to_bands(&cd_screen, tmp_bands, OUT_FRAME_W, OUT_FRAME_H);
                }
                if (has_static_commit) {
                    s_frame_has_static = true;
                    const lume_damage_bands_t *cb = &o->static_layer->commit_bands;
                    for (int c = 0; c < cb->count; c++) {
                        const lume_render_dirty_t *cr = &cb->rects[c];
                        if (!cr->valid) continue;
                        lume_render_dirty_t sr;
                        rect_intersect(&sr, nc, r->x + cr->x0, r->y + cr->y0,
                                       r->x + cr->x1, r->y + cr->y1);
                        sr = align2_rect(&sr);
                        if (sr.valid) {
                            lume_damage_bands_add(tmp_bands, sr.x0, sr.y0, sr.x1, sr.y1,
                                                  OUT_FRAME_W, OUT_FRAME_H);
                        }
                    }
                }
                for (int k = 0; k < occ_count && tmp_bands->count > 0; k++) {
                    if (occs[k].z > (int16_t)i) {
                        lume_damage_bands_subtract(tmp_bands,
                                                   occs[k].x0, occs[k].y0,
                                                   occs[k].x1, occs[k].y1);
                    }
                }
                if (tmp_bands->count > 0)
                    lume_damage_bands_union(frame_bands, tmp_bands, OUT_FRAME_W, OUT_FRAME_H);
            }
        }
        s_pool->prev_visible[id] = vis;
        s_pool->prev_z[id] = vis ? (int16_t)i : -1;
        s_pool->prev_rect[id] = *r;
        s_pool->prev_bbox[id] = curr_bb;
        s_pool->node_dirty[id] = 0;
        lume_damage_reset(&s_pool->canvas_dirty[id]);
        if (o->static_layer) {
            if (full_frame || o->static_layer->has_commit_bands) {
                lume_damage_bands_reset(&o->static_layer->commit_bands);
                o->static_layer->has_commit_bands = 0u;
            }
            if (full_frame) {
                lume_damage_bands_reset(&o->static_layer->dirty_since_commit);
            }
        }
    }
    for (int id = 1; id < LUME_MAX_NODES; id++) {
        if (!seen[id]) {
            if (!full_frame && s_pool->prev_visible[id]) {
                lume_render_dirty_t pr = align2_rect(&s_pool->prev_bbox[id]);
                if (pr.valid) {
                    lume_damage_bands_add(frame_bands, pr.x0, pr.y0, pr.x1, pr.y1,
                                          OUT_FRAME_W, OUT_FRAME_H);
                }
            }
            s_pool->prev_visible[id] = 0;
            s_pool->prev_z[id] = -1;
            s_pool->node_dirty[id] = 0;
            lume_damage_reset(&s_pool->canvas_dirty[id]);
        }
    }
    s_frame_valid = true;
    if (full_frame) s_frame_synced = true;
    if (frame_bands->count == 0) return 0;

    /* Compact vertically/horizontally adjacent equal-edge bands so already
     * disjoint rects with staggered Y intervals do not split into extra QSPI
     * flush windows while keeping strict pairwise disjointness. */
    lume_damage_bands_compact(frame_bands);

    s_list.count = 0;
    s_list.dirty = (lume_render_dirty_t){0};
    lume_damage_reset(&s_list.damage);
    memset(s_pool->cmd_direct_canvas, 0, sizeof(s_pool->cmd_direct_canvas));
    expand(frame_bands);
    return frame_bands->count;
}

static void render_sync_frame_if_needed(void)
{
    if (!s_pool || !s_frame_valid || s_frame_synced) return;
    lume_render_dirty_t full = {0, 0, OUT_FRAME_W, OUT_FRAME_H, 1};
    s_list.count = 0;
    s_list.dirty = (lume_render_dirty_t){0};
    lume_damage_reset(&s_list.damage);
    memset(s_pool->cmd_direct_canvas, 0, sizeof(s_pool->cmd_direct_canvas));
    expand(NULL);
    uint16_t bg = rgb565(OUT_BG_COLOR);
    if (!lume_render_list_covers_opaque(&s_list, &full)) {
        lume_raster_fill_span(s_pool->frame, 0, OUT_FRAME_PX, bg);
    }
    lume_render_execute(&s_list, s_pool->frame, OUT_FRAME_W, OUT_FRAME_H, OUT_FRAME_W);
    s_frame_synced = true;
}

static bool cmd_intersects_clip(const lume_draw_cmd_t *c, const lume_render_dirty_t *clip)
{
    if (c->has_clip &&
        (c->clip_x0 >= clip->x1 || c->clip_x1 <= clip->x0 ||
         c->clip_y0 >= clip->y1 || c->clip_y1 <= clip->y0)) {
        return false;
    }
    switch (c->kind) {
        case LUME_RKIND_RECT:
        case LUME_DRAW_ROUNDED_RECT:
            if (c->w <= 0 || c->h <= 0) return false;
            return c->x < clip->x1 && (int64_t)c->x + c->w > clip->x0 &&
                   c->y < clip->y1 && (int64_t)c->y + c->h > clip->y0;
        case LUME_RKIND_TEXT:
            if (!c->utf8) return false;
            if (c->w <= 0 || c->h <= 0) return true;
            return c->x < clip->x1 && (int64_t)c->x + c->w > clip->x0 &&
                   c->y < clip->y1 && (int64_t)c->y + c->h > clip->y0;
        case LUME_DRAW_IMAGE: {
            if (!c->pixels) return false;
            int32_t iw = c->src_w > 0 ? c->src_w : c->w;
            int32_t ih = c->src_h > 0 ? c->src_h : c->h;
            if (iw <= 0 || ih <= 0) return false;
            return c->x < clip->x1 && (int64_t)c->x + iw > clip->x0 &&
                   c->y < clip->y1 && (int64_t)c->y + ih > clip->y0;
        }
        case LUME_RKIND_ARC: {
            if (c->w <= 0 || c->h <= 0) return false;
            int64_t reach = (int64_t)c->w + (int64_t)c->h + 2;
            return (int64_t)c->x - reach < clip->x1 && (int64_t)c->x + reach + 1 > clip->x0 &&
                   (int64_t)c->y - reach < clip->y1 && (int64_t)c->y + reach + 1 > clip->y0;
        }
        default:
            return true;
    }
}

static const lume_draw_cmd_t *find_direct_canvas_cmd(const lume_render_dirty_t *clip)
{
    for (size_t i = s_list.count; i > 0; i--) {
        const lume_draw_cmd_t *c = &s_list.items[i - 1];
        if (!cmd_intersects_clip(c, clip)) continue;
        if (s_pool->cmd_direct_canvas[i - 1] &&
            c->kind == LUME_DRAW_IMAGE && c->pixels && !c->alpha_pixels &&
            c->x == 0 && c->y == 0 &&
            c->src_w >= clip->x1 && c->src_h >= clip->y1) {
            return c;
        }
        return NULL;
    }
    return NULL;
}

/* r299: rasterise a clip directly into the internal SRAM line-stripe ring.
 * When `writeback_psram` is true (transition crossfade / merged-window gaps),
 * each completed stripe is sequentially memcpy'd into s_pool->frame (PSRAM).
 * When `writeback_psram` is false (normal single-band SRAM-to-DMA streaming),
 * s_pool->frame is skipped (s_frame_synced=false, lazily synced on capture or
 * transition) and the packed SRAM stripe pointer is returned via `out_packed`
 * for zero-PSRAM-readback byte-swap into the SPI2 DMA ring. */
static void render_raster_clip_ex(const lume_render_dirty_t *clip, uint16_t bg,
                                  bool writeback_psram,
                                  const uint16_t **out_packed)
{
    if (out_packed) *out_packed = NULL;
    if (!clip || !clip->valid || clip->x0 >= clip->x1 || clip->y0 >= clip->y1) return;
#if CONFIG_LUME_PERF_PROFILE
    int64_t t_r0 = lume_perf_now();
#endif
    int32_t x0 = clip->x0 < 0 ? 0 : clip->x0;
    int32_t y0 = clip->y0 < 0 ? 0 : clip->y0;
    int32_t x1 = clip->x1 > OUT_FRAME_W ? OUT_FRAME_W : clip->x1;
    int32_t y1 = clip->y1 > OUT_FRAME_H ? OUT_FRAME_H : clip->y1;
    int32_t rw = x1 - x0;
    int32_t rh = y1 - y0;
    if (rw <= 0 || rh <= 0) return;

    if (s_sram_buf != NULL && s_sram_cap_px >= rw) {
        int32_t stripe_rows = s_sram_cap_px / rw;
        if (stripe_rows > rh) stripe_rows = rh;
        for (int32_t sy = y0; sy < y1; sy += stripe_rows) {
            int32_t sy1 = sy + stripe_rows;
            if (sy1 > y1) sy1 = y1;
            int32_t sh = sy1 - sy;
            int32_t npx = rw * sh;
            if (s_sram_cursor + npx > s_sram_cap_px) s_sram_cursor = 0;
            uint16_t *dst = s_sram_buf + s_sram_cursor;
            s_sram_cursor += npx;
            if (s_sram_cursor >= s_sram_cap_px) s_sram_cursor = 0;

            lume_render_dirty_t sub = {x0, sy, x1, sy1, 1};
            if (!lume_render_list_covers_opaque(&s_list, &sub)) {
                lume_raster_fill_span(dst, 0, npx, bg);
            }
#if CONFIG_LUME_PERF_PROFILE
            int64_t t_e0 = lume_perf_now();
#endif
            lume_render_execute_clipped_to(&s_list, dst, OUT_FRAME_W, OUT_FRAME_H,
                                           (uint32_t)rw, &sub);
#if CONFIG_LUME_PERF_PROFILE
            s_diag_execute_frame_us += (uint32_t)(lume_perf_now() - t_e0);
#endif
            if (writeback_psram) {
                if (x0 == 0 && rw == OUT_FRAME_W) {
                    memcpy(s_pool->frame + (size_t)sy * OUT_FRAME_W, dst,
                           (size_t)npx * sizeof(uint16_t));
                } else {
                    for (int32_t r = 0; r < sh; r++) {
                        memcpy(s_pool->frame + (size_t)(sy + r) * OUT_FRAME_W + x0,
                               dst + (size_t)r * rw,
                               (size_t)rw * sizeof(uint16_t));
                    }
                }
            }
            if (sy == y0 && sy1 == y1 && out_packed != NULL) {
                *out_packed = dst;
            }
        }
    } else {
        if (!lume_render_list_covers_opaque(&s_list, clip)) {
            if (x0 == 0 && x1 == OUT_FRAME_W) {
                lume_raster_fill_span(s_pool->frame,
                                      y0 * OUT_FRAME_W, y1 * OUT_FRAME_W, bg);
            } else {
                for (int32_t y = y0; y < y1; y++) {
                    lume_raster_fill_span(s_pool->frame + (size_t)y * OUT_FRAME_W,
                                          x0, x1, bg);
                }
            }
        }
#if CONFIG_LUME_PERF_PROFILE
        int64_t t_e0 = lume_perf_now();
#endif
        lume_render_execute_clipped(&s_list, s_pool->frame, OUT_FRAME_W, OUT_FRAME_H,
                                    OUT_FRAME_W, clip);
#if CONFIG_LUME_PERF_PROFILE
        s_diag_execute_frame_us += (uint32_t)(lume_perf_now() - t_e0);
#endif
    }
#if CONFIG_LUME_PERF_PROFILE
    int64_t t_r1 = lume_perf_now();
    lume_render_m3_cpu_span(t_r0, t_r1);
    s_diag_raster_frame_us += (uint32_t)(t_r1 - t_r0);
#endif
}

static void render_raster_clip(const lume_render_dirty_t *clip, uint16_t bg)
{
    render_raster_clip_ex(clip, bg, true, NULL);
}

static inline void flush_slice_maybe_packed(const uint16_t *packed,
                                            int32_t x0, int32_t y0,
                                            int32_t x1, int32_t y1,
                                            int32_t win_y0, int32_t win_y1,
                                            bool is_first_slice)
{
    if (packed != NULL && s_packed_flush != NULL &&
        ((x0 | y0 | x1 | y1 | win_y0 | win_y1) & 1) == 0 &&
        (int64_t)(x1 - x0) * (int64_t)(y1 - y0) <= s_dma_buf_px) {
        s_packed_flush(packed, x0, y0, x1, y1, win_y0, win_y1, is_first_slice);
        return;
    }
    s_slice_flush(s_pool->frame, OUT_FRAME_W,
                  x0, y0, x1, y1, win_y0, win_y1, is_first_slice);
}

static int32_t compute_dma_band_rows(int32_t rw)
{
    int32_t cap = s_dma_buf_px > 0 ? s_dma_buf_px : (OUT_FRAME_W * 20);
    int32_t rows = rw > 0 ? (cap / rw) : 20;
    if (rows > OUT_FRAME_H) rows = OUT_FRAME_H;
    rows &= ~1;
    if (rows < 2) rows = 2;
    return rows;
}

/* r294: rasterise and immediately submit one Y-X band slice-by-slice so CPU
 * rasterisation of slice k+1 overlaps with async QSPI GDMA of slice k.
 * Tall bands use remainder-first slicing (smaller un-overlapped prologue,
 * full-buffer async epilogue) and single-window CASET/RASET + RAMWRC (0x3C). */
static void raster_and_flush_band(const lume_render_dirty_t *r, uint16_t bg)
{
    if (!r || !r->valid || r->x0 >= r->x1 || r->y0 >= r->y1) return;
    int32_t rw = r->x1 - r->x0;
    int32_t rh = r->y1 - r->y0;
    if (s_slice_flush == NULL) {
        render_raster_clip(r, bg);
        if (s_flush) s_flush(s_pool->frame, OUT_FRAME_W, r->x0, r->y0, r->x1, r->y1);
        return;
    }
    const lume_draw_cmd_t *direct = find_direct_canvas_cmd(r);
    int32_t band_rows = compute_dma_band_rows(rw);
    if (direct != NULL) {
        /* r298: stream directly from the opt-in static-layer canvas into the
         * async DMA swap buffer, skipping the redundant PSRAM->PSRAM copy into
         * s_pool->frame. s_frame_synced=false ensures capture/transition syncs
         * s_pool->frame lazily before reading it. */
        s_frame_synced = false;
        if (rh <= band_rows) {
            s_slice_flush(direct->pixels, direct->src_w,
                          r->x0, r->y0, r->x1, r->y1,
                          r->y0, r->y1, true);
            return;
        }
        int32_t rem = rh % band_rows;
        int32_t y = r->y0;
        bool first = true;
        if (rem > 0) {
            s_slice_flush(direct->pixels, direct->src_w,
                          r->x0, y, r->x1, y + rem,
                          r->y0, r->y1, true);
            y += rem;
            first = false;
        }
        for (; y < r->y1; y += band_rows) {
            int32_t y1 = y + band_rows;
            if (y1 > r->y1) y1 = r->y1;
            s_slice_flush(direct->pixels, direct->src_w,
                          r->x0, y, r->x1, y1,
                          r->y0, r->y1, first);
            first = false;
        }
        return;
    }
    bool sram_direct = (s_sram_buf != NULL && s_packed_flush != NULL &&
                        ((r->x0 | r->y0 | r->x1 | r->y1) & 1) == 0 &&
                        s_sram_cap_px >= rw * 2);
    if (sram_direct) {
        /* r299: stream directly from the internal SRAM line-stripe ring into
         * the SPI2 DMA ring (0 PSRAM framebuffer writes or reads on hot path).
         * s_frame_synced=false ensures capture/transition lazily syncs
         * s_pool->frame before reading it. */
        int32_t sram_rows = (s_sram_cap_px / rw) & ~1;
        if (sram_rows > band_rows) sram_rows = band_rows;
        if (sram_rows < 2) sram_rows = 2;
        s_frame_synced = false;
        if (rh <= sram_rows) {
            const uint16_t *packed = NULL;
            render_raster_clip_ex(r, bg, false, &packed);
            flush_slice_maybe_packed(packed, r->x0, r->y0, r->x1, r->y1,
                                     r->y0, r->y1, true);
            return;
        }
        int32_t rem = rh % sram_rows;
        int32_t y = r->y0;
        bool first = true;
        if (rem > 0) {
            lume_render_dirty_t sub = {r->x0, y, r->x1, y + rem, 1};
            const uint16_t *packed = NULL;
            render_raster_clip_ex(&sub, bg, false, &packed);
            flush_slice_maybe_packed(packed, r->x0, y, r->x1, y + rem,
                                     r->y0, r->y1, true);
            y += rem;
            first = false;
        }
        for (; y < r->y1; y += sram_rows) {
            int32_t y1 = y + sram_rows;
            if (y1 > r->y1) y1 = r->y1;
            lume_render_dirty_t sub = {r->x0, y, r->x1, y1, 1};
            const uint16_t *packed = NULL;
            render_raster_clip_ex(&sub, bg, false, &packed);
            flush_slice_maybe_packed(packed, r->x0, y, r->x1, y1,
                                     r->y0, r->y1, first);
            first = false;
        }
        return;
    }
    if (rh <= band_rows) {
        const uint16_t *packed = NULL;
        render_raster_clip_ex(r, bg, true, &packed);
        flush_slice_maybe_packed(packed, r->x0, r->y0, r->x1, r->y1,
                                 r->y0, r->y1, true);
        return;
    }
    int32_t rem = rh % band_rows;
    int32_t y = r->y0;
    bool first = true;
    if (rem > 0) {
        lume_render_dirty_t sub = {r->x0, y, r->x1, y + rem, 1};
        const uint16_t *packed = NULL;
        render_raster_clip_ex(&sub, bg, true, &packed);
        flush_slice_maybe_packed(packed, r->x0, y, r->x1, y + rem,
                                 r->y0, r->y1, true);
        y += rem;
        first = false;
    }
    for (; y < r->y1; y += band_rows) {
        int32_t y1 = y + band_rows;
        if (y1 > r->y1) y1 = r->y1;
        lume_render_dirty_t sub = {r->x0, y, r->x1, y1, 1};
        const uint16_t *packed = NULL;
        render_raster_clip_ex(&sub, bg, true, &packed);
        flush_slice_maybe_packed(packed, r->x0, y, r->x1, y1,
                                 r->y0, r->y1, first);
        first = false;
    }
}

/* r299: flush a merged QSPI window W while rasterising ONLY the exact original
 * dirty bands inside each slice [sy, sy1) (zero extra rasterisation, preserves
 * r294 remainder-first slice || GDMA overlap and cuts CASET/RASET headers). */
static void raster_and_flush_merged_window(const lume_render_dirty_t *w,
                                           const lume_damage_bands_t *orig,
                                           uint16_t bg)
{
    int32_t rw = w->x1 - w->x0;
    int32_t rh = w->y1 - w->y0;
    if (rw <= 0 || rh <= 0) return;
    int32_t band_rows = compute_dma_band_rows(rw);
    int32_t rem = (rh > band_rows) ? (rh % band_rows) : 0;
    int32_t sy = w->y0;
    bool first = true;
    while (sy < w->y1) {
        int32_t step = (first && rem > 0) ? rem : band_rows;
        int32_t sy1 = sy + step;
        if (sy1 > w->y1) sy1 = w->y1;
        for (int k = 0; k < orig->count; k++) {
            const lume_render_dirty_t *b = &orig->rects[k];
            if (b->x1 <= w->x0 || b->x0 >= w->x1 || b->y1 <= sy || b->y0 >= sy1) continue;
            lume_render_dirty_t sub = {
                b->x0 > w->x0 ? b->x0 : w->x0,
                b->y0 > sy ? b->y0 : sy,
                b->x1 < w->x1 ? b->x1 : w->x1,
                b->y1 < sy1 ? b->y1 : sy1,
                1
            };
            render_raster_clip(&sub, bg);
        }
        s_slice_flush(s_pool->frame, OUT_FRAME_W,
                      w->x0, sy, w->x1, sy1,
                      w->y0, w->y1, first);
        sy = sy1;
        first = false;
    }
}

void lume_render_output_commit(void)
{
    if (s_pool == NULL) return;
    int64_t now_us = esp_timer_get_time();
    bool suppress_timed_out = false;
    if (lume_render_suppress_should_skip(&s_commit_suppress, now_us,
                                         &suppress_timed_out)) return;
    if (suppress_timed_out) {
        ESP_LOGW(TAG, "eval commit suppression: 2s fallback");
        s_dirty = s_full_dirty = s_force_commit = true;
#if !CONFIG_LUME_APP_TRANSITION_DISABLE
        (void)lume_trans_on_firstframe(&s_trans, now_us);
#endif
    }
    anim_step(now_us);

#if !CONFIG_LUME_APP_TRANSITION_DISABLE
    if (lume_trans_is_active(&s_trans)) {
        if (s_trans.state == LUME_TRANS_HOLD_SNAP ||
            s_trans.state == LUME_TRANS_HOLD_BLACK) {
            if (now_us < s_trans.fallback_us) return;
            ESP_LOGW(TAG, "transition: 500ms first-frame fallback -> reveal");
            lume_trans_on_firstframe(&s_trans, now_us);
            s_dirty = true;
            s_full_dirty = true;
            s_force_commit = true;
        }
        int64_t period_us = (int64_t)CONFIG_LUME_RENDER_TRANSITION_PERIOD_MS * 1000LL;
        if (!s_force_commit && s_last_commit_us != 0 &&
            (now_us - s_last_commit_us) < period_us) {
            return;
        }
        s_force_commit = false;
        s_last_commit_us = now_us;
#if CONFIG_LUME_PERF_PROFILE
        int64_t t_start = now_us;
        m3_begin(t_start);
#endif
        int band_count = 0;
        if (s_dirty || !s_frame_valid || s_full_dirty) {
            s_dirty = false;
            band_count = render_prepare_scene();
        } else if (!s_frame_synced && s_frame_valid) {
            render_sync_frame_if_needed();
        }
        int fb_fired = 0;
        lume_trans_step_t step = lume_trans_step(&s_trans, esp_timer_get_time(), &fb_fired);
#if CONFIG_LUME_PERF_PROFILE
        lume_render_m3_cpu_span(t_start, lume_perf_now());
        int32_t log_alpha = s_trans.alpha;
#endif
        uint16_t bg = rgb565(OUT_BG_COLOR);
        if (s_te_wait != NULL &&
            (step == LUME_TRANS_STEP_BLEND_FRAME ||
             step == LUME_TRANS_STEP_COVER_DONE ||
             step == LUME_TRANS_STEP_REVEAL_DONE)) {
            (void)s_te_wait();
        }
        bool streamed = false;
        if (band_count > 0 &&
            (step == LUME_TRANS_STEP_BLEND_FRAME || step == LUME_TRANS_STEP_REVEAL_DONE) &&
            s_blend_slice_flush != NULL && s_slice_flush != NULL) {
            /* Interleave full-screen 20-row slice raster + blend_swap || GDMA. */
            const uint16_t *overlay = s_trans.has_snapshot ? s_snap_buf : NULL;
            int32_t alpha = (step == LUME_TRANS_STEP_BLEND_FRAME) ? s_trans.alpha : 0;
            int32_t band_rows = compute_dma_band_rows(OUT_FRAME_W);
            for (int32_t sy = 0; sy < OUT_FRAME_H; sy += band_rows) {
                int32_t sy1 = sy + band_rows;
                if (sy1 > OUT_FRAME_H) sy1 = OUT_FRAME_H;
                for (int k = 0; k < band_count; k++) {
                    const lume_render_dirty_t *b = &s_pool->frame_bands.rects[k];
                    if (b->y1 <= sy || b->y0 >= sy1) continue;
                    lume_render_dirty_t sub = {
                        b->x0, b->y0 > sy ? b->y0 : sy,
                        b->x1, b->y1 < sy1 ? b->y1 : sy1, 1
                    };
                    render_raster_clip(&sub, bg);
                }
                if (alpha > 0) {
                    s_blend_slice_flush(s_pool->frame, overlay, OUT_FRAME_W,
                                        0, sy, OUT_FRAME_W, sy1,
                                        0, OUT_FRAME_H, alpha, sy == 0);
                } else {
                    s_slice_flush(s_pool->frame, OUT_FRAME_W,
                                  0, sy, OUT_FRAME_W, sy1,
                                  0, OUT_FRAME_H, sy == 0);
                }
            }
            streamed = true;
        } else if (band_count > 0) {
            for (int k = 0; k < band_count; k++) {
                render_raster_clip(&s_pool->frame_bands.rects[k], bg);
            }
        }
        if (step == LUME_TRANS_STEP_BLEND_FRAME) {
            if (!streamed) {
                if (s_blend_flush) {
                    s_blend_flush(s_pool->frame, s_trans.has_snapshot ? s_snap_buf : NULL,
                                  OUT_FRAME_W, 0, 0, OUT_FRAME_W, OUT_FRAME_H, s_trans.alpha);
                } else if (s_flush) {
                    s_flush(s_pool->frame, OUT_FRAME_W, 0, 0, OUT_FRAME_W, OUT_FRAME_H);
                }
            }
        } else if (step == LUME_TRANS_STEP_COVER_DONE) {
            if (s_blend_flush) {
                s_blend_flush(s_pool->frame, NULL, OUT_FRAME_W,
                              0, 0, OUT_FRAME_W, OUT_FRAME_H, 256);
            }
            if (s_transition_sink) s_transition_sink();
            ESP_LOGI(TAG, "transition: covered (fade-in done)");
        } else if (step == LUME_TRANS_STEP_REVEAL_DONE) {
            if (!streamed && s_flush) {
                s_flush(s_pool->frame, OUT_FRAME_W, 0, 0, OUT_FRAME_W, OUT_FRAME_H);
            }
            ESP_LOGI(TAG, "transition: revealed (overlay removed, frames=%u, mode=%s)",
                     (unsigned)s_trans.frames, s_trans.has_snapshot ? "snapshot" : "black");
            if (s_snap_buf != NULL) {
                heap_caps_free(s_snap_buf);
                s_snap_buf = NULL;
                ESP_LOGI(TAG, "transition: snapshot buffer released");
            }
            s_trans.has_snapshot = 0;
        }
#if CONFIG_LUME_PERF_PROFILE
        if (step == LUME_TRANS_STEP_BLEND_FRAME ||
            step == LUME_TRANS_STEP_COVER_DONE ||
            step == LUME_TRANS_STEP_REVEAL_DONE) {
            m3_end(lume_perf_now(), (uint32_t)OUT_FRAME_PX, log_alpha, true);
        } else {
            m3_cancel();
        }
#endif
        return;
    }
#endif

    if (!s_dirty) return;
    if (!s_force_commit && s_last_commit_us != 0 &&
        (now_us - s_last_commit_us) <
          (int64_t)((s_interp_ms > 0 || lume_render_anim_has_active(&s_anims))
                    ? CONFIG_LUME_RENDER_TRANSITION_PERIOD_MS
                    : CONFIG_LUME_REFRESH_PERIOD_MS) * 1000LL) {
        return;
    }
    s_dirty = false;
    s_force_commit = false;
    s_last_commit_us = now_us;
#if CONFIG_LUME_PERF_PROFILE
    int64_t t_start = now_us;
    m3_begin(t_start);
#endif
    int band_count = render_prepare_scene();
    if (band_count == 0) {
#if CONFIG_LUME_PERF_PROFILE
        m3_cancel();
#endif
        return;
    }
#if CONFIG_LUME_PERF_PROFILE
    lume_render_m3_cpu_span(t_start, lume_perf_now());
    uint32_t dirty_px = 0;
    s_diag_raster_frame_us = 0;
    s_diag_execute_frame_us = 0;
    s_diag_submit_frame_us = 0;
#endif
    uint16_t bg = rgb565(OUT_BG_COLOR);
    if (s_te_wait != NULL) {
        (void)s_te_wait();
    }
#if CONFIG_LUME_PERF_PROFILE
    int64_t t_flush_start = lume_perf_now();
#endif
    if (s_frame_has_static && band_count > 1) {
        /* r298: pairwise-disjoint bands from static-layer tracking flush
         * smallest-first so the largest bands stay in the async GDMA tail
         * after commit() returns (zero pixel-order effect, opt-in only). */
        uint8_t idx[LUME_DAMAGE_MAX_BANDS];
        uint32_t area[LUME_DAMAGE_MAX_BANDS];
        for (int k = 0; k < band_count; k++) {
            const lume_render_dirty_t *r = &s_pool->frame_bands.rects[k];
            idx[k] = (uint8_t)k;
            area[k] = (uint32_t)(r->x1 - r->x0) * (uint32_t)(r->y1 - r->y0);
        }
        for (int i = 1; i < band_count; i++) {
            uint8_t ki = idx[i];
            uint32_t ai = area[ki];
            int j = i - 1;
            while (j >= 0 && area[idx[j]] > ai) {
                idx[j + 1] = idx[j];
                j--;
            }
            idx[j + 1] = ki;
        }
        for (int k = 0; k < band_count; k++) {
            const lume_render_dirty_t *r = &s_pool->frame_bands.rects[idx[k]];
            raster_and_flush_band(r, bg);
#if CONFIG_LUME_PERF_PROFILE
            dirty_px += area[idx[k]];
#endif
        }
    } else if (s_frame_synced && !s_frame_has_static && band_count > 1 && s_slice_flush != NULL) {
        lume_damage_bands_merge_windows(&s_pool->frame_bands, &s_pool->flush_windows,
                                        OUT_FLUSH_MERGE_MAX_WASTE_PX);
        if (s_pool->flush_windows.count > 0 && s_pool->flush_windows.count < band_count) {
            for (int k = 0; k < s_pool->flush_windows.count; k++) {
                const lume_render_dirty_t *w = &s_pool->flush_windows.rects[k];
                raster_and_flush_merged_window(w, &s_pool->frame_bands, bg);
#if CONFIG_LUME_PERF_PROFILE
                dirty_px += (uint32_t)(w->x1 - w->x0) * (uint32_t)(w->y1 - w->y0);
#endif
            }
        } else {
            for (int k = 0; k < band_count; k++) {
                const lume_render_dirty_t *r = &s_pool->frame_bands.rects[k];
                raster_and_flush_band(r, bg);
#if CONFIG_LUME_PERF_PROFILE
                dirty_px += (uint32_t)(r->x1 - r->x0) * (uint32_t)(r->y1 - r->y0);
#endif
            }
        }
    } else {
        for (int k = 0; k < band_count; k++) {
            const lume_render_dirty_t *r = &s_pool->frame_bands.rects[k];
            raster_and_flush_band(r, bg);
#if CONFIG_LUME_PERF_PROFILE
            dirty_px += (uint32_t)(r->x1 - r->x0) * (uint32_t)(r->y1 - r->y0);
#endif
        }
    }
#if CONFIG_LUME_PERF_PROFILE
    s_diag_submit_frame_us = (uint32_t)(lume_perf_now() - t_flush_start);
    diag_frame(t_start, band_count, dirty_px);
    m3_end(lume_perf_now(), dirty_px, 0, false);
#endif
}

void lume_render_output_invalidate_all(void)
{
    s_full_dirty = true;
    s_dirty = true;
    s_force_commit = true;
}

uint32_t lume_render_output_next_wait_ms(void)
{
    if (s_pool == NULL) return UINT32_MAX;
    uint32_t suppress_wait = lume_render_suppress_wait_ms(&s_commit_suppress,
                                                            esp_timer_get_time());
    if (suppress_wait != UINT32_MAX) return suppress_wait;
    if (lume_render_anim_has_active(&s_anims)) {
        int64_t elapsed = esp_timer_get_time() - s_last_commit_us;
        int64_t period = (int64_t)CONFIG_LUME_RENDER_TRANSITION_PERIOD_MS * 1000LL;
        if (s_last_commit_us == 0 || elapsed >= period) return 0;
        return (uint32_t)((period - elapsed + 999LL) / 1000LL);
    }
#if !CONFIG_LUME_APP_TRANSITION_DISABLE
    if (lume_trans_is_animating(&s_trans)) {
        if (s_force_commit || s_last_commit_us == 0) return 0;
        int64_t period_us = (int64_t)CONFIG_LUME_RENDER_TRANSITION_PERIOD_MS * 1000LL;
        int64_t elapsed = esp_timer_get_time() - s_last_commit_us;
        if (elapsed >= period_us) return 0;
        int64_t rem_ms = (period_us - elapsed + 999LL) / 1000LL;
        return rem_ms > 0 ? (uint32_t)rem_ms : 1u;
    }
    if (s_trans.state == LUME_TRANS_HOLD_SNAP || s_trans.state == LUME_TRANS_HOLD_BLACK) {
        int64_t rem_us = s_trans.fallback_us - esp_timer_get_time();
        if (rem_us <= 0) return 0;
        int64_t rem_ms = (rem_us + 999LL) / 1000LL;
        return rem_ms > 0 ? (uint32_t)rem_ms : 1u;
    }
#endif
    if (!s_dirty) return UINT32_MAX;
    if (s_force_commit || s_last_commit_us == 0) return 0;
    int64_t period_us = (int64_t)(s_interp_ms > 0
                                ? CONFIG_LUME_RENDER_TRANSITION_PERIOD_MS
                                : CONFIG_LUME_REFRESH_PERIOD_MS) * 1000LL;
    int64_t elapsed = esp_timer_get_time() - s_last_commit_us;
    if (elapsed >= period_us) return 0;
    int64_t rem_ms = (period_us - elapsed + 999LL) / 1000LL;
    return rem_ms > 0 ? (uint32_t)rem_ms : 1u;
}

/* ---------------- touch / K4 hit pipeline ---------------- */

void lume_render_output_tick(void)
{
    if (s_pool == NULL || s_read_point == NULL) return;
#if !CONFIG_LUME_APP_TRANSITION_DISABLE
    if (lume_trans_is_active(&s_trans)) {
        /* Swallow touch during app-switch transition (same semantics as r46/r252). */
        memset(&s_ptr, 0, sizeof(s_ptr));
        return;
    }
#endif
    lume_render_point_t p = {0};
    if (s_read_point(&p) != 0) return;
    int kind = -1, cancelled = 0;
    int hit = -1;
    if (!p.pressed) {
        hit = lume_hit_pointer_up(&s_ptr, &s_hit, p.x, p.y, &kind, &cancelled);
    } else if (!s_ptr.active) {
        hit = lume_hit_pointer_down(&s_ptr, &s_hit, p.x, p.y);
        kind = LUME_HIT_EV_DOWN;
    } else {
        hit = lume_hit_pointer_move(&s_ptr, &s_hit, p.x, p.y, &kind, &cancelled);
    }
    if (hit < 0 || (size_t)hit >= s_hit.count) return;
    int32_t node_id = s_hit.nodes[hit].node_id;
    uint32_t now = (uint32_t)(esp_timer_get_time() / 1000LL);
    if (kind == LUME_HIT_EV_UP && lume_hit_click_target(&s_hit, hit) >= 0 && s_press)
        s_press((uint16_t)node_id);
    if (s_gesture && kind >= 0)
        s_gesture((uint16_t)node_id, (uint8_t)kind, p.x, p.y, now, 0, (uint8_t)cancelled);
}

void lume_render_output_set_sinks(lume_press_sink_fn press,
                                  lume_gesture_sink_fn gesture,
                                  lume_scroll_sink_fn scroll)
{
    s_press = press;
    s_gesture = gesture;
    s_scroll = scroll;
}

void lume_render_output_set_anim_sink(lume_anim_sink_fn fn)
{
    s_anim_sink = fn;
}

void lume_render_output_set_transition_sink(lume_transition_sink_fn fn)
{
#if !CONFIG_LUME_APP_TRANSITION_DISABLE
    s_transition_sink = fn;
#else
    (void)fn;
#endif
}

void lume_render_output_set_blend_flush(lume_render_blend_flush_fn fn)
{
    s_blend_flush = fn;
}

void lume_render_output_set_slice_io(int32_t dma_buf_px,
                                     lume_render_slice_flush_fn slice_flush,
                                     lume_render_blend_slice_fn blend_slice)
{
    s_dma_buf_px = dma_buf_px;
    s_slice_flush = slice_flush;
    s_blend_slice_flush = blend_slice;
}

void lume_render_output_set_packed_flush(lume_render_packed_flush_fn fn)
{
    s_packed_flush = fn;
}

void lume_render_output_set_te_wait(lume_render_te_wait_fn fn)
{
    s_te_wait = fn;
}

void lume_render_output_set_io(int (*read_point)(lume_render_point_t *),
                               void (*flush)(const uint16_t *, int32_t,
                                             int32_t, int32_t, int32_t, int32_t))
{
    s_read_point = read_point;
    s_flush = flush;
}
