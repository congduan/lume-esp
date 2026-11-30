/**
 * lume_frame (r26): portable implementation of the shared push-channel wire
 * protocol. See include/lume_frame.h for the format. NO RTOS / ESP includes:
 * this file is compiled verbatim on the host by tests/ota_protocol.c.
 *
 * The streaming state machine is a faithful reentrant port of the original
 * M1 USB parser (firmware/components/lume-hotreload/lume_hotreload.c, before
 * r26): same states, same rolling "LUME" resync window, same reject reasons
 * and lengths, same OOM-discard path. Extracting it is what guarantees the
 * USB and WiFi-OTA channels use LITERALLY the same frame protocol.
 */
#include "lume_frame.h"
#include <stdio.h>
#include <string.h>

/* ------------------------------------------------------------------ */
/* CRC-32                                                              */
/* ------------------------------------------------------------------ */
uint32_t lume_frame_crc32(const uint8_t *data, size_t len)
{
    uint32_t crc = 0xffffffffu;
    for (size_t i = 0; i < len; i++) {
        crc ^= data[i];
        for (int k = 0; k < 8; k++) {
            crc = (crc >> 1) ^ ((crc & 1u) ? 0xedb88320u : 0u);
        }
    }
    return crc ^ 0xffffffffu;
}

static void store_le32(uint8_t *p, uint32_t v)
{
    p[0] = (uint8_t)(v & 0xffu);
    p[1] = (uint8_t)((v >> 8) & 0xffu);
    p[2] = (uint8_t)((v >> 16) & 0xffu);
    p[3] = (uint8_t)((v >> 24) & 0xffu);
}

static uint32_t load_le32(const uint8_t *p)
{
    return (uint32_t)p[0] | ((uint32_t)p[1] << 8) |
           ((uint32_t)p[2] << 16) | ((uint32_t)p[3] << 24);
}

static size_t encode_magic(uint8_t *out, size_t out_cap, const char *magic,
                           const uint8_t *payload, size_t len)
{
    if (out == NULL || magic == NULL || (payload == NULL && len > 0) ||
        len == 0 || len > LUME_FRAME_MAX_PAYLOAD ||
        out_cap < LUME_FRAME_HDR_LEN + len) {
        return 0;
    }
    memcpy(out, magic, LUME_FRAME_MAGIC_LEN);
    store_le32(out + LUME_FRAME_MAGIC_LEN, (uint32_t)len);
    store_le32(out + LUME_FRAME_MAGIC_LEN + LUME_FRAME_LEN_LEN,
               lume_frame_crc32(payload, len));
    if (len > 0) {
        memcpy(out + LUME_FRAME_HDR_LEN, payload, len);
    }
    return LUME_FRAME_HDR_LEN + len;
}

size_t lume_frame_encode(uint8_t *out, size_t out_cap,
                         const uint8_t *payload, size_t len)
{
    return encode_magic(out, out_cap, LUME_FRAME_MAGIC, payload, len);
}

size_t lume_frame_encode_cmd(uint8_t *out, size_t out_cap,
                             const uint8_t *payload, size_t len)
{
    return encode_magic(out, out_cap, LUME_FRAME_CMD_MAGIC, payload, len);
}

size_t lume_frame_encode_bytecode(uint8_t *out, size_t out_cap,
                                  const uint8_t *payload, size_t len)
{
    return encode_magic(out, out_cap, LUME_FRAME_BYTECODE_MAGIC, payload, len);
}

size_t lume_frame_encode_repl(uint8_t *out, size_t out_cap,
                              const uint8_t *payload, size_t len)
{
    return encode_magic(out, out_cap, LUME_FRAME_REPL_MAGIC, payload, len);
}

/* ------------------------------------------------------------------ */
/* Streaming frame parser (reentrant)                                  */
/* ------------------------------------------------------------------ */
static void sync_push(lume_frame_parser_t *p, uint8_t b)
{
    p->sync[0] = p->sync[1];
    p->sync[1] = p->sync[2];
    p->sync[2] = p->sync[3];
    p->sync[3] = b;
    if (p->sync_n < LUME_FRAME_MAGIC_LEN) {
        p->sync_n++;
    }
}

