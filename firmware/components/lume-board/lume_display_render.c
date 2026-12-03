/* Native CO5300 display transport for CONFIG_LUME_RENDER_ENGINE. */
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
#include "lume_pins.h"
#include "lume_board.h"
#include "lume_board_internal.h"
#include "lume_perf.h"
#include <string.h>
#include <stdlib.h>

#include "lume_render_output.h"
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
static SemaphoreHandle_t s_cap_lock;
static uint8_t *s_cap_buf;
static uint16_t s_cap_w, s_cap_h;
static SemaphoreHandle_t s_cap_done;
static const uint8_t *s_cap_ready;
static volatile bool s_cap_req, s_cap_cancel;

/* K6 r289: async ping-pong double-buffered QSPI DMA band pipeline.
 * Reuses the two internal DMA SRAM buffers allocated in lume_display_init()
 * (owned exclusively by the Lume renderer).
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

static bool flush_ready_cb(esp_lcd_panel_io_handle_t io,
                           esp_lcd_panel_io_event_data_t *edata, void *user_ctx)
{
    (void)io; (void)edata; (void)user_ctx;
    s_render_dma_inflight = false;
    return false;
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

bool lume_display_capture_tick(void)
{
    if (!s_cap_lock) return false;
    xSemaphoreTake(s_cap_lock, portMAX_DELAY);
    if (s_cap_cancel) { s_cap_cancel = false; s_cap_req = false; s_cap_done = NULL; }
    SemaphoreHandle_t done = s_cap_req ? s_cap_done : NULL;
    s_cap_req = false;
    xSemaphoreGive(s_cap_lock);
    if (done) {
        if (lume_render_output_copy_frame(s_cap_buf, (size_t)s_cap_w * s_cap_h * 2)) {
            s_cap_ready = s_cap_buf;
        }
        xSemaphoreTake(s_cap_lock, portMAX_DELAY);
        if (s_cap_done == done) { s_cap_done = NULL; xSemaphoreGive(done); }
        xSemaphoreGive(s_cap_lock);
    }
    return false;
}

esp_err_t lume_display_capture(SemaphoreHandle_t done, uint16_t *out_w, uint16_t *out_h)
{
    if (!s_io || !done || !s_cap_lock) return ESP_ERR_INVALID_STATE;
    xSemaphoreTake(s_cap_lock, portMAX_DELAY);
    if (s_cap_done) { xSemaphoreGive(s_cap_lock); return ESP_ERR_INVALID_STATE; }
    if (!s_cap_buf) {
        s_cap_w = LCD_H_RES; s_cap_h = LCD_V_RES;
        s_cap_buf = heap_caps_malloc((size_t)s_cap_w * s_cap_h * 2, MALLOC_CAP_SPIRAM);
        if (!s_cap_buf) { xSemaphoreGive(s_cap_lock); return ESP_ERR_NO_MEM; }
    }
    s_cap_ready = NULL; s_cap_done = done; s_cap_req = true;
    xSemaphoreGive(s_cap_lock);
    if (out_w) *out_w = s_cap_w;
    if (out_h) *out_h = s_cap_h;
    lume_lvgl_wake();
    return ESP_OK;
}
const uint8_t *lume_display_capture_buf(uint16_t *out_w, uint16_t *out_h)
{
    if (out_w) *out_w = s_cap_w;
    if (out_h) *out_h = s_cap_h;
    return s_cap_ready;
}
void lume_display_capture_cancel(void)
{
    if (!s_cap_lock) return;
    xSemaphoreTake(s_cap_lock, portMAX_DELAY);
    s_cap_cancel = true; s_cap_done = NULL;
    xSemaphoreGive(s_cap_lock);
}
void lume_display_invalidate_all(void) { lume_render_output_invalidate_all(); }

esp_err_t lume_display_init(void **out_disp)
{
    ESP_RETURN_ON_FALSE(out_disp != NULL, ESP_ERR_INVALID_ARG, TAG, "out_disp is NULL");
    ESP_RETURN_ON_ERROR(panel_io_init(), TAG, "QSPI panel IO init failed");
    ESP_RETURN_ON_ERROR(panel_init(), TAG, "CO5300 init failed");
    const uint32_t caps = MALLOC_CAP_INTERNAL | MALLOC_CAP_DMA | MALLOC_CAP_8BIT;
    unsigned lines = DRAW_BUF_LINES;
    size_t bytes = (size_t)LCD_H_RES * lines * 2;
    size_t largest = heap_caps_get_largest_free_block(caps);
    void *buf1 = NULL, *buf2 = NULL;
    if (largest >= bytes) buf1 = heap_caps_malloc(bytes, caps);
    if (buf1) buf2 = heap_caps_malloc(bytes, caps);
    if ((!buf1 || !buf2) && lines != 20) {
        free(buf1); free(buf2);
        ESP_LOGW(TAG, "%u-line DMA buffers unavailable (each=%u, largest-before=%u); retrying 20 lines",
                 lines, (unsigned)bytes, (unsigned)largest);
        lines = 20; bytes = (size_t)LCD_H_RES * lines * 2;
        buf1 = heap_caps_malloc(bytes, caps);
        if (buf1) buf2 = heap_caps_malloc(bytes, caps);
    }
    if (!buf1 || !buf2) { free(buf1); free(buf2); return ESP_ERR_NO_MEM; }
    s_render_buf[0] = buf1; s_render_buf[1] = buf2;
    s_render_buf_px = LCD_H_RES * (int32_t)lines;
    s_render_buf_idx = 0; s_render_dma_inflight = false;
    s_cap_lock = xSemaphoreCreateMutex();
    if (!s_cap_lock) ESP_LOGE(TAG, "capture lock alloc failed (captures disabled)");
    extern void lume_display_flush_rgb565_blend(const uint16_t *, const uint16_t *,
                                                int32_t, int32_t, int32_t, int32_t,
                                                int32_t, int32_t);
    lume_render_output_set_blend_flush(lume_display_flush_rgb565_blend);
    *out_disp = s_io;
    ESP_LOGI(TAG, "CO5300 QSPI + Lume display up (%dx%d RGB565, 2x%u B SRAM DMA)",
             LCD_H_RES, LCD_V_RES, (unsigned)bytes);
    return ESP_OK;
}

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

/* r291: band-pipelined crossfade flush. Blends base_px (new frame) and
 * overlay_px (captured snapshot, or NULL for solid black fallback) at alpha
 * (0..256) directly into the async ping-pong SRAM DMA band buffer without
 * mutating base_px or allocating a second full-screen PSRAM buffer. */
