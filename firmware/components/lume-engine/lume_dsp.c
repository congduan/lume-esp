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

/* r249: a cascade is N consecutive 8-slot sections in one Float64Array(8*N).
 * Cap N so a hostile `iirState(N)` cannot request an unbounded allocation and
 * so the on-stack z scratch in iirRun/iirFilter stays bounded. */
#define IIR_MAX_SECTIONS 32

/* r245: RBJ cookbook biquad design + Direct Form II Transposed filtering.
 * Coefficients are evaluated in double and stored as Float32 in the
 * normalised five-slot layout [b0, b1, b2, a1, a2]; a0 is implicitly 1 and is
 * never stored, so "a0 is normalised / b0-first layout" is enforced by the
 * exact-length check below (an explicit-a0 six-slot array is rejected).
 * The filter keeps no state between calls: z1/z2 start at zero each time.
 * No scratch allocation, no IRAM_ATTR -- all code stays in flash. */
typedef enum { IIR_LOWPASS, IIR_HIGHPASS, IIR_BANDPASS, IIR_NOTCH,
               IIR_PEAKING } iir_kind_t;

static int iir_kind(const char *name)
{
    if (!strcmp(name, "lowpass")) return IIR_LOWPASS;
    if (!strcmp(name, "highpass")) return IIR_HIGHPASS;
    if (!strcmp(name, "bandpass")) return IIR_BANDPASS;
    if (!strcmp(name, "notch")) return IIR_NOTCH;
    if (!strcmp(name, "peaking")) return IIR_PEAKING;
    return -1;
}

/* RBJ cookbook coefficients at w0 = 2*pi*f0/fs, alpha = sin(w0)/(2*Q).
 * lowpass/highpass/bandpass/notch share a0 = 1 + alpha; peakingEQ uses
 * A = 10^(gainDb/40) and needs an explicit non-zero finite gainDb. Default Q
 * is 1/sqrt(2) (Butterworth for lowpass/highpass). Returns Float32Array(5),
 * -1 when the type argument is not a string, -3 for an unknown type name or a
 * bad cutoff/rate/q/gainDb domain. A gainDb passed to a non-peaking type is
 * rejected (-3) instead of being silently ignored. */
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
    /* r247: optional fifth gainDb argument. Parse before type resolution so a
     * non-number is always a domain error (-3), matching q/cutoff/rate. */
    int has_gain = argc > 4 && !JS_IsUndefined(argv[4]);
    double gain_db = 0.0;
    if (has_gain && number_arg(ctx, argv[4], &gain_db)) return JS_NewInt32(ctx, -3);
    const char *name = JS_ToCString(ctx, argv[0]);
    if (!name) return JS_NewInt32(ctx, -3);
    int kind = iir_kind(name);
    JS_FreeCString(ctx, name);
    if (kind < 0) return JS_NewInt32(ctx, -3);
    if (kind == IIR_PEAKING) {
        if (!has_gain || !isfinite(gain_db) || gain_db == 0.0)
            return JS_NewInt32(ctx, -3);
    } else if (has_gain) {
        return JS_NewInt32(ctx, -3);
    }

    double w0 = 2.0 * 3.14159265358979323846 * cutoff / rate;
    double cw = cos(w0), alpha = sin(w0) / (2.0 * q);
    double b0, b1, b2, a0, a1 = -2.0 * cw, a2;
    if (kind == IIR_PEAKING) {
        double A = pow(10.0, gain_db / 40.0);
        b0 = 1.0 + alpha * A; b1 = -2.0 * cw; b2 = 1.0 - alpha * A;
        a0 = 1.0 + alpha / A; a2 = 1.0 - alpha / A;
    } else {
        a0 = 1.0 + alpha; a2 = 1.0 - alpha;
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
    }
    double coefficients[5] = { b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0 };
    for (int i = 0; i < 5; i++)
        if (!isfinite(coefficients[i])) return JS_NewInt32(ctx, -3);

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
 * read/write crosses the Float32 boundary. A coef of length 5*K runs K
 * stateless cascaded sections (z starts at zero on every call). Returns 0 on
 * success, -1 for a non-Float32Array argument, -2 for a coef length that is
 * not 5*K in 1..IIR_MAX_SECTIONS or an empty buf, -3 for non-finite
 * coefficients. Both views stay held through the sample loop; no JS callback
 * runs meanwhile. */
