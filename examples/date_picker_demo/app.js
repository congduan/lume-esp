import '../../runtime/shell.js';

/* r230 adaptive: app authored on a 480 logical canvas; map to real screen.
 * At 480 this block is an exact no-op (all wrappers forward unchanged args).
 * Copied verbatim from examples/text_field_demo/app.js lines 1-98. */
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

/** Date Picker Demo (r339): one shell.DatePicker reused in date and time
 *  modes. The selection lives in app signals; OK writes the signal back and
 *  posts a Toast receipt. All visible copy is ASCII (r64). */

var SAFE = 0;
var CONTENT_W = 392;

var mode = signal(0);              /* 0 date, 1 time */
var dateValue = signal('2026-12-06');
var timeValue = signal('13:45');
var picker = null;

var frame = __A_View({
  style: { width: '100%', height: '100%',
    background: 'bg', display: 'flex', flexDirection: 'column',
    padding: 44, gap: 0, scroll: 'none' }
});

var root = __A_View({
  parent: frame,
  style: { width: '100%', height: '100%',
    background: 'bg', padding: 0, gap: 0, scroll: 'none' }
});

__A_Text({
  parent: root,
  text: 'DATE PICKER DEMO',
  style: { x: SAFE, y: 0, width: CONTENT_W, height: 32,
    fontSize: 24, color: 'accent', textAlign: 'center', scroll: 'none' }
});

function currentText() {
  return mode() ? 'TIME ' + timeValue() : 'DATE ' + dateValue();
}
__A_View({
  parent: root,
  style: { x: SAFE, y: 48, width: CONTENT_W, height: 112,
    background: 'surface', borderRadius: 12, padding: 16,
    display: 'flex', flexDirection: 'column',
    justifyContent: 'center', alignItems: 'center', gap: 8, scroll: 'none' }
}, [
  __A_Text({
    text: function () { return mode() ? 'SELECTED TIME' : 'SELECTED DATE'; },
    style: { fontSize: 14, color: 'textDim', textAlign: 'center', scroll: 'none' }
  }),
  __A_Text({
    text: currentText,
    style: { fontSize: 28, color: 'text', textAlign: 'center', scroll: 'none' }
  })
]);

lume.ui.shell.SegmentedControl({
  parent: root, options: ['DATE', 'TIME'],
  value: function () { return mode(); },
  onChange: function (index) {
    if (index === mode()) return;
    mode.set(index);
    rebuildPicker();
  },
  x: SAFE, y: 184, width: CONTENT_W, height: 56,
  style: { position: 'absolute' }
});

__A_Button({
  parent: root,
  title: 'OPEN',
  style: { x: SAFE, y: 264, width: CONTENT_W, height: 72,
    borderRadius: 12, background: 'accent', fontSize: 24, scroll: 'none' },
  onPress: function () { if (picker) picker.open(); }
});

__A_Text({
  parent: root,
  text: 'TAP OK TO SET - CANCEL TO CLOSE',
  style: { x: SAFE, y: 360, width: CONTENT_W, height: 24,
    fontSize: 14, color: 'textDim', textAlign: 'center', scroll: 'none' }
});

function rebuildPicker() {
  if (picker && typeof picker.dispose === 'function') picker.dispose();
  var isTime = mode() === 1;
  picker = lume.ui.shell.DatePicker({
    mode: isTime ? 'time' : 'date',
    value: function () { return isTime ? timeValue() : dateValue(); },
    min: isTime ? '00:00' : '2000-01-01',
    max: isTime ? '23:59' : '2100-12-31',
    title: isTime ? 'Pick a time' : 'Pick a date',
    onChange: function (next) {
      if (isTime) timeValue.set(next); else dateValue.set(next);
      lume.ui.shell.Toast.show('SET ' + next);
    },
  });
}
rebuildPicker();

globalThis.datePickerDemo = {
  mode: mode, dateValue: dateValue, timeValue: timeValue,
  picker: function () { return picker; },
  currentText: currentText,
  available: typeof lume.ui.shell.DatePicker === 'function'
};

lume.app.onBack(function () { return true; });
