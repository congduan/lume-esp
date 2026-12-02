/* K4 host test: freestanding raw touch point pipeline (CST9220 frame ->
 * profile orientation -> clamp). Compile with the exact firmware source:
 *
 *   gcc -std=c11 -Wall -Wextra -Werror \
 *     -I firmware/components/lume-board/include \
 *     tests/lume_touch_raw.c firmware/components/lume-board/lume_touch_raw.c \
 *     -o /tmp/lume_touch_raw && /tmp/lume_touch_raw
 *
 * The profile maps below are copied verbatim from the board headers; the
 * golden points are computed from those formulas, not invented. */
#include "lume_touch_raw.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

static int g_pass = 0;

#define CHECK(cond, name) do {                                              \
    assert(cond);                                                           \
    printf("PASS %s\n", name);                                              \
    g_pass++;                                                               \
} while (0)

static void frame_set(uint8_t *f, unsigned tx, unsigned ty,
                      uint8_t pressed, uint8_t ack)
{
    memset(f, 0, LUME_TOUCH_RAW_FRAME_LEN);
    f[0] = pressed ? 0x06 : 0x00;
    f[1] = (uint8_t)(tx >> 4);
    f[2] = (uint8_t)(ty >> 4);
    f[3] = (uint8_t)(((tx & 0x0F) << 4) | (ty & 0x0F));
    f[5] = pressed ? 1 : 0;
    f[6] = ack;
}

/* 2.16: LUME_TOUCH_MAP_X/Y at lume_board_profile.h:153-154. */
static void map_216(uint16_t tx, uint16_t ty, int32_t *x, int32_t *y)
{
    *x = (int32_t)(480 - (int32_t)ty);
    *y = (int32_t)tx;
}

/* 1.75c: profile :143-144. */
static void map_175c(uint16_t tx, uint16_t ty, int32_t *x, int32_t *y)
{
    *x = (int32_t)(466 - 1 - (int32_t)tx);
    *y = (int32_t)(466 - 1 - (int32_t)ty);
}

/* 1.8 V2: profile :334-335. */
static void map_18(uint16_t tx, uint16_t ty, int32_t *x, int32_t *y)
{
    *x = (int32_t)tx;
    *y = (int32_t)ty;
}

typedef struct {
    uint8_t frame[LUME_TOUCH_RAW_FRAME_LEN];
    int fail;
    int calls;
} stub_ctx_t;

static int stub_read(void *ctx, uint8_t *buf, size_t len)
{
    stub_ctx_t *s = (stub_ctx_t *)ctx;
    if (s->fail) return -1;
    s->calls++;
    if (len > LUME_TOUCH_RAW_FRAME_LEN) len = LUME_TOUCH_RAW_FRAME_LEN;
    memcpy(buf, s->frame, len);
    return 0;
}

int main(void)
{
    uint8_t f[LUME_TOUCH_RAW_FRAME_LEN];
    uint16_t tx = 0, ty = 0;
    stub_ctx_t s;
    lume_touch_raw_point_t p;

    frame_set(f, 0x123, 0x045, 1, 0xAB);
    CHECK(lume_touch_raw_parse_cst9220(f, sizeof(f), &tx, &ty) == 1 &&
          tx == 0x123 && ty == 0x045,
          "parse CST9220 nibble-packed x/y matches indev formula");

    frame_set(f, 10, 20, 0, 0xAB);
    f[5] = 1;  /* ACK + count but no press status */
    CHECK(lume_touch_raw_parse_cst9220(f, sizeof(f), &tx, &ty) == 0,
          "no-press status yields no hit (matches frame[0]&0x0F gate)");

    frame_set(f, 10, 20, 1, 0x00);
    CHECK(lume_touch_raw_parse_cst9220(f, sizeof(f), &tx, &ty) == 0,
          "bad ACK yields no hit (matches frame[6] gate)");

    CHECK(lume_touch_raw_parse_cst9220(NULL, sizeof(f), &tx, &ty) < 0 &&
          lume_touch_raw_parse_cst9220(f, 4, &tx, &ty) < 0,
          "malformed frame arguments rejected");

    /* 2.16 raw (0,479) -> mapped (1,0), in-bounds. */
    memset(&s, 0, sizeof(s));
    frame_set(s.frame, 0x000, 0x1DF, 1, 0xAB);
    p.x = -1; p.y = -1; p.pressed = 0;
    CHECK(lume_touch_raw_read(stub_read, &s, map_216, 480, 480, &p) == 0 &&
          p.pressed == 1 && p.x == 1 && p.y == 0,
          "2.16 orientation: x = V_RES - ty, y = tx");

    /* ty=0 maps x=480, clamped to 479 exactly like the indev callback. */
    frame_set(s.frame, 0x010, 0x000, 1, 0xAB);
    CHECK(lume_touch_raw_read(stub_read, &s, map_216, 480, 480, &p) == 0 &&
          p.x == 479 && p.y == 16,
          "2.16 upper-edge clamp x=479 (off-by-one preserved)");

    frame_set(s.frame, 0x010, 0x1E0, 1, 0xAB);  /* ty=480 -> x=0 after clamp */
    CHECK(lume_touch_raw_read(stub_read, &s, map_216, 480, 480, &p) == 0 &&
          p.x == 0, "2.16 negative-side clamp to 0");

    frame_set(s.frame, 0x123, 0x045, 1, 0xAB);
    CHECK(lume_touch_raw_read(stub_read, &s, map_175c, 466, 466, &p) == 0 &&
          p.x == 465 - 0x123 && p.y == 465 - 0x045,
          "1.75c orientation: mirror_x/mirror_y");
    CHECK(lume_touch_raw_read(stub_read, &s, map_18, 480, 480, &p) == 0 &&
          p.x == 0x123 && p.y == 0x045,
          "1.8 orientation: identity");

    /* Release keeps the last point, matching the indev path's policy. */
    frame_set(s.frame, 0x123, 0x045, 0, 0xAB);
    CHECK(lume_touch_raw_read(stub_read, &s, map_18, 480, 480, &p) == 0 &&
          p.pressed == 0 && p.x == 0x123 && p.y == 0x045,
          "release clears pressed, retains last point");

    /* I/O error leaves the point untouched and reports negative. */
    s.fail = 1;
    CHECK(lume_touch_raw_read(stub_read, &s, map_18, 480, 480, &p) < 0 &&
          p.pressed == 0 && p.x == 0x123,
          "I2C error is negative and does not fabricate a point");
    s.fail = 0;

    CHECK(lume_touch_raw_read(NULL, &s, map_18, 480, 480, &p) < 0 &&
          lume_touch_raw_read(stub_read, &s, NULL, 480, 480, &p) < 0,
          "NULL I/O / map callbacks rejected");

    printf("lume_touch_raw: %d checks PASS\n", g_pass);
    return 0;
}
