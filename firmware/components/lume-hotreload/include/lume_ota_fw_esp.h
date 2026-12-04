#pragma once
#include "lume_ota_fw.h"

/* Only linked when CONFIG_LUME_OTA_FW=y. */
void lume_ota_fw_esp_ops(lume_ota_fw_ops_t *out);
lume_otafw_boot_result_t lume_ota_fw_esp_boot_check(bool health_ok);
