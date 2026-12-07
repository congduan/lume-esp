import '../../runtime/shell.js';

/* r230 adaptive shim copied from examples/bezier_picker/app.js:1-35
 * (derived from examples/frame_budget/app.js:1-35).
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

/** r330: Spring Physics Tuner -- consumer app for lume.anim.easingSpring().
 *
 *  Plots the analytical displacement curve on a single static-until-tuned Canvas
 *  (328x80, < 1/6 of 480x480) and drives a live marker View across a track via
 *  lume.anim.to(..., { durationMs: sp.durationMs, easing: sp.fn }) on the shared
 *  16 ms JS-paced soft scheduler. Uses shell.Slider (runtime/shell.js:800) for
 *  stiffness / damping / mass tuning plus REPLAY and NEXT PRESET actions.
 *  All visible copy is pure ASCII (r64). Degrades cleanly if easingSpring is absent. */

lume.theme.set({
  colors: {
    bg: '#0B1220', primary: '#0B1220', surface: '#132033', surfaceAlt: '#1F3147',
    text: '#E6EDF3', textDim: '#9EB3C6', accent: '#40D8B0',
    danger: '#FF6B79', success: '#40D8B0'
  },
  radius: 10,
  spacing: 8
});

var SAFE_X = 36;
var CONTENT_W = 328;
var CANVAS_W = __A_ADAPT ? __A_SX(CONTENT_W) : CONTENT_W;
var CANVAS_H = __A_ADAPT ? __A_SY(80) : 80;
var SLIDER_W = __A_ADAPT ? __A_SX(272) : 272;
var SLIDER_H = Math.max(40, __A_ADAPT ? __A_SY(40) : 40);
var START_X = 12;
var END_X = 200;
var DOT_SIZE = 16;

var hasSpring = (typeof lume === 'object' && lume !== null &&
                 lume.anim && typeof lume.anim.easingSpring === 'function');

var PRESETS = [
  { name: 'SOFT',   stiffness: 80,  damping: 6,  mass: 2.0 },
  { name: 'MID',    stiffness: 100, damping: 20, mass: 1.0 },
  { name: 'SNAPPY', stiffness: 360, damping: 22, mass: 0.5 }
];

var sigPreset = signal(0);
var sigStiffness = signal(PRESETS[0].stiffness);
var sigDamping = signal(PRESETS[0].damping);
var sigMass = signal(PRESETS[0].mass);
var sigDuration = signal(0);
var sigZeta = signal(0);
var sigKind = signal('UNDER');
var sigCurveVer = signal(0);

var curSpring = null;
var playStartMs = 0;
var playRunning = false;
var dotNode = 0;

function nowMs() {
  if (typeof lume === 'object' && lume !== null) {
    if (typeof lume._nowMs === 'function') return lume._nowMs();
    if (lume.system && typeof lume.system.time === 'function') return lume.system.time();
  }
  return Date.now();
}

function fmt2(v) {
  return (Math.round(v * 100) / 100).toFixed(2);
}

function fmt1(v) {
  return (Math.round(v * 10) / 10).toFixed(1);
}

function kindFromZeta(z) {
  if (z < 1 - 1e-6) return 'UNDER';
  if (z > 1 + 1e-6) return 'OVER';
  return 'CRIT';
}

function logSample(xVal) {
  if (typeof lume !== 'object' || !lume || typeof lume.log !== 'function') return;
  var kindLower = sigKind().toLowerCase();
  lume.log('SPRING DUR ' + sigDuration() + ' RATIO ' + fmt2(sigZeta()) +
           ' KIND ' + kindLower + ' X ' + xVal);
}

/* Rebuild easingSpring() ONLY when parameters change, never per tick. */
function rebuildSpring() {
  var k = sigStiffness();
  var d = sigDamping();
  var m = sigMass();
  var z = d / (2 * Math.sqrt(k * m));
  sigZeta.set(z);
  sigKind.set(kindFromZeta(z));
  if (!hasSpring) {
    curSpring = null;
    sigDuration.set(0);
    sigCurveVer.set(sigCurveVer() + 1);
    return;
  }
  curSpring = lume.anim.easingSpring({ stiffness: k, damping: d, mass: m });
  sigDuration.set(curSpring.durationMs);
  sigCurveVer.set(sigCurveVer() + 1);
}

