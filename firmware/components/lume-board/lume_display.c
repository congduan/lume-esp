/**
 * CO5300 QSPI AMOLED — clean-room esp_lcd bring-up + LVGL display.
 *
 * Board wiring, geometry, QSPI timing, opcodes and the vendor init command
 * table all come from the selected board profile (lume_board_profile.h, via
 * lume_pins.h); see firmware/boards/README.md and docs/r27-board-param-audit.md.
 * The driver below deliberately contains no board-specific literals.
 *
 * Protocol evidence (read from vendor / IDF source before writing):
 *  - waveshare/esp32_s3_touch_amoled_2_16 BSP v1.0.0 AND v2.0.1,
 *      esp32_s3_touch_amoled_2_16.c:53-71   -> CO5300 init command table
 *      esp32_s3_touch_amoled_2_16.c:424-468 -> bsp_display_new(): QSPI bus
 *        config, panel-io config, vendor flags, reset/init/display-on order
 *      esp32_s3_touch_amoled_2_16.c:499-542 -> LVGL display: double PSRAM buffer
 *  - espressif/esp_lcd_co5300 v1.0.0,
 *      esp_lcd_co5300_spi.c:23-25    -> QSPI opcodes
 *      esp_lcd_co5300_spi.c:142-160  -> tx_param()/tx_color() encode a 32-bit
 *        QSPI command word: (reg<<8) | (opcode<<24), with lcd_cmd_bits=32
 *      esp_lcd_co5300_spi.c:174-190  -> hardware reset timings
 *      esp_lcd_co5300_spi.c:261-290  -> draw_bitmap(): CASET/RASET/RAMWR
 *  - ESP-IDF v5.5.5 esp_lcd/spi/esp_lcd_panel_io_spi.c:398-401 -> quad_mode
 *    sets SPI_TRANS_MODE_QIO on the color phase (that is the QSPI data path)
 *
 * KEY FINDING — the user's premise "QSPI 用 esp_lcd_panel_io_spi 不对" is only
 * half right: the official driver DOES call esp_lcd_new_panel_io_spi(), but in
 * QSPI mode (lcd_cmd_bits=32 + flags.quad_mode=true) with a 32-bit command
 * word [opcode:8][0:8][reg:8][0:8]. A plain 8-bit SPI config is what is wrong.
 */
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
#include "driver/gpio.h"
#include "driver/spi_master.h"
#include "esp_check.h"
#include "esp_heap_caps.h"
#include "esp_lcd_panel_io.h"
#include "esp_lcd_io_spi.h"
#include "esp_log.h"
#include "lvgl.h"
#include "lume_pins.h"
#include "lume_board.h"
#include "lume_board_internal.h"
#include "lume_perf.h"
#include <string.h>

/* Board profile (lume_board_profile.h, re-exported by lume_pins.h) supplies
 * geometry, QSPI bus timing, opcodes and DCS registers. Local aliases keep the
 * driver readable without restating any board value in this file. */
#define LCD_H_RES       LUME_LCD_H_RES
#define LCD_V_RES       LUME_LCD_V_RES
#define LCD_BPP         LUME_LCD_BPP
#define LCD_SPI_HOST    LUME_LCD_SPI_HOST
/* CO5300 datasheet: 20 ns minimum write cycle (50 MHz). The requested
 * Default is 40 MHz — the Waveshare BSP / Brookesia / esp_lcd_co5300 macro
 * default, and the only speed with prior art on this panel. The datasheet
 * allows up to 50 MHz (20 ns min write cycle); higher values (e.g. 80) are
 * experimental overclocks selectable via Kconfig, pending board validation. */
#define LCD_PCLK_HZ     LUME_LCD_PCLK_HZ
/* The A/B height is selected by Kconfig; 48 falls back to 20 on allocation failure. */
#define DRAW_BUF_LINES CONFIG_LUME_DRAW_BUF_LINES

#define QSPI_OP_WRITE_CMD   LUME_LCD_QSPI_OP_WRITE_CMD
#define QSPI_OP_WRITE_COLOR LUME_LCD_QSPI_OP_WRITE_COLOR

#define LCD_CMD_CASET   LUME_LCD_CMD_CASET
#define LCD_CMD_RASET   LUME_LCD_CMD_RASET
#define LCD_CMD_RAMWR   LUME_LCD_CMD_RAMWR

/* Build the 32-bit QSPI command word (esp_lcd_co5300_spi.c:142-160). */
static inline int qspi_cmd(uint8_t reg, uint8_t opcode)
{
    return (int)(((uint32_t)opcode << 24) | ((uint32_t)reg << 8));
}

