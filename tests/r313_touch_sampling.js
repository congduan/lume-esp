// Host measurement of the ON loop's touch cadence using the real JS gesture
// state machine. The 120 Hz trajectory is a synthetic input, not board data.
const assert = require('assert');
const fs = require('fs');
const vm = require('vm');
const { prelude } = require('./lib/prelude_runner');

const board = fs.readFileSync('firmware/components/lume-board/lume_board.c', 'utf8');
const kconfig = fs.readFileSync('firmware/sdkconfig', 'utf8');
assert.match(kconfig, /^CONFIG_LUME_REFRESH_PERIOD_MS=33$/m);
assert.match(board, /LUME_TOUCH_FALLBACK_MS 20/);
assert.match(board, /LUME_TOUCH_ACTIVE_MS 10/);
assert.match(board, /atomic_exchange\(&s_touch_irq_pending, false\)/);
assert.match(board, /vTaskNotifyGiveFromISR\(task, &woken\)/);

const ctx = vm.createContext({ lume: {} });
vm.runInContext(prelude, ctx);
function measure(period) {
  const samples = [];
  // 120 Hz controller samples; linear 240 px/s drag for 300 ms.
  for (let t = 0; t <= 300; t += 1000 / 120) {
    samples.push({ t: Math.round(t), x: Math.round(10 + 0.24 * t) });
  }
  const inputs = [];
  for (let t = 0; t <= 300; t += period) {
    const s = samples.filter(p => p.t <= t).at(-1);
    inputs.push({ kind: t === 0 ? 0 : 1, x: s.x, y: 10, t, dir: 0, cancelled: 0 });
  }
  inputs.push({ kind: 2, x: 82, y: 10, t: 301, dir: 0, cancelled: 0 });
  const code = '(function(){var s=__gestureNewState(),o=[];for(var p of ' +
    JSON.stringify(inputs) + ')o=o.concat(__gestureStep(s,p));return o})()';
  const events = vm.runInContext(code, ctx);
  const dx = Array.from(events.filter(e => e.type === 'pan'), e => e.dx);
  const jumps = dx.slice(1).map((v, i) => v - dx[i]);
  return { period, dx, maxJump: Math.max(...jumps) };
}
const results = [33, 16, 10, 8].map(measure);
assert(results[0].maxJump > results[1].maxJump);
assert(results[1].maxJump >= results[2].maxJump);
assert(results[2].maxJump >= results[3].maxJump);
assert(results[0].dx.length < results[1].dx.length);
for (const r of results) console.log('r313 sampling ' + JSON.stringify(r));
