'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync('examples/fluid_sph/app.js', 'utf8').split('/* GAME UI */')[0];
function run(sigma, steps) {
  const g = vm.createContext({});
  vm.runInContext(source, g);
  g.FSIGMA = sigma;
  g.FBETA = 0;
  g.FK = 0;
  g.FKNEAR = 0;
  const s = g.fState(1);
  for (let i = 0; i < g.FN; i++) {
    const o = i * 4;
    s.p[o] = 450; s.p[o + 1] = 450;
    s.p[o + 2] = 0; s.p[o + 3] = 0;
  }
  s.p[0] = 200; s.p[1] = 200; s.p[2] = 5;
  s.p[4] = 215; s.p[5] = 200; s.p[6] = -5;
  for (let i = 0; i < steps; i++) g.fStep(s, 10, 0, 0.05);
  return s.p;
}
const oneDry = run(0, 1), oneVisc = run(1, 1);
assert.ok(Math.abs(oneDry[2] - oneVisc[2]) > 0.001, 'one step: viscosity changes velocity');
assert.ok(Math.abs(oneDry[6] - oneVisc[6]) > 0.001, 'paired impulse changes both particles');
const dry = run(0, 8), visc = run(1, 8);
assert.ok(visc[2] < dry[2], 'constant external field: approaching particle ends slower with viscosity');
assert.ok(Math.abs(visc[2] - visc[6]) < Math.abs(dry[2] - dry[6]), 'relative speed converges');
console.log('PASS fluid_sph viscosity impulse survives velocity recovery and damps relative speed');
