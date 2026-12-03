/* r302: lume.anim 'bg' host verification.
 * Standalone CommonJS: node tests/r302_anim_bg.js
 * 1) compiles and runs the C anim FSM harness (per-channel RGB interpolation,
 *    midpoint byte-exactness vs mmBlendHex, cancel, in-flight from sampling);
 * 2) exercises the JS prelude gate: bg attr acceptance, 0xRRGGBB validation,
 *    omitted-from forwarding, and cancel path. */
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const vm = require('node:vm');
const { spawnSync } = require('node:child_process');
const { runApp } = require('./lib/prelude_runner');

const ROOT = path.resolve(__dirname, '..');
const hdr = path.join(ROOT, 'firmware/components/lume-ui-bridge');
const cc = process.env.CC || 'cc';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'r302-anim-bg-'));
try {
  const bin = path.join(tmp, 'r300_anim_fsm');
  const build = spawnSync(cc, ['-std=c11', '-O2', '-Wall', '-Wextra', '-Werror',
    '-I', path.join(hdr, 'include'), '-I', hdr,
    path.join(ROOT, 'tests/r300_anim_fsm.c'), '-o', bin], { encoding: 'utf8' });
  assert.equal(build.status, 0, `C harness compile failed:\n${build.stderr}`);
  const run = spawnSync(bin, [], { encoding: 'utf8' });
  assert.equal(run.status, 0, `C harness failed:\n${run.stdout}\n${run.stderr}`);
  process.stdout.write(run.stdout);
  console.log('PASS C anim FSM harness (r302 bg colour vectors)');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

/* mmBlendHex's rounding, used here to tie the C midpoint vectors to the JS
 * app formula: (s*a + d*(256-a) + 128) >> 8 per channel. */
function blend(c0, c1, a) {
  const inv = 256 - a;
  const ch = (s, d) => ((s * inv + d * a + 128) >> 8);
  return (ch((c0 >> 16) & 255, (c1 >> 16) & 255) << 16) |
         (ch((c0 >> 8) & 255, (c1 >> 8) & 255) << 8) |
         ch(c0 & 255, c1 & 255);
}
assert.equal(blend(0x000000, 0xFFFFFF, 128), 0x808080);
assert.equal(blend(0x123456, 0xABCDEF, 128), 0x5F81A3);
assert.equal(blend(0xFF0000, 0x000000, 128), 0x800000);
console.log('PASS JS mmBlendHex midpoint vectors match C per-channel interpolation');

const h = runApp('');
const ATTR_BG = 1;
const anim = () => h.messages.filter(m => m[0] === 'animate');
const cancels = () => h.messages.filter(m => m[0] === 'cancelAnimate');

// Omitted from stays null: the bridge resolves it from the current bg value.
h.messages.length = 0;
vm.runInContext('lume.anim.to(7, { attr: "bg", to: 0x123456, durationMs: 240 })', h.ctx);
assert.deepEqual(anim(), [['animate', 7, ATTR_BG, null, 0x123456, 240, 0]]);

// Explicit from=0 is a valid colour, not a missing value.
h.messages.length = 0;
vm.runInContext('lume.anim.to(7, { attr: "bg", from: 0, to: 0xFFFFFF, durationMs: 100, easing: "ease-out", onComplete: function () {} })', h.ctx);
assert.deepEqual(anim(), [['animate', 7, ATTR_BG, 0, 0xFFFFFF, 100, 2]]);

// cancel shares the same attr channel.
h.messages.length = 0;
vm.runInContext('lume.anim.cancel(7, "bg")', h.ctx);
assert.deepEqual(cancels(), [['cancelAnimate', 7, ATTR_BG]]);

// Invalid values throw before any native message is posted.
for (const bad of ['-1', '0x1000000', '1.5', '"0x123456"', 'NaN', 'Infinity']) {
  h.messages.length = 0;
  assert.throws(() => vm.runInContext(`lume.anim.to(7, { attr: "bg", to: ${bad}, durationMs: 100 })`, h.ctx),
    undefined, `to=${bad} must throw`);
  assert.equal(anim().length, 0, `to=${bad} must not post an ANIMATE op`);
}
for (const bad of ['-1', '0x1000000', '1.5']) {
  h.messages.length = 0;
  assert.throws(() => vm.runInContext(`lume.anim.to(7, { attr: "bg", from: ${bad}, to: 0xFFFFFF, durationMs: 100 })`, h.ctx),
    undefined, `from=${bad} must throw`);
  assert.equal(anim().length, 0, `from=${bad} must not post an ANIMATE op`);
}
assert.throws(() => vm.runInContext('lume.anim.cancel(7, "not-an-attr")', h.ctx));
console.log('PASS prelude bg gate (0xRRGGBB validation, from=0, omitted-from, cancel)');

// Numeric attrs keep their existing 0..1 -> 255 opacity scaling.
h.messages.length = 0;
vm.runInContext('lume.anim.to(7, { attr: "opacity", from: 0, to: 0.5, durationMs: 50 })', h.ctx);
assert.deepEqual(anim(), [['animate', 7, 15, 0, 128, 50, 0]]);
console.log('PASS numeric attr regression (opacity 0..1 scaling unchanged)');

console.log('ALL R302 BG ANIM TESTS PASSED');
