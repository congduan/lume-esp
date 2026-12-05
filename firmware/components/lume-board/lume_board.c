/**
 * Board init — M1 bring-up.
 *
 * Order (each step verified against vendor examples):
 *   1. I2C master on the profile's SDA/SCL — shared by touch/PMIC/IMU/codecs
 *   2. AXP2101: assert display/touch rails (isolated, non-fatal)
 *   3. CO5300 QSPI panel via esp_lcd + LVGL display
 *   4. CST9220 touch -> LVGL indev
 *   5. TF card (SPI/FATFS)                                    (later)
 *
 * OFF LVGL: lv_init -> lv_tick_set_cb(esp_timer) -> lv_display_create ->
 * flush_cb(QSPI DMA) -> lv_timer_handler task. LVGL 9 dropped LV_TICK_CUSTOM,
 * so the 1 ms tick source must be registered at runtime; without it
 * lv_tick_get() stays 0 and no lv_timer (render refresh, ui-bridge drain)
 * ever fires. ON uses the native display/touch/bridge compilation units.
 */
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
#include <stdatomic.h>
#include "driver/i2c_master.h"
#include "esp_check.h"
#include "esp_log.h"
#include "esp_timer.h"
#if !CONFIG_LUME_RENDER_ENGINE
#include "lvgl.h"
#endif
#include "lume_pins.h"
#include "lume_board.h"
#include "lume_board_internal.h"
#include "lume_render_pause.h"
#include "lume_board_hal.h"
#include "lume_perf.h"
#if CONFIG_LUME_RENDER_ENGINE
#include "lume_touch_raw.h"
#include "lume_render_output.h"
#endif

static const char *TAG = "lume-board";

/* r176: publish the real drivers into the runtime HAL registry. This is an
 * OBSERVATION POINT only -- lume_board_init() below still calls the drivers
 * directly, so nothing changes at runtime. esp_err_t uses positive error
 * codes while the HAL uses 0 / negative, hence the mapping. */
static int hal_err(esp_err_t err)
{
    if (err == ESP_OK) return 0;
    return err > 0 ? -err : err;
}

static int hal_panel_init(void **out_panel)
{
#if CONFIG_LUME_RENDER_ENGINE
    return hal_err(lume_display_init(out_panel));
#else
    return hal_err(lume_display_init((lv_display_t **)out_panel));
#endif
}

static int hal_touch_init(void *bus, void *panel)
{
#if CONFIG_LUME_RENDER_ENGINE
    return hal_err(lume_touch_init((i2c_master_bus_handle_t)bus,
                                   panel));
#else
    return hal_err(lume_touch_init((i2c_master_bus_handle_t)bus,
                                   (lv_display_t *)panel));
#endif
}

static int hal_touch_read(int *out_x, int *out_y, int *out_pressed)
{
#if CONFIG_LUME_RENDER_ENGINE
    /* K4: the optional render engine gets a caller-driven raw point read.
     * The LVGL indev path is untouched, so the default LVGL build keeps this
     * op unsupported and stays byte-identical to its pre-K4 baseline. */
    lume_touch_raw_point_t point = {0};
    int rc = lume_touch_raw_point_read(&point);
    if (rc != 0) {
        return rc;
    }
    *out_x = point.x;
    *out_y = point.y;
    *out_pressed = point.pressed;
    return 0;
#else
    (void)out_x;
    (void)out_y;
    (void)out_pressed;
    /* lume_touch.c has no standalone point-read API in the default build:
     * the real read happens inside its static LVGL indev callback. */
    return LUME_BOARD_ERR_NOT_SUPPORTED;
#endif
}

static int hal_power_init(void *bus)
{
    return hal_err(lume_pmic_display_power_on((i2c_master_bus_handle_t)bus));
}

static const lume_board_t s_runtime_board = {
    .panel_init = hal_panel_init,
    .touch_init = hal_touch_init,
    .touch_read = hal_touch_read,
    .power_init = hal_power_init,
    .board_id   = LUME_BOARD_NAME,   /* selected profile's board-name macro */
};

/* Shared I2C bus handle, published for other components (lume-pmic) via
 * lume_board_get_i2c_bus(). Set once by lume_board_init(), never deleted. */