typedef struct {
    uint8_t cmd;
    const uint8_t *data;
    uint8_t len;
    uint16_t delay_ms;
} lume_init_cmd_t;

/* Board profile owns the CO5300 vendor init sequence (Waveshare BSP
 * 1.0.0/2.0.1 esp32_s3_touch_amoled_2_16.c:53-71). CASET/RASET bounds are
 * derived from LUME_LCD_H_RES/V_RES in the profile. */
static const lume_init_cmd_t s_init_cmds[] = {
    LUME_LCD_INIT_CMDS
};

static const char *TAG = "lume-display";
static esp_lcd_panel_io_handle_t s_io;
static lv_display_t *s_disp;
#if CONFIG_LUME_PERF_PROFILE
static bool s_flushed_this_refresh;
static int64_t s_render_start;
static int64_t s_refr_start;
static int64_t s_m3_last_us;
static uint32_t s_m3_flush_us;
static uint32_t s_m3_px;
static void refr_start_cb(lv_event_t *e)
{
    (void)e;
    s_refr_start = lume_perf_now();
    s_m3_flush_us = 0;
    s_m3_px = 0;
}
static void render_start_cb(lv_event_t *e) { (void)e; s_render_start = lume_perf_now(); }
static void render_ready_cb(lv_event_t *e)
{
    (void)e;
    lume_perf_add(LUME_PERF_RENDER, lume_perf_now() - s_render_start);
}
#endif

/* ------------------------------------------------------------------ */
/* Debug screen capture (r35) — see lume_board.h for the contract.     */
/*                                                                      */
/* Cross-thread model (same discipline as the rest of the file,         */
/* LV_USE_OS == LV_OS_NONE): flush_cb, capture_refr_event_cb and        */
/* capture_tick() run ONLY on the LVGL task. The requesting task        */
/* (lume-hotreload) touches the state only under s_cap_lock, waits on   */
/* its own semaphore and then reads the finished shadow buffer. The     */
/* shadow buffer is allocated once and never freed, so flush_cb can     */
/* never copy into released memory even if a capture is cancelled       */
/* mid-flight (docs/KNOWN-SIMPLIFICATIONS.md).                          */
static SemaphoreHandle_t s_cap_lock;   /* guards done/cancel/req        */
static uint8_t *s_cap_buf;             /* PSRAM shadow, w*h*2 bytes     */
static size_t   s_cap_stride;          /* destination row bytes (w*2)   */
static uint16_t s_cap_w, s_cap_h;
static SemaphoreHandle_t s_cap_done;   /* non-NULL <=> capture pending  */
static volatile bool s_cap_req;        /* request -> LVGL tick          */
static volatile bool s_cap_cancel;     /* cancel   -> LVGL tick         */
static volatile bool s_cap_copying;    /* LVGL task: flush_cb copies    */
static const uint8_t *s_cap_ready;     /* fresh frame, NULL when armed  */

/* flush_cb hook (LVGL task): copy the flushed area into the shadow buffer
 * BEFORE the panel byte swap, so the shadow holds host-order (little-endian)
 * RGB565 — the layout a BMP/PNG encoder on the host expects. */
static void capture_copy_area(const lv_area_t *area, const uint8_t *px_map)
{
    if (!s_cap_copying || s_cap_buf == NULL) {
        return;
    }
    int32_t x1 = area->x1, x2 = area->x2;
    int32_t y1 = area->y1, y2 = area->y2;
    if (x2 >= s_cap_w) x2 = (int32_t)s_cap_w - 1;
    if (y2 >= s_cap_h) y2 = (int32_t)s_cap_h - 1;
    if (x1 < 0 || y1 < 0 || x1 > x2 || y1 > y2) {
        return;
    }
    const uint32_t src_stride = lv_draw_buf_width_to_stride(
        lv_area_get_width(area), lv_display_get_color_format(s_disp));
    const size_t row_bytes = (size_t)(x2 - x1 + 1) * (LCD_BPP / 8);
    for (int32_t y = y1; y <= y2; y++) {
        memcpy(s_cap_buf + (size_t)y * s_cap_stride + (size_t)x1 * (LCD_BPP / 8),
               px_map + (size_t)(y - y1) * src_stride, row_bytes);
    }
}

/* LV_EVENT_REFR_READY (LVGL task): every flush_cb of the refresh cycle ran
 * before this point (lv_refr.c: refr_invalid_areas -> REFR_READY), so the
 * shadow buffer is complete. Never signals a capture the caller cancelled
 * (s_cap_done already cleared under the lock). */
