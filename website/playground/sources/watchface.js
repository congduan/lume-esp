
/* r227 adaptive: app authored on a 480 logical canvas; map to real screen.
 * At 480 this block is an exact no-op (all wrappers forward unchanged args). */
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
  if (c.__r227Ctx) return c.__r227Ctx;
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
  w.text = function (x, y, str, col, sz) { return c.text(__A_SX(x), __A_SY(y), str, col, sz); };
  c.__r227Ctx = w;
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
function __A_View(p, kids) { return View(__A_style(p), kids); }
function __A_Text(p, kids) { return Text(__A_style(p), kids); }
function __A_Button(p, kids) { return Button(__A_style(p), kids); }
function __A_Image(p, kids) { return Image(__A_style(p), kids); }
/* r231: corner labels live inside the native 466 round screen. Use raw Text
 * with explicit __A_SX/__A_SY once -- routing these through __A_Text would
 * scale a second time inside __A_style. Coordinates are 480-logical. */
function __A_cornerLabel(parent, text, x, y, width) {
  return Text({ parent: parent, text: text,
    style: { position: 'absolute', x: __A_SX(x), y: __A_SY(y),
      width: __A_SX(width), height: __A_SY(24), fontSize: 14, color: 'textDim' } });
}

/* Five swipeable watch faces. Time is the device's Date clock. */
var WATCHFACE_START_PAGE = 0; /* 0 digital, 1 analog, 2 info rings, 3 goals, 4 modular */
var faceTheme = { colors: { primary: '#08121C', bg: '#08121C', surface: '#132435', surfaceAlt: '#1C3449', text: '#F4F8FA', textDim: '#92AAB6', accent: '#40D8B0', danger: '#FF7081', success: '#40D8B0' }, radius: 12, spacing: 12 };
lume.theme.set(faceTheme);
var faceNow = signal(new Date()), facePage = WATCHFACE_START_PAGE;
var faceSteps = signal(0), faceTimer = null;
var faceBatt = signal(78), faceBattLive = signal(false);
var modularWeather = signal('--°');
var modularSteps = signal(0), modularWeatherTimer = null;
var goalProgress = signal([24, 18, 35]); /* demo percentages; 1 Hz animation */
var goalSteps = 0, goalExerciseSeconds = 0, goalStandSlots = 0, goalLastStandMinute = -1;
var goalMotion = false, goalArmed = true, goalLastStep = 0, goalSampleTimer = null, goalBase = null;
var goalValues = signal([120, 9, 4]);
var goalColors = ['#FF5C70', '#81E46A', '#5ADDE7'];
var goalTracks = ['#48202C', '#25442D', '#1B4048'];
function goalClamp(n) { return Math.max(0, Math.min(100, isFinite(n) ? n : 0)); }
var FACE_DAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
function faceTwo(n) { return ('0' + n).slice(-2); }
function faceTime() { var d = faceNow(); return faceTwo(d.getHours()) + ':' + faceTwo(d.getMinutes()); }
function faceDate() { var d = faceNow(); return (d.getMonth() + 1) + '月' + d.getDate() + '日  ' + FACE_DAYS[d.getDay()]; }
function facePoint(r, deg) { var a = (deg - 90) * Math.PI / 180; return [Math.round(150 + Math.cos(a) * r), Math.round(150 + Math.sin(a) * r)]; }
/* Sample points for a polyline arc. Static pictures upload the points once as
 * a retained path (r49 #6); dynamic progress arcs still rebuild their points
 * per frame via faceArc(). */
