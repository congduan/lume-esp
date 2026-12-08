/* Live 16 kHz microphone spectrum. r244: native lume.fft.realfft/magnitude
 * (same path as spectrum_music); browser playground supplies synthetic PCM. */
var specW = 400, specH = 200, specBars = 32, specN = 512;
var specLevels = new Array(specBars).fill(0), specPeaks = new Array(specBars).fill(0);
var specRev = signal(0), specHud = signal('TAP TO LISTEN'), specVu = signal(0);
var specRunning = false, specFrames = 0, specFpsFrames = 0, specLastLog = lume._nowMs();
var specPeakHz = 0, specTimer = null;
var specFft = new Float32Array(512), specMag = new Float32Array(256), specMono = new Float32Array(512);
var specWin256 = new Float32Array(256), specWin512 = new Float32Array(512);
var specSum256 = 0, specSum512 = 0;
/* r247: 20 Hz highpass DC blocker. State is held across callbacks so residual
 * DC converges to zero instead of restarting every chunk (r245 stateless). */
var specDcCoef = lume.dsp.iirCoef('highpass', 20, 16000);
var specDcState = lume.dsp.iirState();
lume.dsp.iirInit(specDcState, specDcCoef);
for (var specI = 0; specI < 512; specI++) {
  specWin512[specI] = 0.5 - 0.5 * Math.cos(2 * Math.PI * specI / 511);
  specSum512 += specWin512[specI];
}
for (var specI = 0; specI < 256; specI++) {
  specWin256[specI] = 0.5 - 0.5 * Math.cos(2 * Math.PI * specI / 255);
  specSum256 += specWin256[specI];
}
function specGroupBounds(n, count) {
  var out = [], last = 1, max = n / 2;
  for (var i = 0; i < count; i++) {
    var next = i === count - 1 ? max : Math.max(last + 1,
      Math.round(Math.exp(Math.log(max) * (i + 1) / count)));
    if (next > max) next = max;
    out.push([last, next]); last = next;
  }
  return out;
}
function specBarsFor(mag, n, count) {
  var bounds = specGroupBounds(n, count), scale = 2 / (n === 512 ? specSum512 : specSum256), out = [];
  for (var i = 0; i < bounds.length; i++) {
    var value = 0;
    for (var k = bounds[i][0]; k < bounds[i][1]; k++) value = Math.max(value, mag[k] * scale);
    out.push(Math.max(0, Math.min(1, (20 * Math.log10(value + 1e-6) + 70) / 70)));
  }
  return out;
}
function specChunk(pcm, samples) {
  /* Audio callback: native FFT and numeric assignments only. Rendering and
   * strings are deferred to the timer; this keeps the engine queue responsive. */
  if (!specRunning || samples < specN) return;
  var view = new DataView(pcm), n = specN, i;
  var fftBuf = specFft.subarray(0, n), magBuf = specMag.subarray(0, n / 2);
  var mono = specMono.subarray(0, n), win = n === 512 ? specWin512 : specWin256;
  var sumSq = 0;
  for (i = 0; i < n; i++) {
    var s = (view.getInt16(i * 4, true) + view.getInt16(i * 4 + 2, true)) / 65536;
    mono[i] = s; sumSq += s * s;
  }
  /* Stateful DF2T: z1/z2 persist in specDcState across chunks. */
  if (lume.dsp.iirRun(specDcState, mono) !== 0) return;
  for (i = 0; i < n; i++) fftBuf[i] = mono[i] * win[i];
  var rc = lume.fft.realfft(fftBuf);
  if (rc === 0) rc = lume.fft.magnitude(magBuf, fftBuf);
  if (rc < 0) return;
  specLevels = specBarsFor(magBuf, n, specBars);
  specVu.set(Math.sqrt(sumSq / n));
  var peak = 1;
  for (i = 2; i < n / 2; i++) if (magBuf[i] > magBuf[peak]) peak = i;
  specPeakHz = peak * 16000 / n;
  specFrames++; specFpsFrames++;
}
function specTick() {
  if (!specRunning) return;
  for (var i = 0; i < specBars; i++)
    specPeaks[i] = Math.max(specLevels[i], Math.max(0, specPeaks[i] - 0.025));
  specRev.set(specRev() + 1);
  var now = lume._nowMs();
  if (now - specLastLog >= 1000) {
    var fps = Math.round(specFpsFrames * 1000 / (now - specLastLog));
    var drop = lume.audio.recordStreamDropped ? lume.audio.recordStreamDropped() : 0;
    specHud.set('16kHz  ' + specN + ' FFT  ' + fps + 'fps  drop ' + drop);
    lume.log('SPEC fps=' + fps + ' drop=' + drop + ' peak=' + Math.round(specPeakHz));
    specLastLog = now; specFpsFrames = 0;
  }
}
function specError(code) { specStop(); specHud.set('MIC ERROR ' + code); }
function specStart() {
  if (specRunning) return;
  if (!lume.audio || !lume.audio.recordStream) { specHud.set('MIC UNAVAILABLE'); return; }
  var rc = lume.audio.recordStream({ chunkSamples: 1024, onChunk: specChunk, onError: specError });
  if (rc < 0) { specHud.set('MIC ERROR ' + rc); return; }
  specRunning = true; specLastLog = lume._nowMs(); specFpsFrames = 0;
  specHud.set('16kHz  ' + specN + ' FFT');
  if (specTimer === null) specTimer = lume.system.setInterval(specTick, 50);
}
function specStop() {
  if (!specRunning) return;
  specRunning = false;
  if (specTimer !== null) { lume.system.clearInterval(specTimer); specTimer = null; }
  lume.audio.stopStream();
  specHud.set('TAP TO LISTEN');
}
function specToggle() { if (specRunning) specStop(); else specStart(); }
function specDraw(ctx) {
  specRev();
  ctx.fillColor('#07111D'); ctx.fillRect(0, 0, specW, specH);
  var width = 10, gap = 2, base = specH - 5;
  for (var i = 0; i < specBars; i++) {
    var h = Math.round(specLevels[i] * (specH - 12));
    if (h > 0) {
      ctx.fillColor(specLevels[i] > 0.72 ? '#FF6B79' : specLevels[i] > 0.40 ? '#FFD166' : '#40D8B0');
      ctx.fillRect(5 + i * (width + gap), base - h, width, h);
    }
    var py = base - Math.round(specPeaks[i] * (specH - 12));
    ctx.fillColor('#E9F5FF'); ctx.fillRect(5 + i * (width + gap), py, width, 2);
  }
  return { x: 0, y: 0, w: specW, h: specH };
}

