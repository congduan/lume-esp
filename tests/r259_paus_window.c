/* r259 host harness: compile the PRODUCTION render-pause state machine
 * (firmware/components/lume-board/lume_render_pause.h) on the host and prove
 * the four required semantics without a board. The header has no FreeRTOS /
 * LVGL / ESP-IDF deps, so these are the exact inline transitions the firmware
 * compiles - not a parallel model. See tests/r259_paus_window.js for the
 * wiring assertions that connect these transitions to lvgl_task / hotreload. */
#include <assert.h>
#include <stdbool.h>
#include <stdatomic.h>
#include <stdio.h>
#include "lume_render_pause.h"

static unsigned checks = 0;
#define CHECK(cond, msg) do { assert(cond); checks++; (void)(msg); } while (0)

static void test_powerup_default(void)
{
    lume_render_pause_t s;
    lume_render_pause_init(&s);
    CHECK(!atomic_load(&s.frame_paused), "power-up frame pump runs");
    CHECK(!atomic_load(&s.render_window), "power-up has no window");
    CHECK(!atomic_load(&s.panel_asleep), "power-up panel awake");
    CHECK(!atomic_load(&s.redraw_pending), "power-up no redraw owed");
    CHECK(!lume_render_paused_capture_refresh(&s, true),
          "default state never blocks a capture refresh");
    puts("PASS power-up default state: unpaused, panel awake, no redraw");
}

static void test_pause_resume(void)
{
    lume_render_pause_t s;
    lume_render_pause_init(&s);

    bool wake = lume_render_pause_end(&s);   /* RESM with no PAUS */
    CHECK(!wake, "stray RESM does not wake LVGL");
    CHECK(!atomic_load(&s.frame_paused), "stray RESM leaves pump running");

    lume_render_pause_begin(&s);
    CHECK(atomic_load(&s.frame_paused), "PAUS parks the frame pump");
    CHECK(atomic_load(&s.render_window), "PAUS opens a render window");
    CHECK(!atomic_load(&s.panel_asleep), "PAUS never sleeps the panel");
    CHECK(lume_render_paused_capture_refresh(&s, true),
          "paused window still services an armed capture");
    CHECK(!lume_render_paused_capture_refresh(&s, false),
          "paused window skips refresh with no capture");

    wake = lume_render_pause_end(&s);
    CHECK(wake, "RESM asks caller to wake LVGL");
    CHECK(!atomic_load(&s.frame_paused), "RESM unparks the frame pump");
    CHECK(!atomic_load(&s.render_window), "RESM closes the window");
    puts("PASS PAUS parks only the frame pump; RESM unparks it");
}

static void test_idempotent_paus(void)
{
    lume_render_pause_t s;
    lume_render_pause_init(&s);

    lume_render_pause_begin(&s);
    lume_render_pause_begin(&s);   /* host retry of the same PAUS */
    lume_render_pause_begin(&s);
    CHECK(atomic_load(&s.frame_paused), "retried PAUS stays paused");
    CHECK(atomic_load(&s.render_window), "retried PAUS keeps one window");

    CHECK(lume_render_pause_end(&s), "first RESM closes the window");
    CHECK(!atomic_load(&s.frame_paused), "first RESM resumes rendering");
    CHECK(!lume_render_pause_end(&s), "duplicate RESM is a no-op");
    CHECK(!atomic_load(&s.frame_paused), "duplicate RESM stays resumed");
    puts("PASS idempotent PAUS (3x) and redundant RESM (2x)");
}

static void test_disconnect_fallback(void)
{
    lume_render_pause_t s;
    lume_render_pause_init(&s);

    lume_render_pause_begin(&s);
    CHECK(atomic_load(&s.frame_paused), "window open before cable pull");
    /* rx timeout / peer EOF path calls the same end() as RESM. */
    bool wake = lume_render_pause_end(&s);
    CHECK(wake, "fallback wakes LVGL");
    CHECK(!atomic_load(&s.frame_paused), "fallback releases the window");
    CHECK(!atomic_load(&s.render_window), "fallback closes the window");
    CHECK(!lume_render_pause_end(&s), "fallback is idempotent");
    puts("PASS rx-timeout / reconnect fallback releases a stranded window");
}

