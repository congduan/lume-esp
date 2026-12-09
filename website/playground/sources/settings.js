/* r230 adaptive: app authored on a 480 logical canvas; map to real screen.
 * At 480 this block is an exact no-op (all wrappers forward unchanged args).
 * Mechanism mirrors the r227 __A_* shim (13 round flagships + 16 others). */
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
  o.itemHeight = (typeof p.itemHeight === 'number' && p.itemHeight >= 48) ? Math.max(48, __A_SY(p.itemHeight)) : __A_SY(p.itemHeight);
  return List(o);
}

/** Settings app: WiFi (station / WPA2-PSK), Bluetooth (BLE peripheral) and
 *  general device settings (volume, battery, sleep, power off, storage).
 *
 *  NODE BUDGET: the firmware node table is LUME_MAX_NODES = 128 slots and the
 *  engine does NOT reject ids beyond it (creates are silently dropped on the
 *  LVGL side, leaving JS/UI diverged). r391 keeps the static tree at 122 nodes
 *  (2 cards menu/wifi/scan/bt, 3 cards general, 42 keyboard nodes) and its two
 *  virtualized Lists add <= ~20 visible rows worst case.
 *  The on-screen keyboard stays 4 compact rows; BACK navigation uses the
 *  global prelude gesture (swipe up) plus a 72px Back button per subpage.
 *
 *  r391 NATIVE-FIX: density/card pass, NOT a paradigm change. Canvas c.text is
 *  locked to 14px on device, so every line the user must read is a native
 *  Button/Text node at 20 or 28px; canvas is decoration only (volume bar).
 *  Each page is 2-3 grouped cards of 2-3 rows on a 72px pitch, all inside the
 *  [76, 404] safe square; subpages scroll vertically. WiFi connect/forget,
 *  BLE advertise/rename, volume, OTA, NTP, battery/storage, sleep and the three
 *  guarded shell.Dialog confirmations are all preserved.
 *
 *  Pages are built once and switched by toggling ATTR_VISIBLE with
 *  lume.setAttr(node, 5, 0|1) -- the pattern already used by
 *  examples/dashboard/app.js and examples/files/app.js. The on-screen
 *  keyboard is an absolute overlay on top; the runtime has no text-input
 *  widget, so SSID / password / BLE name are typed with key buttons.
 *
 *  Firmware behaviour honoured here (runtime/types/lume.d.ts):
 *  - WiFi: station only, WPA2-PSK only. lume.net.scan() (added this round)
 *    lists nearby APs SYNCHRONOUSLY -- it blocks the engine task for ~1.5-3 s,
 *    so the UI freezes during a scan (same tradeoff as the synchronous
 *    httpGet). Saved networks are remembered in NVS (lume.storage.kv
 *    'wifi.saved'); connect() is non-blocking and status() is polled:
 *    DISCONNECTED -> CONNECTING -> CONNECTED -> GOT_IP.
 *  - Bluetooth: lume.ble is a GATT PERIPHERAL only (Nordic-UART-shaped): the
 *    app advertises for a central; it cannot scan/pair/connect out to other
 *    devices. ble.status() WARNs on every call while NimBLE is down, so it is
 *    probed once (same as examples/device_monitor).
 *  - r132 OTA consumer: lume.ota.status() is a LOCAL snapshot (running /
 *    wifiReady / tokenReady / hmac / port / token). The 32-hex token appears
 *    only on the serial log and is NEVER rendered on screen. The "New token"
 *    button opens a shell.Dialog; its danger "Rotate" action generates the
 *    replacement with Math.random() -- the device has no crypto.getRandomValues,
 *    so the key is NOT cryptographically secure. The channel still has HMAC
 *    challenge-response and a LAN boundary. See docs/KNOWN-SIMPLIFICATIONS.md
 *    r132 (token generation) and r163 (Dialog confirmation).
 *
 *  On-device acceptance (advertising, association, real scan results,
 *  coexistence, sleep current) is deferred to the board bring-up round -- a
 *  green host run does NOT mean the radios work on hardware.
 */

import '../../runtime/shell.js';

var settingsTheme = { colors: {
  bg: '#000000',
  primary: '#09101A',
  surface: '#16202E',
  surfaceAlt: '#1F2C3D',
  accent: '#40D8B0',
  danger: '#FF6B79',
  text: '#F2F7FB',
  textDim: '#9EB3C6'
}, radius: 12, fontScale: 1 };
lume.theme.set(settingsTheme);

var SAFE = 76;
var kv = lume.storage.kv;

/* ---- persisted state ---------------------------------------------------- */

function loadSaved() {
  var raw = kv.get('wifi.saved');
  if (typeof raw !== 'string') return [];
  try {
    var list = JSON.parse(raw);
    return list instanceof Array ? list : [];
  } catch (e) {
    return [];
  }
}
function saveSaved(list) {
  kv.set('wifi.saved', JSON.stringify(list));
}
function upsertNet(ssid, pass) {
  var list = loadSaved();
  for (var i = 0; i < list.length; i++) {
    if (list[i].ssid === ssid) { list[i].pass = pass; saveSaved(list); return; }
  }
  list.push({ ssid: ssid, pass: pass });
  saveSaved(list);
}

/* ---- signals ------------------------------------------------------------- */

var NET_STATES = ['disconnected', 'connecting', 'associated', 'got ip'];
var BLE_STATES = ['idle', 'advertising', 'connected'];
var CHARGE_STATES = ['trickle', 'pre', 'CC', 'CV', 'done', 'idle'];