static JSValue dsp_iir_filter(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
    (void)this_val;
    float_view_t coef, buf;
    if (argc < 2 || float_view(ctx, argv[0], &coef)) return JS_NewInt32(ctx, -1);
    if (float_view(ctx, argv[1], &buf)) {
        JS_FreeValue(ctx, coef.buffer);
        return JS_NewInt32(ctx, -1);
    }
    size_t sections = coef.length / 5;
    if (coef.length < 5 || coef.length % 5 != 0 ||
        sections > IIR_MAX_SECTIONS || buf.length == 0) {
        JS_FreeValue(ctx, coef.buffer);
        JS_FreeValue(ctx, buf.buffer);
        return JS_NewInt32(ctx, -2);
    }
    for (size_t s = 0; s < sections; s++) {
        const float *c = coef.data + s * 5;
        if (!isfinite(c[0]) || !isfinite(c[1]) || !isfinite(c[2]) ||
            !isfinite(c[3]) || !isfinite(c[4])) {
            JS_FreeValue(ctx, coef.buffer);
            JS_FreeValue(ctx, buf.buffer);
            return JS_NewInt32(ctx, -3);
        }
    }
    double z[2 * IIR_MAX_SECTIONS];
    for (size_t s = 0; s < sections; s++) { z[2 * s] = 0; z[2 * s + 1] = 0; }
    for (size_t i = 0; i < buf.length; i++) {
        double v = buf.data[i];
        for (size_t s = 0; s < sections; s++) {
            const float *c = coef.data + s * 5;
            double y = c[0] * v + z[2 * s];
            z[2 * s] = c[1] * v - c[3] * y + z[2 * s + 1];
            z[2 * s + 1] = c[2] * v - c[4] * y;
            v = y;
        }
        buf.data[i] = (float)v;
    }
    JS_FreeValue(ctx, coef.buffer);
    JS_FreeValue(ctx, buf.buffer);
    return JS_NewInt32(ctx, 0);
}

/* r247: stateful streaming biquad. The opaque state is a JS-owned
 * Float64Array(8): [b0,b1,b2,a1,a2,z1,z2,magic]. It holds no pointer, needs no
 * C-side registry and no destructor; a hot-reload runtime reset drops the JS
 * object and the next iirState() starts from zero. Float64 keeps z1/z2 in
 * double across chunk boundaries (Float32 z would leave ~2e-6 residual after
 * five 512-sample DC chunks; the double reference converges to 0). The handle
 * shape follows the lume.fft/imgscale/crypto/dsp family: a borrowed typed-array
 * view with negative return codes, not a JS opaque class object. */
#define IIR_STATE_SLOTS 8
#define IIR_STATE_MAGIC 247.0

typedef struct { JSValue buffer; double *data; size_t length; } double_view_t;

static int double_view(JSContext *ctx, JSValueConst value, double_view_t *out)
{
    if (JS_GetTypedArrayType(value) != JS_TYPED_ARRAY_FLOAT64) return -1;
    size_t offset, bytes, element, size;
    JSValue buffer = JS_GetTypedArrayBuffer(ctx, value, &offset, &bytes, &element);
    if (JS_IsException(buffer)) return -1;
    uint8_t *base = JS_GetArrayBuffer(ctx, &size, buffer);
    if (!base || element != sizeof(double) || offset > size || bytes > size - offset) {
        JS_FreeValue(ctx, buffer);
        return -1;
    }
    out->buffer = buffer;
    out->data = (double *)(void *)(base + offset);
    out->length = bytes / sizeof(double);
    return 0;
}

/* Validate a borrowed state view for 1..IIR_MAX_SECTIONS sections. Every
 * section carries its own magic in slot 7; a missing/bad tag or a length that
 * is not a positive multiple of 8 is -2 (layout), a wrong type is -1. Returns
 * the section count (>0) on success. */
static int iir_state_sections(JSContext *ctx, JSValueConst value, double_view_t *out)
{
    if (double_view(ctx, value, out)) return -1;
    size_t n = out->length;
    if (n < IIR_STATE_SLOTS || n % IIR_STATE_SLOTS != 0 ||
        n / IIR_STATE_SLOTS > IIR_MAX_SECTIONS) {
        JS_FreeValue(ctx, out->buffer);
        return -2;
    }
    for (size_t s = 0; s < n / IIR_STATE_SLOTS; s++) {
        if (out->data[s * IIR_STATE_SLOTS + 7] != IIR_STATE_MAGIC) {
            JS_FreeValue(ctx, out->buffer);
            return -2;
        }
    }
    return (int)(n / IIR_STATE_SLOTS);
}

