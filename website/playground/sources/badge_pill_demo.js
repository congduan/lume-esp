import '../../runtime/shell.js';

/* r230 adaptive: app authored on a 480 logical canvas; map to real screen.
 * At 480 this block is an exact no-op (all wrappers forward unchanged args).
 * Copied verbatim from examples/accordion_demo/app.js lines 1-98. */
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

/** Badge & Pill Demo (r349): inline status indicators backed by shell.Badge
 *  and shell.Pill. Showcases soft/solid fills across all five theme tones,
 *  sm/md/lg pill sizes, leading dot icons, numeric badge capping (0/3/99+),
 *  live tone/text cycling, and a non-throwing fallback when shell components
 *  are unavailable. All visible copy is printable ASCII (r64). */

var TONES = ['accent', 'danger', 'success', 'neutral', 'info'];
var toneIdx = signal(0);
var connected = signal(true);

function currentTone() { return TONES[toneIdx()]; }
function connLabel() { return connected() ? 'CONNECTED' : 'ADVERTISING'; }
function connTone() { return connected() ? 'success' : 'info'; }

var hasShellBadge = !!(lume.ui && lume.ui.shell &&
  typeof lume.ui.shell.Badge === 'function' &&
  typeof lume.ui.shell.Pill === 'function');

if (!Object.keys(lume.theme.get().colors).length) {
  lume.theme.set({ colors: { bg: '#07111D', primary: '#07111D', surface: '#132435',
    surfaceAlt: '#1C3449', text: '#F2F7FB', textDim: '#9EB3C6', accent: '#40D8B0',
    danger: '#FF6B79', success: '#40D8B0' }, radius: 12, fontScale: 1 });
}

var root = __A_View({
  style: {
    x: 0, y: 0, width: 480, height: 480,
    background: 'bg', padding: 40, gap: 6,
    display: 'flex', flexDirection: 'column', scroll: 'none'
  }
});

var headerRow = __A_View({
  parent: root,
  style: {
    width: '100%', height: 28, padding: 0, gap: 10,
    display: 'flex', flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', scroll: 'none'
  }
});

__A_Text({
  parent: headerRow,
  text: 'BADGE/PILL DEMO',
  style: { fontSize: 20, color: 'accent', scroll: 'none' }
});

