import '../../runtime/shell.js';

/* r230 adaptive: app authored on a 480 logical canvas; map to real screen.
 * At 480 this block is an exact no-op (all wrappers forward unchanged args).
 * Copied verbatim from examples/contacts_list/app.js lines 1-98. */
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

/** ActionSheet Demo: long-press anchored action menu using lume.ui.shell.ActionSheet (r337).
 *
 *  Three shell.Card entries inside the [76, 404] round safe square. Long-pressing
 *  a card passes the gesture's absolute screen { x, y } straight into ActionSheet
 *  anchor placement, dispatches OPEN/PIN/RENAME via shell.Toast, and gates DELETE
 *  behind a shell.Dialog confirmation. All UI copy is ASCII-only. */

var SAFE = 36;
var CONTENT_W = 328;
var CARD_H = 72;
var CARD_GAP = 10;
var CARDS_Y = 72;

var ITEMS = [
  { id: 'notes', label: 'NOTES.MD', meta: '2.4 KB  LONG PRESS FOR ACTIONS' },
  { id: 'sensor', label: 'SENSOR.LOG', meta: '18.1 KB  LONG PRESS FOR ACTIONS' },
  { id: 'config', label: 'CONFIG.JSON', meta: '1.1 KB  LONG PRESS FOR ACTIONS' }
];

var taps = signal(0);
var lastKey = signal('NONE');
var dialogOpen = signal(false);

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
    return 'ACTIONSHEET  TAPS ' + taps() + '  LAST ' + lastKey();
  },
  style: {
    x: SAFE, y: 40, width: CONTENT_W, height: 22,
    fontSize: 13, color: 'accent', scroll: 'none'
  }
});

function confirmDelete(card) {
  dialogOpen.set(true);
  lume.ui.shell.Dialog({
    title: 'DELETE ' + card.label + '?',
    message: 'Confirm permanent removal.',
    modal: false,
    buttons: [
      {
        label: 'CANCEL',
        style: 'plain',
        onPress: function () { dialogOpen.set(false); }
      },
      {
        label: 'DELETE',
        style: 'danger',
        onPress: function () {
          dialogOpen.set(false);
          lume.ui.shell.Toast.show('DELETED ' + card.label);
        }
      }
    ]
  });
}

function openSheet(card, e) {
  taps.set(taps() + 1);
  /* lume.gesture.on delivers absolute screen pixels (lume_ui_bridge.c:1386,
   * prelude.js:1848); forward directly as ActionSheet anchor:{x,y}. */
  var anchor = (e && typeof e.x === 'number' && typeof e.y === 'number')
    ? { x: e.x, y: e.y }
    : 'auto';
  lume.ui.shell.ActionSheet({
    title: card.label,
    anchor: anchor,
    items: [
      { key: 'OPEN', label: 'OPEN' },
      { key: 'PIN', label: 'PIN' },
      { key: 'RENAME', label: 'RENAME' },
      { key: 'DELETE', label: 'DELETE', style: 'danger' }
    ],
    onSelect: function (key) {
      lastKey.set(key);
      if (key === 'OPEN' || key === 'PIN') {
        lume.ui.shell.Toast.show('KEY ' + key);
      } else if (key === 'RENAME') {
        lume.ui.shell.Toast.show('KEY ' + key + ' ' + card.label);
      } else if (key === 'DELETE') {
        confirmDelete(card);
      }
    }
  });
}

var cardIds = [];
for (var i = 0; i < ITEMS.length; i++) {
  (function (card, idx) {
    var y = CARDS_Y + idx * (CARD_H + CARD_GAP);
    var cardNode = lume.ui.shell.Card({
      parent: root,
      style: __A_style({
        x: SAFE, y: y, width: CONTENT_W, height: CARD_H,
        borderRadius: 12, padding: 12, gap: 4,
        background: 'surface', scroll: 'none'
      }),
      children: [
        __A_Text({
          text: card.label,
          style: { fontSize: 16, color: 'text', scroll: 'none' }
        }),
        __A_Text({
          text: card.meta,
          style: { fontSize: 12, color: 'textDim', scroll: 'none' }
        })
      ]
    });
    lume.gesture.on(cardNode, 'longpress', function (e) {
      openSheet(card, e);
    });
    cardIds.push(cardNode);
  })(ITEMS[i], i);
}

__A_Text({
  parent: root,
  text: function () {
    return 'LONG PRESS A CARD  dialog open: ' + (dialogOpen() ? 'true' : 'false');
  },
  style: {
    x: SAFE, y: 324, width: CONTENT_W, height: 22,
    fontSize: 12, color: 'textDim', scroll: 'none'
  }
});

globalThis.actionSheetDemo = {
  cardIds: cardIds,
  taps: taps,
  lastKey: lastKey,
  dialogOpen: dialogOpen
};

lume.app.onBack(function () { return true; });
