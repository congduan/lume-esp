#pragma once
/* r259: render-pause state machine, shared by lume_board.c and the host
 * harness (tests/r259_paus_window.c). Deliberately dependency-free: only
 * C11 stdatomic/stdbool, no FreeRTOS / LVGL / ESP-IDF headers, so the exact
 * production transitions compile and run on the host without a board.
 *
 * Invariants:
 *   - frame_paused is the single bit the render task reads to skip its normal
 *     frame. It is set by a render window (PAUS) OR by a pending panel sleep;
 *     those two owners are tracked separately so ending one never clears the
 *     other.
 *   - render_window is opened by PAUS and closed by RESM (or by the rx
 *     disconnect fallback). lume_render_pause_begin() is idempotent: a host
 *     retry of PAUS cannot nest windows.
 *   - panel_asleep is owned exclusively by lume_display_sleep/wake. The
 *     render-window API never issues panel DCS and never writes panel_asleep.
 *   - redraw_pending is owned by the panel-wake path; ending a render window
 *     does not force a full redraw (no screen state changed while the
 *     frame pump was parked, and the panel never slept).
 */
#include <stdbool.h>
#include <stdatomic.h>

typedef struct {
    atomic_bool frame_paused;    /* render task skips its normal frame while set */
    atomic_bool redraw_pending;  /* one full invalidate owed after panel wake */
    atomic_bool panel_asleep;    /* panel DCS sleep-in applied */
    atomic_bool render_window;   /* PAUS/RESM render-only window is open */
} lume_render_pause_t;

static inline void lume_render_pause_init(lume_render_pause_t *s)
{
    atomic_init(&s->frame_paused, false);
    atomic_init(&s->redraw_pending, false);
    atomic_init(&s->panel_asleep, false);
    atomic_init(&s->render_window, false);
}

/* PAUS: idempotent begin of a render-only pause. No panel side effects. */
static inline void lume_render_pause_begin(lume_render_pause_t *s)
{
    atomic_store(&s->render_window, true);
    atomic_store(&s->frame_paused, true);
}

/* RESM / rx disconnect fallback: close the window without touching the
 * panel. A sleeping panel keeps the frame pump parked until display wake.
 * Returns true when the caller should call lume_lvgl_wake() (something
 * actually changed); false for a duplicate RESM or a sleeping panel. */
static inline bool lume_render_pause_end(lume_render_pause_t *s)
{
    bool was_open = atomic_exchange(&s->render_window, false);
    if (atomic_load(&s->panel_asleep)) return false;
    bool was_paused = atomic_exchange(&s->frame_paused, false);
    return was_open || was_paused;
}

/* --- panel sleep/wake transitions (owned by lume_display_sleep/wake) --- */

/* Park the frame pump before waiting for the render-task acknowledgement. */
static inline void lume_render_panel_sleep_begin(lume_render_pause_t *s)
{
    atomic_store(&s->frame_paused, true);
}

/* Ack timeout or DCS sleep-in failure: restore the pre-sleep pause state.
 * A render window that was opened concurrently must stay paused. */
static inline void lume_render_panel_sleep_abort(lume_render_pause_t *s)
{
    atomic_store(&s->frame_paused, atomic_load(&s->render_window));
}

/* DCS sleep-in succeeded: the panel owner now also holds the pause. */
static inline void lume_render_panel_sleep_done(lume_render_pause_t *s)
{
    atomic_store(&s->panel_asleep, true);
}

/* DCS sleep-out succeeded: wake the frame pump, ask for one full redraw and
 * cancel any render window (a screen-on event outranks a stale TX window). */
static inline void lume_render_panel_wake_done(lume_render_pause_t *s)
{
    atomic_store(&s->panel_asleep, false);
    atomic_store(&s->redraw_pending, true);
    atomic_store(&s->render_window, false);
    atomic_store(&s->frame_paused, false);
}

/* Consume the one-shot full-redraw request (normal frame branch). */
static inline bool lume_render_take_redraw(lume_render_pause_t *s)
{
    return atomic_exchange(&s->redraw_pending, false);
}

/* LVGL SHOT deadlock guard: while paused, a capture needs lv_timer_handler()
 * to emit LV_EVENT_REFR_READY and signal its waiter. `pending` is the return
 * of lume_display_capture_tick(): true while an armed/copying capture exists.
 * The LVGL task polls this every 10 ms until the capture completes, so a
 * SHOT inside a PAUS window finishes well within SHOT_TIMEOUT_MS. The native
 * renderer copies its retained framebuffer instead and needs no refresh. */
static inline bool lume_render_paused_capture_refresh(const lume_render_pause_t *s,
                                                      bool pending)
{
    return atomic_load(&s->frame_paused) && pending;
}
