import '../../runtime/shell.js';

/* r230 adaptive: app authored on a 480 logical canvas; map to real screen.
 * At 480 this block is an exact no-op (all wrappers forward unchanged args).
 * Copied verbatim from examples/date_picker_demo/app.js lines 1-98. */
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

/** Range Slider Demo (r341): a controlled two-arm price range over shell.RangeSlider.
 *  The two Progress bars mirror each arm; a SegmentedControl rebuilds the slider
 *  with animateMs 0 / 120 so the easing contrast is directly comparable.
 *  All visible copy is ASCII (r64). */

var SAFE = 36;
var CONTENT_W = 328;
var PRICE_MAX = 200;

var lo = signal(20);
var hi = signal(70);
var easeIndex = signal(0);            /* 0 = off, 1 = 120ms */
var commitCount = signal(0);
var lastCommit = signal([20, 70]);
var rangeSlider = null;

function priceText() { return 'PRICE ' + lo() + ' - ' + hi(); }
function commitText() {
  return 'COMMIT ' + commitCount() + '  LAST ' + lastCommit()[0] + '-' + lastCommit()[1];
}

var frame = __A_View({
  style: { width: '100%', height: '100%',
    background: 'bg', display: 'flex', flexDirection: 'column',
    padding: 40, gap: 0, scroll: 'none' }
});

var root = __A_View({
  parent: frame,
  style: { width: '100%', height: '100%',
    background: 'bg', padding: 0, gap: 0, scroll: 'none' }
});

__A_Text({
  parent: root,
  text: 'RANGE SLIDER DEMO',
  style: { x: SAFE, y: 4, width: CONTENT_W, height: 28,
    fontSize: 20, color: 'accent', scroll: 'none' }
});

__A_Text({
  parent: root,
  text: priceText,
  style: { x: SAFE, y: 42, width: CONTENT_W, height: 40,
    fontSize: 32, color: 'text', scroll: 'none' }
});

function rebuildSlider() {
  if (rangeSlider && typeof rangeSlider.dispose === 'function') rangeSlider.dispose();
  /* Re-feed the current controlled interval on every rebuild. */
  rangeSlider = lume.ui.shell.RangeSlider(__A_props({
    parent: root, x: SAFE, y: 114,
    width: CONTENT_W, height: 48, min: 0, max: PRICE_MAX, step: 5,
    value: function () { return [lo(), hi()]; },
    animateMs: easeIndex() ? 120 : 0,
    onChange: function (a, b) { lo.set(a); hi.set(b); },
    onCommit: function (a, b) {
      lastCommit.set([a, b]);
      commitCount.set(commitCount() + 1);
    }
  }));
}
rebuildSlider();

__A_Text({
  parent: root,
  text: 'LOW ARM',
  style: { x: SAFE, y: 186, width: 140, height: 22,
    fontSize: 14, color: 'textDim', scroll: 'none' }
});
lume.ui.shell.Progress(__A_props({
  parent: root, x: SAFE, y: 210, width: CONTENT_W, height: 12,
  value: function () { return lo() / PRICE_MAX; }
}));

__A_Text({
  parent: root,
  text: 'HIGH ARM',
  style: { x: SAFE, y: 236, width: 140, height: 22,
    fontSize: 14, color: 'textDim', scroll: 'none' }
});
lume.ui.shell.Progress(__A_props({
  parent: root, x: SAFE, y: 260, width: CONTENT_W, height: 12,
  value: function () { return hi() / PRICE_MAX; }
}));

lume.ui.shell.SegmentedControl(__A_props({
  parent: root, options: ['EASE OFF', 'EASE 120'],
  value: function () { return easeIndex(); },
  onChange: function (index) {
    if (index === easeIndex()) return;
    easeIndex.set(index);
    rebuildSlider();
  },
  x: SAFE, y: 300, width: CONTENT_W, height: 48
}));

__A_Text({
  parent: root,
  text: commitText,
  style: { x: SAFE, y: 374, width: CONTENT_W, height: 26,
    fontSize: 14, color: 'text', scroll: 'none' }
});

globalThis.rangeSliderDemo = {
  lo: lo, hi: hi, easeIndex: easeIndex, commitCount: commitCount, lastCommit: lastCommit,
  slider: function () { return rangeSlider; },
  priceText: priceText, commitText: commitText,
  available: typeof lume.ui.shell.RangeSlider === 'function'
};

lume.app.onBack(function () { return true; });
