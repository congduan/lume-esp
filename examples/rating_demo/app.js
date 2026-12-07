import '../../runtime/shell.js';

/* r230 adaptive: app authored on a 480 logical canvas; map to real screen.
 * At 480 this block is an exact no-op (all wrappers forward unchanged args).
 * Copied verbatim from examples/avatar_demo/app.js lines 3-98. */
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
function __A_ctx(c) {
  if (c.__r230Ctx) return c.__r230Ctx;
  var w = { nodeId: c.nodeId };
  function pt(p) { return [__A_SX(p[0]), __A_SY(p[1])]; }
  function sg(s) { return [__A_SX(s[0]), __A_SY(s[1]), __A_SX(s[2]), __A_SY(s[3])]; }
  w.clear = function () { return c.clear(); };
  w.fillColor = function (x) { return c.fillColor(x); };
  w.fillRect = function (x, y, ww, hh) { return c.fillRect(__A_SX(x), __A_SY(y), __A_SX(ww), __A_SY(hh)); };
  w.line = function (a, b, d, e, col, wd) { return c.line(__A_SX(a), __A_SY(b), __A_SX(d), __A_SY(e), col, wd); };
  w.polyline = function (p, col, wd) { return c.polyline(p.map(pt), col, wd); };
  w.retainPath = function (p, col, wd) { return c.retainPath(p.map(pt), col, wd); };
  w.retainSegments = function (p, col, wd) { return c.retainSegments(p.map(sg), col, wd); };
  w.drawPath = function (id, dx, dy) { return c.drawPath(id, dx === undefined ? 0 : __A_SX(dx), dy === undefined ? 0 : __A_SY(dy)); };
  w.retainImage = function (id, ww, hh, px) {
    var rw = Math.min(SW, __A_SX(ww)), rh = Math.min(SH, __A_SY(hh));
    if (rw === ww && rh === hh) return c.retainImage(id, ww, hh, px);
    var out = new Uint16Array(rw * rh);
    for (var y = 0; y < rh; y++) {
      var sy = Math.min(hh - 1, Math.round(y * hh / rh));
      for (var x = 0; x < rw; x++) {
        var sx = Math.min(ww - 1, Math.round(x * ww / rw));
        out[y * rw + x] = px[sy * ww + sx];
      }
    }
    return c.retainImage(id, rw, rh, out);
  };
  w.drawImage = function (id, dx, dy, flip) { return c.drawImage(id, dx === undefined ? 0 : __A_SX(dx), dy === undefined ? 0 : __A_SY(dy), flip); };
  w.circle = function (x, y, r, col) { return c.circle(__A_SX(x), __A_SY(y), __A_SX(r), col); };
  w.fillCircle = function (x, y, r, col) { return c.fillCircle(__A_SX(x), __A_SY(y), __A_SX(r), col); };
  w.fillEllipse = function (x, y, rx, ry, col) { return c.fillEllipse(__A_SX(x), __A_SY(y), __A_SX(rx), __A_SY(ry), col); };
  w.ellipse = function (x, y, rx, ry, col, wd) { return c.ellipse(__A_SX(x), __A_SY(y), __A_SX(rx), __A_SY(ry), col, wd); };
  w.arc = function (x, y, r, fr, to, wd, col) { return c.arc(__A_SX(x), __A_SY(y), __A_SX(r), fr, to, wd, col); };
  w.text = function (x, y, str, col, sz) { return c['text'](__A_SX(x), __A_SY(y), str, col, sz); };
  c.__r230Ctx = w;
  return w;
}
function __A_Canvas(p) {
  if (!__A_ADAPT || !p) return Canvas(p);
  var o = {}, k;
  for (k in p) o[k] = p[k];
  var cw = Math.min(SW, __A_SX(Number(p.width) || 0)), ch = Math.min(SH, __A_SY(Number(p.height) || 0));
  o.width = cw; o.height = ch; o.style = __A_style(p.style);
  var fn = p.onDraw;
  o.onDraw = function (c) {
    var d = fn(__A_ctx(c));
    if (!d || typeof d !== 'object') return d;
    function rect(r) {
      var x = __A_SX(r.x), y = __A_SY(r.y);
      return { x: x, y: y, w: Math.min(cw - x, __A_SX(r.w)), h: Math.min(ch - y, __A_SY(r.h)) };
    }
    return Array.isArray(d) ? d.map(rect) : rect(d);
  };
  return Canvas(o);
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
function __A_Image(p, kids) { return Image(__A_props(p), kids); }
function __A_List(p) {
  if (!__A_ADAPT || !p) return List(p);
  var o = __A_props(p);
  o.itemHeight = __A_SY(p.itemHeight);
  return List(o);
}

/** Rating Demo (r370): star rating display and interactive picker via lume.ui.shell.Rating.
 *
 *  Three switchable presets on one 480x480 screen (40px safe-area frame):
 *  1) PRODUCT (5 stars, value 4.5, read-only);
 *  2) SERVICE (5 stars, interactive, tapping star k shows RATED k/5);
 *  3) SCORE   (10 stars, max 10, default size 20, value 7.5, read-only).
 *  CYCLE switches between PRODUCT / SERVICE / SCORE;
 *  SIZE toggles star size between 20 and 32 px;
 *  TONE cycles accent / success / danger.
 *  Pure ASCII copy. Falls back to 'rating n/a' when shell.Rating is absent. */

var SAFE = 0;
var CONTENT_W = 400;

var TONES = ['accent', 'success', 'danger'];
var SCENES = [
  {
    name: 'PRODUCT',
    max: 5,
    value: 4.5,
    interactive: false,
    caption: 'READ-ONLY 4.5 / 5'
  },
  {
    name: 'SERVICE',
    max: 5,
    value: 3,
    interactive: true,
    caption: 'TAP A STAR TO RATE'
  },
  {
    name: 'SCORE',
    max: 10,
    value: 7.5,
    interactive: false,
    caption: '10-STAR BENCHMARK 7.5 / 10'
  }
];

var sceneIdx = signal(0);
var starSize = signal(20);
var toneIdx = signal(0);
var serviceValue = signal(3);
var metaText = signal('PRODUCT | 5 STARS | READ-ONLY');
var readoutText = signal('4.5 / 5');
var statusLine = signal('PRODUCT | 4.5/5 | SIZE 20 | ACCENT');

var stage = 0;
var ratingHost = 0;
var currentId = 0;
var cycleBtn = 0;
var sizeBtn = 0;
var toneBtn = 0;
var footerText = 0;
var hasRating = !!(lume.ui && lume.ui.shell && typeof lume.ui.shell.Rating === 'function');

function activeValue(scene) {
  return scene.interactive ? serviceValue() : scene.value;
}

function updateLabels() {
  var sc = SCENES[sceneIdx()];
  var sz = starSize();
  var tn = TONES[toneIdx()];
  var val = activeValue(sc);
  var modeLabel = sc.interactive ? 'INTERACTIVE' : 'READ-ONLY';
  metaText.set(sc.name + ' | ' + sc.max + ' STARS | ' + modeLabel);
  if (sc.interactive) {
    readoutText.set('RATED ' + val + '/' + sc.max);
    statusLine.set(sc.name + ' | RATED ' + val + '/' + sc.max + ' | SIZE ' + sz + ' | ' + tn.toUpperCase());
  } else {
    readoutText.set(val + ' / ' + sc.max);
    statusLine.set(sc.name + ' | ' + val + '/' + sc.max + ' | SIZE ' + sz + ' | ' + tn.toUpperCase());
  }
}

function mountRating() {
  if (currentId) {
    lume.ui.shell.dispose(currentId);
    currentId = 0;
  }
  var sc = SCENES[sceneIdx()];
  var sz = starSize();
  var tn = TONES[toneIdx()];
  var gap = Math.max(2, Math.round(sz * 0.25));
  var natW = sz * sc.max + gap * (sc.max - 1);
  var leftX = Math.max(0, Math.floor((CONTENT_W - natW) / 2));
  var topY = Math.max(0, Math.floor((80 - sz) / 2));

  var ratingProps = {
    parent: ratingHost,
    value: activeValue(sc),
    max: sc.max,
    size: sz,
    tone: tn,
    interactive: sc.interactive,
    style: { x: leftX, y: topY, borderRadius: 0 }
  };
  if (sc.interactive) {
    ratingProps.onRate = function (k) {
      serviceValue.set(k);
      mountRating();
    };
  }
  currentId = lume.ui.shell.Rating(ratingProps);
  updateLabels();
}

var frame = __A_View({
  style: {
    width: '100%', height: '100%',
    background: 'bg', display: 'flex', flexDirection: 'column',
    padding: 40, gap: 0, scroll: 'none'
  }
});

var root = __A_View({
  parent: frame,
  style: {
    width: '100%', height: '100%',
    background: 'bg', padding: 0, gap: 0, scroll: 'none'
  }
});

__A_Text({
  parent: root,
  text: 'RATING DEMO',
  style: {
    x: SAFE, y: 0, width: CONTENT_W, height: 24,
    fontSize: 20, color: 'accent', scroll: 'none'
  }
});

if (!hasRating) {
  if (typeof lume.log === 'function') lume.log('rating n/a');
  __A_Text({
    parent: root,
    text: 'rating n/a',
    style: {
      x: SAFE, y: 80, width: CONTENT_W, height: 28,
      fontSize: 20, color: 'danger', scroll: 'none'
    }
  });
  statusLine.set('rating n/a');
} else {
  stage = __A_View({
    parent: root,
    style: {
      x: SAFE, y: 28, width: CONTENT_W, height: 288,
      background: 'surface', borderRadius: 12,
      padding: 0, gap: 0, scroll: 'none'
    }
  }, []);

  __A_Text({
    parent: stage,
    text: function () { return metaText(); },
    style: {
      x: 16, y: 24, width: CONTENT_W - 32, height: 22,
      fontSize: 14, color: 'textDim', textAlign: 'center', scroll: 'none'
    }
  });

  ratingHost = __A_View({
    parent: stage,
    style: {
      x: 0, y: 84,
      width: CONTENT_W, height: 80,
      padding: 0, gap: 0, borderRadius: 0, scroll: 'none'
    }
  }, []);

  __A_Text({
    parent: stage,
    text: function () { return readoutText(); },
    style: {
      x: 16, y: 184, width: CONTENT_W - 32, height: 32,
      fontSize: 22, color: 'text', textAlign: 'center', scroll: 'none'
    }
  });

  __A_Text({
    parent: stage,
    text: function () { return SCENES[sceneIdx()].caption; },
    style: {
      x: 16, y: 226, width: CONTENT_W - 32, height: 20,
      fontSize: 13, color: 'textDim', textAlign: 'center', scroll: 'none'
    }
  });

  mountRating();

  cycleBtn = __A_Button({
    parent: root,
    title: 'CYCLE',
    style: {
      x: SAFE, y: 322, width: 128, height: 48,
      borderRadius: 10, background: 'surfaceAlt',
      fontSize: 14, scroll: 'none'
    },
    onPress: function () {
      sceneIdx.set((sceneIdx() + 1) % SCENES.length);
      mountRating();
    }
  });

  sizeBtn = __A_Button({
    parent: root,
    title: 'SIZE',
    style: {
      x: 136, y: 322, width: 128, height: 48,
      borderRadius: 10, background: 'surfaceAlt',
      fontSize: 14, scroll: 'none'
    },
    onPress: function () {
      starSize.set(starSize() === 20 ? 32 : 20);
      mountRating();
    }
  });

  toneBtn = __A_Button({
    parent: root,
    title: 'TONE',
    style: {
      x: 272, y: 322, width: 128, height: 48,
      borderRadius: 10, background: 'surfaceAlt',
      fontSize: 14, scroll: 'none'
    },
    onPress: function () {
      toneIdx.set((toneIdx() + 1) % TONES.length);
      mountRating();
    }
  });

  var footer = __A_View({
    parent: root,
    style: {
      x: SAFE, y: 374, width: CONTENT_W, height: 26,
      background: 'surface', borderRadius: 8,
      padding: 0, paddingLeft: 10, paddingRight: 10, paddingTop: 3, paddingBottom: 3,
      gap: 0, scroll: 'none'
    }
  });

  footerText = __A_Text({
    parent: footer,
    text: function () { return statusLine(); },
    style: {
      width: '100%', height: 20,
      fontSize: 14, color: 'text', longMode: 'dots', scroll: 'none'
    }
  });
}

globalThis.ratingDemo = {
  scenes: SCENES,
  tones: TONES,
  sceneIdx: sceneIdx,
  starSize: starSize,
  toneIdx: toneIdx,
  serviceValue: serviceValue,
  metaText: metaText,
  readoutText: readoutText,
  statusLine: statusLine,
  stage: stage,
  ratingHost: ratingHost,
  getCurrentId: function () { return currentId; },
  cycleBtn: cycleBtn,
  sizeBtn: sizeBtn,
  toneBtn: toneBtn,
  footerText: footerText
};

lume.app.onBack(function () { return true; });
