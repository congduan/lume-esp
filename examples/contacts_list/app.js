import '../../runtime/shell.js';

/* r230 adaptive: app authored on a 480 logical canvas; map to real screen.
 * At 480 this block is an exact no-op (all wrappers forward unchanged args).
 * Copied verbatim from examples/archive_view/app.js lines 1-96. */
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
function __A_ListView(p) {
  if (!__A_ADAPT || !p) return lume.ui.shell.ListView(p);
  var o = __A_props(p);
  o.itemHeight = Math.max(48, __A_SY(p.itemHeight));
  return lume.ui.shell.ListView(o);
}

/** Contacts List: grouped contacts using lume.ui.shell.ListView (r336).
 *
 *  Three alphabetical sections (A-F / G-M / N-Z) with sticky headers, centered
 *  empty state, interactive row tap toast, dynamic ADD append to the current
 *  last section, and FILTER toggle (ALL -> A-F -> EMPTY -> ALL) exercising
 *  length reduction, scroll clamping and emptyText.
 *  Fits the [76, 404] round safe square and adapts cleanly to 466/480 panels.
 *  ASCII-only copy (r64). On-device touch scroll feel deferred to bring-up.
 */
lume.theme.set({
  colors: {
    bg: '#07111D', primary: '#07111D', surface: '#132435',
    surfaceAlt: '#1C3449', text: '#F2F7FB', textDim: '#9EB3C6',
    accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
  },
  radius: 10
});

var SAFE = 36;
var CONTENT_W = 328;
var ROW_H = 52;
var LIST_Y = 94;
var LIST_H = 210;

var INITIAL_SECTIONS = [
  {
    key: 'af',
    title: 'A-F',
    items: [
      { name: 'Alice Chen', phone: '555-0101' },
      { name: 'Ben Davis', phone: '555-0104' },
      { name: 'Clara Evans', phone: '555-0109' },
      { name: 'David Frost', phone: '555-0112' },
      { name: 'Emma Grant', phone: '555-0118' },
      { name: 'Frank Hayes', phone: '555-0123' },
      { name: 'Aaron Bell', phone: '555-0127' },
      { name: 'Chloe Diaz', phone: '555-0131' }
    ]
  },
  {
    key: 'gm',
    title: 'G-M',
    items: [
      { name: 'Grace Hill', phone: '555-0202' },
      { name: 'Henry Ives', phone: '555-0208' },
      { name: 'Iris Jones', phone: '555-0214' },
      { name: 'Jack Klein', phone: '555-0219' },
      { name: 'Kate Lewis', phone: '555-0225' },
      { name: 'Leo Moore', phone: '555-0230' },
      { name: 'Maya Nash', phone: '555-0236' }
    ]
  },
  {
    key: 'nz',
    title: 'N-Z',
    items: [
      { name: 'Noah Owen', phone: '555-0303' },
      { name: 'Olivia Park', phone: '555-0307' },
      { name: 'Paul Quinn', phone: '555-0315' },
      { name: 'Quinn Reed', phone: '555-0321' },
      { name: 'Rose Shaw', phone: '555-0328' },
      { name: 'Sam Tate', phone: '555-0334' },
      { name: 'Uma Vance', phone: '555-0340' }
    ]
  }
];

function cloneSections(src) {
  return src.map(function (s) {
    return { key: s.key, title: s.title, items: s.items.slice() };
  });
}

var FILTER_LABELS = ['ALL', 'A-F', 'EMPTY'];
var allSections = signal(cloneSections(INITIAL_SECTIONS));
var filterMode = signal(0); /* 0=ALL, 1=A-F, 2=EMPTY */
var scrollY = signal(0);
var addedCount = signal(0);
var endReachedCount = signal(0);

function visibleSections() {
  var mode = filterMode();
  var secs = allSections();
  if (mode === 0) return secs;
  if (mode === 1) return secs.slice(0, 1);
  return [];
}

function visibleTotal() {
  var secs = visibleSections();
  var n = 0;
  for (var i = 0; i < secs.length; i++) n += secs[i].items.length;
  return n;
}

function addContact() {
  var n = addedCount() + 1;
  var mode = filterMode();
  var secs = cloneSections(allSections());
  var targetIdx = mode === 1 ? 0 : secs.length - 1;
  if (mode === 2) filterMode.set(0);
  var prefix = targetIdx === 0 ? 'Faye' : 'Zoe';
  secs[targetIdx].items.push({
    name: prefix + ' Extra ' + n,
    phone: '555-09' + (n < 10 ? '0' + n : String(n))
  });
  addedCount.set(n);
  allSections.set(secs);
}