function faceArcPoints(from, to, r) {
  var points = []; for (var d = from; d <= to; d += 3) points.push(facePoint(r, d));
  points.push(facePoint(r, to)); return points;
}
function faceArc(c, from, to, r, color, width) { c.polyline(faceArcPoints(from, to, r), color, width); }
function analogDraw(c) {
  var d = faceNow(), h = d.getHours() % 12, m = d.getMinutes(), s = d.getSeconds();
  c.fillColor('#08121C'); c.fillRect(0, 0, 300, 300);
  c.circle(150, 150, 144, '#1C3449'); c.circle(150, 150, 140, '#08121C');
  /* r49 #6: the 60 tick marks are static geometry, uploaded once as two
   * retained paths (minor / major differ in colour and width) and replayed
   * from C, instead of sampling 60 facePoint()/line() pairs in JS each frame. */
  if (!c.minorTicks) {
    var minor = [], major = [];
    for (var i = 0; i < 60; i++) {
      var a = i * 6, p = facePoint(i % 5 ? 126 : 116, a), q = facePoint(133, a);
      (i % 5 ? minor : major).push([p[0], p[1], q[0], q[1]]);
    }
    c.minorTicks = c.retainSegments(minor, '#667F8B', 1);
    c.majorTicks = c.retainSegments(major, '#E9F5F8', 2);
  }
  c.drawPath(c.minorTicks);
  c.drawPath(c.majorTicks);
  var hp = facePoint(71, (h + m / 60) * 30), mp = facePoint(104, (m + s / 60) * 6), sp = facePoint(116, s * 6);
  c.line(150, 150, hp[0], hp[1], '#F4F8FA', 5);
  c.line(150, 150, mp[0], mp[1], '#F4F8FA', 3);
  c.line(150, 150, sp[0], sp[1], '#FF7081', 2); c.circle(150, 150, 6, '#40D8B0');
}
function ringDraw(c) {
  var d = faceNow(), b = faceBatt(), steps = faceSteps();
  c.fillColor('#08121C'); c.fillRect(0, 0, 300, 300);
  /* r49 #6: the three full background rings are static (~121 segments each,
   * ~360 total); upload them once and replay from C. Retained paths replay the
   * same canvas_line() raster as polyline(), so the picture is unchanged. The
   * three progress arcs depend on battery/steps/seconds and stay per-frame. */
  if (!c.bgRings) {
    c.bgRings = [
      c.retainPath(faceArcPoints(0, 360, 136), '#1C3449', 8),
      c.retainPath(faceArcPoints(0, 360, 111), '#1C3449', 8),
      c.retainPath(faceArcPoints(0, 360, 86), '#1C3449', 8)
    ];
  }
  for (var i = 0; i < c.bgRings.length; i++) c.drawPath(c.bgRings[i]);
  faceArc(c, 0, 360 * b / 100, 136, '#40D8B0', 8);
  faceArc(c, 0, 360 * Math.min(1, steps / 6000), 111, '#F9C66A', 8);
  faceArc(c, 0, d.getSeconds() * 6, 86, '#FF7081', 8);
}
function goalDraw(c) {
  var progress = goalProgress(), radii = [100, 81, 62], width = 16;
  c.fillColor('#08121C'); c.fillRect(0, 0, 220, 220);
  for (var i = 0; i < 3; i++) {
    c.arc(110, 110, radii[i], 270, 630, width, goalTracks[i]);
    /* Native AA op; no JS point sampling. A zero goal has track only. */
    if (progress[i] > 0) c.arc(110, 110, radii[i], 270,
      270 + Math.round(360 * goalClamp(progress[i]) / 100), width, goalColors[i]);
  }
  return { x: 2, y: 2, w: 216, h: 216 }; /* 46,656 of 48,400 canvas pixels */
}
function goalSample() {
  var imu = lume.imu.read();
  if (!imu || !isFinite(imu.ax) || !isFinite(imu.ay) || !isFinite(imu.az)) return;
  var magnitude = Math.sqrt(imu.ax * imu.ax + imu.ay * imu.ay + imu.az * imu.az);
  var moving = Math.abs(magnitude - 9.81) > 1.35, now = Date.now();
  if (!moving) { goalArmed = true; return; }
  if (goalArmed && now - goalLastStep >= 300) {
    if (!goalMotion) goalBase = goalProgress();
    goalSteps++; goalLastStep = now; goalArmed = false; goalMotion = true;
    modularSteps.set(goalSteps); /* Same debounced IMU estimate as the goals face. */
  }
}
function goalTick() {
  var next, values;
  if (goalMotion) {
    if (Date.now() - goalLastStep < 5000) goalExerciseSeconds++;
    var minute = Math.floor(goalExerciseSeconds / 60);
    if (goalExerciseSeconds > 0 && minute !== goalLastStandMinute) { goalStandSlots++; goalLastStandMinute = minute; }
    values = [120 + Math.round(goalSteps * 0.04), 9 + Math.floor(goalExerciseSeconds / 60), 4 + goalStandSlots];
    next = [goalClamp(goalBase[0] + goalSteps / 125), goalClamp(goalBase[1] + goalExerciseSeconds / 18), goalClamp(goalBase[2] + goalStandSlots * 8)];
  } else {
    var old = goalProgress();
    next = [goalClamp(old[0] + 0.8), goalClamp(old[1] + 0.6), goalClamp(old[2] + 0.4)];
    values = [Math.round(next[0] * 5), Math.round(next[1] * 0.5), Math.round(next[2] * 0.12)];
  }
  goalProgress.set(next); goalValues.set(values);
}
/* ---- r130: SNTP sync BEGIN ---- */
/* r130: SNTP-first wall clock. WiFi GOT_IP -> lume.system.setTimeNtp(); only a
 * 0 return means Date.now()/new Date() is a corrected wall clock (valid).
 * Until then (or on -2/-3/throw) the genuine 1970-based device time is shown;
 * a single native Text corner slot carries the ASCII sync status. No
 * fabricated epoch; face swipes / IMU / weather / goal loops are untouched.
 * Declared before the UI so the status Text can bind to the signal. */
