/* Native CO5300 display transport for CONFIG_LUME_RENDER_ENGINE.
 *
 * K6 r289/r294: direct async SPI2 GDMA band ring queue (up to 3 internal DMA
 * SRAM buffers, zero polling CASET/RASET drain on the hot path). Each QSPI
 * band is submitted as async spi_device_queue_trans() descriptors using the
 * native 8-bit cmd + 24-bit addr + 4-line QIO data phases of ESP32-S3 GP-SPI2:
 *   - First slice of a window: CASET (0x2A), RASET (0x2B), RAMWR (0x2C) + DMA
 *   - Continuation slices:     RAMWRC (0x3C) + DMA (zero CASET/RASET bubbles)
 * CPU rasterises and copy/blend-swaps slice k+1 while GDMA streams older
 * queued slices; CPU only waits when every ring slot is simultaneously busy.
 */
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
#include "driver/gpio.h"
#include "driver/spi_master.h"
#include "esp_check.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "lume_pins.h"
#include "lume_board.h"
#include "lume_board_internal.h"
#include "lume_te_sync.h"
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
#define LCD_PCLK_HZ     LUME_LCD_PCLK_HZ
#define DRAW_BUF_LINES  CONFIG_LUME_DRAW_BUF_LINES

#define QSPI_OP_WRITE_CMD   LUME_LCD_QSPI_OP_WRITE_CMD
#define QSPI_OP_WRITE_COLOR LUME_LCD_QSPI_OP_WRITE_COLOR

#define LCD_CMD_CASET   LUME_LCD_CMD_CASET
#define LCD_CMD_RASET   LUME_LCD_CMD_RASET
#define LCD_CMD_RAMWR   LUME_LCD_CMD_RAMWR
#define LCD_CMD_TEON    0x35
#define LCD_CMD_RAMWRC  0x3C
#define LCD_CMD_STE     0x44

#define RENDER_RING_MAX    3u
#define RENDER_SPI_Q_DEPTH 12u

/* r294 Task 3: Board TE (Tearing Effect) pin mapping fallback when not yet
 * declared in the board profile. Waveshare 2.16 does not route CO5300 TE to an
 * ESP32-S3 GPIO (GPIO 13 is PCF85063 RTC_INT); 1.8 V2 routes TE to GPIO 13;
 * 1.75C routes TE to GPIO 13 (pending hardware verification). */
#ifndef LUME_PIN_LCD_TE
#if CONFIG_LUME_BOARD_WAVESHARE_ESP32_S3_TOUCH_AMOLED_1_8 || \
    CONFIG_LUME_BOARD_WAVESHARE_ESP32_S3_TOUCH_AMOLED_1_75C
#define LUME_PIN_LCD_TE 13
#else
#define LUME_PIN_LCD_TE (-1)
#endif
#endif

typedef struct {
    uint8_t cmd;
    const uint8_t *data;
    uint8_t len;
    uint16_t delay_ms;
} lume_init_cmd_t;

/* Board profile owns the CO5300 vendor init sequence. */
static const lume_init_cmd_t s_init_cmds[] = {
    LUME_LCD_INIT_CMDS
};

typedef struct {
    uint16_t *buf;
    spi_transaction_t caset_tx;
    spi_transaction_t raset_tx;
    spi_transaction_t color_tx;
    uint8_t tx_rem;
} render_ring_slot_t;

static const char *TAG = "lume-display";
static spi_device_handle_t s_spi_dev;
static SemaphoreHandle_t s_cap_lock;
static uint8_t *s_cap_buf;
static uint16_t s_cap_w, s_cap_h;
static SemaphoreHandle_t s_cap_done;
static const uint8_t *s_cap_ready;
static volatile bool s_cap_req, s_cap_cancel;

static render_ring_slot_t s_ring[RENDER_RING_MAX];
static uint8_t s_ring_count;
static uint8_t s_ring_head;
static uint8_t s_ring_tail;
static uint8_t s_ring_used;
static int32_t s_render_buf_px;