static void capture_refr_event_cb(lv_event_t *e)
{
    (void)e;
#if CONFIG_LUME_PERF_PROFILE
    if (s_flushed_this_refresh) {
        int64_t end_us = lume_perf_now();
        uint32_t frame_us = (uint32_t)(end_us - s_refr_start);
        uint32_t dt_us = s_m3_last_us ? (uint32_t)(end_us - s_m3_last_us) : 0;
        s_m3_last_us = end_us;
        lume_perf_frame();
        ESP_LOGI("lume-perf", "M3 frame_us=%u flush_us=%u px=%u dt_us=%u",
                 (unsigned)frame_us, (unsigned)s_m3_flush_us,
                 (unsigned)s_m3_px, (unsigned)dt_us);
    }
    s_flushed_this_refresh = false;
#endif
    if (!s_cap_copying || s_cap_lock == NULL) {
        return;
    }
    s_cap_copying = false;
    s_cap_ready = s_cap_buf;
    xSemaphoreTake(s_cap_lock, portMAX_DELAY);
    SemaphoreHandle_t done = s_cap_done;
    s_cap_done = NULL;
    xSemaphoreGive(s_cap_lock);
    if (done != NULL) {
        xSemaphoreGive(done);
    }
}

bool lume_display_capture_tick(void)
{
    /* LVGL task only (lume_board.c lvgl_task loop, including its paused
     * branch since r259). Returns true while a capture is still pending so
     * the caller can keep driving refreshes until REFR_READY completes it. */
    if (s_cap_lock == NULL) {
        return false;
    }
    bool start = false;
    bool pending = false;
    xSemaphoreTake(s_cap_lock, portMAX_DELAY);
    if (s_cap_cancel) {
        s_cap_cancel = false;
        s_cap_req = false;
        s_cap_copying = false;
        s_cap_done = NULL;      /* caller already gave up; drop its handle */
    } else if (s_cap_req && s_cap_done != NULL) {
        s_cap_req = false;
        s_cap_ready = NULL;
        start = true;
    }
    pending = s_cap_done != NULL;  /* still armed or copying */
    xSemaphoreGive(s_cap_lock);
    if (start) {
        s_cap_copying = true;
        /* Force a full-frame refresh: with no dirty areas LVGL emits
         * REFR_REQUEST only (lv_refr.c), never START/READY + flushes. */
        lume_display_invalidate_all();
    }
    return pending;
}

esp_err_t lume_display_capture(SemaphoreHandle_t done,
                               uint16_t *out_w, uint16_t *out_h)
{
    if (s_disp == NULL || done == NULL || s_cap_lock == NULL) {
        return ESP_ERR_INVALID_STATE;
    }
    esp_err_t err = ESP_OK;
    xSemaphoreTake(s_cap_lock, portMAX_DELAY);
    if (s_cap_done != NULL) {
        err = ESP_ERR_INVALID_STATE;    /* one capture at a time */
    } else {
        if (s_cap_buf == NULL) {
            const uint16_t w =
                (uint16_t)lv_display_get_horizontal_resolution(s_disp);
            const uint16_t h =
                (uint16_t)lv_display_get_vertical_resolution(s_disp);
            uint8_t *buf = heap_caps_malloc(
                (size_t)w * h * (LCD_BPP / 8), MALLOC_CAP_SPIRAM);
            if (buf == NULL) {
                ESP_LOGE(TAG, "capture shadow alloc failed (%ux%u RGB565)",
                         w, h);
                err = ESP_ERR_NO_MEM;
            } else {
                s_cap_buf = buf;
                s_cap_w = w;
                s_cap_h = h;
                s_cap_stride = (size_t)w * (LCD_BPP / 8);
                ESP_LOGI(TAG, "capture shadow ready (%ux%u RGB565, %u B PSRAM)",
                         w, h, (unsigned)((size_t)w * h * (LCD_BPP / 8)));
            }
        }
        if (err == ESP_OK) {
            s_cap_ready = NULL;
            s_cap_done = done;
            s_cap_req = true;
            lume_lvgl_wake(); /* arm tick consumes this on the next loop */
        }
    }
    xSemaphoreGive(s_cap_lock);
    if (err == ESP_OK) {
        if (out_w != NULL) *out_w = s_cap_w;
        if (out_h != NULL) *out_h = s_cap_h;
    }
    return err;
}

