/* Cases run inside the QuickJS host that links the real firmware lume_dsp.c. */
function check(ok, message) { if (!ok) throw Error(message); }
function near(actual, expected, tolerance, label) {
  check(Math.abs(actual - expected) <= tolerance, label + ': ' + actual + ' vs ' + expected);
}
function plain(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value) &&
         Object.getPrototypeOf(value) === Object.prototype;
}
function f32(values) { const out = new Float32Array(values.length); for (let i = 0; i < values.length; i++) out[i] = values[i]; return out; }

/* rms is sqrt(sum(x^2)/n) per the API contract. The brief's illustrative
 * "rms([3,4])=2.5" is arithmetically inconsistent with that formula (it would
 * be sqrt(sum)/n); the formula is authoritative and gives sqrt(12.5). */
near(lume.dsp.rms(f32([3, 4])), Math.sqrt(12.5), 1e-6, 'rms [3,4]');
near(lume.dsp.rms(f32([7, 7, 7, 7])), 7, 1e-6, 'rms constant');
const nSine = 1024, sine = new Float32Array(nSine);
for (let i = 0; i < nSine; i++) sine[i] = 0.8 * Math.sin(2 * Math.PI * 64 * i / nSine);
near(lume.dsp.rms(sine), 0.8 / Math.SQRT2, 1e-3, 'rms single sine over integer cycles');
print('PASS rms analytic: [3,4]=sqrt(12.5), constant, 0.8 sine=0.8/sqrt(2)');

const p = lume.dsp.peak(f32([3, -4, 1, 2]));
check(plain(p), 'peak returns a plain JS object');
near(p.peak, 4, 0, 'peak magnitude');
check(p.index === 1, 'peak index');
const tie = lume.dsp.peak(f32([2, -2, 1]));
check(tie.index === 0, 'peak ties resolve to first index');
print('PASS peak object, absolute value, argmax and tie rule');

function dftPower(input, freq, rate) {
  const n = input.length;
  let re = 0, im = 0;
  for (let i = 0; i < n; i++) {
    const angle = 2 * Math.PI * freq * i / rate;
    re += input[i] * Math.cos(angle);
    im -= input[i] * Math.sin(angle);
  }
  return re * re + im * im;
}
const impulse = new Float32Array(256); impulse[17] = 1;
const gImpulse = lume.dsp.goertzel(impulse, 1234, 16000);
check(plain(gImpulse), 'goertzel returns a plain JS object');
near(gImpulse.power, 1, 1e-6, 'goertzel impulse power');
near(gImpulse.magnitude, 1, 1e-6, 'goertzel impulse magnitude');
const gOn = lume.dsp.goertzel(sine, 1000, 16000);
near(gOn.power, dftPower(sine, 1000, 16000), 1e-3, 'goertzel matches DFT bin 64');
near(gOn.magnitude, Math.sqrt(gOn.power), 1e-6, 'goertzel magnitude = sqrt(power)');
const gOff = lume.dsp.goertzel(sine, 1500, 16000);
check(gOn.power > gOff.power * 100, 'single-tone power concentration: ' + gOn.power + ' vs ' + gOff.power);
const gNyquist = lume.dsp.goertzel(f32([1, -1]), 8000, 16000);
check(plain(gNyquist), 'goertzel accepts freq == sampleRate/2');
print('PASS goertzel impulse, DFT cross-check, concentration, Nyquist boundary');

for (const fn of ['rms', 'peak', 'goertzel']) {
  const args = fn === 'goertzel' ? [100, 16000] : [];
  check(lume.dsp[fn]([], ...args) === -1, fn + ' -1 plain array');
  check(lume.dsp[fn](new Float64Array(4), ...args) === -1, fn + ' -1 Float64Array');
  check(lume.dsp[fn](new Uint8Array(4), ...args) === -1, fn + ' -1 Uint8Array');
  check(lume.dsp[fn](new Float32Array(0), ...args) === -2, fn + ' -2 empty Float32Array');
}
const one = new Float32Array([1]);
for (const badFreq of [0, -1, 8001, NaN, Infinity, '1000', null]) {
  check(lume.dsp.goertzel(one, badFreq, 16000) === -3, 'goertzel -3 freq ' + badFreq);
}
for (const badRate of [0, -16000, NaN, Infinity, '16000']) {
  check(lume.dsp.goertzel(one, 1000, badRate) === -3, 'goertzel -3 rate ' + badRate);
}
check(lume.dsp.goertzel(one, 8000, 16000) !== -3, 'goertzel Nyquist is in domain');
print('PASS contract codes: -1 type, -2 length, -3 goertzel domain');