#if CONFIG_LUME_LCD_TE_SYNC
/* r294/r299: opt-in CO5300 TE (Tearing Effect) V-blank sync.
 * Disabled by default (CONFIG_LUME_LCD_TE_SYNC=n). Uses the dependency-free
 * lume_te_sync.h state machine for stale-edge draining, bounded timeout
 * fallback, and reentrancy protection.
 *   - Boards with wired TE GPIO (1.8 V2 / 1.75C: GPIO 13) subscribe to
 *     GPIO_INTR_POSEDGE when CONFIG_LUME_LCD_TE_SIM_PERIOD_US == 0.
 *   - Waveshare 2.16 has no wired TE GPIO (LUME_PIN_LCD_TE = -1, GPIO 13 is
 *     PCF85063 RTC_INT): bypasses cleanly unless CONFIG_LUME_LCD_TE_SIM_PERIOD_US
 *     > 0 is configured for emu/bring-up validation. */
#ifndef CONFIG_LUME_LCD_TE_SIM_PERIOD_US
#define CONFIG_LUME_LCD_TE_SIM_PERIOD_US 0
#endif
#ifndef CONFIG_LUME_LCD_TE_SCANLINE
#define CONFIG_LUME_LCD_TE_SCANLINE 0
#endif

static lume_te_sync_t s_te_sync;
static SemaphoreHandle_t s_te_sem;
bool lume_display_te_wait(void);
#if CONFIG_LUME_LCD_TE_SIM_PERIOD_US > 0
static esp_timer_handle_t s_te_sim_timer;

static void te_sim_timer_cb(void *arg)
{
    (void)arg;
    lume_te_sync_on_edge(&s_te_sync);
    if (s_te_sem != NULL) {
        (void)xSemaphoreGive(s_te_sem);
    }
}
#elif defined(LUME_PIN_LCD_TE) && (LUME_PIN_LCD_TE >= 0)
static void IRAM_ATTR te_isr_handler(void *arg)
{
    (void)arg;
    lume_te_sync_on_edge(&s_te_sync);
    BaseType_t woken = pdFALSE;
    if (s_te_sem != NULL) {
        xSemaphoreGiveFromISR(s_te_sem, &woken);
        if (woken) portYIELD_FROM_ISR();
    }
}
#endif

static void te_sync_init(void)
{
    lume_te_sync_init(&s_te_sync, false);
#if CONFIG_LUME_LCD_TE_SIM_PERIOD_US > 0
    s_te_sem = xSemaphoreCreateBinary();
    if (!s_te_sem) {
        ESP_LOGW(TAG, "TE sync semaphore alloc failed; running unsynced");
        return;
    }
    const esp_timer_create_args_t targs = {
        .callback = te_sim_timer_cb,
        .name = "lume-te-sim",
    };
    if (esp_timer_create(&targs, &s_te_sim_timer) != ESP_OK ||
        esp_timer_start_periodic(s_te_sim_timer, (uint64_t)CONFIG_LUME_LCD_TE_SIM_PERIOD_US) != ESP_OK) {
        ESP_LOGW(TAG, "pseudo-TE timer start failed; running unsynced");
        if (s_te_sim_timer) {
            esp_timer_delete(s_te_sim_timer);
            s_te_sim_timer = NULL;
        }
        vSemaphoreDelete(s_te_sem);
        s_te_sem = NULL;
        return;
    }
    lume_te_sync_set_armed(&s_te_sync, true);
    lume_render_output_set_te_wait(lume_display_te_wait);
    ESP_LOGI(TAG, "CO5300 pseudo-TE timer armed (period=%d us, timeout=%d ms, scanline=%d)",
             CONFIG_LUME_LCD_TE_SIM_PERIOD_US, CONFIG_LUME_LCD_TE_TIMEOUT_MS,
             CONFIG_LUME_LCD_TE_SCANLINE);
#elif defined(LUME_PIN_LCD_TE) && (LUME_PIN_LCD_TE >= 0)
    s_te_sem = xSemaphoreCreateBinary();
    if (!s_te_sem) {
        ESP_LOGW(TAG, "TE sync semaphore alloc failed; running unsynced");
        return;
    }
    const gpio_config_t te_cfg = {
        .pin_bit_mask = 1ULL << LUME_PIN_LCD_TE,
        .mode = GPIO_MODE_INPUT,
        .pull_up_en = GPIO_PULLUP_DISABLE,
        .pull_down_en = GPIO_PULLDOWN_DISABLE,
        .intr_type = GPIO_INTR_POSEDGE,
    };
    if (gpio_config(&te_cfg) != ESP_OK) {
        ESP_LOGW(TAG, "TE GPIO%d config failed; running unsynced", LUME_PIN_LCD_TE);
        vSemaphoreDelete(s_te_sem);
        s_te_sem = NULL;
        return;
    }
    esp_err_t isr_err = gpio_install_isr_service(0);
    if (isr_err != ESP_OK && isr_err != ESP_ERR_INVALID_STATE) {
        ESP_LOGW(TAG, "TE ISR service install failed (%s)", esp_err_to_name(isr_err));
        vSemaphoreDelete(s_te_sem);
        s_te_sem = NULL;
        return;
    }
    if (gpio_isr_handler_add((gpio_num_t)LUME_PIN_LCD_TE, te_isr_handler, NULL) != ESP_OK) {
        ESP_LOGW(TAG, "TE ISR handler add failed on GPIO%d", LUME_PIN_LCD_TE);
        vSemaphoreDelete(s_te_sem);
        s_te_sem = NULL;
        return;
    }
    lume_te_sync_set_armed(&s_te_sync, true);
    lume_render_output_set_te_wait(lume_display_te_wait);
    ESP_LOGI(TAG, "CO5300 TE V-blank sync armed on GPIO%d (timeout=%dms, scanline=%d)",
             LUME_PIN_LCD_TE, CONFIG_LUME_LCD_TE_TIMEOUT_MS, CONFIG_LUME_LCD_TE_SCANLINE);
#else
    ESP_LOGW(TAG, "CO5300 TE pin not routed on %s (LUME_PIN_LCD_TE=-1); TE sync bypassed",
             LUME_BOARD_NAME);
#endif
}

