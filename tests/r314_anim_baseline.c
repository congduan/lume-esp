/* Host timing of the existing ON renderer animation table, without LVGL paint. */
#define _POSIX_C_SOURCE 200809L
#include "lume_render_anim.h"
#include <stdio.h>
#include <time.h>

static double ns(void) {
    struct timespec t;
    clock_gettime(CLOCK_MONOTONIC, &t);
    return (double)t.tv_sec * 1000000000.0 + t.tv_nsec;
}
static volatile int32_t sink;
static void bench(int count) {
    lume_render_anim_table_t table;
    lume_render_anim_update_t updates[64];
    uint32_t tokens[64];
    size_t token_count;
    lume_render_anim_init(&table);
    const uint8_t attrs[3] = {18, 19, 2}; /* LUME_ATTR_X/Y/WIDTH wire IDs */
    for (int i = 0; i < count; i++)
        lume_render_anim_start(&table, (uint16_t)(i / 3 + 1),
            attrs[i % 3], 0, 1000, 60000, 3, 0, 0, 0);
    const int samples = 200000;
    double start = ns();
    for (int i = 0; i < samples; i++) {
        size_t n = lume_render_anim_step(&table, 16000 + i % 1000,
                                         updates, 64, tokens, 64, &token_count);
        sink += updates[n - 1].value;
    }
    printf("ON table %d attrs: %.3f us/tick (%d samples)\n",
           count, (ns() - start) / samples / 1000.0, samples);
}
int main(void) { bench(1); bench(60); return 0; }
