/* lume.compress - native DEFLATE decompression and compression via vendored
 * miniz 3.1.0 tinfl (r92) and tdefl (r335).
 *
 * Contract (mirrors lume.fft / lume.imgscale / lume.crypto / lume.base64):
 *   - typed arrays are borrowed zero-copy via JS_GetTypedArrayBuffer; the
 *     ArrayBuffer value is held alive until the call finishes, and no JS call
 *     happens while a backing-store pointer is in use;
 *   - subarray()/byteOffset views are honoured on src and out;
 *   - inflate(src, out, format?) writes the decompressed bytes into the
 *     caller-owned `out` view and returns the number of bytes written
 *     (0 is a valid result for an empty stream). Errors are negative:
 *       -1 bad argument type / bad format string,
 *       -2 malformed, truncated or checksum-mismatched input stream,
 *       -3 output buffer too small for the decompressed data.
 *   - deflate(src, out, level?, format?) compresses src into the caller-owned
 *     `out` view and returns the number of compressed bytes written (>= 0).
 *     level is an integer 0..9 (default 6; 0 = stored raw blocks, 1 = fastest,
 *     9 = best). format is "raw" (RFC 1951, default) or "zlib" (RFC 1950).
 *     Errors are negative:
 *       -1 bad argument type / level out of 0..9 or non-integer / bad format,
 *       -2 internal compressor error (OOM or overlapping src/out views),
 *       -3 output buffer too small for the compressed data.
 *
 * Both algorithms are vendored public-domain miniz 3.1.0 single-file subsets
 * (`miniz_tinfl.c` and `miniz_tdef.c`, included below) with no new ESP-IDF
 * build dependency. zlib mode uses tinfl/tdefl's built-in header and Adler-32
 * handling. Output is streamed directly into `out` with zero heap output
 * allocation; `tdefl_compressor` (~167 KiB with TDEFL_LESS_MEMORY=1) is
 * allocated transiently via js_malloc/js_free (PSRAM on ESP32-S3) to stay
 * within the 24 KiB engine task stack without consuming internal DIRAM BSS.
 */

#include <stdint.h>
#include <stddef.h>
#include <string.h>
#include "quickjs.h"

/* Single-file vendored inflate and deflate (types, structs + verbatim cores).
 * Isolate tinfl_decompress from ESP32-S3 mask ROM (esp32s3.rom.ld:83), whose
 * miniz 1.x tinfl_decompressor struct (10,988 B) is 2.6 KiB larger than
 * vendored miniz 3.1.0's struct (8,384 B) and otherwise smashes the stack. */
#define tinfl_decompress lume_tinfl_decompress
#include "miniz_tinfl.c"
#include "miniz_tdef.c"

#define LUME_COMPRESS_ERR_TYPE (-1)
#define LUME_COMPRESS_ERR_DATA (-2)
#define LUME_COMPRESS_ERR_LEN  (-3)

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
    if (JS_GetTypedArrayType(value) < 0) return LUME_COMPRESS_ERR_TYPE;
    size_t offset, bytes, element;
    JSValue buffer = JS_GetTypedArrayBuffer(ctx, value, &offset, &bytes, &element);
    if (JS_IsException(buffer)) return LUME_COMPRESS_ERR_TYPE;
    size_t size;
    uint8_t *base = JS_GetArrayBuffer(ctx, &size, buffer);
    if (!base || offset > size || bytes > size - offset) {
        JS_FreeValue(ctx, buffer);
        return LUME_COMPRESS_ERR_TYPE;
    }
    out->buffer = buffer;
    out->data = base + offset;
    out->length = bytes;
    return 0;
}

/* Borrow a Uint8Array output view. */
static int uint8_view(JSContext *ctx, JSValueConst value, bytes_view_t *out)
{
    if (JS_GetTypedArrayType(value) != JS_TYPED_ARRAY_UINT8) return LUME_COMPRESS_ERR_TYPE;
    return bytes_view(ctx, value, out);
}