bool lume_display_te_wait(void)
{
    lume_te_result_t st = lume_te_sync_wait_begin(&s_te_sync);
    if (st == LUME_TE_BYPASS) return true;
    if (st == LUME_TE_REENTRANT || !s_te_sem) return false;
    /* Discard stale semaphore token from previous idle period. */
    (void)xSemaphoreTake(s_te_sem, 0);
    bool got = (xSemaphoreTake(s_te_sem, pdMS_TO_TICKS(CONFIG_LUME_LCD_TE_TIMEOUT_MS)) == pdTRUE);
    lume_te_result_t res = lume_te_sync_wait_end(&s_te_sync, got);
    uint32_t total = s_te_sync.wait_ok + s_te_sync.wait_timeouts;
    if (total == 1u || (total % 20u) == 0u) {
        ESP_LOGI(TAG, "TE stats: waits=%u ok=%u timeouts=%u edges=%u stale=%u reent=%u",
                 (unsigned)total, (unsigned)s_te_sync.wait_ok,
                 (unsigned)s_te_sync.wait_timeouts,
                 (unsigned)lume_te_sync_edges(&s_te_sync),
                 (unsigned)s_te_sync.stale_drained,
                 (unsigned)s_te_sync.reentrant_skips);
    }
    return res == LUME_TE_OK;
}
#else
static inline void te_sync_init(void) {}
bool lume_display_te_wait(void) { return true; }
#endif

