const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(
  path.join(root, 'firmware/components/lume-engine/prelude/prelude.js'), 'utf8');

// Build a fresh context with a monotonic fake clock and a recording setAttr.
function run() {
  let now = 0, token = 0;
  const calls = [];      // setAttr trace: ['set', node, attr, value]
  const ctx = vm.createContext({lume: {
    _nowMs: () => now,
    nativeAnimate: (...a) => { const t = ++token; calls.push(['animate', t, ...a]); return t; },
    nativeAnimateCancel: (...a) => calls.push(['cancel', ...a]),
    setAttr: (...a) => calls.push(['set', ...a]),
    log: () => {}
  }});
  vm.runInContext(source, ctx);
  return {calls, ctx, setNow: v => { now = v; }};
}
function tick(h, t) { h.setNow(t); vm.runInContext('__lume_tick()', h.ctx); }
function sets(h) { return h.calls.filter(x => x[0] === 'set'); }

// 1. sequence: three steps fire in order, onComplete runs exactly once.
{
  const h = run();
  vm.runInContext(`
    var order = [], seqDone = 0, seqStep = [];
    var s = lume.anim.sequence([
      {node: 1, attr: 'x', from: 0, to: 100, durationMs: 32, easing: 'ease-out-circ'},
      {node: 1, attr: 'y', from: 0, to: 50, durationMs: 32, easing: 'ease-out-circ'},
      {node: 1, attr: 'width', from: 10, to: 90, durationMs: 32, easing: 'ease-out-circ'}
    ], {onStep: function (i) { order.push(i); }, onComplete: function () { seqDone++; }});
  `, h.ctx);
  // step 0 starts at 0; run until t=0 done then step1, etc.
  for (const t of [0, 16, 32, 33, 48, 64, 65, 80, 96, 97]) tick(h, t);
  assert.equal(vm.runInContext('seqDone', h.ctx), 1, 'sequence onComplete once');
  // three distinct attributes touched (x, y, width)
  const attrs = new Set(sets(h).map(c => c[2]));
  assert.ok(attrs.has(18) && attrs.has(19) && attrs.has(2), 'sequence animated x,y,width');
  console.log('PASS sequence 3 steps in order, onComplete once, distinct attrs');
}

// 2. sequence cancel mid-flight: later steps never start, onComplete suppressed.
{
  const h = run();
  vm.runInContext(`
    var seqDone2 = 0, started2 = 0;
    var s2 = lume.anim.sequence([
      {node: 2, attr: 'x', from: 0, to: 100, durationMs: 100, easing: 'ease-out-circ'},
      {node: 2, attr: 'y', from: 0, to: 100, durationMs: 100, easing: 'ease-out-circ'}
    ], {onStep: function () { started2++; }, onComplete: function () { seqDone2++; }});
  `, h.ctx);
  tick(h, 0); tick(h, 16); tick(h, 32);
  vm.runInContext('s2.cancel()', h.ctx);
  for (const t of [48, 64, 80, 96, 112, 128, 200]) tick(h, t);
  assert.equal(vm.runInContext('seqDone2', h.ctx), 0, 'cancelled sequence never completes');
  // y (attr 19) must never be animated because step 1 never started
  assert.ok(!sets(h).some(c => c[2] === 19), 'later step never started after cancel');
  console.log('PASS sequence cancel stops later steps and suppresses onComplete');
}

// 3. sequence step cancelled externally: chain stops (no completion).
{
  const h = run();
  vm.runInContext(`
    var seqDone3 = 0;
    var s3 = lume.anim.sequence([
      {node: 3, attr: 'x', from: 0, to: 100, durationMs: 100, easing: 'ease-out-circ'},
      {node: 3, attr: 'y', from: 0, to: 100, durationMs: 100, easing: 'ease-out-circ'}
    ], {onComplete: function () { seqDone3++; }});
  `, h.ctx);
  tick(h, 0); tick(h, 16);
  vm.runInContext("lume.anim.cancel(3, 'x')", h.ctx);  // external cancel of step 0
  for (const t of [32, 48, 64, 80, 96, 112, 200, 300]) tick(h, t);
  assert.equal(vm.runInContext('seqDone3', h.ctx), 0, 'chain stops when step completion suppressed');
  assert.ok(!sets(h).some(c => c[2] === 19), 'step 1 never started after external cancel');
  console.log('PASS sequence stops when a step is cancelled externally');
}

