/* Host gate for the LV_USE_SNAPSHOT path (r251, GO path mechanism slice).
 *
 * Compiles the real vendored lv_snapshot.c with minimal dependency stubs and
 * asserts that the RGB565 snapshot API round-trips a 480x480 plane in Lume's
 * 16bpp configuration. No LVGL build system, no board, no firmware needed:
 *
 *   gcc -std=c11 -Wall -Wextra -Werror -fno-stack-protector \
 *     -DLV_USE_SNAPSHOT=1 \
 *     -I firmware/components/lvgl -I firmware/components/lvgl/src \
 *     tests/lv_snapshot.c \
 *     firmware/components/lvgl/src/others/snapshot/lv_snapshot.c \
 *     -o /tmp/lume_lv_snapshot && /tmp/lume_lv_snapshot
 *
 * The stubs deliberately implement only what lv_snapshot.c calls (nm -u of
 * the compiled object: 20 symbols). lv_obj_redraw() paints a deterministic
 * RGB565 pattern into the layer draw buffer so the content round-trip can be
 * checked byte-for-byte; no real LVGL renderer is involved.
 */
#include "lvgl.h"
#include "src/draw/lv_draw_private.h"
#include "src/core/lv_refr_private.h"
#include "src/display/lv_display_private.h"
#include "src/core/lv_obj_draw_private.h"

#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define SNAP_W 480u
#define SNAP_H 480u
#define SNAP_BYTES (SNAP_W * SNAP_H * 2u) /* 460800 B RGB565 full frame */
#define SNAP_PIXEL ((uint16_t)0x1234u)

#if LV_USE_SNAPSHOT != 1
#error "tests/lv_snapshot.c requires -DLV_USE_SNAPSHOT=1"
#endif

/* Compile-time contract: RGB565 must be 16bpp so 480*480*2 is exact. */
_Static_assert(LV_COLOR_FORMAT_GET_BPP(LV_COLOR_FORMAT_RGB565) == 16,
               "RGB565 must be 16bpp for the snapshot buffer size gate");

static int g_failures;
static uint32_t g_obj_w = SNAP_W, g_obj_h = SNAP_H, g_obj_ext;
static lv_display_t g_disp;
static lv_display_t *g_refreshing;
static lv_area_t g_obj_coords = {0, 0, (int32_t)SNAP_W - 1, (int32_t)SNAP_H - 1};

static void report(const char *name, int ok, const char *why)
{
    if (ok) { printf("PASS %s\n", name); return; }
    printf("FAIL %s: %s\n", name, why);
    g_failures++;
}
#define REQUIRE(cond, msg) do { if (!(cond)) { (msg); } } while (0)

/* ---------- minimal stubs for the 20 symbols used by lv_snapshot.c ------- */

void lv_area_increase(lv_area_t *area, int32_t w_extra, int32_t h_extra)
{
    area->x1 -= w_extra; area->x2 += w_extra;
    area->y1 -= h_extra; area->y2 += h_extra;
}

void *lv_memcpy(void *dst, const void *src, size_t n) { return memcpy(dst, src, n); }

lv_draw_buf_t *lv_draw_buf_create(uint32_t w, uint32_t h, lv_color_format_t cf,
                                  uint32_t stride)
{
    if (stride == 0) stride = w * 2u; /* RGB565 only in this gate */
    size_t need = (size_t)stride * h;
    lv_draw_buf_t *b = (lv_draw_buf_t *)calloc(1, sizeof(*b));
    if (!b) return NULL;
    b->data = (uint8_t *)malloc(need);
    if (!b->data) { free(b); return NULL; }
    b->unaligned_data = b->data;
    b->data_size = (uint32_t)need;
    b->header.magic = LV_IMAGE_HEADER_MAGIC;
    b->header.cf = cf;
    b->header.flags = LV_IMAGE_FLAGS_MODIFIABLE | LV_IMAGE_FLAGS_ALLOCATED;
    b->header.w = w; b->header.h = h; b->header.stride = stride;
    return b;
}