static i2c_master_bus_handle_t s_i2c_bus = NULL;
/* r259: single source of truth for render-window / panel-sleep pause state.
 * The transitions live in the dependency-free lume_render_pause.h so the
 * host harness runs the same code the firmware compiles. */
static lume_render_pause_t s_render;
static SemaphoreHandle_t s_pause_ack;
static TaskHandle_t s_lvgl_task;
#if CONFIG_LUME_RENDER_ENGINE
static atomic_bool s_touch_irq_pending;
#define LUME_TOUCH_FALLBACK_MS 20
#define LUME_TOUCH_ACTIVE_MS 10
static bool s_touch_active;
#endif

void lume_touch_wake_from_isr(void)
{
#if CONFIG_LUME_RENDER_ENGINE
    atomic_store(&s_touch_irq_pending, true);
#endif
    TaskHandle_t task = s_lvgl_task;
    if (task != NULL) {
        BaseType_t woken = pdFALSE;
        vTaskNotifyGiveFromISR(task, &woken);
        if (woken) portYIELD_FROM_ISR();
    }
}

/* LVGL 9 tick source: monotonic milliseconds from esp_timer (already running
 * this early in boot). Registered in lume_board_init() after lv_init(). */
#if !CONFIG_LUME_RENDER_ENGINE
static uint32_t lvgl_tick_get_cb(void)
{
    return (uint32_t)(esp_timer_get_time() / 1000LL);
}
#endif

#if !CONFIG_LUME_RENDER_ENGINE && LV_USE_SYSMON
/* LV_SYSMON_GET_IDLE. LVGL only implements idle accounting for its OS
 * backends, and this build uses LV_USE_OS 0, so the CPU column is not
 * available: report 0% idle (the log line then always says CPU 100%). The
 * meaningful columns are FPS and the render / flush millisecond split.
 * Symbol must be non-static because lv_sysmon.c declares it locally. */
uint32_t lume_sysmon_idle_percent(void)
{
    return 0;
}

/* Forward LVGL's own log stream (perf monitor log mode) into ESP-IDF logging so
 * it carries boot timestamps and lands in the same capture as lume-* lines. */
static void lvgl_log_print_cb(lv_log_level_t level, const char *buf)
{
    (void)level;
    ESP_LOGI("lvgl-perf", "%s", buf);
}
#endif /* LV_USE_SYSMON */

/* M1: the JS demo owns the screen by default. Set LUME_BOARD_LEGACY_DEMO=1
 * to restore the original pure-LVGL proof screen (no JS handoff). */
#ifndef LUME_BOARD_LEGACY_DEMO
#define LUME_BOARD_LEGACY_DEMO 0
#endif

#if CONFIG_LUME_RENDER_ENGINE
/* K5: board supplies the two hardware ends of the option-on loop. Function
 * pointers keep lume-ui-bridge independent of lume-board (no CMake cycle). */
static int render_read_point(lume_render_point_t *p)
{
    lume_touch_raw_point_t raw = {0};
    int rc = lume_touch_raw_point_read(&raw);
    if (rc != 0) return rc;
    s_touch_active = raw.pressed != 0;
    p->x = (int16_t)raw.x;
    p->y = (int16_t)raw.y;
    p->pressed = (uint8_t)(raw.pressed != 0);
    return 0;
}

static void render_flush(const uint16_t *px, int32_t stride,
                         int32_t x0, int32_t y0, int32_t x1, int32_t y1)
{
    extern void lume_display_flush_rgb565_rect(const uint16_t *, int32_t,
                                               int32_t, int32_t, int32_t, int32_t);
    lume_display_flush_rgb565_rect(px, stride, x0, y0, x1, y1);
}
#endif

