/* lume.crypto - native crypto primitives backed by ESP-IDF mbedTLS.
 *
 * Contract (mirrors lume.fft / lume.imgscale):
 *   - typed arrays are borrowed zero-copy via JS_GetTypedArrayBuffer; the
 *     ArrayBuffer value is held alive until the computation finishes, and no
 *     JS call happens while a backing-store pointer is in use;
 *   - subarray()/byteOffset views are honoured;
 *   - every function returns 0 on success and a negative code on failure:
 *       -1 bad argument type, -2 invalid key/iv/length, -3 internal failure,
 *       -4 algorithm unavailable in this build (compile-time disabled).
 *
 * CRC-32 is table-free (8 shifts/byte) and implemented here: mbedTLS 3.x
 * dropped mbedtls_crc32 and ESP-IDF's esp_crc32_le is a ROM wrapper that
 * cannot run in the host harness. It is not a cryptographic primitive.
 */

#include <stdint.h>
#include <stddef.h>
#include <string.h>
#include "quickjs.h"
#include "mbedtls/build_info.h"
#if defined(MBEDTLS_MD5_C)
#include "mbedtls/md5.h"
#endif
#if defined(MBEDTLS_SHA1_C)
#include "mbedtls/sha1.h"
#endif
#include "mbedtls/sha256.h"
#include "mbedtls/md.h"
#include "mbedtls/aes.h"

#define LUME_CRYPTO_MD5_SIZE 16
#define LUME_CRYPTO_SHA1_SIZE 20
#define LUME_CRYPTO_SHA256_SIZE 32
#define LUME_CRYPTO_AES_BLOCK 16
#define LUME_CRYPTO_OK 0
#define LUME_CRYPTO_ERR_TYPE (-1)
#define LUME_CRYPTO_ERR_LEN (-2)
#define LUME_CRYPTO_ERR_INTERNAL (-3)
#define LUME_CRYPTO_ERR_UNAVAILABLE (-4)

/* A borrowed typed-array view. `buffer` owns the backing store; `data` is
 * base + view offset and is valid only while `buffer` is alive. */
typedef struct {
    JSValue buffer;
    uint8_t *data;
    size_t length;
} bytes_view_t;

/* Borrow any typed array as raw bytes (element size irrelevant: subarrays and
 * multi-byte views are all exposed as their underlying byte range). */
static int bytes_view(JSContext *ctx, JSValueConst value, bytes_view_t *out)
{
    if (JS_GetTypedArrayType(value) < 0) return LUME_CRYPTO_ERR_TYPE;
    size_t offset, bytes, element;
    JSValue buffer = JS_GetTypedArrayBuffer(ctx, value, &offset, &bytes, &element);
    if (JS_IsException(buffer)) return LUME_CRYPTO_ERR_TYPE;
    size_t size;
    uint8_t *base = JS_GetArrayBuffer(ctx, &size, buffer);
    if (!base || offset > size || bytes > size - offset) {
        JS_FreeValue(ctx, buffer);
        return LUME_CRYPTO_ERR_TYPE;
    }
    out->buffer = buffer;
    out->data = base + offset;
    out->length = bytes;
    return LUME_CRYPTO_OK;
}

/* Borrow a Uint8Array output view; callers check the minimum byte length. */
static int uint8_view(JSContext *ctx, JSValueConst value, bytes_view_t *out)
{
    if (JS_GetTypedArrayType(value) != JS_TYPED_ARRAY_UINT8) return LUME_CRYPTO_ERR_TYPE;
    return bytes_view(ctx, value, out);
}

static int ranges_overlap(const bytes_view_t *a, const bytes_view_t *b)
{
    uintptr_t ab = (uintptr_t)a->data, ae = ab + a->length;
    uintptr_t bb = (uintptr_t)b->data, be = bb + b->length;
    return ab < be && bb < ae;
}