var page = signal(0);              /* 0 menu, 1 wifi, 2 bt, 3 general, 4 scan */
var wifiLine = signal('off');
var btLine = signal('off');
var btName = signal(function () {
  var n = kv.get('bt.name');
  return typeof n === 'string' && n ? n : 'Lume';
}());
var battLine = signal('--');
var battPct = signal(-1);
var clockText = signal('--:--');
var storeLine = signal('--');
var volume = signal(function () {
  var v = kv.get('set.volume');
  return typeof v === 'number' && v >= 0 && v <= 100 ? v : 50;
}());
var volNote = signal('');
var powerNote = signal('');       /* r164: ASCII note for guarded power-off failure */
var wifiBusy = signal('');         /* ssid while a connect attempt is running */
var timeSyncLine = signal('Time  OFFLINE');  /* r129: General-page NTP status */
var otaLine = signal('OTA  OFFLINE');        /* r132: General-page OTA status */
var otaNote = signal('');                    /* r132: transient setToken result */
var rebootNote = signal('');                 /* r143: transient reboot guard note */

var savedNets = signal(loadSaved());
var autoSsid = signal(function () {
  var s = kv.get('wifi.auto');
  return typeof s === 'string' ? s : '';
}());

function drawCapsule(c, x, y, w, h, fill, border) {
  var r = Math.floor(h / 2);
  if (border) {
    c.fillCircle(x + r, y + r, r, border);
    c.fillCircle(x + w - r, y + r, r, border);
    c.fillColor(border); c.fillRect(x + r, y, w - 2 * r, h);
    var ir = r - 1;
    c.fillCircle(x + r, y + r, ir, fill);
    c.fillCircle(x + w - r, y + r, ir, fill);
    c.fillColor(fill); c.fillRect(x + r, y + 1, w - 2 * r, h - 2);
  } else {
    c.fillCircle(x + r, y + r, r, fill);
    c.fillCircle(x + w - r, y + r, r, fill);
    c.fillColor(fill); c.fillRect(x + r, y, w - 2 * r, h);
  }
}

/* ---- page switching (ATTR_VISIBLE = 5, see header) ----------------------- */

var pageNodes = {};                /* name -> node id */
function showPage(name) {
  for (var k in pageNodes) lume.setAttr(pageNodes[k], 5, k === name ? 1 : 0);
}
function go(name) {
  page.set(name === 'menu' ? 0 : (name === 'wifi' ? 1 : (name === 'bt' ? 2 :
          name === 'general' ? 3 : 4)));
  showPage(name);
}

/* ---- keyboard overlay ----------------------------------------------------- */

var kbMode = signal('abc');        /* 'abc' or 'sym' */
var kbText = signal('');
var kbTitle = signal('');
var kbMax = 32;
var kbOnOk = null;
var kbOpen = false;

/* Each key is [abcChar, symChar, flexGrow?]. In 'sym' mode row 1 becomes the
 * digits 1..0 and row 2 the symbol band, so the #123 toggle visibly changes
 * every row; the toggle key itself swaps between '#123' and 'ABC'.
 * 4 compact rows x 36 keys: the whole keyboard must stay inside the 128-node
 * firmware budget (see header). */
var KB_ROWS = [
  [['q', '1'], ['w', '2'], ['e', '3'], ['r', '4'], ['t', '5'], ['y', '6'],
   ['u', '7'], ['i', '8'], ['o', '9'], ['p', '0']],
  [['a', '!'], ['s', '@'], ['d', '#'], ['f', '$'], ['g', '%'], ['h', '^'],
   ['j', '&'], ['k', '*'], ['l', '('], ['DEL', 'DEL', 4]],
  [['#123', 'ABC', 4], ['z', ')'], ['x', '['], ['c', ']'], ['v', '{'],
   ['b', '}'], ['n', ':'], ['m', "'"], ['.', '"']],
  [['-', '+'], ['_', '='], ['@', '<'], ['.', '>'], ['space', 'space', 5],
   ['OK', 'OK', 3], ['ESC', 'ESC', 3]]
];

function keyChar(k) { return kbMode() === 'abc' ? k[0] : k[1]; }

function kbShow(title, max, onOk) {
  kbTitle.set(title);
  kbMax = max;
  kbOnOk = onOk;
  kbText.set('');
  kbMode.set('abc');
  kbOpen = true;
  lume.setAttr(kbOverlay, 5, 1);
}
function kbHide() {
  kbOpen = false;
  kbOnOk = null;
  lume.setAttr(kbOverlay, 5, 0);
}
function kbKey(k) {
  var label = keyChar(k);
  if (label === 'DEL') { kbText.set(kbText().slice(0, -1)); return; }
  if (label === 'space') { kbText.set(kbText() + ' '); return; }
  if (label === 'ESC') { kbHide(); return; }
  if (label === 'OK') {
    var v = kbText();
    var cb = kbOnOk;
    kbHide();
    if (cb) cb(v);
    return;
  }
  if (label === '#123') { kbMode.set('sym'); return; }
  if (label === 'ABC') { kbMode.set('abc'); return; }
  if (kbText().length < kbMax) kbText.set(kbText() + label);
}

function kbRow(children) {
  return __A_View({ style: {
    width: '100%', height: 48, display: 'flex', flexDirection: 'row', gap: 4
  } }, children);
}
function kbKeyButton(k) {
  return __A_Button({
    title: function () { return keyChar(k) === 'space' ? 'space' : keyChar(k); },
    onPress: function () { kbKey(k); },
    style: {
      flexGrow: k[2] || 2, height: 48,
      background: function () {
        var label = keyChar(k);
        return (label === 'DEL' || label === 'ESC' || label === 'OK' ||
                label === 'space' || label === '#123' || label === 'ABC')
          ? '#1F2C3D' : 'surface';
      }
    }
  });
}

