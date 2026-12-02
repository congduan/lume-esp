#ifndef LUME_TOUCH_RAW_H
#define LUME_TOUCH_RAW_H

#include <stddef.h>
#include <stdint.h>

/* K4: raw touch point read that is independent of the LVGL indev callback.
 *
 * This header and its .c are freestanding (stdint/stddef only) so the host
 * harness can compile the exact firmware logic with an injected I2C source.
 * The LVGL indev path in lume_touch.c is NOT modified; this is a second,
 * caller-driven read used by the optional render engine. Board orientation
 * stays the profile's own transform: the caller injects that transform as a
 * function pointer, so the raw path and the indev path share one formula. */

#define LUME_TOUCH_RAW_FRAME_LEN 10

enum {
    LUME_TOUCH_RAW_OK = 0,
    LUME_TOUCH_RAW_ERR_ARG = -1,
    LUME_TOUCH_RAW_ERR_IO = -2,
};

typedef struct {
    int16_t x;
    int16_t y;
    uint8_t pressed;
} lume_touch_raw_point_t;

/* Frame source: return 0 on success, negative on I2C error. */
typedef int (*lume_touch_raw_frame_fn)(void *ctx, uint8_t *buf, size_t len);

/* Board orientation callback: map raw controller (tx,ty) into panel space,
 * before clamping. The firmware passes LUME_TOUCH_MAP_X/Y from the profile. */
typedef void (*lume_touch_raw_map_fn)(uint16_t tx, uint16_t ty,
                                      int32_t *out_x, int32_t *out_y);

/* CST9220 (cst9217 register map) 10-byte data frame. Returns 1 when a press
 * is present, 0 for an acknowledged frame with no touch, negative for a
 * malformed frame. Byte roles mirror lume_touch.c:164-186 exactly. */
int lume_touch_raw_parse_cst9220(const uint8_t *frame, size_t len,
                                 uint16_t *out_tx, uint16_t *out_ty);

/* Clamp a mapped point into the panel geometry (inclusive upper bound). */
void lume_touch_raw_clamp(int32_t *x, int32_t *y, uint16_t w, uint16_t h);

/* Full read: frame I/O -> parse -> profile map -> clamp. The point is in/out:
 * on "no touch" the pressed flag clears but x/y are retained (the indev path
 * does the same), and on I/O error the point is left untouched. */
int lume_touch_raw_read(lume_touch_raw_frame_fn read_frame, void *ctx,
                        lume_touch_raw_map_fn map, uint16_t w, uint16_t h,
                        lume_touch_raw_point_t *point);

#endif
