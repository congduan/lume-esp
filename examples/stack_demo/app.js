import '../../runtime/shell.js';

/* r230 adaptive: app authored on a 480 logical canvas; map to real screen.
 * At 480 this block is an exact no-op (all wrappers forward unchanged args).
 * Copied verbatim from examples/card_demo/app.js lines 3-98. */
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

/** Stack Demo (r354): responsive flex layout container through lume.ui.shell.Stack.
 *
 *  Demonstrates three Stack usages on one 480x480 screen:
 *  1) Fixed direction:'row' three-color tile strip with live theme.spacing gap;
 *  2) Signal-driven direction getter toggled live via ROW/COLUMN button;
 *  3) Justify mode cycle (start / center / space-between) plus TOGGLE THEME
 *     repainting colors and theme.spacing live across all Stacks.
 *  Falls back to plain text 'stack n/a' when shell.Stack is unavailable.
 *  Pure ASCII copy; font sizes strictly 14 / 20. */

var SAFE = 0;
var CONTENT_W = 400;

var THEMES = [
  {
    name: 'OCEAN',
    colors: {
      bg: '#07111D', primary: '#07111D', surface: '#132435', surfaceAlt: '#1C3449',
      text: '#F2F7FB', textDim: '#9EB3C6', accent: '#40D8B0', danger: '#FF6B79',
      success: '#40D8B0'
    },
    radius: 12,
    spacing: 12,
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
    spacing: 18,
    fontScale: 1
  }
];

var JUSTIFIES = ['start', 'center', 'space-between'];

var dir = signal('row');
var justifyIdx = signal(0);
var themeIdx = signal(0);

var stripStack = 0;
var dynamicStack = 0;
var justifyHost = 0;
var justifyStack = 0;
var dirBtn = 0;
var justifyBtn = 0;
var themeBtn = 0;

var hasStack = !!(lume.ui && lume.ui.shell && typeof lume.ui.shell.Stack === 'function');

function makeColorTile(label, bgToken) {
  return __A_View({
    style: {
      width: 112, height: 48, borderRadius: 8, background: bgToken,
      display: 'flex', flexDirection: 'row', justifyContent: 'center', alignItems: 'center',
      padding: 0, gap: 0, scroll: 'none'
    }
  }, [
    __A_Text({
      text: label,
      style: { fontSize: 14, color: 'surface', scroll: 'none' }
    })
  ]);
}

function makeDynItem(label) {
  return __A_View({
    style: {
      width: 108, height: 28, borderRadius: 8, background: 'surfaceAlt',
      display: 'flex', flexDirection: 'row', justifyContent: 'center', alignItems: 'center',
      padding: 0, gap: 0, scroll: 'none'
    }
  }, [
    __A_Text({
      text: label,
      style: { fontSize: 14, color: 'text', scroll: 'none' }
    })
  ]);
}

function makeJustifyPill(label) {
  return __A_View({
    style: {
      width: 92, height: 40, borderRadius: 8, background: 'surfaceAlt',
      display: 'flex', flexDirection: 'row', justifyContent: 'center', alignItems: 'center',
      padding: 0, gap: 0, scroll: 'none'
    }
  }, [
    __A_Text({
      text: label,
      style: { fontSize: 14, color: 'accent', scroll: 'none' }
    })
  ]);
}

function mountJustifyStack(mode) {
  if (justifyStack) {
    lume.ui.shell.dispose(justifyStack);
    justifyStack = 0;
  }
  justifyStack = lume.ui.shell.Stack({
    parent: justifyHost,
    direction: 'row',
    justify: mode,
    align: 'center',
    padding: 8,
    style: __A_style({
      x: 0, y: 0, width: CONTENT_W, height: 60,
      background: 'surface', borderRadius: 12, scroll: 'none'
    })
  }, [
    makeJustifyPill('ALPHA'),
    makeJustifyPill('BETA'),
    makeJustifyPill('GAMMA')
  ]);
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
  text: 'STACK LAYOUT',
  style: {
    x: SAFE, y: 0, width: CONTENT_W, height: 28,
    fontSize: 20, color: 'accent', scroll: 'none'
  }
});

