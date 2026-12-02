/* K4: freestanding raw touch point helpers (see lume_touch_raw.h).
 * No ESP-IDF / LVGL dependency: the host harness compiles this file directly. */
#include "lume_touch_raw.h"

#define LUME_RAW_ACK        0xAB
#define LUME_RAW_PRESS      0x06
#define LUME_RAW_FRAME_MIN  10

int lume_touch_raw_parse_cst9220(const uint8_t *frame, size_t len,
                                 uint16_t *out_tx, uint16_t *out_ty)
{
    if (frame == NULL || out_tx == NULL || out_ty == NULL ||
        len < LUME_RAW_FRAME_MIN) {
        return LUME_TOUCH_RAW_ERR_ARG;
    }
    if (frame[6] != LUME_RAW_ACK) {
        return 0;
    }
    if ((frame[5] & 0x7F) == 0) {
        return 0;
    }
    if ((frame[0] & 0x0F) != LUME_RAW_PRESS) {
        return 0;
    }
    *out_tx = (uint16_t)(((uint16_t)frame[1] << 4) | (frame[3] >> 4));
    *out_ty = (uint16_t)(((uint16_t)frame[2] << 4) | (frame[3] & 0x0F));
    return 1;
}

void lume_touch_raw_clamp(int32_t *x, int32_t *y, uint16_t w, uint16_t h)
{
    if (x == NULL || y == NULL || w == 0 || h == 0) {
        return;
    }
    if (*x < 0) *x = 0;
    if (*y < 0) *y = 0;
    if (*x >= (int32_t)w) *x = (int32_t)w - 1;
    if (*y >= (int32_t)h) *y = (int32_t)h - 1;
}

int lume_touch_raw_read(lume_touch_raw_frame_fn read_frame, void *ctx,
                        lume_touch_raw_map_fn map, uint16_t w, uint16_t h,
                        lume_touch_raw_point_t *point)
{
    uint8_t frame[LUME_TOUCH_RAW_FRAME_LEN] = {0};
    uint16_t tx = 0, ty = 0;
    int32_t px = 0, py = 0;
    int pressed;

    if (read_frame == NULL || map == NULL || point == NULL) {
        return LUME_TOUCH_RAW_ERR_ARG;
    }
    if (read_frame(ctx, frame, sizeof(frame)) != 0) {
        return LUME_TOUCH_RAW_ERR_IO;
    }
    pressed = lume_touch_raw_parse_cst9220(frame, sizeof(frame), &tx, &ty);
    if (pressed < 0) {
        return pressed;
    }
    if (pressed == 0) {
        point->pressed = 0;   /* x/y retained: same policy as the indev path */
        return LUME_TOUCH_RAW_OK;
    }
    map(tx, ty, &px, &py);
    lume_touch_raw_clamp(&px, &py, w, h);
    point->x = (int16_t)px;
    point->y = (int16_t)py;
    point->pressed = 1;
    return LUME_TOUCH_RAW_OK;
}
