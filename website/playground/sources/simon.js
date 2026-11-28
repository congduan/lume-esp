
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

/* Simon-style colour sequence memory game. Original annular-sector pixel art
 * (no commercial Simon product silhouette is copied). Four quadrants are
 * 2x2 annulus sectors inside the visible round screen: logical centre
 * (240,240), inner radius R0, outer radius R1 < 240, so every drawn pixel is
 * inside the native 466 circle (centre 233,233 r=233) after the r227 shim.
 * The machine replays a growing sequence, the player taps it back; a clean
 * round adds one step, a wrong tap ends the game and reveals the correct
 * next pad. UI text stays ASCII (firmware font has no decorative glyphs).
 * NVS keys cap at 15 chars, so the best-round key is 'hisc.simon' (10 chars).
 * Conservative global script: var / function only, no import/export. */

/* ------------------- logic (host harness splits at GAME UI marker) ------ */
var IW = 480, IH = 480, CX = 240, CY = 240;
var R0 = 74, R1 = 186, CROSS = 5;       /* annulus + cross gap, logical px */
var BG = '#0E1118', HUB = '#0E1118', RING = '#2A3340';
/* Quadrant order: 0=top-left, 1=top-right, 2=bottom-left, 3=bottom-right.
 * Four distinct bases (C4/E4/G4/C5) are a valid major-triad style interval. */
var QF = [262, 330, 392, 523];
var QCOL = ['#FF5555', '#FFD24A', '#54D98C', '#5AA9FF'];
var QDIM = ['#4A1F26', '#4A3D1A', '#1C4431', '#1B3552'];

var TONE_MS = 220, TICK_MS = 30, GAP_TICKS = 3;
var SIMON_BASE_MS = 520, SIMON_STEP_MS = 8, SIMON_MIN_MS = 180;
var SIMON_SR = 16000, KV_KEY = 'hisc.simon';

/* One horizontal span per pad row, decoded ONCE at eval (memory/mario pattern).
 * A quadrant is { ax > CROSS, ay > CROSS, R0 <= r <= R1 } with a fixed sign
 * pair. For a row dy, the radial interval [lo,hi] maps to exactly one x span. */
var QUAD_SPANS = [[], [], [], []], QBB = [], spanBuilds = 0;
(function () {
  var step = 2, q, y, dy, ay, inner, outer, hi, lo, sx, sy, sp;
  for (q = 0; q < 4; q++) QBB.push([IW, IH, 0, 0]);
  for (y = 0; y < IH; y += step) {
    dy = y + step / 2 - CY; ay = Math.abs(dy);
    if (ay <= CROSS) continue;
    outer = R1 * R1 - dy * dy;
    if (outer <= 0) continue;
    hi = Math.sqrt(outer);
    inner = R0 * R0 - dy * dy;
    lo = inner > 0 ? Math.sqrt(inner) : 0;
    if (lo < CROSS) lo = CROSS;
    if (lo >= hi) continue;
    for (q = 0; q < 4; q++) {
      sx = (q === 0 || q === 2) ? -1 : 1;
      sy = (q === 0 || q === 1) ? -1 : 1;
      if (sy * dy <= 0) continue;
      sp = [Math.round(CX + (sx < 0 ? -hi : lo)), y, Math.round(hi - lo), step];
      QUAD_SPANS[q].push(sp);
      QBB[q][0] = Math.min(QBB[q][0], sp[0]);
      QBB[q][1] = Math.min(QBB[q][1], sp[1]);
      QBB[q][2] = Math.max(QBB[q][2], sp[0] + sp[2]);
      QBB[q][3] = Math.max(QBB[q][3], sp[1] + sp[3]);
    }
  }
  spanBuilds = 4;
})();

/* Seeded next step: injectable rnd() in [0,1), defaults to Math.random. */
function simonSeqNext(seq, rnd) {
  var r = rnd ? rnd() : Math.random();
  var q = Math.floor(r * 4);
  return seq.concat([q < 0 ? 0 : (q > 3 ? 3 : q)]);
}
/* Replay interval shrinks by SIMON_STEP_MS per round with a hard floor, so
 * it can never reach zero or go negative. */
function simonInterval(round) {
  var r = Math.max(1, Math.floor(Number(round)) || 1);
  return Math.max(SIMON_MIN_MS, SIMON_BASE_MS - (r - 1) * SIMON_STEP_MS);
}
function simonOnTicks(round) {
  return Math.max(2, Math.round(simonInterval(round) / TICK_MS));
}

function simonBest() {
  try {
    var n = lume.storage.kv.get(KV_KEY);
    return typeof n === 'number' && n > 0 ? n : 0;
  } catch (e) { return 0; }
}
function simonSaveBest(round) {
  var b = simonBest();
  if (round > b) {
    try { lume.storage.kv.set(KV_KEY, round); } catch (e) { /* volatile best still works */ }
    return round;
  }
  return b;
}