var kbDisplay = __A_Text({ text: function () {
  var title = kbTitle();
  var t = kbText();
  var shown = t;
  if (kbTitle().indexOf('Password') === 0) {
    shown = new Array(t.length + 1).join('*');
  }
  var room = 60 - title.length;
  if (shown.length > room) shown = '<' + shown.slice(shown.length - room + 1);
  return title + ': ' + (shown === '' ? '|' : shown);
}, style: { width: '100%', height: 24, textAlign: 'left', fontSize: 20 } });

var kbChildren = [kbDisplay];
for (var r = 0; r < KB_ROWS.length; r++) {
  kbChildren.push(kbRow(KB_ROWS[r].map(kbKeyButton)));
}
var kbOverlay = __A_View({ style: {
  position: 'absolute', x: 0, y: 70, width: 328, height: 252,
  background: '#0D1420', borderRadius: 12, borderWidth: 1, borderColor: '#2B3E54',
  display: 'flex', flexDirection: 'column', gap: 4, padding: 8
} }, kbChildren);
lume.setAttr(kbOverlay, 5, 0);     /* hidden until kbShow() */

/* ---- wifi ----------------------------------------------------------------- */

function netInit() {
  var r = lume.net.init();
  if (r < 0) { wifiLine.set('init err ' + r); return false; }
  return true;
}
function connectNet(net) {
  if (!netInit()) return;
  var r = lume.net.connect(net.ssid, net.pass);
  if (r < 0) {
    wifiLine.set('connect err ' + r);
    wifiBusy.set('');
    return;
  }
  wifiBusy.set(net.ssid);
  wifiLine.set('connecting ' + net.ssid + '...');
  kv.set('wifi.auto', net.ssid);
  autoSsid.set(net.ssid);
}
function disconnectNet() {
  lume.net.disconnect();
  wifiBusy.set('');
  kv.remove('wifi.auto');
  autoSsid.set('');
}
function addNetwork() {
  kbShow('Network name (SSID)', 32, function (ssid) {
    if (!ssid) return;
    kbShow('Password (8-63)', 63, function (pass) {
      if (pass.length < 8) { wifiLine.set('password too short (8+)'); return; }
      upsertNet(ssid, pass);
      savedNets.set(loadSaved());
      connectNet({ ssid: ssid, pass: pass });
    });
  });
}
function forgetNet(item) {
  var list = loadSaved();
  var next = [];
  for (var i = 0; i < list.length; i++) {
    if (list[i].ssid !== item.ssid) next.push(list[i]);
  }
  saveSaved(next);
  savedNets.set(next);
  if (autoSsid() === item.ssid) {
    kv.remove('wifi.auto');
    autoSsid.set('');
  }
}
function autoConnect() {
  var last = autoSsid();
  if (!last) return;
  var st = lume.net.status();
  if (typeof st === 'object' && st !== null && st.state >= 1) return;
  var list = savedNets();
  for (var i = 0; i < list.length; i++) {
    if (list[i].ssid === last) { connectNet(list[i]); return; }
  }
}

/* ---- wifi scan -----------------------------------------------------------
 * lume.net.scan() is SYNCHRONOUS: the engine task is blocked for ~1.5-3 s
 * (all-channel active scan), so the whole UI freezes while it runs and the
 * status text below may only repaint afterwards. That is the accepted
 * firmware tradeoff this round, shared with the synchronous httpGet. */
var scanResults = signal([]);

function scanNow() {
  if (!netInit()) return;
  wifiLine.set('scanning... UI frozen');
  var r = lume.net.scan();
  if (typeof r === 'number') {
    wifiLine.set('scan err ' + r);
    return;
  }
  scanResults.set(r);
  wifiLine.set(r.length + ' aps found');
}
function connectFromScan(item) {
  if (item.auth === 0) {
    wifiLine.set('open networks unsupported');
    return;
  }
  kbShow('Password (8-63)', 63, function (pass) {
    if (pass.length < 8) { wifiLine.set('password too short (8+)'); return; }
    upsertNet(item.ssid, pass);
    savedNets.set(loadSaved());
    connectNet({ ssid: item.ssid, pass: pass });
  });
}

/* ---- bluetooth ------------------------------------------------------------- */

var bleProbed = false;
var bleReady = false;
var blePoll = null;

function bleStart() {
  var r = lume.ble.start(btName());
  if (r < 0) { btLine.set('start err ' + r); return; }
  if (blePoll === null) {
    blePoll = lume.system.setInterval(pollBle, 300);
  }
}
function bleStop() {
  if (blePoll !== null) {
    lume.system.clearInterval(blePoll);
    blePoll = null;
  }
  lume.ble.stop();
  btLine.set('off');
}
function renameBle() {
  kbShow('BLE name', 24, function (name) {
    if (!name) return;
    kv.set('bt.name', name);
    btName.set(name);
    var st = bleReady ? lume.ble.status() : -3;
    if (typeof st === 'object' && st.state !== 0) bleStart();  /* re-advertise */
  });
}
function pollBle() {
  var st = lume.ble.status();
  if (typeof st === 'number') { btLine.set('status err ' + st); return; }
  btLine.set((BLE_STATES[st.state] || ('st ' + st.state)) +
    (st.connected ? ' mtu ' + st.mtu : '') +
    (st.pending > 0 ? ' rx ' + st.pending : ''));
}

/* ---- general ----------------------------------------------------------------- */