const base = new Float32Array([9, 9, 3, -4, 5, 9, 9]);
const view = base.subarray(2, 5);
near(lume.dsp.rms(view), Math.sqrt((9 + 16 + 25) / 3), 1e-6, 'offset rms');
const vp = lume.dsp.peak(view);
near(vp.peak, 5, 0, 'offset peak');
check(vp.index === 2, 'offset peak index is view-relative');
const impulseView = new Float32Array([7, 0, 0, 1, 7, 7]).subarray(1, 4);
near(lume.dsp.goertzel(impulseView, 1000, 4000).power, 1, 1e-6, 'offset goertzel');
check(base[0] === 9 && base[1] === 9 && base[5] === 9 && base[6] === 9, 'offset guards unchanged');
print('PASS subarray offset views and guard bytes');

/* ---- r245: biquad IIR (RBJ design + Direct Form II Transposed) ---- */
function isF32(v) { return Object.prototype.toString.call(v) === '[object Float32Array]'; }
/* Tolerance: 1e-7 absolute (about one Float32 ULP near 1.0) plus 1 ppm
 * relative. Covers trailing-bit sin/cos differences in host vs JS libm while
 * remaining far below 1% even for small bandpass numerator coefficients. */
function coefTolerance(expected) { return 1e-7 + 1e-6 * Math.abs(expected); }
function coefNear(actual, gold, label) {
  check(isF32(actual) && actual.length === 5, label + ': expected Float32Array(5)');
  for (let i = 0; i < 5; i++)
    check(Math.abs(actual[i] - gold[i]) <= coefTolerance(gold[i]),
          label + '[' + i + ']: ' + actual[i] + ' vs ' + gold[i]);
}
const Q = 1 / Math.SQRT2;

/* Literal gold: double-precision RBJ -> Math.fround, computed offline and
 * independent of the C implementation under test. */
coefNear(lume.dsp.iirCoef('lowpass', 1000, 16000),
  [0.0299545825, 0.0599091649, 0.0299545825, -1.45424354, 0.574061930], 'iirCoef lowpass gold');
coefNear(lume.dsp.iirCoef('highpass', 1000, 16000),
  [0.757076383, -1.51415277, 0.757076383, -1.45424354, 0.574061930], 'iirCoef highpass gold');
coefNear(lume.dsp.iirCoef('bandpass', 1000, 16000, 2),
  [0.0873171538, 0, -0.0873171538, -1.68641806, 0.825365722], 'iirCoef bandpass gold');
coefNear(lume.dsp.iirCoef('notch', 1000, 16000, 2),
  [0.912682831, -1.68641806, 0.912682831, -1.68641806, 0.825365722], 'iirCoef notch gold');
coefNear(lume.dsp.iirCoef('lowpass', 8000, 16000), [1, 2, 1, 2, 1], 'iirCoef Nyquist gold');
print('PASS iirCoef gold: lowpass/highpass/bandpass/notch + cutoff==rate/2 boundary');

/* JS oracle over a wider parameter sweep, same double RBJ -> fround path. */
function rbj(type, f, fs, q) {
  const w0 = 2 * Math.PI * f / fs, cw = Math.cos(w0), alpha = Math.sin(w0) / (2 * q);
  let b0, b1, b2;
  const a1 = -2 * cw, a2 = 1 - alpha, a0 = 1 + alpha;
  if (type === 'lowpass') { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = b0; }
  else if (type === 'highpass') { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = b0; }
  else if (type === 'bandpass') { b0 = alpha; b1 = 0; b2 = -alpha; }
  else { b0 = 1; b1 = -2 * cw; b2 = 1; }
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0].map(Math.fround);
}
for (const type of ['lowpass', 'highpass', 'bandpass', 'notch'])
  for (const f of [20, 100, 1000, 4000, 8000])
    for (const q of [undefined, 0.5, 2])
      coefNear(lume.dsp.iirCoef(type, f, 16000, q), rbj(type, f, 16000, q === undefined ? Q : q),
               'sweep ' + type + '/' + f + '/q=' + q);