/* iirState(sections?): one section by default. A cascade state is a single
 * Float64Array(8*sections) with the magic tag repeated once per section;
 * sections must be an integer in 1..IIR_MAX_SECTIONS or the call returns -3. */
static JSValue dsp_iir_state(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
    (void)this_val;
    int sections = 1;
    if (argc >= 1 && !JS_IsUndefined(argv[0])) {
        double requested;
        if (number_arg(ctx, argv[0], &requested) || !isfinite(requested) ||
            requested < 1.0 || requested > IIR_MAX_SECTIONS ||
            requested != (double)(int)requested) return JS_NewInt32(ctx, -3);
        sections = (int)requested;
    }
    size_t slots = (size_t)sections * IIR_STATE_SLOTS;
    JSValue buffer = JS_NewArrayBufferCopy(ctx, NULL, slots * sizeof(double));
    if (JS_IsException(buffer)) return buffer;
    size_t size;
    uint8_t *base = JS_GetArrayBuffer(ctx, &size, buffer);
    if (!base || size < slots * sizeof(double)) {
        JS_FreeValue(ctx, buffer);
        return JS_NewInt32(ctx, -3);
    }
    double *slots_data = (double *)(void *)base;
    for (size_t i = 0; i < slots; i++) slots_data[i] = 0.0;
    for (int s = 0; s < sections; s++)
        slots_data[s * IIR_STATE_SLOTS + 7] = IIR_STATE_MAGIC;
    JSValue view = JS_NewTypedArray(ctx, 1, &buffer, JS_TYPED_ARRAY_FLOAT64);
    JS_FreeValue(ctx, buffer);
    return view;
}

/* Shared body of iirInit (coef mandatory) and iirReset (coef optional).
 * A coef of length 5*K snapshots K sections; without coef only z1/z2 are
 * zeroed and the existing coefficients are kept. When both are present their
 * section counts must match, else -4 (the new cascade-only code). -1 type,
 * -2 state/coef length or magic, -4 section-count mismatch. */
static JSValue iir_init_reset(JSContext *ctx, int argc, JSValueConst *argv, int coef_required)
{
    double_view_t state;
    int rc = argc < 1 ? -1 : iir_state_sections(ctx, argv[0], &state);
    if (rc < 0) return JS_NewInt32(ctx, rc);
    int sections = rc;
    int has_coef = argc >= 2 && !JS_IsUndefined(argv[1]);
    if (!has_coef) {
        if (coef_required) {
            JS_FreeValue(ctx, state.buffer);
            return JS_NewInt32(ctx, -1);
        }
        for (int s = 0; s < sections; s++) {
            state.data[s * IIR_STATE_SLOTS + 5] = 0.0;
            state.data[s * IIR_STATE_SLOTS + 6] = 0.0;
        }
        JS_FreeValue(ctx, state.buffer);
        return JS_NewInt32(ctx, 0);
    }
    float_view_t coef;
    if (float_view(ctx, argv[1], &coef)) {
        JS_FreeValue(ctx, state.buffer);
        return JS_NewInt32(ctx, -1);
    }
    size_t k = coef.length / 5;
    if (coef.length < 5 || coef.length % 5 != 0 || k > IIR_MAX_SECTIONS) {
        JS_FreeValue(ctx, coef.buffer);
        JS_FreeValue(ctx, state.buffer);
        return JS_NewInt32(ctx, -2);
    }
    if ((int)k != sections) {
        JS_FreeValue(ctx, coef.buffer);
        JS_FreeValue(ctx, state.buffer);
        return JS_NewInt32(ctx, -4);
    }
    for (int s = 0; s < sections; s++) {
        for (int i = 0; i < 5; i++)
            state.data[s * IIR_STATE_SLOTS + i] = (double)coef.data[s * 5 + i];
        state.data[s * IIR_STATE_SLOTS + 5] = 0.0;
        state.data[s * IIR_STATE_SLOTS + 6] = 0.0;
    }
    JS_FreeValue(ctx, coef.buffer);
    JS_FreeValue(ctx, state.buffer);
    return JS_NewInt32(ctx, 0);
}

static JSValue dsp_iir_init(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
    (void)this_val;
    return iir_init_reset(ctx, argc, argv, 1);
}

/* iirReset(state[, coef]): the no-coef form is the genuine addition -- it
 * flushes z1/z2 without forcing the caller to retain the coefficient array
 * (iirInit always needs one). With coef it deliberately aliases iirInit so
 * the two entry points share one implementation rather than duplicate it. */
