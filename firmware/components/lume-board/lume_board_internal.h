#pragma once
/* Private, cross-module API for the lume-board component.
 * Not exported through include/ — only the component's own .c files use it. */
#include <stdbool.h>
#include "esp_err.h"
#include "driver/i2c_master.h"
#if !CONFIG_LUME_RENDER_ENGINE
#include "lvgl.h"
#endif

/* Touch controller protocol selector (r45). Board profiles set LUME_TOUCH_CHIP
 * to one of these; the values are chip-level, not board wiring. The two clean-
 * room I2C driver paths in lume_touch.c (CST9220 16-bit / 10-byte frame vs
 * CST820/CST816S 8-bit / 6-byte frame) are selected at compile time. */
#define LUME_TOUCH_CHIP_CST9220 1
#define LUME_TOUCH_CHIP_CST816S 2

/* Selected display unit — CO5300 QSPI bring-up and backend registration. */
#if CONFIG_LUME_RENDER_ENGINE
esp_err_t lume_display_init(void **out_disp);
#else
esp_err_t lume_display_init(lv_display_t **out_disp);
#endif
esp_err_t lume_panel_sleep(void);
esp_err_t lume_panel_wake(void);
void lume_display_invalidate_all(void);
/* lume_board.c — wake the LVGL task from its deadline sleep. Call after a
 * cross-task request that has no LVGL timer of its own (panel wake/sleep,
 * screen capture, Queue A posts). Safe before task creation (no-op). */
void lume_lvgl_wake(void);
/* Called by the touch GPIO ISR; the render task alone performs I2C reads. */
void lume_touch_wake_from_isr(void);
/* Screen-capture state machine step: consumes arm/cancel requests and arms
 * (or aborts) the flush_cb shadow copy. LVGL task only (lvgl_task loop).
 * Returns true while a capture is still pending (armed or copying); the
 * paused branch of lvgl_task uses this to keep driving lv_timer_handler()
 * until LV_EVENT_REFR_READY signals the waiter. */
bool lume_display_capture_tick(void);

/* lume_pmic.c — AXP2101 display/touch power rails (isolated, see TODO there). */
esp_err_t lume_pmic_display_power_on(i2c_master_bus_handle_t bus);

/* Selected touch unit — touch probe and backend registration (CST9220 or CST816S,
 * selected by LUME_TOUCH_CHIP). */
#if CONFIG_LUME_RENDER_ENGINE
esp_err_t lume_touch_init(i2c_master_bus_handle_t bus, void *disp);
#else
esp_err_t lume_touch_init(i2c_master_bus_handle_t bus, lv_display_t *disp);
#endif

#if LUME_HAS_IO_EXPANDER_RESET
/* r45: 1.8 board — pulse the TCA9554 IO-expander reset bits. Implemented in
 * lume_board.c; rst_bits selects which of LCD_RST / PWR_EN / TOUCH_RST to
 * assert (touch-only for indev error recovery, all three at panel init). */
esp_err_t lume_io_expander_reset(uint8_t rst_bits);
#endif
