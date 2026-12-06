/* Browser host based on tests/lib/prelude_runner.js. Hardware APIs return host stand-ins. */
(function (global) {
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

  // r241: the browser has no outbound HTTP path to the model endpoint. Keep the
  // lume.net.httpRequest shape, but answer the DeepSeek chat endpoint with a
  // local, explicitly-labelled demo reply so examples/ai_chat can run. Every
  // other URL keeps the old -3 (unsupported) contract. Harnesses override the
  // whole method with options.net.httpRequest (see tests/ai_chat.js).
  function httpRequestStub(options = {}) {
    return request => {
      if (request && request.url === 'https://api.deepseek.com/chat/completions') {
        let messages = [];
        try { messages = JSON.parse(request.body).messages || []; } catch (e) { /* malformed body: echo nothing */ }
        let last = '';
        for (const m of messages) {
          if (m && m.role === 'user' && typeof m.content === 'string') last = m.content;
        }
        return { status: 200, truncated: false, body: JSON.stringify({ choices: [
          { message: { content: 'demo answer: ' + last }, finish_reason: 'stop' },
        ], usage: { total_tokens: 0 } }) };
      }
      options.onWarn?.('lume.net.httpRequest unsupported in browser (no network); returning -3');
      return -3;
    };
  }

  // r243: browser mirror of the firmware's WebSocket client (lume.net.ws,
  // see runtime/types/lume.d.ts:1014-1031 and the firmware prelude's
  // __lume_dispatchWS wrapper). No sockets in the browser: an in-memory
  // connection table plus an echo engine, enabled only by the scoped ws_echo
  // demo preset. The prelude owns the public connect/send/close wrappers and
  // delivers every callback through __lume_dispatchWS; createSession injects
  // that dispatcher as _dispatch right after prelude eval (see below).
  // Honest default: _connect returns -3 (no real TCP) until a demo opts in.
  // Harnesses can drive the same surface with options.net.wsEcho / net.ws.
  function wsStub(options = {}) {
    const netOpts = options.net || {};
    const echoEnabled = netOpts.wsEcho === true;
    const connections = new Map();        // id -> {url, headers}
    let nextId = 0;
    const isAB = value => Object.prototype.toString.call(value) === '[object ArrayBuffer]';
    const stub = {
      // Native: lume_net_ws_connect(url, headers, &id) -> 0 / negative code.
      // The prelude has already validated the URL and folded headers into a
      // CRLF string; validate again for direct/stub-level callers.
      _connect(url, headers) {
        if (!echoEnabled) return -3;
        if (typeof url !== 'string' || !/^wss?:\/\//.test(url)) return -1;
        if (headers !== undefined && typeof headers !== 'string') return -1;
        if (connections.size >= 2) return -1;   // firmware contract: at most 2
        const id = nextId++;
        connections.set(id, { url, headers: headers || '' });
        // Defer the open event so the prelude has registered __wsPeers[id]
        // before the callback and onOpen are delivered.
        setTimeout(() => {
          if (connections.has(id)) stub._dispatch(id, 1, null);
        }, 0);
        return id;
      },
      // Echo text/binary frames back to this connection's onMessage. Async to
      // simulate a network round trip and to stay off the caller's stack.
      _send(id, data) {
        if (!connections.has(id)) return -1;
        if (typeof data !== 'string' && !isAB(data)) return -1;
        setTimeout(() => {
          if (connections.has(id)) stub._dispatch(id, 2, data);
        }, 0);
        return 0;
      },
      _close(id) {
        if (!connections.has(id)) return -1;
        connections.delete(id);
        setTimeout(() => stub._dispatch(id, 3, null), 0);
        return 0;
      },
      _dispatch: () => null,              // replaced after prelude eval
      // Demo-only introspection (not part of the .d.ts contract).
      _size: () => connections.size,
    };
    return stub;
  }

  // r242: browser mirror of the firmware's tiny LAN web server (lume.net.web,
  // see runtime/types/lume.d.ts and firmware/components/lume-engine/prelude/
  // prelude.js:141-218). No sockets in the browser: an in-memory route table
  // plus a demo HTTP engine that the host harness can drive via _request().
  // start/stop/on/url mirror the documented return codes exactly; url() is
  // GOT_IP-gated so an unprepared session never advertises a fake address.
  // Harnesses can override any method with options.web (see tests/web_config.js).
  function webStub(options = {}) {
    const routes = new Map();          // "METHOD /path" -> handler (last wins)
    const order = [];                  // registration order, for the welcome page
    let running = false, port = 8080, token = null;
    // The demo network state is whatever the scoped preset injects via
    // options.net.status; the default stays DISCONNECTED (no fake IP).
    const demoStatus = () => {
      try {
        const st = (options.net && typeof options.net.status === 'function')
          ? options.net.status() : null;
        return st && typeof st === 'object' ? st : { state: 0, ip: null };
      } catch (e) { return { state: 0, ip: null }; }
    };
    const netState = () => demoStatus().state;
    const netIp = () => demoStatus().ip;
    const parseQuery = qs => {
      const out = {};
      if (typeof qs !== 'string' || !qs) return out;
      for (const part of qs.split('&')) {
        if (!part) continue;
        const eq = part.indexOf('=');
        let k = eq < 0 ? part : part.slice(0, eq);
        let v = eq < 0 ? '' : part.slice(eq + 1);
        try {
          k = decodeURIComponent(k.replace(/\+/g, ' '));
          v = decodeURIComponent(v.replace(/\+/g, ' '));
          out[k] = v;
        } catch (e) { /* keep raw parameter on malformed encoding */ }
      }
      return out;
    };
    const welcome = () => {
      let links = '';
      for (const key of order) links += '<li><code>' + key + '</code></li>';
      if (!links) links = '<li>(no routes registered)</li>';
      return '<!doctype html><html><head><meta charset="utf-8">'
        + '<meta name="viewport" content="width=device-width,initial-scale=1">'
        + '<title>Lume device</title></head><body><h1>Lume device</h1>'
        + '<p>Lume local web server</p><p>Registered routes:</p><ul>'
        + links + '</ul></body></html>';
    };
    const notFound = () => '<!doctype html><html><head><meta charset="utf-8">'
      + '<title>404</title></head><body><h1>404 Not Found</h1>'
      + '<p>No JS route registered for this path.</p></body></html>';
    // Demo HTTP engine. Token check runs before any JS handler (403), routes
    // are matched exactly, an unmatched GET / gets the built-in welcome page,
    // and every other unmatched path is 404. Handler return values are
    // normalised exactly like __lume_web_dispatch in the firmware prelude.
    const dispatch = (method, path, opts) => {
      const m = typeof method === 'string' ? method.toUpperCase() : 'GET';
      const p = typeof path === 'string' && path.charAt(0) === '/' ? path : '/';
      const request = opts || {};
      const query = parseQuery(request.queryRaw || '');
      if (token && query.key !== token) return { status: 403, body: 'Forbidden' };
      const handler = routes.get(m + ' ' + p);
      const req = { method: m, path: p, query,
        body: typeof request.body === 'string' ? request.body : '' };
      if (typeof handler !== 'function') {
        if (m === 'GET' && p === '/') return { status: 200, body: welcome() };
        return { status: 404, body: notFound() };
      }
      let res;
      try { res = handler(req); }
      catch (e) { return { status: 500, body: 'handler error: ' + e }; }
      if (res === undefined || res === null) res = {};
      if (typeof res !== 'object') res = { body: String(res) };
      return { status: typeof res.status === 'number' ? res.status : 200,
        headers: res.headers || undefined,
        body: res.body === undefined || res.body === null ? '' : res.body };
    };
    return {
      // 0 ok | -1 bad argument | -2 no WiFi IP | -3 already running |
      // -4 out of memory (not reproducible in the browser; no allocation gate)
      start(opts) {
        opts = opts || {};
        if (typeof opts !== 'object' || typeof opts.token !== 'string' ||
            !opts.token || opts.token.length >= 64) return -1;
        const p = opts.port === undefined ? 8080 : opts.port;
        if (!Number.isInteger(p) || p < 1024 || p > 65535) return -1;
        if (netState() !== 3) return -2;
        if (running) return -3;
        running = true; port = p; token = opts.token;
        return 0;
      },
      stop() { running = false; token = null; port = 8080; return 0; },
      on(method, path, handler) {
        if (typeof method !== 'string' || typeof path !== 'string' ||
            typeof handler !== 'function') return -1;
        const m = method.toUpperCase();
        if (!/^[A-Z]+$/.test(m) || path.charAt(0) !== '/' ||
            path.indexOf('?') >= 0 || path.length >= 192) return -1;
        const key = m + ' ' + path;
        if (!routes.has(key)) order.push(key);
        routes.set(key, handler);          // last registration wins
        return 0;
      },
      url() {
        if (!running || !token || netState() !== 3) return null;
        return 'http://' + (netIp() || '127.0.0.1') + ':' + port + '/?key=' + token;
      },
      // Demo-only injection surface (not part of the .d.ts contract).
      _request: dispatch,
      ...(options.web || {}),
    };
  }

  // r137: JS mirror of firmware/components/lume-engine/lume_math.c. Kept
  // byte-for-byte in logic with tests/lib/prelude_runner.js. This is the only
  // lume namespace that throws (TypeError for a non-Float32Array view,
  // RangeError for a length mismatch) instead of returning a negative code.
  // Float32Array writes round once after double arithmetic (the C (float)
  // cast); subarray byteOffsets are honoured by typed-array indexing.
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

  // No PNG/JPEG decoder in the browser stub: return a deterministic RGB565
  // pattern with the same shape/marshalling contract as the native binding.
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

  function createSession(script, options = {}) {
    const messages = [];
    let nextId = 0, token = 0, alive = true;
    const imageRevisions = new Map();
    const emit = (...message) => {
      if (!alive) return;
      messages.push(message);
      options.onMessage?.(message);
    };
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
  // r169: there is no ADC peripheral in the browser. Keep the lume.adc shape
  // and return -3 (internal/unsupported) instead of faking a voltage reading;
  // pass options.adc to inject a host implementation. adc_meter renders the
  // negative code as ASCII "err -3" rather than throwing on undefined.
  function adcStub() {
    const unsupported = name => () => {
      options.onWarn?.(`lume.adc.${name} unsupported in browser (no ADC); returning -3`);
      return -3;
    };
    return {
      config: unsupported('config'),
      readRaw: unsupported('readRaw'),
      readMv: unsupported('readMv'),
      free: () => 0,
      ...(options.adc || {}),
    };
  }
  // r91: mbedTLS does not exist in the browser. Keep the lume.crypto shape
  // and return -3 (internal/unsupported) for sha256/hmacSha256/crc32/aesCtr;
  // r332 adds pure-JS md5/sha1 matching the native C contract.
  // Pass options.crypto to inject or override any member.
  function cryptoStub() {
    const unsupported = name => () => {
      options.onWarn?.(`lume.crypto.${name} unsupported in browser (no mbedTLS); returning -3`);
      return -3;
    };
    const isTypedArray = v =>
      ArrayBuffer.isView(v) && Object.prototype.toString.call(v) !== '[object DataView]';
    const isUint8 = v => Object.prototype.toString.call(v) === '[object Uint8Array]';
    const isUint32 = v => Object.prototype.toString.call(v) === '[object Uint32Array]';
    const SHA256_K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
    ];
    function sha256Bytes(src) {
      const len = src.length;
      const padLen = ((len + 8) >> 6) * 64 + 64;
      const buf = new Uint8Array(padLen);
      buf.set(src);
      buf[len] = 0x80;
      const lo = (len << 3) >>> 0;
      const hi = Math.floor(len / 0x20000000) >>> 0;
      buf[padLen - 8] = (hi >>> 24) & 0xff; buf[padLen - 7] = (hi >>> 16) & 0xff;
      buf[padLen - 6] = (hi >>> 8) & 0xff; buf[padLen - 5] = hi & 0xff;
      buf[padLen - 4] = (lo >>> 24) & 0xff; buf[padLen - 3] = (lo >>> 16) & 0xff;
      buf[padLen - 2] = (lo >>> 8) & 0xff; buf[padLen - 1] = lo & 0xff;
      let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
      let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
      const w = new Uint32Array(64);
      const ror = (x, n) => ((x >>> n) | (x << (32 - n))) >>> 0;
      for (let off = 0; off < padLen; off += 64) {
        for (let i = 0; i < 16; i++) {
          const j = off + i * 4;
          w[i] = ((buf[j] << 24) | (buf[j + 1] << 16) | (buf[j + 2] << 8) | buf[j + 3]) >>> 0;
        }
        for (let i = 16; i < 64; i++) {
          const s0 = ror(w[i - 15], 7) ^ ror(w[i - 15], 18) ^ (w[i - 15] >>> 3);
          const s1 = ror(w[i - 2], 17) ^ ror(w[i - 2], 19) ^ (w[i - 2] >>> 10);
          w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
        }
        let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
        for (let i = 0; i < 64; i++) {
          const S1 = ror(e, 6) ^ ror(e, 11) ^ ror(e, 25);
          const ch = (e & f) ^ (~e & g);
          const t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
          const S0 = ror(a, 2) ^ ror(a, 13) ^ ror(a, 22);
          const maj = (a & b) ^ (a & c) ^ (b & c);
          const t2 = (S0 + maj) >>> 0;
          h = g; g = f; f = e; e = (d + t1) >>> 0;
          d = c; c = b; b = a; a = (t1 + t2) >>> 0;
        }
        h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
        h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
      }
      const out = new Uint8Array(32);
      const st = [h0, h1, h2, h3, h4, h5, h6, h7];
      for (let i = 0; i < 8; i++) {
        out[i * 4] = (st[i] >>> 24) & 0xff; out[i * 4 + 1] = (st[i] >>> 16) & 0xff;
        out[i * 4 + 2] = (st[i] >>> 8) & 0xff; out[i * 4 + 3] = st[i] & 0xff;
      }
      return out;
    }
    const MD5_K = [
      0xd76aa478, 0xe8c7b756, 0x242070db, 0xc1bdceee, 0xf57c0faf, 0x4787c62a, 0xa8304613, 0xfd469501,
      0x698098d8, 0x8b44f7af, 0xffff5bb1, 0x895cd7be, 0x6b901122, 0xfd987193, 0xa679438e, 0x49b40821,
      0xf61e2562, 0xc040b340, 0x265e5a51, 0xe9b6c7aa, 0xd62f105d, 0x02441453, 0xd8a1e681, 0xe7d3fbc8,
      0x21e1cde6, 0xc33707d6, 0xf4d50d87, 0x455a14ed, 0xa9e3e905, 0xfcefa3f8, 0x676f02d9, 0x8d2a4c8a,
      0xfffa3942, 0x8771f681, 0x6d9d6122, 0xfde5380c, 0xa4beea44, 0x4bdecfa9, 0xf6bb4b60, 0xbebfbc70,
      0x289b7ec6, 0xeaa127fa, 0xd4ef3085, 0x04881d05, 0xd9d4d039, 0xe6db99e5, 0x1fa27cf8, 0xc4ac5665,
      0xf4292244, 0x432aff97, 0xab9423a7, 0xfc93a039, 0x655b59c3, 0x8f0ccc92, 0xffeff47d, 0x85845dd1,
      0x6fa87e4f, 0xfe2ce6e0, 0xa3014314, 0x4e0811a1, 0xf7537e82, 0xbd3af235, 0x2ad7d2bb, 0xeb86d391,
    ];
    const MD5_S = [
      7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
      5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20, 5,  9, 14, 20,
      4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
      6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
    ];
    function md5Bytes(src) {
      const len = src.length;
      const padLen = ((len + 8) >> 6) * 64 + 64;
      const buf = new Uint8Array(padLen);
      buf.set(src);
      buf[len] = 0x80;
      const lo = (len << 3) >>> 0;
      const hi = Math.floor(len / 0x20000000) >>> 0;
      buf[padLen - 8] = lo & 0xff; buf[padLen - 7] = (lo >>> 8) & 0xff;
      buf[padLen - 6] = (lo >>> 16) & 0xff; buf[padLen - 5] = (lo >>> 24) & 0xff;
      buf[padLen - 4] = hi & 0xff; buf[padLen - 3] = (hi >>> 8) & 0xff;
      buf[padLen - 2] = (hi >>> 16) & 0xff; buf[padLen - 1] = (hi >>> 24) & 0xff;
      let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
      const m = new Uint32Array(16);
      for (let off = 0; off < padLen; off += 64) {
        for (let i = 0; i < 16; i++) {
          const j = off + i * 4;
          m[i] = (buf[j] | (buf[j + 1] << 8) | (buf[j + 2] << 16) | (buf[j + 3] << 24)) >>> 0;
        }
        let a = a0, b = b0, c = c0, d = d0;
        for (let i = 0; i < 64; i++) {
          let f, g;
          if (i < 16) { f = (b & c) | (~b & d); g = i; }
          else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) & 15; }
          else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) & 15; }
          else { f = c ^ (b | ~d); g = (7 * i) & 15; }
          const t = (a + f + MD5_K[i] + m[g]) >>> 0;
          const s = MD5_S[i];
          a = d; d = c; c = b;
          b = (b + (((t << s) | (t >>> (32 - s))) >>> 0)) >>> 0;
        }
        a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
      }
      const out = new Uint8Array(16);
      const st = [a0, b0, c0, d0];
      for (let i = 0; i < 4; i++) {
        out[i * 4] = st[i] & 0xff; out[i * 4 + 1] = (st[i] >>> 8) & 0xff;
        out[i * 4 + 2] = (st[i] >>> 16) & 0xff; out[i * 4 + 3] = (st[i] >>> 24) & 0xff;
      }
      return out;
    }
    function sha1Bytes(src) {
      const len = src.length;
      const padLen = ((len + 8) >> 6) * 64 + 64;
      const buf = new Uint8Array(padLen);
      buf.set(src);
      buf[len] = 0x80;
      const lo = (len << 3) >>> 0;
      const hi = Math.floor(len / 0x20000000) >>> 0;
      buf[padLen - 8] = (hi >>> 24) & 0xff; buf[padLen - 7] = (hi >>> 16) & 0xff;
      buf[padLen - 6] = (hi >>> 8) & 0xff; buf[padLen - 5] = hi & 0xff;
      buf[padLen - 4] = (lo >>> 24) & 0xff; buf[padLen - 3] = (lo >>> 16) & 0xff;
      buf[padLen - 2] = (lo >>> 8) & 0xff; buf[padLen - 1] = lo & 0xff;
      let h0 = 0x67452301, h1 = 0xefcdab89, h2 = 0x98badcfe, h3 = 0x10325476, h4 = 0xc3d2e1f0;
      const w = new Uint32Array(80);
      for (let off = 0; off < padLen; off += 64) {
        for (let i = 0; i < 16; i++) {
          const j = off + i * 4;
          w[i] = ((buf[j] << 24) | (buf[j + 1] << 16) | (buf[j + 2] << 8) | buf[j + 3]) >>> 0;
        }
        for (let i = 16; i < 80; i++) {
          const v = w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16];
          w[i] = ((v << 1) | (v >>> 31)) >>> 0;
        }
        let a = h0, b = h1, c = h2, d = h3, e = h4;
        for (let i = 0; i < 80; i++) {
          let f, k;
          if (i < 20) { f = (b & c) | (~b & d); k = 0x5a827999; }
          else if (i < 40) { f = b ^ c ^ d; k = 0x6ed9eba1; }
          else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8f1bbcdc; }
          else { f = b ^ c ^ d; k = 0xca62c1d6; }
          const t = ((((a << 5) | (a >>> 27)) >>> 0) + f + e + k + w[i]) >>> 0;
          e = d; d = c; c = ((b << 30) | (b >>> 2)) >>> 0; b = a; a = t;
        }
        h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0;
        h3 = (h3 + d) >>> 0; h4 = (h4 + e) >>> 0;
      }
      const out = new Uint8Array(20);
      const st = [h0, h1, h2, h3, h4];
      for (let i = 0; i < 5; i++) {
        out[i * 4] = (st[i] >>> 24) & 0xff; out[i * 4 + 1] = (st[i] >>> 16) & 0xff;
        out[i * 4 + 2] = (st[i] >>> 8) & 0xff; out[i * 4 + 3] = st[i] & 0xff;
      }
      return out;
    }
    const digest = (fn, minLen) => (data, out) => {
      if (!isTypedArray(data) || !isUint8(out)) return -1;
      if (out.byteLength < minLen) return -2;
      const src = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      const dst = new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
      const d = fn(src);
      for (let i = 0; i < minLen; i++) dst[i] = d[i];
      return 0;
    };
    // r334: streaming digestInit/Update/Final matching native C contract.
    const DIGEST_SLOTS = 16;
    const DIGEST_MAGIC = 0x4C554D44;
    const DIGEST_SPEC = {
      sha256: { size: 32, fn: sha256Bytes },
      md5: { size: 16, fn: md5Bytes },
      sha1: { size: 20, fn: sha1Bytes },
    };
    const pool = Array.from({ length: DIGEST_SLOTS }, () => ({ active: false, gen: 0, spec: null, chunks: null, total: 0 }));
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
      if (typeof alg !== 'string' || !Object.prototype.hasOwnProperty.call(DIGEST_SPEC, alg)) return -1;
      const idx = pool.findIndex(s => !s.active);
      if (idx < 0) return -5;
      nextGen = (nextGen + 1) >>> 0;
      if (nextGen === 0) nextGen = 1;
      pool[idx] = { active: true, gen: nextGen, spec: DIGEST_SPEC[alg], chunks: [], total: 0 };
      return new Uint32Array([DIGEST_MAGIC, idx, nextGen, 1]);
    }
    function digestUpdate(h, chunk) {
      const r = resolveHandle(h);
      if (r.err !== 0) return r.err;
      if (!isTypedArray(chunk)) return -1;
      if (chunk.byteLength > 0) {
        const copy = new Uint8Array(chunk.byteLength);
        copy.set(new Uint8Array(chunk.buffer, chunk.byteOffset, chunk.byteLength));
        r.slot.chunks.push(copy);
        r.slot.total += copy.length;
      }
      return 0;
    }
    function digestFinal(h, out) {
      const r = resolveHandle(h);
      if (r.err !== 0) return r.err;
      if (!isUint8(out)) return -1;
      if (out.byteLength < r.slot.spec.size) return -2;
      const merged = new Uint8Array(r.slot.total);
      let off = 0;
      for (let i = 0; i < r.slot.chunks.length; i++) {
        merged.set(r.slot.chunks[i], off);
        off += r.slot.chunks[i].length;
      }
      const d = r.slot.spec.fn(merged);
      const dst = new Uint8Array(out.buffer, out.byteOffset, out.byteLength);
      const sz = r.slot.spec.size;
      r.slot.active = false;
      r.slot.spec = null;
      r.slot.chunks = null;
      r.slot.total = 0;
      h[3] = 0;
      for (let i = 0; i < sz; i++) dst[i] = d[i];
      return 0;
    }
    return {
      sha256: unsupported('sha256'),
      md5: digest(md5Bytes, 16),
      sha1: digest(sha1Bytes, 20),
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
  // firmware/components/lume-crypto/lume_crypto.c (and tests/lib/prelude_runner.js).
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
  // r92/r335: no synchronous DEFLATE codec is available in the browser. Keep
  // the lume.compress shape and return -3 (unsupported) instead of faking
  // results; pass options.compress to inject a host implementation.
  function compressStub() {
    return {
      inflate: () => {
        options.onWarn?.('lume.compress.inflate unsupported in browser (no native inflate); returning -3');
        return -3;
      },
      deflate: () => {
        options.onWarn?.('lume.compress.deflate unsupported in browser (no native deflate); returning -3');
        return -3;
      },
      ...(options.compress || {}),
    };
  }
  // r241: browser mirror of the firmware prelude's lume.ai (prelude.js:2-46),
  // exercised by tests/ai.js on the device side. The only browser-specific
  // behaviour is that net.httpRequest answers the DeepSeek endpoint locally;
  // return codes, request construction and response parsing are identical.
  // Rebound over the prelude's copy after prelude eval (see evaluate below).
  function aiStub(options = {}) {
    return {
      setKey(key) {
        if (typeof key !== 'string' || !key || key.length >= 4000) return -1;
        return lume.storage.kv.set('ai_api_key', key);
      },
      chat(opts) {
        if (!opts || !Array.isArray(opts.messages) || !opts.messages.length) return -1;
        const key = lume.storage.kv.get('ai_api_key');
        if (typeof key !== 'string' || !key) return -1;
        let base = opts.baseUrl === undefined ? 'https://api.deepseek.com' : opts.baseUrl;
        if (typeof base !== 'string' || !/^https?:\/\/[^\s]+$/.test(base)) return -1;
        if (base.slice(-1) === '/') base = base.slice(0, -1);
        const model = opts.model === undefined ? 'deepseek-flash' : opts.model;
        if (typeof model !== 'string' || !model) return -1;
        for (const m of opts.messages) {
          if (!m || (m.role !== 'user' && m.role !== 'assistant' && m.role !== 'system') ||
              typeof m.content !== 'string') return -1;
        }
        if (opts.maxTokens !== undefined && (!Number.isInteger(opts.maxTokens) || opts.maxTokens < 1)) return -1;
        if (opts.temperature !== undefined && (typeof opts.temperature !== 'number' ||
            opts.temperature < 0 || opts.temperature > 2)) return -1;
        const payload = { model, messages: opts.messages, stream: false };
        if (opts.maxTokens !== undefined) payload.max_tokens = opts.maxTokens;
        if (opts.temperature !== undefined) payload.temperature = opts.temperature;
        const body = JSON.stringify(payload);
        if (body.length > 16384) return -1;
        const response = lume.net.httpRequest({
          url: base + '/chat/completions', method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + key },
          body, timeoutMs: opts.timeoutMs === undefined ? 30000 : opts.timeoutMs,
          caPem: opts.caPem, httpsInsecure: opts.httpsInsecure === true,
        });
        if (typeof response === 'number') return response;
        if (!response || response.status < 200 || response.status >= 300) return -3;
        if (response.truncated) return -4;
        try {
          const data = JSON.parse(response.body);
          if (!data || !Array.isArray(data.choices) || !data.choices[0] ||
              !data.choices[0].message || typeof data.choices[0].message.content !== 'string') return -4;
          return { content: data.choices[0].message.content, usage: data.usage || null,
                   finishReason: data.choices[0].finish_reason || null };
        } catch (e) { return -4; }
      },
      ...(options.ai || {}),
    };
  }
  // r241: real in-memory KV so setKey()/chat() round-trip the key. Nothing is
  // seeded: the browser stays honest (no WiFi, no key) unless a scoped demo
  // preset opts in (see LUME_DEMO_PRESETS). Harnesses inject options.kv to
  // exercise the no-key and stored-key paths.
  const kvStore = new Map();
  const lume = {
    fft: fftStub(),
    dsp: dspStub(),
    imgscale: imgscaleStub(),
    math: mathStub(options),
    adc: adcStub(),
    crypto: cryptoStub(),
    base64: base64Stub(),
    compress: compressStub(),
    ai: aiStub(options),
    createNode: (kind, parent = 0, width = 0, height = 0) => { const id = ++nextId; emit('create', id, kind, parent, width, height); return id; },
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
    canvasSpriteDefine: (id, slot, w, h, px) => emit('spriteDefine', id, slot, w, h, [...px]),
    canvasSpriteDraw: (id, slot, dx, dy, flip) => emit('spriteDraw', id, slot, dx, dy, flip),
    // r80 raycast: native renders walls via C into the canvas surface; the
    // browser keeps the map/textures host-side and replays a JS raycaster in
    // the renderer (see renderer.js 'raycastRender').
    raycast: {
      setMap: (w, h, map) => { emit('raycastMap', w, h, [...map]); return 0; },
      setTextures: (textures) => { emit('raycastTextures', [...textures]); return 0; },
      render: (id, x, y, angle, hp, sprites) => emit('raycastRender', id, x, y, angle, hp, sprites || []),
    },
    // Same arity as the native: (id) for a full canvas, (id, x, y, w, h) for a
    // dirty rect. Harnesses rely on the rect to check the redraw budget.
    canvasInvalidate: (...args) => emit('invalidate', ...args),
    nativeAnimate: (...args) => { emit('animate', ...args); return ++token; },
    nativeAnimateCancel: (...args) => emit('cancelAnimate', ...args),
    // r128 browser semantics: there is no SNTP daemon / WiFi station here,
    // but Date.now() is already the wall clock. time() returns it directly;
    // setTimeNtp() mirrors the firmware -3 "WiFi not connected" state error
    // rather than pretending to sync the browser's clock.
    _systemTime: () => Date.now(),
    // r177: no board in the browser; return the documented fixed id (the
    // firmware native instead reads lume_board_get()->board_id from the HAL).
    _systemBoard: () => 'browser-stub',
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
      otaStatus: () => ({ running: false, wifiReady: false, tokenReady: false, port: 8765, token: '' }),
      httpGet: () => -3,
      // r243: in-memory echo stub; honest -3 until the ws_echo demo opts in.
      ws: wsStub(options),
      // r242: authoritative browser web stub (start/stop/on/url + demo engine).
      web: webStub(options),
      // Host-side scan stand-in (no radio): two fake APs, RSSI-sorted.
      scan: () => [
        { ssid: 'Demo-AP', rssi: -42, auth: 3 },
        { ssid: 'OpenNet', rssi: -60, auth: 0 },
      ],
      httpRequest: httpRequestStub(options),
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
      kv: {
        set: (k, v) => { kvStore.set(String(k), v); return 0; },
        get: k => (kvStore.has(String(k)) ? kvStore.get(String(k)) : null),
        remove: k => { kvStore.delete(String(k)); return 0; },
        keys: () => [...kvStore.keys()],
        clear: () => { kvStore.clear(); return 0; },
        ...(options.kv || {}),
      },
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
    image: {
      /* Browser SVG support: sizeOf parses width/height attrs (default 100x100
       * viewBox convention); _setSource rasterises the SVG via an <img>. */
      sizeOf: bytes => {
        try {
          const text = new TextDecoder().decode(bytes);
          const w = /width\s*=\s*"(\d+)/.exec(text), h = /height\s*=\s*"(\d+)/.exec(text);
          return { width: w ? +w[1] : 100, height: h ? +h[1] : 100 };
        } catch (e) { return -2; }
      },
      decode: imageDecodeStub(),
      _setSource: (id, bytes) => {
        try {
          const text = new TextDecoder().decode(bytes);
          const revision = (imageRevisions.get(id) || 0) + 1;
          imageRevisions.set(id, revision);
          const img = new Image();
          img.onload = () => {
            if (!alive || imageRevisions.get(id) !== revision) return;
            /* Render at the NODE's box, not the SVG's intrinsic size: apps size
             * Image nodes via style (abc123 uses 320x320 for a 100x100 viewBox).
             * drawImage(img, 0, 0) painted the SVG at 100x100 in the corner,
             * leaving the rest of the node transparent -> 'tiny letter' bug. */
            const host0 = document.querySelector('#device [data-node-id="' + id + '"]');
            const W = host0 ? (host0.clientWidth || img.width) : img.width;
            const H = host0 ? (host0.clientHeight || img.height) : img.height;
            const c = document.createElement('canvas');
            c.width = W; c.height = H;
            c.getContext('2d').drawImage(img, 0, 0, W, H);
            const mount = () => {
              if (!alive || imageRevisions.get(id) !== revision) return;
              const host = document.querySelector('#device [data-node-id="' + id + '"]');
              if (!host) return;
              host.replaceChildren(c);
              host.classList.remove('image-placeholder');
            };
            mount();
            setTimeout(mount, 100); setTimeout(mount, 400); /* node may attach after decode */
          };
          img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(text);
          return 0;
        } catch (e) { return -2; }
      },
    },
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

    const screen = options.screen && Number(options.screen.w) > 0 && Number(options.screen.h) > 0
      ? { w: Number(options.screen.w), h: Number(options.screen.h) }
      : { w: 480, h: 480 };
    const __lumeScreen = { w: screen.w, h: screen.h };
    // Prelude and app share one function scope, like the firmware global script.
    // The only injected names are the native bindings and screen size.
    // r241/r242: the firmware prelude also defines lume.ai and wraps lume.net.web.
    // Rebind both to the browser stubs right after prelude eval so the local
    // demo reply and the in-memory web routes are authoritative here; the real
    // prelude still supplies every other wrapper.
    const browserAi = lume.ai;
    // The prelude WRAPS lume.net.web in place (prelude.js:196-218), so keep a
    // clean copy of the stub for the post-prelude rebind. The wrapped original
    // keeps the prelude's __lumeWebRoutes bookkeeping; the clone is authoritative.
    const browserWeb = { ...lume.net.web };
    // r243: the prelude defines __lume_dispatchWS in this shared scope; hand it
    // to the ws stub so _connect/_send/_close can reach the app's callbacks.
    const browserWs = lume.net.ws;
    const evaluate = new Function('lume', 'Fs', '__lumeScreen', 'setTimeout', 'clearTimeout', '__browserAi', '__browserWeb', '__browserWs',
      global.LUME_PRELUDE + '\nlume.ai = __browserAi;\nlume.net.web = __browserWeb;\n' +
      '__browserWs._dispatch = __lume_dispatchWS;\n' + script + '\n' +
      'return { press: __lume_dispatchPress, scroll: __lume_dispatchScroll, ' +
      'gesture: __lume_dispatchGesture, tick: __lume_tick, shutdown: __lume_shutdown, start: __lume_start };');
    const api = evaluate(lume, Fs, __lumeScreen, setTimeout, clearTimeout, browserAi, browserWeb, browserWs);
    const wallNow = () => (typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now() : Date.now());
    const TICK_MS = 20;
    /* r316: the runtime clock is WALL-CLOCK anchored, not tick-count anchored.
     * Previously simNowMs() = simTicks*20 + sub, so whenever the main thread
     * stalled (or the tab was throttled) the simulated clock froze and the
     * gesture state machine saw dt=0 for the whole stall: swipe velocity was
     * diluted and presses looked instantaneous. Now simMs tracks elapsed wall
     * time since start, which is what the firmware's esp_timer does. The fixed
     * step tick keeps apps deterministic; only gesture/physics time follows
     * the real clock. Apps read time via lume.system.now() -> __lume_tick. */
    const startWall = wallNow();
    let simTicks = 0;
    let lastTickWall = startWall;
    let lastSimMs = 0;
    const simNowMs = () => {
      const now = Math.round(wallNow() - startWall);
      if (now > lastSimMs) lastSimMs = now;
      return lastSimMs;
    };
    api.start();
    /* r316: self-correcting fixed-step pump. A bare setInterval(20) drifts
     * (each wait is >=20ms, so the runtime clock runs slow and stalls pile
     * up) and browsers throttle it to 1s in background tabs. This pump aims
     * every tick at an absolute deadline, catches up at most CATCHUP_MS of
     * missed ticks in one go, and skips the rest instead of bursting. */
    const CATCHUP_MS = 200;
    let nextDeadline = wallNow() + TICK_MS;
    let pumping = false;
    const pump = () => {
      if (!alive || pumping) return;
      pumping = true;
      const now = wallNow();
      let budget = 0;
      while (now >= nextDeadline && budget < CATCHUP_MS) {
        simTicks++;
        lastTickWall = nextDeadline;
        budget += TICK_MS;
        nextDeadline += TICK_MS;
        try { api.tick(); } catch (error) {
          alive = false; clearInterval(tick); pumping = false; options.onError?.(error); return;
        }
      }
      if (now - nextDeadline > CATCHUP_MS) nextDeadline = now + TICK_MS;
      pumping = false;
    };
    const tick = setInterval(pump, TICK_MS);
    return {
      messages,
      screen: { w: screen.w, h: screen.h },
      simNowMs,
      simTicks: () => simTicks,
      press: id => alive && api.press(Number(id)),
      scroll: (id, y) => alive && api.scroll(Number(id), Number(y)),
      gesture: (id, kind, x, y, t, dir = 0, cancelled = 0) =>
        alive && api.gesture(...[id, kind, x, y, t, dir, cancelled].map(Number)),
      destroy: () => { if (!alive) return; alive = false; clearInterval(tick); api.shutdown(); },
    };
  }
  // r241: scoped demo presets for apps that need a prepared key/network state
  // in the browser. Deliberately NOT global defaults: voice_assistant must keep
  // seeing no key / no IP so it still renders its honest DEMO badge (verify.mjs).
  global.LUME_DEMO_PRESETS = {
    ai_chat: {
      kv: {
        get: k => (k === 'ai_api_key' ? 'demo-key'
          : (k === 'wifi_ssid' || k === 'wifi_pass' ? 'demo' : null)),
        set: () => 0,
      },
      net: { status: () => ({ state: 3, ip: '127.0.0.1' }) },
    },
    // r242: web_config needs a prepared WiFi IP before lume.net.web.start()
    // can bind. Scoped to this app only; global net.status stays DISCONNECTED
    // so voice_assistant's honest MODE DEMO badge is untouched (verify.mjs).
    web_config: {
      net: { status: () => ({ state: 3, ip: '127.0.0.1' }) },
    },
    // r243: ws_echo needs both a prepared WiFi IP (so the app's 500 ms poll
    // reaches GOT_IP) and the ws echo engine. wsEcho is a demo-only flag read
    // by wsStub(); it is NOT part of the lume.net.ws public contract. Scoped
    // to this app only -- global defaults stay DISCONNECTED with no echo, so
    // voice_assistant's honest MODE DEMO badge is untouched (verify.mjs).
    ws_echo: {
      net: { status: () => ({ state: 3, ip: '127.0.0.1' }), wsEcho: true },
    },
  };
  global.LumePlaygroundSession = createSession;
})(window);
