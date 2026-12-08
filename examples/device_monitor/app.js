/** Device monitor: PMIC rails + charger, die temperature, IMU, WiFi/BLE and
 * storage, read from the lume.* hardware APIs.
 *
 * LAYOUT: relative (flex), not absolute pixels. The root is a 100%x100% flex
 * column with `padding: 40` (the round-corner AMOLED safe inset) and
 * `justifyContent: 'space-between'`, so the four edges are produced by the
 * layout engine instead of hand-computed x/y. Rows that hold several items
 * (the two gauges, the three small cards) are nested flex rows with
 * `gap`. Children of a flex parent must NOT set x/y -- LVGL's layout takes
 * over and silently ignores them.
 *
 * Canvas draws into a fixed-size buffer (196x140) because a canvas has an
 * intrinsic pixel size; everything else is sized by the layout. */
/* r240 adaptive: app authored on a 480 logical canvas; map to the real screen.
 * At 480 this block is an exact no-op (all wrappers forward unchanged args).
 * Mechanism mirrors the corrected r230 __A_* shim (only p.style is scaled). */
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

var monitorTheme={colors:{bg:'#07111D',primary:'#07111D',surface:'#132435',surfaceAlt:'#1C3449',text:'#F2F7FB',textDim:'#9EB3C6',accent:'#40D8B0',danger:'#FF6B79',success:'#40D8B0'},radius:12,spacing:12,fontScale:1};
lume.theme.set(monitorTheme);

/* AXP2101 STATUS2[2:0] charger state, NET/BLE state names (runtime/types/lume.d.ts). */
var CHARGE_STATES = ['trickle', 'pre-charge', 'CC', 'CV', 'done', 'idle'];
var NET_STATES = ['idle', 'joining', 'linked', 'got ip'];
var BLE_STATES = ['idle', 'adv', 'linked'];

var SAFE = 40;
var WIDE = 480 - SAFE * 2;
var GAUGE_W = 196;
var GAUGE_H = 140;
var SMALL_W = 128;
var ROW_H = 38;
/* r376 round layout: derive round safe insets via shell.safeInsets('round', size)
 * (with identical inscribed-square fallback when shell is not loaded). At 466
 * round, insets=(68,69,69,68) side=329; header, 4x(143x101) cards, and 2-line
 * footer all stay strictly inside the visible circle without text overflow.
 * 480 square values are untouched. */
var IS_ROUND = (typeof __lumeScreen === 'object' && __lumeScreen && __lumeScreen.shape === 'round') ||
  (SW === 466 && SH === 466);
function roundSafeInsets(size) {
  if (typeof lume === 'object' && lume && lume.ui && lume.ui.shell &&
      typeof lume.ui.shell.safeInsets === 'function') {
    return lume.ui.shell.safeInsets('round', size);
  }
  var side = Math.floor(size / Math.SQRT2);
  var near = Math.floor((size - side) / 2);
  var far = size - side - near;
  return { top: near, right: far, bottom: far, left: near };
}
var R_INSETS = IS_ROUND ? roundSafeInsets(Math.min(SW, SH)) : { top: 0, right: 0, bottom: 0, left: 0 };
var PAD_X = IS_ROUND ? Math.round((R_INSETS.left + 12) / __A_KX) : 24;
var PAD_Y = IS_ROUND ? Math.round((R_INSETS.top + 2) / __A_KY) : 24;
var GAP_Y = IS_ROUND ? 12 : 24;
var ROW_GAP = IS_ROUND ? 16 : 24;
var HEAD_H = IS_ROUND ? 28 : 40;
var HEAD_FONT = IS_ROUND ? 20 : 24;
var CARD_W = IS_ROUND ? 147 : 204;
var CARD_H = IS_ROUND ? 104 : 127;
var CARD_PAD = IS_ROUND ? 8 : 16;
var CARD_GAP = IS_ROUND ? 2 : 8;
var FOOT_H = IS_ROUND ? 58 : 56;
var FOOT_PAD = IS_ROUND ? 6 : 12;

function fixed(value, digits) {
  if (typeof value !== 'number' || !isFinite(value) || value < 0) return '--';
  return value.toFixed(digits);
}
function clamp(value, low, high) {
  return value < low ? low : (value > high ? high : value);
}

var battPct = signal(0);
var battVolts = signal('--');
var powerLine = signal('reading...');
var accelLine = signal('reading...');
var gyroLine = signal('reading...');
var netLine = signal('reading...');
var tempLine = signal('reading...');
var storeLine = signal('reading...');
var bleLine = signal('reading...');
var pitchSig = signal(0);
var rollSig = signal(0);
var tiltLine = signal('p 0  r 0');

var timer = null;
var bleProbed = false;
var bleReady = false;

/* --- gauges (fixed-pixel canvases; the row that holds them is flex) ------ */