lv_result_t lv_draw_buf_init(lv_draw_buf_t *b, uint32_t w, uint32_t h,
                             lv_color_format_t cf, uint32_t stride,
                             void *data, uint32_t data_size)
{
    if (!b) return LV_RESULT_INVALID;
    if (stride == 0) stride = w * 2u;
    memset(b, 0, sizeof(*b));
    b->header.magic = LV_IMAGE_HEADER_MAGIC;
    b->header.cf = cf;
    b->header.flags = LV_IMAGE_FLAGS_MODIFIABLE;
    b->header.w = w; b->header.h = h; b->header.stride = stride;
    b->data = (uint8_t *)data;
    b->unaligned_data = b->data;
    b->data_size = data_size;
    return LV_RESULT_OK;
}

lv_draw_buf_t *lv_draw_buf_reshape(lv_draw_buf_t *b, lv_color_format_t cf,
                                   uint32_t w, uint32_t h, uint32_t stride)
{
    if (!b) return NULL;
    if (stride == 0) stride = w * 2u;
    if ((size_t)stride * h > b->data_size) return NULL;
    b->header.w = w; b->header.h = h; b->header.stride = stride;
    if (cf != LV_COLOR_FORMAT_UNKNOWN) b->header.cf = cf;
    return b;
}

void lv_draw_buf_clear(lv_draw_buf_t *b, const lv_area_t *a)
{
    (void)a;
    if (b && b->data) memset(b->data, 0, b->data_size);
}

void lv_draw_buf_destroy(lv_draw_buf_t *b)
{
    if (!b) return;
    if (b->header.flags & LV_IMAGE_FLAGS_ALLOCATED) free(b->unaligned_data);
    free(b);
}

void lv_layer_init(lv_layer_t *layer) { memset(layer, 0, sizeof(*layer)); }

void lv_obj_update_layout(const lv_obj_t *obj) { (void)obj; }
int32_t lv_obj_get_width(const lv_obj_t *obj) { (void)obj; return (int32_t)g_obj_w; }
int32_t lv_obj_get_height(const lv_obj_t *obj) { (void)obj; return (int32_t)g_obj_h; }
int32_t lv_obj_get_ext_draw_size(const lv_obj_t *obj) { (void)obj; return (int32_t)g_obj_ext; }
void lv_obj_get_coords(const lv_obj_t *obj, lv_area_t *a) { (void)obj; *a = g_obj_coords; }
lv_display_t *lv_obj_get_display(const lv_obj_t *obj) { (void)obj; return &g_disp; }

lv_display_t *lv_refr_get_disp_refreshing(void) { return g_refreshing; }
void lv_refr_set_disp_refreshing(lv_display_t *d) { g_refreshing = d; }

/* Paint a deterministic pattern so the content round-trip is byte-checkable. */
void lv_obj_redraw(lv_layer_t *layer, lv_obj_t *obj)
{
    (void)obj;
    size_t pixels = (size_t)layer->draw_buf->header.w * layer->draw_buf->header.h;
    uint16_t *px = (uint16_t *)layer->draw_buf->data;
    for (size_t i = 0; i < pixels; i++) px[i] = SNAP_PIXEL;
}

void lv_draw_dispatch_wait_for_request(void) { /* no async draw units */ }
void lv_draw_dispatch(void) { /* no draw tasks in the stub */ }

/* ------------------------------- gates ---------------------------------- */

static int pattern_ok(const uint8_t *data, size_t bytes)
{
    if (!data || bytes != SNAP_BYTES) return 0;
    const uint16_t *px = (const uint16_t *)data;
    for (size_t i = 0; i < bytes / 2u; i++) if (px[i] != SNAP_PIXEL) return 0;
    return 1;
}

