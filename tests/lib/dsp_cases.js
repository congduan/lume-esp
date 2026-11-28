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
print('ALL DSP CASES PASSED');