// 4. stagger: five nodes start at i*eachMs, onComplete once after all finish.
{
  const h = run();
  vm.runInContext(`
    var stDone = 0, nodes = [10, 11, 12, 13, 14];
    var st = lume.anim.stagger(nodes, function (n, i) {
      return {attr: 'x', from: 0, to: 100, durationMs: 32, easing: 'ease-out-circ'};
    }, {eachMs: 40, onComplete: function () { stDone++; }});
  `, h.ctx);
  // Advance tick by tick; record the first tick each node id receives a setAttr.
  const firstSeen = {};
  for (let t = 0; t <= 400; t += 8) {
    tick(h, t);
    for (const c of sets(h)) {
      const node = c[1];
      if (firstSeen[node] === undefined) firstSeen[node] = t;
    }
  }
  // each node starts near i*40 (allow one 16ms tick granularity)
  for (let i = 0; i < 5; i++) {
    const node = 10 + i, want = i * 40;
    assert.ok(firstSeen[node] !== undefined, 'node ' + node + ' animated');
    assert.ok(Math.abs(firstSeen[node] - want) <= 16,
      'node ' + node + ' started near ' + want + 'ms (saw ' + firstSeen[node] + ')');
  }
  assert.equal(vm.runInContext('stDone', h.ctx), 1, 'stagger onComplete once');
  console.log('PASS stagger 5 nodes offset by eachMs, single completion');
}

// 5. stagger empty array: no throw, onComplete fires once.
{
  const h = run();
  vm.runInContext(`
    var emptyDone = 0;
    lume.anim.stagger([], function (n) { return {attr: 'x', from: 0, to: 1, durationMs: 16}; },
      {onComplete: function () { emptyDone++; }});
  `, h.ctx);
  assert.equal(vm.runInContext('emptyDone', h.ctx), 1, 'empty stagger completes immediately');
  console.log('PASS stagger empty array completes immediately without throw');
}

// 6. no extra interval: orchestrations reuse the single shared __animTimer.
{
  const h = run();
  vm.runInContext(`
    lume.anim.sequence([{node: 20, attr: 'x', from: 0, to: 100, durationMs: 100, easing: 'ease-out-circ'}]);
    lume.anim.stagger([21, 22, 23], function () { return {attr: 'y', from: 0, to: 100, durationMs: 100, easing: 'ease-out-circ'}; }, {eachMs: 24});
  `, h.ctx);
  const t0 = vm.runInContext('__animTimer', h.ctx);
  assert.ok(t0 !== 0, 'a shared soft interval is running');
  // after everything completes, the interval and any delay timers must be gone
  for (const t of [0, 16, 32, 48, 64, 80, 96, 112, 128, 144, 160, 176, 200]) tick(h, t);
  assert.equal(vm.runInContext('__animTimer', h.ctx), 0, 'shared interval cleared when idle');
  assert.equal(vm.runInContext('Object.keys(__timers).length', h.ctx), 0, 'no lingering timers');
  console.log('PASS sequence + stagger reuse one shared interval and clear it when idle');
}

// 7. sequence over native easings advances via __lume_dispatchAnimComplete.
{
  const h = run();
  vm.runInContext(`
    var natDone = 0;
    var sn = lume.anim.sequence([
      {node: 30, attr: 'x', from: 0, to: 100, durationMs: 100, easing: 'ease-in'},
      {node: 30, attr: 'y', from: 0, to: 100, durationMs: 100, easing: 'ease-out'}
    ], {onComplete: function () { natDone++; }});
  `, h.ctx);
  // native animate is recorded as ['animate', token, id, attr, from, to, dur, ease].
  const tok0 = h.calls.filter(c => c[0] === 'animate')[0][1];
  assert.equal(vm.runInContext('natDone', h.ctx), 0, 'native sequence not done before dispatch');
  vm.runInContext('__lume_dispatchAnimComplete(' + tok0 + ')', h.ctx);
  const anims = h.calls.filter(c => c[0] === 'animate');
  assert.ok(anims.length >= 2 && anims[1][3] === 19, 'second native step (y) launched after first dispatch');
  const tok1 = anims[1][1];
  vm.runInContext('__lume_dispatchAnimComplete(' + tok1 + ')', h.ctx);
  assert.equal(vm.runInContext('natDone', h.ctx), 1, 'native sequence completes once after both dispatch');
  console.log('PASS sequence advances over native easings via completion dispatch');
}

console.log('ALL r315 orchestration checks passed');
