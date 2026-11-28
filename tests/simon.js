/*
 * Host harness for examples/simon (Simon-style colour sequence game).
 *
 *   node tests/simon.js
 *
 * The logic half is split at the GAME-UI marker and evaluated in a bare vm
 * context (same pattern as tests/memory.js). lume.storage.kv and lume.audio
 * are mocked: KV best-score and audio call arguments are exercised without
 * NVS or a real DAC. The full app is also loaded through the real firmware
 * prelude via tests/lib/prelude_runner.js at both 480 and native 466.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const SOURCE = fs.readFileSync('examples/simon/app.js', 'utf8');
const LOGIC_SRC = SOURCE.split('/* ------------------------------ GAME UI')[0];
const KV_KEY = 'hisc.simon';
let kvStore = {};

const baseLume = {
  storage: { kv: {
    get: k => (k in kvStore ? kvStore[k] : null),
    set: (k, v) => { kvStore[k] = v; return 0; },
    remove: k => { delete kvStore[k]; return 0; },
  } },
  log: () => {},
};
function logic(options = {}) {
  const ctx = vm.createContext({
    lume: { ...baseLume, ...(options.lume || {}) },
    Math, JSON, console,
    parseInt, parseFloat, isNaN, isFinite,
    String, Number, Boolean, Array, Object,
    ArrayBuffer, DataView, Uint8Array, Uint16Array,
    __lumeScreen: options.screen ? { w: options.screen, h: options.screen } : undefined,
  });
  vm.runInContext(LOGIC_SRC, ctx, { filename: 'simon-logic.js' });
  return ctx;
}
const s = logic();
const plain = v => JSON.parse(JSON.stringify(v)); // vm-realm arrays -> host realm
const fixedRnd = vals => { let i = 0; return () => vals[i++ % vals.length]; };
/* simonNew() appends exactly one step; append the rest explicitly so a test
 * can drive a known multi-step sequence without relying on Math.random. */
function simonWithSeq(vals) {
  const st = s.simonNew(fixedRnd([vals[0]]));
  for (let i = 1; i < vals.length; i++) s.simonAdvance(st, () => vals[i]);
  return st;
}
function replayToInput(st) {
  let guard = 0;
  while (st.phase === 'replay' && guard++ < 5000) s.simonTick(st);
  assert.equal(st.phase, 'input', 'replay reaches input phase');
  assert.equal(st.reveal, -1, 'no pad left highlighted after replay');
  assert.equal(st.input, 0);
  return guard;
}

// 1. deterministic sequence generation (injectable rnd) and per-round +1.
{
  const vals = [0.05, 0.55, 0.95, 0.25, 0.7, 0.35];
  const a = simonWithSeq(vals.slice(0, 4));
  const b = simonWithSeq(vals.slice(0, 4));
  assert.deepEqual(plain(a.seq), [0, 2, 3, 1]);
  assert.deepEqual(plain(b.seq), plain(a.seq), 'same seed -> same sequence');
  assert.equal(a.round, 4);
  assert.equal(a.phase, 'replay');
  assert.ok(a.events.some(e => e === 'ROUND 4'));
  const c = s.simonNew(fixedRnd([vals[0]]));
  assert.equal(c.round, 1);
  assert.ok(c.events.some(e => e === 'ROUND 1'));
  for (let r = 2; r <= 6; r++) {
    s.simonAdvance(c, () => vals[r - 1]);
    assert.equal(c.round, r);
    assert.equal(c.seq.length, r);
    assert.deepEqual(plain(c.seq), [0, 2, 3, 1, 2, 1].slice(0, r),
      'previous steps are preserved when a round is appended');
  }
  assert.deepEqual(plain(s.simonSeqNext([], () => 0.999)), [3], 'rnd near 1 clamps to pad 3');
  assert.deepEqual(plain(s.simonSeqNext([], () => -0.5)), [0], 'negative rnd clamps to pad 0');
  console.log('PASS simon deterministic sequence + per-round +1');
}

// 2. player all-correct advances; one wrong pad ends the game and reveals the
// correct next pad.
{
  kvStore = {};
  const st = simonWithSeq([0.1, 0.9]);           // [0,3]
  assert.deepEqual(plain(st.seq), [0, 3]);
  replayToInput(st);
  assert.equal(s.simonTap(st, 0), 'ok');
  assert.equal(st.input, 1);
  assert.equal(s.simonTap(st, 3), 'clear');
  assert.equal(st.round, 3, 'clean round grows the sequence by one');
  assert.equal(st.phase, 'replay');
  replayToInput(st);
  const want = st.seq[st.input];
  const wrong = (want + 1) % 4;
  assert.equal(s.simonTap(st, wrong), 'wrong');
  assert.equal(st.phase, 'over', 'wrong tap ends the game');
  assert.equal(st.reveal, want, 'correct next pad is revealed');
  assert.ok(st.events.some(e => e.indexOf('WRONG want=' + want + ' got=' + wrong) === 0));
  assert.equal(s.simonTap(st, want), 'ignore', 'board locked after game over');
  console.log('PASS simon clear advances / wrong ends + reveals correct pad');
}