function gaugeFrame(ctx, w, h) {
  ctx.clear();
  ctx.fillColor(monitorTheme.colors.surface);
  ctx.fillRect(0, 0, w, h);
  ctx.line(0, 0, w - 1, 0, monitorTheme.colors.surfaceAlt, 1);
  ctx.line(w - 1, 0, w - 1, h - 1, monitorTheme.colors.surfaceAlt, 1);
  ctx.line(w - 1, h - 1, 0, h - 1, monitorTheme.colors.surfaceAlt, 1);
  ctx.line(0, h - 1, 0, 0, monitorTheme.colors.surfaceAlt, 1);
}

var battGauge = __A_Canvas({ width: GAUGE_W, height: GAUGE_H, onDraw: function (ctx) {
  var pct = clamp(battPct(), 0, 100);
  gaugeFrame(ctx, GAUGE_W, GAUGE_H);
  var lit = Math.round(12 * pct / 100);
  var i, rad, px, py;
  ctx.fillColor(monitorTheme.colors.surfaceAlt);
  for (i = lit; i < 12; i++) {
    rad = (135 + 270 * i / 11) * Math.PI / 180;
    px = Math.round(98 + 52 * Math.cos(rad));
    py = Math.round(70 + 52 * Math.sin(rad));
    ctx.fillRect(px - 4, py - 4, 9, 9);
  }
  ctx.fillColor(pct >= 60 ? monitorTheme.colors.success : pct >= 25 ? monitorTheme.colors.accent : monitorTheme.colors.danger);
  for (i = 0; i < lit; i++) {
    rad = (135 + 270 * i / 11) * Math.PI / 180;
    px = Math.round(98 + 52 * Math.cos(rad));
    py = Math.round(70 + 52 * Math.sin(rad));
    ctx.fillRect(px - 4, py - 4, 9, 9);
  }
  ctx.text(84, 56, Math.round(pct) + '%', monitorTheme.colors.text, 14);
  ctx.text(76, 80, battVolts(), monitorTheme.colors.textDim, 14);
} });

var tiltGauge = __A_Canvas({ width: GAUGE_W, height: GAUGE_H, onDraw: function (ctx) {
  gaugeFrame(ctx, GAUGE_W, GAUGE_H);
  ctx.fillColor(monitorTheme.colors.surfaceAlt);
  for (var i = 0; i < 8; i++) {
    var rad = (i * 45) * Math.PI / 180;
    ctx.fillRect(Math.round(98 + 48 * Math.cos(rad)) - 2,
      Math.round(66 + 48 * Math.sin(rad)) - 2, 5, 5);
  }
  ctx.line(60, 66, 136, 66, monitorTheme.colors.surfaceAlt, 1);
  ctx.line(98, 28, 98, 104, monitorTheme.colors.surfaceAlt, 1);
  var bx = Math.round(98 + clamp(rollSig() * 1.1, -40, 40));
  var by = Math.round(66 + clamp(pitchSig() * 1.1, -40, 40));
  ctx.circle(bx, by, 8, monitorTheme.colors.accent);
  ctx.circle(bx, by, 3, monitorTheme.colors.bg);
  ctx.text(66, 118, tiltLine(), monitorTheme.colors.textDim, 14);
} });

/* --- building blocks ---------------------------------------------------- */

/* A plain data row: label left, value right, both pushed apart by the layout. */
function card(width, label, value) {
  return __A_View({ style: {
    width: width, height: ROW_H,
    background: 'surface', borderColor: monitorTheme.colors.surfaceAlt, borderWidth: 1, borderRadius: 10,
    display: 'flex', flexDirection: 'row', justifyContent: 'space-between',
    alignItems: 'center', padding: 6, scroll: 'none'
  }, onPress: function () { refresh(); } }, [
    __A_Text({ text: label, style: {} }),
    __A_Text({ text: value, style: {} })
  ]);
}

function row(children, height, justify) {
  return __A_View({ style: {
    width: '100%', height: height,
    display: 'flex', flexDirection: 'row', gap: ROW_GAP,
    justifyContent: justify || (IS_ROUND ? 'space-between' : 'start')
  } }, children);
}

/* --- data --------------------------------------------------------------- */

