const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const cp = require('node:child_process');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const file = 'firmware/components/lume-engine/prelude/prelude.js';
const oldSource = cp.execFileSync('git', ['show', 'e31c3e14:' + file], {cwd: root, encoding: 'utf8'});
const newSource = fs.readFileSync(path.join(root, file), 'utf8');
function run(source) {
  let now = 0, token = 0;
  const calls = [];
  const ctx = vm.createContext({lume: {
    _nowMs: () => now,
    nativeAnimate: (...a) => { calls.push(['animate', ...a]); return ++token; },
    nativeAnimateCancel: (...a) => calls.push(['cancel', ...a]),
    setAttr: (...a) => calls.push(['set', ...a]),
    log: () => {}
  }});
  vm.runInContext(source, ctx);
  const ticks = [];
  for (const easing of ['linear', 'ease-in', 'ease-out', 'ease-in-out']) {
    vm.runInContext(`lume.anim.to(7,{attr:'x',from:0,to:100,durationMs:100,easing:'${easing}'})`, ctx);
    for (now of [0, 16, 32, 48, 64, 80, 96, 112]) {
      vm.runInContext('__lume_tick()', ctx);
      ticks.push([easing, now, JSON.stringify(calls)]);
    }
  }
  return {calls, ticks, ctx, setNow: v => {now = v;}};
}
const old = run(oldSource), fresh = run(newSource);
assert.deepEqual(fresh.ticks, old.ticks);
console.log('GOLDEN old/new: 4 easings x 8 ticks = 32 exact native message traces');
console.log('GOLDEN tick 0: ' + fresh.ticks[0][2]);
console.log('GOLDEN tick 112: ' + fresh.ticks[31][2]);
const h = run(newSource);
h.setNow(0);
vm.runInContext("var done=0; var soft=lume.anim.to(8,{attr:'opacity',from:0,to:1,durationMs:32,easing:'ease-out-back',delayMs:16,repeat:1,direction:'alternate',onComplete:function(){done++}})", h.ctx);
assert.equal(h.calls.filter(x => x[0] === 'set').length, 0);
for (const t of [0, 16, 32, 48, 64, 80]) { h.setNow(t); vm.runInContext('__lume_tick()', h.ctx); }
assert.equal(vm.runInContext('done', h.ctx), 1);
assert.equal(h.calls.at(-1)[3], 0);
console.log('PASS delay, alternate repeat, exact final opacity, single completion');
vm.runInContext("var cancelled=0; lume.anim.to(9,{attr:'x',from:0,to:100,durationMs:100,easing:'ease-out-circ',onComplete:function(){cancelled++}}); lume.anim.cancel(9,'x')", h.ctx);
h.setNow(200); vm.runInContext('__lume_tick()', h.ctx);
assert.equal(vm.runInContext('cancelled', h.ctx), 0);
console.log('PASS cancel suppresses JS-paced completion');
for (const name of ['circ', 'back', 'expo', 'bounce', 'elastic']) {
  for (const edge of ['in', 'out', 'in-out']) {
    const key = `ease-${edge}-${name}`;
    vm.runInContext(`lume.anim.to(10,{attr:'x',from:0,to:100,durationMs:100,easing:'${key}'})`, h.ctx);
  }
}
console.log('PASS all 15 new easing names accepted');
vm.runInContext("lume.anim.to(11,{attr:'x',from:0,to:100,durationMs:100,easing:'ease-in-out-cubic'})", h.ctx);
console.log('PASS distinct symmetric cubic name accepted');
assert.equal(vm.runInContext('Object.keys(__timers).length', h.ctx), 1);
console.log('PASS active JS-paced animations share one interval');
h.setNow(300); vm.runInContext('__lume_tick()', h.ctx);
assert.equal(h.calls.at(-1)[3], 100);
console.log('PASS new curve lands on exact integer endpoint');
const clamp = run(newSource);
clamp.setNow(0);
vm.runInContext("lume.anim.to(12,{attr:'width',from:100,to:0,durationMs:100,easing:'ease-out-back'})", clamp.ctx);
for (const t of [16, 32, 48]) { clamp.setNow(t); vm.runInContext('__lume_tick()', clamp.ctx); }
assert.equal(clamp.calls.at(-1)[3], 0);
console.log('PASS back overshoot clamps width at zero');