function replay() {
  if (!hasSpring || !curSpring || !dotNode) return;
  var x0 = __A_ADAPT ? __A_SX(START_X) : START_X;
  var x1 = __A_ADAPT ? __A_SX(END_X) : END_X;
  playStartMs = nowMs();
  playRunning = true;
  logSample(x0);
  lume.anim.to(dotNode, {
    attr: 'x',
    from: x0,
    to: x1,
    durationMs: curSpring.durationMs,
    easing: curSpring.fn,
    onComplete: function () {
      playRunning = false;
      logSample(x1);
    }
  });
}

function onParamChange() {
  rebuildSpring();
  replay();
}

function nextPreset() {
  var idx = (sigPreset() + 1) % PRESETS.length;
  sigPreset.set(idx);
  var p = PRESETS[idx];
  sigStiffness.set(p.stiffness);
  sigDamping.set(p.damping);
  sigMass.set(p.mass);
  onParamChange();
}

rebuildSpring();

/* Safe-area frame + inner content canvas */
var frame = __A_View({ style: {
  width: '100%', height: '100%', background: '#0B1220',
  display: 'flex', flexDirection: 'column', padding: 40, gap: 0,
  borderWidth: 0, borderRadius: 0, scroll: 'none'
} });
var root = __A_View({ parent: frame, style: {
  width: '100%', height: '100%', background: '#0B1220',
  padding: 0, gap: 0, borderWidth: 0, borderRadius: 0, scroll: 'none'
} });

/* Top parameter header inside [76, 404] round safe square */
__A_View({ parent: root, style: {
  x: SAFE_X, y: 36, width: CONTENT_W, height: 20,
  display: 'flex', flexDirection: 'row', alignItems: 'center', scroll: 'none'
} }, [
  __A_Text({
    text: function () {
      if (!hasSpring) return 'SPRING  spring n/a';
      return 'SPRING  K ' + sigStiffness() + '  D ' + sigDamping() + '  M ' + fmt1(sigMass());
    },
    style: { fontSize: 12, color: hasSpring ? '#E6EDF3' : '#F59E0B', scroll: 'none' }
  })
]);

/* Middle curve plot Canvas (328x80; redrawn only when sigCurveVer changes) */
Canvas({
  parent: root,
  width: CANVAS_W,
  height: CANVAS_H,
  style: {
    x: __A_ADAPT ? __A_SX(SAFE_X) : SAFE_X,
    y: __A_ADAPT ? __A_SY(58) : 58,
    borderRadius: 0,
    scroll: 'none'
  },
  onDraw: function (c) {
    /* Subscribe to parameter changes only. */
    sigCurveVer();
    var w = CANVAS_W;
    var h = CANVAS_H;
    var padX = 10;
    var yZero = h - 10;
    var yOne = Math.round(h * 0.38);
    var spanY = yZero - yOne;
    c.fillColor('#132033');
    c.fillRect(0, 0, w, h);
    /* Reference lines: baseline (0) and target (1.0) */
    c.line(padX, yZero, w - padX, yZero, '#1F3147', 1);
    c.line(padX, yOne, w - padX, yOne, '#334155', 1);
    if (!curSpring) return;
    var fn = curSpring.fn;
    var steps = 64;
    var pts = [];
    var i, t, yVal, px, py;
    for (i = 0; i <= steps; i++) {
      t = i / steps;
      yVal = fn(t);
      px = Math.round(padX + t * (w - 2 * padX));
      py = Math.round(yZero - yVal * spanY);
      if (py < 2) py = 2;
      if (py > h - 2) py = h - 2;
      pts.push([px, py]);
    }
    c.polyline(pts, '#40D8B0', 2);
  }
});

/* Live spring-driven dot track right beneath the curve */
dotNode = __A_View({ style: {
  position: 'absolute', x: START_X, y: 3, width: DOT_SIZE, height: DOT_SIZE,
  background: '#40D8B0', borderWidth: 0, borderRadius: 8, scroll: 'none'
} });