const uint8_t *lume_display_capture_buf(uint16_t *out_w, uint16_t *out_h)
{
    if (out_w != NULL) *out_w = s_cap_w;
    if (out_h != NULL) *out_h = s_cap_h;
    return s_cap_ready;
}

void lume_display_capture_cancel(void)
{
    if (s_cap_lock == NULL) {
        return;
    }
    /* Synchronously invalidate the pending capture so the REFR callback can
     * never signal a semaphore the caller is about to delete (a refresh cycle
     * completing between cancel() and the LVGL task's next tick would still
     * see s_cap_done set otherwise). The tick later resets copying/req. */
    xSemaphoreTake(s_cap_lock, portMAX_DELAY);
    s_cap_cancel = s_cap_done != NULL;
    s_cap_done = NULL;
    xSemaphoreGive(s_cap_lock);
}

esp_err_t lume_panel_sleep(void)
{
    if (s_io == NULL) return ESP_ERR_INVALID_STATE;
    /* MIPI DCS sleep-in; keep the panel powered so touch stays alive. */
    esp_err_t err = esp_lcd_panel_io_tx_param(s_io,
                        qspi_cmd(LUME_LCD_CMD_SLEEP_IN, QSPI_OP_WRITE_CMD), NULL, 0);
    if (err == ESP_OK) vTaskDelay(pdMS_TO_TICKS(LUME_LCD_SLEEP_IN_SETTLE_MS));
    return err;
}

esp_err_t lume_panel_wake(void)
{
    if (s_io == NULL) return ESP_ERR_INVALID_STATE;
    /* The vendor init table waits after the same sleep-out command. */
    esp_err_t err = esp_lcd_panel_io_tx_param(s_io,
                        qspi_cmd(LUME_LCD_CMD_SLEEP_OUT, QSPI_OP_WRITE_CMD), NULL, 0);
    if (err == ESP_OK) vTaskDelay(pdMS_TO_TICKS(LUME_LCD_SLEEP_OUT_SETTLE_MS));
    return err;
}

void lume_display_invalidate_all(void)
{
    if (s_disp != NULL) lv_obj_invalidate(lv_screen_active());
}

/* CO5300 quirk kept from the vendor BSP (bsp v2.0.1 rounder_event_cb:391-405):
 * round the area start down to even and the end up to odd (2-pixel window).
 * Partial updates at odd boundaries render incorrectly on this panel.
 * LVGL 9 path: LV_EVENT_INVALIDATE_AREA, same hook the BSP uses. */
static void rounder_event_cb(lv_event_t *e)
{
    lv_area_t *area = (lv_area_t *)lv_event_get_param(e);
    if (area == NULL) {
        return;
    }
    area->x1 = (area->x1 >> 1) << 1;
    area->y1 = (area->y1 >> 1) << 1;
    area->x2 = ((area->x2 >> 1) << 1) + 1;
    area->y2 = ((area->y2 >> 1) << 1) + 1;
}

#if CONFIG_LUME_RENDER_ENGINE
/* K6 r289: async ping-pong double-buffered QSPI DMA band pipeline.
 * Reuses the two internal DMA SRAM buffers allocated in lume_display_init()
 * (LVGL's flush_cb is a no-op and its refr timer is paused in option-on).
 * CPU copies & byte-swaps band N+1 into s_render_buf[idx] while SPI GDMA
 * streams band N from s_render_buf[1 - idx]; tx_color returns immediately so
 * the final band of frame N overlaps with frame N+1 CPU rasterisation. */
static uint16_t *s_render_buf[2];
static int32_t s_render_buf_px;
static uint8_t s_render_buf_idx;
static volatile bool s_render_dma_inflight;

static inline void copy_swap_rgb565(uint16_t *dst, const uint16_t *src, size_t count)
{
    if ((((uintptr_t)dst | (uintptr_t)src) & 3u) == 0) {
        size_t pairs = count >> 1;
        uint32_t *d32 = (uint32_t *)dst;
        const uint32_t *s32 = (const uint32_t *)src;
        for (size_t i = 0; i < pairs; i++) {
            uint32_t v = s32[i];
            d32[i] = ((v & 0x00FF00FFu) << 8) | ((v >> 8) & 0x00FF00FFu);
        }
        if (count & 1u) {
            uint16_t v = src[count - 1];
            dst[count - 1] = (uint16_t)((v << 8) | (v >> 8));
        }
        return;
    }
    for (size_t i = 0; i < count; i++) {
        uint16_t v = src[i];
        dst[i] = (uint16_t)((v << 8) | (v >> 8));
    }
}
#endif

