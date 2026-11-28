#include <math.h>
#include <stdint.h>
#include "quickjs.h"

/* r244: Goertzel/RMS/peak share the lume-engine component with lume_fft.c.
 * The two files stay parallel (same zero-copy view discipline, same negative
 * return codes) instead of being merged into one translation unit: the FFT
 * source is already ~150 lines and the primitive route calls for an
 * independently testable DSP knife. No scratch allocation, no IRAM_ATTR --
 * all code lands in flash .text/.rodata.
 *
 * A held ArrayBuffer keeps the backing store alive until the scan ends.
 * No JS callback runs while a backing-store pointer is in use. */
typedef struct { JSValue buffer; float *data; size_t length; } float_view_t;

static int float_view(JSContext *ctx, JSValueConst value, float_view_t *out)
{
    if (JS_GetTypedArrayType(value) != JS_TYPED_ARRAY_FLOAT32) return -1;
    size_t offset, bytes, element, size;
    JSValue buffer = JS_GetTypedArrayBuffer(ctx, value, &offset, &bytes, &element);
    if (JS_IsException(buffer)) return -1;
    uint8_t *base = JS_GetArrayBuffer(ctx, &size, buffer);
    if (!base || element != sizeof(float) || offset > size || bytes > size - offset) {
        JS_FreeValue(ctx, buffer);
        return -1;
    }
    out->buffer = buffer;
    out->data = (float *)(void *)(base + offset);
    out->length = bytes / sizeof(float);
    return 0;
}

/* JS_ToFloat64 sets an exception on a non-number; the DSP contract reports a
 * parameter-domain error (-3) instead, so clear it before returning. */
static int number_arg(JSContext *ctx, JSValueConst value, double *out)
{
    /* JS_ToFloat64 coerces numeric strings; the contract is number-only. */
    if (!JS_IsNumber(value) || JS_ToFloat64(ctx, out, value) < 0) {
        JS_FreeValue(ctx, JS_GetException(ctx));
        return -1;
    }
    return 0;
}

/* sqrt(sum(x^2)/n). Returns -1 for a non-Float32Array, -2 for length 0. */
static JSValue dsp_rms(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
    (void)this_val;
    float_view_t input;
    if (argc < 1 || float_view(ctx, argv[0], &input)) return JS_NewInt32(ctx, -1);
    size_t n = input.length;
    if (n == 0) {
        JS_FreeValue(ctx, input.buffer);
        return JS_NewInt32(ctx, -2);
    }
    double sum = 0;
    for (size_t i = 0; i < n; i++) sum += (double)input.data[i] * input.data[i];
    JS_FreeValue(ctx, input.buffer);
    return JS_NewFloat64(ctx, sqrt(sum / (double)n));
}

/* Largest absolute sample and its index, as a plain JS object.
 * Returns -1 for a non-Float32Array, -2 for length 0. */
static JSValue dsp_peak(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
    (void)this_val;
    float_view_t input;
    if (argc < 1 || float_view(ctx, argv[0], &input)) return JS_NewInt32(ctx, -1);
    size_t n = input.length;
    if (n == 0) {
        JS_FreeValue(ctx, input.buffer);
        return JS_NewInt32(ctx, -2);
    }
    float best = fabsf(input.data[0]);
    size_t best_index = 0;
    for (size_t i = 1; i < n; i++) {
        float value = fabsf(input.data[i]);
        if (value > best) { best = value; best_index = i; }
    }
    JS_FreeValue(ctx, input.buffer);
    JSValue result = JS_NewObject(ctx);
    if (!JS_IsException(result)) {
        JS_SetPropertyStr(ctx, result, "peak", JS_NewFloat64(ctx, (double)best));
        JS_SetPropertyStr(ctx, result, "index", JS_NewInt64(ctx, (int64_t)best_index));
    }
    return result;
}

/* Standard Goertzel: omega = 2*pi*freq/sampleRate, coeff = 2*cos(omega),
 * s0 = x[i] + coeff*s1 - s2, power = s1^2 + s2^2 - coeff*s1*s2 (the
 * unnormalised squared magnitude of that DFT bin), magnitude = sqrt(power).
 * No window is applied; callers that need coherent-gain scaling own it.
 * Returns -1 for a non-Float32Array, -2 for length 0, -3 when freq or
 * sampleRate is non-numeric, non-finite or outside (0, sampleRate/2]. */
static JSValue dsp_goertzel(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
    (void)this_val;
    float_view_t input;
    if (argc < 1 || float_view(ctx, argv[0], &input)) return JS_NewInt32(ctx, -1);
    size_t n = input.length;
    if (n == 0) {
        JS_FreeValue(ctx, input.buffer);
        return JS_NewInt32(ctx, -2);
    }
    double freq, rate;
    if (argc < 3 || number_arg(ctx, argv[1], &freq) || number_arg(ctx, argv[2], &rate)) {
        JS_FreeValue(ctx, input.buffer);
        return JS_NewInt32(ctx, -3);
    }
    if (!isfinite(freq) || !isfinite(rate) || !(freq > 0) ||
        !(rate > 0) || freq > rate / 2.0) {
        JS_FreeValue(ctx, input.buffer);
        return JS_NewInt32(ctx, -3);
    }
    double coeff = 2.0 * cos(2.0 * 3.14159265358979323846 * freq / rate);
    double s1 = 0, s2 = 0;
    for (size_t i = 0; i < n; i++) {
        double s0 = (double)input.data[i] + coeff * s1 - s2;
        s2 = s1;
        s1 = s0;
    }
    JS_FreeValue(ctx, input.buffer);
    double power = s1 * s1 + s2 * s2 - coeff * s1 * s2;
    if (power < 0) power = 0; /* round-off only */
    JSValue result = JS_NewObject(ctx);
    if (!JS_IsException(result)) {
        JS_SetPropertyStr(ctx, result, "power", JS_NewFloat64(ctx, power));
        JS_SetPropertyStr(ctx, result, "magnitude", JS_NewFloat64(ctx, sqrt(power)));
    }
    return result;
}

void lume_dsp_register(JSContext *ctx, JSValue lume)
{
    JSValue dsp = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, dsp, "rms", JS_NewCFunction(ctx, dsp_rms, "rms", 1));
    JS_SetPropertyStr(ctx, dsp, "peak", JS_NewCFunction(ctx, dsp_peak, "peak", 1));
    JS_SetPropertyStr(ctx, dsp, "goertzel", JS_NewCFunction(ctx, dsp_goertzel, "goertzel", 3));
    JS_SetPropertyStr(ctx, lume, "dsp", dsp);
}
