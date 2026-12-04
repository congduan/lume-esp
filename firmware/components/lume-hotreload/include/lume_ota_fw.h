#pragma once
/* ------------------------------------------------------------------------
 * lume_ota_fw (r301): portable dual-slot firmware OTA state machine.
 *
 * Pure C11 (no RTOS / ESP-IDF / mbedTLS includes) so the exact same state
 * machine and anti-bricking checks run in firmware (lume_hotreload.c) and
 * on the host (tests/ota_fw.c).
 *
 * Anti-bricking invariants enforced here:
 *   1. Authentication gate: every OTA-FW operation requires an authenticated
 *      session (HMAC-SHA256 challenge-response on the WiFi OTA port).
 *   2. Factory slot protection: target MUST be OTA_0 or OTA_1 and MUST NOT
 *      equal the currently running slot (kind or flash offset). The factory
 *      partition is never erased or written over OTA.
 *   3. Image budget & magic checks: size must be in [MIN_SIZE, target.size],
 *      writes must be strictly sequential without overflow, and byte 0 of
 *      offset 0 must match the ESP32 image magic (0xE9).
 *   4. Double SHA-256 verification: BEGIN declares expected SHA-256, every
 *      written byte is hashed incrementally, and END must provide the exact
 *      same SHA-256 AND match the computed streaming digest before
 *      ota_end() / set_boot_slot() can run.
 *   5. Render-pipeline pause/resume: BEGIN parks rendering (PAUS semantics)
 *      to avoid QSPI bus contention during flash writes; any abort or
 *      disconnect resumes rendering cleanly.
 *   6. Boot rollback confirmation: lume_ota_fw_boot_check() confirms a
 *      PENDING_VERIFY image once board/engine/hotreload init succeeds, or
 *      triggers rollback to the previous valid/factory slot on init failure.
 * ------------------------------------------------------------------------ */
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define LUME_OTAFW_SHA256_BIN_LEN   32u
#define LUME_OTAFW_SHA256_HEX_LEN   64u
#define LUME_OTAFW_SHA256_STR_MAX   (LUME_OTAFW_SHA256_HEX_LEN + 1u)
#define LUME_OTAFW_MIN_SIZE         288u
#define LUME_OTAFW_DEFAULT_CHUNK    4096u
#define LUME_OTAFW_MAX_CHUNK        16384u
#define LUME_OTAFW_ESP_MAGIC        0xE9u

typedef enum {
    LUME_OTAFW_SLOT_INVALID = 0,
    LUME_OTAFW_SLOT_FACTORY = 1,
    LUME_OTAFW_SLOT_OTA_0   = 2,
    LUME_OTAFW_SLOT_OTA_1   = 3,
} lume_otafw_slot_kind_t;

typedef struct {
    lume_otafw_slot_kind_t kind;
    char                   label[17];
    uint32_t               offset;
    uint32_t               size;
} lume_otafw_slot_t;

typedef enum {
    LUME_OTAFW_ST_IDLE = 0,
    LUME_OTAFW_ST_RECEIVING,
    LUME_OTAFW_ST_REBOOTING,
} lume_otafw_state_t;

typedef struct {
    lume_otafw_slot_t running;
    lume_otafw_slot_t target;
    bool              pending_verify;
} lume_otafw_info_t;

typedef enum {
    LUME_OTAFW_BOOT_NOT_PENDING = 0,
    LUME_OTAFW_BOOT_CONFIRMED   = 1,
    LUME_OTAFW_BOOT_ROLLED_BACK = 2,
    LUME_OTAFW_BOOT_ERR         = -1,
} lume_otafw_boot_result_t;

typedef struct {
    bool (*get_running_slot)(lume_otafw_slot_t *out, void *user);
    bool (*get_next_update_slot)(lume_otafw_slot_t *out, void *user);
    bool (*is_pending_verify)(void *user);

    int  (*ota_begin)(const lume_otafw_slot_t *target, uint32_t image_size, void *user);
    int  (*ota_write)(const uint8_t *data, size_t len, void *user);
    int  (*ota_end)(void *user);
    void (*ota_abort)(void *user);
    int  (*set_boot_slot)(const lume_otafw_slot_t *target, void *user);

    int  (*mark_app_valid)(void *user);
    int  (*mark_app_invalid_and_rollback)(void *user);

    int  (*sha256_start)(void *user);
    int  (*sha256_update)(const uint8_t *data, size_t len, void *user);
    int  (*sha256_finish)(uint8_t digest[LUME_OTAFW_SHA256_BIN_LEN], void *user);

    void (*pause_rendering)(void *user);
    void (*resume_rendering)(void *user);

    void *user;
} lume_ota_fw_ops_t;

typedef struct {
    lume_otafw_state_t state;
    lume_ota_fw_ops_t  ops;
    lume_otafw_slot_t  running;
    lume_otafw_slot_t  target;
    uint32_t           expected_size;
    uint32_t           written;
    char               expected_sha256[LUME_OTAFW_SHA256_STR_MAX];
    bool               render_paused;
    bool               ota_open;
} lume_ota_fw_t;

/* Initialize state machine to IDLE with injected platform operations. */
void lume_ota_fw_init(lume_ota_fw_t *s, const lume_ota_fw_ops_t *ops);

/* Return true iff `target` is a safe OTA target slot for `running`
 * (OTA_0 or OTA_1, never FACTORY, distinct kind and flash offset). */
bool lume_ota_fw_slot_allowed(const lume_otafw_slot_t *running,
                              const lume_otafw_slot_t *target);

/* Query current running slot, next OTA target slot, and rollback state.
 * Returns 0 on success or negative error code (sets *err_reason). */
int lume_ota_fw_info(const lume_ota_fw_t *s, bool authed,
                     lume_otafw_info_t *out, const char **err_reason);

/* Start a firmware OTA transfer into the inactive OTA slot.
 * Pauses rendering before opening the OTA handle. Returns 0 on success. */
int lume_ota_fw_begin(lume_ota_fw_t *s, bool authed, uint32_t image_size,
                      const char *sha256_hex, const char **err_reason);

/* Write one sequential firmware chunk at `offset`. Returns 0 on success. */
int lume_ota_fw_data(lume_ota_fw_t *s, bool authed, uint32_t offset,
                     const uint8_t *data, size_t len, const char **err_reason);

/* Verify complete length + double SHA-256 + image integrity, then switch
 * boot partition. On success state becomes REBOOTING; caller sends ACK
 * before restarting the SoC. Returns 0 on success. */
int lume_ota_fw_end(lume_ota_fw_t *s, bool authed, const char *sha256_hex,
                    const char **err_reason);

/* Idempotent abort: cancels any in-progress OTA handle, resets state to
 * IDLE, and resumes rendering if it was paused by BEGIN. Returns 0. */
int lume_ota_fw_abort(lume_ota_fw_t *s);

/* First-boot self-check for CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE:
 *   - If running slot is not PENDING_VERIFY (or is FACTORY): returns NOT_PENDING.
 *   - If PENDING_VERIFY and health_ok: calls mark_app_valid(), returns CONFIRMED.
 *   - If PENDING_VERIFY and !health_ok: calls mark_app_invalid_and_rollback(),
 *     returns ROLLED_BACK. */
lume_otafw_boot_result_t lume_ota_fw_boot_check(const lume_ota_fw_ops_t *ops,
                                                bool health_ok);
