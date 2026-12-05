/* Raw CST9220/CST816S touch transport for the Lume renderer. */
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
#include "driver/gpio.h"
#include "driver/i2c_master.h"
#include "esp_check.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "lume_pins.h"
#include "lume_board_internal.h"
#include "lume_touch_raw.h"

static const char *TAG = "lume-touch";
static i2c_master_dev_handle_t s_tp;
#if LUME_TOUCH_CHIP == LUME_TOUCH_CHIP_CST9220
static SemaphoreHandle_t s_tp_lock;
static int64_t s_last_point_log_us;
static int64_t s_last_sample_us;
static uint32_t s_sample_count;
static uint32_t s_sample_interval_sum_ms;
static uint32_t s_sample_interval_max_ms;

static void IRAM_ATTR touch_isr_handler(void *arg)
{
    (void)arg;
    lume_touch_wake_from_isr();
}

static esp_err_t touch_irq_init(void)
{
    const gpio_config_t irq = {
        .mode = GPIO_MODE_INPUT,
        .pin_bit_mask = 1ULL << LUME_PIN_TP_INT,
        .pull_up_en = GPIO_PULLUP_ENABLE,
        .intr_type = GPIO_INTR_NEGEDGE,
    };
    ESP_RETURN_ON_ERROR(gpio_config(&irq), TAG, "TP INT gpio config failed");
    esp_err_t err = gpio_install_isr_service(0);
    if (err != ESP_OK && err != ESP_ERR_INVALID_STATE) return err;
    return gpio_isr_handler_add((gpio_num_t)LUME_PIN_TP_INT, touch_isr_handler, NULL);
}
#endif

#if LUME_TOUCH_CHIP == LUME_TOUCH_CHIP_CST9220
static esp_err_t tp_reset(void)
{
    const gpio_config_t cfg = { .mode = GPIO_MODE_OUTPUT,
                                .pin_bit_mask = 1ULL << LUME_PIN_TP_RST };
    ESP_RETURN_ON_ERROR(gpio_config(&cfg), TAG, "TP RST gpio config failed");
    ESP_RETURN_ON_ERROR(gpio_set_level(LUME_PIN_TP_RST, 0), TAG, "TP RST low failed");
    vTaskDelay(pdMS_TO_TICKS(10));
    ESP_RETURN_ON_ERROR(gpio_set_level(LUME_PIN_TP_RST, 1), TAG, "TP RST high failed");
    vTaskDelay(pdMS_TO_TICKS(50));
    return ESP_OK;
}

static esp_err_t tp_read_reg(uint16_t reg, uint8_t *data, size_t len)
{
    const uint8_t addr[2] = {(uint8_t)(reg >> 8), (uint8_t)reg};
    esp_err_t err = i2c_master_transmit(s_tp, addr, sizeof(addr), 200);
    if (err != ESP_OK) return err;
    vTaskDelay(pdMS_TO_TICKS(2));
    return i2c_master_receive(s_tp, data, len, 200);
}

static esp_err_t tp_write_reg(uint16_t reg, const uint8_t *data, size_t len)
{
    const uint8_t addr[2] = {(uint8_t)(reg >> 8), (uint8_t)reg};
    esp_err_t err = i2c_master_transmit(s_tp, addr, sizeof(addr), 200);
    if (err != ESP_OK) return err;
    vTaskDelay(pdMS_TO_TICKS(2));
    return i2c_master_transmit(s_tp, data, len, 200);
}

/* Keep the same informational controller probe as the LVGL fallback. */
static void tp_probe(void)
{
    const uint8_t enter_cmd_mode[2] = {0xD1, 0x01};
    if (tp_write_reg(0xD101, enter_cmd_mode, sizeof(enter_cmd_mode)) != ESP_OK) {
        ESP_LOGW(TAG, "command-mode entry failed (continuing)");
        return;
    }
    vTaskDelay(pdMS_TO_TICKS(10));
    uint8_t data[4] = {0};
    if (tp_read_reg(0xD1FC, data, 4) == ESP_OK) {
        ESP_LOGI(TAG, "checkcode %02X%02X%02X%02X",
                 (unsigned)data[0], (unsigned)data[1], (unsigned)data[2], (unsigned)data[3]);
    }
    if (tp_read_reg(0xD1F8, data, 4) == ESP_OK) {
        ESP_LOGI(TAG, "resolution %u x %u",
                 (unsigned)(((uint16_t)data[1] << 8) | data[0]),
                 (unsigned)(((uint16_t)data[3] << 8) | data[2]));
    }
    if (tp_read_reg(0xD204, data, 4) == ESP_OK) {
        ESP_LOGI(TAG, "chip type 0x%04X project id 0x%04X",
                 (unsigned)(((uint16_t)data[3] << 8) | data[2]),
                 (unsigned)(((uint16_t)data[1] << 8) | data[0]));
    }
}

static int raw_frame_read(void *ctx, uint8_t *buf, size_t len)
{
    (void)ctx;
    return tp_read_reg(0xD000, buf, len) == ESP_OK ? 0 : -1;
}

static void raw_map_profile(uint16_t tx, uint16_t ty,
                            int32_t *out_x, int32_t *out_y)
{
    *out_x = LUME_TOUCH_MAP_X(tx, ty);
    *out_y = LUME_TOUCH_MAP_Y(tx, ty);
}

