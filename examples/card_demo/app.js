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

/** Card Demo (r353): reactive tone cards, disabled gating, and theme switching
 *  through lume.ui.shell.Card.
 *
 *  Renders four cards on one 480x480 screen: default surface (tap counter),
 *  accent, disabled danger (LOCKED), and success, plus a TOGGLE THEME button
 *  that swaps lume.theme.set() palettes live and a RESET button. Falls back to
 *  plain text 'card n/a' when shell.Card is unavailable. Pure ASCII copy. */

var SAFE = 0;
var CONTENT_W = 400;
var CARD_W = 194;
var CARD_H = 122;
var COL_GAP = 12;

var THEMES = [
  {
    name: 'OCEAN',
    colors: {
      bg: '#07111D', primary: '#07111D', surface: '#132435', surfaceAlt: '#1C3449',
      text: '#F2F7FB', textDim: '#9EB3C6', accent: '#40D8B0', danger: '#FF6B79',
      success: '#40D8B0'
    },
    radius: 12,
    fontScale: 1
  },
  {
    name: 'EMBER',
    colors: {
      bg: '#140E1A', primary: '#140E1A', surface: '#241B30', surfaceAlt: '#332744',
      text: '#FAF5FF', textDim: '#BFAFD1', accent: '#F59E0B', danger: '#F43F5E',
      success: '#22C55E'
    },
    radius: 12,
    fontScale: 1
  }
];

var themeIdx = signal(0);
var pressCount = signal(0);
var lastEvent = signal('READY');

var surfaceCard = 0;
var accentCard = 0;
var dangerCard = 0;
var successCard = 0;
var toggleThemeBtn = 0;
var resetBtn = 0;

var hasCard = !!(lume.ui && lume.ui.shell && typeof lume.ui.shell.Card === 'function');

function recordTap(label) {
  var next = pressCount() + 1;
  pressCount.set(next);
  lastEvent.set(label + ' #' + next);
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
  text: 'CARD TONES',
  style: {
    x: SAFE, y: 0, width: CONTENT_W, height: 24,
    fontSize: 20, color: 'accent', scroll: 'none'
  }
});

__A_Text({
  parent: root,
  text: function () {
    return 'TAPS ' + pressCount() + '  ' + THEMES[themeIdx()].name + '  ' + lastEvent();
  },
  style: {
    x: SAFE, y: 26, width: CONTENT_W, height: 20,
    fontSize: 14, color: 'textDim', scroll: 'none'
  }
});

if (!hasCard) {
  __A_Text({
    parent: root,
    text: 'card n/a',
    style: {
      x: SAFE, y: 80, width: CONTENT_W, height: 28,
      fontSize: 20, color: 'danger', scroll: 'none'
    }
  });
} else {
  surfaceCard = lume.ui.shell.Card({
    parent: root,
    padding: 14,
    radius: 12,
    gap: 8,
    a11yLabel: 'Surface counter card',
    style: __A_style({
      x: SAFE, y: 54, width: CARD_W, height: CARD_H
    }),
    onPress: function () { recordTap('SURFACE'); },
    children: [
      __A_Text({
        text: 'SURFACE',
        style: { fontSize: 20, color: 'text', scroll: 'none' }
      }),
      __A_Text({
        text: function () { return 'Tap count: ' + pressCount(); },
        style: { fontSize: 14, color: 'textDim', scroll: 'none' }
      })
    ]
  });

  accentCard = lume.ui.shell.Card({
    parent: root,
    tone: 'accent',
    padding: 14,
    radius: 12,
    gap: 8,
    a11yLabel: 'Accent highlight card',
    style: __A_style({
      x: SAFE + CARD_W + COL_GAP, y: 54, width: CARD_W, height: CARD_H
    }),
    onPress: function () { recordTap('ACCENT'); },
    children: [
      __A_Text({
        text: 'ACCENT',
        style: { fontSize: 20, color: 'surface', scroll: 'none' }
      }),
      __A_Text({
        text: 'Highlight tone',
        style: { fontSize: 14, color: 'surface', scroll: 'none' }
      })
    ]
  });

  dangerCard = lume.ui.shell.Card({
    parent: root,
    tone: 'danger',
    padding: 14,
    radius: 10,
    gap: 8,
    disabled: true,
    a11yLabel: 'Locked danger card',
    style: __A_style({
      x: SAFE, y: 186, width: CARD_W, height: CARD_H
    }),
    onPress: function () { recordTap('LOCKED'); },
    children: [
      __A_Text({
        text: 'LOCKED',
        style: { fontSize: 20, color: 'surface', scroll: 'none' }
      }),
      __A_Text({
        text: 'Danger disabled',
        style: { fontSize: 14, color: 'surface', scroll: 'none' }
      })
    ]
  });

  successCard = lume.ui.shell.Card({
    parent: root,
    tone: 'success',
    padding: 14,
    radius: 8,
    gap: 8,
    a11yLabel: 'Success status card',
    style: __A_style({
      x: SAFE + CARD_W + COL_GAP, y: 186, width: CARD_W, height: CARD_H
    }),
    onPress: function () { recordTap('SUCCESS'); },
    children: [
      __A_Text({
        text: 'SUCCESS',
        style: { fontSize: 20, color: 'surface', scroll: 'none' }
      }),
      __A_Text({
        text: 'Healthy status',
        style: { fontSize: 14, color: 'surface', scroll: 'none' }
      })
    ]
  });

  var controls = __A_View({
    parent: root,
    style: {
      x: SAFE, y: 324, width: CONTENT_W, height: 68,
      borderRadius: 12, background: 'surface',
      display: 'flex', flexDirection: 'row',
      justifyContent: 'center', alignItems: 'center',
      padding: 8, gap: 12, scroll: 'none'
    }
  });

  toggleThemeBtn = __A_Button({
    parent: controls,
    title: 'TOGGLE THEME',
    style: {
      width: 186, height: 52,
      borderRadius: 10, background: 'surfaceAlt', scroll: 'none'
    },
    onPress: function () {
      var nextIdx = (themeIdx() + 1) % THEMES.length;
      themeIdx.set(nextIdx);
      var t = THEMES[nextIdx];
      lume.theme.set({ colors: t.colors, radius: t.radius, fontScale: t.fontScale });
      lastEvent.set('THEME ' + t.name);
    }
  });

  resetBtn = __A_Button({
    parent: controls,
    title: 'RESET',
    style: {
      width: 186, height: 52,
      borderRadius: 10, background: 'surfaceAlt', scroll: 'none'
    },
    onPress: function () {
      pressCount.set(0);
      lastEvent.set('READY');
    }
  });
}

globalThis.cardDemo = {
  themes: THEMES,
  themeIdx: themeIdx,
  pressCount: pressCount,
  lastEvent: lastEvent,
  surfaceCard: surfaceCard,
  accentCard: accentCard,
  dangerCard: dangerCard,
  successCard: successCard,
  toggleThemeBtn: toggleThemeBtn,
  resetBtn: resetBtn
};

lume.app.onBack(function () { return true; });