var FACE_SYNC_RETRY_MS = 30000;
var FACE_SYNC_OK_MS = 600000;
var faceWallValid = false;              /* true ONLY after setTimeNtp() === 0 */
var faceSyncStatus = signal('SYNCING'); /* ASCII: SYNCING / NO WIFI / NO SYNC / '' */
var faceNextSyncMs = 0;                 /* first attempt due immediately */
function faceSyncNtp() {
  var st = lume.net.status();
  if (typeof st !== 'object' || st === null || st.state !== lume.net.GOT_IP) {
    faceWallValid = false; faceSyncStatus.set('NO WIFI');
    faceNextSyncMs = lume._nowMs() + FACE_SYNC_RETRY_MS; return;
  }
  var sys = lume.system;
  if (!sys || typeof sys.setTimeNtp !== 'function') {
    faceWallValid = false; faceSyncStatus.set('NO API');
    faceNextSyncMs = lume._nowMs() + FACE_SYNC_RETRY_MS; return;
  }
  faceSyncStatus.set('SYNCING');
  var r;
  try { r = sys.setTimeNtp(); } catch (e) { r = -2; }
  if (r === 0) {
    faceWallValid = true; faceSyncStatus.set('');   /* wall time: enable rendering */
    faceNextSyncMs = lume._nowMs() + FACE_SYNC_OK_MS;
  } else {
    faceWallValid = false;
    faceSyncStatus.set(r === -3 ? 'NO WIFI' : 'NO SYNC');
    faceNextSyncMs = lume._nowMs() + FACE_SYNC_RETRY_MS;
  }
}
/* ---- r130: SNTP sync END ---- */

