#pragma once
/* r300 P0: Dependency-free eval-time commit suppression state machine for
 * CONFIG_LUME_RENDER_ENGINE=y. During app eval (LUME_OP_RESET .. FIRSTFRAME),
 * Queue A messages are drained into the retained node pool at 2 ms cadence
 * while full-screen commits are suppressed so the render task never blocks
 * Queue A with 10-23 ms half-built frame flushes ("ui queue full").
 * A 2000 ms timeout fallback prevents deadlock if FIRSTFRAME is ever dropped. */
#include <stdint.h>
#include <stdbool.h>
#include <limits.h>

#define LUME_RENDER_SUPPRESS_TIMEOUT_US 2000000LL /* 2 s deadlock guard */
#define LUME_RENDER_SUPPRESS_POLL_MS    2u        /* fast 2 ms drain cadence */

typedef struct {
    bool     active;
    int64_t  since_us;
    uint32_t suppressed_commits;
    uint32_t timeout_fallbacks;
} lume_render_suppress_t;

static inline void lume_render_suppress_init(lume_render_suppress_t *s)
{
    if (!s) return;
    s->active = false;
    s->since_us = 0;
    s->suppressed_commits = 0u;
    s->timeout_fallbacks = 0u;
}

static inline void lume_render_suppress_begin(lume_render_suppress_t *s,
                                              int64_t now_us)
{
    if (!s) return;
    s->active = true;
    s->since_us = now_us;
    s->suppressed_commits = 0u;
}

/* Returns true if suppression was active and has now been cleared. */
static inline bool lume_render_suppress_end(lume_render_suppress_t *s)
{
    if (!s || !s->active) return false;
    s->active = false;
    s->since_us = 0;
    return true;
}

/* Called at the top of lume_render_output_commit().
 * Returns true if this commit must be skipped (still inside eval window).
 * If the 2 s guard expires, clears active, sets *out_timed_out = true, and
 * returns false so the caller commits the current tree immediately. */
static inline bool lume_render_suppress_should_skip(lume_render_suppress_t *s,
                                                    int64_t now_us,
                                                    bool *out_timed_out)
{
    if (out_timed_out) *out_timed_out = false;
    if (!s || !s->active) return false;
    int64_t elapsed = now_us - s->since_us;
    if (elapsed >= LUME_RENDER_SUPPRESS_TIMEOUT_US) {
        s->active = false;
        s->since_us = 0;
        s->timeout_fallbacks++;
        if (out_timed_out) *out_timed_out = true;
        return false;
    }
    s->suppressed_commits++;
    return true;
}

/* Returns rapid-drain wait_ms (2 ms) while suppressed, 0 if timed out and ready
 * to commit immediately, or UINT32_MAX when suppression is inactive. */
static inline uint32_t lume_render_suppress_wait_ms(const lume_render_suppress_t *s,
                                                    int64_t now_us)
{
    if (!s || !s->active) return UINT32_MAX;
    if ((now_us - s->since_us) >= LUME_RENDER_SUPPRESS_TIMEOUT_US) return 0u;
    return LUME_RENDER_SUPPRESS_POLL_MS;
}
