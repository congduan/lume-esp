// r320 host harness: engine-side color crossfade driven by theme.set(..., {transitionMs}).
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { prelude } = require('./lib/prelude_runner.js');

function fresh() {
  let now = 0, nextNode = 0;
  const calls = [];
  const ctx = vm.createContext({
    lume: {
      _nowMs: () => now,
      createNode: () => ++nextNode,
      nativeAnimate: (...a) => { calls.push(['animate', ...a]); return 1; },
      nativeAnimateCancel: (...a) => calls.push(['cancel', ...a]),
      setAttr: (...a) => calls.push(['set', ...a]),
      setPressEvent: () => {},
      log: () => {}
    }
  });
  vm.runInContext(prelude, ctx, { filename: 'lume_prelude.js' });
  const h = {
    ctx, calls,
    run: js => vm.runInContext(js, ctx),
    setNow: v => { now = v; },
    tick: t => { now = t; vm.runInContext('__animSoftTick()', ctx); },
    engineTick: t => { now = t; vm.runInContext('__lume_tick()', ctx); },
    sets: () => calls.filter(c => c[0] === 'set'),
    last(id, attr) {
      const m = h.sets().filter(c => c[1] === id && c[2] === attr);
      assert.ok(m.length > 0, 'expected a setAttr for node ' + id + ' attr ' + attr);
      return m[m.length - 1][3];
    },
    pass: name => console.log('PASS ' + name)
  };
  return h;
}
const SOFT = h => h.run('Object.keys(__animSoft).length');
const TIMERS = h => h.run('Object.keys(__timers).length');
const BLACK = "{colors:{bg:'#000000',ink:'#000000',edge:'#000000',ring:'#000000'}}";
const BRIGHT = "{colors:{bg:'#FF0000',ink:'#00FF00',edge:'#0000FF',ring:'#FFFFFF'}}";

// 1. transitionMs:0 (and default) is the r319 hard cut: immediate setAttr, no scheduler.
{
  const h = fresh();
  h.run('lume.theme.set(' + BLACK + ')');
  h.run("var v = View({style:{background:'bg'}})");
  const id = h.run('v');
  h.calls.length = 0;
  h.run('lume.theme.set(' + BRIGHT + ',{transitionMs:0})');
  assert.deepStrictEqual(h.sets(), [['set', id, 1, 0xFF0000]]);
  assert.equal(SOFT(h), 0);
  assert.equal(TIMERS(h), 0);
  h.calls.length = 0;
  h.run('lume.theme.set(' + BLACK + ')');
  assert.deepStrictEqual(h.sets(), [['set', id, 1, 0]]);
  assert.equal(SOFT(h), 0);
  h.pass('transitionMs:0 / default: immediate hard cut, zero soft entries and timers');
}

// 2. transitionMs>0: first frame holds old color, midpoint is between endpoints,
//    duration lands exactly on the new color.
{
  const h = fresh();
  h.run('lume.theme.set(' + BLACK + ')');
  h.run("var v = View({style:{background:'bg'}})");
  const id = h.run('v');
  h.calls.length = 0;
  h.run('lume.theme.set(' + BRIGHT + ',{transitionMs:200})');
  assert.equal(h.sets().length, 0, 'no immediate color write at theme.set');
  assert.equal(SOFT(h), 1, 'one soft entry for the themed background');
  assert.equal(h.run('__themeFadeMs'), 0, 'window closed after synchronous drain');
  h.tick(0);
  assert.equal(h.last(id, 1), 0, 'first frame equals old color');
  h.tick(100);
  const mid = h.last(id, 1);
  assert.ok(mid > 0 && mid < 0xFF0000, 'midpoint strictly between endpoints');
  assert.equal(mid, 0x800000, 'ease-in-out at t=0.5 gives exact channel midpoint');
  h.tick(200);
  assert.equal(h.last(id, 1), 0xFF0000, 'duration lands exactly on new color');
  assert.equal(SOFT(h), 0, 'soft entry removed at completion');
  h.pass('transitionMs>0: old -> interpolated -> exact new color, 200 ms');
}

// 3. All four color attrs fade independently (bg / textColor / borderColor / arcColor).
{
  const h = fresh();
  h.run('lume.theme.set(' + BLACK + ')');
  h.run("var v = View({style:{background:'bg',borderColor:'edge'}})");
  h.run("var t = Text({style:{color:'ink'}})");
  h.run("var a = Arc({style:{background:'ring'}})");
  const v = h.run('v'), t = h.run('t'), a = h.run('a');
  h.calls.length = 0;
  h.run('lume.theme.set(' + BRIGHT + ',{transitionMs:200})');
  assert.equal(SOFT(h), 4, 'one soft entry per color attr');
  h.tick(0);
  for (const [id, attr] of [[v, 1], [t, 58], [v, 14], [a, 29]])
    assert.equal(h.last(id, attr), 0, 'first frame is old color for ' + attr);
  h.tick(100);
  assert.equal(h.last(v, 1), 0x800000, 'bg R channel midpoint');
  assert.equal(h.last(t, 58), 0x008000, 'text G channel midpoint');
  assert.equal(h.last(v, 14), 0x000080, 'border B channel midpoint');
  assert.equal(h.last(a, 29), 0x808080, 'arc R/G/B channels midpoint');
  h.tick(200);
  assert.equal(h.last(v, 1), 0xFF0000);
  assert.equal(h.last(t, 58), 0x00FF00);
  assert.equal(h.last(v, 14), 0x0000FF);
  assert.equal(h.last(a, 29), 0xFFFFFF);
  h.pass('bg(1) / text(58) / border(14) / arc(29) all lerp 24-bit RGB channels');
}