print('PASS iirCoef JS-oracle sweep: 4 types x 5 cutoffs x 3 Q');

/* DF2T gold: double recursion over Float32 coefficients, output frounded. */
function df2t(coef, input) {
  const out = new Float32Array(input.length), c = Array.from(coef);
  const b0 = c[0], b1 = c[1], b2 = c[2], a1 = c[3], a2 = c[4];
  let z1 = 0, z2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x = input[i], y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2; z2 = b2 * x - a2 * y;
    out[i] = Math.fround(y);
  }
  return out;
}
const lp = lume.dsp.iirCoef('lowpass', 1000, 16000);
const stepGold = [0.0299545825, 0.133425012, 0.296654999, 0.474632740, 0.639751554,
  0.777704358, 0.883532822, 0.958239794, 1.00612974, 1.03288710, 1.04430687,
  1.04555368, 1.04081130, 1.03319883, 1.02485085, 1.01708102];
const impGold = [0.0299545825, 0.103470422, 0.163229987, 0.177977726, 0.165118843,
  0.137952775, 0.105828479, 0.0747069567, 0.0478900000, 0.0267573074, 0.0114198159,
  0.00124684116, -0.00474247057, -0.00761247147, -0.00834791549, -0.00776987197];
const step = f32(new Array(16).fill(1));
check(lume.dsp.iirFilter(lp, step) === 0, 'iirFilter step returns 0');
for (let i = 0; i < 16; i++)
  near(step[i], stepGold[i], coefTolerance(stepGold[i]), 'iirFilter step[' + i + ']');
const impulse16 = new Float32Array(16); impulse16[0] = 1;
check(lume.dsp.iirFilter(lp, impulse16) === 0, 'iirFilter impulse returns 0');
for (let i = 0; i < 16; i++)
  near(impulse16[i], impGold[i], coefTolerance(impGold[i]), 'iirFilter impulse[' + i + ']');
const stepAgain = f32(new Array(16).fill(1));
check(lume.dsp.iirFilter(lp, stepAgain) === 0, 'iirFilter second call returns 0');
for (let i = 0; i < 16; i++)
  check(stepAgain[i] === step[i], 'iirFilter stateless restart at ' + i);
print('PASS iirFilter DF2T step/impulse gold + zero-state restart');

/* Error codes: -1 type, -2 length/layout, -3 parameter domain. */
for (const badType of [7, null, ['lowpass'], {name: 'lowpass'}])
  check(lume.dsp.iirCoef(badType, 1000, 16000) === -1, 'iirCoef -1 type ' + badType);
check(lume.dsp.iirCoef('bogus', 1000, 16000) === -3, 'iirCoef -3 unknown type');
check(lume.dsp.iirCoef('lowpass', 1000) === -3, 'iirCoef -3 missing rate');
for (const bad of [0, -1, 8001, NaN, Infinity, '1000', null])
  check(lume.dsp.iirCoef('lowpass', bad, 16000) === -3, 'iirCoef -3 cutoff ' + bad);
for (const bad of [0, -16000, NaN, Infinity, '16000', null])
  check(lume.dsp.iirCoef('lowpass', 1000, bad) === -3, 'iirCoef -3 rate ' + bad);
for (const bad of [0, -1, NaN, Infinity, '2', null])
  check(lume.dsp.iirCoef('lowpass', 1000, 16000, bad) === -3, 'iirCoef -3 q ' + bad);
