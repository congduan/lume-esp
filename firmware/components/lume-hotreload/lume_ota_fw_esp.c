#include "lume_ota_fw_esp.h"
#include <string.h>
#include "esp_ota_ops.h"
#include "esp_partition.h"
#include "mbedtls/sha256.h"
#include "lume_board.h"
#include "lume_engine.h"

typedef struct {
    const esp_partition_t *target;
    esp_ota_handle_t handle;
    bool open;
    mbedtls_sha256_context sha;
} fw_context_t;
static fw_context_t s_fw;

static bool slot_from_partition(const esp_partition_t *p, lume_otafw_slot_t *out)
{
    if (!p || !out || p->type != ESP_PARTITION_TYPE_APP) return false;
    memset(out, 0, sizeof(*out));
    switch (p->subtype) {
    case ESP_PARTITION_SUBTYPE_APP_FACTORY: out->kind = LUME_OTAFW_SLOT_FACTORY; break;
    case ESP_PARTITION_SUBTYPE_APP_OTA_0: out->kind = LUME_OTAFW_SLOT_OTA_0; break;
    case ESP_PARTITION_SUBTYPE_APP_OTA_1: out->kind = LUME_OTAFW_SLOT_OTA_1; break;
    default: return false;
    }
    memcpy(out->label, p->label, sizeof(out->label) - 1);
    out->offset = p->address;
    out->size = p->size;
    return true;
}
static bool running(lume_otafw_slot_t *out, void *u)
{ (void)u; return slot_from_partition(esp_ota_get_running_partition(), out); }
static bool next(lume_otafw_slot_t *out, void *u)
{ (void)u; return slot_from_partition(esp_ota_get_next_update_partition(NULL), out); }
static bool pending(void *u)
{
    (void)u;
#ifdef CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE
    esp_ota_img_states_t state;
    return esp_ota_get_state_partition(esp_ota_get_running_partition(), &state) == ESP_OK &&
           state == ESP_OTA_IMG_PENDING_VERIFY;
#else
    return false;
#endif
}
static int begin(const lume_otafw_slot_t *slot, uint32_t size, void *u)
{
    (void)u;
    const esp_partition_t *p = esp_ota_get_next_update_partition(NULL);
    lume_otafw_slot_t actual;
    lume_otafw_slot_t current;
    if (!slot_from_partition(p, &actual) || !slot ||
        !slot_from_partition(esp_ota_get_running_partition(), &current) ||
        !lume_ota_fw_slot_allowed(&current, &actual) ||
        slot->kind != actual.kind || slot->offset != actual.offset ||
        size > p->size || s_fw.open) return -1;
    esp_ota_handle_t h = 0;
    if (esp_ota_begin(p, size, &h) != ESP_OK) return -1;
    s_fw.target = p; s_fw.handle = h; s_fw.open = true;
    return 0;
}
static int write_chunk(const uint8_t *data, size_t len, void *u)
{ (void)u; return s_fw.open && esp_ota_write(s_fw.handle, data, len) == ESP_OK ? 0 : -1; }
static int end(void *u)
{
    (void)u;
    if (!s_fw.open) return -1;
    s_fw.open = false;
    return esp_ota_end(s_fw.handle) == ESP_OK ? 0 : -1;
}
static void abort_ota(void *u)
{ (void)u; if (s_fw.open) { esp_ota_abort(s_fw.handle); s_fw.open = false; } s_fw.target = NULL; }
static int set_boot(const lume_otafw_slot_t *slot, void *u)
{
    (void)u;
    if (!slot || !s_fw.target ||
        slot->offset != s_fw.target->address ||
        (slot->kind != LUME_OTAFW_SLOT_OTA_0 && slot->kind != LUME_OTAFW_SLOT_OTA_1)) return -1;
    return esp_ota_set_boot_partition(s_fw.target) == ESP_OK ? 0 : -1;
}
static int mark_valid(void *u)
{ (void)u; return esp_ota_mark_app_valid_cancel_rollback() == ESP_OK ? 0 : -1; }
static int rollback(void *u)
{ (void)u; return esp_ota_mark_app_invalid_rollback_and_reboot() == ESP_OK ? 0 : -1; }
static int sha_start(void *u)
{
    (void)u;
    mbedtls_sha256_free(&s_fw.sha);
    mbedtls_sha256_init(&s_fw.sha);
    return mbedtls_sha256_starts(&s_fw.sha, 0);
}
static int sha_update(const uint8_t *data, size_t len, void *u)
{ (void)u; return mbedtls_sha256_update(&s_fw.sha, data, len); }
static int sha_finish(uint8_t out[32], void *u)
{ (void)u; int r = mbedtls_sha256_finish(&s_fw.sha, out); mbedtls_sha256_free(&s_fw.sha); return r; }
static void pause_render(void *u)
{ (void)u; lume_engine_post_lifecycle(LUME_EVT_PAUSE); lume_board_pause_rendering(); }
static void resume_render(void *u)
{ (void)u; lume_board_resume_rendering(); lume_engine_post_lifecycle(LUME_EVT_RESUME); }
void lume_ota_fw_esp_ops(lume_ota_fw_ops_t *out)
{
    memset(out, 0, sizeof(*out));
    out->get_running_slot=running; out->get_next_update_slot=next;
    out->is_pending_verify=pending; out->ota_begin=begin; out->ota_write=write_chunk;
    out->ota_end=end; out->ota_abort=abort_ota; out->set_boot_slot=set_boot;
    out->mark_app_valid=mark_valid; out->mark_app_invalid_and_rollback=rollback;
    out->sha256_start=sha_start; out->sha256_update=sha_update;
    out->sha256_finish=sha_finish; out->pause_rendering=pause_render;
    out->resume_rendering=resume_render;
}
bool lume_ota_fw_esp_pending_verify(void)
{
    return pending(NULL);
}
lume_otafw_boot_result_t lume_ota_fw_esp_boot_check(bool health_ok)
{
    lume_ota_fw_ops_t ops;
    lume_ota_fw_esp_ops(&ops);
    return lume_ota_fw_boot_check(&ops, health_ok);
}