/* inflate(src, out, format?): decompress DEFLATE into out.
 * format is "raw" (default) or "zlib". Returns bytes written (>= 0) or a
 * negative error code. Never throws a JS exception. */
static JSValue compress_inflate(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
    (void)this_val;
    bytes_view_t src, out;
    int err = 0;

    if (argc < 2) return JS_NewInt32(ctx, LUME_COMPRESS_ERR_TYPE);
    if (bytes_view(ctx, argv[0], &src)) return JS_NewInt32(ctx, LUME_COMPRESS_ERR_TYPE);
    err = uint8_view(ctx, argv[1], &out);
    if (err) {
        JS_FreeValue(ctx, src.buffer);
        return JS_NewInt32(ctx, err);
    }

    uint32_t flags = (uint32_t)TINFL_FLAG_USING_NON_WRAPPING_OUTPUT_BUF;
    if (argc >= 3 && !JS_IsUndefined(argv[2]) && !JS_IsNull(argv[2])) {
        if (!JS_IsString(argv[2])) {
            err = LUME_COMPRESS_ERR_TYPE;
            goto done;
        }
        const char *format = JS_ToCString(ctx, argv[2]);
        if (!format) {
            err = LUME_COMPRESS_ERR_TYPE;
            goto done;
        }
        if (!strcmp(format, "zlib"))
            flags |= (uint32_t)TINFL_FLAG_PARSE_ZLIB_HEADER;
        else if (strcmp(format, "raw")) {
            JS_FreeCString(ctx, format);
            err = LUME_COMPRESS_ERR_TYPE;
            goto done;
        }
        JS_FreeCString(ctx, format);
    }

    {
        tinfl_decompressor decomp;
        size_t in_left = src.length;
        size_t out_left = out.length;
        /* A valid non-NULL pointer even for a zero-length out view, so tinfl
         * returns DONE for an empty stream and HAS_MORE_OUTPUT otherwise. */
        uint8_t empty_sink;
        uint8_t *out_ptr = out.length ? out.data : &empty_sink;
        tinfl_init(&decomp);
        tinfl_status status = tinfl_decompress(&decomp,
            (const mz_uint8 *)src.data, &in_left,
            (mz_uint8 *)out_ptr, (mz_uint8 *)out_ptr, &out_left, flags);
        if (status != TINFL_STATUS_DONE) {
            err = (status == TINFL_STATUS_HAS_MORE_OUTPUT)
                ? LUME_COMPRESS_ERR_LEN : LUME_COMPRESS_ERR_DATA;
            goto done;
        }
        JS_FreeValue(ctx, out.buffer);
        JS_FreeValue(ctx, src.buffer);
        /* tinfl sets *out_left to the number of bytes written. */
        return JS_NewInt32(ctx, (int32_t)out_left);
    }

done:
    JS_FreeValue(ctx, out.buffer);
    JS_FreeValue(ctx, src.buffer);
    return JS_NewInt32(ctx, err);
}

/* Fixed-capacity output sink backed directly by the caller's Uint8Array view. */
typedef struct {
    uint8_t *data;
    size_t cap;
    size_t written;
    int overflow;
} deflate_sink_t;

static mz_bool deflate_put_buf(const void *buf, int len, void *user)
{
    deflate_sink_t *sink = (deflate_sink_t *)user;
    if (len < 0) return MZ_FALSE;
    size_t n = (size_t)len;
    if (n > sink->cap - sink->written) {
        sink->overflow = 1;
        return MZ_FALSE;
    }
    if (n > 0) {
        memcpy(sink->data + sink->written, buf, n);
        sink->written += n;
    }
    return MZ_TRUE;
}

/* deflate(src, out, level?, format?): compress src into out.
 * level is integer 0..9 (default 6). format is "raw" (default) or "zlib".
 * Returns compressed bytes written (>= 0) or a negative error code.
 * Never throws a JS exception. */