/* Fires in SPI ISR context when the last color DMA chunk completes. */
static bool flush_ready_cb(esp_lcd_panel_io_handle_t io,
                           esp_lcd_panel_io_event_data_t *edata, void *user_ctx)
{
    (void)io;
    (void)edata;
    (void)user_ctx;
#if CONFIG_LUME_RENDER_ENGINE
    s_render_dma_inflight = false;
    return false;
#endif
    if (s_disp != NULL) {
        lv_display_flush_ready(s_disp);
    }
    return false;
}

static void flush_cb(lv_display_t *disp, const lv_area_t *area, uint8_t *px_map)
{
#if CONFIG_LUME_PERF_PROFILE
    int64_t flush_start = lume_perf_now();
    unsigned transactions = 0;
#endif
    (void)disp;
#if CONFIG_LUME_RENDER_ENGINE
    /* K5: option-on owns the panel; LVGL's (empty) object tree must never
     * overwrite a frame committed through lume-render. */
    (void)area;
    (void)px_map;
    lv_display_flush_ready(s_disp);
    return;
#endif
    /* r45: CO5300 physical column gap (16 on the 1.8 V2, 0 on the 2.16).
     * Add the profile offset to the CASET source coordinates only. The
     * LVGL draw buffer, capture_copy_area() and px_count stay in logical
     * coordinates (the offset cancels in x2-x1). Lume drives the
     * esp_lcd_panel_io directly (no esp_lcd_panel_handle_t for set_gap). */
    int32_t x1 = area->x1 + LUME_LCD_COLUMN_OFFSET, x2 = area->x2 + LUME_LCD_COLUMN_OFFSET;
    int32_t y1 = area->y1, y2 = area->y2;

    const size_t px_count = (size_t)(x2 - x1 + 1) * (size_t)(y2 - y1 + 1);
    const size_t len = px_count * (LCD_BPP / 8);

    /* CO5300 0x3A=0x55 (16 bit/pixel) expects big-endian RGB565 on the wire;
     * LVGL renders little-endian and esp_lcd streams the buffer verbatim.
     * Swap in place before DMA, same as esp_lvgl_port_disp.c:739-741 does when
     * swap_bytes is set. Safe with PARTIAL render mode: LVGL rewrites the whole
     * area on the next frame before flushing again. */
    capture_copy_area(area, px_map);   /* debug capture: pre-swap LE copy */
    lv_draw_sw_rgb565_swap(px_map, (uint32_t)px_count);

    const uint8_t col[4] = {(uint8_t)(x1 >> 8), (uint8_t)x1,
                            (uint8_t)(x2 >> 8), (uint8_t)x2};
    const uint8_t row[4] = {(uint8_t)(y1 >> 8), (uint8_t)y1,
                            (uint8_t)(y2 >> 8), (uint8_t)y2};

    esp_err_t err = esp_lcd_panel_io_tx_param(s_io, qspi_cmd(LCD_CMD_CASET, QSPI_OP_WRITE_CMD),
                                              col, sizeof(col));
#if CONFIG_LUME_PERF_PROFILE
    transactions++;
#endif
    if (err == ESP_OK) {
        err = esp_lcd_panel_io_tx_param(s_io, qspi_cmd(LCD_CMD_RASET, QSPI_OP_WRITE_CMD),
                                        row, sizeof(row));
#if CONFIG_LUME_PERF_PROFILE
        transactions++;
#endif
    }
    if (err == ESP_OK) {
        err = esp_lcd_panel_io_tx_color(s_io, qspi_cmd(LCD_CMD_RAMWR, QSPI_OP_WRITE_COLOR),
                                        px_map, len);
#if CONFIG_LUME_PERF_PROFILE
        transactions++;
#endif
    }
#if CONFIG_LUME_PERF_PROFILE
    int64_t flush_dt = lume_perf_now() - flush_start;
    lume_perf_flush_count(transactions);
    lume_perf_add(LUME_PERF_FLUSH, flush_dt);
    s_m3_flush_us += (uint32_t)(flush_dt > 0 ? flush_dt : 0);
    s_m3_px += (uint32_t)px_count;
    s_flushed_this_refresh = true;
#endif
    if (err != ESP_OK) {
        /* Never leave LVGL's flush wait spinning on a transfer that failed. */
        ESP_LOGE(TAG, "QSPI flush failed: %s", esp_err_to_name(err));
        lv_display_flush_ready(s_disp);
    }
    /* On success lv_display_flush_ready() is called by flush_ready_cb() from
     * on_color_trans_done once the DMA has actually finished. */
}

