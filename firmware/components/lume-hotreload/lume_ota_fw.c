/**
 * lume_ota_fw (r301): portable dual-slot firmware OTA state machine.
 * See include/lume_ota_fw.h for invariants and wire contract.
 */
#include "lume_ota_fw.h"
#include "lume_frame.h"
#include <string.h>

static void set_reason(const char **out, const char *reason)
{
    if (out != NULL) {
        *out = reason;
    }
}

static bool normalize_sha256_hex(const char *in, char out[LUME_OTAFW_SHA256_STR_MAX])
{
    if (in == NULL || out == NULL) {
        return false;
    }
    uint8_t raw[LUME_OTAFW_SHA256_BIN_LEN];
    /* Ensure exact 64-char NUL-terminated hex string (no trailing junk). */
    for (size_t i = 0; i < LUME_OTAFW_SHA256_HEX_LEN; i++) {
        if (in[i] == '\0') {
            return false;
        }
    }
    if (in[LUME_OTAFW_SHA256_HEX_LEN] != '\0') {
        return false;
    }
    if (!lume_ota_hex_decode(in, LUME_OTAFW_SHA256_HEX_LEN, raw)) {
        return false;
    }
    lume_ota_hex_encode(raw, sizeof(raw), out);
    return true;
}

static void abort_internal(lume_ota_fw_t *s)
{
    if (s == NULL) {
        return;
    }
    if (s->ota_open && s->ops.ota_abort != NULL) {
        s->ops.ota_abort(s->ops.user);
    }
    s->ota_open = false;
    if (s->render_paused && s->ops.resume_rendering != NULL) {
        s->ops.resume_rendering(s->ops.user);
    }
    s->render_paused = false;
    s->state = LUME_OTAFW_ST_IDLE;
    s->expected_size = 0;
    s->written = 0;
    memset(&s->running, 0, sizeof(s->running));
    memset(&s->target, 0, sizeof(s->target));
    memset(s->expected_sha256, 0, sizeof(s->expected_sha256));
}

void lume_ota_fw_init(lume_ota_fw_t *s, const lume_ota_fw_ops_t *ops)
{
    if (s == NULL) {
        return;
    }
    memset(s, 0, sizeof(*s));
    if (ops != NULL) {
        s->ops = *ops;
    }
    s->state = LUME_OTAFW_ST_IDLE;
}

bool lume_ota_fw_slot_allowed(const lume_otafw_slot_t *running,
                              const lume_otafw_slot_t *target)
{
    if (running == NULL || target == NULL) {
        return false;
    }
    /* Target MUST be an OTA slot (ota_0 or ota_1), NEVER factory or invalid. */
    if (target->kind != LUME_OTAFW_SLOT_OTA_0 &&
        target->kind != LUME_OTAFW_SLOT_OTA_1) {
        return false;
    }
    /* Target MUST differ from running slot in both kind and flash offset. */
    if (target->kind == running->kind || target->offset == running->offset) {
        return false;
    }
    if (running->kind != LUME_OTAFW_SLOT_FACTORY &&
        running->kind != LUME_OTAFW_SLOT_OTA_0 &&
        running->kind != LUME_OTAFW_SLOT_OTA_1) {
        return false;
    }
    const char *want = target->kind == LUME_OTAFW_SLOT_OTA_0 ? "ota_0" : "ota_1";
    if (strncmp(target->label, want, sizeof(target->label)) != 0 ||
        target->offset < 0x10000u || target->size < LUME_OTAFW_MIN_SIZE ||
        target->offset > UINT32_MAX - target->size) {
        return false;
    }
    if (running->size == 0 || running->offset > UINT32_MAX - running->size ||
        (target->offset < running->offset + running->size &&
         running->offset < target->offset + target->size)) {
        return false;
    }
    return true;
}

int lume_ota_fw_info(const lume_ota_fw_t *s, bool authed,
                     lume_otafw_info_t *out, const char **err_reason)
{
    if (!authed) {
        set_reason(err_reason, "ota-auth");
        return -1;
    }
    if (s == NULL || out == NULL ||
        s->ops.get_running_slot == NULL ||
        s->ops.get_next_update_slot == NULL) {
        set_reason(err_reason, "ota-slot");
        return -2;
    }
    memset(out, 0, sizeof(*out));
    if (!s->ops.get_running_slot(&out->running, s->ops.user) ||
        !s->ops.get_next_update_slot(&out->target, s->ops.user)) {
        set_reason(err_reason, "ota-slot");
        return -3;
    }
    if (!lume_ota_fw_slot_allowed(&out->running, &out->target)) {
        set_reason(err_reason, "ota-slot");
        return -4;
    }
    out->pending_verify = s->ops.is_pending_verify != NULL
                          ? s->ops.is_pending_verify(s->ops.user)
                          : false;
    return 0;
}

