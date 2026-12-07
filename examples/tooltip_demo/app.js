import '../../runtime/shell.js';

/* r230 adaptive: app authored on a 480 logical canvas; map to real screen.
 * At 480 this block is an exact no-op (all wrappers forward unchanged args).
 * Copied verbatim from examples/actionsheet_demo/app.js lines 1-98. */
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

/** Tooltip Demo (r350): anchored hint bubbles backed by lume.ui.shell.Tooltip.
 *
 *  Three shell.Card entries inside the [76, 404] round safe square plus SHOW ALL
 *  (singleton replacement) and CLOSE (idempotent close). Falls back to plain text
 *  'tooltip n/a' when shell.Tooltip is unavailable. All visible copy is ASCII. */

var SAFE = 36;
var CONTENT_W = 328;
var CARD_H = 58;
var CARD_GAP = 8;
var CARDS_Y = 68;

var ITEMS = [
  { id: 'gesture', title: 'GESTURE', sub: 'TAP OR LONG PRESS FOR HINT', hint: 'Long press card for actions' },
  { id: 'format', title: 'FORMAT', sub: 'ASCII COPY ON CO5300', hint: 'Plain ASCII avoids missing glyphs' },
  { id: 'battery', title: 'BATTERY', sub: 'AXP2101 PMIC RAIL', hint: 'USB 5V supply rail ready' }
];

var opens = signal(0);
var closes = signal(0);
var active = signal(false);
var lastHint = signal('NONE');
var closeActive = function () {};
var gen = 0;

var hasTooltip = !!(lume.ui && lume.ui.shell && typeof lume.ui.shell.Tooltip === 'function');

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
  text: function () {
    return 'TOOLTIP  OPEN ' + opens() + '  CLOSED ' + closes();
  },
  style: {
    x: SAFE, y: 38, width: CONTENT_W, height: 22,
    fontSize: 14, color: 'accent', scroll: 'none'
  }
});

var cardIds = [];
var showAllBtn = 0;
var closeBtn = 0;

function openHint(item, fallbackX, fallbackY, e) {
  if (!hasTooltip) return;
  var ax = (e && typeof e.x === 'number' && isFinite(e.x)) ? e.x : __A_SX(fallbackX);
  var ay = (e && typeof e.y === 'number' && isFinite(e.y)) ? e.y : __A_SY(fallbackY);
  var myGen = ++gen;
  opens.set(opens() + 1);
  active.set(true);
  lastHint.set(item.title);
  closeActive = lume.ui.shell.Tooltip({
    anchor: { x: ax, y: ay },
    text: item.hint,
    onClose: function () {
      closes.set(closes() + 1);
      if (gen === myGen) active.set(false);
    }
  });
}

if (!hasTooltip) {
  __A_Text({
    parent: root,
    text: 'tooltip n/a',
    style: {
      x: SAFE, y: 80, width: CONTENT_W, height: 24,
      fontSize: 14, color: 'danger', scroll: 'none'
    }
  });
} else {
  for (var i = 0; i < ITEMS.length; i++) {
    (function (item, idx) {
      var y = CARDS_Y + idx * (CARD_H + CARD_GAP);
      var cx = 40 + SAFE + Math.floor(CONTENT_W / 2);
      var cy = 40 + y + Math.floor(CARD_H / 2);
      var cardNode = lume.ui.shell.Card({
        parent: root,
        style: __A_style({
          x: SAFE, y: y, width: CONTENT_W, height: CARD_H,
          borderRadius: 12, padding: 10, gap: 2,
          background: 'surface', scroll: 'none'
        }),
        onPress: function (e) {
          openHint(item, cx, cy, e);
        },
        children: [
          __A_Text({
            text: item.title,
            style: { fontSize: 16, color: 'text', scroll: 'none' }
          }),
          __A_Text({
            text: item.sub,
            style: { fontSize: 12, color: 'textDim', scroll: 'none' }
          })
        ]
      });
      lume.gesture.on(cardNode, 'longpress', function (e) {
        openHint(item, cx, cy, e);
      });
      cardIds.push(cardNode);
    })(ITEMS[i], i);
  }

  showAllBtn = __A_Button({
    parent: root,
    title: 'SHOW ALL',
    style: {
      x: SAFE, y: 270, width: 158, height: 48,
      borderRadius: 10, background: 'surfaceAlt', scroll: 'none'
    },
    onPress: function () {
      openHint(ITEMS[0], 240, 137, null);
      openHint(ITEMS[2], 240, 269, null);
    }
  });

  closeBtn = __A_Button({
    parent: root,
    title: 'CLOSE',
    style: {
      x: SAFE + 170, y: 270, width: 158, height: 48,
      borderRadius: 10, background: 'surfaceAlt', scroll: 'none'
    },
    onPress: function () {
      closeActive();
      closeActive();
    }
  });
}

__A_Text({
  parent: root,
  text: function () {
    return 'LAST ' + lastHint() + '  ACTIVE ' + (active() ? 'YES' : 'NO');
  },
  style: {
    x: SAFE, y: 328, width: CONTENT_W, height: 22,
    fontSize: 12, color: 'textDim', scroll: 'none'
  }
});

globalThis.tooltipDemo = {
  cardIds: cardIds,
  showAllBtn: showAllBtn,
  closeBtn: closeBtn,
  opens: opens,
  closes: closes,
  active: active,
  lastHint: lastHint,
  openHint: openHint
};

lume.app.onBack(function () { return true; });