static esp_err_t panel_io_init(void)
{
    /* CO5300_PANEL_BUS_QSPI_CONFIG — esp_lcd_co5300.h:91-99 */
    const spi_bus_config_t bus_cfg = {
        .sclk_io_num = LUME_PIN_LCD_SCLK,
        .data0_io_num = LUME_PIN_LCD_DATA0,
        .data1_io_num = LUME_PIN_LCD_DATA1,
        .data2_io_num = LUME_PIN_LCD_DATA2,
        .data3_io_num = LUME_PIN_LCD_DATA3,
        .max_transfer_sz = LCD_H_RES * LCD_V_RES * (LCD_BPP / 8),
    };
    ESP_RETURN_ON_ERROR(spi_bus_initialize(LCD_SPI_HOST, &bus_cfg, SPI_DMA_CH_AUTO),
                        TAG, "spi_bus_initialize(QSPI) failed");

    /* CO5300_PANEL_IO_QSPI_CONFIG — esp_lcd_co5300.h:117-131.
     * Queue depth / cmd-width / param-width come from the board profile. */
    const esp_lcd_panel_io_spi_config_t io_cfg = {
        .cs_gpio_num = LUME_PIN_LCD_CS,
        .dc_gpio_num = -1,                 /* QSPI: command encoded in the 32-bit word */
        .spi_mode = LUME_LCD_SPI_MODE,
        .pclk_hz = LCD_PCLK_HZ,
        .trans_queue_depth = LUME_LCD_TRANS_QUEUE_DEPTH,
        .on_color_trans_done = flush_ready_cb,
        .user_ctx = NULL,
        .lcd_cmd_bits = LUME_LCD_CMD_BITS,
        .lcd_param_bits = LUME_LCD_PARAM_BITS,
        .flags = {
            .quad_mode = true,
        },
    };
    ESP_RETURN_ON_ERROR(esp_lcd_new_panel_io_spi((esp_lcd_spi_bus_handle_t)LCD_SPI_HOST,
                                                 &io_cfg, &s_io),
                        TAG, "esp_lcd_new_panel_io_spi(QSPI) failed");
    return ESP_OK;
}

static esp_err_t panel_init(void)
{
    /* Hardware reset — esp_lcd_co5300_spi.c:174-190; timings from profile. */
#if LUME_HAS_IO_EXPANDER_RESET
    /* r45: 1.8 V2 — LCD/touch/power resets are on the TCA9554 (0x20), not a
     * GPIO (BSP_LCD_RST = GPIO_NUM_NC). Pulse all three reset bits once,
     * before the vendor init commands below. */
    ESP_RETURN_ON_ERROR(lume_io_expander_reset(LUME_IO_EXPANDER_RST_ALL),
                        TAG, "TCA9554 LCD/touch reset failed");
#else
    const gpio_config_t rst_cfg = {
        .mode = GPIO_MODE_OUTPUT,
        .pin_bit_mask = 1ULL << LUME_PIN_LCD_RST,
    };
    ESP_RETURN_ON_ERROR(gpio_config(&rst_cfg), TAG, "LCD RST gpio config failed");
    ESP_RETURN_ON_ERROR(gpio_set_level(LUME_PIN_LCD_RST, 0), TAG, "LCD RST low failed");
    vTaskDelay(pdMS_TO_TICKS(LUME_LCD_RST_LOW_MS));
    ESP_RETURN_ON_ERROR(gpio_set_level(LUME_PIN_LCD_RST, 1), TAG, "LCD RST high failed");
    vTaskDelay(pdMS_TO_TICKS(LUME_LCD_RST_HIGH_MS));
#endif

    for (size_t i = 0; i < sizeof(s_init_cmds) / sizeof(s_init_cmds[0]); i++) {
        const lume_init_cmd_t *c = &s_init_cmds[i];
        ESP_RETURN_ON_ERROR(esp_lcd_panel_io_tx_param(s_io,
                                                      qspi_cmd(c->cmd, QSPI_OP_WRITE_CMD),
                                                      c->data, c->len),
                            TAG, "init cmd 0x%02x failed", (unsigned)c->cmd);
        if (c->delay_ms != 0) {
            vTaskDelay(pdMS_TO_TICKS(c->delay_ms));
        }
    }
    /* The BSP additionally calls esp_lcd_panel_disp_on_off(panel, true), which
     * just re-sends 0x29; our table already ends with 0x29 + 600ms, so the
     * display-on step is covered without the redundant transfer. */
    return ESP_OK;
}