var faceRoot = __A_View({ style: { width: '100%', height: '100%', background: 'bg', scroll: 'none' } });
var facePages = [];
function facePanel() { return __A_View({ parent: faceRoot, style: { position: 'absolute', x: 0, y: 0, width: 480, height: 480, background: 'bg', scroll: 'none' } }); }
var digital = facePanel(); facePages.push(digital);
__A_cornerLabel(digital, 'LUME / DIGITAL', 80, 84, 280);
__A_Text({ parent: digital, text: function () { return faceTime(); }, style: { position: 'absolute', x: 32, y: 160, width: 416, height: 70, textAlign: 'center', fontSize: 48, color: 'text' } });
__A_Text({ parent: digital, text: function () { return faceDate(); }, style: { position: 'absolute', x: 32, y: 246, width: 416, height: 36, textAlign: 'center', fontSize: 14, color: 'textDim' } });
/* r225: static second dot -- its onDraw reads no signal, so it never publishes
 * after boot. singleBuffer is safe and refunds the work buffer (1x budget).
 * r228: stays on __A_Canvas; for-in copy forwards singleBuffer to Canvas(o). */
__A_Canvas({ parent: digital, width: 12, height: 12, singleBuffer: true, style: { position: 'absolute', x: 210, y: 329 }, onDraw: function (c) { c.circle(6, 6, 5, '#40D8B0'); } });
__A_Text({ parent: digital, text: function () { return faceTwo(faceNow().getSeconds()); }, style: { position: 'absolute', x: 228, y: 320, width: 48, height: 32, textAlign: 'left', fontSize: 20, color: 'accent' } });
var analog = facePanel(); facePages.push(analog);
__A_cornerLabel(analog, 'LUME / ANALOG', 80, 72, 280); /* above the dial canvas at y=96 */
/* r225: full-canvas repaint once per 1 Hz faceNow tick (FULL invalidate), so a
 * partial publish is always covered by the next tick; singleBuffer halves cost.
 * r228: stays on __A_Canvas; for-in copy forwards singleBuffer to Canvas(o). */
var analogCanvas = __A_Canvas({ parent: analog, width: 300, height: 300, singleBuffer: true, style: { position: 'absolute', x: 90, y: 96 }, onDraw: analogDraw });
__A_Text({ parent: analog, text: function () { return faceDate(); }, style: { position: 'absolute', x: 32, y: 407, width: 416, height: 30, textAlign: 'center', fontSize: 14, color: 'textDim' } });
var rings = facePanel(); facePages.push(rings);
__A_cornerLabel(rings, 'LUME / ACTIVITY', 80, 72, 280); /* above the rings canvas at y=96 */
var ringCanvas = __A_Canvas({ parent: rings, width: 300, height: 300, style: { position: 'absolute', x: 90, y: 96 }, onDraw: ringDraw });
__A_Text({ parent: rings, text: function () { return faceTime(); }, style: { position: 'absolute', x: 152, y: 214, width: 176, height: 52, textAlign: 'center', fontSize: 32, color: 'text' } });
__A_Text({ parent: rings, text: function () { return faceBatt() + '%  ·  ' + faceSteps() + ' 步'; }, style: { position: 'absolute', x: 48, y: 409, width: 384, height: 28, textAlign: 'center', fontSize: 14, color: 'textDim' } });
var goals = facePanel(); facePages.push(goals);
__A_cornerLabel(goals, 'LUME / GOALS', 80, 78, 280);
var goalCanvas = __A_Canvas({ parent: goals, width: 220, height: 220, style: { position: 'absolute', x: 130, y: 132 }, onDraw: goalDraw });
__A_Text({ parent: goals, text: function () { return faceTime(); }, style: { position: 'absolute', x: 175, y: 198, width: 130, height: 50, textAlign: 'center', fontSize: 32, color: 'text' } });
__A_Text({ parent: goals, text: function () { var v = goalValues(); return v[0] + ' kcal'; }, style: { position: 'absolute', x: 185, y: 249, width: 110, height: 22, textAlign: 'center', fontSize: 14, color: 'danger' } });
__A_Text({ parent: goals, text: function () { var v = goalValues(); return v[1] + ' 分钟 / ' + v[2] + ' 次'; }, style: { position: 'absolute', x: 165, y: 272, width: 150, height: 22, textAlign: 'center', fontSize: 14, color: 'text' } });
__A_Text({ parent: goals, text: function () { return (goalMotion ? 'IMU 步数估算' : 'DEMO 动画') + ' / 电量 ' + faceBatt() + '%' + (faceBattLive() ? '' : ' DEMO'); }, style: { position: 'absolute', x: 60, y: 413, width: 360, height: 24, textAlign: 'center', fontSize: 14, color: 'textDim' } });
/* The other four faces reserve 183,472/230,400 canvas pixels after r225
 * (analog + digital moved to 1x singleBuffer; r228 keeps r227 __A_ wrappers).
 * This face uses retained native widgets only; each value owns its Text effect. */
