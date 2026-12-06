/* r230 adaptive shim copied from examples/adc_meter/app.js:4-22,77-89.
 * Authored on a 480 logical canvas; maps cleanly to 466x466 round screens
 * and is an exact no-op at 480x480. */
var SW = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.w > 0) ? __lumeScreen.w : 480;
var SH = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.h > 0) ? __lumeScreen.h : 480;
var __A_ADAPT = SW !== 480 || SH !== 480;
var __A_KX = SW / 480, __A_KY = SH / 480;
function __A_SX(v) { return Math.round(v * __A_KX); }
function __A_SY(v) { return Math.round(v * __A_KY); }
var __A_XK = ',width,x,borderRadius,borderWidth,gap,margin,marginLeft,marginRight,padding,paddingLeft,paddingRight,minWidth,maxWidth,letterSpacing,translateX,';
var __A_YK = ',height,y,borderRadius,borderWidth,gap,margin,marginTop,marginBottom,padding,paddingTop,paddingBottom,minHeight,maxHeight,lineHeight,translateY,';
function __A_style(s) {
  if (!__A_ADAPT || !s || typeof s !== 'object') return s;
  var o = {}, k;
  for (k in s) {
    var v = s[k];
    if (typeof v === 'number' && __A_XK.indexOf(',' + k + ',') >= 0) o[k] = __A_SX(v);
    else if (typeof v === 'number' && __A_YK.indexOf(',' + k + ',') >= 0) o[k] = __A_SY(v);
    else o[k] = v;
  }
  return o;
}
function __A_props(p, minTouch) {
  if (!__A_ADAPT || !p || typeof p !== 'object') return p;
  var o = {}, k;
  for (k in p) o[k] = (k === 'style') ? __A_style(p[k]) : p[k];
  if (minTouch && p.style && o.style) {
    if (typeof p.style.width === 'number' && p.style.width >= 48 && o.style.width < 48) o.style.width = 48;
    if (typeof p.style.height === 'number' && p.style.height >= 48 && o.style.height < 48) o.style.height = 48;
  }
  return o;
}
function __A_View(p, kids) { return View(__A_props(p, !!(p && p.onPress)), kids); }
function __A_Text(p, kids) { return Text(__A_props(p), kids); }
function __A_Button(p, kids) { return Button(__A_props(p, true), kids); }

/** r327: Frame Budget Monitor -- consumer app for profile-only lume.perf.onFrame.
 *
 *  Displays per-tick frame cost (vs 16000 us budget), tick start jitter (vs
 *  2000 us budget), PSRAM free / largest contiguous block, and QuickJS live
 *  allocation count. A TOGGLE LOAD button starts/stops a 16 ms synthetic CPU
 *  interval (Math.sqrt accumulation, no pixel draw) so idle vs active 16 ms
 *  timer overhead can be compared side by side.
 *
 *  Non-profile builds and the browser playground do not expose lume.perf.onFrame;
 *  the app shows "perf n/a" and renders the rest of the UI without throwing.
 *  ASCII-only copy (r64). Emulated timings are not on-device measurements. */

var SAFE_X = 76;
var CONTENT_W = 328;
var BAR_W = 300;
var COST_BUDGET_US = 16000;
var LATE_BUDGET_US = 2000;
var WIN_CAP = 64;

var hasPerf = (typeof lume === 'object' && lume !== null &&
               lume.perf && typeof lume.perf.onFrame === 'function');

/* Latest profiler scalars written in onFrame (zero heap allocation per tick). */
var lastTick = 0;
var lastCost = 0;
var lastLate = 0;
var lastHeapFree = 0;
var lastHeapLargest = 0;
var lastLive = 0;

/* Pre-allocated 1-second summary window (no per-tick allocations or logs). */
var winCosts = new Array(WIN_CAP);
var winSort = new Array(WIN_CAP);
var winCount = 0;
var winSum = 0;
var winMaxLate = 0;