function cycleFilter() {
  filterMode.set((filterMode() + 1) % 3);
}

/* Safe-area frame + inner content canvas */
var frame = __A_View({ style: {
  width: '100%', height: '100%',
  background: 'bg', display: 'flex', flexDirection: 'column',
  padding: 40, gap: 0, borderWidth: 0, borderRadius: 0, scroll: 'none'
} });
var root = __A_View({ parent: frame, style: {
  width: '100%', height: '100%',
  background: 'bg', padding: 0, gap: 0, borderWidth: 0, borderRadius: 0, scroll: 'none'
} });

/* Top readout: CONTACTS <n>  SCROLL <y> and FILTER / ADDED counter */
__A_View({ parent: root, style: {
  x: SAFE, y: SAFE, width: CONTENT_W, height: 52,
  background: 'surface', borderRadius: 10, padding: 0, gap: 0, scroll: 'none'
} }, [
  __A_Text({
    text: function () { return 'CONTACTS ' + visibleTotal() + '  SCROLL ' + Math.round(scrollY()); },
    style: {
      x: 10, y: 6, width: CONTENT_W - 20, height: 20,
      fontSize: 16, color: 'text', scroll: 'none'
    }
  }),
  __A_Text({
    text: function () { return 'FILTER ' + FILTER_LABELS[filterMode()] + '  ADDED ' + addedCount(); },
    style: {
      x: 10, y: 28, width: CONTENT_W - 20, height: 18,
      fontSize: 14, color: 'textDim', scroll: 'none'
    }
  })
]);

/* Grouped virtualised ListView with sticky headers and empty state */
var listView = __A_ListView({
  parent: root,
  style: {
    x: SAFE, y: LIST_Y, width: CONTENT_W, height: LIST_H,
    background: 'surface', borderRadius: 10, scrollbar: 'auto'
  },
  itemHeight: ROW_H,
  overscan: 2,
  sections: visibleSections,
  emptyText: 'NO CONTACTS',
  onScroll: function (y) { scrollY.set(y); },
  onEndReached: function () { endReachedCount.set(endReachedCount() + 1); },
  renderItem: function (item, index) {
    return __A_View({
      style: {
        width: CONTENT_W, height: ROW_H,
        background: index % 2 === 0 ? '#111E2C' : '#152536',
        padding: 0, gap: 0, borderRadius: 0
      },
      onPress: function () {
        lume.ui.shell.Toast.show('CALL ' + item.name);
      }
    }, [
      __A_Text({
        text: item.name,
        style: {
          x: 12, y: 6, width: CONTENT_W - 24, height: 20,
          fontSize: 16, color: 'text', scroll: 'none'
        }
      }),
      __A_Text({
        text: item.phone,
        style: {
          x: 12, y: 28, width: CONTENT_W - 24, height: 18,
          fontSize: 14, color: 'textDim', scroll: 'none'
        }
      })
    ]);
  }
});

/* Bottom controls: ADD (append to current last section) + FILTER (cycle ALL/A-F/EMPTY) */
__A_View({ parent: root, style: {
  x: SAFE, y: LIST_Y + LIST_H + 8, width: CONTENT_W, height: 48,
  display: 'flex', flexDirection: 'row', justifyContent: 'space-between',
  alignItems: 'center', padding: 0, gap: 12, scroll: 'none'
} }, [
  __A_Button({
    title: function () { return addedCount() > 0 ? 'ADD (' + addedCount() + ')' : 'ADD'; },
    style: { width: 158, height: 48, borderRadius: 8, background: 'accent' },
    onPress: addContact
  }),
  __A_Button({
    title: function () { return 'FILTER ' + FILTER_LABELS[filterMode()]; },
    style: { width: 158, height: 48, borderRadius: 8, background: 'surfaceAlt' },
    onPress: cycleFilter
  })
]);

globalThis.contactsList = {
  listView: listView,
  allSections: allSections,
  visibleSections: visibleSections,
  visibleTotal: visibleTotal,
  filterMode: filterMode,
  scrollY: scrollY,
  addedCount: addedCount,
  endReachedCount: endReachedCount,
  addContact: addContact,
  cycleFilter: cycleFilter
};

lume.app.onBack(function () { return true; });