var modular = facePanel(); facePages.push(modular);
__A_cornerLabel(modular, 'LUME / MODULAR', 80, 78, 300);
__A_Text({ parent: modular, text: function () { return faceTime(); }, style: { position: 'absolute', x: 32, y: 82, width: 416, height: 76, textAlign: 'center', fontSize: 48, color: 'text' } });
__A_Text({ parent: modular, text: function () { return faceDate(); }, style: { position: 'absolute', x: 32, y: 160, width: 416, height: 30, textAlign: 'center', fontSize: 14, color: 'textDim' } });
/* r232: compact 156x88 cards in a symmetric 2x2 grid (x=60/250, y=206/300).
 * At native 466 the four cards still render 1:1 (the r227 style shim does not
 * scale nested `style` objects), so every card corner and all three text rows
 * of every card sit inside the visible circle (233,233,r=233). */
function modularCard(x, y, label, value, detail, color) {
  var card = __A_View({ parent: modular, style: { position: 'absolute', x: x, y: y, width: 156, height: 88, background: 'surface', borderRadius: faceTheme.radius, scroll: 'none' } });
  __A_Text({ parent: card, text: label, style: { position: 'absolute', x: 16, y: 10, width: 124, height: 20, fontSize: 14, color: 'textDim' } });
  var valueNode = __A_Text({ parent: card, text: value, style: { position: 'absolute', x: 16, y: 34, width: 124, height: 32, fontSize: 24, color: color || 'text' } });
  __A_Text({ parent: card, text: detail, style: { position: 'absolute', x: 16, y: 64, width: 124, height: 18, fontSize: 14, color: 'textDim' } });
  return { card: card, value: valueNode };
}
var modularWeatherCard = modularCard(60, 206, 'WEATHER', function () { return modularWeather(); }, 'LOCAL', 'accent');
var modularBatteryCard = modularCard(250, 206, 'BATTERY', function () { return faceBatt() + '%'; }, function () { return faceBattLive() ? 'PMIC' : 'DEMO'; }, 'accent');
var modularCalendarCard = modularCard(60, 300, 'CALENDAR', function () { var d = faceNow(); return FACE_DAYS[d.getDay()]; }, function () { var d = faceNow(); return (d.getMonth() + 1) + '月' + d.getDate() + '日'; });
var modularStepsCard = modularCard(250, 300, 'STEPS', function () { return modularSteps() + ' 步'; }, 'IMU EST.', 'accent');
/* ---- r237: sixth face -- ASTRO (native widgets only, zero canvas) --------
 * DEMO star chart + simplified lunar phase. All new literals are ASCII. The
 * phase is a mean synodic-month approximation (see KNOWN-SIMPLIFICATIONS r237),
 * never presented as observational ephemeris data. Coordinates below are
 * native pixels: __A_View/__A_Text forward nested `style` objects unchanged
 * (r230 finding), exactly like the r232 modular cards. */
var ASTRO_SYNODIC_DAYS = 29.530588;
var ASTRO_NEW_MOON_MS = Date.UTC(2000, 0, 6, 18, 14); /* approximate reference new moon */
var ASTRO_PHASES = ['NEW MOON', 'WAXING CRESCENT', 'FIRST QUARTER', 'WAXING GIBBOUS',
  'FULL MOON', 'WANING GIBBOUS', 'LAST QUARTER', 'WANING CRESCENT'];
