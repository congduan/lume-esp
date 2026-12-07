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

/** Calendar Demo (r366): static month-grid showcase through lume.ui.shell.Calendar.
 *
 *  Demonstrates on one 480x480 screen (40px safe-area frame):
 *  1) Three switchable months: DECEMBER 2026 (selected + today + marks),
 *     FEBRUARY 2024 (leap year, Sunday start) and JANUARY 2027 (Monday start);
 *  2) CYCLE button rotating across the three months;
 *  3) TODAY button moving the selected circle through 8/15/28;
 *  4) WIDTH button switching between 448 and 360 px column widths;
 *  5) GRID button toggling 1px grid lines;
 *  6) Fallback outputting 'calendar n/a' when shell.Calendar is absent.
 *  Pure ASCII copy; no Canvas, no timer and no system clock reads in the app. */

var SAFE = 16;
var CONTENT_W = 448;
var CAL_H = 282;

var sceneIdx = signal(0);
var selectedDay = signal(8);
var narrow = signal(false);
var gridOn = signal(false);
var statusLine = signal('DECEMBER 2026 | DAY: 08 | W: 448 | GRID: OFF');

var SCENES = [
  { year: 2026, month: 12, weekStart: 0, title: 'DECEMBER 2026',
    today: 8, marks: [{ day: 8 }, { day: 15, tone: 'danger' }, { day: 28, tone: 'success' }] },
  { year: 2024, month: 2, weekStart: 0, title: 'FEBRUARY 2024',
    today: 0, marks: [{ day: 29, tone: 'danger' }] },
  { year: 2027, month: 1, weekStart: 1, title: 'JANUARY 2027',
    today: 0, marks: [{ day: 1, tone: 'success' }] }
];

var stage = 0;
var currentId = 0;
var cycleBtn = 0;
var todayBtn = 0;
var widthBtn = 0;
var gridBtn = 0;
var footerText = 0;

var hasCalendar = !!(lume.ui && lume.ui.shell && typeof lume.ui.shell.Calendar === 'function');

function pad2(n) { return (n < 10 ? '0' : '') + n; }

function updateStatusLine() {
  var sc = SCENES[sceneIdx()];
  statusLine.set(sc.title + ' | DAY: ' + pad2(selectedDay()) +
    ' | W: ' + (narrow() ? 360 : 448) + ' | GRID: ' + (gridOn() ? 'ON' : 'OFF'));
}

function mountScene() {
  if (currentId) {
    lume.ui.shell.dispose(currentId);
    currentId = 0;
  }
  var sc = SCENES[sceneIdx()];
  var w = narrow() ? 360 : 448;
  var props = {
    parent: stage,
    year: sc.year,
    month: sc.month,
    weekStart: sc.weekStart,
    selected: selectedDay(),
    today: sc.today,
    marks: sc.marks,
    grid: gridOn(),
    width: w,
    style: { x: (480 - w) / 2 }
  };
  currentId = lume.ui.shell.Calendar(props);
  updateStatusLine();
}

var frame = __A_View({
  style: {
    width: '100%', height: '100%',
    background: 'bg', display: 'flex', flexDirection: 'column',
    padding: 0, gap: 0, scroll: 'none'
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
  text: 'CALENDAR DEMO',
  style: {
    x: SAFE, y: 0, width: CONTENT_W, height: 24,
    fontSize: 20, color: 'accent', scroll: 'none'
  }
});

if (!hasCalendar) {
  if (typeof lume.log === 'function') lume.log('calendar n/a');
  __A_Text({
    parent: root,
    text: 'calendar n/a',
    style: {
      x: SAFE, y: 80, width: CONTENT_W, height: 28,
      fontSize: 20, color: 'danger', scroll: 'none'
    }
  });
} else {
  stage = __A_View({
    parent: root,
    style: {
      x: 0, y: 28, width: 480, height: CAL_H,
      background: 'surface', borderRadius: 12,
      padding: 0, gap: 0, scroll: 'none'
    }
  }, []);

  mountScene();

  cycleBtn = __A_Button({
    parent: root,
    title: 'CYCLE',
    style: {
      x: SAFE, y: 322, width: 106, height: 48,
      borderRadius: 10, background: 'surfaceAlt',
      fontSize: 14, scroll: 'none'
    },
    onPress: function () {
      sceneIdx.set((sceneIdx() + 1) % SCENES.length);
      mountScene();
    }
  });

  todayBtn = __A_Button({
    parent: root,
    title: 'TODAY',
    style: {
      x: 130, y: 322, width: 106, height: 48,
      borderRadius: 10, background: 'surfaceAlt',
      fontSize: 14, scroll: 'none'
    },
    onPress: function () {
      var days = [8, 15, 28];
      var idx = days.indexOf(selectedDay());
      selectedDay.set(days[(idx + 1) % days.length]);
      mountScene();
    }
  });

  widthBtn = __A_Button({
    parent: root,
    title: 'WIDTH',
    style: {
      x: 244, y: 322, width: 106, height: 48,
      borderRadius: 10, background: 'surfaceAlt',
      fontSize: 14, scroll: 'none'
    },
    onPress: function () {
      narrow.set(!narrow());
      mountScene();
    }
  });

  gridBtn = __A_Button({
    parent: root,
    title: 'GRID',
    style: {
      x: 358, y: 322, width: 106, height: 48,
      borderRadius: 10, background: 'surfaceAlt',
      fontSize: 14, scroll: 'none'
    },
    onPress: function () {
      gridOn.set(!gridOn());
      mountScene();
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

globalThis.calendarDemo = {
  scenes: SCENES,
  sceneIdx: sceneIdx,
  selectedDay: selectedDay,
  narrow: narrow,
  gridOn: gridOn,
  statusLine: statusLine,
  stage: stage,
  getCurrentId: function () { return currentId; },
  cycleBtn: cycleBtn,
  todayBtn: todayBtn,
  widthBtn: widthBtn,
  gridBtn: gridBtn,
  footerText: footerText
};

lume.app.onBack(function () { return true; });
