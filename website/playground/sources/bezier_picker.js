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

/* r379: author in 480-logical space; the __A_* shim scales to 466 for round.
 * PAD: square = 24px margin (fill the screen), round = inscribed safe square.
 * Previously this app hard-coded the ROUND safe box (76/328) even when declared
 * square, so on a 480 square screen the content sat in the middle with ~76px
 * dead margin on all sides -- the "margins too big" complaint. */
var SW = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.w > 0) ? __lumeScreen.w : 480;
var SH = (typeof __lumeScreen !== 'undefined' && __lumeScreen && __lumeScreen.h > 0) ? __lumeScreen.h : 480;
var isRound = (typeof __lumeScreen === 'object' && __lumeScreen && __lumeScreen.shape === 'round') || (SW === 466 && SH === 466);
var PAD = isRound ? 70 : 24;
var CONTENT_W = 480 - PAD * 2;
var LANE_H = isRound ? 27 : 32;
var DOT_SIZE = isRound ? 18 : 24;
var START_X = 6;
var RAIL_W = CONTENT_W - 88;
var END_X = RAIL_W - DOT_SIZE - 6;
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

/* Vertical rhythm: fill [PAD, 480-PAD] top to bottom, no dead margins. */
var GAP = isRound ? 10 : 12;
var HEADER_H = 28;
var SAMPLES_H = 26;
var BTN_H = isRound ? 44 : 52;
var REPLAY_H = isRound ? 44 : 52;
var CARD_H = (480 - PAD * 2) - HEADER_H - SAMPLES_H - BTN_H - REPLAY_H - GAP * 4;

/* Top parameter header */
__A_View({ style: { x: PAD, y: PAD, width: CONTENT_W, height: HEADER_H,
  display: 'flex', flexDirection: 'row', alignItems: 'center', scroll: 'none' } }, [
  __A_Text({
    text: function () {
      if (!hasBezier) return 'CUBIC-BEZIER  bezier n/a';
      return formatParams(sigSelected());
    },
    style: { fontSize: isRound ? 12 : 13, color: hasBezier ? '#E6EDF3' : '#F59E0B', scroll: 'none' }
  })
]);

/* Middle race card: 4 parallel tracks, each driven by its own cubic-bezier */
var lanes = [];
for (i = 0; i < PRESETS.length; i++) {
  (function (idx) {
    var preset = PRESETS[idx];
    var dot = __A_View({ style: {
      position: 'absolute', x: START_X, y: (LANE_H - DOT_SIZE) / 2, width: DOT_SIZE, height: DOT_SIZE,
      background: preset.color, borderRadius: DOT_SIZE, scroll: 'none'
    } });
    dotNodes.push(dot);
    lanes.push(__A_View({ style: {
      width: CONTENT_W - 24, height: LANE_H, display: 'flex', flexDirection: 'row',
      alignItems: 'center', gap: 8, scroll: 'none'
    } }, [
      __A_Text({
        text: preset.name,
        style: {
          width: 56, fontSize: isRound ? 12 : 13, scroll: 'none',
          color: function () { return sigSelected() === idx ? '#FFFFFF' : '#9EB3C6'; }
        }
      }),
      __A_View({ style: {
        width: RAIL_W, height: LANE_H - 4, background: '#1F3147',
        borderRadius: 8, scroll: 'none'
      } }, [dot])
    ]));
  })(i);
}

__A_View({ style: {
  x: PAD, y: PAD + HEADER_H + GAP, width: CONTENT_W, height: CARD_H,
  background: '#132033', borderRadius: 12,
  paddingLeft: 12, paddingRight: 12, paddingTop: 8, paddingBottom: 8, gap: isRound ? 3 : 6,
  display: 'flex', flexDirection: 'column', justifyContent: 'center', scroll: 'none'
} }, lanes);

var CARD_Y = PAD + HEADER_H + GAP;
var SAMPLES_Y = CARD_Y + CARD_H + GAP;

/* Function value readout strip */
__A_View({ style: {
  x: PAD, y: SAMPLES_Y, width: CONTENT_W, height: SAMPLES_H,
  background: '#132033', borderRadius: 8, paddingLeft: 12, paddingRight: 12,
  display: 'flex', flexDirection: 'row', alignItems: 'center', scroll: 'none'
} }, [
  __A_Text({
    text: function () { return sigSamples(); },
    style: { fontSize: isRound ? 12 : 13, color: hasBezier ? '#9EB3C6' : '#F59E0B', scroll: 'none' }
  })
]);

/* Bottom 4 preset buttons -- equal width filling CONTENT_W, touch target >= 48 */
var BTN_W = Math.floor((CONTENT_W - 24 - 8 * (PRESETS.length - 1)) / PRESETS.length);
var presetButtons = [];
for (i = 0; i < PRESETS.length; i++) {
  (function (idx) {
    presetButtons.push(__A_Button({
      title: PRESETS[idx].name,
      style: {
        width: BTN_W, height: BTN_H, borderRadius: 10, fontSize: isRound ? 12 : 13, color: '#FFFFFF',
        background: function () { return sigSelected() === idx ? '#2563EB' : '#1F3147'; }
      },
      onPress: function () { selectPreset(idx); }
    }));
  })(i);
}

var BTN_Y = SAMPLES_Y + SAMPLES_H + GAP;
__A_View({ style: {
  x: PAD, y: BTN_Y, width: CONTENT_W, height: BTN_H,
  display: 'flex', flexDirection: 'row', gap: 8, scroll: 'none'
} }, presetButtons);

/* Replay button takes the very bottom edge of the safe area */
__A_Button({
  title: 'REPLAY',
  style: {
    x: PAD, y: BTN_Y + BTN_H + GAP, width: CONTENT_W, height: REPLAY_H,
    borderRadius: 10, background: '#2563EB', color: '#FFFFFF', fontSize: isRound ? 15 : 16
  },
  onPress: replay
});

/* Initial animation on load */
if (hasBezier) replay();