/* sha256(data, out): write a 32-byte digest into out. Returns 0/-1/-2. */
static JSValue crypto_sha256(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
    (void)this_val;
    bytes_view_t data, out;
    if (argc < 2) return JS_NewInt32(ctx, LUME_CRYPTO_ERR_TYPE);
    if (bytes_view(ctx, argv[0], &data)) return JS_NewInt32(ctx, LUME_CRYPTO_ERR_TYPE);
    int err = uint8_view(ctx, argv[1], &out);
    if (err) {
        JS_FreeValue(ctx, data.buffer);
        return JS_NewInt32(ctx, err);
    }
    if (out.length < LUME_CRYPTO_SHA256_SIZE) {
        JS_FreeValue(ctx, out.buffer);
        JS_FreeValue(ctx, data.buffer);
        return JS_NewInt32(ctx, LUME_CRYPTO_ERR_LEN);
    }
    uint8_t digest[LUME_CRYPTO_SHA256_SIZE];
    mbedtls_sha256(data.data, data.length, digest, 0);
    memcpy(out.data, digest, LUME_CRYPTO_SHA256_SIZE);
    JS_FreeValue(ctx, out.buffer);
    JS_FreeValue(ctx, data.buffer);
    return JS_NewInt32(ctx, LUME_CRYPTO_OK);
}

/* md5(data, out): write a 16-byte digest into out. Returns 0/-1/-2/-3/-4.
 * Standard digest via mbedTLS one-shot API (stack context, zero malloc). */
static JSValue crypto_md5(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
    (void)this_val;
#if defined(MBEDTLS_MD5_C)
    bytes_view_t data, out;
    if (argc < 2) return JS_NewInt32(ctx, LUME_CRYPTO_ERR_TYPE);
    if (bytes_view(ctx, argv[0], &data)) return JS_NewInt32(ctx, LUME_CRYPTO_ERR_TYPE);
    int err = uint8_view(ctx, argv[1], &out);
    if (err) {
        JS_FreeValue(ctx, data.buffer);
        return JS_NewInt32(ctx, err);
    }
    if (out.length < LUME_CRYPTO_MD5_SIZE) {
        JS_FreeValue(ctx, out.buffer);
        JS_FreeValue(ctx, data.buffer);
        return JS_NewInt32(ctx, LUME_CRYPTO_ERR_LEN);
    }
    uint8_t digest[LUME_CRYPTO_MD5_SIZE];
    int ret = mbedtls_md5(data.data, data.length, digest);
    if (ret == 0) memcpy(out.data, digest, LUME_CRYPTO_MD5_SIZE);
    JS_FreeValue(ctx, out.buffer);
    JS_FreeValue(ctx, data.buffer);
    return JS_NewInt32(ctx, ret == 0 ? LUME_CRYPTO_OK : LUME_CRYPTO_ERR_INTERNAL);
#else
    (void)argc;
    (void)argv;
    return JS_NewInt32(ctx, LUME_CRYPTO_ERR_UNAVAILABLE);
#endif
}

/* sha1(data, out): write a 20-byte digest into out. Returns 0/-1/-2/-3/-4.
 * Standard digest via mbedTLS one-shot API (stack context, zero malloc). */
static JSValue crypto_sha1(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
    (void)this_val;
#if defined(MBEDTLS_SHA1_C)
    bytes_view_t data, out;
    if (argc < 2) return JS_NewInt32(ctx, LUME_CRYPTO_ERR_TYPE);
    if (bytes_view(ctx, argv[0], &data)) return JS_NewInt32(ctx, LUME_CRYPTO_ERR_TYPE);
    int err = uint8_view(ctx, argv[1], &out);
    if (err) {
        JS_FreeValue(ctx, data.buffer);
        return JS_NewInt32(ctx, err);
    }
    if (out.length < LUME_CRYPTO_SHA1_SIZE) {
        JS_FreeValue(ctx, out.buffer);
        JS_FreeValue(ctx, data.buffer);
        return JS_NewInt32(ctx, LUME_CRYPTO_ERR_LEN);
    }
    uint8_t digest[LUME_CRYPTO_SHA1_SIZE];
    int ret = mbedtls_sha1(data.data, data.length, digest);
    if (ret == 0) memcpy(out.data, digest, LUME_CRYPTO_SHA1_SIZE);
    JS_FreeValue(ctx, out.buffer);
    JS_FreeValue(ctx, data.buffer);
    return JS_NewInt32(ctx, ret == 0 ? LUME_CRYPTO_OK : LUME_CRYPTO_ERR_INTERNAL);
#else
    (void)argc;
    (void)argv;
    return JS_NewInt32(ctx, LUME_CRYPTO_ERR_UNAVAILABLE);
#endif
}