/* r376: center spectrum canvas and HUD inside round safe square on 466x466
 * while keeping the 400x200 spectrum canvas budget anchor untouched. */
var specScreenW = (typeof __lumeScreen === 'object' && __lumeScreen && __lumeScreen.w > 0) ? __lumeScreen.w : 480;
var specScreenH = (typeof __lumeScreen === 'object' && __lumeScreen && __lumeScreen.h > 0) ? __lumeScreen.h : 480;
var specRound = (typeof __lumeScreen === 'object' && __lumeScreen && __lumeScreen.shape === 'round') ||
  (specScreenW === 466 && specScreenH === 466);
var specTextW = 312;
var specTextX = Math.floor((specScreenW - specTextW) / 2);
var specCanvasX = Math.floor((specScreenW - specW) / 2);
var specCanvasY = specRound ? 140 : 149;
var specCanvas = Canvas({ width: specW, height: specH,
  style: { position: 'absolute', x: specCanvasX, y: specCanvasY }, onDraw: specDraw });
var specRoot = View({ style: { width: '100%', height: '100%', background: '#0D1420', scroll: 'none' } }, [
  Text({ text: 'LIVE SPECTRUM', style: { position: 'absolute', x: specTextX, y: specRound ? 74 : 80, width: specTextW, height: 34, fontSize: 24, color: '#F2F7FB', borderRadius: 0 } }),
  Text({ text: function () { return specHud(); }, style: { position: 'absolute', x: specTextX, y: specRound ? 108 : 114, width: specTextW, height: 25, fontSize: 12, color: '#9EB3C6', borderRadius: 0 } }),
  specCanvas,
  Text({ text: function () { return 'VU ' + Math.round(specVu() * 100) + '%'; }, style: { position: 'absolute', x: specTextX, y: specRound ? 344 : 352, width: specTextW, height: 28, fontSize: 18, color: '#40D8B0', borderRadius: 0 } }),
  Text({ text: 'TAP START / STOP   SWIPE UP 256 / 512', style: { position: 'absolute', x: specTextX, y: specRound ? 372 : 382, width: specTextW, height: 22, fontSize: 12, color: '#9EB3C6', textAlign: 'center', borderRadius: 0 } })
]);
lume.gesture.on(specRoot, 'tap', specToggle);
lume.gesture.on(specCanvas, 'tap', specToggle);
lume.gesture.on(specRoot, 'swipe', function (e) {
  if (e.dir === 1) { specN = specN === 512 ? 256 : 512; specHud.set('16kHz  ' + specN + ' FFT'); }
});
lume.gesture.on(specCanvas, 'swipe', function (e) {
  if (e.dir === 1) { specN = specN === 512 ? 256 : 512; specHud.set('16kHz  ' + specN + ' FFT'); }
});
