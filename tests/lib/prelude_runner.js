// Shared host entry point: load the firmware's exact JS source, run an app,
// and retain the native message stream for harnesses and the browser simulator.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHash } = require('node:crypto');

const root = path.resolve(__dirname, '../..');
const scriptDir = path.join(root, 'firmware/components/lume-engine/prelude');
// The generator's SCRIPTS tuple is the single source of truth for the three
// prelude files. Node cannot import Python, so parse the literal tuple; a
// malformed or empty block fails loudly at load time instead of silently
// reading a stale list.
const generator = fs.readFileSync(
  path.join(root, 'firmware/components/lume-engine/gen_lume_scripts.py'), 'utf8');
const block = generator.match(/SCRIPTS\s*=\s*\(\n([\s\S]*?)^\)$/m);
if (!block) throw new Error('cannot parse SCRIPTS from gen_lume_scripts.py');
const filenames = {};
for (const m of block[1].matchAll(/["']([^"']+)["']\s*,\s*["']([^"']+)["']/g)) {
  filenames[m[1]] = m[2];
}
if (Object.keys(filenames).length === 0)
  throw new Error('SCRIPTS is empty in gen_lume_scripts.py');
function extract(name) {
  if (!Object.hasOwn(filenames, name)) throw new Error(`missing ${name}`);
  return fs.readFileSync(path.join(scriptDir, filenames[name]), 'utf8');
}
const prelude = extract('lume_prelude_js');
const demo = extract('lume_demo_js');
// Historical app guard harnesses compare the prelude with 3514c76. The C
// container changed in r186, so compare the extracted JS bytes instead.
// r204: re-pinned after the sanctioned Text/Canvas/Image radius fix.
// r221: re-pinned after the sanctioned Canvas singleBuffer opt-in.
// r257: re-pinned after the sanctioned Text ATTR_TEXT_COLOR addition.
// r302: re-pinned after the sanctioned lume.anim 'bg' attribute addition.
// r305: re-pinned after the sanctioned __gestureStep late-event dt clamp.
// r314: re-pinned after the sanctioned lume.anim JS-paced easing additions.
// r315: re-pinned after the sanctioned lume.anim sequence/stagger orchestration.
// r317: re-pinned after the LVGL-exact per-frame swipe gate (gesture_sum).
// r317c: re-pinned after translate* anim attrs and the hold/holdend drag stream.
// r318: re-pinned after keyframes().
// r319: re-pinned after component tokens, extend and transition intent.
// r320: re-pinned after the engine-side theme color crossfade.
// r328: re-pinned after lume.anim.easingCubicBezier() and function easing support.
// r330: re-pinned after lume.anim.easingSpring() spring physics easing factory.
function preludeChangesSince3514c76() {
  const hash = createHash('sha256').update(fs.readFileSync(path.join(scriptDir, 'prelude.js'))).digest('hex');
  return hash === '577ca974f28c8f9252bb46fd073636c9b17bb50ec0f8e7c87d126e7ae835ca62'
    ? [] : ['firmware/components/lume-engine/prelude/prelude.js'];
}

  function fftStub() {
    const isFloat32 = value => Object.prototype.toString.call(value) === '[object Float32Array]';
    const valid = n => n >= 2 && n <= 4096 && (n & (n - 1)) === 0;
    return {
      realfft(input, output = input) {
        if (!(isFloat32(input)) || !(isFloat32(output))) return -1;
        const n = input.length;
        if (!valid(n) || output.length !== n) return -2;
        if (output !== input) output.set(input);
        const im = new Float32Array(n);
        let j = 0;
        for (let i = 1; i < n; i++) {
          let bit = n >> 1;
          while (j & bit) { j ^= bit; bit >>= 1; }
          j ^= bit;
          if (i < j) { const tmp = output[i]; output[i] = output[j]; output[j] = tmp; }
        }
        for (let width = 2; width <= n; width <<= 1) {
          const angle = -2 * Math.PI / width;
          const stepRe = Math.cos(angle), stepIm = Math.sin(angle);
          for (let start = 0; start < n; start += width) {
            let twRe = 1, twIm = 0;
            for (let k = 0; k < width / 2; k++) {
              const a = start + k, b = a + width / 2;
              const vr = twRe * output[b] - twIm * im[b];
              const vi = twRe * im[b] + twIm * output[b];
              const ur = output[a], ui = im[a];
              output[a] = ur + vr; im[a] = ui + vi;
              output[b] = ur - vr; im[b] = ui - vi;
              const nextRe = twRe * stepRe - twIm * stepIm;
              twIm = twRe * stepIm + twIm * stepRe;
              twRe = nextRe;
            }
          }
        }
        const nyquist = output[n / 2];
        for (let k = n / 2 - 1; k > 0; k--) {
          output[2 * k] = output[k]; output[2 * k + 1] = im[k];
        }
        output[1] = nyquist;
        return 0;
      },
      magnitude(out, re, im) {
        if (!(isFloat32(out)) || !(isFloat32(re)) ||
            (im !== undefined && !(isFloat32(im)))) return -1;
        const split = im !== undefined, n = split ? re.length * 2 : re.length;
        if (!valid(n) || out.length !== n / 2 || (split && im.length !== re.length)) return -2;
        const overlaps = x => out.buffer === x.buffer &&
          out.byteOffset < x.byteOffset + x.byteLength && x.byteOffset < out.byteOffset + out.byteLength;
        if (overlaps(re) || (split && overlaps(im))) return -2;
        out[0] = Math.abs(re[0]);
        for (let k = 1; k < n / 2; k++)
          out[k] = Math.hypot(split ? re[k] : re[2 * k], split ? im[k] : re[2 * k + 1]);
        return 0;
      },
    };
  }

  function dspStub() {
    const isFloat32 = value => Object.prototype.toString.call(value) === '[object Float32Array]';
    const isFloat64 = value => Object.prototype.toString.call(value) === '[object Float64Array]';
    const MAX_SECTIONS = 32, MAGIC = 247;
    // -1 wrong type, -2 wrong length/layout/magic. Returns section count (>0).
    const stateSections = state => {
      if (!isFloat64(state)) return -1;
      const n = state.length / 8;
      if (n < 1 || n > MAX_SECTIONS || !Number.isInteger(n)) return -2;
      for (let s = 0; s < n; s++) if (state[s * 8 + 7] !== MAGIC) return -2;
      return n;
    };
    // Shared DF2T cascade. `state` null => stateless (source=coef, stride 5),
    // otherwise stateful (source=state, stride 8, z persisted per section).
    const runSections = (coef, state, buf) => {
      const source = state || coef, stride = state ? 8 : 5, n = source.length / stride;
      const z = new Array(n * 2).fill(0);
      if (state) for (let s = 0; s < n; s++) { z[2 * s] = state[s * 8 + 5]; z[2 * s + 1] = state[s * 8 + 6]; }
      for (let i = 0; i < buf.length; i++) {
        let v = buf[i];
        for (let s = 0; s < n; s++) {
          const c = s * stride, y = source[c] * v + z[2 * s];
          z[2 * s] = source[c + 1] * v - source[c + 3] * y + z[2 * s + 1];
          z[2 * s + 1] = source[c + 2] * v - source[c + 4] * y;
          v = y;
        }
        buf[i] = v;
      }
      if (state) for (let s = 0; s < n; s++) { state[s * 8 + 5] = z[2 * s]; state[s * 8 + 6] = z[2 * s + 1]; }
    };
    return {
      rms(buf) {
        if (!isFloat32(buf)) return -1;
        const n = buf.length;
        if (n === 0) return -2;
        let sum = 0;
        for (let i = 0; i < n; i++) sum += buf[i] * buf[i];
        return Math.sqrt(sum / n);
      },
      peak(buf) {
        if (!isFloat32(buf)) return -1;
        const n = buf.length;
        if (n === 0) return -2;
        let best = Math.abs(buf[0]), index = 0;
        for (let i = 1; i < n; i++) {
          const value = Math.abs(buf[i]);
          if (value > best) { best = value; index = i; }
        }
        return { peak: best, index };
      },
      goertzel(buf, freq, rate) {
        if (!isFloat32(buf)) return -1;
        const n = buf.length;
        if (n === 0) return -2;
        if (typeof freq !== 'number' || typeof rate !== 'number' ||
            !Number.isFinite(freq) || !Number.isFinite(rate) ||
            !(freq > 0) || !(rate > 0) || freq > rate / 2) return -3;
        const coeff = 2 * Math.cos(2 * Math.PI * freq / rate);
        let s1 = 0, s2 = 0;
        for (let i = 0; i < n; i++) {
          const s0 = buf[i] + coeff * s1 - s2;
          s2 = s1; s1 = s0;
        }
        let power = s1 * s1 + s2 * s2 - coeff * s1 * s2;
        if (power < 0) power = 0;
        return { power, magnitude: Math.sqrt(power) };
      },
      iirCoef(type, cutoff, rate, q, gainDb) {
        if (typeof type !== 'string') return -1;
        if (typeof cutoff !== 'number' || typeof rate !== 'number' ||
            !Number.isFinite(cutoff) || !Number.isFinite(rate) ||
            !(cutoff > 0) || !(rate > 0) || cutoff > rate / 2) return -3;
        const qv = q === undefined ? 1 / Math.SQRT2 : q;
        if (typeof qv !== 'number' || !Number.isFinite(qv) || !(qv > 0)) return -3;
        const hasGain = gainDb !== undefined;
        if (hasGain && (typeof gainDb !== 'number' || !Number.isFinite(gainDb))) return -3;
        if (type !== 'lowpass' && type !== 'highpass' && type !== 'bandpass' &&
            type !== 'notch' && type !== 'peaking') return -3;
        if (type === 'peaking') {
          if (!hasGain || gainDb === 0) return -3;
        } else if (hasGain) return -3;
        const w0 = 2 * Math.PI * cutoff / rate, cw = Math.cos(w0), alpha = Math.sin(w0) / (2 * qv);
        let b0, b1, b2, a0, a1 = -2 * cw, a2;
        if (type === 'peaking') {
          const A = Math.pow(10, gainDb / 40);
          b0 = 1 + alpha * A; b1 = -2 * cw; b2 = 1 - alpha * A;
          a0 = 1 + alpha / A; a2 = 1 - alpha / A;
        } else {
          a0 = 1 + alpha; a2 = 1 - alpha;
          if (type === 'lowpass') { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = b0; }
          else if (type === 'highpass') { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = b0; }
          else if (type === 'bandpass') { b0 = alpha; b1 = 0; b2 = -alpha; }
          else { b0 = 1; b1 = -2 * cw; b2 = 1; }
        }
        const out = new Float32Array(5);
        out[0] = b0 / a0; out[1] = b1 / a0; out[2] = b2 / a0; out[3] = a1 / a0; out[4] = a2 / a0;
        return Array.from(out).every(Number.isFinite) ? out : -3;
      },
      iirFilter(coef, buf) {
        if (!isFloat32(coef) || !isFloat32(buf)) return -1;
        const n = coef.length / 5;
        if (coef.length < 5 || coef.length % 5 !== 0 || n > MAX_SECTIONS || buf.length === 0) return -2;
        for (let i = 0; i < coef.length; i++) if (!Number.isFinite(coef[i])) return -3;
        runSections(coef, null, buf);
        return 0;
      },
      iirState(sections) {
        if (sections !== undefined && (!Number.isInteger(sections) || sections < 1 || sections > MAX_SECTIONS)) return -3;
        const n = sections === undefined ? 1 : sections, state = new Float64Array(8 * n);
        for (let s = 0; s < n; s++) state[s * 8 + 7] = MAGIC;
        return state;
      },
      iirInit(state, coef) {
        const n = stateSections(state);
        if (n < 0) return n;
        if (!isFloat32(coef)) return -1;
        const k = coef.length / 5;
        if (coef.length < 5 || coef.length % 5 !== 0 || k > MAX_SECTIONS) return -2;
        if (k !== n) return -4;
        for (let s = 0; s < n; s++) {
          for (let i = 0; i < 5; i++) state[s * 8 + i] = coef[s * 5 + i];
          state[s * 8 + 5] = 0; state[s * 8 + 6] = 0;
        }
        return 0;
      },
      iirReset(state, coef) {
        const n = stateSections(state);
        if (n < 0) return n;
        if (coef === undefined) {
          for (let s = 0; s < n; s++) { state[s * 8 + 5] = 0; state[s * 8 + 6] = 0; }
          return 0;
        }
        if (!isFloat32(coef)) return -1;
        const k = coef.length / 5;
        if (coef.length < 5 || coef.length % 5 !== 0 || k > MAX_SECTIONS) return -2;
        if (k !== n) return -4;
        for (let s = 0; s < n; s++) {
          for (let i = 0; i < 5; i++) state[s * 8 + i] = coef[s * 5 + i];
          state[s * 8 + 5] = 0; state[s * 8 + 6] = 0;
        }
        return 0;
      },
      iirRun(state, buf) {
        const n = stateSections(state);
        if (n < 0) return n;
        if (!isFloat32(buf)) return -1;
        if (buf.length === 0) return -2;
        for (let s = 0; s < n; s++)
          for (let i = 0; i < 7; i++) if (!Number.isFinite(state[s * 8 + i])) return -3;
        runSections(null, state, buf);
        return 0;
      },
    };
  }

  function imgscaleStub() {
    const isU16 = value => Object.prototype.toString.call(value) === '[object Uint16Array]';
    const MAX = 16384, FP = 256;
    const axisNearest = (d, dsize, ssize) => {
      let pos = Math.floor((2 * d + 1) * ssize / (2 * dsize));
      return pos < 0 ? 0 : pos >= ssize ? ssize - 1 : pos;
    };
    const axisBilinear = (d, dsize, ssize) => {
      let pos = Math.floor((2 * d + 1) * ssize * FP / (2 * dsize)) - FP / 2;
      const hi = (ssize - 1) * FP;
      return pos < 0 ? 0 : pos > hi ? hi : pos;
    };
    const lerp = (p00, p10, p01, p11, fx, fy) => {
      const gx = FP - fx, gy = FP - fy;
      const w00 = gx * gy, w10 = fx * gy, w01 = gx * fy, w11 = fx * fy;
      const ch = (shift, mask) => {
        const v = (((p00 >> shift) & mask) * w00 + ((p10 >> shift) & mask) * w10 +
          ((p01 >> shift) & mask) * w01 + ((p11 >> shift) & mask) * w11 + 32768) >> 16;
        return v < 0 ? 0 : v > mask ? mask : v;
      };
      return ((ch(11, 31) << 11) | (ch(5, 63) << 5) | ch(0, 31)) & 0xffff;
    };
    return {
      scale(src, sw, sh, dst, dw, dh, mode) {
        if (!isU16(src) || !isU16(dst)) return -1;
        if (mode !== undefined && mode !== 'nearest' && mode !== 'bilinear') return -1;
        const [swi, shi, dwi, dhi] = [sw, sh, dw, dh].map(d => Number(d));
        if ([swi, shi, dwi, dhi].some(d => !Number.isInteger(d) || d < 1 || d > MAX)) return -2;
        if (swi > src.length || shi > Math.floor(src.length / swi) ||
            dwi > dst.length || dhi > Math.floor(dst.length / dwi)) return -2;
        const overlap = src.buffer === dst.buffer &&
          src.byteOffset < dst.byteOffset + dwi * dhi * 2 &&
          dst.byteOffset < src.byteOffset + swi * shi * 2;
        const inPlace = src.buffer === dst.buffer && src.byteOffset === dst.byteOffset &&
          swi === dwi && shi === dhi;
        if (overlap && !inPlace) return -2;
        const bilinear = mode === 'bilinear';
        for (let y = 0; y < dhi; y++) {
          if (!bilinear) {
            const sy = axisNearest(y, dhi, shi);
            for (let x = 0; x < dwi; x++) dst[y * dwi + x] = src[sy * swi + axisNearest(x, dwi, swi)];
          } else {
            const sy = axisBilinear(y, dhi, shi);
            const y0 = sy >> 8, fy = sy & 255, y1 = Math.min(y0 + 1, shi - 1);
            for (let x = 0; x < dwi; x++) {
              const sx = axisBilinear(x, dwi, swi);
              const x0 = sx >> 8, fx = sx & 255, x1 = Math.min(x0 + 1, swi - 1);
              dst[y * dwi + x] = lerp(src[y0 * swi + x0], src[y0 * swi + x1],
                src[y1 * swi + x0], src[y1 * swi + x1], fx, fy);
            }
          }
        }
        return 0;
      },
    };
  }

  // r137: JS mirror of firmware/components/lume-engine/lume_math.c. This is the
  // only lume namespace that signals failure by THROWING (TypeError for a
  // non-Float32Array view, RangeError for a length mismatch) instead of a
  // negative return code. A Float32Array write rounds once after double
  // arithmetic, which is exactly the C (float) cast, so no fround is needed;
  // subarray byteOffsets are honoured by native typed-array indexing just as
  // float_view() takes the pointer at base+offset. Options.math may inject
  // overrides (harnesses inject throwing stubs to exercise app try/catch).
  function mathStub(options = {}) {
    const isF32 = value => Object.prototype.toString.call(value) === '[object Float32Array]';
    return {
      vecAdd(a, b) {
        if (!isF32(a) || !isF32(b)) throw new TypeError('expected Float32Array');
        if (a.length !== b.length) throw new RangeError('Float32Array lengths differ');
        for (let i = 0; i < a.length; i++) a[i] += b[i];
        return a;
      },
      vecScale(a, scale) {
        scale = Number(scale);
        if (!isF32(a)) throw new TypeError('expected Float32Array');
        for (let i = 0; i < a.length; i++) a[i] = a[i] * scale;
        return a;
      },
      dot(a, b) {
        if (!isF32(a) || !isF32(b)) throw new TypeError('expected Float32Array');
        if (a.length !== b.length) throw new RangeError('Float32Array lengths differ');
        let sum = 0;
        for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
        return sum;
      },
      integrate(acc, vx, vy, dt) {
        dt = Number(dt);
        if (!isF32(acc) || !isF32(vx) || !isF32(vy)) throw new TypeError('expected Float32Array');
        if (vx.length !== vy.length || acc.length !== vx.length * 2)
          throw new RangeError('acc must have twice as many elements as vx and vy');
        for (let i = 0; i < vx.length; i++) {
          vx[i] = vx[i] + acc[2 * i] * dt;
          vy[i] = vy[i] + acc[2 * i + 1] * dt;
        }
        return undefined;
      },
      ...(options.math || {}),
    };
  }