function applyVolume(v, persist) {
  v = v < 0 ? 0 : (v > 100 ? 100 : v);
  volume.set(v);
  if (persist) kv.set('set.volume', v);
  var audio = lume.audio;
  if (!audio || typeof audio.setVolume !== 'function') {
    volNote.set('audio n/a');
    return;
  }
  var r = audio.setVolume(v);
  volNote.set(r === 0 ? '' : 'audio err ' + r);
}
/* ---- r164: power off consumer (pure app layer) BEGIN -----------------------------
 * lume.pmic.powerOff() performs a REAL power off: on device it never returns.
 * r164 replaces the old 3 s arm/confirm gate with a shell.Dialog whose danger
 * "Power off" button is the ONLY path to the binding. The typeof guard lives
 * inside that callback, so Cancel / mask / card / a stub without Dialog can
 * never power the device down; a missing binding degrades to an ASCII note. */
function powerOff() {
  var shell = lume.ui && lume.ui.shell;
  if (!shell || typeof shell.Dialog !== 'function') {
    powerNote.set('power off n/a (no dialog)');
    return;
  }
  shell.Dialog({
    title: 'Power off',
    message: 'The device powers down immediately; unsaved state is lost.',
    buttons: [
      { label: 'Cancel', style: 'plain' },
      { label: 'Power off', style: 'danger', onPress: function () {
        if (!lume.pmic || typeof lume.pmic.powerOff !== 'function') {
          powerNote.set('power off n/a');        /* stub without the binding */
          return;
        }
        lume.pmic.powerOff();                    /* real power off; never returns */
      } }
    ]
  });
}
/* ---- r164: power off consumer END ---- */

/* ---- r129: time sync (r128 lume.system.time / setTimeNtp primitives) ----------
 * time() and Date.now() both read gettimeofday(), so a synced device shows
 * them agreeing at a large wall epoch while a cold boot reports a small
 * near-1970 value for both. The difference plus magnitude is an honest,
 * radio-free "synced?" heuristic (ASCII copy, r64 discipline). */
function timeSyncStatus() {
  var t = lume.system.time(), d = Date.now();
  if (typeof t !== 'number' || typeof d !== 'number') return 'Time  OFFLINE';
  if (Math.abs(t - d) > 5000) return 'Time  OFFLINE';
  return t > 1000000000000 ? 'Time  SYNCED' : 'Time  OFFLINE';
}
function syncTimeNow() {
  var sys = lume.system;
  if (!sys || typeof sys.setTimeNtp !== 'function') {
    timeSyncLine.set('Time  NO API');
    return;
  }
  var st = lume.net.status();
  if (typeof st !== 'object' || st === null || st.state !== lume.net.GOT_IP) {
    timeSyncLine.set('Time  NO WIFI');
    return;
  }
  var r = sys.setTimeNtp();            /* default server / default 10 s */
  if (r === 0) timeSyncLine.set('Time  SYNCED');
  else if (r === -2) timeSyncLine.set('Time  FAILED');
  else if (r === -3) timeSyncLine.set('Time  NO WIFI');
  else timeSyncLine.set('Time  ERR ' + r);
}

/* ---- r132: OTA status + token rotation BEGIN (pure app layer) ----------------
 * lume.ota.status() is a local snapshot; a number return is an error code, so
 * discriminate with typeof === 'object'. The token field is deliberately never
 * read here: the 32-hex key stays on the serial log, never on the display. */
function otaStatusText() {
  var st = lume.ota.status();
  if (!(typeof st === 'object') || st === null) return 'ota err ' + st;
  if (!st.running) return 'OTA  OFFLINE';
  if (!st.wifiReady) return 'OTA  NO WIFI';
  if (!st.tokenReady) return 'OTA  NO TOKEN';
  return 'OTA  :' + st.port + (st.hmac ? ' HMAC' : '');
}
function refreshOta() { otaLine.set(otaStatusText()); }

/* 32 lowercase hex chars. Math.random is NOT a CSPRNG; see header comment and
 * docs/KNOWN-SIMPLIFICATIONS.md r132 for the accepted tradeoff. */
function newOtaToken() {
  var digits = '0123456789abcdef';
  var out = '';
  for (var i = 0; i < 32; i++) out += digits.charAt(Math.floor(Math.random() * 16));
  return out;
}

function rotateOtaToken() {
  var shell = lume.ui && lume.ui.shell;
  if (!shell || typeof shell.Dialog !== 'function') {
    /* r163: a stub without Dialog must not silently execute a dangerous op. */
    otaNote.set('rotate n/a (no dialog)');
    return;
  }
  shell.Dialog({
    title: 'Rotate OTA token?',
    message: 'A new 32-hex token replaces the current one on this device.',
    buttons: [
      { label: 'Cancel', style: 'plain' },
      { label: 'Rotate', style: 'danger', onPress: function () {
        var r = lume.ota.setToken(newOtaToken());   /* token never rendered on screen */
        if (r !== 0) { otaNote.set('setToken err ' + r); return; }
        otaNote.set('');
        refreshOta();
      } }
    ]
  });
}
/* ---- r132: OTA status + token rotation END ---- */

/* ---- r143: reboot consumer (pure app layer) BEGIN -----------------------------
 * lume.system.reboot() is `never`: on device it kills the JS task via
 * esp_restart(), so state not already persisted is lost. r163 replaces the old
 * 3 s arm/confirm gate with a shell.Dialog modal whose danger "Reboot" button
 * performs the call. The playground browser stub may not expose the binding,
 * so the call is guarded with typeof and degrades to an ASCII note. */