static void create_demo_ui(void)
{
#if CONFIG_LUME_RENDER_ENGINE
    lume_ui_bridge_init();
    lume_render_output_set_io(render_read_point, render_flush);
    lume_ui_bridge_set_wake_cb(lume_lvgl_wake);
#elif LUME_BOARD_LEGACY_DEMO
    /* Legacy proof that the render + flush pipeline is alive. */
    lv_obj_t *scr = lv_screen_active();
    lv_obj_set_style_bg_color(scr, lv_color_hex(0x0B1E3F), 0);
    lv_obj_set_style_bg_opa(scr, LV_OPA_COVER, 0);

    lv_obj_t *box = lv_obj_create(scr);
    lv_obj_set_size(box, 300, 180);
    lv_obj_center(box);
    lv_obj_set_style_bg_color(box, lv_color_hex(0xFF7043), 0);
    lv_obj_set_style_bg_opa(box, LV_OPA_COVER, 0);
    lv_obj_set_style_border_width(box, 0, 0);
    lv_obj_set_style_radius(box, 16, 0);

    lv_obj_t *label = lv_label_create(box);
    lv_label_set_text(label, "Lume M1\nLVGL + QSPI OK");
    lv_obj_set_style_text_color(label, lv_color_white(), 0);
    lv_obj_center(label);
#else
    /* Block-scope extern: the ui-bridge component is linked via PRIV_REQUIRES.
     * Keeping the declaration here makes create_demo_ui the only edit point in
     * this frozen board file. */
    extern void lume_ui_bridge_init(void);
    extern void lume_ui_bridge_set_wake_cb(void (*wake_cb)(void));

    lv_obj_t *scr = lv_screen_active();
    lv_obj_set_style_bg_color(scr, lv_color_hex(0x0B1E3F), 0);
    lv_obj_set_style_bg_opa(scr, LV_OPA_COVER, 0);

    /* Yield the screen to the declarative JS demo. This also creates the LVGL
     * drain timer here, on the main task BEFORE lvgl_task starts -> no race
     * with a running lv_timer_handler (LV_USE_OS == LV_OS_NONE). */
    lume_ui_bridge_init();
    /* Queue A posts do not create/resume an LVGL timer, so LVGL's own
     * resume callback cannot see them. Register a wake hook so the LVGL
     * task drains a freshly posted message immediately instead of waiting
     * for the next timer deadline. */
    lume_ui_bridge_set_wake_cb(lume_lvgl_wake);
#endif
}

/* LVGL calls this from lv_timer_create/resume/reset/enable via
 * lv_timer_handler_resume() (vendored lv_timer.c:375-382). Mirror LVGL's own
 * libuv/NuttX port (src/drivers/nuttx/lv_nuttx_libuv.c:141-166): a timer that
 * becomes due while we sleep must wake the handler now, not at the old
 * deadline. A null handle means the task has not started yet (bridge init on
 * the main task creates the drain timer before lvgl_task runs). */
#if !CONFIG_LUME_RENDER_ENGINE
static void lvgl_resume_cb(void *data)
{
    (void)data;
    if (s_lvgl_task != NULL) xTaskNotifyGive(s_lvgl_task);
}
#endif

/* Board-internal cross-task wake hook. Producers that do not create an LVGL
 * timer (panel wake, screen capture, Queue A posts via the registered
 * ui-bridge callback) call this after publishing their request so the LVGL
 * task services it immediately. Safe before task creation (no-op). */
void lume_lvgl_wake(void)
{
    if (s_lvgl_task != NULL) xTaskNotifyGive(s_lvgl_task);
}

/* LVGL super-loop. M1: all LVGL calls are confined to this task + the ISR
 * flush-ready callback; M3's JS bridge must add a mutex before touching LVGL
 * from the engine task. r93: deadline sleep woken by notifications; no fixed
 * poll cap. */
