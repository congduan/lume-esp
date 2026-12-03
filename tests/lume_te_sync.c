/* r299 host unit tests for CO5300 TE (Tearing Effect) V-blank sync FSM
 * (firmware/components/lume-board/lume_te_sync.h).
 *
 * Covers:
 *   1. Unarmed / disabled bypass (e.g. Waveshare 2.16 without wired TE GPIO).
 *   2. Normal rising edge arrival within timeout (wait_ok increments).
 *   3. Stale idle-period edge draining before wait (waits for next V-blank).
 *   4. Bounded timeout fallback (wait_timeouts increments, never deadlocks,
 *      in_wait clears cleanly so subsequent waits recover).
 *   5. Reentrancy guard (nested/concurrent wait_begin returns LUME_TE_REENTRANT,
 *      increments reentrant_skips, and does not corrupt active waiter state).
 *   6. Multi-edge ISR burst + disarm/rearm transitions (panel sleep/wake).
 */
#include <assert.h>
#include <stdio.h>
#include "lume_te_sync.h"

static void test_bypass_when_unarmed(void)
{
    lume_te_sync_t te;
    lume_te_sync_init(&te, false);
    assert(!lume_te_sync_is_armed(&te));
    assert(lume_te_sync_wait_begin(&te) == LUME_TE_BYPASS);
    assert(te.wait_ok == 0u && te.wait_timeouts == 0u && te.reentrant_skips == 0u);
    /* Edges arriving while unarmed are still counted without corrupting bypass. */
    lume_te_sync_on_edge(&te);
    assert(lume_te_sync_edges(&te) == 1u);
    assert(lume_te_sync_wait_begin(&te) == LUME_TE_BYPASS);
    puts("PASS te_sync_bypass_when_unarmed");
}

static void test_normal_edge_and_stale_drain(void)
{
    lume_te_sync_t te;
    lume_te_sync_init(&te, true);
    assert(lume_te_sync_is_armed(&te));

    /* First wait: no stale edge, fresh edge arrives during wait. */
    assert(lume_te_sync_wait_begin(&te) == LUME_TE_OK);
    assert(te.stale_drained == 0u);
    lume_te_sync_on_edge(&te);
    assert(lume_te_sync_wait_end(&te, true) == LUME_TE_OK);
    assert(te.wait_ok == 1u && te.wait_timeouts == 0u);
    assert(lume_te_sync_edges(&te) == 1u);

    /* Multiple idle edges arrive between frames: drained as stale before next wait. */
    lume_te_sync_on_edge(&te);
    lume_te_sync_on_edge(&te);
    lume_te_sync_on_edge(&te);
    assert(lume_te_sync_edges(&te) == 4u);
    assert(lume_te_sync_wait_begin(&te) == LUME_TE_OK);
    assert(te.stale_drained == 1u);
    lume_te_sync_on_edge(&te);
    assert(lume_te_sync_wait_end(&te, true) == LUME_TE_OK);
    assert(te.wait_ok == 2u && te.wait_timeouts == 0u);
    assert(lume_te_sync_edges(&te) == 5u);
    puts("PASS te_sync_normal_edge_and_stale_drain");
}

static void test_timeout_and_recovery(void)
{
    lume_te_sync_t te;
    lume_te_sync_init(&te, true);

    /* Timeout: no edge arrives within 25 ms -> LUME_TE_TIMEOUT, in_wait cleared. */
    assert(lume_te_sync_wait_begin(&te) == LUME_TE_OK);
    assert(lume_te_sync_wait_end(&te, false) == LUME_TE_TIMEOUT);
    assert(te.wait_ok == 0u && te.wait_timeouts == 1u);

    /* Consecutive timeout works identically (no stuck state). */
    assert(lume_te_sync_wait_begin(&te) == LUME_TE_OK);
    assert(lume_te_sync_wait_end(&te, false) == LUME_TE_TIMEOUT);
    assert(te.wait_timeouts == 2u);

    /* Recovery: next frame receives a normal rising edge. */
    assert(lume_te_sync_wait_begin(&te) == LUME_TE_OK);
    lume_te_sync_on_edge(&te);
    assert(lume_te_sync_wait_end(&te, true) == LUME_TE_OK);
    assert(te.wait_ok == 1u && te.wait_timeouts == 2u);
    puts("PASS te_sync_timeout_and_recovery");
}

static void test_reentrancy_guard(void)
{
    lume_te_sync_t te;
    lume_te_sync_init(&te, true);

    /* Outer waiter enters wait. */
    assert(lume_te_sync_wait_begin(&te) == LUME_TE_OK);
    /* Nested / concurrent caller must be rejected without touching active wait. */
    assert(lume_te_sync_wait_begin(&te) == LUME_TE_REENTRANT);
    assert(lume_te_sync_wait_begin(&te) == LUME_TE_REENTRANT);
    assert(te.reentrant_skips == 2u);

    /* Outer waiter still completes normally when edge arrives. */
    lume_te_sync_on_edge(&te);
    assert(lume_te_sync_wait_end(&te, true) == LUME_TE_OK);
    assert(te.wait_ok == 1u && te.wait_timeouts == 0u);

    /* Subsequent wait succeeds cleanly. */
    assert(lume_te_sync_wait_begin(&te) == LUME_TE_OK);
    assert(lume_te_sync_wait_end(&te, true) == LUME_TE_OK);
    assert(te.wait_ok == 2u);
    puts("PASS te_sync_reentrancy_guard");
}

static void test_sleep_disarm_rearm(void)
{
    lume_te_sync_t te;
    lume_te_sync_init(&te, true);
    assert(lume_te_sync_wait_begin(&te) == LUME_TE_OK);
    assert(lume_te_sync_wait_end(&te, true) == LUME_TE_OK);

    /* Panel sleep disarms TE wait. */
    lume_te_sync_set_armed(&te, false);
    assert(!lume_te_sync_is_armed(&te));
    assert(lume_te_sync_wait_begin(&te) == LUME_TE_BYPASS);

    /* Panel wake rearms TE wait. */
    lume_te_sync_set_armed(&te, true);
    assert(lume_te_sync_is_armed(&te));
    assert(lume_te_sync_wait_begin(&te) == LUME_TE_OK);
    lume_te_sync_on_edge(&te);
    assert(lume_te_sync_wait_end(&te, true) == LUME_TE_OK);
    assert(te.wait_ok == 2u && te.wait_timeouts == 0u);
    puts("PASS te_sync_sleep_disarm_rearm");
}

int main(void)
{
    test_bypass_when_unarmed();
    test_normal_edge_and_stale_drain();
    test_timeout_and_recovery();
    test_reentrancy_guard();
    test_sleep_disarm_rearm();
    puts("ALL PASS: lume_te_sync");
    return 0;
}
