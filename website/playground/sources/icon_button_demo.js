import '../../runtime/shell.js';

/* r230 adaptive: app authored on a 480 logical canvas; map to real screen.
 * At 480 this block is an exact no-op (all wrappers forward unchanged args).
 * Copied verbatim from examples/tooltip_demo/app.js lines 1-98. */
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

/** IconButton Demo (r352): media control strip via lume.ui.shell.IconButton.
 *
 *  Exercises neutral transport buttons (PREV / PLAY / NEXT) with size cycling
 *  (56 / 72 / 96 px), primary/danger volume buttons (+ / -), and a MUTE button
 *  whose disabled state toggles via TOGGLE MUTE. Falls back to plain text
 *  'iconbutton n/a' when shell.IconButton is unavailable. Pure ASCII copy. */

var SAFE = 8;
var CONTENT_W = 384;
var SIZES = [56, 72, 96];

var sizeIdx = signal(0);
var muted = signal(true);
var pressCount = signal(0);
var lastEvent = signal('READY');

var mediaBtns = [];
var volUpBtn = 0;
var volDownBtn = 0;
var muteBtn = 0;
var toggleMuteBtn = 0;
var cycleSizeBtn = 0;

var hasIconButton = !!(lume.ui && lume.ui.shell && typeof lume.ui.shell.IconButton === 'function');

function recordPress(label) {
  var next = pressCount() + 1;
  pressCount.set(next);
  lastEvent.set(label + ' pressed ' + next);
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
  text: 'ICON BUTTON MEDIA BAR',
  style: {
    x: SAFE, y: 0, width: CONTENT_W, height: 24,
    fontSize: 16, color: 'accent', scroll: 'none'
  }
});

__A_Text({
  parent: root,
  text: function () {
    return 'SIZE ' + SIZES[sizeIdx()] + 'PX  MUTE ' + (muted() ? 'DISABLED' : 'ENABLED');
  },
  style: {
    x: SAFE, y: 26, width: CONTENT_W, height: 20,
    fontSize: 12, color: 'textDim', scroll: 'none'
  }
});

var mediaBar = __A_View({
  parent: root,
  style: {
    x: SAFE, y: 52, width: CONTENT_W, height: 112,
    borderRadius: 12, background: 'surface',
    display: 'flex', flexDirection: 'row',
    justifyContent: 'center', alignItems: 'center',
    padding: 8, gap: 16, scroll: 'none'
  }
});

var actionBar = __A_View({
  parent: root,
  style: {
    x: SAFE, y: 174, width: CONTENT_W, height: 78,
    borderRadius: 12, background: 'surface',
    display: 'flex', flexDirection: 'row',
    justifyContent: 'center', alignItems: 'center',
    padding: 12, gap: 12, scroll: 'none'
  }
});

var muteSlot = __A_View({
  parent: actionBar,
  style: {
    width: 56, height: 56, padding: 0, gap: 0,
    borderRadius: 0, scroll: 'none'
  }
});

var sizeBar = __A_View({
  parent: root,
  style: {
    x: SAFE, y: 262, width: CONTENT_W, height: 64,
    borderRadius: 12, background: 'surface',
    display: 'flex', flexDirection: 'row',
    justifyContent: 'center', alignItems: 'center',
    padding: 8, gap: 12, scroll: 'none'
  }
});

var statusCard = __A_View({
  parent: root,
  style: {
    x: SAFE, y: 336, width: CONTENT_W, height: 56,
    borderRadius: 12, background: 'surface',
    display: 'flex', flexDirection: 'row',
    alignItems: 'center', padding: 12, gap: 0, scroll: 'none'
  }
});

__A_Text({
  parent: statusCard,
  text: function () { return lastEvent(); },
  style: {
    width: 360, height: 24,
    fontSize: 14, color: 'text', scroll: 'none'
  }
});

function disposeNode(id) {
  if (!id) return;
  if (lume.ui && lume.ui.shell && typeof lume.ui.shell.dispose === 'function') {
    lume.ui.shell.dispose(id);
  } else {
    lume.removeChild(id);
  }
}

function mountMediaButtons() {
  for (var i = 0; i < mediaBtns.length; i++) disposeNode(mediaBtns[i]);
  mediaBtns = [];
  var sz = SIZES[sizeIdx()];
  var labels = ['PREV', 'PLAY', 'NEXT'];
  var a11y = ['Previous track', 'Play or pause', 'Next track'];
  for (var j = 0; j < labels.length; j++) {
    (function (lbl, desc) {
      mediaBtns.push(lume.ui.shell.IconButton({
        parent: mediaBar,
        title: lbl,
        size: sz,
        tone: 'neutral',
        a11yLabel: desc,
        onPress: function () { recordPress(lbl); }
      }));
    })(labels[j], a11y[j]);
  }
}

function mountMuteButton() {
  disposeNode(muteBtn);
  muteBtn = lume.ui.shell.IconButton({
    parent: muteSlot,
    title: 'MUTE',
    size: 56,
    tone: 'neutral',
    disabled: muted(),
    a11yLabel: 'Mute audio',
    onPress: function () { recordPress('MUTE'); }
  });
}

if (!hasIconButton) {
  __A_Text({
    parent: mediaBar,
    text: 'iconbutton n/a',
    style: {
      width: 240, height: 24,
      fontSize: 14, color: 'danger', scroll: 'none'
    }
  });
} else {
  mountMediaButtons();

  volUpBtn = lume.ui.shell.IconButton({
    parent: actionBar,
    title: '+',
    size: 56,
    tone: 'primary',
    a11yLabel: 'Volume up',
    onPress: function () { recordPress('+'); }
  });

  volDownBtn = lume.ui.shell.IconButton({
    parent: actionBar,
    title: '-',
    size: 56,
    tone: 'danger',
    a11yLabel: 'Volume down',
    onPress: function () { recordPress('-'); }
  });

  mountMuteButton();

  toggleMuteBtn = __A_Button({
    parent: actionBar,
    title: 'TOGGLE MUTE',
    style: {
      width: 148, height: 48,
      borderRadius: 10, background: 'surfaceAlt', scroll: 'none'
    },
    onPress: function () {
      muted.set(!muted());
      mountMuteButton();
    }
  });

  cycleSizeBtn = __A_Button({
    parent: sizeBar,
    title: 'CYCLE SIZE',
    style: {
      width: 184, height: 48,
      borderRadius: 10, background: 'surfaceAlt', scroll: 'none'
    },
    onPress: function () {
      sizeIdx.set((sizeIdx() + 1) % SIZES.length);
      mountMediaButtons();
    }
  });
}

globalThis.iconButtonDemo = {
  sizes: SIZES,
  sizeIdx: sizeIdx,
  muted: muted,
  pressCount: pressCount,
  lastEvent: lastEvent,
  getMediaBtns: function () { return mediaBtns.slice(); },
  getVolUpBtn: function () { return volUpBtn; },
  getVolDownBtn: function () { return volDownBtn; },
  getMuteBtn: function () { return muteBtn; },
  toggleMuteBtn: toggleMuteBtn,
  cycleSizeBtn: cycleSizeBtn
};

lume.app.onBack(function () { return true; });