static JSValue compress_deflate(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
    (void)this_val;
    bytes_view_t src, out;
    int err = 0;
    int level = 6;
    int window_bits = -15;
    tdefl_compressor *comp = NULL;

    if (argc < 2) return JS_NewInt32(ctx, LUME_COMPRESS_ERR_TYPE);
    if (bytes_view(ctx, argv[0], &src)) return JS_NewInt32(ctx, LUME_COMPRESS_ERR_TYPE);
    err = uint8_view(ctx, argv[1], &out);
    if (err) {
        JS_FreeValue(ctx, src.buffer);
        return JS_NewInt32(ctx, err);
    }

    if (argc >= 3 && !JS_IsUndefined(argv[2]) && !JS_IsNull(argv[2])) {
        double lv = 0.0;
        if (!JS_IsNumber(argv[2]) || JS_ToFloat64(ctx, &lv, argv[2]) < 0 ||
            !(lv >= 0.0 && lv <= 9.0) || (double)(int)lv != lv) {
            err = LUME_COMPRESS_ERR_TYPE;
            goto done;
        }
        level = (int)lv;
    }

    if (argc >= 4 && !JS_IsUndefined(argv[3]) && !JS_IsNull(argv[3])) {
        if (!JS_IsString(argv[3])) {
            err = LUME_COMPRESS_ERR_TYPE;
            goto done;
        }
        const char *format = JS_ToCString(ctx, argv[3]);
        if (!format) {
            err = LUME_COMPRESS_ERR_TYPE;
            goto done;
        }
        if (!strcmp(format, "zlib"))
            window_bits = 15;
        else if (strcmp(format, "raw")) {
            JS_FreeCString(ctx, format);
            err = LUME_COMPRESS_ERR_TYPE;
            goto done;
        }
        JS_FreeCString(ctx, format);
    }

    /* Reject overlapping src/out byte ranges; disjoint subarrays are allowed. */
    if (src.length > 0 && out.length > 0 &&
        src.data < out.data + out.length &&
        out.data < src.data + src.length) {
        err = LUME_COMPRESS_ERR_DATA;
        goto done;
    }

    comp = (tdefl_compressor *)js_malloc(ctx, sizeof(tdefl_compressor));
    if (!comp) {
        err = LUME_COMPRESS_ERR_DATA;
        goto done;
    }

    {
        deflate_sink_t sink;
        sink.data = out.data;
        sink.cap = out.length;
        sink.written = 0;
        sink.overflow = 0;

        mz_uint flags = tdefl_create_comp_flags_from_zip_params(
            level, window_bits, MZ_DEFAULT_STRATEGY);
        if (tdefl_init(comp, deflate_put_buf, &sink, (int)flags) != TDEFL_STATUS_OKAY) {
            err = LUME_COMPRESS_ERR_DATA;
            goto done;
        }

        const uint8_t empty_src = 0;
        const uint8_t *src_ptr = src.length ? src.data : &empty_src;
        tdefl_status status = tdefl_compress_buffer(comp, src_ptr, src.length, TDEFL_FINISH);
        if (status != TDEFL_STATUS_DONE) {
            err = sink.overflow ? LUME_COMPRESS_ERR_LEN : LUME_COMPRESS_ERR_DATA;
            goto done;
        }
        if (sink.written > (size_t)INT32_MAX) {
            err = LUME_COMPRESS_ERR_DATA;
            goto done;
        }

        js_free(ctx, comp);
        JS_FreeValue(ctx, out.buffer);
        JS_FreeValue(ctx, src.buffer);
        return JS_NewInt32(ctx, (int32_t)sink.written);
    }

done:
    if (comp) js_free(ctx, comp);
    JS_FreeValue(ctx, out.buffer);
    JS_FreeValue(ctx, src.buffer);
    return JS_NewInt32(ctx, err);
}

void lume_compress_register(JSContext *ctx, JSValue lume)
{
    JSValue compress = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, compress, "inflate",
                      JS_NewCFunction(ctx, compress_inflate, "inflate", 3));
    JS_SetPropertyStr(ctx, compress, "deflate",
                      JS_NewCFunction(ctx, compress_deflate, "deflate", 4));
    JS_SetPropertyStr(ctx, lume, "compress", compress);
}