static void lvgl_task(void *arg)
{
    (void)arg;
    s_lvgl_task = xTaskGetCurrentTaskHandle();
#if !CONFIG_LUME_RENDER_ENGINE
    lv_timer_handler_set_resume_cb(lvgl_resume_cb, NULL);
#else
    /* K6 r289: on-demand event-driven render loop (no LVGL lv_timer_handler
     * 5 ms polling or duplicate LVGL indev timer). Wakes immediately on
     * Queue A post (lume_lvgl_wake), commits on demand or at the exact
     * remaining frame-pacing deadline. The touch IRQ wakes this task for
     * immediate reads; a 20 ms idle deadline recovers lost edges, while
     * an active finger is sampled at least every 10 ms. */
    int64_t next_touch_us = esp_timer_get_time();
#endif
    for (;;) {
        if (atomic_load(&s_render.frame_paused)) {
            xSemaphoreGive(s_pause_ack);
            /* r259 deadlock guard: the CLI brackets SHOT with PAUS/RESM, so a
             * capture can be armed while the frame pump is parked. The tick
             * arms the shadow copy and reports pending; keep driving
             * lv_timer_handler() every 10 ms until LV_EVENT_REFR_READY
             * signals the waiter. Normal frames stay skipped; without this
             * a SHOT inside the pause window hangs to SHOT_TIMEOUT_MS. */
            bool cap_pending = lume_display_capture_tick();
#if !CONFIG_LUME_RENDER_ENGINE
            if (lume_render_paused_capture_refresh(&s_render, cap_pending)) {
                lv_timer_handler();
            }
#else
            (void)cap_pending;
#endif
            /* Notification-aware pause poll so lume_display_wake() can cut
             * the 10 ms pause tick short. */
            ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(10));
            continue;
        }
#if CONFIG_LUME_RENDER_ENGINE
        if (lume_render_take_redraw(&s_render)) lume_render_output_invalidate_all();
        lume_ui_bridge_drain();
        int64_t now_us = esp_timer_get_time();
        if (atomic_exchange(&s_touch_irq_pending, false) || now_us >= next_touch_us) {
            lume_render_output_tick();
            next_touch_us = esp_timer_get_time() +
                            (s_touch_active ? LUME_TOUCH_ACTIVE_MS
                                            : LUME_TOUCH_FALLBACK_MS) * 1000LL;
        }
        (void)lume_display_capture_tick();
#if CONFIG_LUME_PERF_PROFILE
        lume_render_m3_poll();
        lume_perf_log_second();
#endif
        uint32_t render_ms = lume_render_output_next_wait_ms();
        int64_t touch_rem_us = next_touch_us - esp_timer_get_time();
        uint32_t touch_ms = touch_rem_us > 0
                            ? (uint32_t)((touch_rem_us + 999LL) / 1000LL) : 1u;
        uint32_t wait_ms = render_ms < touch_ms ? render_ms : touch_ms;
        if (wait_ms == 0) {
            /* Pending frame deadline reached during this tick: loop immediately. */
            continue;
        }
        ulTaskNotifyTake(pdTRUE, pdMS_TO_TICKS(wait_ms));
#else
        if (lume_render_take_redraw(&s_render)) lume_display_invalidate_all();
        (void)lume_display_capture_tick();
        uint32_t wait_ms = lv_timer_handler();
#if CONFIG_LUME_PERF_PROFILE
        lume_perf_log_second();
#endif
        /* LV_NO_TIMER_READY is UINT32_MAX: sleep until a notification wakes
         * us. Otherwise sleep exactly to LVGL's next deadline. The sleep is
         * interrupted early by lvgl_resume_cb (an LVGL timer became due) or
         * by lume_lvgl_wake() (a cross-task request). This replaces r36b's
         * `if (wait_ms > 10) wait_ms = 10` fixed poll cap. A zero return
         * means "retry now"; clamp to 1 ms only to avoid a busy loop.
         * lv_tick is driven by esp_timer (lume_board.c:43-46), not by this
         * task's sleep, so animation deadlines do not drift. */
        TickType_t wait_ticks;
        if (wait_ms == LV_NO_TIMER_READY) {
            wait_ticks = portMAX_DELAY;
        } else {
            if (wait_ms == 0) wait_ms = 1;
            wait_ticks = pdMS_TO_TICKS(wait_ms);
        }
        ulTaskNotifyTake(pdTRUE, wait_ticks);
#endif
    }
}

esp_err_t lume_display_sleep(void)
{
    if (s_pause_ack == NULL) return ESP_ERR_INVALID_STATE;
    if (atomic_load(&s_render.panel_asleep)) return ESP_OK;
    xSemaphoreTake(s_pause_ack, 0); /* discard an old acknowledgement */
    lume_render_panel_sleep_begin(&s_render);
    lume_lvgl_wake(); /* cut short the current deadline sleep */
    if (xSemaphoreTake(s_pause_ack, pdMS_TO_TICKS(1000)) != pdTRUE) {
        lume_render_panel_sleep_abort(&s_render);
        return ESP_ERR_TIMEOUT;
    }
    esp_err_t err = lume_panel_sleep();
    if (err != ESP_OK) lume_render_panel_sleep_abort(&s_render);
    else lume_render_panel_sleep_done(&s_render);
    return err;
}