function rebootNow() {
  var shell = lume.ui && lume.ui.shell;
  if (!shell || typeof shell.Dialog !== 'function') {
    rebootNote.set('reboot n/a (no dialog)');  /* stub without Dialog: never auto-reboot */
    return;
  }
  shell.Dialog({
    title: 'Reboot device?',
    message: 'Unsaved state is lost; the device restarts immediately.',
    buttons: [
      { label: 'Cancel', style: 'plain' },
      { label: 'Reboot', style: 'danger', onPress: function () {
        if (!lume.system || typeof lume.system.reboot !== 'function') {
          rebootNote.set('reboot n/a');        /* stub without the binding */
          return;
        }
        lume.system.reboot();                  /* never returns on device */
      } }
    ]
  });
}
/* ---- r143: reboot consumer END ---- */

/* ---- polling ------------------------------------------------------------------ */

function pad2(n) { return n < 10 ? '0' + n : String(n); }
function readClock() {
  try {
    var ms = lume.system.time();
    if (typeof ms === 'number' && isFinite(ms) && ms >= 1577836800000) {
      var d = new Date(ms);
      return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
    }
  } catch (e) {}
  var now = new Date();
  if (now.getFullYear() >= 2020) return pad2(now.getHours()) + ':' + pad2(now.getMinutes());
  return '--:--';
}

function pollWifi() {
  var st = lume.net.status();
  if (typeof st !== 'object' || st === null) {
    if (wifiBusy() === '') wifiLine.set('off');
    return;
  }
  if (st.state === 3) {
    wifiLine.set('ip ' + st.ip);
    wifiBusy.set('');
  } else if (st.state === 0 && wifiBusy() !== '') {
    wifiLine.set('failed ' + wifiBusy());
    wifiBusy.set('');
  } else if (wifiBusy() === '') {
    wifiLine.set(NET_STATES[st.state] || ('st ' + st.state));
  }
}
function pollOnce() {
  pollWifi();
  refreshOta();                              /* r132: listener state at 600 ms */
  clockText.set(readClock());

  if (!bleProbed) {
    bleProbed = true;
    var probe = lume.ble.status();
    bleReady = typeof probe === 'object' && probe !== null;
    if (!bleReady) btLine.set('off');
  } else if (bleReady && blePoll !== null) {
    pollBle();
  }

  var mv = lume.pmic.battVoltageMv();
  var pct = lume.pmic.battPercent();
  var charge = lume.pmic.chargingStatus();
  battPct.set(typeof pct === 'number' && pct >= 0 && pct <= 100 ? Math.round(pct) : -1);
  var batt = (pct >= 0 ? pct + '%' : '--') +
    (mv >= 0 ? ' ' + (mv / 1000).toFixed(2) + 'V' : '') +
    (charge >= 0 && charge <= 5 ? ' ' + CHARGE_STATES[charge] : '');
  battLine.set(batt);

  var mounted = lume.storage.Fs.mounted();
  var keys = kv.keys();
  storeLine.set((mounted === true ? 'fs ok' : 'fs --') +
    (typeof keys === 'object' && keys !== null ? ' ' + keys.length + ' kv' : ''));
}

var pollTimer = null;
function startPolling() {
  if (pollTimer !== null) return;
  pollOnce();
  pollTimer = lume.system.setInterval(pollOnce, 600);
}
function stopPolling() {
  if (pollTimer === null) return;
  lume.system.clearInterval(pollTimer);
  pollTimer = null;
}

/* ---- r391 grouped-card primitives ----------------------------------------
 * The device canvas text primitive accepts 14px only, so every line the user
 * must READ is a native Button/Text node at >=20px. A card is a View holding
 * 2-3 rows on a 72px pitch; canvas is reserved for decorative bars/glyphs. */
function backPill(dest) {
  return __A_Button({ title: 'Back', onPress: function () { go(dest); }, style: {
    position: 'absolute', x: 8, y: 4, width: 72, height: 72,
    background: '#16202E', borderColor: '#233245', borderWidth: 1,
    borderRadius: 12, color: '#9EB3C6', fontSize: 20
  } });
}
function groupCard(y, h, kids) {
  return __A_View({ style: {
    position: 'absolute', x: 4, y: y, width: 320, height: h,
    background: '#16202E', borderColor: '#233245', borderWidth: 1,
    borderRadius: 12, scroll: 'none'
  } }, kids);
}
function cardLabel(text) {
  return __A_Text({ text: text, style: {
    position: 'absolute', x: 12, y: 10, width: 296, height: 28,
    fontSize: 20, color: '#9EB3C6'
  } });
}
function rowAt(idx, title, onPress, accent) {
  return __A_Button({ title: title, onPress: onPress, style: {
    position: 'absolute', x: 8, y: 44 + idx * 78, width: 304, height: 72,
    background: accent ? '#14292E' : '#1F2C3D',
    borderColor: accent ? '#34A88B' : '#32455A', borderWidth: 1,
    borderRadius: 12, color: '#F2F7FB', fontSize: 20
  } });
}
function shortWifi() {
  var s = wifiLine();
  if (s === 'off' || s === 'disconnected') return 'OFF';
  if (s.indexOf('ip ') === 0 || s === 'associated' || s === 'got ip') return 'ONLINE';
  if (s.indexOf('connecting') === 0 || s.indexOf('scanning') === 0) return 'BUSY';
  return s.indexOf('err') >= 0 || s.indexOf('failed') === 0 ? 'ERROR' : 'ON';
}
function shortBt() {
  var s = btLine();
  if (s === 'off' || s === 'idle') return 'OFF';
  if (s.indexOf('connected') === 0) return 'CONN';
  if (s.indexOf('advertising') === 0) return 'ADV';
  return 'ON';
}

/* ---- page: menu (r391 grouped navigation cards) --------------------------- */

var dialBezel = __A_View({ style: {
  position: 'absolute', x: 14, y: 14, width: 452, height: 452,
  borderRadius: 226, background: '#09101A', borderWidth: 1, borderColor: '#1E2D3F',
  scroll: 'none'
} });