function simonEmit(s, m) { s.events.push(m); }
function simonNew(rnd) {
  var s = { seq: [], round: 0, phase: 'idle', input: 0, rp: -1,
    reveal: -1, t: 0, onTicks: 0, events: [], best: simonBest() };
  simonAdvance(s, rnd);
  return s;
}
/* Append one step and enter the replay phase. */
function simonAdvance(s, rnd) {
  s.seq = simonSeqNext(s.seq, rnd);
  s.round = s.seq.length;
  s.input = 0; s.rp = -1; s.reveal = -1;
  s.onTicks = simonOnTicks(s.round);
  s.t = 0;                       /* first tick reveals immediately */
  s.phase = 'replay';
  simonEmit(s, 'ROUND ' + s.round);
  return s.round;
}
/* Advance the replay machine. Returns 'on' / 'off' / 'begin' / ''. */
function simonTick(s) {
  if (s.phase !== 'replay') return '';
  if (s.t > 0) { s.t--; return ''; }
  if (s.reveal >= 0) {
    s.reveal = -1; s.t = GAP_TICKS;
    return 'off';
  }
  if (s.rp + 1 < s.seq.length) {
    s.rp++;
    s.reveal = s.seq[s.rp];
    s.t = s.onTicks;
    return 'on';
  }
  s.phase = 'input'; s.rp = -1; s.reveal = -1; s.input = 0;
  simonEmit(s, 'YOUR TURN');
  return 'begin';
}
/* Tap a pad (0..3). Returns 'ok' / 'clear' / 'wrong' / 'ignore'.
 * Replay-phase and game-over taps are ignored; a wrong pad ends the game and
 * leaves reveal pointing at the correct next pad. */
function simonTap(s, q, rnd) {
  if (s.phase !== 'input') return 'ignore';
  if (typeof q !== 'number' || q !== Math.floor(q) || q < 0 || q > 3) return 'ignore';
  var want = s.seq[s.input];
  if (q !== want) {
    s.phase = 'over';
    s.reveal = want;
    s.best = simonSaveBest(s.round);
    simonEmit(s, 'WRONG want=' + want + ' got=' + q + ' round=' + s.round);
    return 'wrong';
  }
  s.input++;
  if (s.input >= s.seq.length) {
    s.best = simonSaveBest(s.round);
    simonEmit(s, 'CLEAR round=' + s.round);
    simonAdvance(s, rnd);
    return 'clear';
  }
  simonEmit(s, 'OK ' + s.input + '/' + s.seq.length);
  return 'ok';
}

/* ---- guarded audio: short tone with a 6 ms attack / 70 ms decay envelope
 * so the int16 sample never starts or stops at full scale (no click). ---- */
function simonTone(i) {
  var q = Math.floor(Number(i));
  return { freq: QF[q >= 0 && q <= 3 ? q : 0], ms: TONE_MS };
}
function simonEnvelope(frame) {
  var t = frame / SIMON_SR;
  return Math.min(1, t / 0.006) * Math.exp(-t / 0.07);
}
function simonBuildPcm(i) {
  var p = simonTone(i), n = Math.floor(SIMON_SR * p.ms / 1000);
  var buf = new ArrayBuffer(n * 4), v = new DataView(buf);
  for (var k = 0; k < n; k++) {
    var s = 9000 * Math.sin(2 * Math.PI * p.freq * (k / SIMON_SR)) * simonEnvelope(k);
    var q = Math.max(-32767, Math.min(32767, Math.round(s)));
    v.setInt16(k * 4, q, true);
    v.setInt16(k * 4 + 2, q, true);
  }
  return buf;
}
/* Degrades silently when the host/browser has no audio namespace. */
function simonPlay(i) {
  if (typeof lume.audio === 'undefined' || !lume.audio || !lume.audio.play) return 'mute';
  try { lume.audio.play(simonBuildPcm(i)); return 'ok'; }
  catch (e) { return 'err'; }
}

/* Tap -> quadrant, rejecting the cross gap, the hub hole and outside R1. */
function simonCellAt(x, y) {
  var dx = x - CX, dy = y - CY;
  var ax = Math.abs(dx), ay = Math.abs(dy);
  if (ax <= CROSS || ay <= CROSS) return -1;
  var r2 = dx * dx + dy * dy;
  if (r2 < R0 * R0 || r2 > R1 * R1) return -1;
  if (dx < 0) return dy < 0 ? 0 : 2;
  return dy < 0 ? 1 : 3;
}

