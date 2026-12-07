import '../../runtime/shell.js';

/* r230 adaptive: app authored on a 480 logical canvas; map to real screen.
 * At 480 this block is an exact no-op (all wrappers forward unchanged args).
 * Copied verbatim from examples/banner_demo/app.js lines 3-98. */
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

/** Avatar Demo (r359): avatar showcase through lume.ui.shell.Avatar.
 *
 *  Demonstrates on one 480x480 screen (40px safe-area frame):
 *  1) Top row with sm (32px), md (48px, with live presence status dot) and
 *     lg (72px) Avatars displaying distinct initials and deterministic colors;
 *  2) Second row with a label-derived Avatar (full name -> 2-letter initials)
 *     plus a rounded-shape Avatar;
 *  3) CYCLE STATUS (online/offline/busy/away), ROTATE (initials & label set)
 *     and TOGGLE THEME (OCEAN/EMBER live repaint via single root-owned effect).
 *  Falls back to plain text 'avatar n/a' when shell.Avatar is unavailable.
 *  Pure ASCII copy; font sizes strictly 14 / 20 / 32. */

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
    spacing: 12,
    fontScale: 1
  }
];

var STATUSES = ['online', 'offline', 'busy', 'away'];

var ROSTERS = [
  { sm: 'AB', md: 'CD', lg: 'EF', label: 'Ada Lovelace', rounded: 'GH' },
  { sm: 'JK', md: 'LM', lg: 'NP', label: 'Grace Hopper', rounded: 'QR' },
  { sm: 'ST', md: 'UV', lg: 'XY', label: 'Alan Turing',  rounded: 'ZK' }
];

var statusIdx = signal(0);
var rosterIdx = signal(0);
var themeIdx = signal(0);
var statusLine = signal('STATUS: ONLINE | ROSTER: AB/CD/EF | OCEAN');

var sizeRow = 0;
var labelRow = 0;
var avatarIds = [];
var labelCaptionId = 0;
var cycleStatusBtn = 0;
var rotateBtn = 0;
var themeBtn = 0;
var footerText = 0;

var hasAvatar = !!(lume.ui && lume.ui.shell && typeof lume.ui.shell.Avatar === 'function');

function updateStatusLine() {
  var st = STATUSES[statusIdx()].toUpperCase();
  var r = ROSTERS[rosterIdx()];
  var th = THEMES[themeIdx()].name;
  statusLine.set('STATUS: ' + st + ' | ' + r.sm + '/' + r.md + '/' + r.lg + ' | ' + th);
}

function clearAvatars() {
  for (var i = 0; i < avatarIds.length; i++) {
    lume.ui.shell.dispose(avatarIds[i]);
  }
  avatarIds = [];
  if (labelCaptionId) {
    lume.removeChild(labelCaptionId);
    labelCaptionId = 0;
  }
}

function mountAvatars() {
  clearAvatars();
  var st = STATUSES[statusIdx()];
  var r = ROSTERS[rosterIdx()];

  var aSm = lume.ui.shell.Avatar({
    parent: sizeRow,
    initials: r.sm,
    size: 'sm'
  });
  var aMd = lume.ui.shell.Avatar({
    parent: sizeRow,
    initials: r.md,
    size: 'md',
    status: st
  });
  var aLg = lume.ui.shell.Avatar({
    parent: sizeRow,
    initials: r.lg,
    size: 'lg',
    status: st
  });

  var aLabel = lume.ui.shell.Avatar({
    parent: labelRow,
    label: r.label,
    size: 'md',
    status: st
  });
  labelCaptionId = __A_Text({
    parent: labelRow,
    text: r.label + ' (' + st.toUpperCase() + ')',
    style: {
      width: 210,
      height: 20,
      fontSize: 14,
      color: 'text',
      longMode: 'dots',
      scroll: 'none'
    }
  });
  var aRounded = lume.ui.shell.Avatar({
    parent: labelRow,
    initials: r.rounded,
    size: 'sm',
    shape: 'rounded'
  });

  avatarIds.push(aSm, aMd, aLg, aLabel, aRounded);
  updateStatusLine();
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
  text: 'AVATAR DEMO',
  style: {
    x: SAFE, y: 0, width: CONTENT_W, height: 28,
    fontSize: 20, color: 'accent', scroll: 'none'
  }
});

if (!hasAvatar) {
  __A_Text({
    parent: root,
    text: 'avatar n/a',
    style: {
      x: SAFE, y: 80, width: CONTENT_W, height: 28,
      fontSize: 20, color: 'danger', scroll: 'none'
    }
  });
} else {
  sizeRow = __A_View({
    parent: root,
    style: {
      x: SAFE, y: 38, width: CONTENT_W, height: 102,
      background: 'surface', borderRadius: 12,
      display: 'flex', flexDirection: 'row',
      justifyContent: 'space-around', alignItems: 'center',
      padding: 0, paddingLeft: 16, paddingRight: 16,
      gap: 16, scroll: 'none'
    }
  }, []);

  labelRow = __A_View({
    parent: root,
    style: {
      x: SAFE, y: 152, width: CONTENT_W, height: 82,
      background: 'surface', borderRadius: 12,
      display: 'flex', flexDirection: 'row',
      justifyContent: 'space-between', alignItems: 'center',
      padding: 0, paddingLeft: 16, paddingRight: 16,
      gap: 12, scroll: 'none'
    }
  }, []);

  mountAvatars();

  cycleStatusBtn = __A_Button({
    parent: root,
    title: 'CYCLE STATUS',
    style: {
      x: SAFE, y: 246, width: 194, height: 48,
      borderRadius: 10, background: 'surfaceAlt', scroll: 'none'
    },
    onPress: function () {
      statusIdx.set((statusIdx() + 1) % STATUSES.length);
      mountAvatars();
    }
  });

  rotateBtn = __A_Button({
    parent: root,
    title: 'ROTATE',
    style: {
      x: 206, y: 246, width: 194, height: 48,
      borderRadius: 10, background: 'surfaceAlt', scroll: 'none'
    },
    onPress: function () {
      rosterIdx.set((rosterIdx() + 1) % ROSTERS.length);
      mountAvatars();
    }
  });

  themeBtn = __A_Button({
    parent: root,
    title: 'TOGGLE THEME',
    style: {
      x: SAFE, y: 304, width: CONTENT_W, height: 48,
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
      updateStatusLine();
    }
  });

  var footer = __A_View({
    parent: root,
    style: {
      x: SAFE, y: 362, width: CONTENT_W, height: 38,
      background: 'surface', borderRadius: 10,
      padding: 0, paddingLeft: 12, paddingRight: 12, paddingTop: 9, paddingBottom: 9,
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

globalThis.avatarDemo = {
  themes: THEMES,
  statuses: STATUSES,
  rosters: ROSTERS,
  statusIdx: statusIdx,
  rosterIdx: rosterIdx,
  themeIdx: themeIdx,
  statusLine: statusLine,
  sizeRow: sizeRow,
  labelRow: labelRow,
  getAvatarIds: function () { return avatarIds.slice(); },
  cycleStatusBtn: cycleStatusBtn,
  rotateBtn: rotateBtn,
  themeBtn: themeBtn,
  footerText: footerText
};

lume.app.onBack(function () { return true; });
