import '../../runtime/shell.js';

/* r230 adaptive shim copied from examples/frame_budget/app.js:1-35.
 * Authored on a 480 logical canvas; maps cleanly to 466x466 round screens
 * and is an exact no-op at 480x480. */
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

/** Prefs Demo (r343): typed NVS preferences via lume.storage.prefs.
 *  CYCLE writes three typed values (string tier, incrementing number, toggled
 *  boolean) and immediately reads them back on the same tick. RESET removes
 *  all three keys so the UI falls back to (default). All copy is ASCII (r64). */

var SAFE = 36;
var CONTENT_W = 328;
var STR_TIERS = ['alpha', 'beta', 'gamma'];
var K_STR = 'demo_str';
var K_NUM = 'demo_num';
var K_BOOL = 'demo_bool';

if (!lume.theme || !lume.theme.get || !Object.keys(lume.theme.get().colors).length) {
  lume.theme.set({
    colors: {
      bg: '#07111D', primary: '#07111D', surface: '#132435',
      surfaceAlt: '#1C3449', text: '#F2F7FB', textDim: '#9EB3C6',
      accent: '#40D8B0', danger: '#FF6B79', success: '#40D8B0'
    },
    radius: 12, fontScale: 1
  });
}

var hasPrefs = !!(lume.storage && lume.storage.prefs &&
  typeof lume.storage.prefs.getString === 'function');

var strSig = signal('(default)');
var numSig = signal('(default)');
var boolSig = signal('(default)');
var rcSig = signal(hasPrefs ? 'rc 0' : 'rc -3');

function readBack() {
  if (!hasPrefs) {
    strSig.set('(default)');
    numSig.set('(default)');
    boolSig.set('(default)');
    return;
  }
  var P = lume.storage.prefs;
  var ks = P.keys('demo_');
  strSig.set(ks.indexOf(K_STR) >= 0 ? P.getString(K_STR, '(default)') : '(default)');
  numSig.set(ks.indexOf(K_NUM) >= 0 ? String(P.getNumber(K_NUM, 0)) : '(default)');
  boolSig.set(ks.indexOf(K_BOOL) >= 0 ? String(P.getBool(K_BOOL, false)) : '(default)');
}

function cyclePrefs() {
  if (!hasPrefs) {
    rcSig.set('rc -3');
    return;
  }
  var P = lume.storage.prefs;
  var ks = P.keys('demo_');
  var curStr = ks.indexOf(K_STR) >= 0 ? P.getString(K_STR, '') : '';
  var idx = STR_TIERS.indexOf(curStr);
  var nextStr = STR_TIERS[(idx + 1) % STR_TIERS.length];
  var nextNum = (ks.indexOf(K_NUM) >= 0 ? P.getNumber(K_NUM, 0) : 0) + 1;
  var nextBool = ks.indexOf(K_BOOL) >= 0 ? !P.getBool(K_BOOL, false) : true;

  var r1 = P.setString(K_STR, nextStr);
  var r2 = P.setNumber(K_NUM, nextNum);
  var r3 = P.setBool(K_BOOL, nextBool);
  var rc = r1 !== 0 ? r1 : (r2 !== 0 ? r2 : r3);
  rcSig.set('rc ' + rc);
  readBack();
}

function resetPrefs() {
  if (!hasPrefs) {
    rcSig.set('rc -3');
    return;
  }
  var P = lume.storage.prefs;
  var r1 = P.remove(K_STR);
  var r2 = P.remove(K_NUM);
  var r3 = P.remove(K_BOOL);
  var rc = r1 !== 0 ? r1 : (r2 !== 0 ? r2 : r3);
  rcSig.set('rc ' + rc);
  readBack();
}

readBack();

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
  text: 'PREFS DEMO',
  style: { x: SAFE, y: 8, width: CONTENT_W, height: 28,
    fontSize: 20, color: 'accent', scroll: 'none' }
});

if (!hasPrefs) {
  __A_Text({
    parent: root,
    text: 'prefs n/a',
    style: { x: SAFE, y: 42, width: CONTENT_W, height: 24,
      fontSize: 15, color: 'danger', scroll: 'none' }
  });
}

var card = __A_View({
  parent: root,
  style: { x: SAFE, y: 76, width: CONTENT_W, height: 156,
    background: 'surface', borderRadius: 12, padding: 16, gap: 12,
    display: 'flex', flexDirection: 'column', scroll: 'none' }
});

__A_Text({
  parent: card,
  text: function () { return 'STR ' + strSig(); },
  style: { width: CONTENT_W - 32, height: 28,
    fontSize: 16, color: 'text', scroll: 'none' }
});

__A_Text({
  parent: card,
  text: function () { return 'NUM ' + numSig(); },
  style: { width: CONTENT_W - 32, height: 28,
    fontSize: 16, color: 'text', scroll: 'none' }
});

__A_Text({
  parent: card,
  text: function () { return 'BOOL ' + boolSig(); },
  style: { width: CONTENT_W - 32, height: 28,
    fontSize: 16, color: 'text', scroll: 'none' }
});

var cycleBtn = __A_Button({
  parent: root,
  title: 'CYCLE',
  style: { x: SAFE, y: 256, width: 156, height: 52,
    borderRadius: 12, background: 'accent' },
  onPress: cyclePrefs
});

var resetBtn = __A_Button({
  parent: root,
  title: 'RESET',
  style: { x: SAFE + 172, y: 256, width: 156, height: 52,
    borderRadius: 12, background: 'surfaceAlt' },
  onPress: resetPrefs
});

__A_Text({
  parent: root,
  text: rcSig,
  style: { x: SAFE, y: 332, width: CONTENT_W, height: 28,
    fontSize: 15, color: 'textDim', scroll: 'none' }
});

globalThis.prefsDemo = {
  available: hasPrefs,
  str: strSig,
  num: numSig,
  bool: boolSig,
  rc: rcSig,
  cycleBtn: cycleBtn,
  resetBtn: resetBtn
};

lume.app.onBack(function () { return true; });
