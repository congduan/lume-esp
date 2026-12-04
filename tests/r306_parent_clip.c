/* r306 host harness: parent-box overflow clipping in ON lume_render_output.c.
 *
 * Verifies:
 *   1. Overflowing child (View/Button/Text) is clipped strictly to parent box.
 *   2. Nested grandparent/parent clipping computes exact intersection.
 *   3. Hidden parent clips all descendants out (0 pixels drawn).
 *   4. Dynamic parent shrink/grow invalidates clipped child bbox (no ghosts).
 *   5. Clipped higher-z opaque node does not suppress lower-z damage outside clip.
 *   6. Clipped static-layer canvas disables direct-canvas bypass and stays
 *      bit-exact between dirty-band commits and full-frame sync.
 */
#include "lume_render_output.c"
#include <assert.h>
#include <stdio.h>
#include <stdlib.h>

void *heap_caps_malloc(size_t size, uint32_t caps)
{
    (void)caps;
    return malloc(size);
}
void heap_caps_free(void *ptr)
{
    free(ptr);
}
size_t heap_caps_get_free_size(uint32_t caps) { (void)caps; return 1024u * 1024u; }

static int64_t s_now_us;
int64_t esp_timer_get_time(void) { return s_now_us; }

static lume_ui_msg_t msg(void)
{
    lume_ui_msg_t m;
    memset(&m, 0, sizeof(m));
    return m;
}

static void create_node(uint16_t id, uint16_t parent, uint8_t kind)
{
    lume_ui_msg_t m = msg();
    m.op = LUME_OP_CREATE;
    m.node_id = id;
    m.parent_id = parent;
    m.kind = kind;
    (void)lume_render_output_apply(&m);
}

static void set_attr(uint16_t id, uint8_t attr, int32_t value)
{
    lume_ui_msg_t m = msg();
    m.op = LUME_OP_SET_ATTR;
    m.node_id = id;
    m.attr = attr;
    m.value = value;
    (void)lume_render_output_apply(&m);
}

static void set_text_attr(uint16_t id, const char *s)
{
    lume_ui_msg_t m = msg();
    m.op = LUME_OP_SET_ATTR;
    m.node_id = id;
    m.attr = LUME_ATTR_TEXT;
    m.text_len = (uint16_t)strlen(s);
    memcpy(m.text, s, m.text_len);
    (void)lume_render_output_apply(&m);
}

static void reset_scene(void)
{
    lume_ui_msg_t m = msg();
    m.op = LUME_OP_RESET;
    (void)lume_render_output_apply(&m);
    m = msg();
    m.op = LUME_OP_FIRSTFRAME;
    (void)lume_render_output_apply(&m);
}

static void commit_now(void)
{
    s_now_us += 100000LL;
    lume_render_output_commit();
}

static uint16_t px_at(const uint16_t *fb, int32_t x, int32_t y)
{
    return fb[(size_t)y * OUT_FRAME_W + (size_t)x];
}