var menuPage = __A_View({ style: {
  position: 'absolute', x: 0, y: 0, width: 328, height: 328,
  background: '#09101A', scroll: 'vertical', scrollbar: 'auto'
} }, [
  __A_Text({ text: clockText, style: {
    position: 'absolute', x: 12, y: 8, width: 88, height: 32,
    fontSize: 20, color: '#9EB3C6'
  } }),
  __A_Text({ text: 'Settings', style: {
    position: 'absolute', x: 108, y: 4, width: 200, height: 40,
    fontSize: 28, color: 'text', textAlign: 'center'
  } }),
  groupCard(56, 200, [
    cardLabel('WIRELESS'),
    rowAt(0, function () { return 'Wi-Fi   ' + shortWifi(); }, function () { go('wifi'); }, true),
    rowAt(1, function () { return 'Bluetooth   ' + shortBt(); }, function () { go('bt'); }, true)
  ]),
  groupCard(268, 200, [
    cardLabel('SYSTEM'),
    rowAt(0, function () { return 'Volume   ' + volume() + '%'; }, function () { go('general'); }, false),
    rowAt(1, 'General   System', function () { go('general'); }, false)
  ]),
  groupCard(480, 200, [
    cardLabel('ABOUT'),
    rowAt(0, function () { return 'Battery   ' + (battPct() >= 0 ? battPct() + '%' : '--'); },
      function () { go('general'); }, false),
    rowAt(1, function () { return storeLine().indexOf('ok') >= 0 ? 'Storage   OK' : 'Storage   --'; },
      function () { go('general'); }, false)
  ])
]);
pageNodes.menu = menuPage;

/* ---- page: wifi ------------------------------------------------------------ */

/* Saved-network row: SSID/auto state is native 20px Button text (canvas text is
 * locked to 14px on device); Forget stays a separate >=72px thumb target. */
function netRow(item) {
  return __A_View({ style: {
    width: '100%', height: 72, background: '#16202E',
    display: 'flex', flexDirection: 'row', alignItems: 'center',
    gap: 8, paddingLeft: 8, paddingRight: 8, scroll: 'none'
  } }, [
    __A_Button({ title: function () {
      return (autoSsid() === item.ssid ? 'AUTO  ' : '') + item.ssid.slice(0, 14);
    }, onPress: function () { connectNet(item); }, style: {
      flexGrow: 1, height: 72, borderRadius: 12,
      background: function () { return autoSsid() === item.ssid ? '#14292E' : '#1F2C3D'; },
      borderColor: function () { return autoSsid() === item.ssid ? '#34A88B' : '#32455A'; },
      borderWidth: 1, color: '#F2F7FB', fontSize: 20
    } }),
    __A_Button({ title: 'Forget', onPress: function () { forgetNet(item); }, style: {
      width: 96, height: 72, borderRadius: 12, fontSize: 20,
      background: '#2A1720', borderColor: '#692C3B', borderWidth: 1, color: '#FF6B79'
    } })
  ]);
}

var wifiPage = __A_View({ style: {
  position: 'absolute', x: 0, y: 0, width: 328, height: 328,
  background: '#09101A', scroll: 'vertical', scrollbar: 'auto'
} }, [
  backPill('menu'),
  __A_Text({ text: function () { return 'Wi-Fi   ' + shortWifi(); }, style: {
    position: 'absolute', x: 88, y: 12, width: 228, height: 40,
    fontSize: 28, color: '#F2F7FB', textAlign: 'center'
  } }),
  groupCard(88, 278, [
    cardLabel('NETWORK'),
    rowAt(0, 'Scan networks', function () { go('scan'); }, true),
    rowAt(1, 'Add network', addNetwork, false),
    rowAt(2, 'Disconnect', disconnectNet, false)
  ]),
  groupCard(378, 368, [
    cardLabel('SAVED NETWORKS'),
    __A_List({ items: savedNets, itemHeight: 72, overscan: 1,
      renderItem: netRow,
      style: { position: 'absolute', x: 8, y: 44, width: 304, height: 272,
        background: '#09101A', scrollbar: 'auto' } }),
    __A_Text({ text: 'Tap a network to connect', style: {
      position: 'absolute', x: 12, y: 324, width: 296, height: 32,
      fontSize: 20, color: '#5C7794'
    } })
  ])
]);
pageNodes.wifi = wifiPage;

/* ---- page: wifi scan -------------------------------------------------------- */

function scanRow(item) {
  var tier = item.rssi >= -58 ? 3 : (item.rssi >= -72 ? 2 : 1);
  return __A_Button({ title: function () {
    var name = item.ssid === '' ? '(hidden)' : item.ssid.slice(0, 10);
    return name + '  ' + item.rssi + (item.auth === 0 ? '  OPEN' : '');
  }, onPress: function () { connectFromScan(item); }, style: {
    width: '100%', height: 72, borderRadius: 12,
    background: '#1F2C3D', borderColor: '#32455A', borderWidth: 1,
    color: tier === 1 ? '#FFD78E' : '#F2F7FB', fontSize: 20
  } });
}