static inline void copy_swap_rgb565(uint16_t *dst, const uint16_t *src, size_t count)
{
    if ((((uintptr_t)dst | (uintptr_t)src) & 3u) == 0) {
        size_t pairs = count >> 1;
        uint32_t *d32 = (uint32_t *)dst;
        const uint32_t *s32 = (const uint32_t *)src;
        uint32_t mask = 0x00FF00FFu;
#if defined(__XTENSA__)
        /* Keep 0x00FF00FF in a register so GCC emits a tight masked shift-or
         * zero-overhead loop instead of 7-insn ssai/src bswap per word. */
        __asm__("" : "+r"(mask));
#endif
        for (size_t i = 0; i < pairs; i++) {
            uint32_t v = s32[i];
            d32[i] = ((v & mask) << 8) | ((v >> 8) & mask);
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

static void IRAM_ATTR spi_post_trans_cb(spi_transaction_t *t)
{
#if CONFIG_LUME_PERF_PROFILE
    if (t->user != NULL) {
        lume_render_m3_dma_done_isr(lume_perf_now());
    }
#else
    (void)t;
#endif
}

static bool recycle_oldest_slot(TickType_t wait_ticks)
{
    if (s_ring_used == 0u) return false;
    render_ring_slot_t *slot = &s_ring[s_ring_head];
    while (slot->tx_rem > 0u) {
        spi_transaction_t *done = NULL;
        esp_err_t err = spi_device_get_trans_result(s_spi_dev, &done, wait_ticks);
        if (err != ESP_OK) return false;
        slot->tx_rem--;
    }
    s_ring_head = (uint8_t)((s_ring_head + 1u) % s_ring_count);
    s_ring_used--;
    return true;
}

static void drain_all_slots(void)
{
    while (s_ring_used > 0u) {
        (void)recycle_oldest_slot(portMAX_DELAY);
    }
}

static render_ring_slot_t *acquire_ring_slot(void)
{
    while (s_ring_used > 0u && recycle_oldest_slot(0)) {}
    if (s_ring_used >= s_ring_count) {
        (void)recycle_oldest_slot(portMAX_DELAY);
    }
    return &s_ring[s_ring_tail];
}

static esp_err_t panel_tx_cmd(uint8_t reg, const uint8_t *data, size_t len)
{
    if (s_spi_dev == NULL) return ESP_ERR_INVALID_STATE;
    drain_all_slots();
    spi_transaction_t t;
    memset(&t, 0, sizeof(t));
    t.cmd = QSPI_OP_WRITE_CMD;
    t.addr = ((uint32_t)reg << 8);
    if (data != NULL && len > 0u) {
        t.length = len * 8u;
        if (len <= 4u) {
            t.flags = SPI_TRANS_USE_TXDATA;
            memcpy(t.tx_data, data, len);
        } else {
            t.tx_buffer = data;
        }
    }
    return spi_device_polling_transmit(s_spi_dev, &t);
}

static esp_err_t panel_io_init(void)
{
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

    const spi_device_interface_config_t dev_cfg = {
        .command_bits = 8,
        .address_bits = 24,
        .dummy_bits = 0,
        .mode = LUME_LCD_SPI_MODE,
        .clock_speed_hz = LCD_PCLK_HZ,
        .spics_io_num = LUME_PIN_LCD_CS,
        .flags = SPI_DEVICE_HALFDUPLEX,
        .queue_size = RENDER_SPI_Q_DEPTH,
        .post_cb = spi_post_trans_cb,
    };
    ESP_RETURN_ON_ERROR(spi_bus_add_device(LCD_SPI_HOST, &dev_cfg, &s_spi_dev),
                        TAG, "spi_bus_add_device(QSPI) failed");
    int actual_khz = 0;
    if (spi_device_get_actual_freq(s_spi_dev, &actual_khz) == ESP_OK) {
        ESP_LOGI(TAG, "QSPI PCLK requested=%d MHz actual=%d kHz (clock_src=APB 80MHz)",
                 CONFIG_LUME_LCD_PCLK_MHZ, actual_khz);
        if (actual_khz != CONFIG_LUME_LCD_PCLK_MHZ * 1000) {
            ESP_LOGW(TAG, "QSPI integer divider quantized %d MHz -> %d kHz on 80 MHz APB",
                     CONFIG_LUME_LCD_PCLK_MHZ, actual_khz);
        }
        if (actual_khz > 50000) {
            ESP_LOGW(TAG, "QSPI %d kHz exceeds CO5300 50 MHz spec and GPIO-matrix ceiling; "
                          "set CONFIG_LUME_LCD_PCLK_MHZ=40 to roll back on glitch",
                     actual_khz);
        }
    }
    return ESP_OK;
}

static esp_err_t panel_init(void)
{
#if LUME_HAS_IO_EXPANDER_RESET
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
        ESP_RETURN_ON_ERROR(panel_tx_cmd(c->cmd, c->data, c->len),
                            TAG, "init cmd 0x%02x failed", (unsigned)c->cmd);
        if (c->delay_ms != 0) {
            vTaskDelay(pdMS_TO_TICKS(c->delay_ms));
        }
    }
#if CONFIG_LUME_LCD_TE_SYNC
    /* r299: explicitly program CO5300 Tear Scanline (DCS 0x44 STE) and TE Line
     * ON (DCS 0x35 TEON, mode 0 = V-blanking only) when TE sync is opted in. */
    {
        const uint8_t ste_args[2] = {
            (uint8_t)((CONFIG_LUME_LCD_TE_SCANLINE >> 8) & 0xFFu),
            (uint8_t)(CONFIG_LUME_LCD_TE_SCANLINE & 0xFFu),
        };
        const uint8_t teon_mode = 0x00u; /* Mode 1: V-blanking only */
        ESP_RETURN_ON_ERROR(panel_tx_cmd(LCD_CMD_STE, ste_args, sizeof(ste_args)),
                            TAG, "CO5300 STE (0x44) failed");
        ESP_RETURN_ON_ERROR(panel_tx_cmd(LCD_CMD_TEON, &teon_mode, 1u),
                            TAG, "CO5300 TEON (0x35) failed");
    }
#endif
    return ESP_OK;
}

esp_err_t lume_panel_sleep(void)
{
    if (s_spi_dev == NULL) return ESP_ERR_INVALID_STATE;
#if CONFIG_LUME_LCD_TE_SYNC
    lume_te_sync_set_armed(&s_te_sync, false);
#endif
    esp_err_t err = panel_tx_cmd(LUME_LCD_CMD_SLEEP_IN, NULL, 0);
    if (err == ESP_OK) vTaskDelay(pdMS_TO_TICKS(LUME_LCD_SLEEP_IN_SETTLE_MS));
    return err;
}

esp_err_t lume_panel_wake(void)
{
    if (s_spi_dev == NULL) return ESP_ERR_INVALID_STATE;
    esp_err_t err = panel_tx_cmd(LUME_LCD_CMD_SLEEP_OUT, NULL, 0);
    if (err == ESP_OK) {
        vTaskDelay(pdMS_TO_TICKS(LUME_LCD_SLEEP_OUT_SETTLE_MS));
#if CONFIG_LUME_LCD_TE_SYNC
        if (s_te_sem != NULL) lume_te_sync_set_armed(&s_te_sync, true);
#endif
    }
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
    if (!s_spi_dev || !done || !s_cap_lock) return ESP_ERR_INVALID_STATE;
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
    void *bufs[RENDER_RING_MAX] = {0};
    uint8_t nbuf = 0;

    if (largest >= bytes) bufs[0] = heap_caps_malloc(bytes, caps);
    if (bufs[0]) bufs[1] = heap_caps_malloc(bytes, caps);
    if ((!bufs[0] || !bufs[1]) && lines != 20) {
        free(bufs[0]); free(bufs[1]);
        bufs[0] = bufs[1] = NULL;
        ESP_LOGW(TAG, "%u-line DMA buffers unavailable (each=%u, largest-before=%u); retrying 20 lines",
                 lines, (unsigned)bytes, (unsigned)largest);
        lines = 20; bytes = (size_t)LCD_H_RES * lines * 2;
        bufs[0] = heap_caps_malloc(bytes, caps);
        if (bufs[0]) bufs[1] = heap_caps_malloc(bytes, caps);
    }
    if (!bufs[0] || !bufs[1]) {
        free(bufs[0]); free(bufs[1]);
        return ESP_ERR_NO_MEM;
    }
    nbuf = 2u;
    /* Try allocating a 3rd ring buffer while leaving >=64 KiB DMA SRAM headroom
     * for WiFi/BLE/audio. Falls back cleanly to 2-slot ring if tighter. */
    if (RENDER_RING_MAX >= 3u &&
        heap_caps_get_free_size(caps) >= bytes + 65536u) {
        bufs[2] = heap_caps_malloc(bytes, caps);
        if (bufs[2]) nbuf = 3u;
    }
    memset(s_ring, 0, sizeof(s_ring));
    for (uint8_t i = 0; i < nbuf; i++) {
        s_ring[i].buf = (uint16_t *)bufs[i];
    }
    s_ring_count = nbuf;
    s_ring_head = 0u;
    s_ring_tail = 0u;
    s_ring_used = 0u;
    s_render_buf_px = LCD_H_RES * (int32_t)lines;

    s_cap_lock = xSemaphoreCreateMutex();
    if (!s_cap_lock) ESP_LOGE(TAG, "capture lock alloc failed (captures disabled)");
    extern void lume_display_flush_rgb565_blend(const uint16_t *, const uint16_t *,
                                                int32_t, int32_t, int32_t, int32_t,
                                                int32_t, int32_t);
    extern void lume_display_flush_rgb565_slice(const uint16_t *, int32_t,
                                                int32_t, int32_t, int32_t, int32_t,
                                                int32_t, int32_t, bool);
    extern void lume_display_flush_rgb565_blend_slice(const uint16_t *, const uint16_t *,
                                                      int32_t, int32_t, int32_t, int32_t,
                                                      int32_t, int32_t, int32_t, int32_t, bool);
    extern void lume_display_flush_rgb565_packed(const uint16_t *,
                                                 int32_t, int32_t, int32_t, int32_t,
                                                 int32_t, int32_t, bool);
    lume_render_output_set_blend_flush(lume_display_flush_rgb565_blend);
    lume_render_output_set_slice_io(s_render_buf_px,
                                    lume_display_flush_rgb565_slice,
                                    lume_display_flush_rgb565_blend_slice);
    lume_render_output_set_packed_flush(lume_display_flush_rgb565_packed);
    *out_disp = s_spi_dev;
    te_sync_init();
    ESP_LOGI(TAG, "CO5300 QSPI + Lume display up (%dx%d RGB565, %ux%u B SRAM DMA ring)",
             LCD_H_RES, LCD_V_RES, (unsigned)nbuf, (unsigned)bytes);
    return ESP_OK;
}

static esp_err_t submit_ring_slot(render_ring_slot_t *slot, size_t count,
                                  int32_t x0, int32_t x1,
                                  int32_t win_y0, int32_t win_y1,
                                  bool is_first_slice)
{
    esp_err_t err = ESP_OK;
    uint8_t queued = 0u;

    if (is_first_slice) {
        int32_t px1 = x0 + LUME_LCD_COLUMN_OFFSET;
        int32_t px2 = x1 - 1 + LUME_LCD_COLUMN_OFFSET;
        int32_t py1 = win_y0;
        int32_t py2 = win_y1 - 1;

        memset(&slot->caset_tx, 0, sizeof(slot->caset_tx));
        slot->caset_tx.cmd = QSPI_OP_WRITE_CMD;
        slot->caset_tx.addr = ((uint32_t)LCD_CMD_CASET << 8);
        slot->caset_tx.length = 32u;
        slot->caset_tx.flags = SPI_TRANS_USE_TXDATA;
        slot->caset_tx.tx_data[0] = (uint8_t)(px1 >> 8);
        slot->caset_tx.tx_data[1] = (uint8_t)px1;
        slot->caset_tx.tx_data[2] = (uint8_t)(px2 >> 8);
        slot->caset_tx.tx_data[3] = (uint8_t)px2;
        err = spi_device_queue_trans(s_spi_dev, &slot->caset_tx, portMAX_DELAY);
        if (err == ESP_OK) queued++;

        if (err == ESP_OK) {
            memset(&slot->raset_tx, 0, sizeof(slot->raset_tx));
            slot->raset_tx.cmd = QSPI_OP_WRITE_CMD;
            slot->raset_tx.addr = ((uint32_t)LCD_CMD_RASET << 8);
            slot->raset_tx.length = 32u;
            slot->raset_tx.flags = SPI_TRANS_USE_TXDATA;
            slot->raset_tx.tx_data[0] = (uint8_t)(py1 >> 8);
            slot->raset_tx.tx_data[1] = (uint8_t)py1;
            slot->raset_tx.tx_data[2] = (uint8_t)(py2 >> 8);
            slot->raset_tx.tx_data[3] = (uint8_t)py2;
            err = spi_device_queue_trans(s_spi_dev, &slot->raset_tx, portMAX_DELAY);
            if (err == ESP_OK) queued++;
        }
    }

    if (err == ESP_OK) {
        memset(&slot->color_tx, 0, sizeof(slot->color_tx));
        slot->color_tx.cmd = QSPI_OP_WRITE_COLOR;
        slot->color_tx.addr = ((uint32_t)(is_first_slice ? LCD_CMD_RAMWR : LCD_CMD_RAMWRC) << 8);
        slot->color_tx.length = count * (size_t)LCD_BPP;
        slot->color_tx.tx_buffer = slot->buf;
        slot->color_tx.flags = SPI_TRANS_MODE_QIO;
        slot->color_tx.user = (void *)(uintptr_t)1u;
#if CONFIG_LUME_PERF_PROFILE
        lume_render_m3_dma_submit(lume_perf_now());
#endif
        err = spi_device_queue_trans(s_spi_dev, &slot->color_tx, portMAX_DELAY);
        if (err == ESP_OK) queued++;
    }

    if (queued > 0u) {
        slot->tx_rem = queued;
        s_ring_tail = (uint8_t)((s_ring_tail + 1u) % s_ring_count);
        s_ring_used++;
#if CONFIG_LUME_PERF_PROFILE
        lume_perf_flush_count(queued);
#endif
    }
    return err;
}

void lume_display_flush_rgb565_slice(const uint16_t *px, int32_t stride,
                                     int32_t x0, int32_t y0, int32_t x1, int32_t y1,
                                     int32_t win_y0, int32_t win_y1,
                                     bool is_first_slice)
{
    if (s_spi_dev == NULL || px == NULL || stride <= 0 ||
        s_ring_count == 0u || s_render_buf_px <= 0) {
        return;
    }
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 > LCD_H_RES) x1 = LCD_H_RES;
    if (y1 > LCD_V_RES) y1 = LCD_V_RES;
    if (win_y0 < 0) win_y0 = 0;
    if (win_y1 > LCD_V_RES) win_y1 = LCD_V_RES;
    if (x0 >= x1 || y0 >= y1 || win_y0 >= win_y1) return;

    x0 &= ~1;
    y0 &= ~1;
    x1 = (x1 + 1) & ~1;
    y1 = (y1 + 1) & ~1;
    win_y0 &= ~1;
    win_y1 = (win_y1 + 1) & ~1;
    if (x1 > LCD_H_RES) x1 = LCD_H_RES;
    if (y1 > LCD_V_RES) y1 = LCD_V_RES;
    if (win_y1 > LCD_V_RES) win_y1 = LCD_V_RES;
    if (x0 >= x1 || y0 >= y1 || win_y0 >= win_y1) return;

    const int32_t rw = x1 - x0;
    int32_t band_rows = s_render_buf_px / rw;
    if (band_rows > LCD_V_RES) band_rows = LCD_V_RES;
    band_rows &= ~1;
    if (band_rows < 2) band_rows = 2;

    bool first = is_first_slice;
    for (int32_t y = y0; y < y1; y += band_rows) {
        int32_t rows = y1 - y < band_rows ? y1 - y : band_rows;
        size_t count = (size_t)rw * (size_t)rows;
        render_ring_slot_t *slot = acquire_ring_slot();
        uint16_t *buf = slot->buf;
#if CONFIG_LUME_PERF_PROFILE
        int64_t t_cp0 = lume_perf_now();
#endif
        if (x0 == 0 && rw == stride) {
            copy_swap_rgb565(buf, px + (size_t)y * stride, count);
        } else {
            for (int32_t r = 0; r < rows; r++) {
                copy_swap_rgb565(buf + (size_t)r * rw,
                                 px + (size_t)(y + r) * stride + x0,
                                 (size_t)rw);
            }
        }
#if CONFIG_LUME_PERF_PROFILE
        lume_render_m3_cpu_span(t_cp0, lume_perf_now());
#endif
        esp_err_t err = submit_ring_slot(slot, count, x0, x1, win_y0, win_y1, first);
        first = false;
        if (err != ESP_OK) {
            ESP_LOGE(TAG, "render QSPI flush failed at y=%d: %s", (int)y, esp_err_to_name(err));
            return;
        }
    }
}

void lume_display_flush_rgb565_packed(const uint16_t *packed_px,
                                      int32_t x0, int32_t y0,
                                      int32_t x1, int32_t y1,
                                      int32_t win_y0, int32_t win_y1,
                                      bool is_first_slice)
{
    if (s_spi_dev == NULL || packed_px == NULL ||
        s_ring_count == 0u || s_render_buf_px <= 0) {
        return;
    }
    if (x0 < 0 || y0 < 0 || x1 > LCD_H_RES || y1 > LCD_V_RES ||
        x0 >= x1 || y0 >= y1 || win_y0 < 0 || win_y1 > LCD_V_RES || win_y0 >= win_y1) {
        return;
    }
    size_t count = (size_t)(x1 - x0) * (size_t)(y1 - y0);
    if (count > (size_t)s_render_buf_px) return;
    render_ring_slot_t *slot = acquire_ring_slot();
#if CONFIG_LUME_PERF_PROFILE
    int64_t t_cp0 = lume_perf_now();
#endif
    copy_swap_rgb565(slot->buf, packed_px, count);
#if CONFIG_LUME_PERF_PROFILE
    lume_render_m3_cpu_span(t_cp0, lume_perf_now());
#endif
    esp_err_t err = submit_ring_slot(slot, count, x0, x1, win_y0, win_y1, is_first_slice);
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "render QSPI packed flush failed at y=%d: %s",
                 (int)y0, esp_err_to_name(err));
    }
}

