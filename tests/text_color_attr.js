/* r257 host harness: Text style.color -> ATTR_TEXT_COLOR (58) on Queue A.
 *
 *   node tests/text_color_attr.js
 *
 * Covers the four contract edges: hex literal posts once, a named theme token
 * stays bound and repaints on theme.set, an explicit getter stays bound to its
 * own signal, and an unspecified colour posts nothing (board keeps white).
 * A non-Text node never claims the text-colour ATTR.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { prelude } = require('./lib/prelude_runner');

const ATTR_TEXT_COLOR = 58;
function fresh() {
  let messages = [], nextId = 0;
  const ctx = vm.createContext({ lume: {
    createNode: () => ++nextId,
    setAttr: (id, attr, value) => messages.push([id, attr, value]),
    setPressEvent: () => {}, log: () => {}
  }});
  vm.runInContext(prelude, ctx);
  return { ctx, rows: () => messages.splice(0) };
}
function pass(name) { console.log('PASS text_color_attr ' + name); }

{
  const s = fresh();
  vm.runInContext("Text({style:{color:'#123456'}})", s.ctx);
  assert.deepStrictEqual(s.rows(), [[1, ATTR_TEXT_COLOR, 0x123456]]);
  pass('hex literal posts ATTR_TEXT_COLOR exactly once');
}
{
  const s = fresh();
  vm.runInContext("lume.theme.set({colors:{text:'#F2F7FB',bg:'#07111D'}})", s.ctx);
  vm.runInContext("Text({style:{color:'text'}})", s.ctx);
  assert.deepStrictEqual(s.rows(), [[1, ATTR_TEXT_COLOR, 0xF2F7FB]]);
  vm.runInContext("lume.theme.set({colors:{text:'#ABCDE0',bg:'#07111D'}})", s.ctx);
  assert.deepStrictEqual(s.rows(), [[1, ATTR_TEXT_COLOR, 0xABCDE0]]);
  pass('named theme colour repaints on theme.set via the owned effect');
}
{
  const s = fresh();
  vm.runInContext("var sel=signal(0); Text({style:{color:function(){return sel() ? '#000000' : '#FFFFFF';}}})", s.ctx);
  assert.deepStrictEqual(s.rows(), [[1, ATTR_TEXT_COLOR, 0xFFFFFF]]);
  vm.runInContext('sel.set(1)', s.ctx);
  assert.deepStrictEqual(s.rows(), [[1, ATTR_TEXT_COLOR, 0x000000]]);
  pass('bound getter repaints on its own signal');
}
{
  const s = fresh();
  vm.runInContext("Text({style:{fontSize:12}})", s.ctx);
  assert.deepStrictEqual(s.rows(), [[1, 55, 12]]);
  const t = fresh();
  vm.runInContext('Text({style:{}})', t.ctx);
  assert.deepStrictEqual(t.rows(), []);
  pass('Text without color sends no ATTR_TEXT_COLOR (board default white)');
}
{
  const s = fresh();
  vm.runInContext("View({style:{color:'#123456'}})", s.ctx);
  assert.deepStrictEqual(s.rows(), []);
  pass('non-Text node does not claim the text-colour ATTR');
}
{
  const s = fresh();
  assert.throws(() => vm.runInContext("Text({style:{color:'broken'}})", s.ctx), /expected #RRGGBB/);
  assert.deepStrictEqual(s.rows(), []);
  pass('invalid Text colour is rejected before the wire');
}

console.log('ALL TEXT COLOR ATTR CASES PASSED');