/* hmacSha256(key, data, out): write a 32-byte MAC into out. Returns 0/-1/-2. */
static JSValue crypto_hmac_sha256(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
    (void)this_val;
    bytes_view_t key, data, out;
    if (argc < 3) return JS_NewInt32(ctx, LUME_CRYPTO_ERR_TYPE);
    if (bytes_view(ctx, argv[0], &key)) return JS_NewInt32(ctx, LUME_CRYPTO_ERR_TYPE);
    if (bytes_view(ctx, argv[1], &data)) {
        JS_FreeValue(ctx, key.buffer);
        return JS_NewInt32(ctx, LUME_CRYPTO_ERR_TYPE);
    }
    int err = uint8_view(ctx, argv[2], &out);
    if (err) {
        JS_FreeValue(ctx, data.buffer);
        JS_FreeValue(ctx, key.buffer);
        return JS_NewInt32(ctx, err);
    }
    if (out.length < LUME_CRYPTO_SHA256_SIZE) {
        JS_FreeValue(ctx, out.buffer);
        JS_FreeValue(ctx, data.buffer);
        JS_FreeValue(ctx, key.buffer);
        return JS_NewInt32(ctx, LUME_CRYPTO_ERR_LEN);
    }
    uint8_t digest[LUME_CRYPTO_SHA256_SIZE];
    const mbedtls_md_info_t *info = mbedtls_md_info_from_type(MBEDTLS_MD_SHA256);
    if (!info || mbedtls_md_hmac(info, key.data, key.length, data.data, data.length, digest) != 0) {
        JS_FreeValue(ctx, out.buffer);
        JS_FreeValue(ctx, data.buffer);
        JS_FreeValue(ctx, key.buffer);
        return JS_NewInt32(ctx, LUME_CRYPTO_ERR_INTERNAL);
    }
    memcpy(out.data, digest, LUME_CRYPTO_SHA256_SIZE);
    JS_FreeValue(ctx, out.buffer);
    JS_FreeValue(ctx, data.buffer);
    JS_FreeValue(ctx, key.buffer);
    return JS_NewInt32(ctx, LUME_CRYPTO_OK);
}

/* Reflected CRC-32 (poly 0xEDB88320), zlib-compatible seed semantics:
 * seed is the previous zlib.crc32() return value (0 for a fresh stream). */
static uint32_t crc32_update(uint32_t seed, const uint8_t *data, size_t len)
{
    uint32_t crc = seed ^ 0xFFFFFFFFu;
    for (size_t i = 0; i < len; i++) {
        crc ^= data[i];
        for (int k = 0; k < 8; k++)
            crc = (crc >> 1) ^ (0xEDB88320u & (uint32_t)-(int32_t)(crc & 1u));
    }
    return crc ^ 0xFFFFFFFFu;
}

/* crc32(data, seed?): returns the unsigned CRC-32 value, or -1 on a bad
 * argument. A valid CRC of 0xFFFFFFFF is returned as 4294967295 in JS. */
static JSValue crypto_crc32(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
    (void)this_val;
    bytes_view_t data;
    if (argc < 1 || bytes_view(ctx, argv[0], &data)) return JS_NewInt32(ctx, LUME_CRYPTO_ERR_TYPE);
    uint32_t seed = 0;
    if (argc >= 2 && !JS_IsUndefined(argv[1])) {
        /* JS_ToUint32 coerces strings to NaN->0, so reject non-numbers first. */
        if (!JS_IsNumber(argv[1]) || JS_ToUint32(ctx, &seed, argv[1])) {
            JS_FreeValue(ctx, data.buffer);
            return JS_NewInt32(ctx, LUME_CRYPTO_ERR_TYPE);
        }
    }
    uint32_t crc = crc32_update(seed, data.data, data.length);
    JS_FreeValue(ctx, data.buffer);
    return JS_NewUint32(ctx, crc);
}