/* 0 = no magic, 1 = "LUME" (JS source), 2 = "LUMC" (command text),
 * 3 = "LUMB" (bytecode), 4 = "LUMR" (REPL expression). */
static int sync_magic_kind(const lume_frame_parser_t *p)
{
    if (p->sync_n != LUME_FRAME_MAGIC_LEN) {
        return 0;
    }
    if (memcmp(p->sync, LUME_FRAME_MAGIC, LUME_FRAME_MAGIC_LEN) == 0) {
        return 1;
    }
    if (memcmp(p->sync, LUME_FRAME_CMD_MAGIC, LUME_FRAME_MAGIC_LEN) == 0) {
        return 2;
    }
    if (memcmp(p->sync, LUME_FRAME_BYTECODE_MAGIC, LUME_FRAME_MAGIC_LEN) == 0) {
        return 3;
    }
    if (memcmp(p->sync, LUME_FRAME_REPL_MAGIC, LUME_FRAME_MAGIC_LEN) == 0) {
        return 4;
    }
    return 0;
}

static uint8_t magic_kind_to_frame_kind(int kind)
{
    /* kind 1 -> source, 2 -> cmd, 3 -> bytecode, 4 -> repl. */
    return kind == 2 ? LUME_FRAME_KIND_CMD
         : kind == 3 ? LUME_FRAME_KIND_BYTECODE
         : kind == 4 ? LUME_FRAME_KIND_REPL
                     : LUME_FRAME_KIND_SOURCE;
}

static void emit(lume_frame_parser_t *p, lume_frame_ev_t ev,
                 const uint8_t *payload, size_t len, const char *reason)
{
    if (p->on_event != NULL) {
        p->on_event(ev, payload, len, reason, p->user);
    }
}

static void enter_magic(lume_frame_parser_t *p)
{
    p->state = LUME_FRAME_ST_MAGIC;   /* next frame starts aligned */
    p->magic_n = 0;
}

static void enter_hdr(lume_frame_parser_t *p)
{
    p->state = LUME_FRAME_ST_HDR;
    p->hdr_n = 0;
}

static void enter_resync(lume_frame_parser_t *p)
{
    /* The rolling window already holds the trailing bytes; a magic ending
     * exactly at the error boundary must not be lost, so test it BEFORE the
     * first new byte arrives. No errors are emitted while re-syncing. */
    int kind = sync_magic_kind(p);
    if (kind != 0) {
        p->kind = magic_kind_to_frame_kind(kind);
        enter_hdr(p);
        return;
    }
    p->state = LUME_FRAME_ST_RESYNC;
}

static void release_payload(lume_frame_parser_t *p)
{
    if (p->payload != NULL && p->free_fn != NULL) {
        p->free_fn(p->payload);
    }
    p->payload = NULL;
    p->payload_len = 0;
    p->payload_n = 0;
}

static void reject(lume_frame_parser_t *p, const char *reason, size_t len)
{
    emit(p, LUME_FRAME_EV_ERR, NULL, len, reason);
}

void lume_frame_parser_init(lume_frame_parser_t *p,
                            lume_frame_alloc_fn alloc, lume_frame_free_fn free_fn,
                            lume_frame_event_fn on_event, void *user)
{
    memset(p, 0, sizeof(*p));
    p->state = LUME_FRAME_ST_MAGIC;
    p->alloc = alloc;
    p->free_fn = free_fn;
    p->on_event = on_event;
    p->user = user;
}