check(isF32(lume.dsp.iirCoef('lowpass', 1000, 16000, undefined)), 'iirCoef undefined q defaults');
check(lume.dsp.iirFilter([0, 0, 0, 0, 0], f32([1])) === -1, 'iirFilter -1 coef plain array');
check(lume.dsp.iirFilter(new Float64Array(5), f32([1])) === -1, 'iirFilter -1 coef Float64');
check(lume.dsp.iirFilter(lp, [1]) === -1, 'iirFilter -1 buf plain array');
check(lume.dsp.iirFilter(lp, new Float64Array(4)) === -1, 'iirFilter -1 buf Float64');
check(lume.dsp.iirFilter(new Float32Array(4), f32([1])) === -2, 'iirFilter -2 coef length 4');
check(lume.dsp.iirFilter(new Float32Array(6), f32([1])) === -2, 'iirFilter -2 explicit-a0 6-slot layout');
check(lume.dsp.iirFilter(lp, new Float32Array(0)) === -2, 'iirFilter -2 empty buf');
for (const bad of [NaN, Infinity, -Infinity])
  check(lume.dsp.iirFilter(f32([1, 0, 0, 0, bad]), f32([1])) === -3, 'iirFilter -3 coef ' + bad);
print('PASS iir negative codes: -1 type, -2 length/layout, -3 domain');

/* Offset views: coef and buf are subarrays; guard bytes must not change. */
const rawCoef = new Float32Array(7); rawCoef[0] = 9; rawCoef[6] = 9;
for (let i = 0; i < 5; i++) rawCoef[i + 1] = lp[i];
const rawBuf = new Float32Array([7, 1, 1, 1, 1, 7]);
check(lume.dsp.iirFilter(rawCoef.subarray(1, 6), rawBuf.subarray(1, 5)) === 0, 'iirFilter offset views');
const goldOffset = df2t(lp, f32([1, 1, 1, 1]));
for (let i = 0; i < 4; i++)
  near(rawBuf[i + 1], goldOffset[i], coefTolerance(goldOffset[i]), 'offset filtered[' + i + ']');
check(rawBuf[0] === 7 && rawBuf[5] === 7 && rawCoef[0] === 9 && rawCoef[6] === 9,
      'iir offset guard bytes unchanged');
print('PASS iir subarray coef/buf views and guard bytes');

/* ---- r247: peakingEQ (fifth gainDb argument) ---- */
function rbjPeaking(f, fs, q, gainDb) {
  const w0 = 2 * Math.PI * f / fs, cw = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q), A = Math.pow(10, gainDb / 40);
  const b0 = 1 + alpha * A, b1 = -2 * cw, b2 = 1 - alpha * A;
  const a0 = 1 + alpha / A, a1 = -2 * cw, a2 = 1 - alpha / A;
  return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0].map(Math.fround);
}
/* Literal gold from an independent double RBJ peakingEQ implementation. */
coefNear(lume.dsp.iirCoef('peaking', 1000, 16000, 2, 6),
  [1.0631328821, -1.7305493355, 0.8100001812, -1.7305493355, 0.8731331229],
  'iirCoef peaking +6dB gold');
coefNear(lume.dsp.iirCoef('peaking', 1000, 16000, undefined, -12),
  [0.7374569178, -1.1999105215, 0.5613168478, -1.1999105215, 0.2987737358],
  'iirCoef peaking -12dB gold (default Q)');
for (const f of [20, 1000, 4000])
  for (const q of [Q, 0.5, 2])
    for (const gainDb of [6, -12, 3])
      coefNear(lume.dsp.iirCoef('peaking', f, 16000, q, gainDb),
               rbjPeaking(f, 16000, q, gainDb),
               'peaking sweep ' + f + '/q=' + q + '/g=' + gainDb);
print('PASS iirCoef peakingEQ gold + 3x3x3 double-oracle sweep');

/* gainDb domain: peaking requires a finite non-zero value; other types must
 * reject any supplied gain rather than silently ignoring it. */
check(lume.dsp.iirCoef('peaking', 1000, 16000) === -3, 'peaking -3 missing gainDb');
check(lume.dsp.iirCoef('peaking', 1000, 16000, 2) === -3, 'peaking -3 gain omitted after q');
for (const bad of [undefined, 0, -0, NaN, Infinity, -Infinity, '6', null, {}, 1e6])
  check(lume.dsp.iirCoef('peaking', 1000, 16000, 2, bad) === -3, 'peaking -3 gain ' + bad);