/* aesCtr(key, iv, data, out): CTR is symmetric, so this both encrypts and
 * decrypts. key is 16/24/32 bytes, iv is 16 bytes; out must hold data.length
 * bytes and may be the same view as data. Returns 0/-1/-2/-3. */
static JSValue crypto_aes_ctr(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
    (void)this_val;
    bytes_view_t key, iv, data, out;
    if (argc < 4) return JS_NewInt32(ctx, LUME_CRYPTO_ERR_TYPE);
    if (bytes_view(ctx, argv[0], &key)) return JS_NewInt32(ctx, LUME_CRYPTO_ERR_TYPE);
    if (bytes_view(ctx, argv[1], &iv)) {
        JS_FreeValue(ctx, key.buffer);
        return JS_NewInt32(ctx, LUME_CRYPTO_ERR_TYPE);
    }
    if (bytes_view(ctx, argv[2], &data)) {
        JS_FreeValue(ctx, iv.buffer);
        JS_FreeValue(ctx, key.buffer);
        return JS_NewInt32(ctx, LUME_CRYPTO_ERR_TYPE);
    }
    int err = uint8_view(ctx, argv[3], &out);
    if (err) {
        JS_FreeValue(ctx, data.buffer);
        JS_FreeValue(ctx, iv.buffer);
        JS_FreeValue(ctx, key.buffer);
        return JS_NewInt32(ctx, err);
    }
    if ((key.length != 16 && key.length != 24 && key.length != 32) ||
        iv.length != LUME_CRYPTO_AES_BLOCK || out.length < data.length ||
        (out.data != data.data && ranges_overlap(&out, &data))) {
        JS_FreeValue(ctx, out.buffer);
        JS_FreeValue(ctx, data.buffer);
        JS_FreeValue(ctx, iv.buffer);
        JS_FreeValue(ctx, key.buffer);
        return JS_NewInt32(ctx, LUME_CRYPTO_ERR_LEN);
    }
    mbedtls_aes_context aes;
    mbedtls_aes_init(&aes);
    int ret = mbedtls_aes_setkey_enc(&aes, key.data, (unsigned int)(key.length * 8));
    if (ret == 0 && data.length) {
        uint8_t iv_copy[LUME_CRYPTO_AES_BLOCK], stream[LUME_CRYPTO_AES_BLOCK];
        size_t nc_off = 0;
        memcpy(iv_copy, iv.data, LUME_CRYPTO_AES_BLOCK);
        ret = mbedtls_aes_crypt_ctr(&aes, data.length, &nc_off, iv_copy, stream,
                                    data.data, out.data);
    }
    mbedtls_aes_free(&aes);
    JS_FreeValue(ctx, out.buffer);
    JS_FreeValue(ctx, data.buffer);
    JS_FreeValue(ctx, iv.buffer);
    JS_FreeValue(ctx, key.buffer);
    return JS_NewInt32(ctx, ret == 0 ? LUME_CRYPTO_OK : LUME_CRYPTO_ERR_INTERNAL);
}

void lume_crypto_register(JSContext *ctx, JSValue lume)
{
    JSValue crypto = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, crypto, "sha256", JS_NewCFunction(ctx, crypto_sha256, "sha256", 2));
    JS_SetPropertyStr(ctx, crypto, "md5", JS_NewCFunction(ctx, crypto_md5, "md5", 2));
    JS_SetPropertyStr(ctx, crypto, "sha1", JS_NewCFunction(ctx, crypto_sha1, "sha1", 2));
    JS_SetPropertyStr(ctx, crypto, "hmacSha256", JS_NewCFunction(ctx, crypto_hmac_sha256, "hmacSha256", 3));
    JS_SetPropertyStr(ctx, crypto, "crc32", JS_NewCFunction(ctx, crypto_crc32, "crc32", 2));
    JS_SetPropertyStr(ctx, crypto, "aesCtr", JS_NewCFunction(ctx, crypto_aes_ctr, "aesCtr", 4));
    JS_SetPropertyStr(ctx, lume, "crypto", crypto);
}

