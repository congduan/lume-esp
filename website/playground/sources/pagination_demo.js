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

/** Pagination Demo (r368): page navigation bar through lume.ui.shell.Pagination.
 *
 *  Three switchable page scales on one 480x480 screen (40px safe-area frame):
 *  1) 3 pages (no ellipsis);
 *  2) 12 pages (middle window with ellipsis folding);
 *  3) 50 pages (deep range with ellipsis folding).
 *  CYCLE rotates 3 / 12 / 50 scales; SIZE toggles maxButtons between 5 and 7.
 *  Pure ASCII copy. Falls back to 'pagination n/a' when shell.Pagination is absent. */

var SAFE = 0;
var CONTENT_W = 400;

var SCALES = [
  { name: 'SMALL', pageCount: 3, initialPage: 0 },
  { name: 'MEDIUM', pageCount: 12, initialPage: 5 },
  { name: 'LARGE', pageCount: 50, initialPage: 24 }
];

var scaleIdx = signal(0);
var page = signal(0);
var maxButtons = signal(5);
var echoText = signal('PAGE 1 / 3');
var metaText = signal('SCALE: SMALL (3) | MAX BUTTONS: 5');
var statusLine = signal('SMALL | PAGE 1 / 3 | MAX: 5');

var stage = 0;
var pagerHost = 0;
var currentId = 0;
var cycleBtn = 0;
var sizeBtn = 0;
var footerText = 0;
var hasPagination = !!(lume.ui && lume.ui.shell && typeof lume.ui.shell.Pagination === 'function');

function updateLabels() {
  var sc = SCALES[scaleIdx()];
  var p1 = page() + 1;
  echoText.set('PAGE ' + p1 + ' / ' + sc.pageCount);
  metaText.set('SCALE: ' + sc.name + ' (' + sc.pageCount + ') | MAX BUTTONS: ' + maxButtons());
  statusLine.set(sc.name + ' | PAGE ' + p1 + ' / ' + sc.pageCount + ' | MAX: ' + maxButtons());
}

function mountPager() {
  if (currentId) {
    lume.ui.shell.dispose(currentId);
    currentId = 0;
  }
  var sc = SCALES[scaleIdx()];
  currentId = lume.ui.shell.Pagination({
    parent: pagerHost,
    width: CONTENT_W,
    height: 48,
    pageCount: sc.pageCount,
    page: page(),
    maxButtons: maxButtons(),
    onPageChange: function (nextPage) {
      page.set(nextPage);
      mountPager();
    }
  });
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
  text: 'PAGINATION DEMO',
  style: {
    x: SAFE, y: 0, width: CONTENT_W, height: 24,
    fontSize: 20, color: 'accent', scroll: 'none'
  }
});

if (!hasPagination) {
  if (typeof lume.log === 'function') lume.log('pagination n/a');
  __A_Text({
    parent: root,
    text: 'pagination n/a',
    style: {
      x: SAFE, y: 80, width: CONTENT_W, height: 28,
      fontSize: 20, color: 'danger', scroll: 'none'
    }
  });
  statusLine.set('pagination n/a');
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
      x: 16, y: 28, width: CONTENT_W - 32, height: 22,
      fontSize: 14, color: 'textDim', textAlign: 'center', scroll: 'none'
    }
  });

  __A_Text({
    parent: stage,
    text: function () { return echoText(); },
    style: {
      x: 16, y: 76, width: CONTENT_W - 32, height: 36,
      fontSize: 28, color: 'text', textAlign: 'center', scroll: 'none'
    }
  });

  __A_Text({
    parent: stage,
    text: 'TAP PAGE NUMBER OR < > ARROWS',
    style: {
      x: 16, y: 128, width: CONTENT_W - 32, height: 20,
      fontSize: 14, color: 'textDim', textAlign: 'center', scroll: 'none'
    }
  });

  pagerHost = __A_View({
    parent: stage,
    style: {
      x: 0, y: 184, width: CONTENT_W, height: 48,
      padding: 0, gap: 0, borderRadius: 0, scroll: 'none'
    }
  }, []);

  mountPager();

  cycleBtn = __A_Button({
    parent: root,
    title: 'CYCLE',
    style: {
      x: SAFE, y: 322, width: 194, height: 48,
      borderRadius: 10, background: 'surfaceAlt',
      fontSize: 14, scroll: 'none'
    },
    onPress: function () {
      var nextIdx = (scaleIdx() + 1) % SCALES.length;
      scaleIdx.set(nextIdx);
      page.set(SCALES[nextIdx].initialPage);
      mountPager();
    }
  });

  sizeBtn = __A_Button({
    parent: root,
    title: 'SIZE',
    style: {
      x: 206, y: 322, width: 194, height: 48,
      borderRadius: 10, background: 'surfaceAlt',
      fontSize: 14, scroll: 'none'
    },
    onPress: function () {
      maxButtons.set(maxButtons() === 5 ? 7 : 5);
      mountPager();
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

globalThis.paginationDemo = {
  scales: SCALES,
  scaleIdx: scaleIdx,
  page: page,
  maxButtons: maxButtons,
  echoText: echoText,
  statusLine: statusLine,
  stage: stage,
  pagerHost: pagerHost,
  getCurrentId: function () { return currentId; },
  cycleBtn: cycleBtn,
  sizeBtn: sizeBtn,
  footerText: footerText
};

lume.app.onBack(function () { return true; });