for (const type of ['lowpass', 'highpass', 'bandpass', 'notch'])
  check(lume.dsp.iirCoef(type, 1000, 16000, undefined, 6) === -3, type + ' -3 rejects gainDb');
check(isF32(lume.dsp.iirCoef('lowpass', 1000, 16000, undefined, undefined)),
      'non-peaking accepts explicit undefined gainDb');
print('PASS peakingEQ negative codes: missing/zero/non-finite gain, non-peaking rejection');

/* ---- r247: stateful streaming IIR ---- */
function isF64(v) { return Object.prototype.toString.call(v) === '[object Float64Array]'; }
const st = lume.dsp.iirState();
check(isF64(st) && st.length === 8, 'iirState returns Float64Array(8)');
check(lume.dsp.iirInit(st, lp) === 0, 'iirInit returns 0');
for (let i = 0; i < 5; i++) check(st[i] === lp[i], 'iirInit snapshots coef ' + i);
check(st[5] === 0 && st[6] === 0, 'iirInit zeroes z1/z2');

/* Double stream oracle: z carries across chunk boundaries in double, output
 * samples are frounded (the Float32 sample boundary). */
function df2tStream(coef, chunks) {
  const b0 = coef[0], b1 = coef[1], b2 = coef[2], a1 = coef[3], a2 = coef[4];
  let z1 = 0, z2 = 0;
  return chunks.map(chunk => {
    const out = new Float32Array(chunk.length);
    for (let i = 0; i < chunk.length; i++) {
      const x = chunk[i], y = b0 * x + z1;
      z1 = b1 * x - a1 * y + z2; z2 = b2 * x - a2 * y;
      out[i] = Math.fround(y);
    }
    return out;
  });
}
const chunks = [f32([1, 1, 1, 1]), f32([1, 0, -1, 0]), f32([0.5, -0.5, 0.25])];
const goldChunks = df2tStream(lp, chunks);
const st2 = lume.dsp.iirState();
check(lume.dsp.iirInit(st2, lp) === 0, 'iirInit second state');
for (let k = 0; k < chunks.length; k++) {
  check(lume.dsp.iirRun(st2, chunks[k]) === 0, 'iirRun chunk ' + k);
  for (let i = 0; i < chunks[k].length; i++)
    near(chunks[k][i], goldChunks[k][i], coefTolerance(goldChunks[k][i]),
         'stateful chunk ' + k + ' sample ' + i);
}
/* One chunk stateful must equal one stateless call bit-for-bit. */
const oneState = f32(new Array(16).fill(1)), oneStateless = f32(new Array(16).fill(1));
const st3 = lume.dsp.iirState(); lume.dsp.iirInit(st3, lp);
check(lume.dsp.iirRun(st3, oneState) === 0, 'iirRun equivalence');
check(lume.dsp.iirFilter(lp, oneStateless) === 0, 'iirFilter equivalence');
for (let i = 0; i < 16; i++)
  check(oneState[i] === oneStateless[i], 'stateful == stateless at ' + i);
print('PASS stateful DF2T cross-chunk stream vs double oracle + stateless equivalence');

/* r245 gold DC sequence: 20 Hz highpass, default Q, 16 kHz, 512 samples per
 * chunk, input DC 0.1. Gold was computed with double coefficients; the API
 * snapshots Float32 coefficients from iirCoef, so a 3e-6 tolerance covers the
 * float rounding delta (~1.1e-6). Stateful converges toward zero; the r245
 * stateless filter stayed at 0.000601 forever. */
const hp = lume.dsp.iirCoef('highpass', 20, 16000);
const st4 = lume.dsp.iirState();
check(lume.dsp.iirInit(st4, hp) === 0, 'iirInit DC state');
const goldMeans = [0.000601, -0.000668, 0.000072, -0.000006, 0];
for (let blk = 0; blk < goldMeans.length; blk++) {
  const dcChunk = f32(new Array(512).fill(0.1));
  check(lume.dsp.iirRun(st4, dcChunk) === 0, 'iirRun DC block ' + blk);
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += dcChunk[i];
  near(sum / 512, goldMeans[blk], 3e-6, 'stateful DC block mean ' + blk);
}
print('PASS stateful DC convergence: 0.000601, -0.000668, 0.000072, -0.000006, 0');