/* --- lume.base64 (r331): pure C RFC 4648 base64 encode/decode ---
 *
 * Contract:
 *   - zero-copy typed array views (subarray byteOffset honoured, no malloc,
 *     no JS callback while a backing-store pointer is live);
 *   - encode(src, out): standard RFC 4648 with '=' padding; returns bytes
 *     written (>= 0), -1 bad arg type, -2 overlap or length overflow,
 *     -3 out too small;
 *   - decode(src, out, opts?): standard RFC 4648 (or URL-safe when
 *     opts.urlSafe === true, accepting '-'/'_' as well as '+'/'/'). Skips
 *     ASCII whitespace (' ', '\t', '\r', '\n'); padding is optional. Accepts
 *     TypedArray or ASCII JS string for src. Returns decoded bytes (>= 0),
 *     -1 bad arg type or unknown/non-ASCII char, -2 malformed stream (bad
 *     padding placement, length % 4 == 1, input > 8 MiB, or partial overlap),
 *     -3 out too small;
 *   - encodedLength(n): returns 4*ceil(n/3) or -1 if n is not a valid
 *     non-negative integer.
 */

#define LUME_BASE64_ERR_TYPE (-1)
#define LUME_BASE64_ERR_DATA (-2)
#define LUME_BASE64_ERR_LEN  (-3)
#define LUME_BASE64_MAX_DECODE_INPUT (8u * 1024u * 1024u)
/* Max n such that 4 * ceil(n / 3) <= INT32_MAX (0x7FFFFFFC). */
#define LUME_BASE64_MAX_ENCODE_INPUT 0x5FFFFFFDu

static const char s_b64_enc[64] =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

static int b64_is_ws(uint8_t c)
{
    return c == ' ' || c == '\t' || c == '\r' || c == '\n';
}

static int b64_val(uint8_t c, int url_safe)
{
    if (c >= 'A' && c <= 'Z') return (int)(c - 'A');
    if (c >= 'a' && c <= 'z') return (int)(c - 'a' + 26);
    if (c >= '0' && c <= '9') return (int)(c - '0' + 52);
    if (c == '+') return 62;
    if (c == '/') return 63;
    if (url_safe) {
        if (c == '-') return 62;
        if (c == '_') return 63;
    }
    return -1;
}

static int32_t lume_base64_encode_buf(const uint8_t *src, size_t src_len,
                                      uint8_t *out, size_t out_len)
{
    if (src_len == 0) return 0;
    if (src_len > LUME_BASE64_MAX_ENCODE_INPUT) return LUME_BASE64_ERR_DATA;
    size_t needed = ((src_len + 2u) / 3u) * 4u;
    if (out_len < needed) return LUME_BASE64_ERR_LEN;

    size_t i = 0, o = 0;
    while (i + 3u <= src_len) {
        uint32_t v = ((uint32_t)src[i] << 16) |
                     ((uint32_t)src[i + 1u] << 8) |
                     (uint32_t)src[i + 2u];
        out[o++] = (uint8_t)s_b64_enc[(v >> 18) & 63u];
        out[o++] = (uint8_t)s_b64_enc[(v >> 12) & 63u];
        out[o++] = (uint8_t)s_b64_enc[(v >> 6) & 63u];
        out[o++] = (uint8_t)s_b64_enc[v & 63u];
        i += 3u;
    }
    size_t rem = src_len - i;
    if (rem == 1u) {
        uint32_t v = (uint32_t)src[i] << 16;
        out[o++] = (uint8_t)s_b64_enc[(v >> 18) & 63u];
        out[o++] = (uint8_t)s_b64_enc[(v >> 12) & 63u];
        out[o++] = (uint8_t)'=';
        out[o++] = (uint8_t)'=';
    } else if (rem == 2u) {
        uint32_t v = ((uint32_t)src[i] << 16) | ((uint32_t)src[i + 1u] << 8);
        out[o++] = (uint8_t)s_b64_enc[(v >> 18) & 63u];
        out[o++] = (uint8_t)s_b64_enc[(v >> 12) & 63u];
        out[o++] = (uint8_t)s_b64_enc[(v >> 6) & 63u];
        out[o++] = (uint8_t)'=';
    }
    return (int32_t)o;
}