esp_err_t lume_display_wake(void)
{
    if (!atomic_load(&s_render.panel_asleep)) return ESP_OK;
    esp_err_t err = lume_panel_wake();
    if (err == ESP_OK) {
        lume_render_panel_wake_done(&s_render);
        lume_lvgl_wake(); /* leave the paused 10 ms tick immediately */
    }
    return err;
}

/* r259: PAUS/RESM render window. No panel DCS, no app-tick lifecycle here
 * (the hotreload dispatch still posts LUME_EVT_PAUSE/RESUME separately).
 * Both functions are safe before board init: lume_lvgl_wake() is a no-op
 * while s_lvgl_task is NULL. */
void lume_board_pause_rendering(void)
{
    lume_render_pause_begin(&s_render);
    lume_lvgl_wake(); /* cut short the current deadline sleep */
}

void lume_board_resume_rendering(void)
{
    if (lume_render_pause_end(&s_render)) {
        lume_lvgl_wake(); /* leave the paused 10 ms tick immediately */
    }
}

i2c_master_bus_handle_t lume_board_get_i2c_bus(void)
{
    return s_i2c_bus;
}

#if LUME_HAS_IO_EXPANDER_RESET
/* r45: 1.8 V2 — LCD/touch/power-enable resets live on the TCA9554 IO
 * expander (0x20), not ESP GPIOs (BSP BSP_LCD_RST / BSP_LCD_TOUCH_RST are
 * GPIO_NUM_NC). Bit map and sequence are from the official Waveshare
 * ESP-IDF demos 90_axp2101_pmu / 92_qmi8658_imu board_variant.c:23-30,41-71.
 *
 * Only rst_bits are pulled low; SD_CS and the other output bits stay high.
 * Panel init passes LUME_IO_EXPANDER_RST_ALL (LCD + PWR_EN + TOUCH); the
 * touch indev error-recovery path passes TOUCH_RST only, so re-probing the
 * controller never resets the already-initialised CO5300 panel. */
esp_err_t lume_io_expander_reset(uint8_t rst_bits)
{
    const i2c_device_config_t dev_cfg = {
        .dev_addr_length = I2C_ADDR_BIT_LEN_7,
        .device_address = LUME_IO_EXPANDER_ADDR,
        .scl_speed_hz = LUME_TOUCH_I2C_SPEED_HZ,
    };
    i2c_master_dev_handle_t dev = NULL;
    ESP_RETURN_ON_ERROR(i2c_master_bus_add_device(s_i2c_bus, &dev_cfg, &dev),
                        TAG, "TCA9554 add_device failed");

    /* [reg, value] pairs — same as the demo's io_expander_write(). */
    const uint8_t cfg[2]  = {LUME_IO_EXPANDER_REG_CONFIG,
                             (uint8_t)~LUME_IO_EXPANDER_OUTPUT_MASK};
    const uint8_t low[2]  = {LUME_IO_EXPANDER_REG_OUTPUT,
                             (uint8_t)(LUME_IO_EXPANDER_OUTPUT_MASK & ~rst_bits)};
    const uint8_t high[2] = {LUME_IO_EXPANDER_REG_OUTPUT,
                             (uint8_t)LUME_IO_EXPANDER_OUTPUT_MASK};
    esp_err_t err = i2c_master_transmit(dev, cfg, sizeof(cfg), 200);
    if (err == ESP_OK) {
        err = i2c_master_transmit(dev, low, sizeof(low), 200);
    }
    vTaskDelay(pdMS_TO_TICKS(20));               /* demo: reset asserted 20ms */
    if (err == ESP_OK) {
        err = i2c_master_transmit(dev, high, sizeof(high), 200);
    }
    vTaskDelay(pdMS_TO_TICKS(150));              /* demo: settle 150ms */

    esp_err_t rm = i2c_master_bus_rm_device(dev);
    if (err == ESP_OK) {
        err = rm;
    }
    return err;
}
#endif /* LUME_HAS_IO_EXPANDER_RESET */