int main(void)
{
    /* gate 1: create_draw_buf sizes the buffer from the object geometry */
    g_obj_w = SNAP_W; g_obj_h = SNAP_H; g_obj_ext = 0;
    lv_draw_buf_t *created = lv_snapshot_create_draw_buf((lv_obj_t *)1,
                                                          LV_COLOR_FORMAT_RGB565);
    if (!created) { report("create_draw_buf", 0, "returned NULL"); return 1; }
    int ok = 1;
    REQUIRE(created->header.w == SNAP_W, ok = 0);
    REQUIRE(created->header.h == SNAP_H, ok = 0);
    REQUIRE(created->header.cf == LV_COLOR_FORMAT_RGB565, ok = 0);
    REQUIRE(created->data_size == SNAP_BYTES, ok = 0);
    if (!ok) { char why[128]; snprintf(why, sizeof(why),
        "w=%u h=%u cf=%u data_size=%u want %u",
        created->header.w, created->header.h, (unsigned)created->header.cf,
        created->data_size, SNAP_BYTES); report("create_draw_buf", 0, why); }
    else report("create_draw_buf", 1, "");
    lv_draw_buf_destroy(created);

    /* gate 2: take() round-trips the full 480x480 frame with painted content */
    lv_draw_buf_t *snap = lv_snapshot_take((lv_obj_t *)1, LV_COLOR_FORMAT_RGB565);
    ok = 1;
    REQUIRE(snap != NULL, ok = 0);
    if (!snap) { report("take_480x480", 0, "returned NULL"); return 1; }
    REQUIRE(snap->data_size == SNAP_BYTES, ok = 0);
    REQUIRE(pattern_ok(snap->data, snap->data_size), ok = 0);
    REQUIRE(g_refreshing == NULL, ok = 0); /* refreshing display restored */
    REQUIRE(g_disp.layer_head == NULL, ok = 0); /* layer head restored */
    if (!ok) report("take_480x480", 0, "size/content/display-state mismatch");
    else report("take_480x480", 1, "");
    lv_draw_buf_destroy(snap);

    /* gate 3: deprecated take_to_buf() writes into a caller-provided buffer */
    uint8_t caller[SNAP_BYTES];
    lv_image_dsc_t dsc;
    memset(&dsc, 0, sizeof(dsc));
    lv_result_t res = lv_snapshot_take_to_buf((lv_obj_t *)1,
        LV_COLOR_FORMAT_RGB565, &dsc, caller, (uint32_t)sizeof(caller));
    ok = 1;
    REQUIRE(res == LV_RESULT_OK, ok = 0);
    REQUIRE((uintptr_t)dsc.data == (uintptr_t)caller, ok = 0);
    REQUIRE(dsc.data_size == SNAP_BYTES, ok = 0);
    REQUIRE(pattern_ok(dsc.data, dsc.data_size), ok = 0);
    if (!ok) report("take_to_buf_480x480", 0, "result/descriptor/content mismatch");
    else report("take_to_buf_480x480", 1, "");

    /* gate 4: reshape accepts a smaller plane, rejects one needing >data_size */
    lv_draw_buf_t *r = lv_snapshot_create_draw_buf((lv_obj_t *)1,
                                                    LV_COLOR_FORMAT_RGB565);
    g_obj_w = 100; g_obj_h = 100;
    lv_result_t rr = lv_snapshot_reshape_draw_buf((lv_obj_t *)1, r);
    ok = (rr == LV_RESULT_OK && r->header.w == 100 && r->header.h == 100);
    if (!ok) report("reshape_smaller", 0, "expected OK for 100x100");
    else report("reshape_smaller", 1, "");
    g_obj_w = SNAP_W; g_obj_h = SNAP_H; /* 480*480 = exact fit again */
    rr = lv_snapshot_reshape_draw_buf((lv_obj_t *)1, r);
    ok = (rr == LV_RESULT_OK);
    if (!ok) report("reshape_exact_fit", 0, "expected OK for 480x480");
    else report("reshape_exact_fit", 1, "");
    g_obj_w = 481; /* 481*480*2 = 461760 > 460800 */
    rr = lv_snapshot_reshape_draw_buf((lv_obj_t *)1, r);
    ok = (rr == LV_RESULT_INVALID);
    if (!ok) report("reshape_overflow_rejected", 0, "expected INVALID for 481x480");
    else report("reshape_overflow_rejected", 1, "");
    lv_draw_buf_destroy(r);

    /* gate 5: zero-sized object is refused without allocating */
    g_obj_w = 0; g_obj_h = SNAP_H;
    lv_draw_buf_t *z = lv_snapshot_take((lv_obj_t *)1, LV_COLOR_FORMAT_RGB565);
    report("zero_size_rejected", z == NULL, z ? "expected NULL" : "");
    if (z) lv_draw_buf_destroy(z);

    printf("snapshot buffer = %ux%ux2 = %u bytes\n", SNAP_W, SNAP_H, SNAP_BYTES);
    printf("%s: %d failure(s)\n", g_failures ? "FAIL" : "ALL PASS", g_failures);
    return g_failures ? 1 : 0;
}