/* Negative codes: -1 type, -2 state/buf length or missing magic, -3 domain. */
check(lume.dsp.iirState(1) instanceof Object, 'iirState ignores extra args');
for (const bad of [[], new Float64Array(8), new Float32Array(8), 7, null]) {
  check(lume.dsp.iirInit(bad, lp) === (isF64(bad) && bad.length === 8 ? -2 : -1),
        'iirInit -1/-2 state ' + bad);
  check(lume.dsp.iirRun(bad, f32([1])) === (isF64(bad) && bad.length === 8 ? -2 : -1),
        'iirRun -1/-2 state ' + bad);
}
const goodState = lume.dsp.iirState(); lume.dsp.iirInit(goodState, lp);
check(lume.dsp.iirInit(goodState, [1, 2, 3, 4, 5]) === -1, 'iirInit -1 coef plain array');
check(lume.dsp.iirInit(goodState, new Float64Array(5)) === -1, 'iirInit -1 coef Float64');
check(lume.dsp.iirInit(goodState, new Float32Array(4)) === -2, 'iirInit -2 coef length 4');
check(lume.dsp.iirRun(goodState, [1]) === -1, 'iirRun -1 buf plain array');
check(lume.dsp.iirRun(goodState, new Float64Array(1)) === -1, 'iirRun -1 buf Float64');
check(lume.dsp.iirRun(goodState, new Float32Array(0)) === -2, 'iirRun -2 empty buf');
for (const bad of [NaN, Infinity, -Infinity]) {
  const corrupt = lume.dsp.iirState(); lume.dsp.iirInit(corrupt, lp); corrupt[3] = bad;
  check(lume.dsp.iirRun(corrupt, f32([1])) === -3, 'iirRun -3 coef ' + bad);
}
print('PASS stateful negative codes: -1 type, -2 layout/magic, -3 non-finite state');

const iterations = 2000;
let start = Date.now();
for (let i = 0; i < iterations; i++) {
  let sum = 0;
  for (let k = 0; k < nSine; k++) sum += sine[k] * sine[k];
  Math.sqrt(sum / nSine);
}
const jsMs = (Date.now() - start) / iterations;
start = Date.now();
for (let i = 0; i < iterations; i++) lume.dsp.rms(sine);
const nativeMs = (Date.now() - start) / iterations;
print('PERF 1024-sample rms mean over ' + iterations + ' calls: JS=' + jsMs.toFixed(4) +
      ' ms native=' + nativeMs.toFixed(4) + ' ms (host single sample; not ESP32-S3)');

const jsCoef = rbj('lowpass', 1000, 16000, Q);
const seed = new Float32Array(1024);
for (let i = 0; i < 1024; i++) seed[i] = 0.5 * Math.sin(i * 0.1);
const jsBuf = new Float32Array(seed);
const nativeBuf = new Float32Array(seed);
start = Date.now();
for (let i = 0; i < iterations; i++) {
  const c = jsCoef, b0 = c[0], b1 = c[1], b2 = c[2], a1 = c[3], a2 = c[4];
  let z1 = 0, z2 = 0;
  for (let k = 0; k < 1024; k++) {
    const x = jsBuf[k], y = b0 * x + z1;
    z1 = b1 * x - a1 * y + z2; z2 = b2 * x - a2 * y; jsBuf[k] = Math.fround(y);
  }
}
const jsIirMs = (Date.now() - start) / iterations;
start = Date.now();
for (let i = 0; i < iterations; i++) { nativeBuf.set(seed); lume.dsp.iirFilter(lp, nativeBuf); }
const nativeIirMs = (Date.now() - start) / iterations;
print('PERF 1024-sample iirFilter mean over ' + iterations + ' calls: JS=' + jsIirMs.toFixed(4) +
      ' ms native=' + nativeIirMs.toFixed(4) + ' ms (host single sample; not ESP32-S3)');
print('ALL IIR CASES PASSED');
print('ALL DSP CASES PASSED');