void lume_display_flush_rgb565_rect(const uint16_t *px, int32_t stride,
                                    int32_t x0, int32_t y0, int32_t x1, int32_t y1)
{
    lume_display_flush_rgb565_slice(px, stride, x0, y0, x1, y1, y0, y1, true);
}

void lume_display_flush_rgb565(const uint16_t *px, int32_t w, int32_t h)
{
    lume_display_flush_rgb565_rect(px, w, 0, 0, w, h);
}

void lume_display_flush_rgb565_blend_slice(const uint16_t *base_px,
                                           const uint16_t *overlay_px,
                                           int32_t stride,
                                           int32_t x0, int32_t y0,
                                           int32_t x1, int32_t y1,
                                           int32_t win_y0, int32_t win_y1,
                                           int32_t alpha,
                                           bool is_first_slice)
{
    if (alpha <= 0) {
        lume_display_flush_rgb565_slice(base_px, stride, x0, y0, x1, y1,
                                        win_y0, win_y1, is_first_slice);
        return;
    }
    if (alpha >= 256 && overlay_px != NULL) {
        lume_display_flush_rgb565_slice(overlay_px, stride, x0, y0, x1, y1,
                                        win_y0, win_y1, is_first_slice);
        return;
    }
    if (s_spi_dev == NULL || base_px == NULL || stride <= 0 ||
        s_ring_count == 0u || s_render_buf_px <= 0) {
        return;
    }
    if (x0 < 0) x0 = 0;
    if (y0 < 0) y0 = 0;
    if (x1 > LCD_H_RES) x1 = LCD_H_RES;
    if (y1 > LCD_V_RES) y1 = LCD_V_RES;
    if (win_y0 < 0) win_y0 = 0;
    if (win_y1 > LCD_V_RES) win_y1 = LCD_V_RES;
    if (x0 >= x1 || y0 >= y1 || win_y0 >= win_y1) return;

    x0 &= ~1;
    y0 &= ~1;
    x1 = (x1 + 1) & ~1;
    y1 = (y1 + 1) & ~1;
    win_y0 &= ~1;
    win_y1 = (win_y1 + 1) & ~1;
    if (x1 > LCD_H_RES) x1 = LCD_H_RES;
    if (y1 > LCD_V_RES) y1 = LCD_V_RES;
    if (win_y1 > LCD_V_RES) win_y1 = LCD_V_RES;
    if (x0 >= x1 || y0 >= y1 || win_y0 >= win_y1) return;

    const int32_t rw = x1 - x0;
    int32_t band_rows = s_render_buf_px / rw;
    if (band_rows > LCD_V_RES) band_rows = LCD_V_RES;
    band_rows &= ~1;
    if (band_rows < 2) band_rows = 2;

    bool first = is_first_slice;
    for (int32_t y = y0; y < y1; y += band_rows) {
        int32_t rows = y1 - y < band_rows ? y1 - y : band_rows;
        size_t count = (size_t)rw * (size_t)rows;
        render_ring_slot_t *slot = acquire_ring_slot();
        uint16_t *buf = slot->buf;
#if CONFIG_LUME_PERF_PROFILE
        int64_t t_cp0 = lume_perf_now();
#endif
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
#if CONFIG_LUME_PERF_PROFILE
        lume_render_m3_cpu_span(t_cp0, lume_perf_now());
#endif
        esp_err_t err = submit_ring_slot(slot, count, x0, x1, win_y0, win_y1, first);
        first = false;
        if (err != ESP_OK) {
            ESP_LOGE(TAG, "render QSPI blend flush failed at y=%d: %s",
                     (int)y, esp_err_to_name(err));
            return;
        }
    }
}

void lume_display_flush_rgb565_blend(const uint16_t *base_px,
                                     const uint16_t *overlay_px,
                                     int32_t stride,
                                     int32_t x0, int32_t y0,
                                     int32_t x1, int32_t y1,
                                     int32_t alpha)
{
    lume_display_flush_rgb565_blend_slice(base_px, overlay_px, stride,
                                          x0, y0, x1, y1, y0, y1, alpha, true);
}
