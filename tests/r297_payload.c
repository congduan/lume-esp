/* r297 host harness: payload ownership / PSRAM lifecycle for the option-on
 * IMAGE_SOURCE and CANVAS_SPRITE_* wiring. Includes lume_render_output.c so
 * the retained payload pointers can be asserted directly, and links the
 * host-compilable lume-render sources plus tiny ESP-IDF stubs under
 * tests/host/r297/.
 *
 *   cc -std=c11 -O1 -Wall -Wextra -Werror \
 *     -I tests/host/r297 \
 *     -I firmware/components/lume-ui-bridge/include \
 *     -I firmware/components/lume-render/lume-render-ext/include \
 *     -I firmware/components/lume-render/lume-render-ext/include/lume \
 *     -I firmware/components/lume-raycast/include \
 *     -I firmware/components/lume-perf/include \
 *     tests/r297_payload.c \
 *     firmware/components/lume-render/lume-render-ext/src/lume_render.c \
 *     firmware/components/lume-render/lume-render-ext/src/lume_render_text.c \
 *     firmware/components/lume-render/lume-render-ext/src/lume_render_font.c \
 *     firmware/components/lume-render/lume-render-ext/src/lume_render_fonts.c \
 *     firmware/components/lume-render/lume-render-ext/src/lume_render_layout.c \
 *     firmware/components/lume-raycast/lume_raycast.c \
 *     -lm -o /tmp/r297_payload && /tmp/r297_payload
 */
#include "lume_render_output.c"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>

static int s_allocs, s_frees;

void *heap_caps_malloc(size_t size, uint32_t caps)
{
    (void)caps;
    s_allocs++;
    return malloc(size);
}
void heap_caps_free(void *ptr)
{
    if (ptr) s_frees++;
    free(ptr);
}
size_t heap_caps_get_free_size(uint32_t caps) { (void)caps; return 1024u * 1024u; }
int64_t esp_timer_get_time(void) { return 0; }

static lume_ui_msg_t msg(void)
{
    lume_ui_msg_t m;
    memset(&m, 0, sizeof(m));
    return m;
}

/* Mirrors lume_ui_bridge_render.c: the drain frees only when apply() did not
 * take ownership. Every test below calls it for the payload op. */
static void drain_free(lume_ui_msg_t *m, bool consumed)
{
    if (m->op == LUME_OP_CANVAS_BATCH || m->op == LUME_OP_IMAGE_SOURCE ||
        m->op == LUME_OP_CANVAS_PATH_DEFINE || m->op == LUME_OP_CANVAS_SPRITE_DEFINE) {
        if (!consumed) heap_caps_free(m->image_pixels);
    }
}

static uint16_t *payload(uint16_t w, uint16_t h, uint8_t alpha)
{
    size_t n = (size_t)w * h * (alpha ? 3u : 2u);
    uint16_t *p = heap_caps_malloc(n, MALLOC_CAP_SPIRAM);
    assert(p);
    memset(p, 0, n);
    return p;
}

