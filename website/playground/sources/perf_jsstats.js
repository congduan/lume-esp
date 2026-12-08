/* r230 adaptive shim copied verbatim from examples/frame_budget/app.js:1-35.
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

/** r348: JS Perf Counters Monitor -- consumer app for profile-only lume.perf.jsStats.
 *
 *  Displays live JS-side runtime counters from lume.perf.jsStats():
 *    - tick (shared monotonic uint32 with lume.perf.onFrame)
 *    - timers / timersLive (due timers fired on latest tick / active table size)
 *    - anims (in-flight native + JS-paced soft animations, bar scaled 0..8)
 *    - apps (registered multi-app entries count)
 *
 *  Controls:
 *    - START SOFT ANIM: triggers a 1200 ms JS-paced soft lume.anim.to so anims
 *      transitions 0 -> 1 -> 0 visibly.
 *    - +TIMER / -TIMER: adds or removes a 500 ms interval so timersLive changes.
 *
 *  Non-profile builds and the browser playground do not expose lume.perf.jsStats;
 *  the app renders "perf n/a" cleanly without throwing. ASCII-only copy (r64).
 *  Emulated readings are not on-device hardware acceptance. */

var IS_ROUND = (typeof __lumeScreen === 'object' && __lumeScreen && __lumeScreen.shape === 'round') ||
  (SW === 466 && SH === 466);
var SAFE_X = IS_ROUND ? 76 : 44;
var CONTENT_W = IS_ROUND ? 328 : 392;
var BAR_W = CONTENT_W - 28;
var BTN_GAP = IS_ROUND ? 8 : 10;
var BTN_W = Math.floor((CONTENT_W - BTN_GAP * 2) / 3);
var ANIM_CAP = 8;

var hasPerf = (typeof lume === 'object' && lume !== null &&
               lume.perf && typeof lume.perf.jsStats === 'function');

var sigTick = signal(0);
var sigTimers = signal(0);
var sigTimersLive = signal(0);
var sigAnims = signal(0);
var sigApps = signal(0);
var sigExtraTimers = signal(0);
var sigAnimActive = signal(false);

var extraTimers = [];
var dummyHits = 0;
var pulseBar = null;
var autoAnimTimer = null;

function clamp01(v) {
  if (v <= 0) return 0;
  if (v >= 1) return 1;
  return v;
}

function barPx(value, maxVal) {
  var full = __A_ADAPT ? __A_SX(BAR_W) : BAR_W;
  var denom = maxVal > 0 ? maxVal : 1;
  return Math.round(clamp01(value / denom) * full);
}

function sampleStats() {
  if (!hasPerf) return null;
  var s = lume.perf.jsStats();
  sigTick.set(s.tick);
  sigTimers.set(s.timers);
  sigTimersLive.set(s.timersLive);
  sigAnims.set(s.anims);
  sigApps.set(s.apps);
  return s;
}

function logSummary() {
  var s = sampleStats();
  if (!s) return;
  lume.log('JSSTATS tick=' + s.tick +
           ' timers=' + s.timers + '/' + s.timersLive +
           ' anims=' + s.anims +
           ' apps=' + s.apps);
}

function startSoftAnim() {
  if (autoAnimTimer !== null) {
    lume.system.clearTimeout(autoAnimTimer);
    autoAnimTimer = null;
  }
  if (!pulseBar) return;
  var targetW = __A_ADAPT ? __A_SX(BAR_W) : BAR_W;
  sigAnimActive.set(true);
  lume.anim.to(pulseBar, {
    attr: 'width',
    from: 0,
    to: targetW,
    durationMs: 1200,
    easing: 'ease-in-out-cubic',
    onComplete: function () {
      sigAnimActive.set(false);
      sampleStats();
    }
  });
  sampleStats();
}

function addTimer() {
  if (extraTimers.length >= 16) return;
  var id = lume.system.setInterval(function () { dummyHits++; }, 500);
  extraTimers.push(id);
  sigExtraTimers.set(extraTimers.length);
  sampleStats();
}

function removeTimer() {
  if (extraTimers.length === 0) return;
  var id = extraTimers.pop();
  lume.system.clearInterval(id);
  sigExtraTimers.set(extraTimers.length);
  sampleStats();
}

/* Full-bleed backdrop */
__A_View({ style: { x: 0, y: 0, width: 480, height: 480, background: '#0B1220',
  borderWidth: 0, borderRadius: 0 } });

/* Header row inside [76, 404] safe square */
__A_View({ style: { x: SAFE_X, y: 76, width: CONTENT_W, height: 30,
  display: 'flex', flexDirection: 'row', justifyContent: 'space-between',
  alignItems: 'center', scroll: 'none' } }, [
  __A_Text({ text: 'JS PERF STATS',
    style: { fontSize: 18, color: '#E6EDF3', scroll: 'none' } }),
  __A_Text({
    text: function () { return hasPerf ? 'PROFILE ON' : 'perf n/a'; },
    style: { fontSize: 13, color: hasPerf ? '#40D8B0' : '#F59E0B', scroll: 'none' }
  })
]);