var scanPage = __A_View({ style: {
  position: 'absolute', x: 0, y: 0, width: 328, height: 328,
  background: '#09101A', scroll: 'vertical', scrollbar: 'auto'
} }, [
  backPill('wifi'),
  __A_Text({ text: function () {
    return 'Wi-Fi Scan   ' + scanResults().length + ' AP';
  }, style: {
    position: 'absolute', x: 88, y: 12, width: 228, height: 40,
    fontSize: 28, color: '#F2F7FB', textAlign: 'center'
  } }),
  groupCard(88, 200, [
    cardLabel('ACTION'),
    rowAt(0, 'Rescan', scanNow, true),
    rowAt(1, 'Back to Wi-Fi', function () { go('wifi'); }, false)
  ]),
  groupCard(300, 368, [
    cardLabel('NEARBY'),
    __A_List({ items: scanResults, itemHeight: 72, overscan: 1,
      renderItem: scanRow,
      style: { position: 'absolute', x: 8, y: 44, width: 304, height: 272,
        background: '#09101A', scrollbar: 'auto' } }),
    __A_Text({ text: 'Tap an AP to connect', style: {
      position: 'absolute', x: 12, y: 324, width: 296, height: 32,
      fontSize: 20, color: '#5C7794'
    } })
  ])
]);
pageNodes.scan = scanPage;

/* ---- page: bluetooth -------------------------------------------------------- */

var btPage = __A_View({ style: {
  position: 'absolute', x: 0, y: 0, width: 328, height: 328,
  background: '#09101A', scroll: 'vertical', scrollbar: 'auto'
} }, [
  backPill('menu'),
  __A_Text({ text: function () { return 'Bluetooth   ' + shortBt(); }, style: {
    position: 'absolute', x: 88, y: 12, width: 228, height: 40,
    fontSize: 28, color: '#F2F7FB', textAlign: 'center'
  } }),
  groupCard(88, 200, [
    cardLabel('RADIO'),
    rowAt(0, 'Advertise', bleStart, true),
    rowAt(1, 'Stop', bleStop, false)
  ]),
  groupCard(300, 278, [
    cardLabel('IDENTITY'),
    rowAt(0, function () { return 'Rename   ' + btName().slice(0, 10); }, renameBle, false),
    __A_Text({ text: 'Nordic-UART GATT peripheral', style: {
      position: 'absolute', x: 12, y: 200, width: 296, height: 40,
      fontSize: 20, color: '#5C7794'
    } })
  ])
]);
pageNodes.bt = btPage;

/* ---- page: general ---------------------------------------------------------- */

/* Decorative progress bar only: the VOLUME caption and percentage are native
 * 20/28px Text nodes (the device canvas text primitive accepts 14px only). */
var volSliderCanvas = __A_Canvas({ width: 120, height: 24, style: { scroll: 'none' },
  onDraw: function (c) {
    var pct = Math.max(0, Math.min(100, volume()));
    c.fillColor('#1F2C3D'); c.fillRect(0, 0, 120, 24);
    drawCapsule(c, 2, 8, 116, 8, '#1F2C3D', '#32455A');
    var fw = Math.round(110 * pct / 100);
    if (fw > 4) drawCapsule(c, 3, 9, Math.max(8, fw), 6, '#40D8B0', null);
  } });