esp_err_t lume_display_init(lv_display_t **out_disp)
{
    ESP_RETURN_ON_FALSE(out_disp != NULL, ESP_ERR_INVALID_ARG, TAG, "out_disp is NULL");

    ESP_RETURN_ON_ERROR(panel_io_init(), TAG, "QSPI panel IO init failed");
    ESP_RETURN_ON_ERROR(panel_init(), TAG, "CO5300 init failed");

    lv_display_t *disp = lv_display_create(LCD_H_RES, LCD_V_RES);
    ESP_RETURN_ON_FALSE(disp != NULL, ESP_ERR_NO_MEM, TAG, "lv_display_create failed");
    s_disp = disp;

    /* Both buffers must be internal DMA SRAM. A failed 48-line attempt is
     * released completely before retrying the known 20-line configuration. */
    const uint32_t internal_caps = MALLOC_CAP_INTERNAL | MALLOC_CAP_DMA | MALLOC_CAP_8BIT;
    unsigned lines = DRAW_BUF_LINES;
    size_t buf_bytes = (size_t)LCD_H_RES * lines * (LCD_BPP / 8);
    size_t largest = heap_caps_get_largest_free_block(internal_caps);
    void *buf1 = NULL, *buf2 = NULL;
    if (largest >= buf_bytes) buf1 = heap_caps_malloc(buf_bytes, internal_caps);
    if (buf1) buf2 = heap_caps_malloc(buf_bytes, internal_caps);
    if ((!buf1 || !buf2) && lines != 20) {
        free(buf1);
        free(buf2);
        ESP_LOGW(TAG, "%u-line DMA buffers unavailable (each=%u, largest-before=%u); retrying 20 lines",
                 lines, (unsigned)buf_bytes, (unsigned)largest);
        lines = 20;
        buf_bytes = (size_t)LCD_H_RES * lines * (LCD_BPP / 8);
        buf1 = heap_caps_malloc(buf_bytes, internal_caps);
        buf2 = heap_caps_malloc(buf_bytes, internal_caps);
    }
    if (!buf1 || !buf2) {
        free(buf1);
        free(buf2);
        ESP_LOGE(TAG, "20-line DMA draw buffer allocation failed (each=%u)", (unsigned)buf_bytes);
        return ESP_ERR_NO_MEM;
    }
    lv_display_set_buffers(disp, buf1, buf2, (uint32_t)buf_bytes,
                           LV_DISPLAY_RENDER_MODE_PARTIAL);
#if CONFIG_LUME_RENDER_ENGINE
    s_render_buf[0] = (uint16_t *)buf1;
    s_render_buf[1] = (uint16_t *)buf2;
    s_render_buf_px = (int32_t)LCD_H_RES * (int32_t)lines;
    s_render_buf_idx = 0;
    s_render_dma_inflight = false;
#endif
    lv_display_set_flush_cb(disp, flush_cb);
    /* Vendor BSP registers the same rounder right after display creation
     * (bsp v2.0.1 esp32_s3_touch_amoled_2_16.c:532). */
    lv_display_add_event_cb(disp, rounder_event_cb, LV_EVENT_INVALIDATE_AREA, NULL);
    /* Screen capture completion point: REFR_READY closes every refresh cycle
     * (lv_refr.c:429), after all flush_cb calls of that cycle. */
    lv_display_add_event_cb(disp, capture_refr_event_cb, LV_EVENT_REFR_READY, NULL);
#if CONFIG_LUME_PERF_PROFILE
    lv_display_add_event_cb(disp, refr_start_cb, LV_EVENT_REFR_START, NULL);
    lv_display_add_event_cb(disp, render_start_cb, LV_EVENT_RENDER_START, NULL);
    lv_display_add_event_cb(disp, render_ready_cb, LV_EVENT_RENDER_READY, NULL);
#endif

    s_cap_lock = xSemaphoreCreateMutex();
    if (s_cap_lock == NULL) {
        ESP_LOGE(TAG, "capture lock alloc failed (captures disabled)");
    }

    *out_disp = disp;
    ESP_LOGI(TAG, "CO5300 QSPI + LVGL display up (%dx%d RGB565, 2x%u B %s draw buf)",
             LCD_H_RES, LCD_V_RES, (unsigned)buf_bytes, "SRAM");
    return ESP_OK;
}