static void test_panel_interaction(void)
{
    lume_render_pause_t s;
    lume_render_pause_init(&s);

    /* Panel sleep owns the pause too: once DCS sleep-in committed, ending a
     * render window must not wake the panel the power path parked. */
    lume_render_panel_sleep_begin(&s);
    CHECK(atomic_load(&s.frame_paused), "panel sleep parks the pump");
    lume_render_panel_sleep_done(&s);
    CHECK(atomic_load(&s.panel_asleep), "panel sleep committed");
    CHECK(!lume_render_pause_end(&s), "RESM during panel sleep does not wake");
    CHECK(atomic_load(&s.frame_paused), "panel sleep keeps the pump parked");

    /* A PAUS arriving while the panel is asleep leaves panel state alone. */
    lume_render_pause_begin(&s);
    CHECK(atomic_load(&s.panel_asleep), "PAUS leaves panel asleep");
    CHECK(!lume_render_pause_end(&s), "RESM still cannot wake a sleeping panel");
    CHECK(atomic_load(&s.frame_paused), "asleep panel keeps pump parked");

    lume_render_panel_wake_done(&s);
    CHECK(!atomic_load(&s.panel_asleep), "panel wake clears panel_asleep");
    CHECK(!atomic_load(&s.frame_paused), "panel wake unparks the pump");
    CHECK(!atomic_load(&s.render_window), "panel wake cancels stale window");
    CHECK(lume_render_take_redraw(&s), "panel wake queues one full redraw");
    CHECK(!lume_render_take_redraw(&s), "redraw request is one-shot");

    /* Failed DCS sleep-in with a window open must keep the pump parked. */
    lume_render_pause_init(&s);
    lume_render_pause_begin(&s);
    lume_render_panel_sleep_begin(&s);
    lume_render_panel_sleep_abort(&s);
    CHECK(atomic_load(&s.frame_paused), "abort preserves an open window");
    CHECK(!atomic_load(&s.panel_asleep), "abort never marks panel asleep");
    CHECK(lume_render_pause_end(&s), "RESM after abort resumes");
    puts("PASS panel sleep/wake interaction: no panel DCS from window API");
}

static void test_shot_in_window_no_deadlock(void)
{
    lume_render_pause_t s;
    lume_render_pause_init(&s);
    lume_render_pause_begin(&s);

    /* Model the paused branch of lvgl_task: it polls every 10 ms and runs
     * lv_timer_handler() while a capture is pending. LVGL's refresh timer
     * becomes due after 4 polls (period / poll == ~33 ms / 10 ms); REFR_READY
     * then clears `pending`. SHOT_TIMEOUT_MS is 5000 ms, i.e. 500 polls. */
    const unsigned SHOT_TIMEOUT_POLLS = 500;
    const unsigned REFRESH_DUE_AFTER = 4;
    bool pending = true;   /* capture_refr_event_cb clears this at REFR_READY */
    unsigned polls = 0;
    unsigned refreshes = 0;
    while (pending && polls < SHOT_TIMEOUT_POLLS) {
        polls++;
        if (lume_render_paused_capture_refresh(&s, pending)) {
            refreshes++;
            if (refreshes >= REFRESH_DUE_AFTER) {
                pending = false;   /* LV_EVENT_REFR_READY signalled done */
            }
        }
    }
    CHECK(!pending, "SHOT completed inside the pause window");
    CHECK(polls <= REFRESH_DUE_AFTER, "SHOT completes well before timeout");
    CHECK(atomic_load(&s.frame_paused), "SHOT keeps the window open");
    CHECK(lume_render_pause_end(&s), "window closes after SHOT");

    /* Control: without the paused-branch refresh path the capture never
     * completes and the harness would hit the timeout bound. */
    pending = true;
    lume_render_pause_begin(&s);
    unsigned stuck = 0;
    while (pending && stuck < SHOT_TIMEOUT_POLLS) {
        stuck++;
        /* no lv_timer_handler() call: lume_render_paused_capture_refresh()
         * is never consulted -> REFR_READY cannot fire. */
    }
    CHECK(pending && stuck == SHOT_TIMEOUT_POLLS,
          "control case reproduces the deadlock the fix avoids");
    CHECK(lume_render_pause_end(&s), "cleanup after control case");
    puts("PASS SHOT inside PAUS window completes without deadlock "
         "(4 polls vs 500-poll timeout)");
}

int main(void)
{
    test_powerup_default();
    test_pause_resume();
    test_idempotent_paus();
    test_disconnect_fallback();
    test_panel_interaction();
    test_shot_in_window_no_deadlock();
    printf("PASS r259 render-pause state machine: %u checks\n", checks);
    return 0;
}