static int32_t lume_base64_decode_buf(const uint8_t *src, size_t src_len,
                                      uint8_t *out, size_t out_len,
                                      int url_safe)
{
    if (src_len > LUME_BASE64_MAX_DECODE_INPUT) return LUME_BASE64_ERR_DATA;

    uint8_t q[4];
    int qlen = 0;
    int pad = 0;
    size_t o = 0;
    int overflow = 0;

    for (size_t i = 0; i < src_len; i++) {
        uint8_t c = src[i];
        if (b64_is_ws(c)) continue;
        if (c == '=') {
            if (pad == 0) {
                if (qlen < 2) return LUME_BASE64_ERR_DATA;
                pad = 1;
            } else if (pad == 1 && qlen == 2) {
                pad = 2;
            } else {
                return LUME_BASE64_ERR_DATA;
            }
            continue;
        }
        int v = b64_val(c, url_safe);
        if (v < 0) return LUME_BASE64_ERR_TYPE;
        if (pad > 0) return LUME_BASE64_ERR_DATA;

        q[qlen++] = (uint8_t)v;
        if (qlen == 4) {
            if (overflow || o + 3u > out_len) {
                overflow = 1;
            } else {
                out[o++] = (uint8_t)((q[0] << 2) | (q[1] >> 4));
                out[o++] = (uint8_t)(((q[1] & 0x0Fu) << 4) | (q[2] >> 2));
                out[o++] = (uint8_t)(((q[2] & 0x03u) << 6) | q[3]);
            }
            qlen = 0;
        }
    }

    if (qlen == 1) return LUME_BASE64_ERR_DATA;
    if (pad > 0 && (qlen + pad) != 4) return LUME_BASE64_ERR_DATA;

    if (qlen == 2) {
        if (overflow || o + 1u > out_len) {
            overflow = 1;
        } else {
            out[o++] = (uint8_t)((q[0] << 2) | (q[1] >> 4));
        }
    } else if (qlen == 3) {
        if (overflow || o + 2u > out_len) {
            overflow = 1;
        } else {
            out[o++] = (uint8_t)((q[0] << 2) | (q[1] >> 4));
            out[o++] = (uint8_t)(((q[1] & 0x0Fu) << 4) | (q[2] >> 2));
        }
    }

    if (overflow) return LUME_BASE64_ERR_LEN;
    return (int32_t)o;
}

static JSValue base64_encoded_length(JSContext *ctx, JSValueConst this_val,
                                     int argc, JSValueConst *argv)
{
    (void)this_val;
    if (argc < 1 || !JS_IsNumber(argv[0]))
        return JS_NewInt32(ctx, LUME_BASE64_ERR_TYPE);
    double d = 0.0;
    if (JS_ToFloat64(ctx, &d, argv[0]))
        return JS_NewInt32(ctx, LUME_BASE64_ERR_TYPE);
    if (!(d >= 0.0 && d <= (double)LUME_BASE64_MAX_ENCODE_INPUT))
        return JS_NewInt32(ctx, LUME_BASE64_ERR_TYPE);
    uint32_t n = (uint32_t)d;
    if ((double)n != d)
        return JS_NewInt32(ctx, LUME_BASE64_ERR_TYPE);
    if (n == 0u) return JS_NewInt32(ctx, 0);
    return JS_NewInt32(ctx, (int32_t)(((n + 2u) / 3u) * 4u));
}