int lume_touch_raw_point_read(lume_touch_raw_point_t *out)
{
    if (s_tp_lock == NULL || xSemaphoreTake(s_tp_lock, pdMS_TO_TICKS(250)) != pdTRUE)
        return -1;
    int rc = lume_touch_raw_read(raw_frame_read, NULL, raw_map_profile,
                                 LUME_LCD_H_RES, LUME_LCD_V_RES, out);
    xSemaphoreGive(s_tp_lock);
    if (rc == 0 && out->pressed) {
        int64_t now_us = esp_timer_get_time();
        if (s_last_sample_us != 0) {
            uint32_t dt_ms = (uint32_t)((now_us - s_last_sample_us) / 1000);
            s_sample_interval_sum_ms += dt_ms;
            if (dt_ms > s_sample_interval_max_ms) s_sample_interval_max_ms = dt_ms;
            s_sample_count++;
        }
        s_last_sample_us = now_us;
        if (s_last_point_log_us == 0 || now_us - s_last_point_log_us >= 500000) {
            ESP_LOGI(TAG, "touch p=(%d,%d) sample_avg=%ums max=%ums n=%u",
                     (int)out->x, (int)out->y,
                     (unsigned)(s_sample_count ? s_sample_interval_sum_ms / s_sample_count : 0),
                     (unsigned)s_sample_interval_max_ms,
                     (unsigned)s_sample_count);
            s_last_point_log_us = now_us;
            s_sample_count = 0;
            s_sample_interval_sum_ms = 0;
            s_sample_interval_max_ms = 0;
        }
    } else if (rc == 0) {
        s_last_sample_us = 0;
    }
    return rc;
}

esp_err_t lume_touch_init(i2c_master_bus_handle_t bus, void *disp)
{
    (void)disp;
    const i2c_device_config_t dev = {
        .dev_addr_length = I2C_ADDR_BIT_LEN_7,
        .device_address = LUME_I2C_ADDR_CST9220,
        .scl_speed_hz = LUME_TOUCH_I2C_SPEED_HZ,
    };
    ESP_RETURN_ON_ERROR(i2c_master_bus_add_device(bus, &dev, &s_tp), TAG, "CST9220 add_device failed");
    s_tp_lock = xSemaphoreCreateMutex();
    ESP_RETURN_ON_FALSE(s_tp_lock != NULL, ESP_ERR_NO_MEM, TAG, "CST9220 mutex alloc failed");
    ESP_RETURN_ON_ERROR(tp_reset(), TAG, "CST9220 reset failed");
    tp_probe();
    ESP_RETURN_ON_ERROR(touch_irq_init(), TAG, "TP INT ISR setup failed");
    ESP_LOGI(TAG, "CST9220 raw touch ready (addr 0x%02x)",
             (unsigned)LUME_I2C_ADDR_CST9220);
    return ESP_OK;
}
#else
/* CST816S uses an 8-bit register pointer and a 6-byte point frame. */
int lume_touch_raw_point_read(lume_touch_raw_point_t *out)
{
    if (!out || !s_tp) return -1;
    uint8_t reg = 0x01, frame[6] = {0};
    if (i2c_master_transmit_receive(s_tp, &reg, 1, frame, sizeof(frame), 200) != ESP_OK)
        return -1;
    out->pressed = frame[1] != 0 && frame[1] != 0xFF;
    if (out->pressed) {
        uint16_t tx = (uint16_t)(((frame[2] & 0x0F) << 8) | frame[3]);
        uint16_t ty = (uint16_t)(((frame[4] & 0x0F) << 8) | frame[5]);
        int32_t x = LUME_TOUCH_MAP_X(tx, ty), y = LUME_TOUCH_MAP_Y(tx, ty);
        if (x < 0) x = 0; if (y < 0) y = 0;
        if (x >= LUME_LCD_H_RES) x = LUME_LCD_H_RES - 1;
        if (y >= LUME_LCD_V_RES) y = LUME_LCD_V_RES - 1;
        out->x = x; out->y = y;
    }
    return 0;
}
esp_err_t lume_touch_init(i2c_master_bus_handle_t bus, void *disp)
{
    (void)disp;
    const i2c_device_config_t dev = {
        .dev_addr_length = I2C_ADDR_BIT_LEN_7,
        .device_address = LUME_I2C_ADDR_CST9220,
        .scl_speed_hz = LUME_TOUCH_I2C_SPEED_HZ,
    };
    ESP_RETURN_ON_ERROR(i2c_master_bus_add_device(bus, &dev, &s_tp), TAG, "CST816S add_device failed");
    ESP_RETURN_ON_ERROR(lume_io_expander_reset(LUME_IO_EXPANDER_TOUCH_RST), TAG, "CST816S reset failed");
    const gpio_config_t irq = {
        .mode = GPIO_MODE_INPUT,
        .pin_bit_mask = 1ULL << LUME_PIN_TP_INT,
        .intr_type = GPIO_INTR_DISABLE,
    };
    ESP_RETURN_ON_ERROR(gpio_config(&irq), TAG, "TP INT gpio config failed");
    return ESP_OK;
}
#endif