// 3. negative: replay-phase taps are ignored without crashing or mutating
// state (also verified through the real prelude gesture path below).
{
  const st = s.simonNew(fixedRnd([0.5]));
  assert.equal(st.phase, 'replay');
  for (let i = 0; i < 12; i++) {
    const before = JSON.stringify(plain(st));
    assert.equal(s.simonTap(st, i % 4), 'ignore');
    assert.equal(JSON.stringify(plain(st)), before, 'replay tap leaves state byte-identical');
  }
  replayToInput(st);
  assert.equal(s.simonTap(st, -1), 'ignore');
  assert.equal(s.simonTap(st, 4), 'ignore');
  assert.equal(s.simonTap(st, 1.5), 'ignore');
  assert.equal(st.input, 0, 'invalid taps do not advance the input cursor');
  console.log('PASS simon negative: replay input suppressed + range guards');
}

// 4. KV best record: key <= 15 chars, read/write, strictly-higher update, and
// the game-over / clear paths both persist the new best.
{
  kvStore = {};
  assert.ok(KV_KEY.length <= 15, 'NVS key ' + KV_KEY + ' exceeds 15 chars');
  assert.equal(s.KV_KEY.length, 10);
  assert.equal(s.simonBest(), 0);
  assert.equal(s.simonSaveBest(5), 5);
  assert.equal(kvStore[KV_KEY], 5);
  assert.equal(s.simonSaveBest(3), 5, 'lower round does not overwrite');
  assert.equal(kvStore[KV_KEY], 5);
  assert.equal(s.simonSaveBest(5), 5, 'equal round does not overwrite');
  assert.equal(s.simonSaveBest(9), 9);
  assert.equal(kvStore[KV_KEY], 9);
  assert.equal(s.simonNew(fixedRnd([0.5])).best, 9, 'new game reads persisted best');

  kvStore = { [KV_KEY]: 2 };
  const st = simonWithSeq([0.1, 0.9]);
  replayToInput(st);
  s.simonTap(st, 0); s.simonTap(st, 3);        // clear round 2
  assert.equal(kvStore[KV_KEY], 2, 'best 2 stays on a round-2 clear');
  replayToInput(st);
  s.simonTap(st, (st.seq[0] + 1) % 4);          // lose on round 3
  assert.equal(kvStore[KV_KEY], 3, 'game over on round 3 persists the best');
  console.log('PASS simon KV best: 10-char key, read / write / record update');
}

// 5. speed ramp: interval shrinks per round, has a hard floor, never zero or
// negative, and works for degenerate round inputs.
{
  assert.equal(s.SIMON_MIN_MS, 180);
  assert.ok(s.simonInterval(1) > s.simonInterval(2), 'interval shortens with round');
  assert.equal(s.simonInterval(1), s.SIMON_BASE_MS);
  assert.equal(s.simonInterval(2), s.SIMON_BASE_MS - s.SIMON_STEP_MS);
  let last = Infinity;
  for (let r = 1; r <= 500; r++) {
    const ms = s.simonInterval(r), ticks = s.simonOnTicks(r);
    assert.ok(Number.isFinite(ms) && ms >= s.SIMON_MIN_MS && ms > 0, 'round ' + r + ' interval floor');
    assert.ok(ms <= last, 'interval is monotonically non-increasing');
    last = ms;
    assert.ok(Number.isInteger(ticks) && ticks >= 2, 'round ' + r + ' tick floor');
  }
  assert.equal(s.simonInterval(100), s.SIMON_MIN_MS, 'floor reached by round 100');
  for (const bad of [0, -5, NaN, undefined, null]) {
    assert.equal(s.simonInterval(bad), s.SIMON_BASE_MS, 'degenerate round ' + bad + ' is safe');
    assert.ok(s.simonOnTicks(bad) >= 2);
  }
  console.log('PASS simon speed ramp: monotonic with finite 180ms / 2-tick floor');
}

// 6. audio call arguments are legal and the no-audio path degrades silently.
{
  const calls = [];
  const ctx = logic({ lume: { audio: { play: buf => { calls.push(buf); return 0; } } } });
  const seen = [];
  for (let i = 0; i < 4; i++) {
    const p = ctx.simonTone(i);
    assert.ok(Number.isFinite(p.freq) && p.freq >= 200 && p.freq <= 1000, 'pad ' + i + ' frequency');
    assert.ok(Number.isFinite(p.ms) && p.ms > 0 && p.ms <= 1000, 'pad ' + i + ' duration');
    seen.push(p.freq);
  }
  assert.equal(new Set(seen).size, 4, 'four distinct pad pitches');
  assert.equal(ctx.simonPlay(0), 'ok');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].byteLength, Math.floor(ctx.SIMON_SR * ctx.TONE_MS / 1000) * 4,
    '16 kHz / 16-bit / stereo PCM length');
  assert.ok(calls[0].byteLength > 0 && Number.isFinite(calls[0].byteLength));
  const first = new DataView(calls[0]).getInt16(0, true);
  assert.ok(Math.abs(first) < 2000, 'first sample is inside the attack ramp (no click)');
  assert.equal(ctx.simonEnvelope(0), 0);
  assert.ok(ctx.simonEnvelope(1000) < ctx.simonEnvelope(100), 'envelope decays');

  assert.equal(s.simonPlay(0), 'mute', 'no audio namespace -> silent');
  const empty = logic({ lume: { audio: {} } });
  assert.equal(empty.simonPlay(0), 'mute', 'audio without play() -> silent');
  const throwing = logic({ lume: { audio: { play: () => { throw new Error('DAC'); } } } });
  assert.equal(throwing.simonPlay(0), 'err', 'DAC failure is contained, logic survives');
  console.log('PASS simon audio: 4 legal pitches, finite PCM, no-audio + error degrade');
}