esp_err_t lume_board_init(void)
{
    /* r259: initialise the pause state before any task or cross-component
     * callback can touch it (static atomics are not formally zero-init). */
    lume_render_pause_init(&s_render);

    /* 0. Publish the real driver vtable to the HAL registry (r176). This is
     * non-fatal and purely observational: the steps below still call the
     * drivers directly, so registration cannot change board behaviour. */
    (void)lume_board_hal_register(&s_runtime_board);

    /* 1. Shared I2C master bus: AXP2101 / CST9220 / IMU / codec / RTC all use
     * the addresses from the board profile (lume_pins.h). */
    const i2c_master_bus_config_t i2c_cfg = {
        .i2c_port = -1,
        .sda_io_num = LUME_PIN_I2C_SDA,
        .scl_io_num = LUME_PIN_I2C_SCL,
        .clk_source = I2C_CLK_SRC_DEFAULT,
        .glitch_ignore_cnt = 7,
        .flags = {
            .enable_internal_pullup = true,
        },
    };
    i2c_master_bus_handle_t bus = NULL;
    ESP_RETURN_ON_ERROR(i2c_new_master_bus(&i2c_cfg, &bus), TAG, "i2c_new_master_bus failed");
    s_i2c_bus = bus;   /* publish for cross-component users (no init-order change) */

    /* 2. PMIC rails first, before anything drives the panel. Non-fatal by design
     * (see lume_pmic.c): the vendor examples rely on OTP defaults. */
    esp_err_t pmic_err = lume_pmic_display_power_on(bus);
    if (pmic_err != ESP_OK) {
        ESP_LOGW(TAG, "PMIC rail setup skipped/failed (%s); continuing", esp_err_to_name(pmic_err));
    }

    /* 3. Initialise the selected display pipeline. */
#if !CONFIG_LUME_RENDER_ENGINE
    lv_init();
    /* LVGL 9: the tick source is runtime-registered. Without this call
     * lv_tick_get() stays 0, so every lv_timer (display refresh and the
     * ui-bridge drain timer) never becomes due: the screen stays blank and
     * JS messages pile up until "ui queue full". */
    lv_tick_set_cb(lvgl_tick_get_cb);

#if LV_USE_SYSMON
    /* Diagnostics: LVGL perf monitor (FPS + render/flush ms) printed through
     * ESP_LOGI("lvgl-perf") every 300 ms. Off unless lv_conf.h turns it on. */
    lv_log_register_print_cb(lvgl_log_print_cb);
    lv_sysmon_show_performance(NULL);
#endif

    lv_display_t *disp = NULL;
    ESP_RETURN_ON_ERROR(lume_display_init(&disp), TAG, "CO5300/LVGL display init failed");
    lv_timer_set_period(lv_display_get_refr_timer(disp), CONFIG_LUME_REFRESH_PERIOD_MS);
#else
    void *disp = NULL;
    ESP_RETURN_ON_ERROR(lume_display_init(&disp), TAG, "CO5300 render display init failed");
#endif

    /* 4. Touch -> LVGL indev (M1: LVGL only; M3 also posts to the JS queue). */
#if CONFIG_LUME_RENDER_ENGINE
    ESP_RETURN_ON_ERROR(lume_touch_init(bus, disp), TAG, "CST9220 touch init failed");
#else
    ESP_RETURN_ON_ERROR(lume_touch_init(bus, disp), TAG, "CST9220/LVGL indev init failed");
#endif

    create_demo_ui();

    s_pause_ack = xSemaphoreCreateBinary();
    ESP_RETURN_ON_FALSE(s_pause_ack != NULL, ESP_ERR_NO_MEM, TAG, "pause semaphore alloc failed");

#if CONFIG_LUME_RENDER_ENGINE
    BaseType_t task_ok = xTaskCreatePinnedToCore(lvgl_task, "lume-render",
                                                 8192, NULL, 5, NULL, 0);
#else
    BaseType_t task_ok = xTaskCreate(lvgl_task, "lume-lvgl", 8192, NULL, 5, NULL);
#endif
    if (task_ok != pdPASS) {
        ESP_RETURN_ON_ERROR(ESP_ERR_NO_MEM, TAG, "lvgl task creation failed");
    }

#if CONFIG_LUME_RENDER_ENGINE
    ESP_LOGI(TAG, "board init done: CO5300 QSPI + CST9220 + Lume renderer pipeline up");
#else
    ESP_LOGI(TAG, "board init done: CO5300 QSPI + CST9220 + LVGL pipeline up");
#endif
    return ESP_OK;
}
