import '../../runtime/shell.js';

/* r230 adaptive: app authored on a 480 logical canvas; map to real screen.
 * At 480 this block is an exact no-op (all wrappers forward unchanged args).
 * Copied verbatim from examples/range_slider_demo/app.js lines 1-98. */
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

/** Accordion Demo (r345): Settings sections backed by shell.Accordion.
 *  Demonstrates single vs multi-open toggle (rebuilding while preserving open
 *  state), lazy section content with shell.Switch / shell.Stepper, a disabled
 *  section, and a graceful fallback when shell.Accordion is unavailable.
 *  All visible copy is printable ASCII (r64). */

var SAFE = 36;
var CONTENT_W = 328;

var hasAccordion = !!(lume.ui && lume.ui.shell && typeof lume.ui.shell.Accordion === 'function');
var allowMultiple = signal(false);
var openSet = signal([0]);
var radioOn = signal(true);
var bright = signal(80);
var accNode = 0;

function openStatusText() {
  var list = openSet();
  return 'OPEN ' + (list.length ? list.join(',') : 'NONE');
}

function multiBtnText() {
  return allowMultiple() ? 'MULTI: ON' : 'MULTI: OFF';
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
  text: 'ACCORDION',
  style: { x: SAFE, y: 8, width: 164, height: 28,
    fontSize: 20, color: 'accent', scroll: 'none' }
});

var multiBtn = __A_Button({
  parent: root,
  title: multiBtnText,
  style: { x: SAFE + 172, y: 0, width: 156, height: 48,
    borderRadius: 12, background: 'surfaceAlt' },
  onPress: function () {
    var next = !allowMultiple();
    allowMultiple.set(next);
    var cur = openSet();
    if (!next && cur.length > 1) openSet.set([cur[0]]);
    if (hasAccordion) rebuildAccordion();
  }
});

__A_Text({
  parent: root,
  text: openStatusText,
  style: { x: SAFE, y: 56, width: CONTENT_W, height: 24,
    fontSize: 14, color: 'textDim', scroll: 'none' }
});

function buildItems() {
  var cur = openSet();
  function isOpen(idx) { return cur.indexOf(idx) >= 0; }
  return [
    {
      title: 'NETWORK',
      open: isOpen(0),
      content: function () {
        var box = __A_View({
          style: { width: 304, height: 108, padding: 0, gap: 6,
            display: 'flex', flexDirection: 'column', scroll: 'none' }
        });
        __A_Text({
          parent: box,
          text: 'WIFI  STA / WPA2-PSK',
          style: { width: 304, height: 22, fontSize: 14, color: 'text', scroll: 'none' }
        });
        __A_Text({
          parent: box,
          text: 'BLE   GATT PERIPHERAL',
          style: { width: 304, height: 22, fontSize: 14, color: 'textDim', scroll: 'none' }
        });
        lume.ui.shell.Switch({
          parent: box, x: 0, y: 0, height: 48, trackWidth: 72,
          label: 'RADIO', value: radioOn,
          onChange: function (v) { radioOn.set(v); }
        });
        return box;
      }
    },
    {
      title: 'DISPLAY',
      open: isOpen(1),
      content: function () {
        var box = __A_View({
          style: { width: 304, height: 108, padding: 0, gap: 6,
            display: 'flex', flexDirection: 'column', scroll: 'none' }
        });
        __A_Text({
          parent: box,
          text: 'PANEL 480x480 AMOLED',
          style: { width: 304, height: 22, fontSize: 14, color: 'text', scroll: 'none' }
        });
        __A_Text({
          parent: box,
          text: function () { return 'BRIGHT ' + bright() + '%'; },
          style: { width: 304, height: 22, fontSize: 14, color: 'textDim', scroll: 'none' }
        });
        lume.ui.shell.Stepper({
          parent: box, x: 0, y: 0, width: 280, height: 48,
          min: 10, max: 100, step: 10, value: bright,
          onChange: function (v) { bright.set(v); }
        });
        return box;
      }
    },
    {
      title: 'ABOUT',
      open: isOpen(2),
      content: function () {
        return __A_View({
          style: { width: 304, height: 78, padding: 0, gap: 6,
            display: 'flex', flexDirection: 'column', scroll: 'none' }
        }, [
          __A_Text({ text: 'BOARD ESP32-S3 2.16', style: { width: 304, height: 22, fontSize: 14, color: 'text', scroll: 'none' } }),
          __A_Text({ text: 'ENGINE QUICKJS-NG', style: { width: 304, height: 22, fontSize: 14, color: 'textDim', scroll: 'none' } }),
          __A_Text({ text: 'SHELL ACCORDION R345', style: { width: 304, height: 22, fontSize: 14, color: 'textDim', scroll: 'none' } })
        ]);
      }
    },
    {
      title: 'DIAGNOSTICS',
      disabled: true,
      content: function () {
        return __A_Text({ text: 'LOCKED', style: { width: 304, height: 22, fontSize: 14, color: 'textDim', scroll: 'none' } });
      }
    }
  ];
}

function rebuildAccordion() {
  if (accNode) {
    lume.ui.shell.dispose(accNode);
    accNode = 0;
  }
  accNode = lume.ui.shell.Accordion({
    parent: root,
    x: __A_SX(SAFE),
    y: __A_SY(88),
    width: __A_SX(CONTENT_W),
    height: __A_SY(304),
    allowMultiple: allowMultiple(),
    animateMs: 180,
    items: buildItems(),
    onChange: function (indices) { openSet.set(indices); }
  });
}

if (hasAccordion) {
  rebuildAccordion();
} else {
  __A_Text({
    parent: root,
    text: 'accordion n/a',
    style: { x: SAFE, y: 92, width: CONTENT_W, height: 28,
      fontSize: 15, color: 'danger', scroll: 'none' }
  });
}

globalThis.accordionDemo = {
  available: hasAccordion,
  allowMultiple: allowMultiple,
  openSet: openSet,
  radioOn: radioOn,
  bright: bright,
  multiBtn: multiBtn,
  accordion: function () { return accNode; },
  openStatusText: openStatusText
};

lume.app.onBack(function () { return true; });
