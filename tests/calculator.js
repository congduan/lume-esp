/*
 * r271 host harness for examples/calculator (state-machine coverage gap).
 * Standalone CommonJS: node tests/calculator.js
 *
 * Drives the REAL app through the firmware prelude host runner. No board
 * verification: seven-segment pixels and touch feel stay deferred.
 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');

const source = fs.readFileSync('examples/calculator/app.js', 'utf8');
let cases = 0;
function check(name, fn) { fn(); cases++; console.log('PASS calculator ' + name); }
function calc() { return runApp(source); }
function keys(app, ...steps) { for (const step of steps) vm.runInContext(step, app.ctx); }
function main(app) { return app.ctx.dispMain(); }
function expr(app) { return app.ctx.dispExpr(); }

check('digit entry, leading zero and duplicate decimal point', () => {
  const s = calc();
  assert.equal(main(s), '0');
  keys(s, "pressDigit('7')", "pressDigit('3')");
  assert.equal(main(s), '73');
  assert.equal(expr(s), '73');
  keys(s, "pressDigit('.')", "pressDigit('5')", "pressDigit('.')");
  assert.equal(main(s), '73.5', 'second dot ignored');
  keys(s, 'pressClear()', "pressDigit('0')", "pressDigit('4')");
  assert.equal(main(s), '4', 'leading zero consumed');
});

check('all four operations and chained precedence by immediate execution', () => {
  for (const [op, expected] of [['+', '5'], ['-', '-1'], ['*', '6'], ['/', '0.6666666667']]) {
    const s = calc();
    keys(s, "pressDigit('2')", `pressOp('${op}')`, "pressDigit('3')", 'pressEq()');
    assert.equal(main(s), expected, op + ' result');
    assert.equal(expr(s), expected, 'expression collapses to the result after equals');
  }
  const s = calc();
  keys(s, "pressDigit('2')", "pressOp('+')", "pressDigit('3')",
    "pressOp('*')", "pressDigit('4')", 'pressEq()');
  assert.equal(main(s), '20', 'left-to-right chaining');
});

check('divide-by-zero latches Error until a digit clears it', () => {
  const s = calc();
  keys(s, "pressDigit('5')", "pressOp('/')", "pressDigit('0')", 'pressEq()');
  assert.equal(main(s), 'Error');
  assert.equal(expr(s), '');
  keys(s, "pressOp('+')");
  assert.equal(main(s), 'Error', 'operator cannot clear the error latch');
  keys(s, "pressDigit('9')");
  assert.equal(main(s), '9', 'a digit clears the latch');
});

check('DEL and AC semantics', () => {
  const s = calc();
  keys(s, "pressDigit('1')", "pressDigit('2')", "pressDigit('3')", 'pressBack()');
  assert.equal(main(s), '12');
  keys(s, 'pressClear()');
  assert.equal(main(s), '0');
  assert.equal(expr(s), '0', 'clear collapses to the idle display');
  keys(s, 'pressBack()');
  assert.equal(main(s), '0', 'DEL on zero stays zero');
  keys(s, "pressDigit('7')", "pressOp('+')", 'pressBack()');
  assert.equal(main(s), '0', 'DEL on a fresh operand resets the entry');
  assert.match(expr(s), /^7 \+$/, 'the pending accumulator/operator survive DEL');
});

check('float artifact convergence and 12-digit cap', () => {
  const s = calc();
  keys(s, "pressDigit('0')", "pressDigit('.')", "pressDigit('1')", "pressOp('+')",
    "pressDigit('0')", "pressDigit('.')", "pressDigit('2')", 'pressEq()');
  assert.equal(main(s), '0.3', '0.1+0.2 rounds through fmt()');
  const cap = calc();
  for (const d of '12345678901234') keys(cap, `pressDigit('${d}')`);
  assert.equal(main(cap), '123456789012', '13th digit rejected');
});

check('real UI tree: 18 pressable keys, one display canvas, bound texts', () => {
  const s = calc();
  const presses = s.messages.filter(m => m[0] === 'press');
  assert.equal(presses.length, 18, 'AC DEL / * 7 8 9 - 4 5 6 + 1 2 3 = 0 . = 18 buttons');
  assert.equal(s.messages.filter(m => m[0] === 'create' && m[2] === 3).length, 1,
    'one 376x42 display canvas; 18 keys registered');
  assert.ok(s.messages.some(m => m[0] === 'attr' && m[3] === '0'), 'initial main display text');
  const before = s.messages.length;
  keys(s, "pressDigit('4')");
  const frame = s.messages.slice(before);
  assert.ok(frame.some(m => m[0] === 'attr' && m[3] === '4'), 'publish updates the bound display text');
  assert.ok(!frame.some(m => JSON.stringify(m).includes('NaN')));
});

console.log('ALL CALCULATOR CASES PASSED (' + cases + ')');
