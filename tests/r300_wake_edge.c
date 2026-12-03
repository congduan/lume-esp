/* r300 P3 host unit test: lume_wake_edge.h edge-triggered wake latch.
 * Verifies burst coalescing (N posts -> 1 wake), re-arming on drain,
 * concurrent post-during-drain re-wake, and exact post/wake telemetry. */
#include "lume_wake_edge.h"
#include <assert.h>
#include <stdio.h>

int main(void)
{
    lume_wake_edge_t w;
    lume_wake_edge_init(&w);

    /* Burst of 100 posts before consumer drains -> exactly 1 wake */
    int wakes = 0;
    for (int i = 0; i < 100; i++) {
        if (lume_wake_edge_on_post(&w)) wakes++;
    }
    assert(wakes == 1);
    assert(lume_wake_edge_posts(&w) == 100u);
    assert(lume_wake_edge_wakes(&w) == 1u);

    /* Consumer begins drain -> latch resets */
    lume_wake_edge_on_drain_begin(&w);

    /* 50 more posts arrive during/after drain -> exactly 1 more wake */
    for (int i = 0; i < 50; i++) {
        if (lume_wake_edge_on_post(&w)) wakes++;
    }
    assert(wakes == 2);
    assert(lume_wake_edge_posts(&w) == 150u);
    assert(lume_wake_edge_wakes(&w) == 2u);

    /* 10 separate single-frame bursts of 32 ops each -> 10 wakes instead of 320 */
    for (int b = 0; b < 10; b++) {
        lume_wake_edge_on_drain_begin(&w);
        for (int i = 0; i < 32; i++) {
            if (lume_wake_edge_on_post(&w)) wakes++;
        }
    }
    assert(wakes == 12);
    assert(lume_wake_edge_posts(&w) == 470u);
    assert(lume_wake_edge_wakes(&w) == 12u);

    printf("PASS r300_wake_edge (posts=%u wakes=%u reduction=%.1f%%)\n",
           (unsigned)lume_wake_edge_posts(&w),
           (unsigned)lume_wake_edge_wakes(&w),
           100.0 * (1.0 - (double)lume_wake_edge_wakes(&w) / (double)lume_wake_edge_posts(&w)));
    return 0;
}
