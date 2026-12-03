#pragma once
/* r300 P3: Lock-free edge-triggered wake latch for Queue A (engine -> render).
 * Replaces level-triggered s_wake_cb() on every post with a single 0->1 edge
 * wake per drain cycle using seq_cst Dekker ordering (zero lost wakeups on
 * dual-core ESP32-S3 SMP). Compiled only on CONFIG_LUME_RENDER_ENGINE=y. */
#include <stdatomic.h>
#include <stdbool.h>
#include <stdint.h>

typedef struct {
    atomic_bool notified;
    atomic_uint_fast32_t posts;
    atomic_uint_fast32_t wakes;
} lume_wake_edge_t;

static inline void lume_wake_edge_init(lume_wake_edge_t *w)
{
    if (!w) return;
    atomic_init(&w->notified, false);
    atomic_init(&w->posts, 0u);
    atomic_init(&w->wakes, 0u);
}

/* Producer side: call immediately AFTER xQueueSend() succeeds.
 * Returns true iff the 0->1 edge fired and s_wake_cb() should be called. */
static inline bool lume_wake_edge_on_post(lume_wake_edge_t *w)
{
    if (!w) return true;
    atomic_fetch_add_explicit(&w->posts, 1u, memory_order_relaxed);
    if (!atomic_exchange_explicit(&w->notified, true, memory_order_seq_cst)) {
        atomic_fetch_add_explicit(&w->wakes, 1u, memory_order_relaxed);
        return true;
    }
    return false;
}

/* Consumer side: call immediately BEFORE draining the queue loop.
 * seq_cst prevents any subsequent queue-empty check from hoisting before the
 * flag clear (eliminating the lost-wakeup race on dual-core SMP). */
static inline void lume_wake_edge_on_drain_begin(lume_wake_edge_t *w)
{
    if (!w) return;
    atomic_store_explicit(&w->notified, false, memory_order_seq_cst);
}

static inline uint32_t lume_wake_edge_posts(const lume_wake_edge_t *w)
{
    return w ? (uint32_t)atomic_load_explicit(&w->posts, memory_order_relaxed) : 0u;
}

static inline uint32_t lume_wake_edge_wakes(const lume_wake_edge_t *w)
{
    return w ? (uint32_t)atomic_load_explicit(&w->wakes, memory_order_relaxed) : 0u;
}