__A_Text({
  parent: root,
  text: function () {
    var t = THEMES[themeIdx()];
    return 'DIR ' + dir().toUpperCase() + '  JST ' + JUSTIFIES[justifyIdx()].toUpperCase() +
      '  GAP ' + t.spacing + '  ' + t.name;
  },
  style: {
    x: SAFE, y: 30, width: CONTENT_W, height: 20,
    fontSize: 14, color: 'textDim', scroll: 'none'
  }
});

if (!hasStack) {
  __A_Text({
    parent: root,
    text: 'stack n/a',
    style: {
      x: SAFE, y: 80, width: CONTENT_W, height: 28,
      fontSize: 20, color: 'danger', scroll: 'none'
    }
  });
} else {
  stripStack = lume.ui.shell.Stack({
    parent: root,
    direction: 'row',
    justify: 'space-between',
    align: 'center',
    padding: 8,
    style: __A_style({
      x: SAFE, y: 54, width: CONTENT_W, height: 64,
      background: 'surface', borderRadius: 12, scroll: 'none'
    })
  }, [
    makeColorTile('ACCENT', 'accent'),
    makeColorTile('DANGER', 'danger'),
    makeColorTile('SUCCESS', 'success')
  ]);

  dynamicStack = lume.ui.shell.Stack({
    parent: root,
    direction: dir,
    justify: 'center',
    align: 'center',
    padding: { top: 8, right: 12, bottom: 8, left: 12 },
    style: __A_style({
      x: SAFE, y: 124, width: CONTENT_W, height: 132,
      background: 'surface', borderRadius: 12, scroll: 'none'
    })
  }, [
    makeDynItem('ITEM 01'),
    makeDynItem('ITEM 02'),
    makeDynItem('ITEM 03')
  ]);

  justifyHost = __A_View({
    parent: root,
    style: {
      x: SAFE, y: 262, width: CONTENT_W, height: 60,
      padding: 0, gap: 0, scroll: 'none'
    }
  });
  mountJustifyStack(JUSTIFIES[justifyIdx()]);

  var controls = lume.ui.shell.Stack({
    parent: root,
    direction: 'row',
    justify: 'space-between',
    align: 'center',
    padding: 8,
    gap: 8,
    style: __A_style({
      x: SAFE, y: 330, width: CONTENT_W, height: 68,
      background: 'surface', borderRadius: 12, scroll: 'none'
    })
  }, []);

  dirBtn = __A_Button({
    parent: controls,
    title: function () { return dir() === 'row' ? 'COLUMN' : 'ROW'; },
    style: {
      width: 112, height: 52,
      borderRadius: 10, background: 'surfaceAlt', scroll: 'none'
    },
    onPress: function () {
      dir.set(dir() === 'row' ? 'column' : 'row');
    }
  });

  justifyBtn = __A_Button({
    parent: controls,
    title: 'JUSTIFY',
    style: {
      width: 112, height: 52,
      borderRadius: 10, background: 'surfaceAlt', scroll: 'none'
    },
    onPress: function () {
      var nextIdx = (justifyIdx() + 1) % JUSTIFIES.length;
      justifyIdx.set(nextIdx);
      mountJustifyStack(JUSTIFIES[nextIdx]);
    }
  });

  themeBtn = __A_Button({
    parent: controls,
    title: 'TOGGLE THEME',
    style: {
      width: 140, height: 52,
      borderRadius: 10, background: 'surfaceAlt', scroll: 'none'
    },
    onPress: function () {
      var nextIdx = (themeIdx() + 1) % THEMES.length;
      themeIdx.set(nextIdx);
      var t = THEMES[nextIdx];
      lume.theme.set({
        colors: t.colors,
        radius: t.radius,
        spacing: t.spacing,
        fontScale: t.fontScale
      });
    }
  });
}

globalThis.stackDemo = {
  themes: THEMES,
  justifies: JUSTIFIES,
  dir: dir,
  justifyIdx: justifyIdx,
  themeIdx: themeIdx,
  stripStack: stripStack,
  dynamicStack: dynamicStack,
  getJustifyStack: function () { return justifyStack; },
  dirBtn: dirBtn,
  justifyBtn: justifyBtn,
  themeBtn: themeBtn
};

lume.app.onBack(function () { return true; });