// No PNG/JPEG decoder in the host stub: deterministic RGB565 pattern with the
// same shape/marshalling contract as the native lume.image.decode binding.
function imageDecodeStub() {
  const isAB = v => Object.prototype.toString.call(v) === '[object ArrayBuffer]';
  const dim = d => Number.isInteger(d) && d >= 1 && d <= 16384;
  return (bytes, maxW, maxH) => {
    if (!isAB(bytes) || bytes.byteLength === 0) return -2;
    const hasW = maxW !== undefined && maxW !== null;
    const hasH = maxH !== undefined && maxH !== null;
    if (hasW !== hasH) return -1;
    if (hasW && (!dim(maxW) || !dim(maxH))) return -2;
    const w = hasW ? maxW : 1, h = hasH ? maxH : 1;
    const pixels = new Uint16Array(w * h);
    for (let i = 0; i < pixels.length; i++)
      pixels[i] = (((i * 7) & 31) << 11) | (((i * 11) & 63) << 5) | ((i * 13) & 31);
    return {width: w, height: h, pixels};
  };
}

function runApp(script, options = {}) {
  const messages = [];
  let nextId = 0, token = 0;
  const emit = (...message) => { messages.push(message); options.onMessage?.(message); };
  const files = options.files || { '/': ['demo.txt', 'photos'], '/photos/': ['image.raw'] };
  const Fs = {
    mounted: () => true,
    list: p => [...(files[p] || [])],
    exists: p => p in files || (!p.endsWith('/') && Object.values(files).some(a => a.includes(p.split('/').at(-1)))),
    remove: p => { const dir = p.slice(0, p.lastIndexOf('/') + 1); files[dir] = (files[dir] || []).filter(n => n !== p.slice(dir.length)); return 0; },
    read: () => -2, write: () => -2, append: () => -2, mkdir: () => 0,
    readBinary: () => -2,
  };
  // r30 multi-app store stand-in: options.apps = { id: {label,icon,color} }.
  const installedApps = { ...(options.apps || {}) };
  let currentApp = options.currentApp || '';
  let bootPin = options.bootPin || '';
  // r91: mbedTLS does not exist in the host prelude. Keep the lume.crypto
  // shape and return -3 (internal/unsupported) for sha256/hmacSha256/crc32/
  // aesCtr; r332 adds contract-equivalent md5/sha1 backed by node:crypto.
  // Pass options.crypto to inject or override any member.
  function cryptoStub() {
    const unsupported = name => () => {
      options.onWarn?.(`lume.crypto.${name} unsupported in host (no mbedTLS); returning -3`);
      return -3;
    };
    const isTypedArray = v =>
      ArrayBuffer.isView(v) && Object.prototype.toString.call(v) !== '[object DataView]';
    const isUint8 = v => Object.prototype.toString.call(v) === '[object Uint8Array]';
    const isUint32 = v => Object.prototype.toString.call(v) === '[object Uint32Array]';
    const digest = (alg, minLen) => (data, out) => {
      if (!isTypedArray(data) || !isUint8(out)) return -1;
      if (out.byteLength < minLen) return -2;
      const src = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      const dst = new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
      const d = createHash(alg).update(src).digest();
      for (let i = 0; i < minLen; i++) dst[i] = d[i];
      return 0;
    };
    // r334: streaming digestInit/Update/Final backed by node:crypto with the
    // exact 16-slot pool and Uint32Array(4) handle contract of lume_crypto.c.
    const DIGEST_SLOTS = 16;
    const DIGEST_MAGIC = 0x4C554D44;
    const DIGEST_SIZES = { sha256: 32, md5: 16, sha1: 20 };
    const pool = Array.from({ length: DIGEST_SLOTS }, () => ({ active: false, gen: 0, size: 0, hash: null }));
    let nextGen = 0;
    function resolveHandle(h) {
      if (!isUint32(h) || h.length !== 4 || h[0] !== DIGEST_MAGIC) return { err: -1 };
      const idx = h[1], gen = h[2], state = h[3];
      if (idx >= DIGEST_SLOTS || gen === 0) return { err: -1 };
      if (state === 0) return { err: -6 };
      if (state !== 1) return { err: -1 };
      const slot = pool[idx];
      if (!slot.active || slot.gen !== gen) return { err: -6 };
      return { err: 0, slot };
    }
    function digestInit(alg) {
      if (typeof alg !== 'string' || !Object.prototype.hasOwnProperty.call(DIGEST_SIZES, alg)) return -1;
      const idx = pool.findIndex(s => !s.active);
      if (idx < 0) return -5;
      nextGen = (nextGen + 1) >>> 0;
      if (nextGen === 0) nextGen = 1;
      pool[idx] = { active: true, gen: nextGen, size: DIGEST_SIZES[alg], hash: createHash(alg) };
      return new Uint32Array([DIGEST_MAGIC, idx, nextGen, 1]);
    }
    function digestUpdate(h, chunk) {
      const r = resolveHandle(h);
      if (r.err !== 0) return r.err;
      if (!isTypedArray(chunk)) return -1;
      if (chunk.byteLength > 0) {
        r.slot.hash.update(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength));
      }
      return 0;
    }
    function digestFinal(h, out) {
      const r = resolveHandle(h);
      if (r.err !== 0) return r.err;
      if (!isUint8(out)) return -1;
      if (out.byteLength < r.slot.size) return -2;
      const d = r.slot.hash.digest();
      const dst = new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
      const sz = r.slot.size;
      r.slot.active = false;
      r.slot.hash = null;
      r.slot.size = 0;
      h[3] = 0;
      for (let i = 0; i < sz; i++) dst[i] = d[i];
      return 0;
    }
    return {
      sha256: unsupported('sha256'),
      md5: digest('md5', 16),
      sha1: digest('sha1', 20),
      digestInit,
      digestUpdate,
      digestFinal,
      hmacSha256: unsupported('hmacSha256'),
      crc32: unsupported('crc32'),
      aesCtr: unsupported('aesCtr'),
      ...(options.crypto || {}),
    };
  }
  // r331: pure-JS RFC 4648 base64 matching the native C contract in
  // firmware/components/lume-crypto/lume_crypto.c (and website/playground/runtime.js).
  // Pure computation with no hardware dependency; pass options.base64 to override.
  function base64Stub() {
    const B64_ENC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
    const MAX_ENCODE_INPUT = 0x5FFFFFFD;
    const MAX_DECODE_INPUT = 8 * 1024 * 1024;
    const isTypedArray = v =>
      ArrayBuffer.isView(v) && Object.prototype.toString.call(v) !== '[object DataView]';
    const isUint8 = v => Object.prototype.toString.call(v) === '[object Uint8Array]';
    const asBytes = v => new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
    const overlaps = (a, b) =>
      a.buffer === b.buffer &&
      a.byteOffset < b.byteOffset + b.byteLength &&
      b.byteOffset < a.byteOffset + a.byteLength;
    const b64Val = (c, urlSafe) => {
      if (c >= 65 && c <= 90) return c - 65;
      if (c >= 97 && c <= 122) return c - 71;
      if (c >= 48 && c <= 57) return c + 4;
      if (c === 43) return 62;
      if (c === 47) return 63;
      if (urlSafe) {
        if (c === 45) return 62;
        if (c === 95) return 63;
      }
      return -1;
    };
    const decodeBytes = (srcLen, readByte, out, urlSafe) => {
      if (srcLen > MAX_DECODE_INPUT) return -2;
      const q = [0, 0, 0, 0];
      let qlen = 0, pad = 0, o = 0, overflow = false;
      for (let i = 0; i < srcLen; i++) {
        const c = readByte(i);
        if (c === 32 || c === 9 || c === 13 || c === 10) continue;
        if (c === 61) {
          if (pad === 0) {
            if (qlen < 2) return -2;
            pad = 1;
          } else if (pad === 1 && qlen === 2) {
            pad = 2;
          } else {
            return -2;
          }
          continue;
        }
        const v = b64Val(c, urlSafe);
        if (v < 0) return -1;
        if (pad > 0) return -2;
        q[qlen++] = v;
        if (qlen === 4) {
          if (overflow || o + 3 > out.length) {
            overflow = true;
          } else {
            out[o++] = ((q[0] << 2) | (q[1] >> 4)) & 255;
            out[o++] = (((q[1] & 15) << 4) | (q[2] >> 2)) & 255;
            out[o++] = (((q[2] & 3) << 6) | q[3]) & 255;
          }
          qlen = 0;
        }
      }
      if (qlen === 1) return -2;
      if (pad > 0 && qlen + pad !== 4) return -2;
      if (qlen === 2) {
        if (overflow || o + 1 > out.length) overflow = true;
        else out[o++] = ((q[0] << 2) | (q[1] >> 4)) & 255;
      } else if (qlen === 3) {
        if (overflow || o + 2 > out.length) overflow = true;
        else {
          out[o++] = ((q[0] << 2) | (q[1] >> 4)) & 255;
          out[o++] = (((q[1] & 15) << 4) | (q[2] >> 2)) & 255;
        }
      }
      return overflow ? -3 : o;
    };
    return {
      encodedLength(n) {
        if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > MAX_ENCODE_INPUT) return -1;
        return n === 0 ? 0 : Math.floor((n + 2) / 3) * 4;
      },
      encode(src, out) {
        if (!isTypedArray(src) || !isUint8(out)) return -1;
        const bytes = asBytes(src);
        const len = bytes.length;
        if (len === 0) return 0;
        if (len > MAX_ENCODE_INPUT) return -2;
        const needed = Math.floor((len + 2) / 3) * 4;
        if (out.length < needed) return -3;
        if (overlaps(bytes, out)) return -2;
        let i = 0, o = 0;
        while (i + 3 <= len) {
          const v = (bytes[i] << 16) | (bytes[i + 1] << 8) | bytes[i + 2];
          out[o++] = B64_ENC.charCodeAt((v >>> 18) & 63);
          out[o++] = B64_ENC.charCodeAt((v >>> 12) & 63);
          out[o++] = B64_ENC.charCodeAt((v >>> 6) & 63);
          out[o++] = B64_ENC.charCodeAt(v & 63);
          i += 3;
        }
        const rem = len - i;
        if (rem === 1) {
          const v = bytes[i] << 16;
          out[o++] = B64_ENC.charCodeAt((v >>> 18) & 63);
          out[o++] = B64_ENC.charCodeAt((v >>> 12) & 63);
          out[o++] = 61;
          out[o++] = 61;
        } else if (rem === 2) {
          const v = (bytes[i] << 16) | (bytes[i + 1] << 8);
          out[o++] = B64_ENC.charCodeAt((v >>> 18) & 63);
          out[o++] = B64_ENC.charCodeAt((v >>> 12) & 63);
          out[o++] = B64_ENC.charCodeAt((v >>> 6) & 63);
          out[o++] = 61;
        }
        return o;
      },
      decode(src, out, opts) {
        let urlSafe = false;
        if (opts !== undefined && opts !== null) {
          if (typeof opts !== 'object' || Array.isArray(opts)) return -1;
          let us;
          try { us = opts.urlSafe; } catch (_) { return -1; }
          if (us !== undefined) {
            if (typeof us !== 'boolean') return -1;
            urlSafe = us;
          }
        }
        if (!isUint8(out)) return -1;
        if (typeof src === 'string') {
          return decodeBytes(src.length, i => {
            const code = src.charCodeAt(i);
            return code < 128 ? code : 255;
          }, out, urlSafe);
        }
        if (!isTypedArray(src)) return -1;
        const bytes = asBytes(src);
        if (bytes.length > 0 && !(bytes.buffer === out.buffer && bytes.byteOffset === out.byteOffset) && overlaps(bytes, out)) {
          return -2;
        }
        return decodeBytes(bytes.length, i => bytes[i], out, urlSafe);
      },
      ...(options.base64 || {}),
    };
  }
  // r92/r335: no synchronous DEFLATE codec is wired into the host prelude. Keep
  // the lume.compress shape and return -3 (unsupported); pass options.compress
  // to inject an implementation. The authoritative path is the native build.
  function compressStub() {
    return {
      inflate: () => {
        options.onWarn?.('lume.compress.inflate unsupported in host (no native inflate); returning -3');
        return -3;
      },
      deflate: () => {
        options.onWarn?.('lume.compress.deflate unsupported in host (no native deflate); returning -3');
        return -3;
      },
      ...(options.compress || {}),
    };
  }
  const lume = {
    fft: fftStub(),
    dsp: dspStub(),
    imgscale: imgscaleStub(),
    math: mathStub(options),
    crypto: cryptoStub(),
    base64: base64Stub(),
    compress: compressStub(),
    // r96: no real OTA channel in the host runner; status() mirrors net.otaStatus.
    ota: {
      status: () => ({ running: false, wifiReady: false, tokenReady: false, hmac: true, port: 8765, token: '' }),
      setToken: () => -3,
    },
    createNode: (kind, parent = 0, width = 0, height = 0, flags = 0) => { const id = ++nextId; if (flags) emit('create', id, kind, parent, width, height, flags); else emit('create', id, kind, parent, width, height); return id; },
    setAttr: (id, attr, value) => emit('attr', id, attr, value),
    removeChild: id => emit('remove', id),
    setPressEvent: id => emit('press', id),
    setGestureEvent: id => emit('gesture', id),
    canvasDraw: (...args) => emit('draw', ...args),
    canvasBatch: (id, lines) => emit('batch', id, [...lines]),
    // Retained paths: DEFINE uploads geometry once, DRAW replays it in C.
    canvasPathDefine: (id, path, lines) => emit('pathDefine', id, path, [...lines]),
    canvasPathDraw: (id, path, dx, dy) => emit('pathDraw', id, path, dx, dy),
    // r81 retained sprites: DEFINE uploads RGB565 pixels once, DRAW replays.
    canvasSpriteDefine: (id, sprite, w, h, px) => emit('spriteDefine', id, sprite, w, h, [...px]),
    canvasSpriteDraw: (id, sprite, dx, dy, flip) => emit('spriteDraw', id, sprite, dx, dy, flip),
    // Same arity as the native: (id) for a full canvas, (id, x, y, w, h) for a
    // dirty rect. Harnesses rely on the rect to check the redraw budget.
    canvasInvalidate: (...args) => emit('invalidate', ...args),
    nativeAnimate: (...args) => { emit('animate', ...args); return ++token; },
    nativeAnimateCancel: (...args) => emit('cancelAnimate', ...args),
    // r128: _nowMs is monotonic uptime on the device; in the host it is the
    // wall clock too. _systemTime is the unix-ms wall clock -- the host has a
    // real clock already, so no fake 1970 value is needed here.
    _systemTime: () => Date.now(),
    // r177: no board on the host; harnesses inject a string via options.board,
    // otherwise the honest fixed id below (matches the .d.ts documented value).
    _systemBoard: () => (options.board === undefined ? 'host-stub' : options.board),
    // No WiFi radio or SNTP daemon in the host: mirror the device's -3
    // "WiFi not connected" state error. Harnesses can assert this contract.
    _systemSetTimeNtp: (server, timeoutMs) => -3,
    _nowMs: () => Date.now(), log: (...args) => options.onLog?.(...args),
    warn: (...args) => options.onWarn?.(...args),
    // Host-side IMU stand-in: read() returns null (no sensor) unless a harness
    // injects samples, mirroring the native failure contract.
    imu: { read: () => null, ...(options.imu || {}) },
    pmic: {
      battPercent: () => 80, battVoltageMv: () => 3980, vbusVoltageMv: () => 5020,
      usbConnected: () => 1, chargingStatus: () => 2, dieTempRaw: () => 6900,
      powerOff: () => 0,
    },
    power: { _sleepNow: () => 0, _wake: () => 0 },
    net: {
      DISCONNECTED: 0, CONNECTING: 1, CONNECTED: 2, GOT_IP: 3,
      init: () => 0, deinit: () => 0, connect: () => 0, disconnect: () => 0,
      status: () => ({ state: 0, ip: null }),
      otaStatus: () => ({ running: false, wifiReady: false, tokenReady: false, hmac: true, port: 8765, token: '' }),
      httpGet: () => -3,
      ws: { _connect: () => -3, _send: () => -1, _close: () => -1 },
      // r71 local web server natives (mock C layer); harnesses override via
      // options.net.web. The prelude adds public start/stop/on/url on top.
      web: { _start: () => 0, _stop: () => 0, _url: () => null },
      // Host-side scan stand-in (no radio): two fake APs, RSSI-sorted.
      scan: () => [
        { ssid: 'Demo-AP', rssi: -42, auth: 3 },
        { ssid: 'OpenNet', rssi: -60, auth: 0 },
      ],
      httpRequest: () => -3,
      ...(options.net || {}),
    },
    // Host-side BLE stand-in: no radio, no stack. Harnesses can override any
    // method with options.ble (see tests/ble.js); the simulator uses these.
    ble: {
      IDLE: 0, ADVERTISING: 1, CONNECTED: 2, MAX_PAYLOAD: 20,
      init: () => 0, start: () => 0, stop: () => 0,
      status: () => ({ state: 1, connected: false, subscribed: false, mtu: 23, pending: 0 }),
      write: () => 0, read: () => null,
      ...(options.ble || {}),
    },
    storage: {
      Fs, mounted: () => true,
      kv: { set: () => 0, get: () => null, remove: () => 0, keys: () => [], clear: () => 0,
            ...(options.kv || {}) },
    },
    // Host-side multi-app stand-in. list()/meta() mirror the native contract
    // (meta returns the JSON text, -4 when absent); launch()/home() only RECORD
    // the request — the host harness never tears a runtime down.
    apps: {
      list: () => Object.keys(installedApps),
      meta: id => (id in installedApps ? JSON.stringify(installedApps[id]) : -4),
      current: () => currentApp,
      setBoot: id => {
        if (typeof id !== 'string' ||
            (id !== '' && !/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,30}$/.test(id))) return -5;
        if (options.setBootStatus != null) return options.setBootStatus;
        bootPin = id;
        emit('setBoot', id);
        return 0;
      },
      launch: id => { emit('launch', id); currentApp = id; options.onLaunch?.(id); return 0; },
      home: () => { emit('home'); currentApp = ''; return 0; },
      remove: id => {
        if (!(id in installedApps)) return -4;
        delete installedApps[id];
        return 0;
      },
      mounted: () => true,
    },
    gpio: {
      setPin: () => 0, write: () => 0, read: () => 1, toggle: () => 0,
      pwmAttach: () => 0, pwmDuty: () => 0, pwmFree: () => 0,
    },
    // Host-side ADC1 stand-in (no real sampling): config succeeds, readRaw is
    // a mid-scale 12-bit sample and readMv an arbitrary calibrated value.
    // Harnesses override any method with options.adc to inject error codes /
    // custom measurements (mirrors the gpio/imu stub spread convention).
    adc: {
      config: () => 0, readRaw: () => 2048, readMv: () => 1650, free: () => 0,
      ...(options.adc || {}),
    },
    image: { sizeOf: bytes => -1, decode: imageDecodeStub(),
      _setSource: (id, bytes, width, height) => -1, ...(options.image || {}) },
    audio: {
      play: () => 0, record: () => -3, setVolume: () => 0, stop: () => 0,
      playStream: () => 0, streamFinished: () => true,
      streamPause: () => 0, streamReset: () => 0,
      mp3: {
        list: path => path === '/music' ? ['demo-one.mp3', 'demo-two.mp3'] : -2,
        open: () => 0, close: () => 0,
        seekMs: () => 0,
        decode: () => ({pcm:new ArrayBuffer(4608),samples:1152,
          sampleRate:44100,channels:2,bitrateKbps:128,
          byteOffset:1024,fileBytes:65536}),
        id3v1: p => ({title:p.includes('one') ? 'Demo One' : 'Demo Two',artist:'Lume Demo'}),
        id3v2: () => null,
        apic: () => null,
        readText: () => '[00:00.00]First line\n[00:01.00]Second line\n[00:02.00]Third line',
      },
      ...(options.audio || {}),
    },
  };
  // Mirror the native global injected after bindings and before prelude eval.
  // The simulator uses this runner too; tests may supply another board size.
  const __lumeScreen = options.screen || { w: 480, h: 480 };
  // DataView is a QuickJS built-in on the board and the PCM beeps use it; the
  // host context must provide it or an app's tick path throws only on host.
  // Uint16Array is injected so stub-produced typed arrays (lume.image.decode /
  // imgscale results) share a constructor with the app's instanceof checks.
  const ctx = vm.createContext({ lume, Fs, console, setTimeout, clearTimeout, ArrayBuffer, DataView, Uint8Array, Uint16Array, __lumeScreen });
  vm.runInContext(prelude, ctx, { filename: 'lume_prelude.js' });
  vm.runInContext(script, ctx, { filename: options.filename || 'app.js' });
  return {
    messages, ctx, lume,
    bootPin: () => bootPin,
    press: id => vm.runInContext(`__lume_dispatchPress(${Number(id)})`, ctx),
    scroll: (id, y) => vm.runInContext(`__lume_dispatchScroll(${Number(id)},${Number(y)})`, ctx),
    gesture: (id, kind, x, y, t, dir = 0, cancelled = 0) =>
      vm.runInContext(`__lume_dispatchGesture(${[id,kind,x,y,t,dir,cancelled].map(Number).join(',')})`, ctx),
    removed: id => vm.runInContext(`__lume_dispatchRemove(${Number(id)})`, ctx),
  };
}
module.exports = { extract, prelude, demo, runApp, preludeChangesSince3514c76 };