function astroPhase() {
  var p = (faceNow().getTime() - ASTRO_NEW_MOON_MS) / (ASTRO_SYNODIC_DAYS * 86400000);
  p = p - Math.floor(p);
  return p < 0 ? p + 1 : p;
}
function astroPhaseName() { return ASTRO_PHASES[Math.round(astroPhase() * 8) % 8]; }
/* Named stars of a simple closed asterism inside the native 466 circle. */
var ASTRO_STARS = [
  [146, 246], [186, 214], [233, 232], [280, 214],
  [320, 246], [300, 292], [233, 300], [166, 292]
];
function astroDot(x, y, size, color) {
  return __A_View({ parent: astro, style: { position: 'absolute', x: x, y: y,
    width: size, height: size, borderRadius: Math.floor(size / 2), background: color } });
}
var astro = facePanel(); facePages.push(astro);
__A_cornerLabel(astro, 'LUME / ASTRO', 80, 78, 280);
__A_Text({ parent: astro, text: function () { return faceTime(); },
  style: { position: 'absolute', x: 150, y: 118, width: 166, height: 44, textAlign: 'center', fontSize: 32, color: 'text' } });
__A_Text({ parent: astro, text: 'SKY CHART / DEMO',
  style: { position: 'absolute', x: 120, y: 164, width: 226, height: 22, textAlign: 'center', fontSize: 12, color: 'textDim' } });
/* The style API has no rotate key (prelude applyStyle), so the constellation
 * edges are sampled 4px native dots instead of rotated lines: zero canvas,
 * zero transform dependency. Star dots are sampled after the edges so they
 * stay visually on top. */
for (var ai = 0; ai < ASTRO_STARS.length; ai++) {
  var a0 = ASTRO_STARS[ai], a1 = ASTRO_STARS[(ai + 1) % ASTRO_STARS.length];
  for (var ak = 1; ak < 6; ak++) {
    astroDot(Math.round(a0[0] + (a1[0] - a0[0]) * ak / 6) - 2,
      Math.round(a0[1] + (a1[1] - a0[1]) * ak / 6) - 2, 4, '#40D8B0');
  }
}
for (var as = 0; as < ASTRO_STARS.length; as++) {
  astroDot(ASTRO_STARS[as][0] - 5, ASTRO_STARS[as][1] - 5, 10,
    as % 2 ? '#40D8B0' : '#F4F8FA');
}
/* Lunar disc (204,322,58x58) + a background-coloured disc whose horizontal
 * offset encodes illuminated fraction f = (1 - cos(2*pi*p))/2: f=0 covers the
 * disc (new), f=0.5 leaves a half disc (quarter), f=1 clears it (full). */
astroDot(204, 322, 58, '#F4F8FA');
__A_View({ parent: astro, style: { position: 'absolute',
  x: function () {
    var d = (1 - Math.cos(2 * Math.PI * astroPhase())) * 58;
    return Math.round(204 + (astroPhase() < 0.5 ? -d : d));
  },
  y: 322, width: 58, height: 58, borderRadius: 29, background: 'bg' } });
/* Small danger-coloured marker orbiting the asterism, phase-driven 1 Hz. */
__A_View({ parent: astro, style: { position: 'absolute',
  x: function () { return Math.round(233 + Math.cos(astroPhase() * 2 * Math.PI - Math.PI / 2) * 52) - 5; },
  y: function () { return Math.round(252 + Math.sin(astroPhase() * 2 * Math.PI - Math.PI / 2) * 52) - 5; },
  width: 10, height: 10, borderRadius: 5, background: '#FF7081' } });
__A_Text({ parent: astro, text: 'MOON',
  style: { position: 'absolute', x: 150, y: 384, width: 166, height: 20, textAlign: 'center', fontSize: 14, color: 'textDim' } });
__A_Text({ parent: astro, text: function () { return astroPhaseName() + ' / DEMO'; },
  style: { position: 'absolute', x: 130, y: 408, width: 206, height: 18, textAlign: 'center', fontSize: 12, color: 'accent' } });
