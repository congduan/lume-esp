/* r300 P0 host unit test: lume_render_suppress.h state machine. */
#include "lume_render_suppress.h"
#include <assert.h>
#include <stdio.h>

int main(void)
{
    lume_render_suppress_t s;
    lume_render_suppress_init(&s);
    bool to = false;

    /* Initially inactive: commits proceed */
    assert(!lume_render_suppress_should_skip(&s, 1000LL, &to));
    assert(!to);
    assert(lume_render_suppress_wait_ms(&s, 1000LL) == UINT32_MAX);

    /* Begin (RESET): commits suppressed, 2 ms fast drain cadence */
    lume_render_suppress_begin(&s, 1000000LL);
    assert(s.active);
    assert(lume_render_suppress_wait_ms(&s, 1050000LL) == LUME_RENDER_SUPPRESS_POLL_MS);
    for (int i = 0; i < 20; i++) {
        assert(lume_render_suppress_should_skip(&s, 1000000LL + i * 10000LL, &to));
        assert(!to);
    }
    assert(s.suppressed_commits == 20u);

    /* End (FIRSTFRAME): suppression clears cleanly */
    assert(lume_render_suppress_end(&s));
    assert(!lume_render_suppress_end(&s));
    assert(!lume_render_suppress_should_skip(&s, 1250000LL, &to));
    assert(!to);
    assert(lume_render_suppress_wait_ms(&s, 1250000LL) == UINT32_MAX);

    /* Timeout fallback (>2 s without FIRSTFRAME) */
    lume_render_suppress_begin(&s, 5000000LL);
    assert(lume_render_suppress_should_skip(&s, 6999999LL, &to));
    assert(!to);
    assert(lume_render_suppress_wait_ms(&s, 7000000LL) == 0u);
    assert(!lume_render_suppress_should_skip(&s, 7000000LL, &to));
    assert(to);
    assert(!s.active);
    assert(s.timeout_fallbacks == 1u);

    puts("PASS r300_suppress_fsm (suppress, firstframe release, 2s timeout fallback)");
    return 0;
}