void lume_display_flush_rgb565_blend(const uint16_t *base_px,
                                     const uint16_t *overlay_px,
                                     int32_t stride,
                                     int32_t x0, int32_t y0,
                                     int32_t x1, int32_t y1,
                                     int32_t alpha)
{
    if (alpha <= 0) {
        lume_display_flush_rgb565_rect(base_px, stride, x0, y0, x1, y1);
        return;
    }
    if (alpha >= 256 && overlay_px != NULL) {
        lume_display_flush_rgb565_rect(overlay_px, stride, x0, y0, x1, y1);
        return;
    }
    if (s_io == NULL || base_px == NULL || stride <= 0 ||
        s_render_buf[0] == NULL || s_render_buf[1] == NULL || s_render_buf_px <= 0) {
        return;
    }
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 > LCD_H_RES) x1 = LCD_H_RES;
    if (y1 > LCD_V_RES) y1 = LCD_V_RES;
    if (x0 >= x1 || y0 >= y1) return;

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
        uint16_t *buf = s_render_buf[s_render_buf_idx];
        if (x0 == 0 && rw == stride) {
            size_t ofs = (size_t)y * (size_t)stride;
            lume_render_output_blend_swap(buf, base_px + ofs,
                                          overlay_px ? overlay_px + ofs : NULL,
                                          count, alpha);
        } else {
            for (int32_t r = 0; r < rows; r++) {
                size_t ofs = (size_t)(y + r) * (size_t)stride + (size_t)x0;
                lume_render_output_blend_swap(buf + (size_t)r * (size_t)rw,
                                              base_px + ofs,
                                              overlay_px ? overlay_px + ofs : NULL,
                                              (size_t)rw, alpha);
            }
        }
        const uint8_t col[4] = {(uint8_t)(px1 >> 8), (uint8_t)px1,
                                (uint8_t)(px2 >> 8), (uint8_t)px2};
        const uint8_t row[4] = {(uint8_t)(py1 >> 8), (uint8_t)py1,
                                (uint8_t)(py2 >> 8), (uint8_t)py2};
        esp_err_t err = esp_lcd_panel_io_tx_param(
            s_io, qspi_cmd(LCD_CMD_CASET, QSPI_OP_WRITE_CMD), col, sizeof(col));
        if (err == ESP_OK) {
            err = esp_lcd_panel_io_tx_param(
                s_io, qspi_cmd(LCD_CMD_RASET, QSPI_OP_WRITE_CMD), row, sizeof(row));
        }
        if (err == ESP_OK) {
            s_render_dma_inflight = true;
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
            ESP_LOGE(TAG, "render QSPI blend flush failed at y=%d: %s",
                     (int)y, esp_err_to_name(err));
            return;
        }
    }
}
