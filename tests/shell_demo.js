/* r256 host harness for examples/shell_demo (thin, real shell.js + prelude).
 *
 *   node tests/shell_demo.js
 *
 * The demo drives one controlled three-segment shell.SegmentedControl from
 * the app's `page` signal. This harness proves the wiring: three whole-segment
 * press targets, signal-driven Text updates, no node rebuild, and no Canvas
 * introduced by the component.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { runApp } = require('./lib/prelude_runner');
const shell = fs.readFileSync('runtime/shell.js', 'utf8');
const app = fs.readFileSync('examples/shell_demo/app.js', 'utf8');
const source = app.replace(/^\s*import\s+[^;]*runtime\/shell\.js[^;]*;\s*$/m, '');
let cases = 0;
function check(name, fn) { fn(); cases++; console.log('PASS shell_demo ' + name); }
function boot(src) { return runApp(shell + '\n' + src); }
function evalIn(s, code) { return vm.runInContext(code, s.ctx); }
function segRoot(s) {
  const id = s.messages.find(m => m[0] === 'attr' && m[2] === 2 && m[3] === 336);
  assert.ok(id, '336px segmented control root exists');
  return id[1];
}
function segsOf(s, root) {
  return s.messages.filter(m => m[0] === 'create' && m[2] === 0 && m[3] === root).map(m => m[1]);
}
function texts(s) {
  return s.messages.filter(m => m[0] === 'attr' && m[2] === 0 && typeof m[3] === 'string').map(m => m[3]);
}
function lastBg(s, id) {
  const list = s.messages.filter(m => m[0] === 'attr' && m[1] === id && m[2] === 1);
  return list.length ? list.at(-1)[3] : undefined;
}

check('demo source imports shell.js and declares the controlled contract', () => {
  assert.ok(app.includes("import '../../runtime/shell.js';"));
  assert.ok(source.includes('lume.ui.shell.SegmentedControl({'));
  assert.ok(source.includes('options: pages'));
  assert.ok(source.includes('value: () => page()'));
  assert.ok(source.includes('onChange: i => page.set(i)'));
  /* r261: the Checkbox demo follows the same controlled contract. */
  assert.ok(source.includes('lume.ui.shell.Checkbox({'));
  assert.ok(source.includes('value: () => wifiOn()'));
  assert.ok(source.includes('onChange: v => wifiOn.set(v)'));
  assert.ok([...source.matchAll(/'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)"/g)]
    .every(m => /^[\x00-\x7F]*$/.test(m[1] !== undefined ? m[1] : m[2])), 'ASCII UI literals');
});

check('three whole-segment press targets mount with no extra Canvas', () => {
  const s = boot(source), root = segRoot(s), segs = segsOf(s, root);
  assert.equal(segs.length, 3, 'Home / Sensors / Settings');
  assert.equal(s.messages.filter(m => m[0] === 'press' && segs.includes(m[1])).length, 3);
  const noControl = source.replace(/lume\.ui\.shell\.SegmentedControl\(\{[\s\S]*?\}\);/, '');
  assert.notEqual(noControl, source, 'mutation removed the demo control');
  const baseline = boot(noControl);
  assert.equal(s.messages.filter(m => m[0] === 'create' && m[2] === 3).length,
    baseline.messages.filter(m => m[0] === 'create' && m[2] === 3).length,
    'SegmentedControl adds no Canvas (both runs only have EdgeNavigation indicators)');
});

check('pressing a segment writes the page signal and updates Text in place', () => {
  const s = boot(source), root = segRoot(s), segs = segsOf(s, root);
  assert.equal(lastBg(s, segs[0]), 0x40D8B0, 'Home selected initially');
  const creates = s.messages.filter(m => m[0] === 'create').length;
  s.messages.length = 0;
  s.press(segs[2]);
  assert.equal(evalIn(s, 'page()'), 2, 'onChange writes back to the controlled signal');
  const out = texts(s);
  assert.ok(out.includes('Settings'), 'page label follows the signal');
  assert.ok(out.includes('selected 3'), 'selection Text follows the signal');
  assert.equal(lastBg(s, segs[2]), 0x40D8B0, 'accent moved to Settings');
  assert.equal(lastBg(s, segs[0]), 0x1C3449, 'Home deselected');
  assert.equal(s.messages.filter(m => m[0] === 'create').length, 0, 'no node rebuild');
  assert.equal(creates > 0, true);
});

check('mutation proof: breaking the onChange write-back goes red', () => {
  const mutated = source.replace('onChange: i => page.set(i)', 'onChange: () => {}');
  assert.notEqual(mutated, source);
  const s = boot(mutated), segs = segsOf(s, segRoot(s));
  s.messages.length = 0;
  s.press(segs[2]);
  assert.ok(!texts(s).includes('Settings'), 'without write-back the labels stay on page 1');
});

console.log('PASS ' + cases + ' shell demo cases');