int lume_ota_fw_begin(lume_ota_fw_t *s, bool authed, uint32_t image_size,
                      const char *sha256_hex, const char **err_reason)
{
    if (!authed) {
        set_reason(err_reason, "ota-auth");
        return -1;
    }
    if (s == NULL || s->state != LUME_OTAFW_ST_IDLE) {
        set_reason(err_reason, "ota-busy");
        return -2;
    }
    if (image_size < LUME_OTAFW_MIN_SIZE) {
        set_reason(err_reason, "ota-size");
        return -3;
    }
    char canon_sha[LUME_OTAFW_SHA256_STR_MAX];
    if (!normalize_sha256_hex(sha256_hex, canon_sha)) {
        set_reason(err_reason, "ota-sha");
        return -4;
    }
    if (s->ops.get_running_slot == NULL ||
        s->ops.get_next_update_slot == NULL ||
        s->ops.ota_begin == NULL ||
        s->ops.ota_write == NULL ||
        s->ops.ota_end == NULL ||
        s->ops.set_boot_slot == NULL ||
        s->ops.sha256_start == NULL ||
        s->ops.sha256_update == NULL ||
        s->ops.sha256_finish == NULL) {
        set_reason(err_reason, "ota-slot");
        return -5;
    }

    lume_otafw_slot_t running;
    lume_otafw_slot_t target;
    memset(&running, 0, sizeof(running));
    memset(&target, 0, sizeof(target));
    if (!s->ops.get_running_slot(&running, s->ops.user) ||
        !s->ops.get_next_update_slot(&target, s->ops.user) ||
        !lume_ota_fw_slot_allowed(&running, &target)) {
        set_reason(err_reason, "ota-slot");
        return -6;
    }
    if (image_size > target.size) {
        set_reason(err_reason, "ota-space");
        return -7;
    }

    /* Park rendering before touching flash to prevent QSPI bus contention. */
    if (s->ops.pause_rendering != NULL) {
        s->ops.pause_rendering(s->ops.user);
        s->render_paused = true;
    }

    if (s->ops.sha256_start(s->ops.user) != 0) {
        abort_internal(s);
        set_reason(err_reason, "ota-begin");
        return -8;
    }
    if (s->ops.ota_begin(&target, image_size, s->ops.user) != 0) {
        abort_internal(s);
        set_reason(err_reason, "ota-begin");
        return -9;
    }

    s->ota_open = true;
    s->running = running;
    s->target = target;
    s->expected_size = image_size;
    s->written = 0;
    memcpy(s->expected_sha256, canon_sha, sizeof(s->expected_sha256));
    s->state = LUME_OTAFW_ST_RECEIVING;
    return 0;
}

int lume_ota_fw_data(lume_ota_fw_t *s, bool authed, uint32_t offset,
                     const uint8_t *data, size_t len, const char **err_reason)
{
    if (!authed) {
        set_reason(err_reason, "ota-auth");
        return -1;
    }
    if (s == NULL || s->state != LUME_OTAFW_ST_RECEIVING) {
        set_reason(err_reason, "ota-state");
        return -2;
    }
    if (data == NULL || len == 0 || len > LUME_OTAFW_MAX_CHUNK) {
        set_reason(err_reason, "ota-chunk");
        return -3;
    }
    if (offset != s->written) {
        set_reason(err_reason, "ota-offset");
        return -4;
    }
    if (s->written > s->expected_size ||
        len > (size_t)(s->expected_size - s->written)) {
        set_reason(err_reason, "ota-overflow");
        return -5;
    }
    /* Reject non-ESP32 firmware files on the very first byte before writing. */
    if (offset == 0 && data[0] != LUME_OTAFW_ESP_MAGIC) {
        abort_internal(s);
        set_reason(err_reason, "ota-magic");
        return -6;
    }

    if (s->ops.ota_write(data, len, s->ops.user) != 0 ||
        s->ops.sha256_update(data, len, s->ops.user) != 0) {
        abort_internal(s);
        set_reason(err_reason, "ota-write");
        return -7;
    }
    s->written += (uint32_t)len;
    return 0;
}