if (!hasShellBadge) {
  __A_Text({
    parent: root,
    text: 'shell n/a',
    style: { width: '100%', height: 24, fontSize: 14, color: 'danger', scroll: 'none' }
  });
} else {
  var sh = lume.ui.shell;

  /* Dynamic status Pill with leading dot in the header. */
  sh.Pill({ parent: headerRow, text: connLabel, tone: connTone, icon: 'dot', fill: 'soft', size: 'md' });

  /* Soft Pill wall: all five tones (2 rows so 480px fits cleanly). */
  __A_Text({
    parent: root,
    text: 'SOFT PILLS',
    style: { width: '100%', height: 18, fontSize: 14, color: 'textDim', scroll: 'none' }
  });
  var softRow1 = __A_View({
    parent: root,
    style: { width: '100%', height: 26, padding: 0, gap: 8,
      display: 'flex', flexDirection: 'row', alignItems: 'center', scroll: 'none' }
  });
  sh.Pill({ parent: softRow1, text: 'NEUTRAL', tone: 'neutral', fill: 'soft' });
  sh.Pill({ parent: softRow1, text: 'INFO', tone: 'info', fill: 'soft' });
  sh.Pill({ parent: softRow1, text: 'SUCCESS', tone: 'success', fill: 'soft' });

  var softRow2 = __A_View({
    parent: root,
    style: { width: '100%', height: 26, padding: 0, gap: 8,
      display: 'flex', flexDirection: 'row', alignItems: 'center', scroll: 'none' }
  });
  sh.Pill({ parent: softRow2, text: 'DANGER', tone: 'danger', fill: 'soft' });
  sh.Pill({ parent: softRow2, text: 'ACCENT', tone: 'accent', fill: 'soft' });
  sh.Pill({ parent: softRow2, text: 'ONLINE', tone: 'success', icon: 'dot', fill: 'soft' });

  /* Solid Pill row: 5 tones at size:'sm'. */
  __A_Text({
    parent: root,
    text: 'SOLID SM PILLS',
    style: { width: '100%', height: 18, fontSize: 14, color: 'textDim', scroll: 'none' }
  });
  var solidRow = __A_View({
    parent: root,
    style: { width: '100%', height: 22, padding: 0, gap: 6,
      display: 'flex', flexDirection: 'row', alignItems: 'center', scroll: 'none' }
  });
  sh.Pill({ parent: solidRow, text: 'NEU', tone: 'neutral', fill: 'solid', size: 'sm' });
  sh.Pill({ parent: solidRow, text: 'INF', tone: 'info', fill: 'solid', size: 'sm' });
  sh.Pill({ parent: solidRow, text: 'OK', tone: 'success', fill: 'solid', size: 'sm' });
  sh.Pill({ parent: solidRow, text: 'ERR', tone: 'danger', fill: 'solid', size: 'sm' });
  sh.Pill({ parent: solidRow, text: 'ACC', tone: 'accent', fill: 'solid', size: 'sm' });

  /* Pill size row: sm / md / lg with labels S / M / L. */
  var sizeRow = __A_View({
    parent: root,
    style: { width: '100%', height: 34, padding: 0, gap: 10,
      display: 'flex', flexDirection: 'row', alignItems: 'center', scroll: 'none' }
  });
  __A_Text({ parent: sizeRow, text: 'SIZES', style: { fontSize: 14, color: 'textDim', scroll: 'none' } });
  sh.Pill({ parent: sizeRow, text: 'S', tone: 'accent', size: 'sm' });
  sh.Pill({ parent: sizeRow, text: 'M', tone: 'accent', size: 'md' });
  sh.Pill({ parent: sizeRow, text: 'L', tone: 'accent', size: 'lg' });

  /* Badge showcase card: 0 / 3 / 150 (99+) + dot + interactive tone badge. */
  var badgeCard = sh.Card({
    parent: root,
    style: { width: '100%', height: 'auto', padding: 12, gap: 8 }
  });
  var countRow = __A_View({
    parent: badgeCard,
    style: { width: '100%', height: 24, padding: 0, gap: 10,
      display: 'flex', flexDirection: 'row', alignItems: 'center', scroll: 'none' }
  });
  __A_Text({ parent: countRow, text: 'BADGES', style: { fontSize: 14, color: 'textDim', scroll: 'none' } });
  sh.Badge({ parent: countRow, value: 0, tone: 'neutral' });
  sh.Badge({ parent: countRow, value: 3, tone: 'success' });
  sh.Badge({ parent: countRow, value: 150, max: 99, tone: 'danger' });
  sh.Badge({ parent: countRow, dot: true, tone: 'accent' });

  var liveRow = __A_View({
    parent: badgeCard,
    style: { width: '100%', height: 24, padding: 0, gap: 10,
      display: 'flex', flexDirection: 'row', alignItems: 'center', scroll: 'none' }
  });
  sh.Badge({ parent: liveRow, value: 7, tone: currentTone });
  __A_Text({
    parent: liveRow,
    text: function () { return 'TONE: ' + currentTone().toUpperCase(); },
    style: { fontSize: 14, color: 'text', scroll: 'none' }
  });
}

/* Status line (always rendered even in fallback mode). */
__A_Text({
  parent: root,
  text: function () { return 'LINK: ' + connLabel() + ' / TONE: ' + currentTone().toUpperCase(); },
  style: { width: '100%', height: 22, fontSize: 14, color: 'textDim', scroll: 'none' }
});

/* Controls row: full 48px touch targets. */
var controls = __A_View({
  parent: root,
  style: { width: '100%', height: 50, padding: 0, gap: 12,
    display: 'flex', flexDirection: 'row', alignItems: 'center', scroll: 'none' }
});

var toneBtn = __A_Button({
  parent: controls,
  title: 'NEXT TONE',
  style: { width: 194, height: 48, borderRadius: 12, background: 'surfaceAlt' },
  onPress: function () { toneIdx.set((toneIdx() + 1) % TONES.length); }
});

var textBtn = __A_Button({
  parent: controls,
  title: 'TOGGLE TEXT',
  style: { width: 194, height: 48, borderRadius: 12, background: 'accent' },
  onPress: function () { connected.set(!connected()); }
});

globalThis.badgePillDemo = {
  available: hasShellBadge,
  toneIdx: toneIdx,
  connected: connected,
  currentTone: currentTone,
  connLabel: connLabel,
  toneBtn: toneBtn,
  textBtn: textBtn
};

lume.app.onBack(function () { return true; });
