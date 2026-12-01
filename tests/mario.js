/*
 * r271 host harness for examples/mario (game logic coverage gap).
 * Standalone CommonJS: node tests/mario.js
 *
 * Drives the real app tick loop through the firmware prelude host runner:
 * collision helpers, coin/brick/stomp scoring, damage i-frames/restart,
 * level transition and the dirty-rect redraw contract. No board: actual
 * touch feel and CO5300 pixels stay deferred.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const source = fs.readFileSync('examples/mario/app.js', 'utf8');
let cases = 0;
function check(name, fn) { fn(); cases++; console.log('PASS mario ' + name); }
function app() {
  const logs = [];
  return { logs, s: runApp(source, { onLog: line => logs.push(line) }) };
}
function evalIn(s, expression) { return vm.runInContext(expression, s.ctx); }
function run(s, code) { vm.runInContext(code, s.ctx); }
function plain(s, expression) { return JSON.parse(JSON.stringify(evalIn(s, expression))); }

check('collision geometry helpers', () => {
  const { s } = app();
  assert.equal(evalIn(s, 'overlap({x:0,y:0,w:10,h:10},{x:5,y:5,w:10,h:10})'), true);
  assert.equal(evalIn(s, 'overlap({x:0,y:0,w:10,h:10},{x:11,y:5,w:10,h:10})'), false);
  assert.deepEqual(plain(s, 'union({x:0,y:0,w:4,h:4},{x:6,y:2,w:4,h:4})'),
    { x: 0, y: 0, w: 10, h: 6 });
  assert.deepEqual(plain(s, 'clip({x:-4,y:10,w:8,h:8})'), { x: 0, y: 10, w: 4, h: 8 });
  assert.deepEqual(plain(s, 'pad({x:10,y:10,w:4,h:4},2)'), { x: 8, y: 8, w: 8, h: 8 });
});

check('coin pickup scores once and refreshes the HUD', () => {
  const { s, logs } = app();
  assert.equal(s.ctx.hud(), 'S 0  C 0  L 3  LV 1');
  run(s, 'hero.x=141;hero.y=218;hero.vy=0;tick();');
  assert.equal(s.ctx.money, 1);
  assert.equal(s.ctx.score, 10);
  assert.equal(s.ctx.coins[0].live, false);
  assert.equal(s.ctx.hud(), 'S 10  C 1  L 3  LV 1');
  assert.ok(logs.includes('MARIO COIN score=10'));
  run(s, 'hero.x=141;hero.y=218;tick();');
  assert.equal(s.ctx.score, 10, 'the same coin cannot be collected twice');
});

check('an upward bump breaks a brick and awards 25', () => {
  const { s, logs } = app();
  run(s, 'hero.x=120;hero.y=262;hero.vy=-5;tick();');
  assert.equal(s.ctx.score, 25);
  assert.equal(s.ctx.platforms[0].live, false);
  assert.ok(logs.includes('MARIO BRICK score=25'));
});

check('landing on the enemy kills it for 50; side contact damages', () => {
  const stomp = app();
  run(stomp.s, 'enemy.x=348;enemy.y=294;enemy.live=true;hero.x=350;hero.y=278;hero.vy=5;tick();');
  assert.equal(stomp.s.ctx.score, 50);
  assert.equal(stomp.s.ctx.enemy.live, false);
  assert.ok(stomp.logs.includes('MARIO STOMP score=50'));
  const hit = app();
  run(hit.s, 'invuln=0;enemy.x=40;enemy.y=290;hero.x=40;hero.y=290;hero.vy=0;tick();');
  assert.equal(hit.s.ctx.lives, 2);
  assert.ok(hit.logs.includes('MARIO HIT lives=2'));
});

check('invulnerability frames and restart at zero lives', () => {
  const { s, logs } = app();
  run(s, 'invuln=3;damage();');
  assert.equal(s.ctx.lives, 3, 'i-frames absorb damage');
  run(s, 'invuln=0;lives=1;score=99;damage();');
  assert.equal(s.ctx.lives, 3);
  assert.equal(s.ctx.score, 0);
  assert.equal(s.ctx.level, 1);
  assert.ok(logs.includes('MARIO RESTART'));
});

check('the flag advances the level and restores all pickups', () => {
  const { s, logs } = app();
  run(s, 'coins[0].live=false;platforms[0].live=false;enemy.live=false;hero.x=438;hero.y=65;tick();');
  assert.equal(s.ctx.level, 2);
  assert.equal(s.ctx.score, 100);
  assert.ok(s.ctx.coins.every(c => c.live));
  assert.ok(s.ctx.platforms.every(p => p.live));
  assert.equal(s.ctx.enemy.live, true);
  assert.ok(logs.includes('MARIO LEVEL 2 score=100'));
});

check('canvas publishes bounded dirty rects instead of whole frames', () => {
  const { s } = app();
  run(s, 'for(var i=0;i<6;i++)tick();');
  const invals = s.messages.filter(m => m[0] === 'invalidate');
  assert.ok(invals.length > 0, 'the bridge received repaint requests');
  assert.ok(invals.some(m => m.length === 2), 'first frame publishes a full-canvas invalidate');
  const areas = invals.filter(m => m.length === 6).map(m => m[4] * m[5]);
  assert.ok(areas.length >= 5, 'later frames publish dirty rects');
  assert.ok(areas.every(a => a > 0 && a < 480 * 352), 'each rect smaller than the full canvas 168960');
  assert.ok(Math.max(...areas) <= 6000, 'largest dirty rect ' + Math.max(...areas) + ' stays bounded');
  assert.ok(!s.messages.some(m => JSON.stringify(m).includes('NaN')));
});

console.log('ALL MARIO CASES PASSED (' + cases + ')');