/* Top readout card */
__A_View({ style: { x: SAFE_X, y: 112, width: CONTENT_W, height: 48,
  background: '#132033', borderRadius: 10, paddingLeft: 12, paddingRight: 12,
  display: 'flex', flexDirection: 'row', alignItems: 'center', scroll: 'none' } }, [
  __A_Text({
    text: function () {
      if (!hasPerf) return 'perf n/a (enable LUME_PERF_PROFILE)';
      return 'TICK ' + sigTick() +
             '  TIMERS ' + sigTimers() + '/' + sigTimersLive() +
             '  ANIMS ' + sigAnims() +
             '  APPS ' + sigApps();
    },
    style: { fontSize: 12, color: '#E6EDF3', scroll: 'none' }
  })
]);

/* Middle pure View bars card (no Canvas) */
__A_View({ style: { x: SAFE_X, y: 168, width: CONTENT_W, height: 116,
  background: '#132033', borderRadius: 10, paddingLeft: 14, paddingRight: 14,
  paddingTop: 10, paddingBottom: 10, gap: 6,
  display: 'flex', flexDirection: 'column', justifyContent: 'center', scroll: 'none' } }, [
  __A_Text({
    text: function () {
      return 'TIMERS RATIO (' + sigTimers() + ' / ' + sigTimersLive() + ')';
    },
    style: { fontSize: 12, color: '#9EB3C6', scroll: 'none' }
  }),
  __A_View({ style: { width: BAR_W, height: 14, background: '#1F3147',
    borderRadius: 6, scroll: 'none' } }, [
    View({ style: { position: 'absolute', x: 0, y: 0,
      width: function () { return barPx(sigTimers(), Math.max(1, sigTimersLive())); },
      height: __A_ADAPT ? __A_SY(14) : 14,
      background: '#40D8B0', borderRadius: 6, scroll: 'none' } })
  ]),
  __A_Text({
    text: function () {
      return 'ANIMS IN FLIGHT (' + sigAnims() + ' / ' + ANIM_CAP + ')';
    },
    style: { fontSize: 12, color: '#9EB3C6', scroll: 'none' }
  }),
  __A_View({ style: { width: BAR_W, height: 14, background: '#1F3147',
    borderRadius: 6, scroll: 'none' } }, [
    View({ style: { position: 'absolute', x: 0, y: 0,
      width: function () { return barPx(sigAnims(), ANIM_CAP); },
      height: __A_ADAPT ? __A_SY(14) : 14,
      background: '#38BDF8', borderRadius: 6, scroll: 'none' } })
  ]),
  __A_View({ style: { width: BAR_W, height: 8, background: '#1F3147',
    borderRadius: 4, scroll: 'none' } }, [
    pulseBar = View({ style: { position: 'absolute', x: 0, y: 0,
      width: 0,
      height: __A_ADAPT ? __A_SY(8) : 8,
      background: '#F59E0B', borderRadius: 4, scroll: 'none' } })
  ])
]);

/* Status strip */
__A_View({ style: { x: SAFE_X, y: 292, width: CONTENT_W, height: 44,
  background: '#132033', borderRadius: 10, paddingLeft: 14, paddingRight: 14,
  display: 'flex', flexDirection: 'row', justifyContent: 'space-between',
  alignItems: 'center', scroll: 'none' } }, [
  __A_Text({
    text: function () { return 'EXTRA TIMERS ' + sigExtraTimers(); },
    style: { fontSize: 12, color: '#9EB3C6', scroll: 'none' }
  }),
  __A_Text({
    text: function () { return sigAnimActive() ? 'SOFT ANIM ACTIVE' : 'SOFT ANIM IDLE'; },
    style: { fontSize: 12, color: '#E6EDF3', scroll: 'none' }
  })
]);

/* Action buttons row: equal-width siblings across CONTENT_W */
__A_View({ style: { x: SAFE_X, y: 344, width: CONTENT_W, height: 48,
  display: 'flex', flexDirection: 'row', justifyContent: 'space-between',
  alignItems: 'center', gap: BTN_GAP, scroll: 'none' } }, [
  __A_Button({
    title: 'START SOFT ANIM',
    style: { width: BTN_W, height: 48, background: '#2563EB', borderRadius: 10, fontSize: 12 },
    onPress: startSoftAnim
  }),
  __A_Button({
    title: '+TIMER',
    style: { width: BTN_W, height: 48, background: '#1F6F5E', borderRadius: 10, fontSize: 12 },
    onPress: addTimer
  }),
  __A_Button({
    title: '-TIMER',
    style: { width: BTN_W, height: 48, background: '#475569', borderRadius: 10, fontSize: 12 },
    onPress: removeTimer
  })
]);

if (hasPerf) {
  sampleStats();
  lume.system.setInterval(sampleStats, 250);
  lume.system.setInterval(logSummary, 1000);
  /* Auto-trigger one 1200 ms soft animation after a 1500 ms idle baseline so
   * profile telemetry captures a clean anims 0 -> 1 -> 0 cycle automatically. */
  autoAnimTimer = lume.system.setTimeout(startSoftAnim, 1500);
}