/* Reactive UI signals (updated at 4 Hz so UI refreshes do not distort costUs). */
var sigTick = signal(0);
var sigCost = signal(0);
var sigLate = signal(0);
var sigHeapFree = signal(0);
var sigHeapLargest = signal(0);
var sigLive = signal(0);
var sigLoad = signal(false);

var loadTimer = null;
var loadSink = 0;

function runLoadTick() {
  var acc = 0;
  for (var i = 1; i <= 1200; i++) acc += Math.sqrt(i + (loadSink & 7));
  loadSink = Math.round(acc);
}

function toggleLoad() {
  if (loadTimer !== null) {
    lume.system.clearInterval(loadTimer);
    loadTimer = null;
    sigLoad.set(false);
  } else {
    loadTimer = lume.system.setInterval(runLoadTick, 16);
    sigLoad.set(true);
  }
}

function clamp01(v) {
  if (v <= 0) return 0;
  if (v >= 1) return 1;
  return v;
}

function barPx(value, budget) {
  var full = __A_ADAPT ? __A_SX(BAR_W) : BAR_W;
  return Math.round(clamp01(value / budget) * full);
}

function toKb(bytes) {
  return Math.round(bytes / 1024);
}

function computeP99(n) {
  if (n <= 0) return 0;
  var count = n > WIN_CAP ? WIN_CAP : n;
  var i, j, key;
  for (i = 0; i < count; i++) winSort[i] = winCosts[i];
  for (i = 1; i < count; i++) {
    key = winSort[i];
    j = i - 1;
    while (j >= 0 && winSort[j] > key) {
      winSort[j + 1] = winSort[j];
      j--;
    }
    winSort[j + 1] = key;
  }
  var idx = Math.floor((count - 1) * 0.99);
  return winSort[idx];
}

function flushUi() {
  sigTick.set(lastTick);
  sigCost.set(lastCost);
  sigLate.set(lastLate);
  sigHeapFree.set(lastHeapFree);
  sigHeapLargest.set(lastHeapLargest);
  sigLive.set(lastLive);
}

function logSummary() {
  if (winCount <= 0) return;
  var avgCost = Math.round(winSum / winCount);
  var p99 = computeP99(winCount);
  var maxLate = winMaxLate;
  winCount = 0;
  winSum = 0;
  winMaxLate = 0;
  lume.log('FRAME avgCost=' + avgCost + ' p99=' + p99 + ' maxLate=' + maxLate +
           ' tick=' + lastTick + ' heapFree=' + lastHeapFree +
           ' live=' + lastLive + ' load=' + (sigLoad() ? 1 : 0));
}

if (hasPerf) {
  lume.perf.onFrame(function (s) {
    lastTick = s.tick;
    lastCost = s.costUs;
    lastLate = s.lateUs;
    lastHeapFree = s.heapFree;
    lastHeapLargest = s.heapLargest;
    lastLive = s.live;
    if (winCount < WIN_CAP) winCosts[winCount] = s.costUs;
    winCount++;
    winSum += s.costUs;
    if (s.lateUs > winMaxLate) winMaxLate = s.lateUs;
  });
  lume.system.setInterval(flushUi, 250);
  lume.system.setInterval(logSummary, 1000);
}

/* Full-bleed backdrop */
__A_View({ style: { x: 0, y: 0, width: 480, height: 480, background: '#0B1220',
  borderWidth: 0, borderRadius: 0 } });

/* Header row inside [76, 404] round safe square */
__A_View({ style: { x: SAFE_X, y: 76, width: CONTENT_W, height: 32,
  display: 'flex', flexDirection: 'row', justifyContent: 'space-between',
  alignItems: 'center', scroll: 'none' } }, [
  __A_Text({ text: 'FRAME BUDGET',
    style: { fontSize: 18, color: '#E6EDF3', scroll: 'none' } }),
  __A_Text({
    text: function () {
      if (!hasPerf) return 'perf n/a';
      return sigLoad() ? 'LOAD ON' : 'PROFILE ON';
    },
    style: { fontSize: 13, color: hasPerf ? '#40D8B0' : '#F59E0B', scroll: 'none' }
  })
]);

