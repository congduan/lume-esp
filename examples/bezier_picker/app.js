/* r230 adaptive shim copied from examples/frame_budget/app.js:1-35.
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

/** r328: Cubic-Bezier Easing Picker -- consumer app for lume.anim.easingCubicBezier.
 *
 *  Races four View markers across parallel tracks using distinct cubic-bezier
 *  curves (EASE, IN-OUT, BACK, SNAP) on the shared 16 ms soft scheduler.
 *  No Canvas pixels are allocated. Pure ASCII copy (r64).
 *  Degrades cleanly to "bezier n/a" if easingCubicBezier is absent. */

var SAFE_X = 76;
var CONTENT_W = 328;
var RAIL_W = 240;
var DOT_SIZE = 20;
var START_X = 6;
var END_X = 180;
var DURATION_MS = 900;

var hasBezier = (typeof lume === 'object' && lume !== null &&
                 lume.anim && typeof lume.anim.easingCubicBezier === 'function');

var PRESETS = [
  { name: 'EASE',   p: [0.25, 0.10, 0.25, 1.00], color: '#40D8B0' },
  { name: 'IN-OUT', p: [0.45, 0.05, 0.55, 0.95], color: '#38BDF8' },
  { name: 'BACK',   p: [0.34, 1.56, 0.64, 1.00], color: '#F59E0B' },
  { name: 'SNAP',   p: [0.16, 1.25, 0.30, 1.00], color: '#F472B6' }
];

var curveFns = [];
var i;
if (hasBezier) {
  for (i = 0; i < PRESETS.length; i++) {
    var cp = PRESETS[i].p;
    curveFns.push(lume.anim.easingCubicBezier(cp[0], cp[1], cp[2], cp[3]));
  }
}

var sigSelected = signal(0);
var sigSamples = signal('');
var dotNodes = [];

function fmt2(v) {
  return (Math.round(v * 100) / 100).toFixed(2);
}

function formatParams(idx) {
  var p = PRESETS[idx].p;
  return 'CUBIC-BEZIER P1 ' + fmt2(p[0]) + ',' + fmt2(p[1]) +
         ' P2 ' + fmt2(p[2]) + ',' + fmt2(p[3]);
}

function updateSamples(idx) {
  if (!hasBezier) {
    sigSamples.set('bezier n/a');
    return;
  }
  var fn = curveFns[idx];
  sigSamples.set('f(0.25)=' + fmt2(fn(0.25)) +
                 '  f(0.5)=' + fmt2(fn(0.5)) +
                 '  f(0.75)=' + fmt2(fn(0.75)));
}

function replay() {
  updateSamples(sigSelected());
  if (!hasBezier) return;
  var x0 = __A_ADAPT ? __A_SX(START_X) : START_X;
  var x1 = __A_ADAPT ? __A_SX(END_X) : END_X;
  for (var k = 0; k < dotNodes.length; k++) {
    lume.anim.to(dotNodes[k], {
      attr: 'x',
      from: x0,
      to: x1,
      durationMs: DURATION_MS,
      easing: curveFns[k]
    });
  }
}

function selectPreset(idx) {
  sigSelected.set(idx);
  replay();
}

updateSamples(0);

/* Full-bleed backdrop */
__A_View({ style: { x: 0, y: 0, width: 480, height: 480, background: '#0B1220',
  borderWidth: 0, borderRadius: 0 } });

/* Top parameter header inside [76, 404] round safe square */
__A_View({ style: { x: SAFE_X, y: 76, width: CONTENT_W, height: 28,
  display: 'flex', flexDirection: 'row', alignItems: 'center', scroll: 'none' } }, [
  __A_Text({
    text: function () {
      if (!hasBezier) return 'CUBIC-BEZIER  bezier n/a';
      return formatParams(sigSelected());
    },
    style: { fontSize: 12, color: hasBezier ? '#E6EDF3' : '#F59E0B', scroll: 'none' }
  })
]);

/* Middle race card: 4 parallel tracks, each driven by its own cubic-bezier */
var lanes = [];
for (i = 0; i < PRESETS.length; i++) {
  (function (idx) {
    var preset = PRESETS[idx];
    var dot = __A_View({ style: {
      position: 'absolute', x: START_X, y: 3, width: DOT_SIZE, height: DOT_SIZE,
      background: preset.color, borderRadius: 10, scroll: 'none'
    } });
    dotNodes.push(dot);
    lanes.push(__A_View({ style: {
      width: 304, height: 30, display: 'flex', flexDirection: 'row',
      alignItems: 'center', gap: 8, scroll: 'none'
    } }, [
      __A_Text({
        text: preset.name,
        style: {
          width: 56, fontSize: 12, scroll: 'none',
          color: function () { return sigSelected() === idx ? '#FFFFFF' : '#9EB3C6'; }
        }
      }),
      __A_View({ style: {
        width: RAIL_W, height: 26, background: '#1F3147',
        borderRadius: 8, scroll: 'none'
      } }, [dot])
    ]));
  })(i);
}

__A_View({ style: {
  x: SAFE_X, y: 108, width: CONTENT_W, height: 152,
  background: '#132033', borderRadius: 10,
  paddingLeft: 12, paddingRight: 12, paddingTop: 10, paddingBottom: 10, gap: 4,
  display: 'flex', flexDirection: 'column', justifyContent: 'center', scroll: 'none'
} }, lanes);

/* Function value readout strip */
__A_View({ style: {
  x: SAFE_X, y: 266, width: CONTENT_W, height: 26,
  background: '#132033', borderRadius: 8, paddingLeft: 12, paddingRight: 12,
  display: 'flex', flexDirection: 'row', alignItems: 'center', scroll: 'none'
} }, [
  __A_Text({
    text: function () { return sigSamples(); },
    style: { fontSize: 12, color: hasBezier ? '#9EB3C6' : '#F59E0B', scroll: 'none' }
  })
]);

/* Bottom 4 preset buttons (each 76x48 >= 48x48 touch target) */
var presetButtons = [];
for (i = 0; i < PRESETS.length; i++) {
  (function (idx) {
    presetButtons.push(__A_Button({
      title: PRESETS[idx].name,
      style: {
        width: 76, height: 48, borderRadius: 10, fontSize: 12, color: '#FFFFFF',
        background: function () { return sigSelected() === idx ? '#2563EB' : '#1F3147'; }
      },
      onPress: function () { selectPreset(idx); }
    }));
  })(i);
}

__A_View({ style: {
  x: SAFE_X, y: 298, width: CONTENT_W, height: 48,
  display: 'flex', flexDirection: 'row', gap: 8, scroll: 'none'
} }, presetButtons);

/* Replay button (>= 48 px height) */
__A_Button({
  title: 'REPLAY',
  style: {
    x: SAFE_X, y: 354, width: CONTENT_W, height: 48,
    borderRadius: 10, background: '#2563EB', color: '#FFFFFF', fontSize: 15
  },
  onPress: replay
});

/* Initial animation on load */
if (hasBezier) replay();