var generalPage = __A_View({ style: {
  position: 'absolute', x: 0, y: 0, width: 328, height: 328,
  background: '#09101A', scroll: 'vertical', scrollbar: 'auto'
} }, [
  backPill('menu'),
  __A_Text({ text: function () {
    return 'General   ' + (battPct() >= 0 ? battPct() + '%' : '--');
  }, style: {
    position: 'absolute', x: 88, y: 12, width: 228, height: 40,
    fontSize: 28, color: '#F2F7FB', textAlign: 'center'
  } }),
  groupCard(88, 200, [
    cardLabel('SOUND'),
    __A_Button({ title: '-', onPress: function () { applyVolume(volume() - 10, true); }, style: {
      position: 'absolute', x: 8, y: 44, width: 72, height: 72, borderRadius: 12,
      background: '#1F2C3D', borderColor: '#32455A', borderWidth: 1,
      color: '#F2F7FB', fontSize: 28
    } }),
    __A_Text({ text: function () { return 'Volume   ' + volume() + '%'; }, style: {
      position: 'absolute', x: 96, y: 54, width: 128, height: 40,
      fontSize: 20, color: volume() === 0 ? '#9EB3C6' : '#40D8B0'
    } }),
    volSliderCanvas,
    __A_Button({ title: '+', onPress: function () { applyVolume(volume() + 10, true); }, style: {
      position: 'absolute', x: 240, y: 44, width: 72, height: 72, borderRadius: 12,
      background: '#1F2C3D', borderColor: '#32455A', borderWidth: 1,
      color: '#F2F7FB', fontSize: 28
    } })
  ]),
  groupCard(300, 278, [
    cardLabel('SERVICE'),
    /* r132 OTA ROW BEGIN -- exactly 3 new nodes (View + Text + Button).
     * The Text shows status only; the full token never enters a render path.
     * Kept BEFORE the r129 NTP row so the 3-node NTP slice stays isolated. */
    __A_View({ style: {
      position: 'absolute', x: 8, y: 44, width: 304, height: 72,
      background: '#1F2C3D', borderColor: '#32455A', borderWidth: 1, borderRadius: 12,
      display: 'flex', flexDirection: 'row', justifyContent: 'space-between',
      alignItems: 'center', paddingLeft: 10, paddingRight: 8, gap: 6, scroll: 'none'
    } }, [
      __A_Text({ text: function () {
        return otaLine() + (otaNote() === '' ? '' : ' ' + otaNote());
      }, style: { fontSize: 20, color: function () {
        var s = otaLine();
        return s.indexOf(':') >= 0 ? '#40D8B0' : (s.indexOf('err') >= 0 ? '#FF6B79' : '#9EB3C6');
      } } }),
      __A_Button({ title: 'New token', onPress: rotateOtaToken, style: {
        width: 136, height: 72, borderRadius: 12, background: '#16202E',
        borderColor: '#32455A', borderWidth: 1, color: '#F2F7FB', fontSize: 20
      } })
    ]),
    /* r132 OTA ROW END */
    /* r129: NTP sync row -- exactly 3 new nodes (View + Text + Button). */
    __A_View({ style: {
      position: 'absolute', x: 8, y: 122, width: 304, height: 72,
      background: '#1F2C3D', borderColor: '#32455A', borderWidth: 1, borderRadius: 12,
      display: 'flex', flexDirection: 'row', justifyContent: 'space-between',
      alignItems: 'center', paddingLeft: 10, paddingRight: 8, gap: 6, scroll: 'none'
    } }, [
      __A_Text({ text: function () { return timeSyncLine(); }, style: { fontSize: 20, color: function () {
        var s = timeSyncLine();
        return s.indexOf('SYNCED') >= 0 ? '#40D8B0' : (s.indexOf('FAILED') >= 0 || s.indexOf('ERR') >= 0 ? '#FF6B79' : '#FFD78E');
      } } }),
      __A_Button({ title: 'Sync now', onPress: syncTimeNow, style: {
        width: 136, height: 72, borderRadius: 12, background: '#16202E',
        borderColor: '#32455A', borderWidth: 1, color: '#F2F7FB', fontSize: 20
      } })
    ]),
    /* r143 REBOOT ROW BEGIN -- exactly 3 new nodes (View + Text + Button).
     * The button opens a shell.Dialog; the Text is status only and the guarded
     * note is the sole feedback when a binding is absent. */
    __A_View({ style: {
      position: 'absolute', x: 8, y: 200, width: 304, height: 72,
      background: '#1F2C3D', borderColor: '#32455A', borderWidth: 1, borderRadius: 12,
      display: 'flex', flexDirection: 'row', justifyContent: 'space-between',
      alignItems: 'center', paddingLeft: 10, paddingRight: 8, gap: 6, scroll: 'none'
    } }, [
      __A_Text({ text: function () {
        return rebootNote() === '' ? 'Restart the device' : rebootNote();
      }, style: { fontSize: 20, color: '#9EB3C6' } }),
      __A_Button({ title: 'Reboot', onPress: rebootNow, style: {
        width: 136, height: 72, borderRadius: 12, background: '#2A2315',
        borderColor: '#745B2A', borderWidth: 1, color: '#FFD78E', fontSize: 20
      } })
    ])
    /* r143 REBOOT ROW END */
  ]),
  groupCard(590, 278, [
    cardLabel('DEVICE'),
    rowAt(0, 'Sleep now', function () { lume.power.sleepNow(); }, false),
    rowAt(1, function () {
      return powerNote() === '' ? 'Power off' : powerNote();
    }, powerOff, false),
    __A_Text({ text: function () {
      return 'Batt ' + battLine() + '  ' + storeLine() + (volNote() === '' ? '' : ' ' + volNote());
    }, style: {
      position: 'absolute', x: 12, y: 200, width: 296, height: 40,
      fontSize: 20, color: '#9EB3C6'
    } })
  ])
]);
pageNodes.general = generalPage;

/* ---- root + lifecycle ---------------------------------------------------------------------- */

__A_View({ style: {
  position: 'absolute', x: 0, y: 0, width: '100%', height: '100%', background: 'bg', scroll: 'none'
} }, [dialBezel]);

var root = __A_View({ style: {
  position: 'absolute', x: 0, y: 0, width: '100%', height: '100%',
  display: 'flex', flexDirection: 'column', padding: 76, gap: 0, scroll: 'none'
} }, [
  __A_View({ style: { width: 328, height: 328, padding: 0, gap: 0, scroll: 'none' } },
    [menuPage, wifiPage, btPage, generalPage, scanPage, kbOverlay])
]);

showPage('menu');
clockText.set(readClock());
var initBatt = lume.pmic.battPercent();
if (typeof initBatt === 'number' && initBatt >= 0 && initBatt <= 100) battPct.set(Math.round(initBatt));
var initMv = lume.pmic.battVoltageMv();
var initChg = lume.pmic.chargingStatus();
battLine.set((initBatt >= 0 ? Math.round(initBatt) + '%' : '--') +
  (initMv >= 0 ? ' ' + (initMv / 1000).toFixed(2) + 'V' : '') +
  (initChg >= 0 && initChg <= 5 ? ' ' + CHARGE_STATES[initChg] : ''));
var initFs = lume.storage && lume.storage.Fs && typeof lume.storage.Fs.mounted === 'function' ? lume.storage.Fs.mounted() : false;
var initKeys = kv && typeof kv.keys === 'function' ? kv.keys() : null;
storeLine.set((initFs === true ? 'fs ok' : 'fs --') +
  (typeof initKeys === 'object' && initKeys !== null ? ' ' + initKeys.length + ' kv' : ''));
timeSyncLine.set(timeSyncStatus());

lume.app.onStart(function () {
  startPolling();
  applyVolume(volume(), false);   /* restore persisted volume */
  autoConnect();
  timeSyncLine.set(timeSyncStatus());
  refreshOta();
});
lume.app.onPause(function () {
  stopPolling();
  if (blePoll !== null) { lume.system.clearInterval(blePoll); blePoll = null; }
});
lume.app.onResume(function () {
  startPolling();
  timeSyncLine.set(timeSyncStatus());
  refreshOta();
});
lume.app.onBack(function () {
  if (kbOpen) { kbHide(); return true; }
  if (page() === 4) { go('wifi'); return true; }   /* scan -> wifi page */
  if (page() !== 0) { go('menu'); return true; }
  return false;                   /* default: back out to the home launcher */
});