__A_View({ parent: root, style: {
  x: SAFE_X, y: 140, width: CONTENT_W, height: 22,
  background: '#132033', borderWidth: 0, borderRadius: 8, padding: 0, scroll: 'none'
} }, [
  __A_View({ style: {
    position: 'absolute', x: START_X, y: 9, width: CONTENT_W - 2 * START_X, height: 4,
    background: '#1F3147', borderWidth: 0, borderRadius: 2, scroll: 'none'
  } }),
  __A_View({ style: {
    position: 'absolute', x: END_X + Math.floor(DOT_SIZE / 2), y: 3, width: 2, height: 16,
    background: '#F59E0B', borderWidth: 0, borderRadius: 0, scroll: 'none'
  } }),
  dotNode
]);

/* Parameter sliders using shell.Slider (runtime/shell.js:800) */
function makeSliderRow(yPos, labelText, minV, maxV, stepV, sig, onSet) {
  var rowX = SAFE_X;
  __A_Text({
    parent: root,
    text: labelText,
    style: {
      x: rowX, y: yPos + 12, width: 48, height: 18,
      fontSize: 12, color: '#9EB3C6', scroll: 'none'
    }
  });
  lume.ui.shell.Slider({
    parent: root,
    x: __A_ADAPT ? __A_SX(rowX + 54) : (rowX + 54),
    y: __A_ADAPT ? __A_SY(yPos) : yPos,
    width: SLIDER_W,
    height: SLIDER_H,
    knobDiameter: 32,
    min: minV,
    max: maxV,
    step: stepV,
    value: sig,
    onChange: function (v) {
      onSet(v);
      onParamChange();
    }
  });
}

makeSliderRow(166, 'STF', 40, 400, 10, sigStiffness, function (v) { sigStiffness.set(v); });
makeSliderRow(208, 'DMP', 2, 60, 1, sigDamping, function (v) { sigDamping.set(v); });
makeSliderRow(250, 'MAS', 0.5, 3, 0.5, sigMass, function (v) { sigMass.set(v); });

/* Bottom physics readout */
__A_View({ parent: root, style: {
  x: SAFE_X, y: 292, width: CONTENT_W, height: 20,
  display: 'flex', flexDirection: 'row', alignItems: 'center', scroll: 'none'
} }, [
  __A_Text({
    text: function () {
      if (!hasSpring) return 'DUR 0ms  RATIO 0.00  N/A';
      return 'DUR ' + sigDuration() + 'ms  RATIO ' + fmt2(sigZeta()) + '  ' + sigKind();
    },
    style: { fontSize: 12, color: '#9EB3C6', scroll: 'none' }
  })
]);

/* Bottom action buttons (>= 48x48 touch targets) */
__A_Button({
  parent: root,
  title: 'REPLAY',
  style: {
    x: SAFE_X, y: 316, width: 160, height: 48,
    borderRadius: 10, background: '#2563EB', color: '#FFFFFF', fontSize: 14
  },
  onPress: replay
});

__A_Button({
  parent: root,
  title: 'NEXT PRESET',
  style: {
    x: SAFE_X + 168, y: 316, width: 160, height: 48,
    borderRadius: 10, background: '#1F3147', color: '#FFFFFF', fontSize: 14
  },
  onPress: nextPreset
});

/* Periodic telemetry summary (~30 ticks = 480 ms while active, 1 s idle) for serial log verification. */
var logTicks = 0;
var logTimer = lume.system.setInterval(function () {
  if (!hasSpring || !curSpring) return;
  logTicks++;
  var x0 = __A_ADAPT ? __A_SX(START_X) : START_X;
  var x1 = __A_ADAPT ? __A_SX(END_X) : END_X;
  if (playRunning) {
    var elapsed = nowMs() - playStartMs;
    var t = curSpring.durationMs > 0 ? elapsed / curSpring.durationMs : 1;
    var xVal = Math.round(x0 + (x1 - x0) * curSpring.fn(t));
    logSample(xVal);
  } else if (logTicks % 2 === 0) {
    logSample(x1);
  }
}, 480);

lume.app.onPause(function () {
  lume.system.clearInterval(logTimer);
});

/* Initial animation on load */
if (hasSpring) replay();