int main(void)
{
    (void)lume_raster_line; (void)lume_raster_blit; (void)lume_raster_arc;
    static uint16_t fb[OUT_FRAME_PX];
    static uint16_t fb_ref[OUT_FRAME_PX];
    const uint16_t BG = rgb565(0x102030u);
    const uint16_t PARENT_BG = rgb565(0x203040u);
    const uint16_t CHILD_BG = rgb565(0xFF4040u);
    const uint16_t LOWER_BG = rgb565(0x40FF40u);

    lume_render_output_init();
    assert(s_pool != NULL);

    /* ---- 1. Single parent clips overflowing child (View + Button + Text) ---- */
    reset_scene();
    create_node(1, 0, LUME_NODE_VIEW);
    set_attr(1, LUME_ATTR_X, 0); set_attr(1, LUME_ATTR_Y, 0);
    set_attr(1, LUME_ATTR_WIDTH, 480); set_attr(1, LUME_ATTR_HEIGHT, 480);
    set_attr(1, LUME_ATTR_BG_COLOR, 0x102030);

    create_node(2, 1, LUME_NODE_VIEW);
    set_attr(2, LUME_ATTR_X, 100); set_attr(2, LUME_ATTR_Y, 100);
    set_attr(2, LUME_ATTR_WIDTH, 80); set_attr(2, LUME_ATTR_HEIGHT, 60);
    set_attr(2, LUME_ATTR_BG_COLOR, 0x203040);

    /* Child overflows all four sides of parent [100,180)x[100,160) */
    create_node(3, 2, LUME_NODE_BUTTON);
    set_attr(3, LUME_ATTR_X, -20); set_attr(3, LUME_ATTR_Y, -10);
    set_attr(3, LUME_ATTR_WIDTH, 140); set_attr(3, LUME_ATTR_HEIGHT, 90);
    set_attr(3, LUME_ATTR_RADIUS, 8);
    set_attr(3, LUME_ATTR_BG_COLOR, 0xFF4040);
    set_text_attr(3, "OVERFLOWING LABEL");

    commit_now();
    assert(lume_render_output_copy_frame(fb, sizeof(fb)));
    for (int y = 0; y < OUT_FRAME_H; y++) {
        for (int x = 0; x < OUT_FRAME_W; x++) {
            if (x < 100 || x >= 180 || y < 100 || y >= 160) {
                assert(px_at(fb, x, y) == BG);
            }
        }
    }
    /* Inside parent, button bg is visible */
    assert(px_at(fb, 105, 105) == CHILD_BG);
    assert(px_at(fb, 179, 159) == CHILD_BG);
    puts("PASS 1: overflowing button+label clipped strictly to parent box");

    /* ---- 2. Nested grandparent/parent intersection ---- */
    reset_scene();
    create_node(1, 0, LUME_NODE_VIEW);
    set_attr(1, LUME_ATTR_X, 0); set_attr(1, LUME_ATTR_Y, 0);
    set_attr(1, LUME_ATTR_WIDTH, 480); set_attr(1, LUME_ATTR_HEIGHT, 480);
    set_attr(1, LUME_ATTR_BG_COLOR, 0x102030);

    /* Grandparent: [50, 200) x [50, 200) */
    create_node(2, 1, LUME_NODE_VIEW);
    set_attr(2, LUME_ATTR_X, 50); set_attr(2, LUME_ATTR_Y, 50);
    set_attr(2, LUME_ATTR_WIDTH, 150); set_attr(2, LUME_ATTR_HEIGHT, 150);

    /* Parent inside GP: [120, 260) x [110, 240) -> intersection [120, 200) x [110, 200) */
    create_node(3, 2, LUME_NODE_VIEW);
    set_attr(3, LUME_ATTR_X, 70); set_attr(3, LUME_ATTR_Y, 60);
    set_attr(3, LUME_ATTR_WIDTH, 140); set_attr(3, LUME_ATTR_HEIGHT, 130);

    /* Child inside Parent: covers [70, 320) x [60, 310) */
    create_node(4, 3, LUME_NODE_VIEW);
    set_attr(4, LUME_ATTR_X, -50); set_attr(4, LUME_ATTR_Y, -50);
    set_attr(4, LUME_ATTR_WIDTH, 250); set_attr(4, LUME_ATTR_HEIGHT, 250);
    set_attr(4, LUME_ATTR_BG_COLOR, 0xFF4040);

    commit_now();
    assert(lume_render_output_copy_frame(fb, sizeof(fb)));
    for (int y = 0; y < OUT_FRAME_H; y++) {
        for (int x = 0; x < OUT_FRAME_W; x++) {
            bool in_clip = (x >= 120 && x < 200 && y >= 110 && y < 200);
            assert(px_at(fb, x, y) == (in_clip ? CHILD_BG : BG));
        }
    }
    puts("PASS 2: nested grandparent/parent clip intersection exact");

    /* ---- 3. Hidden parent clips all descendants out ---- */
    set_attr(3, LUME_ATTR_VISIBLE, 0);
    commit_now();
    assert(lume_render_output_copy_frame(fb, sizeof(fb)));
    for (int y = 0; y < OUT_FRAME_H; y++) {
        for (int x = 0; x < OUT_FRAME_W; x++) {
            assert(px_at(fb, x, y) == BG);
        }
    }
    puts("PASS 3: hidden parent hides descendants and erases old clipped bbox");

    /* ---- 4. Dynamic parent resize (shrink & grow) dirty-band accuracy ---- */
    reset_scene();
    create_node(1, 0, LUME_NODE_VIEW);
    set_attr(1, LUME_ATTR_X, 0); set_attr(1, LUME_ATTR_Y, 0);
    set_attr(1, LUME_ATTR_WIDTH, 480); set_attr(1, LUME_ATTR_HEIGHT, 480);
    set_attr(1, LUME_ATTR_BG_COLOR, 0x102030);

    create_node(2, 1, LUME_NODE_VIEW);
    set_attr(2, LUME_ATTR_X, 60); set_attr(2, LUME_ATTR_Y, 60);
    set_attr(2, LUME_ATTR_WIDTH, 160); set_attr(2, LUME_ATTR_HEIGHT, 100);
    set_attr(2, LUME_ATTR_BG_COLOR, 0x203040);

    create_node(3, 2, LUME_NODE_VIEW);
    set_attr(3, LUME_ATTR_X, 0); set_attr(3, LUME_ATTR_Y, 0);
    set_attr(3, LUME_ATTR_WIDTH, 200); set_attr(3, LUME_ATTR_HEIGHT, 100);
    set_attr(3, LUME_ATTR_BG_COLOR, 0xFF4040);

    commit_now();
    assert(lume_render_output_copy_frame(fb, sizeof(fb)));
    assert(px_at(fb, 219, 100) == CHILD_BG);
    assert(px_at(fb, 220, 100) == BG);

    /* Shrink parent width 160 -> 80 while child stays 200 wide */
    set_attr(2, LUME_ATTR_WIDTH, 80);
    commit_now();
    assert(lume_render_output_copy_frame(fb, sizeof(fb)));
    for (int y = 60; y < 160; y++) {
        for (int x = 60; x < 260; x++) {
            uint16_t exp = (x < 140) ? CHILD_BG : BG;
            assert(px_at(fb, x, y) == exp);
        }
    }

    /* Grow parent width 80 -> 180 */
    set_attr(2, LUME_ATTR_WIDTH, 180);
    commit_now();
    assert(lume_render_output_copy_frame(fb, sizeof(fb)));
    for (int y = 60; y < 160; y++) {
        for (int x = 60; x < 260; x++) {
            uint16_t exp = (x < 240) ? CHILD_BG : BG;
            assert(px_at(fb, x, y) == exp);
        }
    }
    puts("PASS 4: dynamic parent shrink/grow updates dirty bands with zero ghosting");

    /* ---- 5. Clipped higher-z opaque occluder does not suppress lower-z damage ---- */
    reset_scene();
    create_node(1, 0, LUME_NODE_VIEW);
    set_attr(1, LUME_ATTR_X, 0); set_attr(1, LUME_ATTR_Y, 0);
    set_attr(1, LUME_ATTR_WIDTH, 480); set_attr(1, LUME_ATTR_HEIGHT, 480);
    set_attr(1, LUME_ATTR_BG_COLOR, 0x102030);

    /* Lower-z sibling at [40, 240) x [40, 140) */
    create_node(2, 1, LUME_NODE_VIEW);
    set_attr(2, LUME_ATTR_X, 40); set_attr(2, LUME_ATTR_Y, 40);
    set_attr(2, LUME_ATTR_WIDTH, 200); set_attr(2, LUME_ATTR_HEIGHT, 100);
    set_attr(2, LUME_ATTR_BG_COLOR, 0x203040);

    /* Higher-z small clip parent [40, 100) x [40, 140) with wide opaque child [40, 240) */
    create_node(3, 1, LUME_NODE_VIEW);
    set_attr(3, LUME_ATTR_X, 40); set_attr(3, LUME_ATTR_Y, 40);
    set_attr(3, LUME_ATTR_WIDTH, 60); set_attr(3, LUME_ATTR_HEIGHT, 100);

    create_node(4, 3, LUME_NODE_VIEW);
    set_attr(4, LUME_ATTR_X, 0); set_attr(4, LUME_ATTR_Y, 0);
    set_attr(4, LUME_ATTR_WIDTH, 200); set_attr(4, LUME_ATTR_HEIGHT, 100);
    set_attr(4, LUME_ATTR_BG_COLOR, 0xFF4040);

    commit_now();
    assert(lume_render_output_copy_frame(fb, sizeof(fb)));
    assert(px_at(fb, 60, 80) == CHILD_BG);
    assert(px_at(fb, 180, 80) == PARENT_BG);

    /* Now recolor lower-z node 2; region [100, 240) must NOT be occluded by clipped node 4 */
    set_attr(2, LUME_ATTR_BG_COLOR, 0x40FF40);
    commit_now();
    assert(lume_render_output_copy_frame(fb, sizeof(fb)));
    assert(px_at(fb, 60, 80) == CHILD_BG);
    assert(px_at(fb, 180, 80) == LOWER_BG);
    puts("PASS 5: clipped opaque occluder does not suppress visible lower-z damage");

    /* ---- 6. Static-layer canvas inside clipping parent: deterministic & no direct bypass ---- */
    reset_scene();
    create_node(1, 0, LUME_NODE_VIEW);
    set_attr(1, LUME_ATTR_X, 0); set_attr(1, LUME_ATTR_Y, 0);
    set_attr(1, LUME_ATTR_WIDTH, 480); set_attr(1, LUME_ATTR_HEIGHT, 480);
    set_attr(1, LUME_ATTR_BG_COLOR, 0x102030);

    /* Clipping parent [20, 220) x [20, 220) */
    create_node(2, 1, LUME_NODE_VIEW);
    set_attr(2, LUME_ATTR_X, 20); set_attr(2, LUME_ATTR_Y, 20);
    set_attr(2, LUME_ATTR_WIDTH, 200); set_attr(2, LUME_ATTR_HEIGHT, 200);

    /* Full 480x480 canvas at (-20,-20) inside parent -> screen (0,0), clipped to [20,220)x[20,220) */
    lume_ui_msg_t cm = msg();
    cm.op = LUME_OP_CREATE; cm.node_id = 3; cm.parent_id = 2; cm.kind = LUME_NODE_CANVAS;
    cm.from = 480; cm.to = 480;
    (void)lume_render_output_apply(&cm);
    set_attr(3, LUME_ATTR_X, -20); set_attr(3, LUME_ATTR_Y, -20);

    /* Clear canvas to 0x203040 and freeze static layer */
    cm = msg(); cm.op = LUME_OP_CANVAS_DRAW; cm.node_id = 3;
    cm.attr = LUME_DRAW_CLEAR; cm.value = 0x203040;
    (void)lume_render_output_apply(&cm);
    cm = msg(); cm.op = LUME_OP_CANVAS_LAYER_FREEZE; cm.node_id = 3;
    cm.attr = LUME_CANVAS_LAYER_OP_FREEZE;
    (void)lume_render_output_apply(&cm);
    cm = msg(); cm.op = LUME_OP_CANVAS_INVALIDATE; cm.node_id = 3;
    (void)lume_render_output_apply(&cm);
    commit_now();

    /* Draw a dynamic rect straddling the clip boundary [180, 260) x [100, 140) */
    cm = msg(); cm.op = LUME_OP_CANVAS_LAYER_FREEZE; cm.node_id = 3;
    cm.attr = LUME_CANVAS_LAYER_OP_RESTORE;
    (void)lume_render_output_apply(&cm);
    cm = msg(); cm.op = LUME_OP_CANVAS_DRAW; cm.node_id = 3;
    cm.attr = LUME_DRAW_RECT; cm.value = 0xFF4040;
    cm.from = 180; cm.to = 100; cm.duration_ms = 80; cm.token = 40;
    (void)lume_render_output_apply(&cm);
    cm = msg(); cm.op = LUME_OP_CANVAS_INVALIDATE; cm.node_id = 3;
    cm.kind = 1; cm.from = 180; cm.to = 100; cm.duration_ms = 80; cm.token = 40;
    (void)lume_render_output_apply(&cm);
    commit_now();

    /* Must NOT have enabled cmd_direct_canvas on clipped canvas */
    for (size_t k = 0; k < s_list.count; k++) {
        assert(s_pool->cmd_direct_canvas[k] == 0);
    }
    assert(lume_render_output_copy_frame(fb, sizeof(fb)));
    assert(px_at(fb, 219, 120) == CHILD_BG);
    assert(px_at(fb, 220, 120) == BG);
    assert(px_at(fb, 10, 10) == BG);

    /* Force full-frame re-sync and verify bit-exact determinism */
    s_frame_synced = false;
    assert(lume_render_output_copy_frame(fb_ref, sizeof(fb_ref)));
    assert(memcmp(fb, fb_ref, sizeof(fb)) == 0);
    puts("PASS 6: clipped static-layer canvas disables direct bypass and is bit-exact");

    return 0;
}