/* r130: one native Text corner status on the shared root (NO canvas added --
 * the other four faces use 183,472/230,400 canvas px after r225). Last child so
 * it renders above every face; empty once the wall clock is trusted. */
/* r231: the sync status shares every face, so it sits in the same safe band
 * as the corner labels but on the right (logical x/y scale via __A_style). */
__A_Text({ parent: faceRoot, text: function () {
  return faceWallValid ? '' : faceSyncStatus();
}, style: { position: 'absolute', x: 300, y: 84, width: 140, height: 22,
  fontSize: 13, color: 'textDim' } });
function modularPollWeather() {
  /* wttr.in chooses the current location; no city is assumed by the example.
   * Text-only output: the firmware font has no weather-symbol glyphs, and a
   * missing glyph renders as a tofu box on device. */
  var response = lume.net.httpRequest({ url: 'https://wttr.in/?format=j1', timeoutMs: 3000 });
  if (typeof response === 'number' || !response || response.status !== 200 || response.truncated) {
    modularWeather.set('--°');
    lume.log('modular weather unavailable; showing --°'); return;
  }
  try {
    var data = JSON.parse(response.body), current = data.current_condition && data.current_condition[0];
    var temp = Number(current && current.temp_C);
    if (!isFinite(temp) || !current) throw new Error('weather fields');
    modularWeather.set(Math.round(temp) + '°');
  } catch (e) {
    modularWeather.set('--°');
    lume.log('modular weather invalid; showing --°');
  }
}
function faceShow(n) { facePage = (n + facePages.length) % facePages.length; for (var i = 0; i < facePages.length; i++) lume.setAttr(facePages[i], 5, i === facePage ? 1 : 0); }
function faceSwipe(e) { if (e.dir === 'left') faceShow(facePage + 1); if (e.dir === 'right') faceShow(facePage - 1); }
lume.gesture.on(faceRoot, 'swipe', faceSwipe);
lume.gesture.on(analogCanvas, 'swipe', faceSwipe);
lume.gesture.on(ringCanvas, 'swipe', faceSwipe);
lume.gesture.on(goalCanvas, 'swipe', faceSwipe);
for (var modularGestureCard of [modularWeatherCard, modularBatteryCard, modularCalendarCard, modularStepsCard]) lume.gesture.on(modularGestureCard.card, 'swipe', faceSwipe);
lume.gesture.on(astro, 'swipe', faceSwipe); /* r237: native-widget face needs its own hit node */
faceShow(facePage);

function faceTick() {
  if (lume._nowMs() >= faceNextSyncMs) faceSyncNtp();  /* r130: cadence-gated sync */
  faceNow.set(new Date());  /* genuine device/wall time, never fabricated */
  var b = lume.pmic.battPercent(); if (typeof b === 'number' && b >= 0 && b <= 100) { faceBattLive.set(true); faceBatt.set(b); }
  var imu = lume.imu.read(); if (imu && Math.abs(imu.ax) + Math.abs(imu.ay) > 1.3) faceSteps.set(faceSteps() + 1);
  goalTick();
}
function faceStart() { faceTick(); if (faceTimer === null) faceTimer = lume.system.setInterval(faceTick, 1000); if (goalSampleTimer === null) goalSampleTimer = lume.system.setInterval(goalSample, 100); if (modularWeatherTimer === null) { modularPollWeather(); modularWeatherTimer = lume.system.setInterval(modularPollWeather, 600000); } }
function faceStop() { if (faceTimer !== null) { lume.system.clearInterval(faceTimer); faceTimer = null; } if (goalSampleTimer !== null) { lume.system.clearInterval(goalSampleTimer); goalSampleTimer = null; } if (modularWeatherTimer !== null) { lume.system.clearInterval(modularWeatherTimer); modularWeatherTimer = null; } }
lume.app.onStart(faceStart);
lume.app.onPause(faceStop);
lume.app.onResume(faceStart);