void lume_frame_parser_feed(lume_frame_parser_t *p, uint8_t b)
{
    sync_push(p, b);               /* always maintain the rolling window */

    switch (p->state) {
    case LUME_FRAME_ST_MAGIC:
        p->magic[p->magic_n++] = b;
        if (p->magic_n == LUME_FRAME_MAGIC_LEN) {
            p->magic_n = 0;
            if (memcmp(p->magic, LUME_FRAME_CTRL_PAUSE, LUME_FRAME_MAGIC_LEN) == 0) {
                emit(p, LUME_FRAME_EV_PAUSE, NULL, 0, NULL);
                enter_magic(p);
            } else if (memcmp(p->magic, LUME_FRAME_CTRL_RESUME, LUME_FRAME_MAGIC_LEN) == 0) {
                emit(p, LUME_FRAME_EV_RESUME, NULL, 0, NULL);
                enter_magic(p);
            } else if (memcmp(p->magic, LUME_FRAME_CTRL_BACK, LUME_FRAME_MAGIC_LEN) == 0) {
                emit(p, LUME_FRAME_EV_BACK, NULL, 0, NULL);
                enter_magic(p);
            } else if (memcmp(p->magic, LUME_FRAME_MAGIC, LUME_FRAME_MAGIC_LEN) == 0) {
                p->kind = LUME_FRAME_KIND_SOURCE;
                enter_hdr(p);
            } else if (memcmp(p->magic, LUME_FRAME_CMD_MAGIC, LUME_FRAME_MAGIC_LEN) == 0) {
                p->kind = LUME_FRAME_KIND_CMD;
                enter_hdr(p);
            } else if (memcmp(p->magic, LUME_FRAME_BYTECODE_MAGIC, LUME_FRAME_MAGIC_LEN) == 0) {
                p->kind = LUME_FRAME_KIND_BYTECODE;
                enter_hdr(p);
            } else if (memcmp(p->magic, LUME_FRAME_REPL_MAGIC, LUME_FRAME_MAGIC_LEN) == 0) {
                p->kind = LUME_FRAME_KIND_REPL;
                enter_hdr(p);
            } else {
                /* Four consumed bytes carried no usable magic (r258: account
                 * for them so the RX task can log how much stream was lost). */
                p->dropped_bytes += LUME_FRAME_MAGIC_LEN;
                reject(p, "bad-magic", 0);
                enter_resync(p);
            }
        }
        break;

    case LUME_FRAME_ST_RESYNC: {
        int kind = sync_magic_kind(p);
        if (kind != 0) {
            p->kind = magic_kind_to_frame_kind(kind);
            enter_hdr(p);          /* the 4 magic bytes were just consumed */
        } else {
            /* One more byte skipped while sliding the window forward. */
            p->dropped_bytes++;
        }
        break;
    }

    case LUME_FRAME_ST_HDR:
        p->hdr[p->hdr_n++] = b;
        if (p->hdr_n == LUME_FRAME_LEN_LEN + LUME_FRAME_CRC_LEN) {
            p->hdr_n = 0;
            uint32_t total_len = load_le32(p->hdr);
            p->want_crc = load_le32(p->hdr + LUME_FRAME_LEN_LEN);

            if (total_len == 0) {
                p->dropped_bytes += LUME_FRAME_HDR_LEN;
                reject(p, "empty", 0);
                enter_resync(p);
            } else if (total_len > LUME_FRAME_MAX_PAYLOAD) {
                p->dropped_bytes += LUME_FRAME_HDR_LEN;
                reject(p, "too-large", total_len);
                enter_resync(p);
            } else {
                p->payload = p->alloc != NULL ? p->alloc(total_len) : NULL;
                p->payload_len = total_len;
                p->payload_n = 0;
                if (p->payload == NULL) {
                    /* oom: still consume exactly total_len bytes to stay
                     * aligned; NULL payload == discard mode. */
                    p->dropped_bytes += total_len;
                    reject(p, "oom", total_len);
                }
                p->state = LUME_FRAME_ST_BODY;
            }
        }
        break;

    case LUME_FRAME_ST_BODY:
        if (p->payload != NULL) {
            p->payload[p->payload_n] = b;
        }
        p->payload_n++;
        if (p->payload_n == p->payload_len) {
            if (p->payload == NULL) {
                enter_magic(p);     /* oom discard: error already reported */
                break;
            }
            uint32_t got = lume_frame_crc32(p->payload, p->payload_len);
            if (got != p->want_crc) {
                /* The whole staged frame is untrustworthy; the sliding window
                 * now hunts for the next magic. Count those bytes (r258). */
                p->dropped_bytes += p->payload_len;
                reject(p, "bad-crc", p->payload_len);
                release_payload(p);
                enter_resync(p);
            } else {
                /* Valid frame. The sink's DATA/CMD/BYTECODE handler copies the
                 * payload into its own storage; it is valid ONLY during the call. */
                lume_frame_ev_t ev = LUME_FRAME_EV_DATA;
                if (p->kind == LUME_FRAME_KIND_CMD) {
                    ev = LUME_FRAME_EV_CMD;
                } else if (p->kind == LUME_FRAME_KIND_BYTECODE) {
                    ev = LUME_FRAME_EV_BYTECODE;
                } else if (p->kind == LUME_FRAME_KIND_REPL) {
                    ev = LUME_FRAME_EV_REPL;
                }
                emit(p, ev, p->payload, p->payload_len, NULL);
                release_payload(p);
                enter_magic(p);
            }
        }
        break;
    }
}