int lume_ota_fw_end(lume_ota_fw_t *s, bool authed, const char *sha256_hex,
                    const char **err_reason)
{
    if (!authed) {
        set_reason(err_reason, "ota-auth");
        return -1;
    }
    if (s == NULL || s->state != LUME_OTAFW_ST_RECEIVING) {
        set_reason(err_reason, "ota-state");
        return -2;
    }
    if (s->written != s->expected_size) {
        abort_internal(s);
        set_reason(err_reason, "ota-incomplete");
        return -3;
    }

    char end_sha[LUME_OTAFW_SHA256_STR_MAX];
    if (!normalize_sha256_hex(sha256_hex, end_sha) ||
        !lume_ota_hex_equal(s->expected_sha256, end_sha, LUME_OTAFW_SHA256_HEX_LEN)) {
        abort_internal(s);
        set_reason(err_reason, "ota-sha");
        return -4;
    }

    uint8_t digest[LUME_OTAFW_SHA256_BIN_LEN];
    if (s->ops.sha256_finish(digest, s->ops.user) != 0) {
        abort_internal(s);
        set_reason(err_reason, "ota-sha");
        return -5;
    }
    char got_sha[LUME_OTAFW_SHA256_STR_MAX];
    lume_ota_hex_encode(digest, sizeof(digest), got_sha);
    if (!lume_ota_hex_equal(s->expected_sha256, got_sha, LUME_OTAFW_SHA256_HEX_LEN)) {
        abort_internal(s);
        set_reason(err_reason, "ota-sha");
        return -6;
    }

    /* Defense-in-depth slot re-verification before committing image. */
    if (!lume_ota_fw_slot_allowed(&s->running, &s->target)) {
        abort_internal(s);
        set_reason(err_reason, "ota-slot");
        return -7;
    }

    /* ota_end consumes the handle regardless of outcome. */
    s->ota_open = false;
    if (s->ops.ota_end(s->ops.user) != 0) {
        abort_internal(s);
        set_reason(err_reason, "ota-verify");
        return -8;
    }

    if (s->ops.set_boot_slot(&s->target, s->ops.user) != 0) {
        abort_internal(s);
        set_reason(err_reason, "ota-boot");
        return -9;
    }

    /* Leave rendering paused; caller flushes ACK and reboots the SoC. */
    s->state = LUME_OTAFW_ST_REBOOTING;
    return 0;
}

int lume_ota_fw_abort(lume_ota_fw_t *s)
{
    if (s == NULL) {
        return -1;
    }
    abort_internal(s);
    return 0;
}

lume_otafw_boot_result_t lume_ota_fw_boot_check(const lume_ota_fw_ops_t *ops,
                                                bool health_ok)
{
    if (ops == NULL || ops->get_running_slot == NULL ||
        ops->is_pending_verify == NULL) {
        return LUME_OTAFW_BOOT_ERR;
    }
    lume_otafw_slot_t running;
    memset(&running, 0, sizeof(running));
    if (!ops->get_running_slot(&running, ops->user)) {
        return LUME_OTAFW_BOOT_ERR;
    }
    /* Factory slot never participates in pending-verify rollback. */
    if (running.kind != LUME_OTAFW_SLOT_OTA_0 &&
        running.kind != LUME_OTAFW_SLOT_OTA_1) {
        return LUME_OTAFW_BOOT_NOT_PENDING;
    }
    if (!ops->is_pending_verify(ops->user)) {
        return LUME_OTAFW_BOOT_NOT_PENDING;
    }
    if (health_ok) {
        if (ops->mark_app_valid == NULL || ops->mark_app_valid(ops->user) != 0) {
            return LUME_OTAFW_BOOT_ERR;
        }
        return LUME_OTAFW_BOOT_CONFIRMED;
    }
    if (ops->mark_app_invalid_and_rollback == NULL) {
        return LUME_OTAFW_BOOT_ERR;
    }
    if (ops->mark_app_invalid_and_rollback(ops->user) != 0) {
        return LUME_OTAFW_BOOT_ERR;
    }
    return LUME_OTAFW_BOOT_ROLLED_BACK;
}