// 4. Only radius/fontScale changes: no color change, no animation residue.
{
  const h = fresh();
  h.run('lume.theme.set(' + BLACK + ')');
  h.run("var v = View({style:{background:'bg'}})");
  h.calls.length = 0;
  const soft0 = SOFT(h), timers0 = TIMERS(h);
  h.run("lume.theme.set({colors:{bg:'#000000'},radius:12,fontScale:1.5},{transitionMs:200})");
  assert.equal(SOFT(h), soft0, 'no soft anim for non-color change');
  assert.equal(h.calls.filter(c => c[0] === 'animate').length, 0, 'no native animate');
  assert.equal(h.last(h.run('v'), 12), 12, 'radius still repainted');
  h.tick(200);
  assert.equal(SOFT(h), soft0);
  assert.equal(TIMERS(h), timers0, 'no leftover timer');
  h.pass('radius/fontScale-only theme.set with transitionMs>0 starts no animation');
}

// 5. A second theme.set mid-fade continues from the interpolated color.
{
  const h = fresh();
  h.run('lume.theme.set(' + BLACK + ')');
  h.run("var v = View({style:{background:'bg'}})");
  const id = h.run('v');
  h.run('lume.theme.set(' + BRIGHT + ',{transitionMs:200})');
  h.tick(100);
  assert.equal(h.last(id, 1), 0x800000);
  h.calls.length = 0;
  h.run("lume.theme.set({colors:{bg:'#0000FF'}},{transitionMs:200})");
  assert.equal(SOFT(h), 1, 'second fade overwrites instead of stacking');
  assert.equal(h.run("__animSoft['" + id + ":1'].from"), 0x800000, 'starts from interpolated color');
  assert.equal(h.sets().length, 0, 'no jump write at the second theme.set');
  h.tick(150);   // 50 ms into the second fade, ease-in-out k=0.15625
  const mid = h.last(id, 1);
  assert.ok(mid > 0 && mid < 0xFF0000 && mid < 0x800000 + 1, 'no discontinuity toward blue');
  assert.equal(mid, (108 << 16) | 40, 'channel lerp from 0x800000 to 0x0000FF');
  h.tick(300);
  assert.equal(h.last(id, 1), 0x0000FF, 'lands on second theme color');
  assert.equal(SOFT(h), 0);
  h.pass('mid-fade theme.set: shadow keeps continuity, no double animation');
}

// 6. Reuses the shared 16 ms __animTimer; no resident interval after completion.
{
  const h = fresh();
  assert.equal(TIMERS(h), 0);
  assert.equal(h.run('__animTimer'), 0);
  h.run('lume.theme.set(' + BLACK + ')');
  h.run("var v = View({style:{background:'bg'}})");
  h.run('lume.theme.set(' + BRIGHT + ',{transitionMs:200})');
  assert.equal(TIMERS(h), 1, 'one shared interval while fading');
  const timerId = h.run('__animTimer');
  h.engineTick(16);
  assert.ok(h.sets().length > 0, 'the shared engine tick drives crossfade frames');
  h.engineTick(200);
  assert.equal(TIMERS(h), 0, 'interval cleared when idle');
  assert.equal(h.run('__animTimer'), 0);
  assert.equal(SOFT(h), 0);
  assert.equal(TIMERS(h), 0);
  h.pass('crossfade uses the existing __animTimer; timer count restored after finish');
}

// 7. transition() reports the requested duration; 0 restores the hard cut.
{
  const h = fresh();
  h.run('lume.theme.set(' + BLACK + ')');
  h.run("var v = View({style:{background:'bg'}})");
  h.run('lume.theme.set(' + BRIGHT + ',{transitionMs:240})');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(h.run('lume.theme.transition()'))), {transitionMs:240});
  h.tick(240);
  assert.equal(h.run('lume.theme.transition().transitionMs'), 240, 'duration survives completion');
  h.run('lume.theme.set(' + BLACK + ',{transitionMs:0})');
  assert.equal(h.run('lume.theme.transition().transitionMs'), 0);
  assert.equal(h.last(h.run('v'), 1), 0, 'hard cut after 0');
  h.pass('theme.transition() reflects the last requested duration');
}

// 8. Disposal and shutdown stop soft fades (no setAttr from a dead node).
{
  const h = fresh();
  h.run('lume.theme.set(' + BLACK + ')');
  h.run("var v = View({style:{background:'bg'}})");
  const id = h.run('v');
  h.run('lume.theme.set(' + BRIGHT + ',{transitionMs:200})');
  h.run('__dispose(' + id + ')');
  assert.equal(SOFT(h), 0, 'dispose removes soft fade key');
  h.calls.length = 0;
  h.tick(100);
  assert.equal(h.sets().length, 0, 'disposed node receives no more color frames');

  const s = fresh();
  s.run('lume.theme.set(' + BLACK + ')');
  s.run("var v = View({style:{background:'bg'}})");
  s.run('lume.theme.set(' + BRIGHT + ',{transitionMs:200})');
  assert.equal(SOFT(s), 1);
  s.run('__lume_shutdown()');
  assert.equal(SOFT(s), 0, 'shutdown clears soft table');
  assert.equal(s.run('__animTimer'), 0);
  assert.equal(TIMERS(s), 0);
  s.calls.length = 0;
  s.tick(100);
  assert.equal(s.sets().length, 0, 'shutdown node receives no more color frames');
  s.pass('dispose / shutdown stop soft fades and clear the shadow');
}

console.log('ALL R320 THEME TRANSITION CASES PASSED');
