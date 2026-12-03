/* r300 P1/P2 host unit test: lume_render_anim.h state machine.
 * Verifies all 4 easing curves (linear, ease-in, ease-out, ease-in-out) at
 * t=0, quarter, midpoint, three-quarters, and end, negative ranges, in-flight
 * replacement sampling + old token discard, cancel semantics, node cleanup,
 * and static-table capacity bounds. */
#include "lume_render_anim.h"
#include "lume_ui_bridge.h"
#include <assert.h>
#include <stdio.h>

_Static_assert(LUME_EASE_LINEAR == 0 && LUME_EASE_IN == 1 &&
               LUME_EASE_OUT == 2 && LUME_EASE_IN_OUT == 3,
               "lume_easing_t wire values match lume_render_anim.h");

int main(void)
{
    /* 1. Easing curves at t=0, 0.25, 0.5, 0.75, 1.0 */
    const int64_t dur = 400000LL; /* 400 ms */
    assert(lume_render_anim_eval(0, 1000, 0, dur, LUME_EASE_LINEAR) == 0);
    assert(lume_render_anim_eval(0, 1000, 100000, dur, LUME_EASE_LINEAR) == 250);
    assert(lume_render_anim_eval(0, 1000, 200000, dur, LUME_EASE_LINEAR) == 500);
    assert(lume_render_anim_eval(0, 1000, 300000, dur, LUME_EASE_LINEAR) == 750);
    assert(lume_render_anim_eval(0, 1000, 400000, dur, LUME_EASE_LINEAR) == 1000);
    assert(lume_render_anim_eval(0, 1000, 500000, dur, LUME_EASE_LINEAR) == 1000);

    /* Cubic ease-in: t^3 -> 0, 15.625, 125, 421.875, 1000 */
    assert(lume_render_anim_eval(0, 1000, 0, dur, LUME_EASE_IN) == 0);
    assert(lume_render_anim_eval(0, 1000, 200000, dur, LUME_EASE_IN) == 125);
    assert(lume_render_anim_eval(0, 1000, 400000, dur, LUME_EASE_IN) == 1000);

    /* Cubic ease-out: 1-(1-t)^3 -> 0, 875 at midpoint, 1000 */
    assert(lume_render_anim_eval(0, 1000, 0, dur, LUME_EASE_OUT) == 0);
    assert(lume_render_anim_eval(0, 1000, 200000, dur, LUME_EASE_OUT) == 875);
    assert(lume_render_anim_eval(0, 1000, 400000, dur, LUME_EASE_OUT) == 1000);

    /* Cubic ease-in-out: 3t^2-2t^3 -> 0, 156, 500, 844, 1000 */
    assert(lume_render_anim_eval(0, 1000, 0, dur, LUME_EASE_IN_OUT) == 0);
    assert(lume_render_anim_eval(0, 1000, 100000, dur, LUME_EASE_IN_OUT) == 156);
    assert(lume_render_anim_eval(0, 1000, 200000, dur, LUME_EASE_IN_OUT) == 500);
    assert(lume_render_anim_eval(0, 1000, 300000, dur, LUME_EASE_IN_OUT) == 844);
    assert(lume_render_anim_eval(0, 1000, 400000, dur, LUME_EASE_IN_OUT) == 1000);

    /* Negative direction symmetry */
    assert(lume_render_anim_eval(255, 0, 0, dur, LUME_EASE_LINEAR) == 255);
    assert(lume_render_anim_eval(255, 0, 200000, dur, LUME_EASE_LINEAR) == 127);
    assert(lume_render_anim_eval(255, 0, 400000, dur, LUME_EASE_LINEAR) == 0);
    assert(lume_render_anim_eval(200, 100, 200000, dur, LUME_EASE_OUT) == 112);
    puts("PASS easing curves (linear, ease-in, ease-out, ease-in-out, negative)");

    /* 2. Table start, midpoint step, completion token */
    lume_render_anim_table_t tbl;
    lume_render_anim_init(&tbl);
    assert(!lume_render_anim_has_active(&tbl));

    assert(lume_render_anim_start(&tbl, 3, LUME_ATTR_X, 10, 110, 200,
                                  LUME_EASE_LINEAR, 42u, 1000000LL, 0u));
    assert(lume_render_anim_has_active(&tbl));
    assert(tbl.active_count == 1u);

    lume_render_anim_update_t ups[8];
    uint32_t toks[8];
    size_t ntok = 99;
    size_t nup = lume_render_anim_step(&tbl, 1100000LL, ups, 8, toks, 8, &ntok);
    assert(nup == 1 && ntok == 0);
    assert(ups[0].node_id == 3 && ups[0].attr == LUME_ATTR_X && ups[0].value == 60);
    assert(lume_render_anim_has_active(&tbl));

    /* End of duration emits exact target + completion token and removes slot */
    nup = lume_render_anim_step(&tbl, 1200000LL, ups, 8, toks, 8, &ntok);
    assert(nup == 1 && ntok == 1);
    assert(ups[0].value == 110 && toks[0] == 42u);
    assert(!lume_render_anim_has_active(&tbl));
    puts("PASS anim table step and onComplete token delivery");

    /* 3. Replacement samples in-flight value and discards old token */
    assert(lume_render_anim_start(&tbl, 5, LUME_ATTR_Y, 0, 200, 200,
                                  LUME_EASE_LINEAR, 100u, 2000000LL, 0u));
    int32_t sampled = -1;
    assert(lume_render_anim_sample(&tbl, 5, LUME_ATTR_Y, 2100000LL, &sampled));
    assert(sampled == 100);
    assert(lume_render_anim_start(&tbl, 5, LUME_ATTR_Y, sampled, 300, 100,
                                  LUME_EASE_LINEAR, 101u, 2100000LL, 0u));
    assert(tbl.active_count == 1u);
    nup = lume_render_anim_step(&tbl, 2150000LL, ups, 8, toks, 8, &ntok);
    assert(nup == 1 && ntok == 0 && ups[0].value == 200);
    nup = lume_render_anim_step(&tbl, 2200000LL, ups, 8, toks, 8, &ntok);
    assert(nup == 1 && ntok == 1 && ups[0].value == 300 && toks[0] == 101u);
    puts("PASS in-flight replacement samples current value and discards old token");

    /* 4. Cancel and cancel_node suppress completion tokens */
    assert(lume_render_anim_start(&tbl, 7, LUME_ATTR_OPACITY, 255, 0, 150,
                                  LUME_EASE_OUT, 200u, 3000000LL, 0u));
    assert(lume_render_anim_start(&tbl, 7, LUME_ATTR_WIDTH, 100, 200, 150,
                                  LUME_EASE_IN, 201u, 3000000LL, 0u));
    assert(tbl.active_count == 2u);
    assert(lume_render_anim_cancel(&tbl, 7, LUME_ATTR_OPACITY));
    assert(tbl.active_count == 1u);
    assert(!lume_render_anim_cancel(&tbl, 7, LUME_ATTR_OPACITY));
    lume_render_anim_cancel_node(&tbl, 7);
    assert(tbl.active_count == 0u);
    nup = lume_render_anim_step(&tbl, 4000000LL, ups, 8, toks, 8, &ntok);
    assert(nup == 0 && ntok == 0);
    puts("PASS cancel and cancel_node drop animations without firing tokens");

    /* 5. Capacity bound */
    for (uint16_t i = 1; i <= LUME_RENDER_ANIM_MAX; i++) {
        assert(lume_render_anim_start(&tbl, i, LUME_ATTR_X, 0, 10, 100,
                                      LUME_EASE_LINEAR, i, 5000000LL, 0u));
    }
    assert(tbl.active_count == LUME_RENDER_ANIM_MAX);
    assert(!lume_render_anim_start(&tbl, 99, LUME_ATTR_Y, 0, 10, 100,
                                   LUME_EASE_LINEAR, 999u, 5000000LL, 0u));
    lume_render_anim_reset(&tbl);
    assert(tbl.active_count == 0u);
    puts("PASS static capacity bound and reset");

    /* Opt-in numeric targets can retarget from the current interpolated value
     * without changing the explicit-animation completion token contract. */
    assert(lume_render_anim_start(&tbl, 9, LUME_ATTR_X, 0, 20, 20,
                                  LUME_EASE_LINEAR, 0u, 6000000LL, 1u));
    assert(lume_render_anim_sample(&tbl, 9, LUME_ATTR_X, 6010000LL, &sampled));
    assert(sampled == 10);
    assert(lume_render_anim_start(&tbl, 9, LUME_ATTR_X, sampled, 30, 20,
                                  LUME_EASE_LINEAR, 0u, 6010000LL, 1u));
    nup = lume_render_anim_step(&tbl, 6020000LL, ups, 8, toks, 8, &ntok);
    assert(nup == 1 && ups[0].value == 20 && ntok == 0);
    nup = lume_render_anim_step(&tbl, 6030000LL, ups, 8, toks, 8, &ntok);
    assert(nup == 1 && ups[0].value == 30 && ntok == 0);
    puts("PASS opt-in numeric interpolation retargets without completion tokens");
    return 0;
}