// 7. canvas budget, round-screen geometry, and 480 shim identity.
{
  assert.equal(s.IW * s.IH, 230400, 'logical canvas is exactly the 230400 px cap');
  assert.equal(s.spanBuilds, 4);
  let spans = 0;
  const k = 466 / 480;
  for (let q = 0; q < 4; q++) {
    assert.ok(s.QUAD_SPANS[q].length > 20, 'pad ' + q + ' has precomputed spans');
    for (const sp of s.QUAD_SPANS[q]) {
      assert.equal(sp.length, 4);
      assert.ok(sp[2] > 0 && sp[3] > 0 && sp[0] >= 0 && sp[1] >= 0);
      spans++;
      for (const x of [sp[0] * k, (sp[0] + sp[2]) * k])
        for (const y of [sp[1] * k, (sp[1] + sp[3]) * k])
          assert.ok(Math.hypot(x - 233, y - 233) <= 233,
            'pad pixel outside native 466 circle: ' + x + ',' + y);
    }
  }
  assert.ok(spans > 300 && spans < 600, 'span count ' + spans + ' is precomputed once');

  const c480 = logic({ screen: 480 });
  assert.equal(c480.__A_ADAPT, false);
  assert.equal(c480.SW, 480); assert.equal(c480.SH, 480);
  assert.equal(c480.__A_KX, 1); assert.equal(c480.__A_KY, 1);
  for (const v of [0, 1, 47, 123, 240, 479, 480])
    assert.equal(c480.__A_SX(v), v);
  assert.equal(c480.__A_SY(45), 45);
  const style = { width: 100, height: 50, x: 12, y: 34, fontSize: 13, color: '#FFFFFF' };
  assert.deepEqual(c480.__A_style(style), style, '480 style shim is a byte-for-byte no-op');
  const sample = [[140, 140, 0], [340, 140, 1], [140, 340, 2], [340, 340, 3],
    [240, 140, -1], [140, 240, -1], [30, 30, -1], [240, 240, -1], [450, 450, -1]];
  for (const [x, y, want] of sample)
    assert.equal(c480.simonCellAt(x, y), want, '480 geometry sample ' + x + ',' + y);

  const c466 = logic({ screen: 466 });
  assert.equal(c466.__A_ADAPT, true);
  assert.equal(c466.__A_SX(480), 466);
  assert.equal(c466.__A_SY(480), 466);
  const cw = Math.min(c466.SW, c466.__A_SX(s.IW));
  const ch = Math.min(c466.SH, c466.__A_SY(s.IH));
  assert.equal(cw * ch, 217156, 'native 466 canvas is 217156 px (13244 px under budget)');
  assert.ok(cw * ch <= 230400);
  for (const [x, y, want] of sample)
    assert.equal(c466.simonCellAt(x, y), want, 'authored geometry is shim-independent');
  console.log('PASS simon budget: 230400 logical / 217156 native, spans in circle, 480 shim no-op');
}

// 8. the full app evaluates through the real firmware prelude at both 480 and
// native 466, and a replay-phase prelude gesture is ignored at the UI level.
{
  for (const size of [480, 466]) {
    const h = runApp(SOURCE, { screen: { w: size, h: size } });
    const created = h.messages.filter(m => m[0] === 'create');
    assert.ok(created.length >= 6, size + ': app created ' + created.length + ' nodes');
    assert.equal(vm.runInContext('state.phase', h.ctx), 'replay');
    const snap = 'JSON.stringify({seq:state.seq,round:state.round,phase:state.phase,' +
      'input:state.input,rp:state.rp,reveal:state.reveal})';
    const before = vm.runInContext(snap, h.ctx);
    h.gesture(1, 0, Math.round(size * 140 / 480), Math.round(size * 140 / 480), 0);
    h.gesture(1, 2, Math.round(size * 140 / 480), Math.round(size * 140 / 480), 20);
    assert.equal(vm.runInContext(snap, h.ctx), before,
      size + ': replay gesture did not mutate game state');
  }
  console.log('PASS simon prelude_runner: eval + replay gesture suppression at 480 / 466');
}

console.log('ALL tests/simon.js PASS');
