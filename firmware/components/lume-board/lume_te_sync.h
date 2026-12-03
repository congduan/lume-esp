#pragma once
/* r299: CO5300 TE (Tearing Effect) V-blank sync state machine, shared by
 * lume_display_render.c and the host harness (tests/lume_te_sync.c).
 * Deliberately dependency-free (C11 stdatomic/stdbool/stdint only) so the exact
 * production transitions compile and run on host without FreeRTOS/ESP-IDF.
 *
 * State transitions and invariants:
 *   - armed=false: wait_begin() immediately returns LUME_TE_BYPASS so boards
 *     without a wired TE pin (e.g. Waveshare 2.16) or sleeping panels never
 *     block.
 *   - Reentrancy guard: in_wait is acquired atomically in wait_begin(). A
 *     nested or concurrent caller receives LUME_TE_REENTRANT, increments
 *     reentrant_skips, and does NOT touch the active waiter's state.
 *   - Stale-edge drain: wait_begin() clears edge_pending (recording
 *     stale_drained when an idle edge had arrived since the previous frame) so
 *     the caller always waits for the NEXT V-blank rising edge.
 *   - Bounded wait: wait_end(got_edge) releases in_wait unconditionally and
 *     records either wait_ok (got_edge=true) or wait_timeouts (got_edge=false).
 *     A timeout never leaves in_wait stuck, so subsequent frames recover
 *     cleanly once TE edges resume.
 */
#include <stdbool.h>
#include <stdint.h>
#include <stdatomic.h>

typedef enum {
    LUME_TE_BYPASS    = 0, /* unarmed/disabled: proceed immediately */
    LUME_TE_OK        = 1, /* fresh TE edge observed within timeout */
    LUME_TE_TIMEOUT   = 2, /* timeout elapsed: proceed without deadlock */
    LUME_TE_REENTRANT = 3, /* already waiting: skip without corrupting state */
} lume_te_result_t;

typedef struct {
    atomic_bool armed;
    atomic_bool in_wait;
    atomic_bool edge_pending;
    atomic_uint_least32_t edges;
    uint32_t wait_ok;
    uint32_t wait_timeouts;
    uint32_t reentrant_skips;
    uint32_t stale_drained;
} lume_te_sync_t;

static inline void lume_te_sync_init(lume_te_sync_t *s, bool armed)
{
    if (!s) return;
    atomic_init(&s->armed, armed);
    atomic_init(&s->in_wait, false);
    atomic_init(&s->edge_pending, false);
    atomic_init(&s->edges, 0u);
    s->wait_ok = 0u;
    s->wait_timeouts = 0u;
    s->reentrant_skips = 0u;
    s->stale_drained = 0u;
}

static inline void lume_te_sync_set_armed(lume_te_sync_t *s, bool armed)
{
    if (!s) return;
    atomic_store_explicit(&s->armed, armed, memory_order_release);
}

static inline bool lume_te_sync_is_armed(const lume_te_sync_t *s)
{
    if (!s) return false;
    return atomic_load_explicit(&s->armed, memory_order_acquire);
}

/* ISR / timer safe: record a TE rising edge. */
static inline void lume_te_sync_on_edge(lume_te_sync_t *s)
{
    if (!s) return;
    atomic_fetch_add_explicit(&s->edges, 1u, memory_order_relaxed);
    atomic_store_explicit(&s->edge_pending, true, memory_order_release);
}

static inline uint32_t lume_te_sync_edges(const lume_te_sync_t *s)
{
    if (!s) return 0u;
    return (uint32_t)atomic_load_explicit(&s->edges, memory_order_relaxed);
}

/* Begin a bounded wait for the next TE edge.
 * Returns:
 *   LUME_TE_BYPASS    -> not armed, do not block (caller proceeds as synced)
 *   LUME_TE_REENTRANT -> another wait is already active, do not block
 *   LUME_TE_OK        -> caller owns the wait slot; must drain any stale OS
 *                        semaphore token, block with timeout, and call
 *                        lume_te_sync_wait_end(). */
static inline lume_te_result_t lume_te_sync_wait_begin(lume_te_sync_t *s)
{
    if (!s || !atomic_load_explicit(&s->armed, memory_order_acquire)) {
        return LUME_TE_BYPASS;
    }
    if (atomic_exchange_explicit(&s->in_wait, true, memory_order_acq_rel)) {
        s->reentrant_skips++;
        return LUME_TE_REENTRANT;
    }
    if (atomic_exchange_explicit(&s->edge_pending, false, memory_order_acq_rel)) {
        s->stale_drained++;
    }
    return LUME_TE_OK;
}

/* Complete a wait begun by lume_te_sync_wait_begin() == LUME_TE_OK. */
static inline lume_te_result_t lume_te_sync_wait_end(lume_te_sync_t *s,
                                                     bool got_edge)
{
    if (!s) return LUME_TE_BYPASS;
    atomic_store_explicit(&s->edge_pending, false, memory_order_release);
    atomic_store_explicit(&s->in_wait, false, memory_order_release);
    if (got_edge) {
        s->wait_ok++;
        return LUME_TE_OK;
    }
    s->wait_timeouts++;
    return LUME_TE_TIMEOUT;
}