static JSValue dsp_iir_reset(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
    (void)this_val;
    return iir_init_reset(ctx, argc, argv, 0);
}

/* iirRun(state, buf): in-place DF2T with z persisted in state across calls.
 * A state of 8*N slots runs N cascaded sections: each sample passes through
 * section 0..N-1, the output of one feeding the next. z stays in double, only
 * the final sample crosses the Float32 boundary, so N=1 is bit-identical to
 * r247. Returns 0, -1 for a non-state/non-Float32Array type, -2 for a wrong
 * state/buf length or magic, -3 for non-finite coefficients or accumulators.
 * Both views stay held through the sample loop; no JS callback runs meanwhile. */
static JSValue dsp_iir_run(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv)
{
    (void)this_val;
    double_view_t state;
    int rc = argc < 1 ? -1 : iir_state_sections(ctx, argv[0], &state);
    if (rc < 0) return JS_NewInt32(ctx, rc);
    int sections = rc;
    float_view_t buf;
    if (argc < 2 || float_view(ctx, argv[1], &buf)) {
        JS_FreeValue(ctx, state.buffer);
        return JS_NewInt32(ctx, -1);
    }
    if (buf.length == 0) {
        JS_FreeValue(ctx, buf.buffer);
        JS_FreeValue(ctx, state.buffer);
        return JS_NewInt32(ctx, -2);
    }
    /* Bounded on-stack scratch, mirroring the single-section z1/z2 locals:
     * load once, run the whole buffer, store once. No heap allocation. */
    double z[2 * IIR_MAX_SECTIONS];
    for (int s = 0; s < sections; s++) {
        const double *c = state.data + s * IIR_STATE_SLOTS;
        z[2 * s] = c[5]; z[2 * s + 1] = c[6];
        if (!isfinite(c[0]) || !isfinite(c[1]) || !isfinite(c[2]) ||
            !isfinite(c[3]) || !isfinite(c[4]) ||
            !isfinite(z[2 * s]) || !isfinite(z[2 * s + 1])) {
            JS_FreeValue(ctx, state.buffer);
            JS_FreeValue(ctx, buf.buffer);
            return JS_NewInt32(ctx, -3);
        }
    }
    for (size_t i = 0; i < buf.length; i++) {
        double v = buf.data[i];
        for (int s = 0; s < sections; s++) {
            const double *c = state.data + s * IIR_STATE_SLOTS;
            double y = c[0] * v + z[2 * s];
            z[2 * s] = c[1] * v - c[3] * y + z[2 * s + 1];
            z[2 * s + 1] = c[2] * v - c[4] * y;
            v = y;
        }
        buf.data[i] = (float)v;
    }
    for (int s = 0; s < sections; s++) {
        state.data[s * IIR_STATE_SLOTS + 5] = z[2 * s];
        state.data[s * IIR_STATE_SLOTS + 6] = z[2 * s + 1];
    }
    JS_FreeValue(ctx, state.buffer);
    JS_FreeValue(ctx, buf.buffer);
    return JS_NewInt32(ctx, 0);
}

void lume_dsp_register(JSContext *ctx, JSValue lume)
{
    JSValue dsp = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, dsp, "rms", JS_NewCFunction(ctx, dsp_rms, "rms", 1));
    JS_SetPropertyStr(ctx, dsp, "peak", JS_NewCFunction(ctx, dsp_peak, "peak", 1));
    JS_SetPropertyStr(ctx, dsp, "goertzel", JS_NewCFunction(ctx, dsp_goertzel, "goertzel", 3));
    JS_SetPropertyStr(ctx, dsp, "iirCoef", JS_NewCFunction(ctx, dsp_iir_coef, "iirCoef", 5));
    JS_SetPropertyStr(ctx, dsp, "iirFilter", JS_NewCFunction(ctx, dsp_iir_filter, "iirFilter", 2));
    JS_SetPropertyStr(ctx, dsp, "iirState", JS_NewCFunction(ctx, dsp_iir_state, "iirState", 0));
    JS_SetPropertyStr(ctx, dsp, "iirInit", JS_NewCFunction(ctx, dsp_iir_init, "iirInit", 2));
    JS_SetPropertyStr(ctx, dsp, "iirReset", JS_NewCFunction(ctx, dsp_iir_reset, "iirReset", 2));
    JS_SetPropertyStr(ctx, dsp, "iirRun", JS_NewCFunction(ctx, dsp_iir_run, "iirRun", 2));
    JS_SetPropertyStr(ctx, lume, "dsp", dsp);
}