/* Top telemetry readout card */
__A_View({ style: { x: SAFE_X, y: 112, width: CONTENT_W, height: 48,
  background: '#132033', borderRadius: 10, paddingLeft: 12, paddingRight: 12,
  display: 'flex', flexDirection: 'row', alignItems: 'center', scroll: 'none' } }, [
  __A_Text({
    text: function () {
      if (!hasPerf) return 'perf n/a (enable LUME_PERF_PROFILE)';
      return 'TICK ' + sigTick() + '  COST ' + sigCost() + 'us  LATE ' + sigLate() + 'us';
    },
    style: { fontSize: 13, color: '#E6EDF3', scroll: 'none' }
  })
]);

/* Middle budget bars card: costUs vs 16000 us, lateUs vs 2000 us */
__A_View({ style: { x: SAFE_X, y: 168, width: CONTENT_W, height: 108,
  background: '#132033', borderRadius: 10, paddingLeft: 14, paddingRight: 14,
  paddingTop: 10, paddingBottom: 10, gap: 6,
  display: 'flex', flexDirection: 'column', justifyContent: 'center', scroll: 'none' } }, [
  __A_Text({
    text: function () {
      var pct = Math.round((sigCost() / COST_BUDGET_US) * 100);
      return 'COST / 16000us (' + pct + '%)';
    },
    style: { fontSize: 12, color: '#9EB3C6', scroll: 'none' }
  }),
  __A_View({ style: { width: BAR_W, height: 14, background: '#1F3147',
    borderRadius: 6, scroll: 'none' } }, [
    View({ style: { position: 'absolute', x: 0, y: 0,
      width: function () { return barPx(sigCost(), COST_BUDGET_US); },
      height: __A_ADAPT ? __A_SY(14) : 14,
      background: '#40D8B0', borderRadius: 6, scroll: 'none' } })
  ]),
  __A_Text({
    text: function () {
      var pct = Math.round((sigLate() / LATE_BUDGET_US) * 100);
      return 'LATE / 2000us (' + pct + '%)';
    },
    style: { fontSize: 12, color: '#9EB3C6', scroll: 'none' }
  }),
  __A_View({ style: { width: BAR_W, height: 14, background: '#1F3147',
    borderRadius: 6, scroll: 'none' } }, [
    View({ style: { position: 'absolute', x: 0, y: 0,
      width: function () { return barPx(sigLate(), LATE_BUDGET_US); },
      height: __A_ADAPT ? __A_SY(14) : 14,
      background: '#38BDF8', borderRadius: 6, scroll: 'none' } })
  ])
]);

/* Bottom heap + live allocation card */
__A_View({ style: { x: SAFE_X, y: 284, width: CONTENT_W, height: 58,
  background: '#132033', borderRadius: 10, paddingLeft: 14, paddingRight: 14,
  paddingTop: 8, paddingBottom: 8, gap: 4,
  display: 'flex', flexDirection: 'column', justifyContent: 'center', scroll: 'none' } }, [
  __A_Text({
    text: function () {
      return 'HEAP ' + toKb(sigHeapFree()) + ' KB  LARGEST ' + toKb(sigHeapLargest()) + ' KB';
    },
    style: { fontSize: 13, color: '#E6EDF3', scroll: 'none' }
  }),
  __A_Text({
    text: function () {
      return 'LIVE ' + sigLive() + '  LOAD ' + (sigLoad() ? 'ON' : 'OFF');
    },
    style: { fontSize: 13, color: '#9EB3C6', scroll: 'none' }
  })
]);

/* Synthetic 16 ms interval load toggle button (>= 48 px height) */
__A_Button({
  title: 'TOGGLE LOAD',
  style: { x: SAFE_X, y: 350, width: CONTENT_W, height: 48, borderRadius: 10,
    background: '#2563EB', color: '#FFFFFF', fontSize: 15 },
  onPress: toggleLoad
});