static JSValue base64_encode(JSContext *ctx, JSValueConst this_val,
                             int argc, JSValueConst *argv)
{
    (void)this_val;
    bytes_view_t src, out;
    if (argc < 2) return JS_NewInt32(ctx, LUME_BASE64_ERR_TYPE);
    if (bytes_view(ctx, argv[0], &src))
        return JS_NewInt32(ctx, LUME_BASE64_ERR_TYPE);
    if (uint8_view(ctx, argv[1], &out)) {
        JS_FreeValue(ctx, src.buffer);
        return JS_NewInt32(ctx, LUME_BASE64_ERR_TYPE);
    }
    int32_t ret;
    if (src.length == 0) {
        ret = 0;
    } else if (src.length > LUME_BASE64_MAX_ENCODE_INPUT) {
        ret = LUME_BASE64_ERR_DATA;
    } else if (out.length < ((src.length + 2u) / 3u) * 4u) {
        ret = LUME_BASE64_ERR_LEN;
    } else if (ranges_overlap(&src, &out)) {
        ret = LUME_BASE64_ERR_DATA;
    } else {
        ret = lume_base64_encode_buf(src.data, src.length, out.data, out.length);
    }
    JS_FreeValue(ctx, out.buffer);
    JS_FreeValue(ctx, src.buffer);
    return JS_NewInt32(ctx, ret);
}

static JSValue base64_decode(JSContext *ctx, JSValueConst this_val,
                             int argc, JSValueConst *argv)
{
    (void)this_val;
    if (argc < 2) return JS_NewInt32(ctx, LUME_BASE64_ERR_TYPE);

    /* Read opts before borrowing any backing store so no JS getter runs
     * while a typed-array pointer is live. */
    int url_safe = 0;
    if (argc >= 3 && !JS_IsUndefined(argv[2]) && !JS_IsNull(argv[2])) {
        if (!JS_IsObject(argv[2]) || JS_IsArray(argv[2]))
            return JS_NewInt32(ctx, LUME_BASE64_ERR_TYPE);
        JSValue us = JS_GetPropertyStr(ctx, argv[2], "urlSafe");
        if (JS_IsException(us)) {
            JS_FreeValue(ctx, JS_GetException(ctx));
            return JS_NewInt32(ctx, LUME_BASE64_ERR_TYPE);
        }
        if (!JS_IsUndefined(us)) {
            if (!JS_IsBool(us)) {
                JS_FreeValue(ctx, us);
                return JS_NewInt32(ctx, LUME_BASE64_ERR_TYPE);
            }
            url_safe = JS_ToBool(ctx, us) ? 1 : 0;
        }
        JS_FreeValue(ctx, us);
    }

    bytes_view_t out;
    if (uint8_view(ctx, argv[1], &out))
        return JS_NewInt32(ctx, LUME_BASE64_ERR_TYPE);

    int32_t ret;
    if (JS_IsString(argv[0])) {
        size_t slen = 0;
        const char *str = JS_ToCStringLen(ctx, &slen, argv[0]);
        if (!str) {
            JS_FreeValue(ctx, out.buffer);
            return JS_NewInt32(ctx, LUME_BASE64_ERR_TYPE);
        }
        ret = lume_base64_decode_buf((const uint8_t *)str, slen,
                                     out.data, out.length, url_safe);
        JS_FreeCString(ctx, str);
    } else {
        bytes_view_t src;
        if (bytes_view(ctx, argv[0], &src)) {
            JS_FreeValue(ctx, out.buffer);
            return JS_NewInt32(ctx, LUME_BASE64_ERR_TYPE);
        }
        if (src.length > 0 && out.data != src.data && ranges_overlap(&src, &out)) {
            ret = LUME_BASE64_ERR_DATA;
        } else {
            ret = lume_base64_decode_buf(src.data, src.length,
                                         out.data, out.length, url_safe);
        }
        JS_FreeValue(ctx, src.buffer);
    }

    JS_FreeValue(ctx, out.buffer);
    return JS_NewInt32(ctx, ret);
}

void lume_base64_register(JSContext *ctx, JSValue lume)
{
    JSValue b64 = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, b64, "encode", JS_NewCFunction(ctx, base64_encode, "encode", 2));
    JS_SetPropertyStr(ctx, b64, "decode", JS_NewCFunction(ctx, base64_decode, "decode", 3));
    JS_SetPropertyStr(ctx, b64, "encodedLength", JS_NewCFunction(ctx, base64_encoded_length, "encodedLength", 1));
    JS_SetPropertyStr(ctx, lume, "base64", b64);
}
