#include <math.h>
#include <stdint.h>
#include <string.h>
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

/* r245: RBJ cookbook biquad design + Direct Form II Transposed filtering.
 * Coefficients are evaluated in double and stored as Float32 in the
 * normalised five-slot layout [b0, b1, b2, a1, a2]; a0 is implicitly 1 and is
 * never stored, so "a0 is normalised / b0-first layout" is enforced by the
 * exact-length check below (an explicit-a0 six-slot array is rejected).
 * The filter keeps no state between calls: z1/z2 start at zero each time.
 * No scratch allocation, no IRAM_ATTR -- all code stays in flash. */
typedef enum { IIR_LOWPASS, IIR_HIGHPASS, IIR_BANDPASS, IIR_NOTCH } iir_kind_t;

static int iir_kind(const char *name)
{
    if (!strcmp(name, "lowpass")) return IIR_LOWPASS;
    if (!strcmp(name, "highpass")) return IIR_HIGHPASS;
    if (!strcmp(name, "bandpass")) return IIR_BANDPASS;
    if (!strcmp(name, "notch")) return IIR_NOTCH;
    return -1;
}

/* RBJ cookbook coefficients at w0 = 2*pi*f0/fs, alpha = sin(w0)/(2*Q).
 * All four supported forms share a0 = 1 + alpha. Default Q is 1/sqrt(2)
 * (Butterworth for lowpass/highpass). Returns Float32Array(5), -1 when the
 * type argument is not a string, -3 for an unknown type name or a bad
 * cutoff/rate/q domain. */
static JSValue dsp_iir_coef(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
    (void)this_val;
    if (argc < 1 || !JS_IsString(argv[0])) return JS_NewInt32(ctx, -1);
    double cutoff, rate, q = 1.0 / sqrt(2.0);
    if (argc < 3 || number_arg(ctx, argv[1], &cutoff) ||
        number_arg(ctx, argv[2], &rate)) return JS_NewInt32(ctx, -3);
    if (argc > 3 && !JS_IsUndefined(argv[3]) && number_arg(ctx, argv[3], &q))
        return JS_NewInt32(ctx, -3);
    if (!isfinite(cutoff) || !isfinite(rate) || !isfinite(q) ||
        !(cutoff > 0) || !(rate > 0) || cutoff > rate / 2.0 || !(q > 0))
        return JS_NewInt32(ctx, -3);
    const char *name = JS_ToCString(ctx, argv[0]);
    if (!name) return JS_NewInt32(ctx, -3);
    int kind = iir_kind(name);
    JS_FreeCString(ctx, name);
    if (kind < 0) return JS_NewInt32(ctx, -3);

    double w0 = 2.0 * 3.14159265358979323846 * cutoff / rate;
    double cw = cos(w0), alpha = sin(w0) / (2.0 * q);
    double b0, b1, b2, a1 = -2.0 * cw, a2 = 1.0 - alpha, a0 = 1.0 + alpha;
    switch (kind) {
    case IIR_LOWPASS:
        b0 = (1.0 - cw) / 2.0; b1 = 1.0 - cw; b2 = b0; break;
    case IIR_HIGHPASS:
        b0 = (1.0 + cw) / 2.0; b1 = -(1.0 + cw); b2 = b0; break;
    case IIR_BANDPASS:
        b0 = alpha; b1 = 0.0; b2 = -alpha; break;
    default: /* IIR_NOTCH */
        b0 = 1.0; b1 = -2.0 * cw; b2 = 1.0; break;
    }
    double coefficients[5] = { b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0 };

    JSValue buffer = JS_NewArrayBufferCopy(ctx, NULL, 5 * sizeof(float));
    if (JS_IsException(buffer)) return buffer;
    size_t size;
    uint8_t *base = JS_GetArrayBuffer(ctx, &size, buffer);
    if (!base || size < 5 * sizeof(float)) {
        JS_FreeValue(ctx, buffer);
        return JS_NewInt32(ctx, -3);
    }
    /* ESP32-S3 and the host harness are little-endian: per-float stores into
     * the raw buffer produce the intended Float32Array element order. */
    float *slots = (float *)(void *)base;
    for (int i = 0; i < 5; i++) slots[i] = (float)coefficients[i];
    JSValue view = JS_NewTypedArray(ctx, 1, &buffer, JS_TYPED_ARRAY_FLOAT32);
    JS_FreeValue(ctx, buffer);
    return view;
}

/* In-place DF2T: y[n] = b0*x[n] + z1, z1 = b1*x[n] - a1*y[n] + z2,
 * z2 = b2*x[n] - a2*y[n]. Accumulators stay in double; only the sample
 * read/write crosses the Float32 boundary. Returns 0 on success, -1 for a
 * non-Float32Array argument, -2 for coef length != 5 or empty buf, -3 for
 * non-finite coefficients. The coefficient view is released before the
 * sample loop; the held buffer never runs a JS callback. */
static JSValue dsp_iir_filter(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
    (void)this_val;
    float_view_t coef, buf;
    if (argc < 2 || float_view(ctx, argv[0], &coef)) return JS_NewInt32(ctx, -1);
    if (float_view(ctx, argv[1], &buf)) {
        JS_FreeValue(ctx, coef.buffer);
        return JS_NewInt32(ctx, -1);
    }
    if (coef.length != 5 || buf.length == 0) {
        JS_FreeValue(ctx, coef.buffer);
        JS_FreeValue(ctx, buf.buffer);
        return JS_NewInt32(ctx, -2);
    }
    double b0 = coef.data[0], b1 = coef.data[1], b2 = coef.data[2];
    double a1 = coef.data[3], a2 = coef.data[4];
    JS_FreeValue(ctx, coef.buffer);
    if (!isfinite(b0) || !isfinite(b1) || !isfinite(b2) ||
        !isfinite(a1) || !isfinite(a2)) {
        JS_FreeValue(ctx, buf.buffer);
        return JS_NewInt32(ctx, -3);
    }
    double z1 = 0, z2 = 0;
    for (size_t i = 0; i < buf.length; i++) {
        double x = buf.data[i];
        double y = b0 * x + z1;
        z1 = b1 * x - a1 * y + z2;
        z2 = b2 * x - a2 * y;
        buf.data[i] = (float)y;
    }
    JS_FreeValue(ctx, buf.buffer);
    return JS_NewInt32(ctx, 0);
}

void lume_dsp_register(JSContext *ctx, JSValue lume)
{
    JSValue dsp = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, dsp, "rms", JS_NewCFunction(ctx, dsp_rms, "rms", 1));
    JS_SetPropertyStr(ctx, dsp, "peak", JS_NewCFunction(ctx, dsp_peak, "peak", 1));
    JS_SetPropertyStr(ctx, dsp, "goertzel", JS_NewCFunction(ctx, dsp_goertzel, "goertzel", 3));
    JS_SetPropertyStr(ctx, dsp, "iirCoef", JS_NewCFunction(ctx, dsp_iir_coef, "iirCoef", 3));
    JS_SetPropertyStr(ctx, dsp, "iirFilter", JS_NewCFunction(ctx, dsp_iir_filter, "iirFilter", 2));
    JS_SetPropertyStr(ctx, lume, "dsp", dsp);
}