function refresh() {
  var mv = lume.pmic.battVoltageMv();
  var pct = lume.pmic.battPercent();
  var vbus = lume.pmic.vbusVoltageMv();
  var usb = lume.pmic.usbConnected();
  var charge = lume.pmic.chargingStatus();

  battPct.set(pct < 0 ? 0 : (pct > 100 ? 100 : pct));
  battVolts.set(fixed(mv, 0) === '--' ? '--' : (mv / 1000).toFixed(2) + ' V');

  var vbusText = usb === 1 ? 'USB ' + (vbus < 0 ? '--' : (vbus / 1000).toFixed(2) + ' V') : 'no VBUS';
  powerLine.set(vbusText + '  ' + (charge < 0 ? '--' : (CHARGE_STATES[charge] || ('state ' + charge))));

  var raw = lume.pmic.dieTempRaw();
  tempLine.set(raw < 0 ? '--' : (22 + (7274 - raw) / 20).toFixed(1) + ' C');

  var sample = lume.imu.read();
  if (sample) {
    accelLine.set(sample.ax.toFixed(2) + '  ' + sample.ay.toFixed(2) + '  ' + sample.az.toFixed(2));
    gyroLine.set(sample.gx.toFixed(1) + '  ' + sample.gy.toFixed(1) + '  ' + sample.gz.toFixed(1));
    var pitch = Math.atan2(sample.ay, Math.sqrt(sample.ax * sample.ax + sample.az * sample.az)) * 180 / Math.PI;
    var roll = Math.atan2(-sample.ax, sample.az) * 180 / Math.PI;
    pitchSig.set(pitch);
    rollSig.set(roll);
    tiltLine.set('p ' + pitch.toFixed(0) + '  r ' + roll.toFixed(0));
  } else {
    accelLine.set('IMU unavailable');
    gyroLine.set('--');
    pitchSig.set(0);
    rollSig.set(0);
    tiltLine.set('p --  r --');
  }

  var net = lume.net.status();
  if (typeof net === 'object' && net !== null) {
    netLine.set((NET_STATES[net.state] || ('state ' + net.state)) + '  ' +
      (net.ip === null || net.ip === undefined ? '--' : String(net.ip)));
  } else {
    netLine.set('off  --');
  }

  /* lume.ble.status() logs a WARN on every call while NimBLE is down: probe once. */
  if (!bleProbed) {
    bleProbed = true;
    var probe = lume.ble.status();
    bleReady = typeof probe === 'object' && probe !== null;
    bleLine.set(bleReady
      ? ((BLE_STATES[probe.state] || ('state ' + probe.state)) + (probe.connected ? '  mtu ' + probe.mtu : ''))
      : 'off');
  } else if (bleReady) {
    var ble = lume.ble.status();
    if (typeof ble === 'object' && ble !== null) {
      bleLine.set((BLE_STATES[ble.state] || ('state ' + ble.state)) +
        (ble.connected ? '  mtu ' + ble.mtu : ''));
    }
  }

  var mounted = lume.storage.Fs.mounted();
  var keys = lume.storage.kv.keys();
  storeLine.set((mounted === true ? 'fs ok' : 'fs --') +
    (typeof keys === 'object' && keys !== null ? '  ' + keys.length + ' kv' : ''));
}

function startPolling() {
  if (timer !== null) return;
  refresh();
  timer = lume.system.setInterval(refresh, 500);
}
function stopPolling() {
  if (timer === null) return;
  lume.system.clearInterval(timer);
  timer = null;
}

lume.app.onStart(startPolling);
lume.app.onPause(stopPolling);
lume.app.onResume(startPolling);

/* Four metric cards leave room for a readable status footer. */
lume.setAttr(battGauge,5,0);lume.setAttr(tiltGauge,5,0);
function monitorMetric(label,value,large){return __A_View({style:{width:CARD_W,height:CARD_H,background:'surface',borderRadius:12,padding:CARD_PAD,
  display:'flex',flexDirection:'column',justifyContent:'space-between',gap:CARD_GAP},onPress:refresh},[
  __A_Text({text:label,style:{fontSize:12,color:'textDim',paddingTop:label==='ACCEL / m/s2'?2:0}}),
  __A_Text({text:value,style:{fontSize:large?24:16,color:'text',longMode:'dots'}}),
  __A_Text({text:'LIVE SENSOR',style:{fontSize:12,color:'textDim'}})
]);}
var screenRoot=__A_View({style:{width:'100%',height:'100%',background:'bg',scroll:'none',display:'flex',flexDirection:'column',padding:PAD_Y,paddingLeft:PAD_X,paddingRight:PAD_X,paddingTop:PAD_Y,paddingBottom:PAD_Y,gap:GAP_Y},onPress:refresh},[
  __A_View({style:{width:'100%',height:HEAD_H,display:'flex',flexDirection:'row',justifyContent:'space-between',alignItems:'center',padding:0}},[
    __A_Text({text:'Device',style:{fontSize:HEAD_FONT,color:'text'}}),__A_Text({text:'LIVE / 2 Hz',style:{fontSize:12,color:'textDim'}})
  ]),
  row([monitorMetric('BATTERY',function(){return Math.round(battPct())+'%';},true),monitorMetric('TEMPERATURE',function(){return tempLine();},true)],IS_ROUND?CARD_H:CARD_H+4),
  row([monitorMetric('POWER',function(){return powerLine();},false),monitorMetric('ACCEL / m/s2',function(){return accelLine();},false)],IS_ROUND?CARD_H:CARD_H+4),
  __A_View({style:{width:'100%',height:FOOT_H,background:'surfaceAlt',borderRadius:12,padding:FOOT_PAD,display:'flex',flexDirection:'column',justifyContent:'center',gap:2,scroll:'none'}},[
    __A_Text({text:function(){return 'WiFi '+netLine()+' / BLE '+bleLine();},style:{width:'100%',fontSize:12,color:'textDim',longMode:'dots'}}),
    __A_Text({text:function(){return 'Storage '+storeLine()+' / gyro '+gyroLine();},style:{width:'100%',fontSize:12,color:'textDim',longMode:'dots'}})
  ])
]);
lume.gesture.on(screenRoot,'swipe',function(e){});