#if CONFIG_LUME_RENDER_ENGINE
void lume_display_flush_rgb565_rect(const uint16_t *px, int32_t stride,
                                    int32_t x0, int32_t y0, int32_t x1, int32_t y1)
{
    if (s_io == NULL || px == NULL || stride <= 0 ||
        s_render_buf[0] == NULL || s_render_buf[1] == NULL || s_render_buf_px <= 0) {
        return;
    }
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 > LCD_H_RES) x1 = LCD_H_RES;
    if (y1 > LCD_V_RES) y1 = LCD_V_RES;
    if (x0 >= x1 || y0 >= y1) return;

    /* CO5300 2-pixel window alignment (same invariant as rounder_event_cb). */
    x0 &= ~1;
    y0 &= ~1;
    x1 = (x1 + 1) & ~1;
    y1 = (y1 + 1) & ~1;
    if (x1 > LCD_H_RES) x1 = LCD_H_RES;
    if (y1 > LCD_V_RES) y1 = LCD_V_RES;
    if (x0 >= x1 || y0 >= y1) return;

    const int32_t rw = x1 - x0;
    int32_t band_rows = s_render_buf_px / rw;
    if (band_rows > LCD_V_RES) band_rows = LCD_V_RES;
    band_rows &= ~1;
    if (band_rows < 2) band_rows = 2;

    for (int32_t y = y0; y < y1; y += band_rows) {
        int32_t rows = y1 - y < band_rows ? y1 - y : band_rows;
        int32_t px1 = x0 + LUME_LCD_COLUMN_OFFSET;
        int32_t px2 = x1 - 1 + LUME_LCD_COLUMN_OFFSET;
        int32_t py1 = y;
        int32_t py2 = y + rows - 1;
        size_t count = (size_t)rw * (size_t)rows;
        /* Fill the idle ping-pong DMA buffer in a single copy+byteswap pass
         * WHILE SPI GDMA is still streaming the previous band from the other
         * buffer. Safe by induction: the previous band's CASET tx_param already
         * recycled the transaction that used this buffer. */
        uint16_t *buf = s_render_buf[s_render_buf_idx];
        if (x0 == 0 && rw == stride) {
            copy_swap_rgb565(buf, px + (size_t)y * stride, count);
        } else {
            for (int32_t r = 0; r < rows; r++) {
                copy_swap_rgb565(buf + (size_t)r * rw,
                                 px + (size_t)(y + r) * stride + x0,
                                 (size_t)rw);
            }
        }
        const uint8_t col[4] = {(uint8_t)(px1 >> 8), (uint8_t)px1,
                                (uint8_t)(px2 >> 8), (uint8_t)px2};
        const uint8_t row[4] = {(uint8_t)(py1 >> 8), (uint8_t)py1,
                                (uint8_t)(py2 >> 8), (uint8_t)py2};
        /* esp_lcd_panel_io_tx_param() drains any in-flight previous band via
         * spi_device_get_trans_result (non-blocking if DMA already finished
         * during CPU work) before issuing the polling CASET/RASET window. */
        esp_err_t err = esp_lcd_panel_io_tx_param(
            s_io, qspi_cmd(LCD_CMD_CASET, QSPI_OP_WRITE_CMD), col, sizeof(col));
        if (err == ESP_OK) {
            err = esp_lcd_panel_io_tx_param(
                s_io, qspi_cmd(LCD_CMD_RASET, QSPI_OP_WRITE_CMD), row, sizeof(row));
        }
        if (err == ESP_OK) {
            s_render_dma_inflight = true;
            /* Queue async QSPI DMA and return immediately without blocking on
             * xSemaphoreTake: DMA overlaps with next band prep / next frame. */
            err = esp_lcd_panel_io_tx_color(
                s_io, qspi_cmd(LCD_CMD_RAMWR, QSPI_OP_WRITE_COLOR),
                buf, count * (LCD_BPP / 8));
            if (err == ESP_OK) {
                s_render_buf_idx ^= 1u;
            } else {
                s_render_dma_inflight = false;
            }
        }
#if CONFIG_LUME_PERF_PROFILE
        lume_perf_flush_count(3);
#endif
        if (err != ESP_OK) {
            ESP_LOGE(TAG, "render QSPI flush failed at y=%d: %s", (int)y, esp_err_to_name(err));
            return;
        }
    }
}

void lume_display_flush_rgb565(const uint16_t *px, int32_t w, int32_t h)
{
    lume_display_flush_rgb565_rect(px, w, 0, 0, w, h);
}
#endif /* CONFIG_LUME_RENDER_ENGINE */