/* ------------------------------ GAME UI ------------------------------ */
var state = simonNew(null);
var frame = signal(0), roundSig = signal(state.round), bestSig = signal(state.best);
var statusSig = signal('WATCH');
var root = __A_View({ style: { width: IW, height: IH, background: BG, scroll: 'none' } });
function logEvent(msg) { lume.log('SIMON ' + msg); }
function box(x, y, w, h) { return { x: Math.floor(x), y: Math.floor(y), w: w, h: h }; }
function paintPad(ctx, q, lit) {
  var list = QUAD_SPANS[q], i, sp;
  ctx.fillColor(lit ? QCOL[q] : QDIM[q]);
  for (i = 0; i < list.length; i++) {
    sp = list[i];
    ctx.fillRect(sp[0], sp[1], sp[2], sp[3]);
  }
}
var painted = false, drawnReveal = -1;
function dirtyRects() {
  if (!painted) return [box(0, 0, IW, IH)];
  var a = drawnReveal, b = state.reveal;
  if (a < 0 && b < 0) return undefined;
  var x0 = IW, y0 = IH, x1 = 0, y1 = 0, k, bb;
  var ids = [CX - R0 - 2, CY - R0 - 2, CX + R0 + 2, CY + R0 + 2];
  x0 = Math.min(x0, ids[0]); y0 = Math.min(y0, ids[1]);
  x1 = Math.max(x1, ids[2]); y1 = Math.max(y1, ids[3]);
  for (k = 0; k < 2; k++) {
    var id = k === 0 ? a : b;
    if (id < 0) continue;
    bb = QBB[id];
    x0 = Math.min(x0, bb[0]); y0 = Math.min(y0, bb[1]);
    x1 = Math.max(x1, bb[2]); y1 = Math.max(y1, bb[3]);
  }
  drawnReveal = b;
  return [box(x0, y0, x1 - x0, y1 - y0)];
}
var canvas = __A_Canvas({ parent: root, width: IW, height: IH,
  style: { position: 'absolute', x: 0, y: 0 }, onDraw: function (ctx) {
    var d = dirtyRects();
    if (!d) return undefined;
    ctx.fillColor(BG); ctx.fillRect(d[0].x, d[0].y, d[0].w, d[0].h);
    for (var q = 0; q < 4; q++) paintPad(ctx, q, state.reveal === q);
    ctx.fillColor(HUB); ctx.fillCircle(CX, CY, R0 - 2, HUB);
    ctx.fillColor(RING); ctx.circle(CX, CY, R0 - 2, RING);
    painted = true;
    if (state.reveal < 0) drawnReveal = -1;
    return d;
  }
});

/* HUD: all text is ASCII, >=12px, and inside the native 466 visible circle. */
__A_Text({ parent: root, text: 'SIMON', style: { position: 'absolute', x: 200, y: 14,
  width: 80, fontSize: 14, color: '#F2E7C9' } });
__A_Text({ parent: root, text: function () {
  return 'ROUND ' + roundSig() + '  BEST ' + (bestSig() > 0 ? bestSig() : '-');
}, style: { position: 'absolute', x: 152, y: 36, width: 176, fontSize: 12, color: '#D9A21B' } });
__A_Text({ parent: root, text: function () {
  return roundSig() < 10 ? '0' + roundSig() : String(roundSig());
}, style: { position: 'absolute', x: 212, y: 212, width: 56, fontSize: 28, color: '#F2E7C9' } });
__A_Text({ parent: root, text: function () { return statusSig(); },
  style: { position: 'absolute', x: 180, y: 252, width: 120, fontSize: 12, color: '#9FD8F0' } });

function syncHud() {
  roundSig.set(state.round);
  bestSig.set(state.best);
  if (state.phase === 'replay') statusSig.set('WATCH');
  else if (state.phase === 'over') statusSig.set('TAP TO RESTART');
  else statusSig.set('TAP PAD');
  frame.set(frame() + 1);
}
function drainEvents() {
  while (state.events.length) logEvent(state.events.shift());
}
function newGame() {
  state = simonNew(null);
  bestSig.set(simonBest());
  painted = false; drawnReveal = -1;
  syncHud();
}
function tick() {
  var r = simonTick(state);
  if (r === 'on') {
    simonPlay(state.reveal);
    frame.set(frame() + 1);
  } else if (r === 'off' || r === 'begin') {
    frame.set(frame() + 1);
  }
  if (r === 'begin') statusSig.set('TAP PAD');
  drainEvents();
}
function tap(e) {
  if (state.phase === 'over') { newGame(); return; }
  var q = simonCellAt(e.x, e.y);
  if (q < 0) return;
  var r = simonTap(state, q, null);
  if (r === 'ok') simonPlay(q);
  else if (r === 'clear') simonPlay(q);
  else if (r === 'wrong') simonPlay(state.reveal);
  if (r !== 'ignore') syncHud();
  drainEvents();
}
lume.gesture.on(root, 'tap', tap);
lume.app.onPause(function () {});
lume.app.onResume(function () { frame.set(frame() + 1); });
var timer = lume.system.setInterval(tick, TICK_MS);
syncHud();
logEvent('start round=' + state.round + ' interval=' + simonInterval(state.round) + ' best=' + (state.best || '-'));
