/**
 * Lume firmware entry point.
 *
 * Boot order:
 *   1. Board init (power rails via AXP2101, display bus, touch, TF card)
 *   2. LVGL render backend init (CO5300 QSPI)
 *   3. QuickJS-NG engine task start (heap in PSRAM)
 *   4. Engine boots the embedded demo JS source (replaceable via hot reload)
 *   5. Push channels: hot-reload RX on USB Serial/JTAG (USB CDC) + WiFi OTA
 *      TCP server (self-starts once the station has an IP)
 */
#include <stdio.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "esp_log.h"
#include "lume.h"
#include "sdkconfig.h"
#if CONFIG_LUME_OTA_FW
#include "lume_engine.h"
#include "lume_ota_fw_esp.h"
#endif

static const char *TAG = "lume";

void app_main(void)
{
    ESP_LOGI(TAG, "Lume runtime booting...");

    esp_err_t err = lume_board_init();
    if (err != ESP_OK) {
        ESP_LOGE(TAG, "board init failed: %s", esp_err_to_name(err));
#if CONFIG_LUME_OTA_FW
        lume_ota_fw_esp_boot_check(false);
#endif
        return;
    }

    lume_engine_start();

    /* M1: engine runs the embedded demo; the hot-reload RX task can replace
     * the app source over USB Serial/JTAG at runtime. */
    lume_hotreload_start();
#if CONFIG_LUME_OTA_FW
    /* A pending image is confirmed only after a boot app evaluates. If the
     * engine cannot reach its event loop, roll back instead of blessing it. */
    bool healthy = true;
    if (lume_ota_fw_esp_pending_verify()) {
        healthy = false;
        for (int i = 0; i < 100; i++) {
            if (lume_engine_boot_ready()) { healthy = true; break; }
            vTaskDelay(pdMS_TO_TICKS(100));
        }
    }
    lume_otafw_boot_result_t boot = lume_ota_fw_esp_boot_check(healthy);
    ESP_LOGI(TAG, "OTA-FW boot check: %d", (int)boot);
#endif
}