int main(void)
{
    /* Keep header-only raster statics reachable under -Werror. */
    (void)lume_raster_line; (void)lume_raster_ring; (void)lume_raster_arc;
    (void)lume_raster_blit; (void)lume_raster_fill_rounded_rect;

    lume_render_output_init();
    assert(s_pool != NULL);

    /* ---- 1. IMAGE_SOURCE: ownership transfer, no double free ---- */
    lume_ui_msg_t m = msg();
    m.op = LUME_OP_CREATE; m.node_id = 1; m.kind = LUME_NODE_IMAGE;
    m.from = 360; m.to = 360;
    lume_render_output_apply(&m);
    m = msg(); m.op = LUME_OP_SET_ATTR; m.node_id = 1; m.attr = LUME_ATTR_WIDTH; m.value = 360;
    lume_render_output_apply(&m);
    m = msg(); m.op = LUME_OP_SET_ATTR; m.node_id = 1; m.attr = LUME_ATTR_HEIGHT; m.value = 360;
    lume_render_output_apply(&m);
    assert(s_pool->nodes[1].present);

    uint16_t *img1 = payload(360, 360, 0);
    int frees0 = s_frees;
    m = msg(); m.op = LUME_OP_IMAGE_SOURCE; m.node_id = 1;
    m.image_pixels = img1; m.image_w = 360; m.image_h = 360;
    bool consumed = lume_render_output_apply(&m);
    assert(consumed);
    drain_free(&m, consumed);
    assert(s_frees == frees0);                 /* drain must NOT free it */
    assert(s_pool->nodes[1].image == img1);
    puts("PASS IMAGE_SOURCE transfers ownership; drain free is suppressed");

    /* ---- 2. replace frees exactly the old payload ---- */
    uint16_t *img2 = payload(360, 360, 1);
    m = msg(); m.op = LUME_OP_IMAGE_SOURCE; m.node_id = 1;
    m.image_pixels = img2; m.image_w = 360; m.image_h = 360; m.image_alpha = 1;
    consumed = lume_render_output_apply(&m);
    assert(consumed);
    drain_free(&m, consumed);
    assert(s_frees == frees0 + 1);
    assert(s_pool->nodes[1].image == img2);
    assert(s_pool->nodes[1].image_alpha == 1);
    assert(s_pool->nodes[1].image + 360u * 360u ==
           (uint16_t *)(void *)((uint8_t *)img2 + 360u * 360u * 2u));
    puts("PASS IMAGE_SOURCE replace frees old payload once; RGB565A8 plane offset correct");

    /* ---- 3. rejected IMAGE_SOURCE keeps the old free path ---- */
    uint16_t *img_bad = payload(4, 4, 0);
    frees0 = s_frees;
    m = msg(); m.op = LUME_OP_IMAGE_SOURCE; m.node_id = 99;  /* no such node */
    m.image_pixels = img_bad; m.image_w = 4; m.image_h = 4;
    consumed = lume_render_output_apply(&m);
    assert(!consumed);
    assert(s_pool->nodes[1].image == img2);   /* existing image untouched */
    drain_free(&m, consumed);
    assert(s_frees == frees0 + 1);            /* leak guard still fires */
    puts("PASS rejected IMAGE_SOURCE is freed by the drain leak guard");

    /* ---- 4. retained sprite: define owns, draw blits, redefine frees ---- */
    m = msg(); m.op = LUME_OP_CREATE; m.node_id = 2; m.kind = LUME_NODE_CANVAS;
    m.from = 64; m.to = 64;
    lume_render_output_apply(&m);
    assert(s_pool->nodes[2].canvas != NULL);

    uint16_t *sp1 = payload(4, 4, 0);
    sp1[5] = 0x1234;
    frees0 = s_frees;
    m = msg(); m.op = LUME_OP_CANVAS_SPRITE_DEFINE; m.node_id = 2; m.attr = 0;
    m.image_pixels = sp1; m.image_w = 4; m.image_h = 4;
    consumed = lume_render_output_apply(&m);
    assert(consumed);
    drain_free(&m, consumed);
    assert(s_frees == frees0);
    assert(s_pool->sprites[2][0].px == sp1);
    assert(s_sprite_bytes == 4u * 4u * 2u);

    m = msg(); m.op = LUME_OP_CANVAS_SPRITE_DRAW; m.node_id = 2; m.attr = 0;
    m.from = 10; m.to = 10; m.token = 0;
    (void)lume_render_output_apply(&m);
    assert(s_pool->nodes[2].canvas[11 * 64 + 11] == 0x1234);
    puts("PASS sprite DEFINE owns payload; DRAW blits into the canvas surface");

    uint16_t *sp2 = payload(4, 4, 0);
    m = msg(); m.op = LUME_OP_CANVAS_SPRITE_DEFINE; m.node_id = 2; m.attr = 0;
    m.image_pixels = sp2; m.image_w = 4; m.image_h = 4;
    consumed = lume_render_output_apply(&m);
    assert(consumed && s_frees == frees0 + 1);
    assert(s_pool->sprites[2][0].px == sp2);
    puts("PASS sprite slot redefine frees the previous bitmap once");

    /* ---- 5. over-budget / bad slot are rejected and freed by drain ---- */
    uint16_t *sp_big = payload(500, 500, 0);   /* 500000 B > 460800 B budget */
    frees0 = s_frees;
    m = msg(); m.op = LUME_OP_CANVAS_SPRITE_DEFINE; m.node_id = 2; m.attr = 1;
    m.image_pixels = sp_big; m.image_w = 500; m.image_h = 500;
    consumed = lume_render_output_apply(&m);
    assert(!consumed);
    assert(s_pool->sprites[2][1].px == NULL);
    drain_free(&m, consumed);
    assert(s_frees == frees0 + 1);

    uint16_t *sp_bad = payload(2, 2, 0);
    frees0 = s_frees;
    m = msg(); m.op = LUME_OP_CANVAS_SPRITE_DEFINE; m.node_id = 2; m.attr = 8;
    m.image_pixels = sp_bad; m.image_w = 2; m.image_h = 2;
    consumed = lume_render_output_apply(&m);
    assert(!consumed);
    drain_free(&m, consumed);
    assert(s_frees == frees0 + 1);
    puts("PASS over-budget / bad-slot DEFINE is rejected and drained (no leak)");

    /* ---- 6. REMOVE and RESET release all retained payloads ---- */
    frees0 = s_frees;
    m = msg(); m.op = LUME_OP_REMOVE; m.node_id = 2;
    (void)lume_render_output_apply(&m);
    assert(s_frees == frees0 + 2);            /* canvas buffer + sprite slot 0 */
    assert(s_sprite_bytes == 0 && s_canvas_bytes == 0);

    frees0 = s_frees;
    m = msg(); m.op = LUME_OP_RESET;
    (void)lume_render_output_apply(&m);
    assert(s_frees == frees0 + 1);            /* retained IMAGE_SOURCE */
    assert(s_pool->nodes[1].image == NULL);
    assert(s_canvas_bytes == 0 && s_sprite_bytes == 0);
    puts("PASS REMOVE / RESET free retained sprites and images; no double free");

    printf("R297_PAYLOAD_HOST allocs=%d frees=%d RESULT=PASS\n", s_allocs, s_frees);
    return 0;
}