size_t lume_frame_parser_take_dropped(lume_frame_parser_t *p)
{
    size_t n = p->dropped_bytes;
    p->dropped_bytes = 0;
    return n;
}

void lume_frame_parser_abort_frame(lume_frame_parser_t *p)
{
    /* Bytes already consumed from a stalled frame are unrecoverable. Count
     * header/body/magic fragments, free staging, then resume the SAME rolling
     * window: a magic ending at (or just before) the abort boundary must not
     * be thrown away when the USB RX idle timeout fires. */
    p->dropped_bytes += (size_t)p->magic_n + (size_t)p->hdr_n + p->payload_n;
    release_payload(p);
    enter_resync(p);
}

/* ------------------------------------------------------------------ */
/* §2 WiFi-OTA channel helpers                                         */
/* ------------------------------------------------------------------ */
void lume_ota_hex_encode(const uint8_t *in, size_t n, char *out)
{
    static const char hx[] = "0123456789abcdef";
    for (size_t i = 0; i < n; i++) {
        out[2 * i]     = hx[in[i] >> 4];
        out[2 * i + 1] = hx[in[i] & 0x0f];
    }
    out[2 * n] = '\0';
}

static int hex_nibble(char c)
{
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}

bool lume_ota_hex_valid(const char *s, size_t nhex)
{
    if (s == NULL) return false;
    for (size_t i = 0; i < nhex; i++) {
        if (hex_nibble(s[i]) < 0) return false;
    }
    return true;
}

bool lume_ota_hex_decode(const char *in, size_t nhex, uint8_t *out)
{
    if (in == NULL || out == NULL || (nhex & 1u) != 0) return false;
    for (size_t i = 0; i < nhex / 2; i++) {
        int hi = hex_nibble(in[2 * i]);
        int lo = hex_nibble(in[2 * i + 1]);
        if (hi < 0 || lo < 0) return false;
        out[i] = (uint8_t)((hi << 4) | lo);
    }
    return true;
}

int lume_ota_challenge_line(char *buf, size_t cap, const char *challenge_hex)
{
    if (buf == NULL || challenge_hex == NULL ||
        !lume_ota_hex_valid(challenge_hex, LUME_OTA_CHALLENGE_HEX_LEN)) {
        return -1;
    }
    const char *pfx = LUME_OTA_CHALLENGE_PREFIX;
    int n = snprintf(buf, cap, "%s%s\n", pfx, challenge_hex);
    if (n < 0 || (size_t)n >= cap) return -1;
    return n;
}

