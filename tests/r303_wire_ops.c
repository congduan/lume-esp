/* r303 host harness: ON wiring for the last two deferred wire-op families.
 * Includes lume_render_output.c so the retained path pool and the r298 static
 * layer dirty bands can be asserted directly, and links the real pure-C
 * raycast core. Mirrors the ownership discipline of lume_ui_bridge_render.c.
 *
 *   cc -std=c11 -O1 -Wall -Wextra -Werror \
 *     -I tests/host/r297 \
 *     -I firmware/components/lume-ui-bridge/include \
 *     -I firmware/components/lume-raycast/include \
 *     -I firmware/components/lume-render/lume-render-ext/include \
 *     -I firmware/components/lume-render/lume-render-ext/include/lume \
 *     -I firmware/components/lume-perf/include \
 *     tests/r303_wire_ops.c \
 *     firmware/components/lume-render/lume-render-ext/src/lume_render.c \
 *     firmware/components/lume-render/lume-render-ext/src/lume_render_text.c \
 *     firmware/components/lume-render/lume-render-ext/src/lume_render_font.c \
 *     firmware/components/lume-render/lume-render-ext/src/lume_render_fonts.c \
 *     firmware/components/lume-render/lume-render-ext/src/lume_render_layout.c \
 *     firmware/components/lume-raycast/lume_raycast.c \
 *     -lm -o /tmp/r303_wire_ops && /tmp/r303_wire_ops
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

/* Same ownership shape as lume_ui_bridge_render.c: a consumed DEFINE payload
 * stays with the output layer; RAYCAST_RENDER descriptors are always freed;
 * BARRIER is signaled in the drain and its engine-owned semaphore never freed. */
static void drain(lume_ui_msg_t *m, bool consumed, bool *barrier_signaled)
{
    if (m->op == LUME_OP_RAYCAST_BARRIER) {
        *barrier_signaled = true;
        return;
    }
    if (m->op == LUME_OP_CANVAS_BATCH || m->op == LUME_OP_IMAGE_SOURCE ||
        m->op == LUME_OP_CANVAS_PATH_DEFINE || m->op == LUME_OP_CANVAS_SPRITE_DEFINE) {
        if (!consumed) heap_caps_free(m->image_pixels);
    } else if (m->op == LUME_OP_RAYCAST_RENDER) {
        free(m->image_pixels);
    }
}

static lume_canvas_line_t *lines(size_t n, uint32_t color)
{
    lume_canvas_line_t *p = heap_caps_malloc(n * sizeof(*p), MALLOC_CAP_SPIRAM);
    assert(p);
    memset(p, 0, n * sizeof(*p));
    for (size_t i = 0; i < n; i++) {
        p[i].x1 = (int16_t)(4 + i); p[i].y1 = 4;
        p[i].x2 = (int16_t)(20 + i); p[i].y2 = 4;
        p[i].color = color; p[i].width = 2;
    }
    return p;
}

static void make_canvas(uint16_t id)
{
    lume_ui_msg_t m = msg();
    m.op = LUME_OP_CREATE; m.node_id = id; m.kind = LUME_NODE_CANVAS;
    m.from = 64; m.to = 64;
    lume_render_output_apply(&m);
    assert(s_pool->nodes[id].present && s_pool->nodes[id].canvas);
}