bool lume_ota_auth_parse(const char *line, size_t len, char *out, size_t cap)
{
    const char *prefix = LUME_OTA_AUTH_PREFIX;
    const size_t plen = 5;   /* strlen("AUTH ") */
    if (line == NULL || out == NULL || cap == 0) {
        return false;
    }
    while (len > 0 && (line[len - 1] == '\n' || line[len - 1] == '\r')) {
        len--;
    }
    if (len <= plen || memcmp(line, prefix, plen) != 0) {
        return false;
    }
    size_t tlen = len - plen;
    if (tlen == 0 || tlen >= cap) {
        return false;
    }
    for (size_t i = 0; i < tlen; i++) {
        unsigned char c = (unsigned char)line[plen + i];
        if (c < 0x21 || c > 0x7e) {   /* printable, no space / control / NUL */
            return false;
        }
    }
    memcpy(out, line + plen, tlen);
    out[tlen] = '\0';
    return true;
}

/* Bounded strlen (portable: strnlen needs a feature macro under strict C11). */
static size_t bounded_strlen(const char *s, size_t max)
{
    size_t n = 0;
    while (n < max && s[n] != '\0') {
        n++;
    }
    return n;
}

bool lume_ota_hex_equal(const char *a, const char *b, size_t nhex)
{
    if (a == NULL || b == NULL || nhex == 0) return false;
    /* Bounded length check leaks only the (wire-fixed) length, never content. */
    if (bounded_strlen(a, nhex + 1) != nhex ||
        bounded_strlen(b, nhex + 1) != nhex) {
        return false;
    }
    unsigned diff = 0;
    for (size_t i = 0; i < nhex; i++) {
        diff |= (unsigned char)a[i] ^ (unsigned char)b[i];
    }
    return diff == 0;
}

bool lume_ota_token_equal(const char *a, const char *b)
{
    return lume_ota_hex_equal(a, b, LUME_OTA_TOKEN_HEX_LEN);
}

int lume_ota_mac_verify(lume_ota_hmac_fn hmac,
                        const uint8_t *key, size_t key_len,
                        const char *challenge_hex, const char *mac_hex)
{
    if (hmac == NULL || key == NULL || key_len == 0 ||
        challenge_hex == NULL || mac_hex == NULL) {
        return -1;
    }
    if (!lume_ota_hex_valid(challenge_hex, LUME_OTA_CHALLENGE_HEX_LEN) ||
        !lume_ota_hex_valid(mac_hex, LUME_OTA_MAC_HEX_LEN)) {
        return -2;
    }
    uint8_t digest[32];
    /* The message is the ASCII bytes of the challenge hex string. Both sides
     * (firmware mbedtls and CLI node:crypto) sign exactly these 32 bytes. */
    if (hmac(key, key_len, (const uint8_t *)challenge_hex,
             LUME_OTA_CHALLENGE_HEX_LEN, digest) != 0) {
        return -3;
    }
    char want[LUME_OTA_MAC_STR_MAX];
    lume_ota_hex_encode(digest, sizeof(digest), want);
    return lume_ota_hex_equal(want, mac_hex, LUME_OTA_MAC_HEX_LEN) ? 0 : -4;
}

int lume_ota_reply(char *buf, size_t cap, bool ok, size_t len,
                   const char *reason)
{
    if (buf == NULL || cap == 0) {
        return -1;
    }
    int n;
    if (ok) {
        n = snprintf(buf, cap, "RELOAD OK %u\n", (unsigned)len);
    } else {
        n = snprintf(buf, cap, "RELOAD ERR %s\n",
                     reason != NULL ? reason : "unknown");
    }
    if (n < 0 || (size_t)n >= cap) {
        return -1;   /* refuse to emit a truncated line */
    }
    return n;
}

bool lume_ota_can_serve(bool wifi_has_ip, bool token_ready)
{
    return wifi_has_ip && token_ready;
}

/* ---- §3 REPL output bound (r115) ---- */
size_t lume_repl_clamp(const char *text, size_t len, char *out, size_t cap,
                       bool *truncated)
{
    if (truncated != NULL) {
        *truncated = false;
    }
    if (text == NULL || out == NULL) {
        return 0;
    }
    size_t n = len < cap ? len : cap;
    if (n > 0) {
        memcpy(out, text, n);
    }
    out[n] = '\0';
    if (len > cap && truncated != NULL) {
        *truncated = true;
    }
    return n;
}