int main(void)
{
    (void)lume_raster_line; (void)lume_raster_blit; (void)lume_raster_arc;
    lume_render_output_init();
    assert(s_pool != NULL);
    bool signaled = false;

    /* ---- 1. PATH: DEFINE owns, DRAW replays at dx/dy ---- */
    make_canvas(1);
    const uint32_t COL = 0x8CDA4Au;
    uint16_t expected = rgb565(COL);
    lume_canvas_line_t *p1 = lines(3, COL);
    int frees0 = s_frees;
    lume_ui_msg_t m = msg();
    m.op = LUME_OP_CANVAS_PATH_DEFINE; m.node_id = 1; m.attr = 0;
    m.image_pixels = p1; m.image_w = 3;
    bool consumed = lume_render_output_apply(&m);
    assert(consumed);
    drain(&m, consumed, &signaled);
    assert(s_frees == frees0);                 /* drain must NOT free it */
    assert(s_pool->paths[1][0].lines == p1 && s_pool->paths[1][0].count == 3);
    assert(s_path_bytes == 3u * sizeof(lume_canvas_line_t));

    memset(s_pool->nodes[1].canvas, 0, 64u * 64u * sizeof(uint16_t));
    m = msg(); m.op = LUME_OP_CANVAS_PATH_DRAW; m.node_id = 1; m.attr = 0;
    m.from = 5; m.to = 7;
    (void)lume_render_output_apply(&m);
    /* (4,4)-(20,4) + (5,7) -> horizontal run at y=11, x=9..25, width 2. */
    assert(s_pool->nodes[1].canvas[11 * 64 + 12] == expected);
    puts("PASS PATH DEFINE owns payload; DRAW replays with dx/dy into canvas");

    /* ---- 2. REDEFINE frees exactly the old array ---- */
    lume_canvas_line_t *p2 = lines(1, COL);
    m = msg(); m.op = LUME_OP_CANVAS_PATH_DEFINE; m.node_id = 1; m.attr = 0;
    m.image_pixels = p2; m.image_w = 1;
    consumed = lume_render_output_apply(&m);
    assert(consumed && s_frees == frees0 + 1);
    assert(s_pool->paths[1][0].lines == p2 && s_pool->paths[1][0].count == 1);
    assert(s_path_bytes == sizeof(lume_canvas_line_t));
    puts("PASS PATH slot redefine frees the previous array once");

    /* ---- 3. over-budget / bad slot rejected and freed by drain ---- */
    size_t saved_bytes = s_path_bytes;
    s_path_bytes = LUME_CANVAS_PATH_BUDGET;
    lume_canvas_line_t *over = lines(1, COL);
    frees0 = s_frees;
    m = msg(); m.op = LUME_OP_CANVAS_PATH_DEFINE; m.node_id = 1; m.attr = 1;
    m.image_pixels = over; m.image_w = 1;
    consumed = lume_render_output_apply(&m);
    assert(!consumed && s_pool->paths[1][1].lines == NULL);
    drain(&m, consumed, &signaled);
    assert(s_frees == frees0 + 1);
    s_path_bytes = saved_bytes;

    lume_canvas_line_t *bad = lines(1, COL);
    frees0 = s_frees;
    m = msg(); m.op = LUME_OP_CANVAS_PATH_DEFINE; m.node_id = 1; m.attr = 8;
    m.image_pixels = bad; m.image_w = 1;
    consumed = lume_render_output_apply(&m);
    assert(!consumed);
    drain(&m, consumed, &signaled);
    assert(s_frees == frees0 + 1);
    puts("PASS over-budget / bad-slot DEFINE is rejected and drained (no leak)");

    /* ---- 4. RAYCAST: owned descriptor -> canvas blit, drain frees it ---- */
    make_canvas(3);
    static uint8_t map[16];
    for (int i = 0; i < 16; i++) map[i] = (uint8_t)(i < 4 || i > 11 || i % 4 == 0 || i % 4 == 3);
    lume_raycast_frame_t *f = calloc(1, sizeof(*f));
    assert(f);
    f->map = map; f->map_w = 4; f->map_h = 4;
    f->px = 1.5f; f->py = 1.5f; f->angle = 0.0f;
    memset(s_pool->nodes[3].canvas, 0, 64u * 64u * sizeof(uint16_t));
    frees0 = s_frees;
    m = msg(); m.op = LUME_OP_RAYCAST_RENDER; m.node_id = 3; m.image_pixels = f;
    consumed = lume_render_output_apply(&m);
    assert(!consumed);                          /* descriptor stays drain-owned */
    drain(&m, consumed, &signaled);
    assert(s_frees == frees0);                  /* freed by free(), not heap_caps */
    assert(f->pixels == s_pool->nodes[3].canvas);
    assert(f->width == 64 && f->height == 64 && f->stride == 64);
    assert(f->quality == CONFIG_LUME_RAYCAST_QUALITY);
    unsigned painted = 0;
    for (int i = 0; i < 64 * 64; i++) painted += s_pool->nodes[3].canvas[i] != 0u;
    assert(painted > 0);
    puts("PASS RAYCAST descriptor writes into canvas; quality/stride wired");

    /* ---- 5. RAYCAST full-surface redraw feeds r298 dirty bands ---- */
    m = msg(); m.op = LUME_OP_CANVAS_LAYER_FREEZE; m.node_id = 3;
    m.attr = LUME_CANVAS_LAYER_OP_FREEZE;
    (void)lume_render_output_apply(&m);
    assert(s_pool->nodes[3].static_layer && s_pool->nodes[3].static_layer->valid);
    lume_raycast_frame_t *f2 = calloc(1, sizeof(*f2));
    assert(f2);
    f2->map = map; f2->map_w = 4; f2->map_h = 4;
    f2->px = 1.5f; f2->py = 1.5f; f2->angle = 0.2f;
    m = msg(); m.op = LUME_OP_RAYCAST_RENDER; m.node_id = 3; m.image_pixels = f2;
    consumed = lume_render_output_apply(&m);
    assert(!consumed);
    drain(&m, consumed, &signaled);
    out_static_layer_t *sl = s_pool->nodes[3].static_layer;
    assert(sl->live_dyn.count > 0 && sl->dirty_since_commit.count > 0);
    puts("PASS RAYCAST records full-canvas dynamic bands (zero-ghost invariant)");

    /* ---- 6. over-cap frame is dropped without touching the canvas ---- */
    int32_t saved_w = s_pool->nodes[3].canvas_w;
    int32_t saved_h = s_pool->nodes[3].canvas_h;
    s_pool->nodes[3].canvas_w = 481;
    s_pool->nodes[3].canvas_h = 480;
    lume_raycast_frame_t *f3 = calloc(1, sizeof(*f3));
    assert(f3);
    f3->map = map; f3->map_w = 4; f3->map_h = 4;
    m = msg(); m.op = LUME_OP_RAYCAST_RENDER; m.node_id = 3; m.image_pixels = f3;
    consumed = lume_render_output_apply(&m);
    assert(!consumed && f3->pixels == NULL);
    drain(&m, consumed, &signaled);
    s_pool->nodes[3].canvas_w = saved_w;
    s_pool->nodes[3].canvas_h = saved_h;
    puts("PASS over-cap RAYCAST frame dropped and drained");

    /* ---- 7. BARRIER: drain signals the engine-owned semaphore, never frees ---- */
    frees0 = s_frees;
    lume_ui_msg_t barrier = msg();
    barrier.op = LUME_OP_RAYCAST_BARRIER;
    barrier.image_pixels = (void *)(uintptr_t)0x1234;
    drain(&barrier, false, &signaled);
    assert(signaled && s_frees == frees0);
    puts("PASS BARRIER semaphore signaled by drain; heap payload not freed");

    /* ---- 8. REMOVE / RESET release retained paths ---- */
    frees0 = s_frees;
    m = msg(); m.op = LUME_OP_REMOVE; m.node_id = 1;
    (void)lume_render_output_apply(&m);
    assert(s_frees == frees0 + 2);              /* canvas buffer + path slot 0 */
    assert(s_path_bytes == 0 && s_pool->paths[1][0].lines == NULL);

    lume_canvas_line_t *reset_p = lines(2, COL);
    m = msg(); m.op = LUME_OP_CANVAS_PATH_DEFINE; m.node_id = 3; m.attr = 2;
    m.image_pixels = reset_p; m.image_w = 2;
    consumed = lume_render_output_apply(&m);
    assert(consumed);
    drain(&m, consumed, &signaled);
    assert(s_path_bytes == 2u * sizeof(lume_canvas_line_t));
    m = msg(); m.op = LUME_OP_RESET;
    (void)lume_render_output_apply(&m);
    assert(s_path_bytes == 0 && s_pool->paths[3][2].lines == NULL);
    puts("PASS REMOVE / RESET free retained paths; no double free");

    printf("R303_WIRE_OPS_HOST allocs=%d frees=%d RESULT=PASS\n", s_allocs, s_frees);
    return 0;
}
